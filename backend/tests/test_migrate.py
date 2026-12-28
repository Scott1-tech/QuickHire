"""An existing single-company database moves over once, complete, and is left as it was."""
import asyncio
import os

import pytest
from sqlalchemy import func, inspect, select, text
from sqlalchemy.ext.asyncio import create_async_engine

from app import config, db, migrate, models, people, tenancy

NOW = "2026-03-01T12:00:00Z"
USER = {"id": "u1", "email": "olga@x.io", "name": "Olga Owner", "code": "OO", "role": "owner", "status": "active", "password_hash": "h", "link_hash": None, "link_expires": None, "created_at": NOW}
LEAD = {"id": "l1", "name": "Bo Lead", "phone": "+1 (512) 555-0101", "email": "Bo@X.io", "stageName": "Contacted", "stageSince": NOW, "ownerId": "OO", "createdAt": NOW, "activities": [],
        "nextAction": {"title": "Call", "due": "2026-03-05T12:00:00Z", "status": "open"}}
DRIVER = {"id": "d1", "name": "Di Driver", "lifecycle": "active", "activeStage": "Active", "ownerName": "Olga Owner", "activities": [], "documents": [{"key": "cdl", "name": "CDL", "status": "collected", "exp": "2030-05-01"}]}
ENV = {"id": "e1", "status": "sent", "sentAt": NOW, "title": "Offer"}
RULE = {"name": "r", "when": {"type": "stuck", "pipe": "leads", "stage": "", "days": 2}, "actions": [], "activeFrom": 1000.0}


def item(col, d, rev, deleted=False):
    return {"collection": col, "id": d["id"], "rev": rev, "deleted": deleted, "data": None if deleted else d, "updated_by": "Olga", "updated_at": NOW}


@pytest.fixture
def old_database(tmp_path, monkeypatch):
    """A database as the previous version left it."""
    url = os.environ.get("TEST_MIGRATE_URL") or f"sqlite+aiosqlite:///{tmp_path}/old.db"
    engine = create_async_engine(url)
    monkeypatch.setattr(config, "DATABASE_IS_SQLITE", url.startswith("sqlite"))

    async def fill():
        async with engine.begin() as c:
            for t in reversed(db.Base.metadata.sorted_tables + migrate._old.sorted_tables):
                await c.execute(text(f"DROP TABLE IF EXISTS {t.name}"))
            await c.run_sync(migrate._old.create_all)
            await c.execute(migrate.USERS.insert(), [USER])
            await c.execute(migrate.SETTINGS.insert(), [{"key": "workspace:name", "value": "Grand One"}, {"key": "anna.provider", "value": "anthropic"}])
            await c.execute(migrate.CANDIDATES.insert(), [{"id": "c1", "token": "tok", "data": {"id": "c1", "email": "Bo@X.io", "phone": "5125550101", "subStatus": "new_unreviewed", "sources": [{"sourceId": "fb-1"}]}}])
            await c.execute(migrate.ITEMS.insert(), [item("recruit.leads", LEAD, 1), item("hire.drivers", DRIVER, 2), item("recruit.leads", {"id": "gone"}, 3, True)]
                            + [item("tasks.items", {"id": f"t{i}", "title": f"Task {i}"}, 4 + i) for i in range(450)])
            await c.execute(migrate.BLOBS.insert(), [{"id": f"b{i}", "type": "x/y", "sha256": "s", "size": 3, "bytes": b"abc", "created_by": "Olga"} for i in range(12)])
            await c.execute(migrate.ENVELOPES.insert(), [{"id": "e1", "open": True, "data": ENV}])
            await c.execute(migrate.LINKS.insert(), [{"token_hash": "th", "envelope_id": "e1", "recipient_id": "r1", "kind": "email", "revoked": False, "code_ok": False, "fails": 0, "created_by": "Olga"}])
            await c.execute(migrate.RULES.insert(), [{"id": "r1", "enabled": True, "data": RULE}])
            await c.execute(migrate.RUNS.insert(), [{"id": "run1", "rule_id": "r1", "status": "done", "due": 1.0, "updated": 2.0, "data": {"x": 1}}])
            await c.execute(migrate.OPTOUTS.insert(), [{"phone": "5125550999"}])
    asyncio.run(fill())
    yield engine
    asyncio.run(engine.dispose())


def test_everything_moves_once(old_database):
    engine, m = old_database, models

    async def go():
        await engine.dispose()
        await migrate.run(engine)
        first = await snapshot()
        async with engine.begin() as c:  # a later start must not bring old rows back
            await c.execute(text("DROP INDEX ix_papers_name"))
            for index in ("ix_records_open", "ix_records_person"):
                await c.execute(text(f"DROP INDEX {index}"))
            await c.execute(text(f"UPDATE records SET data = {'CAST(:d AS JSONB)' if c.dialect.name == 'postgresql' else ':d'} WHERE id = 't2'").bindparams(d='{"id": "t2", "status": "complete", "recordId": "d1", "title": "Old"}'))
            for column in ("open", "person"):  # as an earlier version had it
                await c.execute(text(f"ALTER TABLE records DROP COLUMN {column}"))
            await c.execute(text("DELETE FROM records WHERE id = 't1'"))
        await migrate.run(engine)
        again = await snapshot()
        async with engine.connect() as c:
            assert "ix_papers_name" in {i["name"] for i in await c.run_sync(lambda x: inspect(x).get_indexes("papers"))}
        await engine.dispose()
        return first, again

    async def snapshot():
        out = {}
        async with engine.connect() as c:
            for t in (*db.Base.metadata.sorted_tables, *migrate._old.sorted_tables):
                out[t.name] = [dict(r) for r in (await c.execute(select(t))).mappings()]
        return out
    got, again = asyncio.run(go())
    home = tenancy.HOME
    assert got["companies"][0]["id"] == home and got["companies"][0]["name"] == "Grand One"
    assert got["members"] == [{**USER, "org_id": home}]
    assert [k["key"] for k in got["company_settings"]] == ["anna.provider"]
    app = got["applications"][0]
    assert (app["token"], app["email"], app["phone"], app["sub_status"]) == ("tok", "bo@x.io", "5125550101", "new_unreviewed")
    assert got["lead_sources"] == [{"org_id": home, "source_id": "fb-1", "application_id": "c1"}]
    who = {p["id"]: p for p in got["people"]}
    lead, driver = who["l1"], who["d1"]
    assert lead["data"] == LEAD and (lead["pipe"], lead["stage"], lead["owner"], lead["phone"], lead["email"]) == ("leads", "Contacted", "OO", "5125550101", "bo@x.io")
    assert lead["due"] == people.ts("2026-03-05T12:00:00Z") and "5125550101" in lead["search"]
    assert (driver["pipe"], driver["stage"], driver["owner"], driver["live"]) == ("active", "Active", "OO", True)
    assert who["gone"]["deleted"] and not who["gone"]["live"]
    assert [(p["person_id"], p["name"], p["exp"]) for p in got["papers"]] == [("d1", "CDL", people.ts("2030-05-01"))]
    assert len(got["records"]) == 450 and len(got["files"]) == 12 and got["files"][0]["bytes"] == b"abc"
    assert (got["envelopes"][0]["sent"], got["envelope_links"][0]["org_id"], got["text_optouts"][0]["phone"]) == (people.ts(NOW), home, "5125550999")
    assert got["rules"][0]["scanned"] == 1000.0 and got["rule_runs"][0]["status"] == "done"
    old = next(r for r in again["records"] if r["id"] == "t2")
    assert (old["open"], old["person"], old["words"]) == (False, "d1", "old") and all(r["open"] for r in again["records"] if r["id"] != "t2")
    # the old tables are the backup
    assert len(got["ws_items"]) == 453 and got["users"] == [USER]
    assert len(again["records"]) == 449 and len(again["people"]) == len(got["people"]) and len(again["members"]) == 1


def test_a_new_server_starts_empty(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/new.db")
    monkeypatch.setattr(config, "DATABASE_IS_SQLITE", True)

    async def go():
        await migrate.run(engine)
        async with engine.connect() as c:
            n = [(await c.execute(select(func.count()).select_from(t))).scalar() for t in (models.Company.__table__, models.User.__table__)]
        await engine.dispose()
        return n
    assert asyncio.run(go()) == [1, 0]
