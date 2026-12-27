"""/api/people: questions about leads and drivers, answered by the database.

Browsers of large companies hold only what is on screen and ask here for the rest.
"""
from fastapi import APIRouter, Depends, Request

from .. import people
from .. import workspace as ws
from ..db import async_session, one
from ..deps import require_user
from ..errors import error
from ..models import Person

router = APIRouter(prefix="/api/people")


async def _asked(request: Request, user) -> tuple[dict, people.Filters]:
    try:
        b = await request.json()
        f = b.get("f") or {}
        assert isinstance(f, dict) and isinstance(f.get("late") or {}, dict) and isinstance(f.get("stages") or [], list)
        for k in ("added", "createdFrom", "createdTo", "appliedFrom", "appliedTo", "hiredFrom", "hiredTo"):
            if f.get(k):
                float(f[k])
        [float(v or 0) for v in (f.get("late") or {}).values()]
    except (ValueError, TypeError, AssertionError, AttributeError):
        raise error(400, "Invalid request") from None
    return b, people.Filters(f, user.code)


def _int(b: dict, key: str, default: int, top: int) -> int:
    try:
        return max(0, min(int(b.get(key, default)), top))
    except (TypeError, ValueError):
        return default


@router.get("/size")
async def size(_user=Depends(require_user)):
    """How many leads and drivers there are, archived ones included. Stops counting at ``people.WHOLE + 1``."""
    n = await people.size()
    return {"people": n, "whole": n <= people.WHOLE}


@router.get("/pipes")
async def pipes(_user=Depends(require_user)):
    return await people.pipes()


@router.post("/board")
async def board(request: Request, user=Depends(require_user)):
    b, f = await _asked(request, user)
    stages = [str(x) for x in b.get("stages") or []]
    return await people.board(f, stages, _int(b, "per", 25, 100), _int(b, "skip", 0, 100_000))


@router.post("/counts")
async def counts(request: Request, user=Depends(require_user)):
    b, f = await _asked(request, user)
    return await people.counts(f, b.get("late") if isinstance(b.get("late"), dict) else None)


@router.post("/find")
async def find(request: Request, user=Depends(require_user)):
    b, f = await _asked(request, user)
    return await people.find(f, str(b.get("sort") or "name"), bool(b.get("down")), _int(b, "limit", 50, 200), _int(b, "skip", 0, 1_000_000), b.get("count") is not False)


@router.post("/same")
async def same(request: Request, user=Depends(require_user)):
    """Who already has this phone number or email."""
    b, _ = await _asked(request, user)
    async with async_session() as s:
        return {"items": [people.out(r) for r in await people.twins(s, str(b.get("phone") or ""), str(b.get("email") or ""), limit=5)]}


@router.post("/get")
async def get(request: Request, user=Depends(require_user)):
    """These people, by id, wherever they are."""
    b, _ = await _asked(request, user)
    ids = [str(x) for x in b.get("ids") or []][:200]
    return {"items": await people.by_ids(ids)}


@router.post("/papers")
async def papers(request: Request, user=Depends(require_user)):
    b, _ = await _asked(request, user)
    f = b.get("f") or {}
    return await people.papers(str(f.get("show") or "all"), str(f.get("q") or ""), _int(b, "limit", 50, 200), _int(b, "skip", 0, 1_000_000))


@router.post("/report")
async def report(request: Request, user=Depends(require_user)):
    """Leads, applications and hires between two moments, by source and by recruiter."""
    b, _ = await _asked(request, user)
    try:
        lo, hi = float(b["from"]), float(b["to"])
    except (KeyError, TypeError, ValueError):
        raise error(400, "Choose a period") from None
    return await people.report(lo, hi, str(b.get("source") or ""), str(b.get("recruiter") or ""))


@router.get("/{collection}/{pid}")
async def open_one(collection: str, pid: str, _user=Depends(require_user)):
    if collection not in people.COLLECTIONS or not ws.ID_RE.match(pid):
        raise error(404, "Not found")
    async with async_session() as s:
        row = await one(s, Person, collection, pid)
    if not row or row.deleted:
        raise error(404, "This person was deleted")
    return people.out(row)
