"""Shared FastAPI dependencies: sign-in checks + request base URL."""
import hmac
from urllib.parse import urlsplit

from fastapi import Depends, Header, HTTPException, Request

from . import accounts, companies, config, tenancy


def _same_origin(request: Request) -> bool:
    """Cookie-authenticated writes must come from our own pages (CSRF)."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return True
    origin = request.headers.get("origin")
    if not origin:
        return True  # non-browser client; browsers always send Origin on writes
    host = urlsplit(origin).netloc
    allowed = {request.headers.get("host"), request.headers.get("x-forwarded-host"), urlsplit(config.PUBLIC_URL).netloc}
    return host in {h for h in allowed if h}


async def current_user(request: Request):
    """The signed-in teammate, or None. From here on the request works for their company."""
    user, company = await accounts.user_for_session(request.cookies.get(accounts.COOKIE))
    if user and not _same_origin(request):
        raise HTTPException(status_code=403, detail="Cross-site request refused")
    if user and not await companies.enter(user.org_id, company):
        return None
    return user


async def require_user(user=Depends(current_user)):
    if not user:
        raise HTTPException(status_code=401, detail="Sign in to continue")
    return user


async def require_manager(user=Depends(require_user)):
    if user.role not in ("owner", "manager"):
        raise HTTPException(status_code=403, detail="Only owners and managers can do that")
    return user


async def receiving(key: str = "") -> str:
    """An outside service sent us something. Its address says for which company; the
    old addresses without a key belong to the company that runs the server."""
    org = await companies.by_key(key) if key else tenancy.HOME
    if not org or not await companies.enter(org):
        raise HTTPException(status_code=404, detail="Unknown address")
    return org


def runs_the_server(user) -> bool:
    """Owners of the company that runs this server also look after the other companies."""
    return bool(user) and user.org_id == tenancy.HOME and user.role == "owner"


async def require_operator(user=Depends(require_user)):
    if not runs_the_server(user):
        raise HTTPException(status_code=403, detail="Only the people who run this server can do that")
    return user


async def require_admin(x_admin_token: str | None = Header(default=None), request: Request = None) -> None:
    """Staff-only routes: a signed-in teammate, or the ADMIN_PASSWORD header.

    With no password set the dashboard is open only until the first account is
    created; from then on every staff route needs a sign-in. The password belongs
    to the company that runs the server and opens nothing of the others.
    """
    # Constant-time compare to avoid leaking the token via response timing.
    if config.ADMIN_PASSWORD and isinstance(x_admin_token, str) and hmac.compare_digest(x_admin_token.encode(), config.ADMIN_PASSWORD.encode()):
        await companies.enter(tenancy.HOME)
        return
    if request is not None and await current_user(request):
        return
    if not config.ADMIN_PASSWORD and (request is None or not await accounts.has_users()):
        await companies.enter(tenancy.HOME)
        return
    raise HTTPException(status_code=401, detail="Unauthorized")


def base_url(request: Request) -> str:
    if config.PUBLIC_URL:
        return config.PUBLIC_URL
    # Honour proxy headers when present, else fall back to the request URL.
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}"


def client_ip(request: Request) -> str:
    # The hosting proxy appends the address it saw, so the last hop is the one
    # a caller cannot forge.
    fwd = [p.strip() for p in (request.headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    return fwd[-1] if fwd else (request.client.host if request.client else "")
