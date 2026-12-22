"""Puts leads that arrive on the server onto the team's shared board.

The board is the ``recruit.leads`` collection of the workspace, so a lead shows
up for everyone within seconds and edits go through the normal sync. The
candidate record stays the source for the application link and its files.
Nothing here ever contacts a driver.
"""
import re
import secrets

from sqlalchemy import select

from . import workspace as ws
from .db import async_session
from .definitions import now_iso
from .models import WsItem
from .store import kv_get, kv_set, norm_phone, read_all

LABEL = {"meta": "Facebook / Instagram", "indeed": "Indeed", "generic": "a connected app", "csv": "a CSV import"}
LEADS, DRIVERS = "recruit.leads", "hire.drivers"


def label(source: str | None) -> str:
    return LABEL.get(source or "", source or "a connected app")


def _answer(fields: dict, pattern: str) -> str:
    return next((str(v) for k, v in fields.items() if re.search(pattern, str(k), re.I)), "")


def read_answers(fields: dict) -> dict:
    """What the form said about the driver. Anything unclear stays unknown."""
    out = {"licenseType": "", "experienceYears": None, "location": ""}
    cdl = _answer(fields, r"\b(cdl|licen[cs]e)\b|cdl|licen[cs]e")
    if re.fullmatch(r"\s*(no|none|no cdl|false)\s*", cdl, re.I):
        out["licenseType"] = "No CDL"
    elif m := re.search(r"(?:class[\s_-]*)?\b([ABC])\b", cdl, re.I):
        out["licenseType"] = f"Class {m.group(1).upper()}"
    years = _answer(fields, r"experience|years")
    if m := re.search(r"\d{1,2}", years):
        out["experienceYears"] = 0 if re.search(r"less|under|<", years, re.I) else int(m.group(0))
    elif re.fullmatch(r"\s*(no|none)\s*", years, re.I):
        out["experienceYears"] = 0
    place = [_answer(fields, r"^(city|location)$"), _answer(fields, r"^(state|province)$")]
    out["location"] = ", ".join(p for p in place if p)[:80]
    return out


def _activity(title: str, detail: str = "", kind: str = "lead") -> dict:
    return {"id": "a_" + secrets.token_hex(5), "type": kind, "title": title, "detail": detail[:1500], "at": now_iso(), "user": "System"}


def _next(title: str) -> dict:
    return {"title": title, "assignee": "", "due": now_iso(), "priority": "high", "status": "open"}


def _received(c: dict, block: dict) -> dict:
    said = [f"{str(k).replace('_', ' ')}: {v}" for k, v in (block.get("customFields") or {}).items() if k not in ("id", "created_time", "form_id")]
    parts = ([f"Campaign: {block['campaign']}"] if block.get("campaign") else []) + said
    return _activity(f"Lead received from {label(block.get('channel'))}", "\n".join(parts))


def lead_from(c: dict) -> dict:
    """A board lead with only what the form really told us."""
    block = (c.get("sources") or [{}])[0]
    at = c.get("createdAt") or now_iso()
    return {
        "id": "in_" + c["id"], "intakeId": c["id"], "name": c.get("name") or "Unnamed lead", "phone": c.get("phone") or "", "email": c.get("email") or "",
        **read_answers(block.get("customFields") or {}), "availability": "unknown", "source": c.get("source") or block.get("channel") or "generic",
        "campaign": block.get("campaign") or "", "stageName": "New lead", "ownerId": "", "interest": "unknown",
        "consent": {"status": "not_asked", "at": None, "channel": None, "doNotContact": False},
        "nextAction": _next("Call this new lead"), "annaSummary": "", "screening": {"cdlValid": None, "mvrClear": None, "medical": None, "notes": ""},
        "documents": [{"name": n, "status": "missing"} for n in ("Driver Application", "CDL", "Medical Card")],
        "tasks": [], "decision": None, "closeReason": None, "archived": False, "archiveReport": None, "canContactAgain": True, "previousApplication": None,
        "carrier": "", "flags": [], "createdAt": at, "stageSince": at, "activities": [_received(c, block)],
        "example": False, "convertedTo": None, "convertedAt": None, "lostFrom": None, "lane": "",
    }


def _same(d: dict, c: dict) -> bool:
    phone, email = norm_phone(c.get("phone")), (c.get("email") or "").lower()
    return d.get("intakeId") == c["id"] or bool(phone and norm_phone(d.get("phone")) == phone) or bool(email and (d.get("email") or "").lower() == email)


async def _find(s, c: dict) -> tuple[WsItem | None, WsItem | None]:
    rows = (await s.execute(select(WsItem).where(WsItem.collection.in_((LEADS, DRIVERS)), WsItem.deleted.is_(False)))).scalars().all()
    hits = [r for r in rows if r.data and _same(r.data, c)]
    hits.sort(key=lambda r: r.data.get("intakeId") != c["id"])
    return next((r for r in hits if r.collection == LEADS), None), next((r for r in hits if r.collection == DRIVERS), None)


async def receive(c: dict, block: dict) -> None:
    """Show a new lead, or note on the person we already have that they applied again."""
    async with ws.LOCK, async_session() as s:
        await ws.hold(s)
        lead, driver = await _find(s, c)
        if driver:
            d = {**driver.data, "activities": [_received(c, block), *(driver.data.get("activities") or [])]}
            await ws.write(s, DRIVERS, driver.id, d, "Lead intake")
        elif lead:
            d = {**lead.data, "intakeId": lead.data.get("intakeId") or c["id"], "activities": [_received(c, block), *(lead.data.get("activities") or [])]}
            blocked = (d.get("consent") or {}).get("doNotContact")
            if not blocked and not d.get("convertedTo"):
                d["nextAction"] = _next("Applied again: call them")
                if d.get("archived") and d.get("canContactAgain", True):
                    d.update(archived=False, closeReason=None, decision=None, stageName="New lead", stageSince=now_iso())
            await ws.write(s, LEADS, lead.id, d, "Lead intake")
        else:
            new = lead_from(c)
            await ws.write(s, LEADS, new["id"], new, "Lead intake")
        await s.commit()


async def note(c: dict, title: str, detail: str = "", by: str = "System", **patch) -> None:
    """Record something that happened to an intake lead on its card, if it has one."""
    async with ws.LOCK, async_session() as s:
        await ws.hold(s)
        lead, driver = await _find(s, c)
        row = lead or driver
        if row:
            d = {**row.data, "activities": [{**_activity(title, detail), "user": by}, *(row.data.get("activities") or [])]}
            if row is lead:
                d.update(patch)
            await ws.write(s, row.collection, row.id, d, by)
            await s.commit()


async def do_not_contact(phone: str) -> bool:
    n = norm_phone(phone)
    async with async_session() as s:
        rows = (await s.execute(select(WsItem).where(WsItem.collection == LEADS, WsItem.deleted.is_(False)))).scalars().all()
    return any((r.data or {}).get("consent", {}).get("doNotContact") and norm_phone(r.data.get("phone")) == n for r in rows)


async def known_numbers() -> set[str]:
    async with async_session() as s:
        rows = (await s.execute(select(WsItem).where(WsItem.collection.in_((LEADS, DRIVERS)), WsItem.deleted.is_(False)))).scalars().all()
    return {n for r in rows if (n := norm_phone((r.data or {}).get("phone")))}


async def backfill() -> int:
    """Once: put leads that arrived before the shared board existed onto it."""
    if await kv_get("leads_on_board"):
        return 0
    n = 0
    for c in await read_all():
        if c.get("sources") and c.get("subStatus") == "new_unreviewed":
            async with async_session() as s:
                lead, driver = await _find(s, c)
            if not lead and not driver:
                await receive(c, c["sources"][0])
                n += 1
    await kv_set("leads_on_board", now_iso())
    return n
