"""ORM models. Each row carries the full record in a JSONB ``data`` column.

Top-level ``id``/``token`` are duplicated out of ``data`` for indexed lookups;
the data layer (store.py) keeps them in sync on every upsert.
"""
from sqlalchemy import JSON, Boolean, Float, Integer, LargeBinary, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

# Portable JSON column: JSONB on Postgres, generic JSON (TEXT-backed) on SQLite
# and others, so the same models run against either backend.
JSONType = JSON().with_variant(JSONB(), "postgresql")


class Candidate(Base):
    __tablename__ = "candidates"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    token: Mapped[str | None] = mapped_column(String, index=True, nullable=True)
    data: Mapped[dict] = mapped_column(JSONType, nullable=False)


class Carrier(Base):
    __tablename__ = "carriers"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    token: Mapped[str | None] = mapped_column(String, index=True, nullable=True)
    data: Mapped[dict] = mapped_column(JSONType, nullable=False)


class Portfolio(Base):
    __tablename__ = "portfolios"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    data: Mapped[dict] = mapped_column(JSONType, nullable=False)


class OptOut(Base):
    __tablename__ = "sms_optouts"

    phone: Mapped[str] = mapped_column(String, primary_key=True)


class KV(Base):
    """Tiny key/value table for module-local persistence (none required yet)."""

    __tablename__ = "kv"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


# ── Accounts ─────────────────────────────────────────────────────────────────
class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    email: Mapped[str] = mapped_column(String, unique=True, index=True)
    name: Mapped[str] = mapped_column(String, default="")
    code: Mapped[str] = mapped_column(String, unique=True)  # short owner id used on records ("NP")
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


# ── Shared workspace (what every signed-in teammate sees) ────────────────────
class WsItem(Base):
    """One synced record. ``rev`` is a workspace-wide, gap-free counter."""

    __tablename__ = "ws_items"

    collection: Mapped[str] = mapped_column(String, primary_key=True)
    id: Mapped[str] = mapped_column(String, primary_key=True)
    rev: Mapped[int] = mapped_column(Integer, index=True)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    data: Mapped[dict | None] = mapped_column(JSONType, nullable=True)
    updated_by: Mapped[str] = mapped_column(String, default="")
    updated_at: Mapped[str] = mapped_column(String, default="")


class WsCounter(Base):
    __tablename__ = "ws_counter"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rev: Mapped[int] = mapped_column(Integer, default=0)


class WsBlob(Base):
    """File bytes, kept in the database so they survive redeploys."""

    __tablename__ = "ws_blobs"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    type: Mapped[str] = mapped_column(String, default="application/octet-stream")
    sha256: Mapped[str] = mapped_column(String, default="")
    size: Mapped[int] = mapped_column(Integer, default=0)
    bytes: Mapped[bytes] = mapped_column(LargeBinary)
    created_by: Mapped[str] = mapped_column(String, default="")


# ── E-signature ──────────────────────────────────────────────────────────────
class EsignEnvelope(Base):
    """Server-owned copy of every sent envelope; browsers cannot overwrite it."""

    __tablename__ = "esign_envelopes"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    open: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    data: Mapped[dict] = mapped_column(JSONType)


class EsignLink(Base):
    __tablename__ = "esign_links"

    token_hash: Mapped[str] = mapped_column(String, primary_key=True)
    envelope_id: Mapped[str] = mapped_column(String, index=True)
    recipient_id: Mapped[str] = mapped_column(String, index=True)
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
class AutomationRule(Base):
    __tablename__ = "automation_rules"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    data: Mapped[dict] = mapped_column(JSONType)


class AutomationRun(Base):
    """One action of one rule for one person. The id is what makes it happen only once."""

    __tablename__ = "automation_runs"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    rule_id: Mapped[str] = mapped_column(String, index=True)
    status: Mapped[str] = mapped_column(String, index=True)  # waiting | working | job | done | skipped | failed
    due: Mapped[float] = mapped_column(Float, index=True)
    updated: Mapped[float] = mapped_column(Float, index=True, default=0)
    data: Mapped[dict] = mapped_column(JSONType)
