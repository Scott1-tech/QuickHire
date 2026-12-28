"""Database engine, sessions, and the rule that keeps companies apart.

Every query on a company's table is limited to the current company here, in one
place, and every new row is stamped with it. See app/tenancy.py.
"""
import os
from uuid import uuid4

from sqlalchemy import event
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Session, with_loader_criteria

from . import config, tenancy


class Base(DeclarativeBase):
    pass


# For the SQLite fallback, make sure the directory for the DB file exists.
if config.DATABASE_IS_SQLITE and not config.SERVERLESS:
    os.makedirs(config.DATA_DIR, exist_ok=True)

def _engine_options() -> dict:
    connect_args = dict(config.DATABASE_CONNECT_ARGS)
    if config.DATABASE_IS_SQLITE:
        return {"connect_args": connect_args}
    if not config.SERVERLESS:
        return {"connect_args": connect_args, "pool_size": config.DB_POOL, "max_overflow": config.DB_POOL, "pool_recycle": 1800}
    # Many short-lived copies share one database, usually through a pooler that
    # hands each transaction a different connection: no named statements may be
    # reused, and each copy keeps only a few connections, briefly.
    connect_args.update(timeout=10, statement_cache_size=0, prepared_statement_cache_size=0,
                        prepared_statement_name_func=lambda: f"__qh_{uuid4()}__")
    return {"connect_args": connect_args, "pool_size": 3, "max_overflow": 5, "pool_recycle": 240}


engine = create_async_engine(config.DATABASE_URL, future=True, pool_pre_ping=True, **_engine_options())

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


# ── one company at a time ────────────────────────────────────────────────────
ALL_COMPANIES = {"all_companies": True}


@event.listens_for(Session, "do_orm_execute")
def _only_this_company(state) -> None:
    from .models import Owned
    if state.is_column_load or state.is_relationship_load or state.execution_options.get("all_companies"):
        return
    if not (state.is_select or state.is_update or state.is_delete):
        return
    org = tenancy.current_or_none()
    if org is None and any(issubclass(m.class_, Owned) for m in state.all_mappers):
        raise tenancy.NoCompany("A company's data was read without saying whose")
    org = org or ""  # a query we could not look into finds nothing
    state.statement = state.statement.options(with_loader_criteria(Owned, lambda cls: cls.org_id == org, include_aliases=True))


@event.listens_for(Session, "before_flush")
def _stamp_company(session, _context, _instances) -> None:
    from .models import Owned
    for row in session.new:
        if isinstance(row, Owned):
            if row.org_id is None:
                row.org_id = tenancy.current()
            elif row.org_id != tenancy.current():
                raise tenancy.NoCompany("A row was written for another company")
    for row in session.dirty:
        if isinstance(row, Owned) and row.org_id != tenancy.current():
            raise tenancy.NoCompany("A row of another company was changed")


async def one(s, model, *key, lock: bool = False):
    """The current company's row with this id. ``lock`` keeps others from changing it until commit."""
    return await s.get(model, (tenancy.current(), *key), with_for_update=lock or None, populate_existing=lock)


async def init_db() -> None:
    from . import migrate
    await migrate.run(engine)
