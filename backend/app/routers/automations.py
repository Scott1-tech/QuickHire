"""Automations: managers write the rules, everyone can see what they did."""
from fastapi import APIRouter, Depends, Request

from .. import automation, config, messaging, weekly
from .. import workspace as ws
from ..deps import require_manager, require_user
from ..errors import error

router = APIRouter(prefix="/api/automations")
reports = APIRouter(prefix="/api/reports")


async def _json(request: Request) -> dict:
    try:
        b = await request.json()
    except ValueError:
        b = None
    if not isinstance(b, dict):
        raise error(400, "Send a JSON object")
    return b


@router.get("")
async def overview(_user=Depends(require_user)):
    return {"rules": await automation.list_rules(), "runs": await automation.recent(), "counts": await automation.counts(),
            "canText": messaging.can_text(), "canEmail": config.email_enabled()}


@router.put("/{rid}")
async def save(rid: str, request: Request, user=Depends(require_manager)):
    if not ws.ID_RE.match(rid):
        raise error(400, "Invalid id")
    try:
        return await automation.save_rule(rid, await _json(request), user.name)
    except automation.BadRule as e:
        raise error(400, str(e))


@router.delete("/{rid}")
async def remove(rid: str, _user=Depends(require_manager)):
    await automation.delete_rule(rid)
    return {"ok": True}


@router.post("/preview")
async def preview(request: Request, _user=Depends(require_manager)):
    """Who a time-based rule would reach if it started now."""
    try:
        rule = automation.clean(await _json(request))
    except automation.BadRule as e:
        raise error(400, str(e))
    if rule["when"]["type"] not in automation.TIMED:
        return {"count": 0, "names": []}
    found = await automation.matching(rule)
    return {"count": len(found), "names": [d.get("name") or d.get("title") or "" for _, _, d, _ in found[:5]]}


@router.post("/runs/{run_id}/retry")
async def again(run_id: str, _user=Depends(require_manager)):
    if not await automation.retry(run_id):
        raise error(409, "Only something that failed can be tried again")
    return {"ok": True}


@router.post("/jobs/next")
async def job(user=Depends(require_user)):
    return {"job": await automation.next_job(user)}


@router.post("/jobs/{run_id}")
async def finished(run_id: str, request: Request, _user=Depends(require_user)):
    b = await _json(request)
    await automation.finish_job(run_id, b.get("ok") is True, str(b.get("detail") or ""), b.get("skipped") is True)
    return {"ok": True}


@reports.get("/weekly")
async def weekly_settings(_user=Depends(require_manager)):
    return {**await weekly.settings(), "canEmail": config.email_enabled()}


@reports.put("/weekly")
async def weekly_save(request: Request, _user=Depends(require_manager)):
    try:
        return await weekly.save(await _json(request))
    except ValueError as e:
        raise error(400, str(e))
