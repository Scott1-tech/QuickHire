"""Sync API: teammates push their changes and pull everyone else's."""
import json
import time
from html import escape

from fastapi import APIRouter, Depends, Request

from .. import automation, config, messaging
from .. import people as folk
from .. import workspace as ws
from ..deps import require_user
from ..errors import error
from ..files import file_stream
from ..esign.engine import EMAIL
from ..esign.service import shared_view, spawn, staff_edit

router = APIRouter()
_ticked = 0.0


def _keep_going() -> None:
    global _ticked
    if config.SERVERLESS and time.monotonic() - _ticked > 20:
        _ticked = time.monotonic()  # nothing runs between requests there, so people being online drives it
        spawn(automation.everything())


@router.get("/api/workspace/changes")
async def pull(since: str = "0", people: int = 1, _user=Depends(require_user)):
    _keep_going()
    return await ws.changes(since, with_people=bool(people))


@router.post("/api/workspace/poll")
async def poll(request: Request, _user=Depends(require_user)):
    """For browsers that hold only some people: what is new, and which of theirs changed."""
    _keep_going()
    try:
        b = await request.json()
        have = b.get("have") or {}
        assert isinstance(have, dict)
    except (ValueError, AttributeError, AssertionError):
        raise error(400, "Invalid request") from None
    res = await ws.changes(str(b.get("since") or "0"), with_people=False)
    return {**res, "people": [] if res["more"] else await folk.newer(have)}


async def _body(request: Request) -> dict:
    try:
        b = await request.json()
    except ValueError:
        b = None
    if not isinstance(b, dict):
        raise error(400, "Invalid request")
    return b


@router.post("/api/workspace/older")
async def older(request: Request, _user=Depends(require_user)):
    b = await _body(request)
    if b.get("c") not in ws.GROWING:
        raise error(400, "Unknown collection")
    try:
        before = float(b.get("before") or 0)
    except (TypeError, ValueError):
        raise error(400, "Invalid request") from None
    return await ws.older(b["c"], before, str(b.get("q") or "")[:80])


@router.post("/api/workspace/about")
async def about(request: Request, _user=Depends(require_user)):
    b = await _body(request)
    ids, files = ([str(x) for x in b.get(k) or [] if x][:200] if isinstance(b.get(k) or [], list) else [] for k in ("ids", "files"))
    return {"items": await ws.about(ids, files)}


@router.post("/api/workspace/push")
async def push(request: Request, user=Depends(require_user)):
    try:
        items = (await request.json())["items"]
        assert isinstance(items, list) and len(items) <= 200
    except (ValueError, KeyError, TypeError, AssertionError):
        raise error(400, "Send up to 200 items")
    for it in items:
        if not isinstance(it, dict) or it.get("c") not in ws.COLLECTIONS or not ws.ID_RE.match(str(it.get("id") or "")):
            raise error(400, "Unknown collection or invalid id")
        if it.get("data") is not None and (not isinstance(it["data"], dict) or len(json.dumps(it["data"])) > ws.MAX_ITEM):
            raise error(413, f"Record {it['id']} is too large")
    done = {}
    async with ws.writing() as s:
        # always in the same order, so two people saving the same records never wait for each other
        for n, it in sorted(enumerate(items), key=lambda x: (x[1]["c"], x[1]["id"])):
            results = done[n] = []
            row = await ws.hold(s, it["c"], it["id"])
            base, data = int(it.get("base") or 0), it.get("data")
            if row and row.rev != base and not (row.deleted and not base):
                results.append({**ws.out(row), "conflict": True})
                continue
            if it["c"] == "esign.envelopes":
                kept = await staff_edit(s, it["id"], data)
                if kept is not None:  # sent envelopes belong to the server
                    results.append({**ws.out(await ws.write(s, it["c"], it["id"], shared_view(kept), user.name)), "conflict": True})
                    continue
            if data is None and it["c"] in ws.LOGS:  # an older page letting go of what it no longer shows
                results.append({"c": it["c"], "id": it["id"], "rev": row.rev if row else 0})
                continue
            if not row and data is None:
                results.append({"c": it["c"], "id": it["id"], "rev": 0})
                continue
            row = await ws.write(s, it["c"], it["id"], data, user.name, it.get("x") if isinstance(it.get("x"), dict) else None)
            results.append({"c": it["c"], "id": it["id"], "rev": row.rev})
        await s.commit()
    return {"results": [r for n in range(len(items)) for r in done[n]]}


@router.put("/api/workspace/blobs/{bid}")
async def upload(bid: str, request: Request, user=Depends(require_user)):
    if not ws.ID_RE.match(bid) or bid.startswith(("signed_", "att_", "cand_")):
        raise error(400, "Invalid file id")
    data = await read_limited(request, ws.MAX_BLOB)
    try:
        return {"id": bid, "sha256": await ws.put_blob(bid, request.headers.get("content-type") or "application/octet-stream", data, user.name)}
    except ValueError as e:
        raise error(409, str(e))


@router.get("/api/workspace/blobs/{bid}")
async def download(bid: str, _user=Depends(require_user)):
    b = await ws.get_blob(bid)
    if not b:
        raise error(404, "File not found")
    return file_response(b.bytes, b.type, b.id)


@router.post("/api/messages/sms")
async def send_sms(request: Request, user=Depends(require_user)):
    try:
        b = await request.json()
        to, body = str(b["to"]).strip()[:40], str(b["body"]).strip()[:1600]
    except (ValueError, KeyError, TypeError):
        raise error(400, "Send a phone number and a message")
    if not to or not body:
        raise error(400, "Send a phone number and a message")
    res = await messaging.deliver_sms(to, body)
    if not res.get("sent"):
        raise error(502, res.get("reason") or "The message could not be sent")
    return {"sent": True}


@router.post("/api/messages/email")
async def send_email(request: Request, user=Depends(require_user)):
    try:
        b = await request.json()
        to, subject, body = (str(b[k]).strip() for k in ("to", "subject", "body"))
    except (ValueError, KeyError, TypeError):
        raise error(400, "Send an address, a subject and a message")
    if not EMAIL.match(to) or not body:
        raise error(400, "This person has no email address" if not to else "Write a message to a valid address")
    res = await messaging.deliver_email(to, subject[:300] or "(no subject)", f'<div style="font-family:Arial,sans-serif;white-space:pre-wrap">{escape(body[:20000])}</div>', body[:20000], reply_to=user.email)
    if not res.get("sent"):
        raise error(502, res.get("reason") or "The email could not be sent")
    return {"sent": True}


async def read_limited(request: Request, limit: int) -> bytes:
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > limit:
            raise error(413, f"Files can be up to {limit // 1024 // 1024} MB")
    if not data:
        raise error(400, "The file is empty")
    return bytes(data)


def file_response(data: bytes, kind: str, name: str):
    # Uploaded files are never rendered on our own origin.
    return file_stream(data, media_type=kind, headers={"Content-Disposition": f'attachment; filename="{name}"', "X-Content-Type-Options": "nosniff",
                                                    "Content-Security-Policy": "sandbox", "Cache-Control": "private, no-store"})
