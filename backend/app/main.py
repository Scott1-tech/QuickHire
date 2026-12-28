"""FastAPI application entrypoint — the Python equivalent of server.js.

Wires every router, preserves the ``{ error: ... }`` JSON error shape, and serves
the existing static frontend from ../public (including the /app/* SPA fallback).
"""
import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import automation, companies, config, lead_board, tenancy
from .db import init_db
from .esign.service import housekeeping_loop, settle
from .routers import anna as anna_router
from .routers import apply as apply_router
from .routers import automations as automations_router
from .routers import auth as auth_router
from .routers import calls as calls_router
from .routers import candidates as candidates_router
from .routers import carriers as carriers_router
from .routers import company as company_router
from .routers import config as config_router
from .routers import cron as cron_router
from .routers import docusign as docusign_router
from .routers import esign as esign_router
from .routers import integrations as integrations_router
from .routers import insights as insights_router
from .routers import leads as leads_router
from .routers import misc as misc_router
from .routers import people as people_router
from .routers import workspace as workspace_router


async def _publish_waiting() -> None:
    for org in await companies.active():
        async with companies.working_for(org):
            await lead_board.publish_waiting()


async def _init_db_with_retry() -> None:
    """Create tables in the background, retrying transient failures.

    Crucially this does NOT block application startup. Right after a Railway
    deploy the Postgres service can be briefly unreachable (DNS/private
    networking still settling), and ``asyncpg`` may *hang* on connect rather
    than refuse. If we awaited that inside the lifespan, Uvicorn would never
    finish startup, never bind the port, and Railway would report
    "Application failed to respond". So we bind first and converge the DB after.
    """
    for attempt in range(1, 6):
        try:
            await asyncio.wait_for(init_db(), timeout=600 if not config.DATABASE_IS_SQLITE else 60)
            print("Database initialized.")
            break
        except Exception as e:  # noqa: BLE001
            delay = min(2 ** attempt, 30)
            print(f"WARNING: database init failed ({e}); retrying in {delay}s (attempt {attempt}/5).")
            await asyncio.sleep(delay)
    else:
        print("ERROR: database init did not succeed after 5 attempts. "
              "Check DATABASE_URL points to a reachable Postgres; DB-backed API calls will fail until it recovers.")
        return
    try:
        await _publish_waiting()
    except Exception as e:  # noqa: BLE001
        print(f"WARNING: waiting leads could not be added to the pipeline: {e}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if missing := config.missing_settings():
        print(f"ERROR: not set up. Missing settings: {', '.join(missing)}")
        yield  # serverless_guard answers every request with what to add
        return
    # Kick off DB init without awaiting it, so the HTTP server binds immediately.
    db_task = asyncio.create_task(_init_db_with_retry())
    jobs = [asyncio.create_task(housekeeping_loop()), asyncio.create_task(automation.loop())] if config.ROLE != "web" else []
    if not config.ADMIN_PASSWORD:
        print("WARNING: ADMIN_PASSWORD not set — whoever opens the app first can create the owner account.")
    print(f"Email: {'Resend' if config.RESEND_API_KEY else ('SMTP fallback' if config.SMTP_HOST else 'NOT configured (links shown in dashboard)')}")
    with tenancy.acting_as(tenancy.HOME):
        print(f"SMS:   {'Twilio' if config.sms_enabled() else 'NOT configured'}")
    if not config.ANTHROPIC_API_KEY:
        print("NOTE: ANTHROPIC_API_KEY not set — Molly AI disabled; Anna runs in deterministic mode.")
    print(f"Link TTL: {config.LINK_TTL_DAYS} days")
    if config.SERVERLESS:
        # The first request arrives as soon as we listen: have the tables ready.
        await asyncio.wait({db_task}, timeout=20)
    yield
    for job in (*jobs, db_task):
        job.cancel()
    # let them roll back and give up their locks before the event loop goes away
    await asyncio.wait({*jobs, db_task}, timeout=5)


app = FastAPI(title="QuickHire", lifespan=lifespan)


if config.SERVERLESS:
    @app.middleware("http")
    async def serverless_guard(request, call_next):
        """Refuse to run half set up, and finish work before replying."""
        missing = config.missing_settings()
        if missing and request.url.path != "/healthz":
            msg = f"QuickHire is not set up yet. Add {' and '.join(missing)} in the Vercel project settings, then redeploy."
            return JSONResponse(status_code=503, content={"error": msg})
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            await settle()
        return response


@app.get("/healthz")
async def healthz():
    """Liveness probe — returns 200 as soon as the server is bound, with no
    dependency on the database, so Railway can confirm the app is up."""
    return {"status": "ok"}


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request, exc: StarletteHTTPException):
    """Match server.js: errors are JSON ``{ error: ... }`` (or the raw dict detail)."""
    detail = exc.detail
    if isinstance(detail, dict):
        body = detail
    else:
        body = {"error": detail}
    return JSONResponse(status_code=exc.status_code, content=body, headers=getattr(exc, "headers", None))


# ── API routers (registered before static so they take precedence) ───────────
app.include_router(auth_router.router)
app.include_router(company_router.router)
app.include_router(workspace_router.router)
app.include_router(people_router.router)
app.include_router(esign_router.router)
app.include_router(cron_router.router)
app.include_router(config_router.router)
app.include_router(candidates_router.router)
app.include_router(apply_router.router)
app.include_router(carriers_router.router)
app.include_router(misc_router.router)
app.include_router(anna_router.router)
app.include_router(docusign_router.router)
app.include_router(integrations_router.router)
app.include_router(leads_router.router)
app.include_router(calls_router.router)
app.include_router(automations_router.router)
app.include_router(automations_router.reports)
app.include_router(insights_router.router)


# ── Page redirects (parity with server.js) ───────────────────────────────────
@app.get("/anna")
async def anna_redirect():
    return RedirectResponse("/anna.html")


@app.get("/docusign")
async def docusign_redirect():
    return RedirectResponse("/docusign.html")


# ── Build marker — open /version in a browser to confirm what's deployed. ─────
BUILD_VERSION = "spa-rebuilt-pdfjs-2026-06-27"


@app.get("/version")
async def version():
    return {"version": BUILD_VERSION, "ok": True}


# ── SPA built assets: mount explicitly BEFORE the catch-all so JS/CSS/worker
#    files are always served by StaticFiles with their correct MIME type. ──────
_app_assets_dir = os.path.join(config.PUBLIC_DIR, "app", "assets")
if os.path.isdir(_app_assets_dir):
    app.mount("/app/assets", StaticFiles(directory=_app_assets_dir), name="app_assets")


# ── SPA fallback for the FleetView React app under /app/* ─────────────────────
@app.get("/app/{rest:path}")
async def spa_fallback(rest: str):
    app_root = os.path.join(config.PUBLIC_DIR, "app")
    # Serve a real built asset (JS/CSS/worker) with its correct MIME type if it
    # exists — otherwise this catch-all would return index.html (text/html) for
    # /app/assets/*.js and the browser rejects the module script (blank page).
    if rest:
        candidate = os.path.normpath(os.path.join(app_root, rest))
        if candidate.startswith(app_root + os.sep) and os.path.isfile(candidate):
            return _spa_shell(candidate) if candidate.endswith(".html") else FileResponse(candidate)
    # Otherwise it's a client-side route (/app/dashboard, …) → serve the SPA shell.
    index = os.path.join(app_root, "index.html")
    if os.path.exists(index):
        return _spa_shell(index)
    return JSONResponse(status_code=404, content={"error": "Not found"})


def _spa_shell(path: str) -> FileResponse:
    """Serve the SPA HTML with a non-sensitive marker cookie telling the client
    that the API backend is present, so best-effort sync (e.g. the phone's
    RingCentral config and call logs) never fires failing requests when the
    built SPA is opened from a plain static server."""
    resp = FileResponse(path)
    resp.set_cookie("qh_backend", "1", path="/", samesite="lax", httponly=False)
    return resp


# ── Static frontend (mounted last; serves index.html at /) ───────────────────
if os.path.isdir(config.PUBLIC_DIR):
    app.mount("/", StaticFiles(directory=config.PUBLIC_DIR, html=True), name="static")
