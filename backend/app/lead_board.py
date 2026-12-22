"""Puts incoming leads (Meta, Indeed, Zapier, CSV) on the team's shared Leads pipeline.

A lead lands marked for review. Nothing here contacts a driver: only accepting
the lead does, and never when any record for that person says Do-Not-Contact.
"""
import re

from sqlalchemy import select

from . import workspace as ws
from .db import async_session
from .definitions import now_iso
from .models import WsItem
from .store import new_uuid, norm_phone, read_all

LEADS = "recruit.leads"
NEW, ATTEMPTING, LOST = "New lead", "Attempting contact", "Not qualified"  # LEAD_STAGE in web/src/pipes/stages.ts
_CLOSED = {LOST, "Moved to Hiring", "Archived"}
LABELS = {"meta": "Facebook & Instagram", "indeed": "Indeed", "generic": "Zapier", "import": "Import"}


def _pick(fields: dict, pattern: str) -> str:
    return next((str(v) for k, v in fields.items() if re.search(pattern, str(k), re.I) and v not in (None, "")), "")


def _event(kind: str, title: str, detail: str = "", user: str = "System", **extra) -> dict:
    return {"id": f"a_{new_uuid()[:12]}", "type": kind, "title": title, "detail": detail, "at": now_iso(), "user": user, **extra}


def _source(candidate: dict) -> str:
    source = candidate.get("source") or "other"
    return "import" if source == "csv" else source


def to_board(c: dict) -> dict:
    """A candidate from intake, in the shape the pipeline uses. Unknown facts stay blank, never guessed."""
    block = (c.get("sources") or [{}])[0] or {}
    fields = block.get("customFields") or {}
    cdl = re.search(r"\b(?:class[\s_-]*)?([abc])\b", _pick(fields, r"cdl|licen[sc]e"), re.I)
    years = re.search(r"\d+", _pick(fields, r"experience"))
    source = _source(c)
    created = c.get("createdAt") or now_iso()
    campaign = block.get("campaign") or ""
    return {
        "id": c["id"], "intakeId": c["id"], "review": True, "campaign": campaign,
        "name": c.get("name") or "Unnamed lead", "phone": c.get("phone") or "", "email": c.get("email") or "",
        "location": _pick(fields, r"^location$") or ", ".join(x for x in (_pick(fields, r"^city$"), _pick(fields, r"^state$")) if x),
        "licenseType": f"Class {cdl.group(1).upper()}" if cdl else "", "experienceYears": int(years.group()) if years else None,
        "availability": "", "source": source, "stageName": NEW, "ownerId": "", "interest": "unknown", "carrier": "", "lane": "",
        "consent": {"status": "not_asked", "at": None, "channel": None, "doNotContact": False},
        "nextAction": {"title": "Review lead", "assignee": "", "due": created, "priority": "high", "status": "open"},
        "annaSummary": "", "screening": {"cdlValid": None, "mvrClear": None, "medical": None, "notes": ""},
        "documents": [{"name": n, "status": "missing"} for n in ("Driver Application", "CDL", "Medical Card")],
        "tasks": [], "decision": None, "closeReason": None, "archived": False, "archiveReport": None, "canContactAgain": True,
        "previousApplication": None, "flags": [], "createdAt": created, "stageSince": created, "example": False,
        "convertedTo": None, "convertedAt": None, "lostFrom": None,
        "activities": [{**_event("lead", f"Lead received from {LABELS.get(source, source)}", f"Campaign: {campaign}" if campaign else ""), "at": created}],
    }


def _same_person(a: dict, phone: str, email: str) -> bool:
    p, e = norm_phone(phone), (email or "").strip().lower()
    return bool((p and norm_phone(a.get("phone") or "") == p) or (e and (a.get("email") or "").strip().lower() == e))


async def _rows(s) -> list[WsItem]:
    return list((await s.execute(select(WsItem).where(WsItem.collection == LEADS))).scalars().all())


def _linked(rows: list[WsItem], cid: str) -> WsItem | None:
    return next((r for r in rows if r.id == cid or (r.data or {}).get("intakeId") == cid), None)


async def publish(c: dict, again: bool = False) -> None:
    """Show an incoming lead to the team. ``again``: someone QuickHire already knew applied once more."""
    async with ws.LOCK, async_session() as s:
        await ws.hold(s)
        rows = await _rows(s)
        row = _linked(rows, c["id"])
        live = [r for r in rows if not r.deleted and r.data]
        if row:
            if again and not row.deleted:
                source = ((c.get("sources") or [{}])[-1] or {}).get("channel") or ""
                note = _event("lead", f"Applied again via {LABELS.get(source, source)}")
                await ws.write(s, LEADS, row.id, {**row.data, "activities": [note, *(row.data.get("activities") or [])]}, "intake")
                await s.commit()
            return  # already on the board, or a teammate deleted it: never bring it back
        if again and c.get("subStatus") != "new_unreviewed":
            return  # already being handled as a candidate; the new application is noted there
        lead = to_board(c)
        twins = [r for r in live if _same_person(r.data, lead["phone"], lead["email"])]
        blocked = any((r.data.get("consent") or {}).get("doNotContact") for r in twins)
        open_twin = next((r for r in twins if not r.data.get("archived") and not r.data.get("example") and r.data.get("stageName") not in _CLOSED), None)
        if open_twin and not blocked:
            data = {**open_twin.data, "intakeId": c["id"], "review": True, "activities": [*lead["activities"], *(open_twin.data.get("activities") or [])]}
            await ws.write(s, LEADS, open_twin.id, data, "intake")
        else:
            if blocked:
                lead["consent"] = {"status": "out", "at": now_iso(), "channel": None, "doNotContact": True}
                lead["activities"].insert(0, _event("consent", "Do-Not-Contact carried over", "This person opted out on an earlier record."))
            if twins:
                lead["flags"] = ["possible_duplicate"]
            await ws.write(s, LEADS, lead["id"], lead, "intake")
        await s.commit()


async def publish_waiting() -> None:
    """Leads still waiting for review from before they were shown on the pipeline."""
    async with async_session() as s:
        rows = await _rows(s)
    for c in await read_all():
        if c.get("subStatus") == "new_unreviewed" and c.get("sources") and not _linked(rows, c["id"]):
            await publish(c)


async def find(cid: str) -> dict | None:
    """The team's current record for an intake lead."""
    async with async_session() as s:
        row = _linked(await _rows(s), cid)
        return row.data if row and not row.deleted else None


async def do_not_contact(phone: str, email: str = "") -> bool:
    async with async_session() as s:
        return any((r.data.get("consent") or {}).get("doNotContact") and _same_person(r.data, phone, email)
                   for r in await _rows(s) if not r.deleted and r.data)


async def reviewed(cid: str, *, accepted: bool, by: str, owner: str = "", sent: list[str] = (), reason: str = "") -> None:
    """Record a review on the shared lead, keeping whatever teammates changed meanwhile."""
    async with ws.LOCK, async_session() as s:
        await ws.hold(s)
        row = _linked(await _rows(s), cid)
        if not row or row.deleted or not row.data:
            return
        lead = {**row.data, "review": False}
        events = []
        if accepted:
            lead["ownerId"] = lead.get("ownerId") or owner
            events.append(_event("lead", "Lead accepted", "Application link sent" if sent else "The application link couldn't be sent", by))
            events += [_event("comm", f"Outbound {ch} — application link", "", by, channel=ch, direction="outbound", outcome="sent", duration=0) for ch in sent]
            if lead.get("stageName") == NEW and sent:
                lead.update(stageName=ATTEMPTING, stageSince=now_iso())
            if (lead.get("nextAction") or {}).get("title") == "Review lead":
                lead["nextAction"] = {"title": "Call driver", "assignee": lead["ownerId"], "due": now_iso(), "priority": "high", "status": "open"}
        else:
            lead.update(lostFrom=lead.get("stageName"), stageName=LOST, stageSince=now_iso(), closeReason=reason, decision="not_acceptable")
            if lead.get("nextAction"):
                lead["nextAction"] = {**lead["nextAction"], "status": "done"}
            events.append(_event("decision", "Lead dismissed", reason, by))
        lead["activities"] = [*reversed(events), *(lead.get("activities") or [])]
        await ws.write(s, LEADS, row.id, lead, "intake")
        await s.commit()
