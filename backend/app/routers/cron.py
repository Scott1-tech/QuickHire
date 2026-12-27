"""Scheduled upkeep for hosts that do not keep the app running (Vercel)."""
import hmac

from fastapi import APIRouter, Header, HTTPException

from .. import automation, companies, config, lead_board
from ..esign import service

router = APIRouter()


@router.get("/api/cron/housekeeping")
async def housekeeping(authorization: str | None = Header(default=None)):
    """Expire and remind on e-sign envelopes, finish signed PDFs, publish waiting leads."""
    expected = f"Bearer {config.CRON_SECRET}"
    if not config.CRON_SECRET or not hmac.compare_digest((authorization or "").encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
    await service.housekeeping()
    await service.settle()
    for org in await companies.active():
        async with companies.working_for(org):
            await lead_board.publish_waiting()
    await automation.everything()
    return {"ok": True}
