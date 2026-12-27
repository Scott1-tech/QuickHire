"""Taking turns between copies of the app: a job that is running in one is not started in another."""
import hashlib
from contextlib import asynccontextmanager

from sqlalchemy import text

from . import config, tenancy
from .db import engine

_here: set[str] = set()


@asynccontextmanager
async def mine(name: str):
    """Yields False when someone else already has this job. The turn ends with the block,
    or by itself if this copy of the app stops."""
    key = f"{tenancy.current_or_none() or '*'}|{name}"
    if key in _here:
        yield False
        return
    _here.add(key)
    try:
        if config.DATABASE_IS_SQLITE:
            yield True
            return
        number = int.from_bytes(hashlib.sha256(key.encode()).digest()[:8], "big", signed=True)
        async with engine.connect() as c, c.begin():  # held by the transaction, so it also works behind a pooler
            yield bool((await c.execute(text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": number})).scalar())
    finally:
        _here.discard(key)
