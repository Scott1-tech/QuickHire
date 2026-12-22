"""Sign-in, first-run setup, team invitations and password resets."""
import hmac
import time
from collections import defaultdict
from html import escape

from fastapi import APIRouter, Depends, Request, Response

from .. import accounts, config, messaging, ringcentral, store
from ..deps import base_url, client_ip, current_user, require_manager, require_user
from ..errors import error

router = APIRouter()

_WINDOW, _MAX_FAILS = 15 * 60, 8
_fails: dict[str, list[float]] = defaultdict(list)


def _throttle(*keys: str) -> None:
    now = time.time()
    for k in keys:
        _fails[k] = [t for t in _fails[k] if now - t < _WINDOW]
        if len(_fails[k]) >= _MAX_FAILS:
            raise error(429, "Too many attempts. Wait 15 minutes and try again.")


def _failed(*keys: str) -> None:
    for k in keys:
        _fails[k].append(time.time())


async def _body(request: Request) -> dict:
    try:
        b = await request.json()
    except ValueError:
        b = None
    if not isinstance(b, dict):
        raise error(400, "Body must be a JSON object")
    return b


async def _sign_in(request: Request, response: Response, uid: str) -> None:
    token = await accounts.new_session(uid)
    response.set_cookie(accounts.COOKIE, token, max_age=accounts.SESSION_TTL, httponly=True, samesite="lax",
                        secure=base_url(request).startswith("https://"), path="/")


async def _team() -> list[dict]:
    return [accounts.public(u) for u in await accounts.all_users()]


async def _company() -> str:
    return (await store.kv_get("workspace:name")) or config.COMPANY_NAME


@router.get("/api/auth/me")
async def me(user=Depends(current_user)):
    if not await accounts.has_users():
        return {"needsSetup": True, "setupCode": bool(config.ADMIN_PASSWORD), "company": await _company()}
    out = {"needsSetup": False, "company": await _company(), "user": accounts.public(user) if user else None}
    if user:
        out["team"] = await _team()
        out["email"], out["sms"] = config.email_enabled(), messaging.can_text()
        out["calls"] = ringcentral.is_configured()
    return out


@router.post("/api/auth/setup")
async def setup(request: Request, response: Response):
    b = await _body(request)
    if await accounts.has_users():
        raise error(409, "This workspace is already set up. Sign in instead.")
    ip = "setup:" + client_ip(request)
    _throttle(ip)
    if config.ADMIN_PASSWORD and not hmac.compare_digest(str(b.get("adminPassword") or "").encode(), config.ADMIN_PASSWORD.encode()):
        _failed(ip)
        raise error(403, "That admin password is not correct.")
    name, email = str(b.get("name") or "").strip()[:120], str(b.get("email") or "").strip()[:200]
    if not name or not accounts.EMAIL_RE.match(email):
        raise error(400, "Enter your name and a valid email.")
    problem = accounts.password_problem(b.get("password"))
    if problem:
        raise error(400, problem)
    user = await accounts.create_user(email, name, "owner", b["password"])
    if str(b.get("company") or "").strip():
        await store.kv_set("workspace:name", str(b["company"]).strip()[:120])
    await _sign_in(request, response, user.id)
    return {"user": accounts.public(user), "team": await _team(), "company": await _company()}


@router.post("/api/auth/login")
async def login(request: Request, response: Response):
    b = await _body(request)
    email = str(b.get("email") or "").strip().lower()[:200]
    keys = ("mail:" + email, "ip:" + client_ip(request))
    _throttle(*keys)
    user = await accounts.by_email(email)
    good = accounts.verify_password(str(b.get("password") or "")[:200], user.password_hash if user else None)
    if not good or user.status != "active":
        _failed(*keys)
        raise error(401, "Email or password is not correct.")
    _fails.pop(keys[0], None)
    await _sign_in(request, response, user.id)
    return {"user": accounts.public(user)}


@router.post("/api/auth/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(accounts.COOKIE)
    if token:
        await accounts.end_session(token)
    response.delete_cookie(accounts.COOKIE, path="/")
    return {"ok": True}


@router.post("/api/auth/password")
async def change_password(request: Request, response: Response, user=Depends(require_user)):
    b = await _body(request)
    key = "pw:" + user.id
    _throttle(key)
    if not accounts.verify_password(str(b.get("current") or ""), user.password_hash):
        _failed(key)
        raise error(403, "Your current password is not correct.")
    problem = accounts.password_problem(b.get("password"))
    if problem:
        raise error(400, problem)
    await accounts.update_user(user.id, password_hash=accounts.hash_password(b["password"]))
    await accounts.end_all_sessions(user.id)
    await _sign_in(request, response, user.id)
    return {"ok": True}


# ── invitations + resets ─────────────────────────────────────────────────────
def _mail(company: str, title: str, text: str, cta: str, link: str) -> str:
    return (f'<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1d1d1f">'
            f'<h2 style="margin:0 0 12px">{escape(title)}</h2><p style="line-height:1.5">{escape(text)}</p>'
            f'<p style="margin:24px 0"><a href="{escape(link, quote=True)}" style="background:#007AFF;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">{escape(cta)}</a></p>'
            f'<p style="font-size:12px;color:#6e6e73">Sent by {escape(company)} through QuickHire.</p></div>')


async def _invite(request: Request, user, inviter: str) -> dict:
    link = f"{base_url(request)}/app/join/{await accounts.new_link(user.id, accounts.INVITE_TTL)}"
    company = await _company()
    sent = await messaging.deliver_email(user.email, f"{inviter} invited you to {company} on QuickHire",
                                         _mail(company, f"Join {company} on QuickHire", f"{inviter} invited you to work together. The link is valid for 7 days.", "Accept invitation", link),
                                         f"{inviter} invited you to {company} on QuickHire: {link}")
    out = {"user": accounts.public(user), "emailed": bool(sent.get("sent"))}
    if not out["emailed"]:
        out["link"], out["reason"] = link, sent.get("reason")
    return out


@router.get("/api/team")
async def team(_user=Depends(require_user)):
    return await _team()


@router.post("/api/team/invite")
async def invite(request: Request, user=Depends(require_manager)):
    b = await _body(request)
    email, role = str(b.get("email") or "").strip()[:200], str(b.get("role") or "recruiter").lower()
    if not accounts.EMAIL_RE.match(email):
        raise error(400, "Enter a valid email address.")
    if role not in accounts.ROLES or (role == "owner" and user.role != "owner"):
        raise error(400, "Choose a role for this teammate.")
    try:
        new = await accounts.create_user(email, str(b.get("name") or "")[:120], role)
    except ValueError as e:
        raise error(409, str(e))
    return await _invite(request, new, user.name)


async def _target(uid: str, actor):
    t = await accounts.get_user(uid)
    if not t:
        raise error(404, "Teammate not found")
    if t.role == "owner" and actor.role != "owner":
        raise error(403, "Only an owner can change another owner.")
    return t


@router.post("/api/team/{uid}/resend")
async def resend(uid: str, request: Request, user=Depends(require_manager)):
    t = await _target(uid, user)
    if t.status != "invited":
        raise error(409, "This teammate has already joined.")
    return await _invite(request, t, user.name)


@router.patch("/api/team/{uid}")
async def change_member(uid: str, request: Request, user=Depends(require_manager)):
    b = await _body(request)
    t = await _target(uid, user)
    changes = {}
    if "role" in b:
        if b["role"] not in accounts.ROLES or (b["role"] == "owner" and user.role != "owner"):
            raise error(400, "That role is not available.")
        changes["role"] = b["role"]
    if "status" in b:
        if b["status"] not in ("active", "disabled") or (b["status"] == "active" and not t.password_hash):
            raise error(400, "That status is not available.")
        changes["status"] = b["status"]
    loses_owner = t.role == "owner" and (changes.get("role", "owner") != "owner" or changes.get("status") == "disabled")
    if loses_owner and sum(1 for u in await accounts.all_users() if u.role == "owner" and u.status == "active") <= 1:
        raise error(409, "A workspace needs at least one owner.")
    t = await accounts.update_user(uid, **changes)
    if t.status == "disabled":
        await accounts.end_all_sessions(uid)
        await accounts.update_user(uid, link_hash=None)
    return accounts.public(t)


@router.get("/api/auth/link/{token}")
async def check_link(token: str):
    u = await accounts.by_link(token)
    if not u:
        raise error(404, "This link has expired or was already used. Ask for a new one.")
    return {"email": u.email, "name": u.name, "joining": u.status == "invited", "company": await _company()}


@router.post("/api/auth/link/{token}")
async def use_link(token: str, request: Request, response: Response):
    b = await _body(request)
    u = await accounts.by_link(token)
    if not u:
        raise error(404, "This link has expired or was already used. Ask for a new one.")
    problem = accounts.password_problem(b.get("password"))
    if problem:
        raise error(400, problem)
    name = str(b.get("name") or "").strip()[:120] or u.name
    if not name:
        raise error(400, "Enter your name.")
    await accounts.update_user(u.id, name=name, status="active", password_hash=accounts.hash_password(b["password"]), link_hash=None)
    await accounts.end_all_sessions(u.id)
    await _sign_in(request, response, u.id)
    return {"ok": True}


@router.post("/api/auth/forgot")
async def forgot(request: Request):
    b = await _body(request)
    email = str(b.get("email") or "").strip().lower()[:200]
    keys = ("forgot:" + email, "forgot-ip:" + client_ip(request))
    _throttle(*keys)
    _failed(*keys)
    u = await accounts.by_email(email)
    if u and u.status == "active" and config.email_enabled():
        link = f"{base_url(request)}/app/join/{await accounts.new_link(u.id, accounts.RESET_TTL)}"
        await messaging.deliver_email(u.email, "Reset your QuickHire password",
                                      _mail(await _company(), "Reset your password", "Use this link within one hour. If you did not ask for it, ignore this email.", "Choose a new password", link),
                                      f"Reset your QuickHire password: {link}")
    # Same answer either way, so this cannot be used to find accounts.
    return {"ok": True, "email": config.email_enabled()}
