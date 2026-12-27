"""Applications, carrier requirements, opt-outs and settings of the current company.

Every function opens its own short transaction, so callers don't have to thread a
session through deep call chains (e.g. the DocuSign reconcile logic).
"""
import re
import uuid
from datetime import datetime, timezone

from sqlalchemy import delete, or_, select

from .db import ALL_COMPANIES, async_session, one
from .definitions import empty_checklist, now_iso
from .models import KV, Candidate, Carrier, LeadSource, OptOut, Portfolio


def new_uuid() -> str:
    return str(uuid.uuid4())


def new_token() -> str:
    return uuid.uuid4().hex + uuid.uuid4().hex[:16]  # 48 hex chars ≈ 24 random bytes


# ── SMS opt-out registry (TCPA STOP handling) ───────────────────────────────
def norm_phone(p) -> str:
    digits = re.sub(r"[^0-9]", "", str(p or ""))
    return re.sub(r"^1(\d{10})$", r"\1", digits)


async def is_opted_out(phone) -> bool:
    n = norm_phone(phone)
    if not n:
        return False
    async with async_session() as s:
        row = await one(s, OptOut, n)
        return row is not None


async def add_optout(phone) -> None:
    n = norm_phone(phone)
    if not n:
        return
    async with async_session() as s:
        if not await one(s, OptOut, n):
            s.add(OptOut(phone=n))
            await s.commit()


async def remove_optout(phone) -> None:
    n = norm_phone(phone)
    async with async_session() as s:
        await s.execute(delete(OptOut).where(OptOut.phone == n))
        await s.commit()


# ── Candidate migration (parity with legacy import) ─────────────────────────
def _copy_driver_docs(driver_files: dict) -> dict:
    docs = {}
    for src in ("cdlFront", "cdlBack", "medicalCard"):
        if driver_files.get(src):
            docs[src] = {**driver_files[src], "uploadedAt": now_iso(), "uploadedBy": "Driver"}
    return docs


def migrate(r: dict) -> dict:
    if r.get("stage"):
        return r
    app = r.get("application") or {}
    consent_done = app.get("consentPsp") and app.get("consentMvr") and app.get("consentEmployment")
    out = {
        **r,
        "stage": "Lead",
        "subStatus": "in_progress",
        "recruiter": "Admin",
        "stageChangedAt": r.get("createdAt"),
        "lastActivityAt": r.get("submittedAt") or r.get("createdAt"),
        "linkSentCount": 1,
        "linkLastSentAt": r.get("createdAt"),
        "linkLastChannels": ["email"],
        "linkLastStatus": "sent",
        "linkExpiresAt": r.get("linkExpiresAt"),
        "consentCompletedAt": r.get("submittedAt") if consent_done else None,
        "driverFiles": r.get("files") or {},
        "signature": r.get("signature"),
        "checklist": empty_checklist(),
        "documents": _copy_driver_docs(r.get("files") or {}),
        "pev": [{"companyName": e.get("companyName", ""), "status": "not_started", "notes": "", "verifiedDate": None} for e in (app.get("employers") or [])],
        "activity": ([{"id": new_uuid(), "type": "application_submitted", "by": "Driver", "at": r.get("submittedAt"), "note": "Driver submitted their application."}] if r.get("submittedAt") else []),
    }
    out.pop("status", None)
    out.pop("files", None)
    return out


def add_activity(candidate: dict, type_: str, by: str, note: str, **meta) -> None:
    candidate.setdefault("activity", [])
    candidate["activity"].append({"id": new_uuid(), "type": type_, "by": by, "at": now_iso(), "note": note, **meta})
    candidate["lastActivityAt"] = now_iso()


# ── Candidate data layer ─────────────────────────────────────────────────────
NEWEST = 1000  # the most applications any list looks at


async def read_all(limit: int = NEWEST) -> list[dict]:
    """The newest applications."""
    async with async_session() as s:
        rows = (await s.execute(select(Candidate).order_by(Candidate.created.desc()).limit(limit))).scalars().all()
    return [migrate(r.data) for r in rows]


async def waiting_for_review(limit: int = 200) -> list[dict]:
    async with async_session() as s:
        rows = (await s.execute(select(Candidate).where(Candidate.sub_status == "new_unreviewed").order_by(Candidate.created.desc()).limit(limit))).scalars().all()
    return [migrate(r.data) for r in rows]


async def find_same(phone: str = "", email: str = "", source_id: str = "") -> dict | None:
    """An application we already have from this person, or from this very lead."""
    async with async_session() as s:
        if source_id and (seen := await one(s, LeadSource, source_id[:200])):
            if row := await one(s, Candidate, seen.application_id):
                return migrate(row.data)
        ways = [c for c in (Candidate.email == email.strip().lower() if email else None, Candidate.phone == norm_phone(phone) if norm_phone(phone) else None) if c is not None]
        row = (await s.execute(select(Candidate).where(or_(*ways)).order_by(Candidate.created.desc()).limit(1))).scalars().first() if ways else None
    return migrate(row.data) if row else None


async def find_by_id(cid: str) -> dict | None:
    async with async_session() as s:
        row = await one(s, Candidate, cid)
    return migrate(row.data) if row else None


async def _whose(model, token: str) -> str | None:
    """The company that sent this link."""
    if not token:
        return None
    async with async_session() as s:
        return (await s.execute(select(model.org_id).where(model.token == token), execution_options=ALL_COMPANIES)).scalar()


async def find_by_token(token: str) -> dict | None:
    """For the driver who opened their link: finds the company first, then works for it."""
    from . import companies
    org = await _whose(Candidate, token)
    if not org or not await companies.enter(org):
        return None
    async with async_session() as s:
        row = (await s.execute(select(Candidate).where(Candidate.token == token))).scalars().first()
    return migrate(row.data) if row else None


def columns(record: dict) -> dict:
    return {"token": record.get("token"), "email": str(record.get("email") or "").strip().lower()[:200], "phone": norm_phone(record.get("phone"))[:20],
            "sub_status": str(record.get("subStatus") or "")[:40], "created": str(record.get("createdAt") or "")[:40], "data": record}


def source_ids(record: dict) -> set[str]:
    return {str((x or {}).get("sourceId") or "")[:200] for x in record.get("sources") or []} - {""}


async def upsert(record: dict) -> dict:
    async with async_session() as s:
        row = await one(s, Candidate, record["id"])
        if not row:
            row = Candidate(id=record["id"])
            s.add(row)
        for k, v in columns(record).items():
            setattr(row, k, v)
        for sid in source_ids(record):
            if not await one(s, LeadSource, sid):
                s.add(LeadSource(source_id=sid, application_id=record["id"]))
        await s.commit()
    return record


# ── Carrier data layer ───────────────────────────────────────────────────────
async def read_carriers() -> list[dict]:
    async with async_session() as s:
        rows = (await s.execute(select(Carrier))).scalars().all()
    return [r.data for r in rows]


async def find_carrier_by_id(cid: str) -> dict | None:
    async with async_session() as s:
        row = await one(s, Carrier, cid)
    return row.data if row else None


async def find_carrier_by_token(token: str) -> dict | None:
    from . import companies
    org = await _whose(Carrier, token)
    if not org or not await companies.enter(org):
        return None
    async with async_session() as s:
        row = (await s.execute(select(Carrier).where(Carrier.token == token))).scalars().first()
    return row.data if row else None


async def upsert_carrier(carrier: dict) -> dict:
    async with async_session() as s:
        row = await one(s, Carrier, carrier["id"])
        if row:
            row.data = carrier
            row.token = carrier.get("token")
        else:
            s.add(Carrier(id=carrier["id"], token=carrier.get("token"), data=carrier))
        await s.commit()
    return carrier


async def delete_carrier(cid: str) -> bool:
    async with async_session() as s:
        row = await one(s, Carrier, cid)
        if not row:
            return False
        await s.delete(row)
        await s.commit()
    return True


# ── Portfolio data layer ─────────────────────────────────────────────────────
async def read_portfolios() -> list[dict]:
    async with async_session() as s:
        rows = (await s.execute(select(Portfolio))).scalars().all()
    return [r.data for r in rows]


async def find_portfolio(pid: str) -> dict | None:
    async with async_session() as s:
        row = await one(s, Portfolio, pid)
    return row.data if row else None


async def upsert_portfolio(p: dict) -> dict:
    async with async_session() as s:
        row = await one(s, Portfolio, p["id"])
        if row:
            row.data = p
        else:
            s.add(Portfolio(id=p["id"], data=p))
        await s.commit()
    return p


# ── Key/value store (small server-side settings, e.g. Anna's API key) ────────
async def kv_get(key: str) -> str | None:
    async with async_session() as s:
        row = await one(s, KV, key)
    return row.value if row else None


async def kv_set(key: str, value: str) -> None:
    async with async_session() as s:
        row = await one(s, KV, key)
        if row:
            row.value = value
        else:
            s.add(KV(key=key, value=value))
        await s.commit()


async def kv_prefix(prefix: str) -> dict[str, str]:
    """All entries whose key starts with ``prefix``, keyed by the remainder."""
    async with async_session() as s:
        rows = (await s.execute(select(KV).where(KV.key.startswith(prefix, autoescape=True)))).scalars().all()
    return {r.key[len(prefix):]: r.value for r in rows}


async def kv_delete(key: str) -> None:
    async with async_session() as s:
        row = await one(s, KV, key)
        if row:
            await s.delete(row)
            await s.commit()
