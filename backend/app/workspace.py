"""What a team shares: versioned records and file bytes.

Saving a record needs the version you read, so nobody overwrites a teammate. Only
the record itself is locked while it is saved: people working on different drivers
never wait for each other.
"""
import asyncio
import hashlib
import re
import time
from contextlib import asynccontextmanager

from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError

from . import config, people
from .db import async_session, one
from .definitions import now_iso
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
