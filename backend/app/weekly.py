"""The Monday email: last week next to the week before, for chosen teammates."""
import json
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from . import accounts, config, messaging, store
from .automation import CLOSED, DRIVERS, ENVELOPES, LEADS, _last_contact, _live, _ts
from .db import async_session
from .definitions import now_iso
from .models import AutomationRun, WsItem

KEY, HOUR = "report:weekly", 7


async def settings() -> dict:
    raw = await store.kv_get(KEY)
    return json.loads(raw) if raw else {"enabled": False, "to": [], "tz": "America/Chicago"}


async def save(b: dict) -> dict:
    team = {u.code for u in await accounts.all_users() if u.status == "active"}
    to = [c for c in b.get("to") or [] if c in team]
    if b.get("enabled") and not to:
        raise ValueError("Choose at least one teammate")
    try:
        tz = ZoneInfo(str(b.get("tz") or "")[:60]).key
    except (KeyError, ValueError, OSError):
        tz = "America/Chicago"
    out = {"enabled": b.get("enabled") is True, "to": to, "tz": tz}
    await store.kv_set(KEY, json.dumps(out))
    return out


def summarize(rows: list[tuple[str, dict]], end: float) -> dict:
    """Counts for the seven days before ``end`` and the seven before those."""
    week = 7 * 86400
    people = [(c, d) for c, d in rows if d and not d.get("example")]

    def count(collection, field, ok=lambda _d: True):
        at = [_ts(d.get(field)) for c, d in people if c == collection and ok(d)]
        return sum(end - week <= t < end for t in at), sum(end - 2 * week <= t < end - week for t in at)
    waiting = [d["name"] for c, d in people if c == LEADS and _live(d) and d.get("stageName") not in CLOSED and _last_contact(d) == _ts(d.get("createdAt"))]
    return {"lines": [("New leads", *count(LEADS, "createdAt")), ("Applications", *count(DRIVERS, "appliedAt")), ("Hired", *count(DRIVERS, "hireDate", lambda d: d.get("lifecycle") in ("active", "inactive"))),
                      ("Documents signed", *count(ENVELOPES, "completedAt", lambda d: d.get("status") == "completed"))], "waiting": waiting}


def write(s: dict, start: datetime, stop: datetime, company: str) -> tuple[str, str]:
    def line(name, now, before):
        change = "the same as" if now == before else f"{abs(now - before)} {'more' if now > before else 'fewer'} than"
        return f"{name}: {now} ({change} the week before)"
    out = [f"{company}, {start:%b} {start.day} to {stop:%b} {stop.day}", "", *(line(*x) for x in s["lines"])]
    if s["waiting"]:
        more = len(s["waiting"]) - 5
        out += ["", f"{len(s['waiting'])} open leads have never been contacted: {', '.join(s['waiting'][:5])}{f' and {more} more' if more > 0 else ''}."]
    if config.PUBLIC_URL:
        out += ["", f"See the people behind these numbers: {config.PUBLIC_URL}/app/reports"]
    return f"Last week at {company}: {s['lines'][2][1]} hired, {s['lines'][0][1]} new leads", "\n".join(out)


async def tick(now: datetime | None = None) -> bool:
    """Send on Monday from 7 AM. Later the same day if nothing was running then, and only once."""
    cfg = await settings()
    if not cfg["enabled"] or not config.email_enabled():
        return False
    now = now or datetime.now(ZoneInfo(cfg["tz"]))
    if now.weekday() != 0 or now.hour < HOUR:
        return False
    rid = f"weekly:{now:%G-%V}"
    async with async_session() as s:
        if await s.get(AutomationRun, rid):
            return False
        s.add(AutomationRun(id=rid, rule_id="weekly", status="working", due=time.time(), updated=time.time(), data={"rule": "Monday report", "name": "Weekly report", "do": "email", "c": "", "record": "", "at": now_iso()}))
        try:
            await s.commit()
        except IntegrityError:
            return False  # another copy of the app is sending it
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    async with async_session() as s:
        rows = [(r.collection, r.data) for r in (await s.execute(select(WsItem).where(WsItem.collection.in_((LEADS, DRIVERS, ENVELOPES)), WsItem.deleted.is_(False)))).scalars().all()]
    company = (await store.kv_get("workspace:name")) or config.COMPANY_NAME
    subject, body = write(summarize(rows, midnight.timestamp()), midnight - timedelta(days=7), midnight - timedelta(days=1), company)
    missed = []
    for u in await accounts.all_users():
        if u.code in cfg["to"] and u.status == "active" and not (await messaging.deliver_plain(u.email, subject, body)).get("sent"):
            missed.append(u.name)
    async with async_session() as s:
        row = await s.get(AutomationRun, rid)
        row.status, row.updated, row.data = "failed" if missed else "done", time.time(), {**row.data, "detail": f"Not delivered to {', '.join(missed)}" if missed else f"Sent to {len(cfg['to'])}"}
        await s.commit()
    return True
