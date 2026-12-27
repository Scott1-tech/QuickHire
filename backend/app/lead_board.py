"""Puts incoming leads (Meta, Indeed, Zapier, CSV) on the team's shared Leads pipeline.

A lead lands marked for review. Nothing here contacts a driver: only accepting
the lead does, and never when any record for that person says Do-Not-Contact.
"""
import re

from sqlalchemy import or_, select

from . import people
from . import workspace as ws
from .db import async_session
from .definitions import now_iso
from .models import Person
from .people import LEADS, do_not_contact  # noqa: F401 - part of this module's interface
from .store import new_uuid, norm_phone, waiting_for_review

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


async def _linked(s, cid: str) -> Person | None:
    """The card of an online application, even if someone deleted it."""
    return (await s.execute(select(Person).where(Person.collection == LEADS, or_(Person.id == cid, Person.intake == cid)).order_by(Person.deleted).limit(1))).scalars().first()


async def publish(c: dict, again: bool = False) -> None:
    """Show an incoming lead to the team. ``again``: someone QuickHire already knew applied once more."""
    async with ws.writing() as s:
        # two forms from one driver at the same moment take turns
        await people.only_one(s, norm_phone(c.get("phone")), (c.get("email") or "").strip().lower())
        row = await _linked(s, c["id"])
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
        twins = await people.twins(s, lead["phone"], lead["email"], LEADS)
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
    for c in await waiting_for_review():
        async with async_session() as s:
            shown = await _linked(s, c["id"])
        if c.get("sources") and not shown:
            await publish(c)


async def find(cid: str) -> dict | None:
    """The team's current record for an intake lead."""
    async with async_session() as s:
        row = await _linked(s, cid)
        return row.data if row and not row.deleted else None


async def reviewed(cid: str, *, accepted: bool, by: str, owner: str = "", sent: list[str] = (), reason: str = "") -> None:
    """Record a review on the shared lead, keeping whatever teammates changed meanwhile."""
    async with ws.writing() as s:
        found = await _linked(s, cid)
        row = await ws.hold(s, LEADS, found.id) if found else None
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
