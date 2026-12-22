"""Async SQLAlchemy engine + session factory and table bootstrap.

The original app stored everything as nested JSON. To stay faithful to those
shapes (the frontend consumes them verbatim) each entity is one row with a
JSONB ``data`` column holding the full record, plus a couple of indexed
columns (``id``, ``token``) used for lookups. This keeps the data layer a thin
mirror of the old ``readAll()/upsert()`` helpers while running on Postgres.
"""
import os

from sqlalchemy import event
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from . import config


class Base(DeclarativeBase):
    pass


# For the SQLite fallback, make sure the directory for the DB file exists.
if config.DATABASE_IS_SQLITE:
    os.makedirs(config.DATA_DIR, exist_ok=True)

engine = create_async_engine(config.DATABASE_URL, future=True, pool_pre_ping=True)

if config.DATABASE_IS_SQLITE:
    # Several people (and the background loop) use the app at once: let readers
    # and a writer overlap, and have writers queue instead of failing.
    @event.listens_for(engine.sync_engine, "connect")
    def _sqlite_setup(conn, _record):
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA busy_timeout=15000")
        cur.close()

async_session = async_sessionmaker(engine, expire_on_commit=False)


async def init_db() -> None:
    # Import models so they register on Base.metadata before create_all.
    from . import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
