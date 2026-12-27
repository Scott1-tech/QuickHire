"""/api/config and /api/admin/login."""
from fastapi import APIRouter, Depends, Request

from .. import accounts, anna, companies, config, messaging, tenancy
from ..anna_settings import effective_key, env_key
from ..deps import current_user
from ..definitions import CHECKLIST_STEPS, MAIN_DOCS, OTHER_DOCS
from ..docusign import service as docusign

router = APIRouter()


@router.get("/api/config")
async def get_config(user=Depends(current_user)):
    if not user and not await accounts.has_users():
        await companies.enter(tenancy.HOME)
    return {
        "requiresPassword": bool(config.ADMIN_PASSWORD),
        "companyName": tenancy.company_name() if tenancy.current_or_none() else "",
        "checklistSteps": CHECKLIST_STEPS,
        "mainDocs": MAIN_DOCS,
        "otherDocs": OTHER_DOCS,
        "hasMolly": bool(env_key()),
        "hasAnna": True,
        "annaAi": bool(tenancy.current_or_none() and await effective_key()),
        "annaIntegrations": anna.integration_status(),
        "hasTelegram": bool(tenancy.is_home() and config.TELEGRAM_BOT_TOKEN and config.TELEGRAM_CHAT_ID),
        "hasEmail": config.email_enabled(),
        "hasSms": messaging.can_text(),
        "hasDocusign": True,
        "docusign": docusign.status(),
        "linkTtlDays": config.LINK_TTL_DAYS,
    }


@router.post("/api/admin/login")
async def admin_login(request: Request):
    if not config.ADMIN_PASSWORD:
        return {"ok": True}
    body = {}
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        pass
    return {"ok": (body or {}).get("password") == config.ADMIN_PASSWORD}
