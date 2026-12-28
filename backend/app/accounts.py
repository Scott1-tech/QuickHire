"""User accounts, password hashing, sessions and one-time links.

Signing in, session cookies and invitation links work before we know the company,
so those few lookups search every company. All others see one company's team.
"""
import asyncio
import base64
import hashlib
import hmac
import os
import re
import secrets
import time

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from . import tenancy
from .db import ALL_COMPANIES, async_session
from .definitions import now_iso
from .models import AuthSession, Company, User

COOKIE = "qh_session"
SESSION_TTL = 60 * 60 * 24 * 14
INVITE_TTL = 60 * 60 * 24 * 7
RESET_TTL = 60 * 60
ROLES = ("owner", "manager", "recruiter")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")

_N, _R, _P = 2 ** 14, 8, 1
_has_users = False  # flips once and never back, so the check costs nothing afterwards


def sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.scrypt(pw.encode(), salt=salt, n=_N, r=_R, p=_P)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(dk).decode()


def verify_password(pw: str, stored: str | None) -> bool:
    if not stored:
        # Spend the same time as a real check so accounts cannot be probed.
        hashlib.scrypt(pw.encode(), salt=b"0" * 16, n=_N, r=_R, p=_P)
        return False
    try:
        _, salt, dk = stored.split("$")
        got = hashlib.scrypt(pw.encode(), salt=base64.b64decode(salt), n=_N, r=_R, p=_P)
        return hmac.compare_digest(got, base64.b64decode(dk))
    except (ValueError, TypeError):
        return False


def password_problem(pw) -> str | None:
    if not isinstance(pw, str) or len(pw) < 10:
        return "Use a password of at least 10 characters."
    if len(pw) > 200:
        return "That password is too long."
    return None


def public(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name or u.email, "code": u.code, "role": u.role, "status": u.status}


async def hash_later(pw: str) -> str:
    """Hashing is slow on purpose; do it aside so everyone else's requests go on."""
    return await asyncio.to_thread(hash_password, pw)


async def verify(pw: str, stored: str | None) -> bool:
    return await asyncio.to_thread(verify_password, pw, stored)


async def has_users() -> bool:
    global _has_users
    if _has_users:
        return True
    async with async_session() as s:
        _has_users = (await s.execute(select(User.id).limit(1), execution_options=ALL_COMPANIES)).first() is not None
    return _has_users


async def _free_code(s, name: str, email: str) -> str:
    parts = [p for p in re.split(r"[^A-Za-z]+", name or email.split("@")[0]) if p]
    base = ("".join(p[0] for p in parts[:2]) or "U").upper()
    if len(base) < 2 and parts:
        base = parts[0][:2].upper()
    taken = set((await s.execute(select(User.code))).scalars().all())
    code, n = base, 2
    while code in taken:
        code, n = f"{base}{n}", n + 1
    return code


async def create_user(email: str, name: str, role: str, password: str | None = None) -> User:
    global _has_users
    hashed = await hash_later(password) if password else None
    async with async_session() as s:
        u = User(id="u_" + secrets.token_hex(8), email=email.strip().lower(), name=name.strip(), role=role,
                 code=await _free_code(s, name, email), status="active" if password else "invited",
                 password_hash=hashed, created_at=now_iso())
        s.add(u)
        try:
            await s.commit()
        except IntegrityError as e:
            raise ValueError("That email already has a QuickHire account.") from e
    _has_users = True
    return u


async def all_users() -> list[User]:
    async with async_session() as s:
        return list((await s.execute(select(User).order_by(User.created_at))).scalars().all())


async def get_user(uid: str) -> User | None:
    async with async_session() as s:
        return (await s.execute(select(User).where(User.id == uid))).scalars().first()


async def by_email(email: str) -> User | None:
    """Any company: this is how someone signs in."""
    async with async_session() as s:
        return (await s.execute(select(User).where(User.email == email.strip().lower()), execution_options=ALL_COMPANIES)).scalars().first()


async def update_user(uid: str, **fields) -> User | None:
    async with async_session() as s:
        u = (await s.execute(select(User).where(User.id == uid))).scalars().first()
        if not u:
            return None
        for k, v in fields.items():
            setattr(u, k, v)
        await s.commit()
        return u


async def new_link(uid: str, ttl: int) -> str:
    token = secrets.token_urlsafe(32)
    await update_user(uid, link_hash=sha(token), link_expires=time.time() + ttl)
    return token


async def by_link(token: str) -> User | None:
    async with async_session() as s:
        u = (await s.execute(select(User).where(User.link_hash == sha(token)), execution_options=ALL_COMPANIES)).scalars().first()
    if not u or u.status == "disabled" or not u.link_expires or u.link_expires < time.time():
        return None
    return u


async def new_session(uid: str) -> str:
    token = secrets.token_urlsafe(32)
    async with async_session() as s:
        await s.execute(delete(AuthSession).where(AuthSession.expires < time.time()))
        s.add(AuthSession(token_hash=sha(token), user_id=uid, expires=time.time() + SESSION_TTL))
        await s.commit()
    return token


async def end_session(token: str) -> None:
    async with async_session() as s:
        await s.execute(delete(AuthSession).where(AuthSession.token_hash == sha(token)))
        await s.commit()


async def end_all_sessions(uid: str) -> None:
    async with async_session() as s:
        await s.execute(delete(AuthSession).where(AuthSession.user_id == uid))
        await s.commit()


async def user_for_session(token: str | None) -> tuple[User, Company] | tuple[None, None]:
    """Whose session this is, and their company as it is right now."""
    if not token:
        return None, None
    async with async_session() as s:
        row = await s.get(AuthSession, sha(token))
        if not row or row.expires < time.time():
            return None, None
        found = (await s.execute(select(User, Company).join(Company, Company.id == User.org_id).where(User.id == row.user_id), execution_options=ALL_COMPANIES)).first()
    return (found[0], found[1]) if found and found[0].status == "active" and found[1].status == "active" else (None, None)
