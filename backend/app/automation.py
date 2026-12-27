"""Automations: when something happens to a person or a document, do the next thing.

A change is noticed inside the transaction that saves it, so none is missed. It
becomes one ``AutomationRun`` per action, whose id names the rule, the record and
the occasion: the same occasion can never run twice. Messages wait at least a
minute, and before anything happens we check that the reason still holds, so
undoing a move also undoes what it would have caused.
"""
import asyncio
import hashlib
import re
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects import postgresql, sqlite

from . import accounts, companies, config, lead_board, messaging, people, store, tenancy
from . import workspace as ws
from .db import ALL_COMPANIES, async_session, one
from .definitions import now_iso
from .esign.engine import IN_FLIGHT
from .models import AutomationRule, AutomationRun, EsignEnvelope, Paper, Person
from .people import CLOSED, DRIVERS, LEADS, contact_at, place
from .people import ts as _ts

ENVELOPES, TASKS = "esign.envelopes", "tasks.items"
EVENTS = {"enter", "created", "signed", "declined"}
TIMED = {"stuck", "quiet", "expiring", "unsigned"}
ON_ENVELOPE = {"signed", "declined", "unsigned"}
ACTIONS = {"task", "text", "email", "assign", "sign"}
CONTACTING = {"text", "email", "sign"}
WORDS = {"first", "name", "recruiter", "company", "stage"}
UNDO_SECONDS = 60
LOOP_SECONDS = 20
FRESH = 24 * 3600  # older changes come from an import or a long offline spell, not from someone working
STALE = 600
SCAN_EVERY, PAGE, PAGES = 300, 300, 20
LATE = 600  # look back this far each time, for records that were still being saved
BATCH, AT_ONCE, BUDGET = 80, 8, 15  # runs read at a time, done side by side, and seconds spent per round
TEXT_HOURS = (8, 21)
_scanned = 0.0
_ticking = asyncio.Lock()


# ── reading records ──────────────────────────────────────────────────────────
def _live(d: dict | None) -> bool:
    return bool(d) and not d.get("archived") and not d.get("example") and not d.get("convertedTo")


def _expiring(d: dict, name: str) -> list[tuple[str, float]]:
    return [(x["name"], _ts(x["exp"])) for x in d.get("documents") or [] if x.get("exp") and x.get("name") and (not name or x["name"] == name)]


# ── rules ────────────────────────────────────────────────────────────────────
class BadRule(ValueError):
    pass


def _text(v, limit: int) -> str:
    return str(v or "").strip()[:limit]


def _number(v, low: int, high: int, what: str) -> int:
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise BadRule(f"{what} must be a number") from None
    if not low <= n <= high:
        raise BadRule(f"{what} must be between {low} and {high}")
    return n


def _message(v, limit: int) -> str:
    body = _text(v, limit)
    if not body:
        raise BadRule("Write the message")
    if unknown := [w for w in re.findall(r"\{(\w+)\}", body) if w not in WORDS]:
        raise BadRule(f"{{{unknown[0]}}} is not something we can fill in")
    return body


def clean(raw: dict) -> dict:
    """Keep only what a rule may hold. Raises BadRule with a message for the person."""
    when = raw.get("when") if isinstance(raw.get("when"), dict) else {}
    kind = when.get("type")
    if kind not in EVENTS | TIMED:
        raise BadRule("Choose when it should happen")
    w: dict = {"type": kind}
    if kind not in ON_ENVELOPE:
        w["pipe"] = _text(when.get("pipe"), 60) or "leads"
    if kind == "enter":
        w["stage"] = _text(when.get("stage"), 120)
        if not w["stage"]:
            raise BadRule("Choose a stage")
    if kind == "stuck":
        w["stage"] = _text(when.get("stage"), 120)
    if kind == "expiring":
        w["doc"] = _text(when.get("doc"), 120)
    if kind in TIMED:
        w["days"] = _number(when.get("days"), 1, 365, "Days")
    actions = []
    for a in (raw.get("actions") or [])[:5]:
        do = a.get("do") if isinstance(a, dict) else None
        if do == "task":
            title = _message(a.get("title"), 200)
            actions.append({"do": do, "title": title, "assignee": _text(a.get("assignee"), 12) or "owner", "days": _number(a.get("days", 0), 0, 365, "Due days"),
                            "priority": a.get("priority") if a.get("priority") in ("urgent", "high", "normal", "low") else "normal"})
        elif do == "text":
            actions.append({"do": do, "body": _message(a.get("body"), 600)})
        elif do == "email":
            actions.append({"do": do, "subject": _message(a.get("subject"), 200), "body": _message(a.get("body"), 6000)})
        elif do == "assign":
            actions.append({"do": do, "to": _text(a.get("to"), 12) or "turn"})
        elif do == "sign":
            if not _text(a.get("template"), 120):
                raise BadRule("Choose which documents to send")
            actions.append({"do": do, "template": _text(a.get("template"), 120), "templateName": _text(a.get("templateName"), 200)})
    if not actions:
        raise BadRule("Add at least one thing to do")
    if kind in ON_ENVELOPE and any(a["do"] in ("assign", "sign") for a in actions):
        raise BadRule("After a document event you can create a task, text or email")
    try:
        tz = ZoneInfo(_text(raw.get("tz"), 60) or "America/Chicago").key
    except (KeyError, ValueError, OSError):
        tz = "America/Chicago"
    return {"name": _text(raw.get("name"), 120) or "Automation", "when": w, "wait": _number(raw.get("wait") or 0, 0, 43200, "Wait"),
            "existing": bool(raw.get("existing")) and kind in TIMED, "actions": actions, "tz": tz}


async def list_rules() -> list[dict]:
    async with async_session() as s:
        return [_out(r) for r in (await s.execute(select(AutomationRule))).scalars().all()]


def _out(r: AutomationRule) -> dict:
    return {**r.data, "id": r.id, "enabled": r.enabled}


async def save_rule(rid: str, raw: dict, by: str) -> dict:
    data, enabled = clean(raw), raw.get("enabled") is not False
    async with async_session() as s:
        row = await one(s, AutomationRule, rid)
        old = row.data if row else {}
        restarted = not row or (enabled and not row.enabled) or old.get("when") != data["when"]
        data.update(createdBy=old.get("createdBy") or by, createdAt=old.get("createdAt") or now_iso(), updatedBy=by, updatedAt=now_iso(),
                    activeFrom=time.time() if restarted else old.get("activeFrom", 0))
        if not row:
            row = AutomationRule(id=rid)
            s.add(row)
        if restarted or (data["existing"] and not old.get("existing")):
            row.scanned, row.scanned_id = 0 if data["existing"] else data["activeFrom"], ""
        row.data, row.enabled = data, enabled
        await s.commit()
        return _out(row)


async def delete_rule(rid: str) -> None:
    async with async_session() as s:
        await s.execute(delete(AutomationRun).where(AutomationRun.rule_id == rid, AutomationRun.status.in_(("waiting", "job"))))
        await s.execute(delete(AutomationRule).where(AutomationRule.id == rid))
        await s.commit()


async def _enabled(s) -> list[dict]:
    return [_out(r) for r in (await s.execute(select(AutomationRule).where(AutomationRule.enabled.is_(True)))).scalars().all()]


# ── noticing ─────────────────────────────────────────────────────────────────
async def _queue(s, rule: dict, collection: str, iid: str, d: dict, occasion: str, note: str = "") -> int:
    insert = (sqlite if config.DATABASE_IS_SQLITE else postgresql).insert
    new = 0
    for i, action in enumerate(rule["actions"]):
        key = hashlib.sha256(f"{rule['id']}|{collection}|{iid}|{occasion}|{i}".encode()).hexdigest()[:40]
        # leave time to undo a move; a new lead can be shared out at once
        hold = 0 if rule["when"]["type"] != "enter" and action["do"] in ("task", "assign") else UNDO_SECONDS
        t = time.time()
        done = await s.execute(insert(AutomationRun).values(org_id=tenancy.current(), id=key, rule_id=rule["id"], status="waiting", due=t + max(hold, rule.get("wait", 0) * 60), updated=t, data={
            "rule": rule["name"], "c": collection, "record": iid, "name": d.get("name") or d.get("driverName") or d.get("title") or "", "do": action["do"],
            "occasion": occasion, "note": note, "at": now_iso()}).on_conflict_do_nothing())
        new += done.rowcount or 0
    return new


async def observe(s, collection: str, iid: str, before: dict | None, after: dict | None) -> None:
    """Called with every saved change, before it is committed."""
    if collection not in (LEADS, DRIVERS, ENVELOPES) or not after:
        return
    if collection == ENVELOPES:
        was, now = (before or {}).get("status"), after.get("status")
        kind = {"completed": "signed", "declined": "declined"}.get(now)
        if was == now or not was or not kind or after.get("selfSign"):
            return
        for rule in await _enabled(s):
            if rule["when"]["type"] == kind:
                await _queue(s, rule, collection, iid, after, now)
        return
    if not _live(after):
        return
    pipe, stage, since = place(collection, after)
    entered = not before or place(collection, before)[:2] != (pipe, stage)
    created, t = _ts(after.get("createdAt") or after.get("appliedAt")), time.time()
    for rule in await _enabled(s):
        w = rule["when"]
        if w["type"] in ON_ENVELOPE or w["pipe"] != pipe:
            continue
        if w["type"] in TIMED:
            # someone just entered a date that is already due; the scan has gone past it
            if before or created >= t - FRESH:
                was = {m[0] for m in _matches(rule, collection, iid, before, t)} if before else set()
                for occasion, _since, note in _matches(rule, collection, iid, after, t):
                    if occasion not in was and (before or w["type"] == "expiring"):
                        await _queue(s, rule, collection, iid, after, occasion, note)
            continue
        if not entered:
            continue
        start = max(rule.get("activeFrom", 0) - 120, time.time() - FRESH)
        if w["type"] == "enter" and w["stage"] == stage and _ts(since) >= start:
            await _queue(s, rule, collection, iid, after, f"enter:{stage}:{since}")
        if w["type"] == "created" and not before and created >= start:
            await _queue(s, rule, collection, iid, after, "created")


ws.observers.append(observe)


def _matches(rule: dict, collection: str, iid: str, d: dict, t: float) -> list[tuple[str, float, str]]:
    """Time-based reasons that hold now: (occasion, since when, note)."""
    w, days = rule["when"], rule["when"].get("days", 0) * 86400
    kind = w["type"]
    if collection == ENVELOPES:
        sent = _ts(d.get("sentAt"))
        ok = kind == "unsigned" and d.get("status") in IN_FLIGHT and not d.get("deletedAt") and not d.get("selfSign") and d.get("server") and sent and sent + days <= t
        return [("unsigned", sent + days, d.get("title") or "")] if ok else []
    if kind == "unsigned" or not _live(d):
        return []
    pipe, stage, since = place(collection, d)
    if pipe != w["pipe"] or stage in CLOSED:
        return []
    if kind == "stuck" and (not w["stage"] or w["stage"] == stage) and _ts(since) and _ts(since) + days <= t:
        return [(f"stuck:{stage}:{since}", _ts(since) + days, "")]
    if kind == "quiet" and (last := contact_at(d)) and last + days <= t:
        return [(f"quiet:{int(last)}", last + days, "")]
    if kind == "expiring":
        return [(f"expiring:{name}:{int(exp)}", exp - days, f"{name} expires {datetime.fromtimestamp(exp, timezone.utc):%b %-d, %Y}") for name, exp in _expiring(d, w["doc"]) if exp - days <= t < exp]
    return []


def _due(rule: dict, lo: float, hi: float):
    """(query, column) for what this rule waits for, coming due after ``lo`` and up to ``hi``.

    Each kind reads a small stretch of one index, however many people there are.
    """
    w, days = rule["when"], rule["when"]["days"] * 86400
    kind = w["type"]
    if kind == "unsigned":
        col, move = EsignEnvelope.sent, -days
        q = select(EsignEnvelope).where(EsignEnvelope.open, col > 0)
    elif kind == "expiring":
        col, move = Paper.exp, days
        q = select(Paper).where(Paper.pipe == w["pipe"], col > time.time(), *([Paper.name == w["doc"]] if w["doc"] else []))
    else:
        col, move = (Person.since if kind == "stuck" else Person.contact), -days
        stage = Person.stage == w["stage"] if kind == "stuck" and w["stage"] else Person.stage.not_in(CLOSED)
        q = select(Person).where(Person.live, Person.example.is_(False), Person.pipe == w["pipe"], stage, col > 0)
    return q.where(col > lo + move, col <= hi + move), col, move


def _name(row) -> str:
    return f"{row.person_id}|{row.key}" if isinstance(row, Paper) else row.id


async def _read(s, rows: list) -> list[tuple[str, str, dict]]:
    """The records behind what ``_due`` found."""
    if rows and isinstance(rows[0], Paper):
        found = {p.id: p.data for p in (await s.execute(select(Person).where(Person.collection == DRIVERS, Person.id.in_({r.person_id for r in rows})))).scalars()}
        return [(DRIVERS, r.person_id, found.get(r.person_id) or {}) for r in rows]
    return [(ENVELOPES if isinstance(r, EsignEnvelope) else r.collection, r.id, r.data or {}) for r in rows]


async def reach(rule: dict) -> tuple[int, list[str]]:
    """How many a time-based rule applies to right now, and the first few names."""
    q, col, _ = _due(rule, 0 if rule["when"]["type"] != "expiring" else time.time() - rule["when"]["days"] * 86400, time.time())
    async with async_session() as s:
        n = (await s.execute(select(func.count()).select_from(q.subquery()))).scalar() or 0
        first = await _read(s, list((await s.execute(q.order_by(col).limit(5))).scalars()))
    return n, [d.get("name") or d.get("driverName") or d.get("title") or "" for _, _, d in first]


async def scan() -> None:
    """Queue what has come due since last time, for each time-based rule of this company."""
    async with async_session() as s:
        rules = [(r.id, _out(r)) for r in (await s.execute(select(AutomationRule).where(AutomationRule.enabled))).scalars() if r.data["when"]["type"] in TIMED]
    for rid, rule in rules:
        for _ in range(PAGES):
            async with ws.writing() as s:
                await people.only_one(s, f"scan:{rid}")  # another copy of the app may be at it
                row = await one(s, AutomationRule, rid, lock=True)
                if not row or not row.enabled:
                    break
                now, last = time.time(), row.scanned_id
                q, col, move = _due(rule, row.scanned if last else max(0.0, row.scanned - LATE) if row.scanned else -1e12, now)
                key = Paper.person_id + "|" + Paper.key if rule["when"]["type"] == "expiring" else EsignEnvelope.id if rule["when"]["type"] == "unsigned" else Person.id
                if last:  # go on exactly where the last page stopped
                    q, col, move = _due(rule, -1e12, now)
                    q = q.where(or_(col > row.scanned + move, and_(col == row.scanned + move, key > last)))
                rows = list((await s.execute(q.order_by(col, key).limit(PAGE))).scalars())
                for collection, iid, d in {(c, i): (c, i, d) for c, i, d in await _read(s, rows)}.values():
                    for occasion, _since, note in _matches(rule, collection, iid, d, now):
                        await _queue(s, rule, collection, iid, d, occasion, note)
                full = len(rows) == PAGE
                row.scanned = getattr(rows[-1], col.key) - move if full else now
                row.scanned_id = _name(rows[-1]) if full else ""
                await s.commit()
            if not full:
                break


# ── doing ────────────────────────────────────────────────────────────────────
class Skip(Exception):
    """Not needed, or not allowed. Nothing went wrong."""


class Failed(Exception):
    """Should have happened and did not."""


class Later(Exception):
    def __init__(self, due: float):
        self.due = due


async def _set(run_id: str, status: str, detail: str = "", due: float | None = None, **extra) -> None:
    async with async_session() as s:
        row = await one(s, AutomationRun, run_id)
        if row:
            row.status, row.updated, row.data = status, time.time(), {**row.data, "detail": detail, "doneAt": now_iso(), **extra}
            if due:
                row.due = due
            await s.commit()


async def _claim(run_id: str, old: str, new: str = "working") -> bool:
    async with async_session() as s:
        res = await s.execute(update(AutomationRun).where(AutomationRun.id == run_id, AutomationRun.status == old).values(status=new, updated=time.time()))
        await s.commit()
        return res.rowcount == 1


async def _get(collection: str, iid: str) -> dict | None:
    async with async_session() as s:
        row = await one(s, ws.table(collection), collection, iid)
        return row.data if row and not row.deleted else None


async def _person(collection: str, d: dict) -> tuple[str, str, dict | None]:
    """The lead or driver behind a record; an envelope may be linked to one."""
    if collection != ENVELOPES:
        return collection, d["id"], d
    for c, key in ((DRIVERS, "driverId"), (LEADS, "leadId")):
        if d.get(key) and (p := await _get(c, d[key])):
            return c, p["id"], p
    return "", "", None


def _owner_code(collection: str, d: dict | None, users: list) -> str:
    if not d:
        return ""
    if collection == LEADS:
        return d.get("ownerId") or ""
    return next((u.code for u in users if u.name == d.get("ownerName")), "")


async def _fill(body: str, collection: str, d: dict, users: list) -> str:
    code = _owner_code(collection, d, users)
    company = d.get("carrier") or await companies.name()
    names = {"name": d.get("name") or "", "first": (str(d.get("name") or "").split() or ["there"])[0], "company": company, "stage": place(collection, d)[1],
             "recruiter": next((u.name.split()[0] for u in users if u.code == code and u.name), "") or f"the {company} team"}
    return re.sub(r"\{(\w+)\}", lambda m: str(names.get(m.group(1), "")), body)


def _still(run: dict, rule: dict, d: dict) -> None:
    """The reason must still hold when we act."""
    kind = rule["when"]["type"]
    if run["c"] == ENVELOPES:
        if kind == "unsigned" and d.get("status") not in IN_FLIGHT:
            raise Skip("The document was finished in the meantime")
        return
    if not _live(d):
        raise Skip("No longer in the pipelines")
    _pipe, stage, since = place(run["c"], d)
    if kind in ("enter", "stuck") and run["occasion"] != f"{kind}:{stage}:{since}":
        raise Skip("Moved on before it ran")
    if kind == "quiet" and run["occasion"] != f"quiet:{int(contact_at(d))}":
        raise Skip("Someone was in touch in the meantime")
    if kind == "expiring" and run["occasion"] not in {f"expiring:{n}:{int(e)}" for n, e in _expiring(d, "")}:
        raise Skip("The document was renewed in the meantime")


async def _may_contact(collection: str, d: dict, channel: str) -> None:
    if (d.get("consent") or {}).get("doNotContact") or await lead_board.do_not_contact(d.get("phone") or "", d.get("email") or ""):
        raise Skip("Marked Do-Not-Contact")
    if collection == LEADS and d.get("review"):
        raise Skip("New lead: a person has to review it first")
    if collection == LEADS and channel == "text" and (d.get("consent") or {}).get("status") != "in":
        raise Skip("No consent to text is recorded for this lead")


def _text_time(tz: str) -> None:
    now = datetime.now(ZoneInfo(tz))
    if TEXT_HOURS[0] <= now.hour < TEXT_HOURS[1]:
        return
    morning = now.replace(hour=TEXT_HOURS[0], minute=5, second=0, microsecond=0)
    raise Later((morning if now.hour < TEXT_HOURS[0] else morning + timedelta(days=1)).timestamp())


async def _note(collection: str, iid: str, title: str, detail: str = "", patch=None, message: dict | None = None) -> None:
    """Record on the person's timeline what was done for them."""
    async with ws.writing() as s:
        row = await ws.hold(s, collection, iid)
        if row and not row.deleted and row.data:
            event = {"id": f"a_{store.new_uuid()[:12]}", "type": "automation", "title": title, "detail": detail[:1500], "at": now_iso(), "user": "Automation"}
            d = {**row.data, "activities": [event, *(row.data.get("activities") or [])]}
            await ws.write(s, collection, iid, {**d, **(patch(d) if patch else {})}, "Automation")
        if message:
            mid = f"m_{store.new_uuid()[:12]}"
            await ws.write(s, "comms.messages", mid, {"id": mid, "contactId": iid, "direction": "outbound", "read": True, "needsReply": False, "attachments": [], "recruiter": "Automation",
                                                      "from": "", "via": "", "status": "sent", "time": now_iso(), **message}, "Automation")
        await s.commit()


async def _least_busy(s, users: list) -> object | None:
    team = [u for u in users if u.status == "active" and u.role == "recruiter"] or [u for u in users if u.status == "active"]
    load = dict((await s.execute(select(Person.owner, func.count()).where(Person.live, Person.pipe == "leads", Person.stage.not_in(CLOSED), Person.owner.in_([u.code for u in team])).group_by(Person.owner))).tuples().all())
    return min(team, key=lambda u: (load.get(u.code, 0), u.code)) if team else None


async def _do(run_id: str, run: dict, rule: dict, action: dict) -> str:
    d = await _get(run["c"], run["record"])
    if not d:
        raise Skip("The record was deleted")
    _still(run, rule, d)
    users = await accounts.all_users()
    collection, pid, person = await _person(run["c"], d)
    who = person or {"name": d.get("driverName") or d.get("title") or ""}
    do = action["do"]
    if do == "task":
        code = _owner_code(collection, person, users) if action["assignee"] == "owner" else action["assignee"]
        active = {u.code for u in users if u.status == "active"}
        if code not in active:
            code = next((u.code for u in users if u.status == "active" and u.role in ("owner", "manager")), "")
        today = datetime.now(ZoneInfo(rule["tz"])).date()
        title = await _fill(action["title"], collection, who, users)
        tid = "auto_" + run_id[:24]
        task = {"id": tid, "title": title, "description": run.get("note") or "", "status": "todo", "assignee": code, "priority": action["priority"],
                "due": (today + timedelta(days=action["days"])).isoformat(), "start": None, "relatedType": "driver" if collection == DRIVERS else "candidate", "related": who.get("name") or None,
                "recordKind": {LEADS: "lead", DRIVERS: "driver"}.get(collection), "recordId": pid or None, "carrier": who.get("carrier") or None, "source": "automation", "tags": [],
                "checklist": [], "subtasks": [], "comments": [], "attachments": [], "watching": False, "createdBy": rule["name"], "createdDate": today.isoformat(),
                "activity": [{"id": "a0", "text": "created this task", "who": rule["name"], "time": now_iso()}]}
        async with ws.writing() as s:
            await ws.write(s, TASKS, tid, task, "Automation")
            await s.commit()
        if pid:
            await _note(collection, pid, f"Task created: {title}", rule["name"])
        return f"Task: {title}"
    if not person:
        raise Skip("The document is not linked to a driver")
    if do == "assign":
        async with async_session() as s:
            user = await _least_busy(s, users) if action["to"] == "turn" else next((u for u in users if u.code == action["to"] and u.status == "active"), None)
        if not user:
            raise Failed("Nobody on the team can take this")
        if _owner_code(collection, person, users):
            raise Skip("Someone already has this person")
        await _note(collection, pid, f"Assigned to {user.name}", rule["name"],
                    lambda x: {"ownerId": user.code, "nextAction": {**(x.get("nextAction") or {}), "assignee": user.code}} if collection == LEADS else {"ownerName": user.name})
        return f"Given to {user.name}"
    await _may_contact(collection, person, do)
    if do == "sign":
        raise Later(0)  # built in a browser, see next_job
    body = await _fill(action["body"], collection, person, users)
    if do == "text":
        if not person.get("phone"):
            raise Failed("No phone number")
        _text_time(rule["tz"])
        res = await messaging.deliver_sms(person["phone"], body)
        message = {"channel": "sms", "to": person["phone"], "body": body}
    else:
        if not person.get("email"):
            raise Failed("No email address")
        subject = await _fill(action["subject"], collection, person, users)
        res = await messaging.deliver_plain(person["email"], subject, body)
        message = {"channel": "email", "to": person["email"], "subject": subject, "body": body}
    if not res.get("sent"):
        reason = res.get("reason") or "It could not be sent"
        raise (Skip if "opted out" in reason else Failed)(reason)
    await _note(collection, pid, "Text sent automatically" if do == "text" else "Email sent automatically", body, message=message)
    return ("Text" if do == "text" else "Email") + " sent"


async def _run(run_id: str) -> None:
    if not await _claim(run_id, "waiting"):
        return  # another copy of the app has it
    async with async_session() as s:
        row = await one(s, AutomationRun, run_id)
        rule_row = await one(s, AutomationRule, row.rule_id)
        run = dict(row.data)
    try:
        rule = _out(rule_row) if rule_row else None
        action = next((a for a in rule["actions"] if a["do"] == run["do"] and _is(run_id, rule, run, a)), None) if rule else None
        if not rule or not rule["enabled"] or not action:
            raise Skip("The automation was switched off or changed")
        await _set(run_id, "done", await _do(run_id, run, rule, action))
    except Skip as e:
        await _set(run_id, "skipped", str(e))
    except Failed as e:
        await _set(run_id, "failed", str(e))
    except Later as e:
        if e.due:
            await _set(run_id, "waiting", "Waiting for texting hours, 8 AM to 9 PM", due=e.due)
        else:
            await _set(run_id, "job", "Goes out when someone on the team has QuickHire open", template=action["template"], templateName=action["templateName"])
    except Exception as e:  # noqa: BLE001 - it may have gone out, so never repeat it by itself
        print(f"ERROR: automation run {run_id} failed: {type(e).__name__}: {e}")
        await _set(run_id, "failed", "Something went wrong. Check before trying again.")


def _is(run_id: str, rule: dict, run: dict, action: dict) -> bool:
    i = rule["actions"].index(action)
    return hashlib.sha256(f"{rule['id']}|{run['c']}|{run['record']}|{run['occasion']}|{i}".encode()).hexdigest()[:40] == run_id


async def run_due() -> None:
    """Do everything of this company that is due, a few side by side."""
    stop, lane = time.monotonic() + BUDGET, asyncio.Semaphore(1 if config.DATABASE_IS_SQLITE else AT_ONCE)

    async def go(rid: str) -> None:
        async with lane:
            await _run(rid)
    while time.monotonic() < stop:
        async with async_session() as s:
            ids = (await s.execute(select(AutomationRun.id).where(AutomationRun.status == "waiting", AutomationRun.due <= time.time()).order_by(AutomationRun.due).limit(BATCH))).scalars().all()
        await asyncio.gather(*(go(rid) for rid in ids))
        if len(ids) < BATCH:
            break


async def _each(orgs, work) -> None:
    """One company after another; trouble in one does not stop the next."""
    for org in orgs:
        try:
            async with companies.working_for(org):
                await work()
        except Exception as e:  # noqa: BLE001
            print(f"WARNING: automations of {org} could not run: {type(e).__name__}: {e}")


async def tick() -> None:
    """Look for what is due, in every company. Safe to call often and from several copies at once."""
    global _scanned
    if _ticking.locked():
        return
    async with _ticking:
        running = set(await companies.active())
        if time.monotonic() - _scanned >= SCAN_EVERY or not _scanned:
            _scanned = time.monotonic()
            async with async_session() as s:
                orgs = (await s.execute(select(AutomationRule.org_id).where(AutomationRule.enabled).distinct(), execution_options=ALL_COMPANIES)).scalars().all()
            await _each(sorted(running & set(orgs)), scan)
        t = time.time()
        async with async_session() as s:
            await s.execute(update(AutomationRun).where(AutomationRun.status == "working", AutomationRun.updated < t - STALE).values(status="failed", updated=t), execution_options={**ALL_COMPANIES, "synchronize_session": False})
            await s.commit()
            orgs = (await s.execute(select(AutomationRun.org_id).where(AutomationRun.status == "waiting", AutomationRun.due <= t).distinct(), execution_options=ALL_COMPANIES)).scalars().all()
        await _each(sorted(running & set(orgs)), run_due)


async def _weekly() -> None:
    from . import weekly  # it uses this module
    await _each(await weekly.subscribers(), weekly.tick)


async def everything() -> None:
    await tick()
    await _weekly()


async def loop() -> None:
    while True:
        await asyncio.sleep(LOOP_SECONDS)
        try:
            await everything()
        except Exception as e:  # noqa: BLE001
            print(f"WARNING: automations could not run: {e}")


# ── documents, which a teammate's browser fills in and sends ─────────────────
async def next_job(user) -> dict | None:
    """Hand one waiting packet to this browser: the owner's first, anyone's after two minutes."""
    async with async_session() as s:
        rows = (await s.execute(select(AutomationRun).where(AutomationRun.status == "job").order_by(AutomationRun.updated).limit(BATCH))).scalars().all()
    if not rows:
        return None
    users = await accounts.all_users()
    for row in rows:
        d = await _get(row.data["c"], row.data["record"])
        if d and time.time() - row.updated < 120 and _owner_code(row.data["c"], d, users) not in ("", user.code):
            continue
        async with async_session() as s:
            rule_row = await one(s, AutomationRule, row.rule_id)
        if not await _claim(row.id, "job"):
            continue
        try:
            if not d or not rule_row or not rule_row.enabled:
                raise Skip("The automation was switched off or the record was deleted")
            _still(row.data, _out(rule_row), d)
            await _may_contact(row.data["c"], d, "sign")
        except Skip as e:
            await _set(row.id, "skipped", str(e))
            continue
        return {"id": row.id, "record": row.data["record"], "kind": "lead" if row.data["c"] == LEADS else "driver", "name": row.data["name"], "template": row.data["template"], "templateName": row.data.get("templateName") or ""}
    return None


async def finish_job(run_id: str, ok: bool, detail: str, skipped: bool = False) -> None:
    async with async_session() as s:
        row = await one(s, AutomationRun, run_id)
        if not row or row.status != "working" or row.data.get("do") != "sign":
            return
        run = row.data
    await _set(run_id, "done" if ok else "skipped" if skipped else "failed", detail[:500])
    await _note(run["c"], run["record"], f"{run.get('templateName') or 'Documents'}: {'sent for signature' if ok else 'not sent'}", detail[:500])


async def retry(run_id: str) -> bool:
    async with async_session() as s:
        res = await s.execute(update(AutomationRun).where(AutomationRun.id == run_id, AutomationRun.status == "failed", AutomationRun.rule_id != "weekly").values(status="waiting", due=time.time(), updated=time.time()))
        await s.commit()
        return res.rowcount == 1


async def recent(limit: int = 100) -> list[dict]:
    async with async_session() as s:
        rows = (await s.execute(select(AutomationRun).order_by(AutomationRun.updated.desc()).limit(limit))).scalars().all()
        return [{"id": r.id, "ruleId": r.rule_id, "status": r.status, "due": r.due, "updated": r.updated, **{k: r.data.get(k) for k in ("rule", "name", "do", "detail", "note", "record", "c")}} for r in rows]


async def counts(days: int = 30) -> dict[str, dict[str, int]]:
    async with async_session() as s:
        rows = (await s.execute(select(AutomationRun.rule_id, AutomationRun.status, func.count()).where(AutomationRun.updated > time.time() - days * 86400).group_by(AutomationRun.rule_id, AutomationRun.status))).all()
    out: dict[str, dict[str, int]] = {}
    for rid, status, n in rows:
        out.setdefault(rid, {})[status] = n
    return out
