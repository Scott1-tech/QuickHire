"""The Monday email: last week next to the week before, for chosen teammates."""
import json
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from . import accounts, companies, config, messaging, store
from .db import ALL_COMPANIES, async_session, one
from .definitions import now_iso
from .models import KV, AutomationRun, EsignEnvelope, Person
from .people import CLOSED, LEADS

KEY, HOUR = "report:weekly", 7


async def settings() -> dict:
    raw = await store.kv_get(KEY)
    return json.loads(raw) if raw else {"enabled": False, "to": [], "tz": "America/Chicago"}


async def subscribers() -> list[str]:
    """Companies that ever set this up."""
    on = set(await companies.active())
    async with async_session() as s:
        return sorted(on & set((await s.execute(select(KV.org_id).where(KV.key == KEY), execution_options=ALL_COMPANIES)).scalars()))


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


async def summarize(end: float) -> dict:
    """Counts for the seven days before ``end`` and the seven before those."""
    week, real = 7 * 86400, Person.example.is_(False)

    async with async_session() as s:
        async def count(col, *where):
            return [(await s.execute(select(func.count()).where(col >= lo, col < lo + week, *where))).scalar() or 0 for lo in (end - week, end - 2 * week)]
        lines = [("New leads", *await count(Person.created, Person.collection == LEADS, real)), ("Applications", *await count(Person.applied, real)),
                 ("Hired", *await count(Person.hired, real)), ("Documents signed", *await count(EsignEnvelope.completed))]
        quiet = (Person.live, real, Person.pipe == "leads", Person.stage.not_in(CLOSED), Person.contact == Person.created)
        n = (await s.execute(select(func.count()).select_from(Person).where(*quiet))).scalar() or 0
        first = (await s.execute(select(Person).where(*quiet).order_by(Person.contact).limit(5))).scalars().all()
    return {"lines": lines, "waiting": [p.data.get("name") or "" for p in first], "waitingCount": n}


def write(s: dict, start: datetime, stop: datetime, company: str) -> tuple[str, str]:
    def line(name, now, before):
        change = "the same as" if now == before else f"{abs(now - before)} {'more' if now > before else 'fewer'} than"
        return f"{name}: {now} ({change} the week before)"
    out = [f"{company}, {start:%b} {start.day} to {stop:%b} {stop.day}", "", *(line(*x) for x in s["lines"])]
    if s["waiting"]:
        more = s["waitingCount"] - len(s["waiting"])
        out += ["", f"{s['waitingCount']} open leads have never been contacted: {', '.join(s['waiting'])}{f' and {more:,} more' if more > 0 else ''}."]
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
        if await one(s, AutomationRun, rid):
            return False
        s.add(AutomationRun(id=rid, rule_id="weekly", status="working", due=time.time(), updated=time.time(), data={"rule": "Monday report", "name": "Weekly report", "do": "email", "c": "", "record": "", "at": now_iso()}))
        try:
            await s.commit()
        except IntegrityError:
            return False  # another copy of the app is sending it
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    company = await companies.name()
    subject, body = write(await summarize(midnight.timestamp()), midnight - timedelta(days=7), midnight - timedelta(days=1), company)
    missed = []
    for u in await accounts.all_users():
        if u.code in cfg["to"] and u.status == "active" and not (await messaging.deliver_plain(u.email, subject, body)).get("sent"):
            missed.append(u.name)
    async with async_session() as s:
        row = await one(s, AutomationRun, rid)
        row.status, row.updated, row.data = "failed" if missed else "done", time.time(), {**row.data, "detail": f"Not delivered to {', '.join(missed)}" if missed else f"Sent to {len(cfg['to'])}"}
        await s.commit()
    return True
