"""What a team shares: versioned records and file bytes.

Saving a record needs the version you read, so nobody overwrites a teammate. Only
the record itself is locked while it is saved: people working on different drivers
never wait for each other.
"""
import asyncio
import hashlib
import os
import re
import time
from contextlib import asynccontextmanager

from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError

from . import config, people
from .db import async_session, one
from .definitions import now_iso
from .esign.engine import IN_FLIGHT
from .models import Person, User, WsBlob, WsItem

LOCK = asyncio.Lock()  # SQLite only: it allows one writer at a time
MAX_ITEM = 3_000_000
MAX_BLOB = 20 * 1024 * 1024
ID_RE = re.compile(r"^[A-Za-z0-9_.:@-]{1,120}$")
OVERLAP = 15  # seconds a browser looks back, for saves that were still under way

COLLECTIONS = {
    "pipes.config", "comms.messages",
    "recruit.leads", "recruit.config", "hire.drivers", "hire.carriers", "hire.trucks",
    "tasks.items", "esign.envelopes", "esign.templates", "esign.powerforms", "esign.batches", "esign.config",
    "files.items", "shell.records", "shell.activities", "phone.calls", "insights.config",
}

# These grow forever. A browser starts with what is open and what is recent, and
# asks for the rest when someone opens a person, searches, or wants to see older ones.
GROWING = ("tasks.items", "esign.envelopes", "comms.messages", "phone.calls", "shell.activities", "files.items")
LOGS = {"comms.messages", "phone.calls", "shell.activities"}  # what happened stays: no screen deletes these
RECENT_DAYS = 100
MOST = int(os.environ.get("MOST_RECORDS", "3000"))  # of each kind at the start

# Called inside the same transaction as every write: (s, collection, id, before, after)
observers: list = []


def table(collection: str):
    return Person if collection in people.COLLECTIONS else WsItem


@asynccontextmanager
async def writing():
    """A transaction that will write. The caller commits."""
    if config.DATABASE_IS_SQLITE:
        async with LOCK, async_session() as s:
            yield s
    else:
        async with async_session() as s:
            yield s


async def hold(s, collection: str, iid: str):
    """The record, kept from changing until commit; None if there is none."""
    return await one(s, table(collection), collection, iid, lock=True)


def out(row) -> dict:
    return {"c": row.collection, "id": row.id, "rev": row.rev, "data": None if row.deleted else row.data, "by": row.updated_by}


def describe(row: WsItem, d: dict | None) -> None:
    """Fill in the columns that records of a growing kind are found by."""
    if row.collection not in GROWING:
        return
    d, c = d or {}, row.collection
    who = d.get("contactId") or d.get("recordId") or d.get("driverId") or d.get("leadId") or (d.get("entity") or {}).get("id") or ""
    row.person = str(who)[:120]
    row.open = bool(d) and {
        "tasks.items": lambda: d.get("status") != "complete",
        "esign.envelopes": lambda: d.get("status") in (*IN_FLIGHT, "draft", "delivered") and not d.get("deletedAt"),
        "comms.messages": lambda: d.get("direction") == "inbound" and not d.get("read"),
    }.get(c, lambda: False)()
    parts = [d.get(k) for k in ("title", "related", "driverName", "carrier", "name")] + [r.get(k) for r in d.get("recipients") or [] if isinstance(r, dict) for k in ("name", "email")]
    row.words = " ".join(str(p) for p in parts if p).lower()[:600] if c in ("tasks.items", "esign.envelopes", "files.items") else ""


async def _owner(s, collection: str, d: dict) -> str:
    if collection == people.LEADS:
        return str(d.get("ownerId") or "")
    name = str(d.get("ownerName") or "")
    return ((await s.execute(select(User.code).where(User.name == name).limit(1))).scalar() or "") if name else ""


async def _create(s, model, collection: str, iid: str):
    row = model(collection=collection, id=iid, rev=0, deleted=True, data=None)
    if config.DATABASE_IS_SQLITE:
        s.add(row)
        await s.flush()
        return row
    try:
        async with s.begin_nested():
            s.add(row)
        return row
    except IntegrityError:  # someone created it this very moment
        return await hold(s, collection, iid)


async def write(s, collection: str, iid: str, data: dict | None, by: str, hints: dict | None = None):
    model = table(collection)
    row = await hold(s, collection, iid)
    if not row:
        row = await _create(s, model, collection, iid)
    before = row.data if not row.deleted else None
    row.data, row.deleted, row.updated_by, row.updated_at = data, data is None, by, now_iso()
    row.rev, row.changed = (row.rev or 0) + 1, time.time()
    if model is Person:
        if data:
            people.index(row, data, await _owner(s, collection, data), hints)
        else:
            row.live = False
        await s.flush()
        await people.file_papers(s, row, data)
    else:
        describe(row, data)
    for watch in observers:
        await watch(s, collection, iid, before, data)
    return row


# ── what is new ──────────────────────────────────────────────────────────────
def _cursor(raw: str) -> tuple[float, str, str]:
    at, _, rest = str(raw or "0").partition("|")
    c, _, iid = rest.partition("|")
    try:
        return max(0.0, float(at)), c, iid
    except ValueError:
        return 0.0, "", ""


async def changes(since: str = "0", limit: int = 400, with_people: bool = True) -> dict:
    """Records saved since ``since``, oldest first. ``rev`` is where to go on from."""
    if str(since) in ("0", "") or str(since).startswith("s|"):
        return await _start(str(since), limit, with_people)
    at, c, iid = _cursor(since)
    started, rows = time.time(), []
    async with async_session() as s:
        for model in (WsItem, Person) if with_people else (WsItem,):
            later = or_(model.changed > at, and_(model.changed == at, or_(model.collection > c, and_(model.collection == c, model.id > iid))))
            rows += (await s.execute(select(model).where(later).order_by(model.changed, model.collection, model.id).limit(limit + 1))).scalars().all()
    rows.sort(key=lambda r: (r.changed, r.collection, r.id))
    more, rows = len(rows) > limit, rows[:limit]
    if more:
        last = rows[-1]
        return {"items": [out(r) for r in rows], "rev": f"{last.changed!r}|{last.collection}|{last.id}", "more": True}
    # look back a little next time; the browser skips versions it already has
    return {"items": [out(r) for r in rows], "rev": repr(max(at, started - OVERLAP)), "more": False}


async def _start(since: str, limit: int, with_people: bool) -> dict:
    """What a browser begins with: people (if it can hold them), settings, and of the
    growing kinds what is open or recent. Newest first, so ``rev`` for later is now."""
    _, _, rest = since.partition("|")
    began, _, rest = rest.partition("|")
    step, _, last = rest.partition("|")
    began, step = began or repr(time.time()), int(step or 0)
    plan: list = [None, *GROWING, *(sorted(people.COLLECTIONS) if with_people else ())]
    kind, items, more = plan[step], [], False
    async with async_session() as s:
        if kind is None or kind in people.COLLECTIONS:
            model = Person if kind else WsItem
            q = select(model).where(model.deleted.is_(False), model.collection == kind if kind else model.collection.not_in(GROWING))
            if last:
                c, _, iid = last.partition("|")
                q = q.where(or_(model.collection > c, and_(model.collection == c, model.id > iid)))
            rows = list((await s.execute(q.order_by(model.collection, model.id).limit(limit + 1))).scalars())
            more, rows = len(rows) > limit, rows[:limit]
            last = f"{rows[-1].collection}|{rows[-1].id}" if more else ""
        else:
            got, _, after = last.partition("|")
            at, _, iid = after.partition("|")
            here = and_(WsItem.collection == kind, WsItem.deleted.is_(False))
            stage, _, n = (got or "open:0").partition(":")
            n = int(n or 0)
            size = min(limit, MOST - n)
            cut = float(began) - RECENT_DAYS * 86400
            # first everything open, then what is closed but recent
            q = select(WsItem).where(here, WsItem.open if stage == "open" else and_(WsItem.open.is_(False), WsItem.changed >= cut))
            if after:
                q = q.where(or_(WsItem.changed < float(at), and_(WsItem.changed == float(at), WsItem.id < iid)))
            rows = list((await s.execute(q.order_by(WsItem.changed.desc(), WsItem.id.desc()).limit(size + 1))).scalars()) if size > 0 else []
            n, full = n + len(rows[:size]), len(rows) > size
            rows = rows[:max(0, size)]
            if full and n < MOST:
                more, last = True, f"{stage}:{n}|{rows[-1].changed!r}|{rows[-1].id}"
            elif stage == "open":
                more, last = True, "recent:0"
            else:
                last = ""
        items = [out(r) for r in rows]
        if not more:
            step += 1
        if step < len(plan):
            return {"items": items, "rev": f"s|{began}|{step}|{last}", "more": True}
        cut_off = [k for k in ("tasks.items", "esign.envelopes") if len((await s.execute(select(WsItem.id).where(WsItem.collection == k, WsItem.deleted.is_(False), WsItem.open).limit(MOST + 1))).all()) > MOST]
    # anything saved while this was loading comes with the first look for news
    return {"items": items, "rev": repr(float(began) - OVERLAP), "more": True, "cutOff": cut_off}


async def older(collection: str, before: float, q: str = "", closed: bool = True, limit: int = 100) -> dict:
    """Records a browser did not start with, newest first."""
    where = [WsItem.collection == collection, WsItem.deleted.is_(False)]
    if q.strip():
        where += [WsItem.words.contains(w, autoescape=True) for w in q.lower().split()[:6]]
    elif closed:
        where.append(WsItem.open.is_(False))
    if before:
        where.append(WsItem.changed < before)
    async with async_session() as s:
        rows = (await s.execute(select(WsItem).where(*where).order_by(WsItem.changed.desc()).limit(limit + 1))).scalars().all()
    more, rows = len(rows) > limit, list(rows[:limit])
    return {"items": [out(r) for r in rows], "before": rows[-1].changed if rows else 0, "more": more}


async def about(ids: list[str], files: list[str]) -> list[dict]:
    """The newest records about these people (a driver keeps the id they had as a lead), and these files."""
    async with async_session() as s:
        rows = list((await s.execute(select(WsItem).where(WsItem.person.in_(ids), WsItem.deleted.is_(False)).order_by(WsItem.changed.desc()).limit(500))).scalars()) if ids else []
        if files:
            rows += (await s.execute(select(WsItem).where(WsItem.collection == "files.items", WsItem.id.in_(files), WsItem.deleted.is_(False)))).scalars().all()
    return [out(r) for r in rows]


# ── files ────────────────────────────────────────────────────────────────────
async def put_blob(bid: str, kind: str, data: bytes, by: str) -> str:
    """Store bytes once. Returns the hash; raises ValueError if the id is taken."""
    digest = hashlib.sha256(data).hexdigest()
    async with writing() as s:
        row = await one(s, WsBlob, bid)
        if row:
            if row.sha256 != digest:
                raise ValueError("That file id is already used by a different file")
            return digest
        s.add(WsBlob(id=bid, type=kind[:100], sha256=digest, size=len(data), bytes=data, created_by=by))
        try:
            await s.commit()
        except IntegrityError:
            raise ValueError("That file id is already used by a different file") from None
    return digest


async def get_blob(bid: str) -> WsBlob | None:
    async with async_session() as s:
        return await one(s, WsBlob, bid)
