"""ORM models.

A company's rows carry ``org_id``. ``app.db`` filters every query by it and stamps
it on every new row, so nothing here is read or written across companies.
Records keep their full content in a JSON ``data`` column; the other columns are
taken from it on every write so the database can find, sort and count them.
"""
from sqlalchemy import JSON, BigInteger, Boolean, Float, Index, Integer, LargeBinary, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, declared_attr, mapped_column

from .db import Base

# Portable JSON column: JSONB on Postgres, generic JSON (TEXT-backed) on SQLite
# and others, so the same models run against either backend.
JSONType = JSON().with_variant(JSONB(), "postgresql")


class Owned:
    """Belongs to one company."""

    @declared_attr
    def org_id(cls) -> Mapped[str]:  # noqa: N805
        return mapped_column(String)


class CompanyRow(Owned):
    """A row whose id is only unique inside its company."""

    @declared_attr
    def org_id(cls) -> Mapped[str]:  # noqa: N805
        return mapped_column(String, primary_key=True, sort_order=-10)


# ── The platform ─────────────────────────────────────────────────────────────
class Company(Base):
    __tablename__ = "companies"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, default="")
    contact: Mapped[str] = mapped_column(String, default="")  # where drivers' replies go
    status: Mapped[str] = mapped_column(String, default="active")  # active | suspended
    intake_key: Mapped[str] = mapped_column(String, unique=True)  # part of this company's webhook addresses
    connections: Mapped[str | None] = mapped_column(Text, nullable=True)  # encrypted, see app/connections.py
    created_at: Mapped[str] = mapped_column(String, default="")


class Platform(Base):
    """Settings of the server itself, not of any company."""

    __tablename__ = "platform"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


# ── Accounts ─────────────────────────────────────────────────────────────────
class User(Owned, Base):
    __tablename__ = "members"
    __table_args__ = (UniqueConstraint("org_id", "code"),)

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, index=True)
    email: Mapped[str] = mapped_column(String, unique=True, index=True)  # one person, one company
    name: Mapped[str] = mapped_column(String, default="")
    code: Mapped[str] = mapped_column(String)  # short owner id used on records ("NP")
    role: Mapped[str] = mapped_column(String, default="recruiter")  # owner | manager | recruiter
    status: Mapped[str] = mapped_column(String, default="invited")  # invited | active | disabled
    password_hash: Mapped[str | None] = mapped_column(String, nullable=True)
    link_hash: Mapped[str | None] = mapped_column(String, index=True, nullable=True)  # invite / reset link
    link_expires: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[str] = mapped_column(String, default="")


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    token_hash: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, index=True)
    expires: Mapped[float] = mapped_column(Float)


# ── Online applications and carrier requirements ─────────────────────────────
class Candidate(CompanyRow, Base):
    __tablename__ = "applications"
    __table_args__ = (Index("ix_applications_email", "org_id", "email"), Index("ix_applications_phone", "org_id", "phone"), Index("ix_applications_inbox", "org_id", "sub_status", "created"))

    id: Mapped[str] = mapped_column(String, primary_key=True)
    token: Mapped[str | None] = mapped_column(String, index=True, nullable=True)
    email: Mapped[str] = mapped_column(String, default="")
    phone: Mapped[str] = mapped_column(String, default="")
    sub_status: Mapped[str] = mapped_column(String, default="")
    created: Mapped[str] = mapped_column(String, default="")
    data: Mapped[dict] = mapped_column(JSONType, nullable=False)


class LeadSource(CompanyRow, Base):
    """Ids of leads already received, so a webhook that is sent twice counts once."""

    __tablename__ = "lead_sources"

    source_id: Mapped[str] = mapped_column(String, primary_key=True)
    application_id: Mapped[str] = mapped_column(String)


class Carrier(CompanyRow, Base):
    __tablename__ = "carrier_profiles"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    token: Mapped[str | None] = mapped_column(String, index=True, nullable=True)
    data: Mapped[dict] = mapped_column(JSONType, nullable=False)


class Portfolio(CompanyRow, Base):
    __tablename__ = "match_portfolios"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    data: Mapped[dict] = mapped_column(JSONType, nullable=False)


class OptOut(CompanyRow, Base):
    __tablename__ = "text_optouts"

    phone: Mapped[str] = mapped_column(String, primary_key=True)


class KV(CompanyRow, Base):
    """Small settings of one company."""

    __tablename__ = "company_settings"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


# ── What a team shares ───────────────────────────────────────────────────────
class Versioned(CompanyRow):
    """``rev`` counts the versions of this one record: saving needs the version you
    read. ``changed`` is when, so a browser can ask what is new."""

    rev: Mapped[int] = mapped_column(Integer, default=0)
    changed: Mapped[float] = mapped_column(Float, default=0)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    data: Mapped[dict | None] = mapped_column(JSONType, nullable=True)
    updated_by: Mapped[str] = mapped_column(String, default="")
    updated_at: Mapped[str] = mapped_column(String, default="")


class WsItem(Versioned, Base):
    """Everything shared except people: templates, tasks, messages, settings..."""

    __tablename__ = "records"
    __table_args__ = (
        Index("ix_records_changed", "org_id", "changed"),
        Index("ix_records_open", "org_id", "collection", "changed", "id", postgresql_where=text("open")),
        Index("ix_records_latest", "org_id", "collection", "changed", "id"),
        Index("ix_records_person", "org_id", "person", "collection"),
    )

    collection: Mapped[str] = mapped_column(String, primary_key=True)
    id: Mapped[str] = mapped_column(String, primary_key=True)
    # taken from ``data`` (app/workspace.py): still needs someone, whom it is about, and what it can be found by
    open: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    person: Mapped[str] = mapped_column(String, default="", server_default="")
    words: Mapped[str] = mapped_column(Text, default="", server_default="")


# Most screens only ask about people who are still in a pipeline.
_LIVE = {"postgresql_where": text("live")}


class Person(Versioned, Base):
    """A lead or a driver. The columns below come from ``data`` (app/people.py)."""

    __tablename__ = "people"
    __table_args__ = (
        Index("ix_people_changed", "org_id", "changed"),
        Index("ix_people_board", "org_id", "pipe", "stage", "since", **_LIVE),
        Index("ix_people_owner", "org_id", "owner", "pipe", "stage", "since", **_LIVE),
        Index("ix_people_due", "org_id", "due", **_LIVE),
        Index("ix_people_contact", "org_id", "pipe", "contact", **_LIVE),
        Index("ix_people_name", "org_id", "collection", "name", "id", **_LIVE),
        Index("ix_people_phone", "org_id", "phone"),
        Index("ix_people_email", "org_id", "email"),
        Index("ix_people_intake", "org_id", "intake"),
        Index("ix_people_created", "org_id", "collection", "created"),
        Index("ix_people_applied", "org_id", "applied"),
        Index("ix_people_hired", "org_id", "hired"),
    )

    collection: Mapped[str] = mapped_column(String, primary_key=True)  # recruit.leads | hire.drivers
    id: Mapped[str] = mapped_column(String, primary_key=True)
    live: Mapped[bool] = mapped_column(Boolean, default=True)  # not archived, not handed on
    pipe: Mapped[str] = mapped_column(String, default="")
    stage: Mapped[str] = mapped_column(String, default="")
    since: Mapped[float] = mapped_column(Float, default=0)
    owner: Mapped[str] = mapped_column(String, default="")
    name: Mapped[str] = mapped_column(String, default="")
    phone: Mapped[str] = mapped_column(String, default="")
    email: Mapped[str] = mapped_column(String, default="")
    source: Mapped[str] = mapped_column(String, default="")
    carrier: Mapped[str] = mapped_column(String, default="")
    search: Mapped[str] = mapped_column(Text, default="")
    created: Mapped[float] = mapped_column(Float, default=0)
    applied: Mapped[float] = mapped_column(Float, default=0)
    hired: Mapped[float] = mapped_column(Float, default=0)
    contact: Mapped[float] = mapped_column(Float, default=0)  # last contact
    due: Mapped[float] = mapped_column(Float, default=0)  # open next step, 0 when nothing is planned
    intake: Mapped[str] = mapped_column(String, default="")  # the online application behind a lead
    review: Mapped[bool] = mapped_column(Boolean, default=False)
    blocked: Mapped[bool] = mapped_column(Boolean, default=False)  # Do-Not-Contact
    example: Mapped[bool] = mapped_column(Boolean, default=False)
    # worked out by the browser that saved the record (web/src/pipes)
    ready: Mapped[bool] = mapped_column(Boolean, default=False)
    hot: Mapped[bool] = mapped_column(Boolean, default=False)
    quality: Mapped[str] = mapped_column(String, default="")


class Paper(CompanyRow, Base):
    """One document of one driver: what is missing, and what expires when."""

    __tablename__ = "papers"
    __table_args__ = (Index("ix_papers_exp", "org_id", "exp"), Index("ix_papers_name", "org_id", "person_name", "person_id", "key"), Index("ix_papers_status", "org_id", "status", "person_name", "person_id"))

    person_id: Mapped[str] = mapped_column(String, primary_key=True)
    key: Mapped[str] = mapped_column(String, primary_key=True)
    person_name: Mapped[str] = mapped_column(String, default="")
    pipe: Mapped[str] = mapped_column(String, default="")
    owner: Mapped[str] = mapped_column(String, default="")
    carrier: Mapped[str] = mapped_column(String, default="")
    name: Mapped[str] = mapped_column(String, default="")
    status: Mapped[str] = mapped_column(String, default="")  # collected | pending | missing
    required: Mapped[bool] = mapped_column(Boolean, default=False)
    exp: Mapped[float] = mapped_column(Float, default=0)


class WsBlob(CompanyRow, Base):
    """File bytes, kept in the database so they survive redeploys."""

    __tablename__ = "files"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    type: Mapped[str] = mapped_column(String, default="application/octet-stream")
    sha256: Mapped[str] = mapped_column(String, default="")
    size: Mapped[int] = mapped_column(BigInteger, default=0)
    bytes: Mapped[bytes] = mapped_column(LargeBinary)
    created_by: Mapped[str] = mapped_column(String, default="")


# ── E-signature ──────────────────────────────────────────────────────────────
class EsignEnvelope(CompanyRow, Base):
    """Server-owned copy of every sent envelope; browsers cannot overwrite it."""

    __tablename__ = "envelopes"
    __table_args__ = (Index("ix_envelopes_open", "org_id", "open", "sent"), Index("ix_envelopes_completed", "org_id", "completed"), Index("ix_envelopes_next", "next", postgresql_where=text("open")))

    id: Mapped[str] = mapped_column(String, primary_key=True)
    open: Mapped[bool] = mapped_column(Boolean, default=True)
    sent: Mapped[float] = mapped_column(Float, default=0)
    completed: Mapped[float] = mapped_column(Float, default=0)
    next: Mapped[float] = mapped_column(Float, default=0, server_default=text("0"))  # when it needs a reminder, to expire, or to be sealed
    data: Mapped[dict] = mapped_column(JSONType)


class EsignLink(Owned, Base):
    __tablename__ = "envelope_links"
    __table_args__ = (Index("ix_envelope_links_envelope", "org_id", "envelope_id"),)

    token_hash: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String)
    envelope_id: Mapped[str] = mapped_column(String)
    recipient_id: Mapped[str] = mapped_column(String)
    kind: Mapped[str] = mapped_column(String, default="email")  # email | copy | host
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    session_hash: Mapped[str | None] = mapped_column(String, nullable=True)
    sms_hash: Mapped[str | None] = mapped_column(String, nullable=True)
    sms_expires: Mapped[float | None] = mapped_column(Float, nullable=True)
    code_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    fails: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_by: Mapped[str] = mapped_column(String, default="")


# ── Automations ──────────────────────────────────────────────────────────────
class AutomationRule(CompanyRow, Base):
    __tablename__ = "rules"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # time-based rules have dealt with everything that came due up to here
    scanned: Mapped[float] = mapped_column(Float, default=0)
    scanned_id: Mapped[str] = mapped_column(String, default="")  # ...and stopped here, when there was more
    data: Mapped[dict] = mapped_column(JSONType)


class AutomationRun(CompanyRow, Base):
    """One action of one rule for one person. The id is what makes it happen only once."""

    __tablename__ = "rule_runs"
    __table_args__ = (Index("ix_rule_runs_due", "status", "due"), Index("ix_rule_runs_updated", "org_id", "updated"), Index("ix_rule_runs_rule", "org_id", "rule_id", "updated"))

    id: Mapped[str] = mapped_column(String, primary_key=True)
    rule_id: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String)  # waiting | working | job | done | skipped | failed
    due: Mapped[float] = mapped_column(Float)
    updated: Mapped[float] = mapped_column(Float, default=0)
    data: Mapped[dict] = mapped_column(JSONType)
