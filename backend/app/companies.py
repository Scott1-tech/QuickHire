"""The companies on this server, and choosing one to work for."""
import asyncio
import secrets
import time
from contextlib import asynccontextmanager

from sqlalchemy import func, select, update

from . import config, connections, tenancy
from .db import ALL_COMPANIES, async_session
from .definitions import now_iso
from .models import Company, User

# Seconds a company's settings are remembered. With Postgres other copies of the app may
# change them (pause a company, save its phone keys), so there they are always read.
_KEEP = 30 if config.DATABASE_IS_SQLITE else 0
_known: dict[str, tuple[float, Company | None]] = {}


async def get(org_id: str) -> Company | None:
    at, row = _known.get(org_id, (0.0, None))
    if row is None or time.monotonic() - at > _KEEP:
        async with async_session() as s:
            row = await s.get(Company, org_id)
        _known[org_id] = (time.monotonic(), row)
    return row


def forget(org_id: str) -> None:
    _known.pop(org_id, None)


def _kit(row: Company | None) -> tuple[dict, str, str]:
    return (connections.unseal(row.connections), row.name, row.contact) if row else ({}, "", "")


async def enter(org_id: str, row: Company | None = None) -> Company | None:
    """Work for this company until the end of the request. None if it is unknown or suspended."""
    row = row or await get(org_id)
    if row and row.status != "active":
        return None
    if not row and org_id != tenancy.HOME:
        return None
    tenancy.enter(org_id, *_kit(row))
    return row or Company(id=org_id, name="", status="active", intake_key="")


async def by_key(key: str) -> str | None:
    """The company a webhook address belongs to."""
    async with async_session() as s:
        return (await s.execute(select(Company.id).where(Company.intake_key == key, Company.status == "active"))).scalar()


async def active() -> list[str]:
    async with async_session() as s:
        return list((await s.execute(select(Company.id).where(Company.status == "active").order_by(Company.id))).scalars())


@asynccontextmanager
async def working_for(org_id: str):
    """A background job's turn for one company."""
    row = await get(org_id)
    with tenancy.acting_as(org_id, *_kit(row)):
        yield


async def for_each(orgs, work, what: str) -> None:
    """Several companies side by side, so a busy one does not hold up the others.
    Trouble in one does not stop the next."""
    lane = asyncio.Semaphore(1 if config.DATABASE_IS_SQLITE else 4)

    async def one_company(org: str) -> None:
        async with lane:
            try:
                async with working_for(org):
                    await work()
            except Exception as e:  # noqa: BLE001
                print(f"WARNING: {what} of {org} failed: {type(e).__name__}: {e}")
    await asyncio.gather(*(asyncio.create_task(one_company(o)) for o in sorted(orgs)))


async def create(name: str, contact: str = "") -> Company:
    async with async_session() as s:
        row = Company(id="co_" + secrets.token_hex(8), name=name.strip()[:120], contact=contact, intake_key=secrets.token_urlsafe(18), created_at=now_iso())
        s.add(row)
        await s.commit()
    return row


async def change(org_id: str, **fields) -> Company | None:
    async with async_session() as s:
        await s.execute(update(Company).where(Company.id == org_id).values(**fields))
        await s.commit()
    forget(org_id)
    return await get(org_id)


async def name() -> str:
    row = await get(tenancy.current())
    return (row.name if row else "") or config.COMPANY_NAME


async def overview() -> list[dict]:
    """For the people who run the server: which companies there are, not what is in them."""
    async with async_session() as s:
        rows = (await s.execute(select(Company).order_by(Company.created_at))).scalars().all()
        people = dict((await s.execute(select(User.org_id, func.count()).where(User.status != "disabled").group_by(User.org_id), execution_options=ALL_COMPANIES)).tuples().all())
        joined = set((await s.execute(select(User.org_id).where(User.status == "active", User.role == "owner").distinct(), execution_options=ALL_COMPANIES)).scalars())
    return [{"id": r.id, "name": r.name, "status": r.status, "createdAt": r.created_at, "people": people.get(r.id, 0), "joined": r.id in joined, "home": r.id == tenancy.HOME} for r in rows]
