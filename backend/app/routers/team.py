"""/api/team — the people who use QuickHire, shared by every browser. Not logins: this only names who did what."""
import asyncio
import json

from fastapi import APIRouter, Depends, Request

from ..deps import require_admin
from ..errors import error
from ..store import kv_get, kv_set

router = APIRouter()

_TEAM = "team"
_ROLES = {"Recruiter", "Manager", "Admin"}
_lock = asyncio.Lock()


def _clean(members) -> list[dict] | None:
    """Known fields only, or None when the list isn't usable."""
    if not isinstance(members, list) or len(members) > 200:
        return None
    out = []
    for m in members:
        if not isinstance(m, dict) or not isinstance(m.get("id"), str) or not isinstance(m.get("name"), str):
            return None
        mid, name = m["id"].strip(), " ".join(m["name"].split())
        if not 1 <= len(mid) <= 80 or not 1 <= len(name) <= 80 or m.get("role") not in _ROLES:
            return None
        out.append({"id": mid, "name": name, "role": m["role"], "active": m.get("active") is not False})
    names = [m["name"].lower() for m in out if m["active"]]
    if len({m["id"] for m in out}) < len(out) or len(set(names)) < len(names):
        return None
    return out


async def _load() -> dict:
    raw = await kv_get(_TEAM)
    return json.loads(raw) if raw else {"rev": 0, "members": []}


@router.get("/api/team", dependencies=[Depends(require_admin)])
async def get_team():
    """Everyone on the team, including people who left (``active`` is false)."""
    return await _load()


@router.put("/api/team", dependencies=[Depends(require_admin)])
async def save_team(request: Request):
    """Replace the team. ``rev`` must be the one last read, so edits can't silently overwrite each other."""
    try:
        body = json.loads(await request.body())
    except ValueError:
        body = None
    members = _clean(body.get("members")) if isinstance(body, dict) else None
    if members is None:
        raise error(400, "Everyone needs a different name and a role.")
    async with _lock:
        rev = (await _load())["rev"]
        if body.get("rev") != rev:
            raise error(409, "Someone else changed the team.")
        await kv_set(_TEAM, json.dumps({"rev": rev + 1, "members": members}))
    return {"rev": rev + 1, "members": members}
