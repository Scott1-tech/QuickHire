"""Leads and drivers in the database: what is indexed, and the questions screens ask.

``index`` runs on every write, whoever writes, so the columns always match the
record. Everything here is limited to the current company by app/db.py.
"""
import asyncio
import json
import os
import re
import time

from sqlalchemy import and_, case, delete, func, or_, select, text

from . import config, tenancy
from .db import async_session
from .esign.engine import parse
from .models import Paper, Person
from .store import norm_phone

LEADS, DRIVERS = "recruit.leads", "hire.drivers"
COLLECTIONS = {LEADS, DRIVERS}
# Final stages: no longer anyone's open work.
CLOSED = {"Not qualified", "Moved to Hiring", "Archived", "Withdrawn / Rejected", "Quit / Terminated", "Do not rehire"}
TOUCHES = ("comm", "call", "text", "email", "anna")
HINTS = ("ready", "hot", "quality")
JUST = 3600  # what just arrived stays on top of its column for an hour


def ts(iso) -> float:
    d = parse(iso) if iso else None
    return d.timestamp() if d else 0.0


def place(collection: str, d: dict) -> tuple[str, str, str]:
    """(pipeline, stage, in it since) of a lead or driver."""
    if collection == LEADS:
        return d.get("funnel") or "leads", d.get("stageName") or "", d.get("stageSince") or ""
    if d.get("lifecycle") == "active":
        return "active", d.get("activeStage") or "", d.get("activeSince") or ""
    if d.get("lifecycle") == "inactive":
        return "inactive", d.get("inactiveStage") or "", d.get("inactiveStageSince") or ""
    return "hiring", d.get("stage") or "", d.get("stageSince") or ""


def is_live(d: dict | None) -> bool:
    return bool(d) and not d.get("archived") and not d.get("convertedTo") and d.get("stageName") not in ("Moved to Hiring", "Archived")


def last_contact(d: dict) -> float:
    seen = [ts(a.get("at")) for a in d.get("activities") or [] if a.get("type") in TOUCHES]
    return max([*seen, ts(d.get("lastContactAt"))], default=0.0)


def contact_at(d: dict) -> float:
    """Last contact, or when they arrived if nobody has been in touch."""
    return max(last_contact(d), ts(d.get("createdAt") or d.get("appliedAt") or d.get("hireDate")))


def words(d: dict) -> str:
    """What a person can be found by. Phone numbers also as plain digits."""
    parts = [d.get(k) for k in ("name", "phone", "email", "carrier", "truckNo", "location", "cdlNumber", "licenseType", "lane")]
    return " ".join([*(str(p) for p in parts if p), norm_phone(d.get("phone"))]).lower()[:600]


def index(row: Person, d: dict, owner: str, hints: dict | None = None) -> None:
    pipe, stage, since = place(row.collection, d)
    step = d.get("nextAction") if row.collection == LEADS else d.get("nextStep")
    open_step = bool(step and step.get("title") and step.get("status") != "done")
    row.live, row.pipe, row.stage, row.since = is_live(d), pipe[:120], stage[:120], ts(since)
    row.owner = owner[:40]
    row.name, row.email = str(d.get("name") or "").strip().lower()[:200], str(d.get("email") or "").strip().lower()[:200]
    row.phone, row.source, row.carrier = norm_phone(d.get("phone"))[:20], str(d.get("source") or "")[:60], str(d.get("carrier") or "")[:200]
    row.search, row.intake = words(d), str(d.get("intakeId") or "")[:120]
    row.created = ts(d.get("createdAt")) or ts(d.get("appliedAt")) or ts(d.get("hireDate"))
    row.applied, row.hired = ts(d.get("appliedAt")), ts(d.get("hireDate")) if d.get("lifecycle") in ("active", "inactive") else 0.0
    row.contact, row.example = contact_at(d), bool(d.get("example"))
    # a step without a date still counts as planned
    row.due = (ts(step.get("due")) or 1.0) if open_step else 0.0
    row.review, row.blocked = bool(d.get("review")), bool((d.get("consent") or {}).get("doNotContact"))
    for k in HINTS if hints else ():
        if k in hints:
            setattr(row, k, str(hints[k] or "")[:30] if k == "quality" else hints[k] is True)


async def file_papers(s, row: Person, d: dict | None) -> None:
    """Keep one row per document of everyone who works here or is being hired."""
    if row.collection != DRIVERS:
        return
    wanted = {}
    if d and row.live and row.pipe in ("hiring", "active") and row.stage not in CLOSED:
        for x in d.get("documents") or []:
            if x.get("name") and (x.get("required") or x.get("status") == "collected" or x.get("exp")):
                wanted[str(x.get("key") or x["name"])[:80]] = x
    have = {p.key: p for p in (await s.execute(select(Paper).where(Paper.person_id == row.id))).scalars().all()}
    if gone := [k for k in have if k not in wanted]:
        await s.execute(delete(Paper).where(Paper.person_id == row.id, Paper.key.in_(gone)))
    for key, x in wanted.items():
        p = have.get(key)
        if not p:
            p = Paper(person_id=row.id, key=key)
            s.add(p)
        values = {"person_name": row.name, "pipe": row.pipe, "owner": row.owner, "carrier": row.carrier, "name": str(x["name"])[:120],
                  "status": x.get("status") or "missing", "required": bool(x.get("required")), "exp": ts(x.get("exp"))}
        for k, v in values.items():
            if getattr(p, k) != v:
                setattr(p, k, v)


# ── counts of very large companies ────────────────────────────────────────────
KEEP, SLOW = 15, 0.05  # seconds a slow answer is reused, and what counts as slow
_answers: dict[tuple, tuple[float, object]] = {}
_asking: dict[tuple, asyncio.Future] = {}


async def shared(what: str, args, ask):
    """Many people look at the same totals. A slow one is worked out once and reused
    for a few seconds; a fast one is always fresh."""
    key = (id(asyncio.get_running_loop()), tenancy.current(), what, json.dumps(args, sort_keys=True, default=str))
    held = _answers.get(key)
    if held and held[0] > time.monotonic():
        return held[1]
    if key in _asking:
        return await asyncio.shield(_asking[key])
    job = _asking[key] = asyncio.ensure_future(ask())
    began = time.monotonic()
    try:
        value = await asyncio.shield(job)
    finally:
        _asking.pop(key, None)
    if time.monotonic() - began > SLOW:
        if len(_answers) > 5000:
            for k in [k for k, v in _answers.items() if v[0] < time.monotonic()]:
                del _answers[k]
        _answers[key] = (time.monotonic() + KEEP, value)
    return value


# ── finding ──────────────────────────────────────────────────────────────────
class Filters:
    """The filters of the pipelines and lists, as conditions the database can use an index for."""

    def __init__(self, raw: dict, me: str = "", now: float | None = None):
        self.raw, self.me, self.now = raw, me, now or time.time()

    def _day(self) -> tuple[float, float]:
        """Start and end of today where the person is."""
        try:
            start = float(self.raw.get("today0") or 0)
        except (TypeError, ValueError):
            start = 0
        start = start if 0 <= self.now - start <= 90000 else self.now - self.now % 86400
        return start, start + 86400

    def where(self) -> list:
        f, out = self.raw, [Person.deleted.is_(False)]
        if f.get("gone"):
            out.append(Person.live.is_(False))
        elif not f.get("archived"):
            out.append(Person.live)
        if f.get("collection") in COLLECTIONS:
            out.append(Person.collection == f["collection"])
        if f.get("pipe"):
            out.append(Person.pipe == str(f["pipe"]))
        stages = [str(x) for x in f.get("stages") or []][:60]
        if stages:
            out.append(Person.stage.in_(stages))
        if f.get("stage") and f["stage"] != "all":
            out.append(Person.stage == str(f["stage"]))
        if f.get("mine"):
            out.append(Person.owner == self.me)
        if f.get("recruiter") not in (None, "", "all"):
            out.append(Person.owner == ("" if f["recruiter"] == "none" else str(f["recruiter"])))
        for k, col in (("source", Person.source), ("quality", Person.quality)):
            if f.get(k) not in (None, "", "all"):
                out.append(col == str(f[k]))
        for k, col in (("ready", Person.ready), ("hot", Person.hot), ("review", Person.review)):
            if f.get(k):
                out.append(col)
        start, end = self._day()
        when = [c for k, c in (("overdue", and_(Person.due > 1, Person.due < start)), ("today", and_(Person.due >= start, Person.due < end))) if f.get(k)]
        if when:
            out.append(and_(or_(*when), Person.stage.not_in(CLOSED)))
        if f.get("planned"):
            out.append(and_(Person.due > 1, Person.stage.not_in(CLOSED)))
        if f.get("noNext"):
            out.append(and_(Person.due == 0, Person.stage.not_in(CLOSED)))
        if f.get("added"):
            out.append(Person.created >= self.now - float(f["added"]) * 86400)
        if f.get("late"):  # {stage: days allowed}
            late = [and_(Person.stage == str(k), Person.since < self.now - (float(v) + 1) * 86400) for k, v in list(f["late"].items())[:60] if float(v or 0) > 0]
            out.append(or_(*late) if late else Person.id.is_(None))
        for k, col in (("createdFrom", Person.created), ("appliedFrom", Person.applied), ("hiredFrom", Person.hired)):
            if f.get(k):
                out.append(col >= float(f[k]))
        for k, col in (("createdTo", Person.created), ("appliedTo", Person.applied), ("hiredTo", Person.hired)):
            if f.get(k):
                out.append(col < float(f[k]))
        if q := str(f.get("q") or "").strip().lower()[:80]:
            out.append(matches(q))
        return out


def matches(q: str):
    """Every word somewhere in the name, phone, email, carrier, truck or place."""
    digits = re.sub(r"\D", "", q)
    if len(digits) >= 4 and not re.search(r"[a-z@]", q):  # a phone number, however it was typed
        return Person.search.contains(digits[1:] if len(digits) == 11 and digits[0] == "1" else digits, autoescape=True)
    return and_(*(Person.search.contains(w, autoescape=True) for w in q.split()[:6]))


def out(row: Person) -> dict:
    return {"c": row.collection, "id": row.id, "rev": row.rev, "data": None if row.deleted else row.data, "by": row.updated_by}


async def board(f: Filters, stages: list[str], per: int = 25, skip: int = 0) -> dict:
    """The top cards of each column and how many there are: just arrived first, then longest in the stage."""
    per, skip = max(1, min(per, 100)), max(0, skip)
    base = f.where()
    async def totals():
        async with async_session() as s:
            return {k: (total, avg) for k, total, avg in (await s.execute(select(Person.stage, func.count(), func.avg(Person.since)).where(*base).group_by(Person.stage))).all()}
    n = await shared("board", [f.raw, f.me if f.raw.get("mine") else ""], totals)
    async with async_session() as s:
        columns, fresh = {}, f.now - JUST
        for stage in stages[:60]:
            here = [*base, Person.stage == stage]
            rows: list[Person] = []
            if n.get(stage):
                rows = list((await s.execute(select(Person).where(*here, Person.since > fresh).order_by(Person.since.desc()).offset(skip).limit(per))).scalars())
                if len(rows) < per:
                    newer = 0 if not skip else (await s.execute(select(func.count()).select_from(Person).where(*here, Person.since > fresh))).scalar() or 0
                    rows += list((await s.execute(select(Person).where(*here, Person.since <= fresh).order_by(Person.since, Person.id).offset(max(0, skip - newer)).limit(per - len(rows)))).scalars())
            total, avg = n.get(stage, (0, None))
            columns[stage] = {"count": total, "avgDays": max(0, int((f.now - float(avg)) // 86400)) if avg else None, "ids": [r.id for r in rows], "items": [out(r) for r in rows]}
    return {"columns": columns, "total": sum(t for t, _ in n.values())}


SORTS = {"name": Person.name, "since": Person.since, "created": Person.created, "due": Person.due, "stage": Person.stage, "owner": Person.owner, "contact": Person.contact, "hired": Person.hired, "applied": Person.applied}


async def find(f: Filters, sort: str = "name", down: bool = False, limit: int = 50, skip: int = 0, count: bool = True) -> dict:
    col = SORTS.get(sort, Person.name)
    where = f.where()
    order = [col.desc(), Person.id] if down else [col, Person.id]
    async with async_session() as s:
        rows = (await s.execute(select(Person).where(*where).order_by(*order).offset(max(0, skip)).limit(max(1, min(limit, 200))))).scalars().all()

    async def how_many():
        async with async_session() as s:
            return (await s.execute(select(func.count()).select_from(Person).where(*where))).scalar()
    total = await shared("find", [f.raw, f.me if f.raw.get("mine") else ""], how_many) if count else None
    return {"items": [out(r) for r in rows], "total": total}


async def counts(f: Filters, late: dict | None = None) -> dict:
    """The numbers above a pipeline."""
    return await shared("counts", [f.raw, late, f.me if f.raw.get("mine") else ""], lambda: _counts(f, late))


async def _counts(f: Filters, late: dict | None) -> dict:
    start, end = f._day()
    open_ = Person.stage.not_in(CLOSED)
    late_when = [and_(Person.stage == str(k), Person.since < f.now - (float(v) + 1) * 86400) for k, v in (late or {}).items() if float(v or 0) > 0]

    def n(cond):
        return func.coalesce(func.sum(case((cond, 1), else_=0)), 0)
    async with async_session() as s:
        row = (await s.execute(select(func.count(), n(Person.review), n(and_(open_, Person.due > 1, Person.due < start)), n(and_(open_, Person.due >= start, Person.due < end)),
                                      n(and_(open_, Person.due == 0)), n(or_(*late_when)) if late_when else func.coalesce(func.sum(0), 0), n(Person.ready)).where(*f.where()))).one()
    return dict(zip(("total", "review", "overdue", "today", "noNext", "late", "ready"), (int(x or 0) for x in row)))


async def pipes() -> dict[str, dict[str, int]]:
    """How many people are in every stage of every pipeline."""
    return await shared("pipes", None, _pipes)


async def _pipes() -> dict[str, dict[str, int]]:
    async with async_session() as s:
        rows = (await s.execute(select(Person.pipe, Person.stage, func.count()).where(Person.live, Person.deleted.is_(False)).group_by(Person.pipe, Person.stage))).all()
    res: dict[str, dict[str, int]] = {}
    for pipe, stage, n in rows:
        res.setdefault(pipe, {})[stage] = n
    return res


def same(phone: str, email: str):
    p, e = norm_phone(phone), (email or "").strip().lower()
    ways = [c for c in (Person.phone == p if p else None, Person.email == e if e else None) if c is not None]
    return or_(*ways) if ways else None


async def twins(s, phone: str, email: str, collection: str | None = None, limit: int = 50) -> list[Person]:
    """Everyone here with this phone number or email."""
    who = same(phone, email)
    if who is None:
        return []
    q = select(Person).where(who, Person.deleted.is_(False))
    if collection:
        q = q.where(Person.collection == collection)
    return list((await s.execute(q.order_by(Person.changed.desc()).limit(limit))).scalars())


async def do_not_contact(phone: str, email: str = "") -> bool:
    who = same(phone, email)
    if who is None:
        return False
    async with async_session() as s:
        return bool((await s.execute(select(Person.id).where(who, Person.blocked, Person.deleted.is_(False)).limit(1))).first())


# ── one at a time per person ─────────────────────────────────────────────────
async def only_one(s, *keys: str) -> None:
    """Until commit, nobody else gets past here with the same key (two webhooks for one new driver)."""
    if config.DATABASE_IS_SQLITE:
        return  # there, writers already queue
    for key in sorted({k for k in keys if k}):
        await s.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"{tenancy.current()}|{key}"})


# ── for large companies ──────────────────────────────────────────────────────
WHOLE = int(os.environ.get("WHOLE_COMPANY", "1500"))  # up to this many, a browser simply holds everybody


async def size() -> int:
    async with async_session() as s:
        few = select(Person.id).where(Person.deleted.is_(False)).limit(WHOLE + 1).subquery()
        return (await s.execute(select(func.count()).select_from(few))).scalar() or 0


async def by_ids(ids: list[str]) -> list[dict]:
    async with async_session() as s:
        return [out(r) for r in (await s.execute(select(Person).where(Person.id.in_(ids), Person.deleted.is_(False)))).scalars()] if ids else []


async def newer(have: dict[str, int]) -> list[dict]:
    """Those of ``{collection|id: version}`` that were saved since."""
    keys = {}
    for k, rev in list(have.items())[:2000]:
        c, _, iid = str(k).partition("|")
        if c in COLLECTIONS:
            keys[c, iid] = rev
    async with async_session() as s:
        rows = (await s.execute(select(Person.collection, Person.id, Person.rev).where(Person.collection.in_(COLLECTIONS), Person.id.in_({i for _, i in keys})))).all() if keys else []
        stale = {(c, i) for c, i, rev in rows if (c, i) in keys and rev != keys[c, i]}
        found = (await s.execute(select(Person).where(Person.id.in_({i for _, i in stale})))).scalars().all() if stale else []
    return [out(r) for r in found if (r.collection, r.id) in stale]


def _paper_filter(show: str, now: float) -> list:
    month = now + 30 * 86400
    missing = or_(Paper.status == "missing", and_(Paper.exp > 0, Paper.exp < now))
    return {
        "missing": [missing], "missingcdl": [missing, Paper.name.like("%CDL%")], "missingmed": [missing, Paper.name == "Medical Card"],
        "expcdl": [Paper.exp > 0, Paper.exp < now, Paper.name.like("%CDL%")], "exp30": [Paper.exp >= now, Paper.exp <= month],
        "approval": [Paper.status == "pending"],
    }.get(show, [])


async def papers(show: str = "all", q: str = "", limit: int = 50, skip: int = 0) -> dict:
    """Documents of everyone hired or being hired, with the numbers above the list."""
    now = time.time()
    where = _paper_filter(show, now)
    if q.strip():
        where = [*where, or_(Paper.person_name.contains(q.strip().lower()[:80], autoescape=True), func.lower(Paper.name).contains(q.strip().lower()[:80], autoescape=True))]

    def n(show_):
        return func.coalesce(func.sum(case((and_(*_paper_filter(show_, now)), 1), else_=0)), 0)
    async def totals():
        async with async_session() as s:
            return tuple((await s.execute(select(func.count(), n("missing"), n("exp30"), n("approval"), n("missingcdl"), n("missingmed"), n("expcdl")).select_from(Paper))).one())
    total, missing, soon, pending, cdl, med, gone = await shared("papers", None, totals)
    async with async_session() as s:
        rows = (await s.execute(select(Paper).where(*where).order_by(Paper.person_name, Paper.person_id, Paper.key).offset(skip).limit(max(1, limit)))).scalars().all()
        matching = total if not where else (await s.execute(select(func.count()).select_from(Paper).where(*where))).scalar()
    return {"items": [{"driverId": r.person_id, "key": r.key, "driver": r.person_name, "carrier": r.carrier, "name": r.name, "status": r.status, "exp": r.exp} for r in rows], "total": matching,
            "stats": {"all": total, "missing": int(missing), "exp30": int(soon), "approval": int(pending), "missingcdl": int(cdl), "missingmed": int(med), "expcdl": int(gone)}}


async def report(lo: float, hi: float, source: str = "", recruiter: str = "") -> dict:
    return await shared("report", [lo, hi, source, recruiter], lambda: _report(lo, hi, source, recruiter))


async def _report(lo: float, hi: float, source: str, recruiter: str) -> dict:
    base = [Person.deleted.is_(False), Person.example.is_(False)]
    if source:
        base.append(Person.source == source)
    if recruiter:
        base.append(Person.owner == ("" if recruiter == "none" else recruiter))
    kinds = {"leads": (Person.created, [Person.collection == LEADS]), "applications": (Person.applied, []), "hires": (Person.hired, [])}
    res: dict = {"totals": {}, "sources": {}, "recruiters": {}}
    async with async_session() as s:
        for kind, (col, extra) in kinds.items():
            rows = (await s.execute(select(Person.source, Person.owner, func.count()).where(*base, *extra, col >= lo, col < hi).group_by(Person.source, Person.owner))).all()
            res["totals"][kind] = sum(n for _, _, n in rows)
            for src, who, n in rows:
                for group, key in (("sources", src), ("recruiters", who)):
                    cell = res[group].setdefault(key, {"leads": 0, "applications": 0, "hires": 0})
                    cell[kind] += n
    return res
