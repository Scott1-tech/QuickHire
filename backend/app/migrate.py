"""Creating the tables, and moving a single-company database into them.

Before QuickHire served several companies, all data lived in tables without a
company. Those rows are copied once, as they are, to the company that runs the
server. The old tables stay untouched, so nothing can be lost by the move.
"""
import secrets
import time

from sqlalchemy import JSON, Boolean, Column, Float, Integer, LargeBinary, MetaData, String, Table, Text, inspect, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.schema import CreateColumn

from . import config, people, store, tenancy
from .definitions import now_iso

MOVED = "moved_from_single_company"
LOCK_ID = 7_201_955  # any fixed number: one copy of the app prepares the database at a time
PAGE = 200

_old = MetaData()
_json = JSON().with_variant(JSONB(), "postgresql")


def _table(name: str, *columns) -> Table:
    return Table(name, _old, *columns)


def _s(name: str, key: bool = False) -> Column:
    return Column(name, String, primary_key=key)


CANDIDATES = _table("candidates", _s("id", True), _s("token"), Column("data", _json))
CARRIERS = _table("carriers", _s("id", True), _s("token"), Column("data", _json))
PORTFOLIOS = _table("portfolios", _s("id", True), Column("data", _json))
OPTOUTS = _table("sms_optouts", _s("phone", True))
SETTINGS = _table("kv", _s("key", True), Column("value", Text))
USERS = _table("users", _s("id", True), *(_s(c) for c in ("email", "name", "code", "role", "status", "password_hash", "link_hash")), Column("link_expires", Float), _s("created_at"))
ITEMS = _table("ws_items", _s("collection", True), _s("id", True), Column("rev", Integer), Column("deleted", Boolean), Column("data", _json), _s("updated_by"), _s("updated_at"))
BLOBS = _table("ws_blobs", _s("id", True), _s("type"), _s("sha256"), Column("size", Integer), Column("bytes", LargeBinary), _s("created_by"))
ENVELOPES = _table("esign_envelopes", _s("id", True), Column("open", Boolean), Column("data", _json))
LINKS = _table("esign_links", _s("token_hash", True), _s("envelope_id"), _s("recipient_id"), _s("kind"), Column("revoked", Boolean), _s("session_hash"), _s("sms_hash"),
               Column("sms_expires", Float), Column("code_ok", Boolean), Column("fails", Integer), Column("locked_until", Float), _s("created_by"))
RULES = _table("automation_rules", _s("id", True), Column("enabled", Boolean), Column("data", _json))
RUNS = _table("automation_runs", _s("id", True), _s("rule_id"), _s("status"), Column("due", Float), Column("updated", Float), Column("data", _json))


async def run(engine) -> None:
    from . import models
    from .db import Base

    async with engine.begin() as conn:
        if not config.DATABASE_IS_SQLITE:
            await conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": LOCK_ID})
        await conn.run_sync(Base.metadata.create_all)
        added = await conn.run_sync(_add_columns, Base.metadata)
        await conn.run_sync(lambda c: [i.create(c, checkfirst=True) for t in Base.metadata.sorted_tables for i in t.indexes])  # new ones on older tables
        async with AsyncSession(bind=conn, expire_on_commit=False, join_transaction_mode="create_savepoint") as s:
            await _start(s, models, set(await conn.run_sync(lambda c: inspect(c).get_table_names())))
            if "records" in added or "envelopes" in added:
                await _describe_again(s, models)
            await s.commit()
    if not config.DATABASE_IS_SQLITE:
        await _fast_search(engine)


def _add_columns(conn, metadata) -> set[str]:
    """Columns that newer versions brought. Each has a default, so old rows stay valid."""
    changed = set()
    for t in metadata.sorted_tables:
        have = {c["name"] for c in inspect(conn).get_columns(t.name)}
        for c in t.columns:
            if c.name not in have:
                conn.execute(text(f'ALTER TABLE {t.name} ADD COLUMN {CreateColumn(c).compile(dialect=conn.dialect)}'))
                changed.add(t.name)
    return changed


async def _describe_again(s: AsyncSession, m) -> None:
    """Fill the new columns of rows that were there before them."""
    from . import workspace as ws
    from .esign.service import when_next
    for model, fill in ((m.WsItem, lambda r: ws.describe(r, None if r.deleted else r.data)), (m.EsignEnvelope, lambda r: setattr(r, "next", when_next(r.data)))):
        for (org,) in (await s.execute(select(m.Company.id))).all():
            with tenancy.acting_as(org):
                ids = (await s.execute(select(*(c for c in model.__table__.primary_key.columns if c.name != "org_id")))).all()
                for i in range(0, len(ids), PAGE):
                    for r in (await s.execute(select(model).where(model.id.in_({x[-1] for x in ids[i:i + PAGE]})))).scalars():
                        fill(r)
                    await s.flush()
                    s.expunge_all()


async def _fast_search(engine) -> None:
    """Finding part of a name or phone number among a million needs these. Without
    them (some hosts do not allow extensions) search still works, only slower."""
    try:
        async with engine.begin() as conn:
            await conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": LOCK_ID})
            for name in ("pg_trgm", "btree_gin"):
                await conn.execute(text(f"CREATE EXTENSION IF NOT EXISTS {name}"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_people_search ON people USING gin (org_id, search gin_trgm_ops)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_records_words ON records USING gin (org_id, words gin_trgm_ops) WHERE words <> ''"))
    except Exception as e:  # noqa: BLE001
        print(f"WARNING: fast search is not available on this database: {type(e).__name__}: {str(e)[:200]}")


async def _start(s: AsyncSession, m, tables: set[str]) -> None:
    home = await s.get(m.Company, tenancy.HOME)
    if not home:
        home = m.Company(id=tenancy.HOME, name=config.COMPANY_NAME, intake_key=secrets.token_urlsafe(18), created_at=now_iso())
        s.add(home)
        await s.flush()
    if await s.get(m.Platform, MOVED):
        return
    with tenancy.acting_as(tenancy.HOME):
        counts = await _move(s, m, home, tables)
    s.add(m.Platform(key=MOVED, value=now_iso()))
    if any(counts.values()):
        print("Moved to the multi-company database: " + ", ".join(f"{n} {k}" for k, n in counts.items() if n))


async def _rows(s: AsyncSession, table: Table):
    """Every row of an old table, a page at a time, in order of its id."""
    key, last = list(table.primary_key.columns), None
    size = 5 if table is BLOBS else PAGE
    while True:
        q = select(table).order_by(*key).limit(size)
        if last is not None:
            q = q.where(key[0] > last[0]) if len(key) == 1 else q.where((key[0] > last[0]) | ((key[0] == last[0]) & (key[1] > last[1])))
        rows = (await s.execute(q)).mappings().all()
        for row in rows:
            yield dict(row)
        await s.flush()
        s.expunge_all()
        if len(rows) < size:
            return
        last = [rows[-1][k.name] for k in key]


async def _move(s: AsyncSession, m, home, tables: set[str]) -> dict[str, int]:
    from . import workspace as ws
    from .automation import TIMED
    from .esign.service import when_done, when_next, when_sent

    n = dict.fromkeys(("teammates", "applications", "carriers", "matches", "opt-outs", "settings", "leads and drivers", "other records", "files", "envelopes", "signing links", "automations", "automation results"), 0)
    codes: dict[str, str] = {}

    async def old(table: Table):
        if table.name in tables:
            async for row in _rows(s, table):
                yield row

    async for r in old(USERS):
        codes.setdefault(r["name"] or "", r["code"])
        s.add(m.User(**r))
        n["teammates"] += 1
    async for r in old(SETTINGS):
        if r["key"] == "workspace:name":
            home.name = r["value"][:120]
            await s.merge(home)
        else:
            s.add(m.KV(**r))
        n["settings"] += 1
    seen: set[str] = set()
    async for r in old(CANDIDATES):
        d = r["data"] or {}
        s.add(m.Candidate(id=r["id"], **{**store.columns(d), "token": r["token"], "data": d}))
        for sid in store.source_ids(d) - seen:
            seen.add(sid)
            s.add(m.LeadSource(source_id=sid, application_id=r["id"]))
        n["applications"] += 1
    for table, model, label in ((CARRIERS, m.Carrier, "carriers"), (PORTFOLIOS, m.Portfolio, "matches"), (OPTOUTS, m.OptOut, "opt-outs"), (BLOBS, m.WsBlob, "files"), (LINKS, m.EsignLink, "signing links"), (RUNS, m.AutomationRun, "automation results")):
        async for r in old(table):
            s.add(model(**r))
            n[label] += 1
    now = time.time()
    async for r in old(ITEMS):
        base = {"collection": r["collection"], "id": r["id"], "rev": 1, "changed": now, "deleted": bool(r["deleted"]), "data": r["data"], "updated_by": r["updated_by"] or "", "updated_at": r["updated_at"] or ""}
        if r["collection"] not in people.COLLECTIONS:
            item = m.WsItem(**base)
            ws.describe(item, None if r["deleted"] else r["data"])
            s.add(item)
            n["other records"] += 1
            continue
        row, d = m.Person(**base), None if r["deleted"] else r["data"]
        if d:
            people.index(row, d, str(d.get("ownerId") or "") if row.collection == people.LEADS else codes.get(str(d.get("ownerName") or ""), ""))
        else:
            row.live = False
        s.add(row)
        await people.file_papers(s, row, d)
        n["leads and drivers"] += 1
    async for r in old(ENVELOPES):
        s.add(m.EsignEnvelope(id=r["id"], open=bool(r["open"]), data=r["data"], sent=when_sent(r["data"]), completed=when_done(r["data"]), next=when_next(r["data"])))
        n["envelopes"] += 1
    async for r in old(RULES):
        d = r["data"] or {}
        timed = (d.get("when") or {}).get("type") in TIMED
        s.add(m.AutomationRule(id=r["id"], enabled=bool(r["enabled"]), data=d, scanned=d.get("activeFrom") or 0 if timed and not d.get("existing") else 0))
        n["automations"] += 1
    await s.flush()
    return n
