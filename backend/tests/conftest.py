"""Test bootstrap.

These env vars MUST be set before any ``app.*`` module is imported, because
``app.config`` computes ``DATABASE_URL`` (and ``app.db`` binds the engine to it)
at import time. Pytest loads this conftest before collecting test modules, so
setting them here guarantees the app talks to an isolated, throwaway SQLite DB.
"""
import asyncio
import os
import tempfile

import pytest

os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="quickhire-tests-")
os.environ.pop("DATABASE_URL", None)        # SQLite, unless a throwaway Postgres is named
if os.environ.get("TEST_DATABASE_URL"):
    os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
    # every TestClient has its own event loop, and Postgres connections cannot move between loops
    import sqlalchemy.ext.asyncio as sa
    from sqlalchemy.pool import NullPool
    _create = sa.create_async_engine
    sa.create_async_engine = lambda url, **kw: _create(url, poolclass=NullPool, connect_args=kw.get("connect_args", {}))
os.environ["ADMIN_PASSWORD"] = ""           # keep admin routes open in tests
os.environ.pop("ANTHROPIC_API_KEY", None)   # Anna stays deterministic


@pytest.fixture(scope="session", autouse=True)
def database():
    from app.db import engine, init_db

    async def start():
        await init_db()
        await engine.dispose()  # each TestClient opens its own connections
    asyncio.run(start())


@pytest.fixture(autouse=True)
def fresh_locks():
    """Each TestClient has its own event loop; a lock waited on in one cannot be used in the next."""
    from app import automation, workspace
    workspace.LOCK = asyncio.Lock()
    automation._ticking = asyncio.Lock()
    yield


def as_home(fn):
    """Call an app function directly, the way a request of the first company would."""
    from app import tenancy

    async def go(*args, **kw):
        with tenancy.acting_as(tenancy.HOME):
            return await fn(*args, **kw)
    return go


async def signed_in():
    """Stands in for ``require_user`` where a test does not need real accounts."""
    from app import tenancy
    tenancy.enter(tenancy.HOME)


def wipe(*tables):
    """Empty these tables and forget the accounts: other suites expect an open app."""
    from app import accounts, companies
    from app.db import engine

    async def go():
        async with engine.begin() as c:
            for t in ("members", "auth_sessions", *tables):
                await c.exec_driver_sql(f"DELETE FROM {t}")
            await c.exec_driver_sql("DELETE FROM companies WHERE id <> 'home'")
        await engine.dispose()
    asyncio.run(go())
    accounts._has_users = False
    companies._known.clear()


def everything(client) -> list[dict]:
    """All a browser would load, the way it loads it: part by part, newest version last."""
    since, seen = "0", {}
    while True:
        r = client.get("/api/workspace/changes", params={"since": since}).json()
        for i in r["items"]:
            seen[i["c"], i["id"]] = i
        since = r["rev"]
        if not r["more"]:
            return [i for i in seen.values()]
