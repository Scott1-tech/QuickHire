"""Shared workspace storage: versioned records and file bytes.

Every write takes a number from one counter row inside its transaction, so
revisions become visible in order and a client asking for "everything after N"
can never miss one.
"""
import asyncio
import hashlib
import re

from sqlalchemy import select

from .db import async_session
from .definitions import now_iso
from .models import WsBlob, WsCounter, WsItem

# SQLite allows one writer; Postgres is serialised by the counter row lock.
LOCK = asyncio.Lock()
MAX_ITEM = 3_000_000
MAX_BLOB = 20 * 1024 * 1024
ID_RE = re.compile(r"^[A-Za-z0-9_.:@-]{1,120}$")

COLLECTIONS = {
    "pipes.config", "comms.messages",
    "recruit.leads", "recruit.config", "hire.drivers", "hire.carriers", "hire.trucks",
    "tasks.items", "esign.envelopes", "esign.templates", "esign.powerforms", "esign.batches", "esign.config",
    "files.items", "shell.records", "shell.activities", "phone.calls", "insights.config",
}


# Called inside the same transaction as every write: (s, collection, id, before, after)
observers: list = []


async def next_rev(s) -> int:
    row = (await s.execute(select(WsCounter).where(WsCounter.id == 1).with_for_update())).scalars().first()
    if not row:
        row = WsCounter(id=1, rev=0)
        s.add(row)
    row.rev += 1
    await s.flush()
    return row.rev


async def hold(s) -> None:
    await s.execute(select(WsCounter).where(WsCounter.id == 1).with_for_update())


def out(row: WsItem) -> dict:
    return {"c": row.collection, "id": row.id, "rev": row.rev, "data": None if row.deleted else row.data, "by": row.updated_by}


async def write(s, collection: str, iid: str, data: dict | None, by: str) -> WsItem:
    rev = await next_rev(s)  # first, so the write lock is held before anything is read
    row = await s.get(WsItem, (collection, iid))
    before = row.data if row and not row.deleted else None
    if not row:
        row = WsItem(collection=collection, id=iid, rev=rev)
        s.add(row)
    row.data, row.deleted, row.updated_by, row.updated_at = data, data is None, by, now_iso()
    row.rev = rev
    for watch in observers:
        await watch(s, collection, iid, before, data)
    return row


async def changes(since: int, limit: int = 400) -> dict:
    async with async_session() as s:
        rows = (await s.execute(select(WsItem).where(WsItem.rev > since).order_by(WsItem.rev).limit(limit + 1))).scalars().all()
        more, rows = len(rows) > limit, rows[:limit]
        return {"items": [out(r) for r in rows], "rev": rows[-1].rev if rows else since, "more": more}


# ── files ────────────────────────────────────────────────────────────────────
async def put_blob(bid: str, kind: str, data: bytes, by: str) -> str:
    """Store bytes once. Returns the hash; raises ValueError if the id is taken."""
    digest = hashlib.sha256(data).hexdigest()
    async with LOCK, async_session() as s:
        row = await s.get(WsBlob, bid)
        if row:
            if row.sha256 != digest:
                raise ValueError("That file id is already used by a different file")
            return digest
        s.add(WsBlob(id=bid, type=kind[:100], sha256=digest, size=len(data), bytes=data, created_by=by))
        await s.commit()
    return digest


async def get_blob(bid: str) -> WsBlob | None:
    async with async_session() as s:
        return await s.get(WsBlob, bid)
