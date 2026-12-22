"""/api/leads/* — universal lead intake (Meta, Indeed, Zapier/generic, CSV…).

Inbound webhooks are PUBLIC (authenticated per-source by the adapter's secret /
signature), so they are NOT behind ``require_admin``. Everything else (the review
inbox, convert, status, CSV import) is admin-only like the rest of the workdeck.
"""
import asyncio
import csv
import io
import json
import os
import re

from fastapi import APIRouter, Depends, Request
from fastapi.responses import PlainTextResponse

from ..deps import base_url, require_admin
from ..errors import error
from ..leads import get_adapter, ingest_lead, sources_status, to_canonical
from ..messaging import dispatch_link
from ..store import add_activity, find_by_id, kv_get, kv_prefix, kv_set, read_all, upsert

router = APIRouter()

# Recruiting-board state (stage, owner, notes, consent…) lives in its own KV row
# per lead, not on the candidate record: the board autosaves often, and a
# read-modify-write of the whole candidate could overwrite a driver's
# application submitted at the same moment.
_BOARD = "leadboard:"
_MAX_BOARD_BYTES = 256 * 1024


def _parse_board(raw: str | None) -> dict | None:
    try:
        board = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        return None
    return board if isinstance(board, dict) else None


# ── Public webhook intake ─────────────────────────────────────────────────────
@router.get("/api/leads/intake/{source}")
async def intake_verify(source: str, request: Request):
    """Webhook verification handshake.

    Meta does a GET with ``hub.challenge`` when you subscribe a webhook; echo it
    back when the verify token matches. Other sources just get a 200 OK so their
    'test connection' buttons succeed.
    """
    if get_adapter(source) is None:
        raise error(404, f"Unknown lead source '{source}'.")
    challenge = request.query_params.get("hub.challenge")
    if challenge is not None:
        expected = os.environ.get("META_VERIFY_TOKEN", "")
        provided = request.query_params.get("hub.verify_token", "")
        if expected and provided != expected:
            raise error(403, "Verify token mismatch.")
        return PlainTextResponse(challenge)
    return {"ok": True, "source": source}


@router.post("/api/leads/intake/{source}")
async def intake(source: str, request: Request):
    adapter = get_adapter(source)
    if adapter is None:
        raise error(404, f"Unknown lead source '{source}'.")

    raw = await request.body()
    if not await adapter.verify(request, raw):
        raise error(401, "Signature/secret verification failed.")

    try:
        payload = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        raise error(400, "Body is not valid JSON.")

    leads = await adapter.normalize(payload)
    results, created, merged, skipped = [], 0, 0, 0
    for lead in leads:
        try:
            r = await ingest_lead(lead)
        except ValueError as e:
            skipped += 1
            results.append({"ok": False, "reason": str(e)})
            continue
        results.append({"ok": True, **r})
        if r.get("created"):
            created += 1
        elif r.get("duplicate"):
            merged += 1
    return {"ok": True, "source": adapter.source, "received": len(leads),
            "created": created, "merged": merged, "skipped": skipped, "results": results}


# ── Review inbox (admin) ──────────────────────────────────────────────────────
@router.get("/api/leads/inbox", dependencies=[Depends(require_admin)])
async def lead_inbox():
    """Unreviewed leads awaiting a recruiter — the review-first queue."""
    boards = await kv_prefix(_BOARD)
    out = [c for c in await read_all() if c.get("subStatus") == "new_unreviewed"
           and not (_parse_board(boards.get(c["id"])) or {}).get("archived")]
    out.sort(key=lambda c: c.get("createdAt") or "", reverse=True)
    return [{"id": c.get("id"), "name": c.get("name"), "email": c.get("email"), "phone": c.get("phone"),
             "source": c.get("source"), "campaign": ((c.get("sources") or [{}])[0]).get("campaign"),
             "createdAt": c.get("createdAt"), "recruiter": c.get("recruiter"),
             "sourceCount": len(c.get("sources") or [])}
            for c in out]


@router.get("/api/leads/pipeline", dependencies=[Depends(require_admin)])
async def lead_pipeline():
    """Every intake lead that hasn't been dismissed, with its saved board state."""
    boards = await kv_prefix(_BOARD)
    out = []
    for c in await read_all():
        sources = c.get("sources") or []
        if not sources or c.get("subStatus") == "dismissed":
            continue
        out.append({"id": c["id"], "name": c.get("name"), "email": c.get("email"), "phone": c.get("phone"),
                    "source": c.get("source") or sources[0].get("channel"),
                    "campaign": sources[0].get("campaign"), "customFields": sources[0].get("customFields") or {},
                    "createdAt": c.get("createdAt"), "subStatus": c.get("subStatus"),
                    "linkLastStatus": c.get("linkLastStatus"), "submittedAt": c.get("submittedAt"),
                    "board": _parse_board(boards.get(c["id"]))})
    out.sort(key=lambda x: x["createdAt"] or "", reverse=True)
    return out


_STAGES = "leadstages"
_stages_lock = asyncio.Lock()


def _clean_stages(stages) -> list[dict] | None:
    """Known fields only, or None when the list isn't a usable set of stages."""
    if not isinstance(stages, list) or not 1 <= len(stages) <= 60:
        return None
    out = []
    for i, s in enumerate(stages):
        if not isinstance(s, dict) or not isinstance(s.get("id"), str) or not isinstance(s.get("name"), str):
            return None
        sid, name, order, days = s["id"].strip(), s["name"].strip(), s.get("order", i), s.get("maxDays") or 0
        if not 1 <= len(sid) <= 80 or not 1 <= len(name) <= 80:
            return None
        if any(isinstance(n, bool) or not isinstance(n, int) or not 0 <= n <= 3650 for n in (order, days)):
            return None
        color, role = s.get("color"), s.get("role")
        out.append({"id": sid, "name": name, "order": order, "maxDays": days,
                    "disabled": bool(s.get("disabled")), "terminal": bool(s.get("terminal")),
                    "color": color if isinstance(color, str) and re.fullmatch(r"#[0-9A-Fa-f]{6}", color) else None,
                    "role": role[:80] if isinstance(role, str) else None})
    if len({s["id"] for s in out}) < len(out) or len({s["name"] for s in out}) < len(out):
        return None
    return out if any(not s["disabled"] for s in out) else None


async def _load_stages() -> dict:
    return _parse_board(await kv_get(_STAGES)) or {"rev": 0, "stages": None}


@router.get("/api/leads/stages", dependencies=[Depends(require_admin)])
async def get_stages():
    """The team's pipeline stages; ``stages`` is null until someone customises them."""
    return await _load_stages()


@router.put("/api/leads/stages", dependencies=[Depends(require_admin)])
async def save_stages(request: Request):
    """Replace the stages. ``rev`` must be the one last read, so edits can't silently overwrite each other."""
    raw = await request.body()
    if len(raw) > _MAX_BOARD_BYTES:
        raise error(413, "Too many stages.")
    try:
        body = _parse_board(raw.decode()) or {}
    except UnicodeDecodeError:
        body = {}
    stages = _clean_stages(body.get("stages"))
    if stages is None:
        raise error(400, "Stages need unique names and at least one visible stage.")
    async with _stages_lock:
        rev = (await _load_stages())["rev"]
        if body.get("rev") != rev:
            raise error(409, "Someone else changed the stages.")
        await kv_set(_STAGES, json.dumps({"rev": rev + 1, "stages": stages}))
    return {"rev": rev + 1}


@router.put("/api/leads/{cid}/board", dependencies=[Depends(require_admin)])
async def save_board(cid: str, request: Request):
    """Persist a lead's recruiting-board state. Never contacts the driver."""
    c = await find_by_id(cid)
    if not c or not c.get("sources"):
        raise error(404, "Not found")
    raw = await request.body()
    if len(raw) > _MAX_BOARD_BYTES:
        raise error(413, "Board state is too large.")
    try:
        board = _parse_board(raw.decode())
    except UnicodeDecodeError:
        board = None
    if board is None:
        raise error(400, "Board state must be a JSON object.")
    await kv_set(_BOARD + cid, json.dumps(board))
    return {"ok": True}


@router.post("/api/leads/{cid}/convert", dependencies=[Depends(require_admin)])
async def convert_lead(cid: str, request: Request):
    """Recruiter accepts a lead → send the application link.

    This is the ONLY place a lead gets contacted, satisfying review-first / TCPA:
    cold leads are never auto-texted on intake.
    """
    c = await find_by_id(cid)
    if not c:
        raise error(404, "Not found")
    board = _parse_board(await kv_get(_BOARD + cid)) or {}
    if (board.get("consent") or {}).get("doNotContact"):
        raise error(409, "Lead is marked Do-Not-Contact.")
    body = {}
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        pass
    recruiter = body.get("recruiter")
    if recruiter:
        c["recruiter"] = recruiter
    if c.get("subStatus") == "new_unreviewed":
        add_activity(c, "lead_converted", recruiter or "Admin",
                     f"Lead reviewed and accepted from {c.get('source') or 'intake'} — sending application link.")
    c["subStatus"] = "in_progress"
    dispatch = await dispatch_link(c, base_url(request), regenerate=False)
    await upsert(c)
    return {"ok": True, "id": c["id"], "link": dispatch["link"],
            "email": dispatch["email"], "sms": dispatch["sms"], "anySuccess": dispatch["anySuccess"]}


@router.post("/api/leads/{cid}/dismiss", dependencies=[Depends(require_admin)])
async def dismiss_lead(cid: str, request: Request):
    """Reject a junk/duplicate lead without contacting it."""
    c = await find_by_id(cid)
    if not c:
        raise error(404, "Not found")
    body = {}
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        pass
    c["subStatus"] = "dismissed"
    add_activity(c, "lead_dismissed", "Admin", body.get("reason") or "Lead dismissed from inbox (not pursued).")
    await upsert(c)
    return {"ok": True}


# ── CSV / bulk import (admin) ─────────────────────────────────────────────────
@router.post("/api/leads/import", dependencies=[Depends(require_admin)])
async def import_leads(request: Request):
    """Bulk import from a pasted CSV (``csv`` field) or a JSON ``rows`` array.

    Every row runs through the same canonical normalization + dedup as webhooks,
    so column headers can be named however the export tool named them.
    """
    body = await request.json()
    source = body.get("source") or "csv"
    rows: list[dict] = []
    if body.get("csv"):
        reader = csv.DictReader(io.StringIO(body["csv"]))
        rows = [dict(r) for r in reader]
    elif isinstance(body.get("rows"), list):
        rows = body["rows"]
    else:
        raise error(400, "Provide a 'csv' string or a 'rows' array.")

    created, merged, skipped, errors = 0, 0, 0, []
    for i, row in enumerate(rows):
        lead = to_canonical(row, source=source)
        try:
            r = await ingest_lead(lead)
        except ValueError as e:
            skipped += 1
            errors.append({"row": i + 1, "reason": str(e)})
            continue
        if r.get("created"):
            created += 1
        elif r.get("duplicate"):
            merged += 1
    return {"ok": True, "source": source, "total": len(rows),
            "created": created, "merged": merged, "skipped": skipped, "errors": errors}


# ── Settings status + connection helper (admin) ───────────────────────────────
@router.get("/api/leads/status", dependencies=[Depends(require_admin)])
async def leads_status(request: Request):
    """Per-source connection cards + the intake URL to paste into Zapier/Meta."""
    base = base_url(request)
    return {"sources": sources_status(),
            "intakeUrlTemplate": f"{base}/api/leads/intake/{{source}}",
            "secretConfigured": bool(os.environ.get("LEAD_WEBHOOK_SECRET"))}


@router.post("/api/leads/test", dependencies=[Depends(require_admin)])
async def test_lead(request: Request):
    """Inject a simulated lead so the inbox + pipeline are demoable end-to-end."""
    body = await request.json()
    source = body.get("source") or "generic"
    sample = body.get("lead") or {"full_name": "Test Driver", "email": "test.driver@example.com",
                                   "phone": "+15125550123", "campaign": "Demo import"}
    r = await ingest_lead(to_canonical(sample, source=source))
    return {"ok": True, "simulated": True, **r}
