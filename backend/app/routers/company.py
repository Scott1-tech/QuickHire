"""/api/company and /api/connections: a company's own profile, phone, text and lead accounts."""
from fastapi import APIRouter, Depends, Request

from .. import accounts, companies, config, connections, ringcentral, tenancy
from ..deps import base_url, require_manager, require_user
from ..errors import error

router = APIRouter()


async def _body(request: Request) -> dict:
    try:
        b = await request.json()
    except ValueError:
        b = None
    if not isinstance(b, dict):
        raise error(400, "Invalid request")
    return b


def _profile(row) -> dict:
    return {"name": row.name, "contact": row.contact}


@router.get("/api/company")
async def profile(user=Depends(require_user)):
    return _profile(await companies.get(user.org_id))


@router.patch("/api/company")
async def change_profile(request: Request, user=Depends(require_manager)):
    b, changes = await _body(request), {}
    if "name" in b:
        changes["name"] = str(b["name"] or "").strip()[:120]
        if not changes["name"]:
            raise error(400, "Enter the company's name.")
    if "contact" in b:
        changes["contact"] = str(b["contact"] or "").strip().lower()[:200]
        if changes["contact"] and not accounts.EMAIL_RE.match(changes["contact"]):
            raise error(400, "Enter a valid email address.")
    return _profile(await companies.change(user.org_id, **changes) if changes else await companies.get(user.org_id))


# ── connections ──────────────────────────────────────────────────────────────
def _shown(group: str, own: dict) -> dict:
    """What is filled in. Secret values are never sent back, only that there is one."""
    fields = {}
    for name in connections.GROUPS[group]:
        value = connections.get(name)
        fields[name] = {"set": bool(value), "value": value if name in connections.OPEN else ""}
    return {"connected": connections.has(group), "onServer": connections.has(group) and not any(own.get(n) for n in connections.GROUPS[group]), "fields": fields}


async def _overview(request: Request) -> dict:
    row, base = await companies.get(tenancy.current()), base_url(request)
    own = connections.unseal(row.connections)
    return {
        "groups": {g: _shown(g, own) for g in connections.GROUPS},
        "email": config.email_enabled(),
        "canSave": connections.can_save(),
        "unreadable": bool(row.connections) and not own,
        "addresses": {
            "twilio": f"{base}/api/in/{row.intake_key}/twilio",
            "ringcentral": f"{base}/api/in/{row.intake_key}/ringcentral",
            "leads": f"{base}/api/in/{row.intake_key}/leads/generic",
            "meta": f"{base}/api/in/{row.intake_key}/leads/meta",
            "indeed": f"{base}/api/in/{row.intake_key}/leads/indeed",
        },
    }


@router.get("/api/connections")
async def overview(request: Request, _user=Depends(require_manager)):
    return await _overview(request)


def _known(group: str) -> tuple[str, ...]:
    if group not in connections.GROUPS:
        raise error(404, "Unknown connection")
    return connections.GROUPS[group]


@router.put("/api/connections/{group}")
async def connect(group: str, request: Request, user=Depends(require_manager)):
    """Save the keys that were typed in; a field left empty keeps its value."""
    names, b = _known(group), await _body(request)
    row = await companies.get(user.org_id)
    own = connections.unseal(row.connections)
    for name in names:
        if value := str(b.get(name) or "").strip():
            if len(value) > 4000 or any(ord(c) < 32 for c in value):
                raise error(400, "One of the values does not look right. Copy it again.")
            own[name] = value
    if missing := [n for n in names if not own.get(n)]:
        raise error(400, "Fill in every field." if len(missing) > 1 else "One field is still empty.")
    try:
        await companies.change(user.org_id, connections=connections.seal(own))
    except connections.NoKey as e:
        raise error(503, str(e)) from e
    await companies.enter(user.org_id)
    return await _overview(request)


@router.delete("/api/connections/{group}")
async def disconnect(group: str, request: Request, user=Depends(require_manager)):
    names = _known(group)
    row = await companies.get(user.org_id)
    own = {k: v for k, v in connections.unseal(row.connections).items() if k not in names}
    await companies.change(user.org_id, connections=connections.seal(own) if own else None)
    await companies.enter(user.org_id)
    return await _overview(request)


@router.post("/api/connections/{group}/test")
async def test(group: str, _user=Depends(require_manager)):
    """Ask the service itself whether the keys work. Sends nothing to anybody."""
    _known(group)
    if not connections.has(group):
        raise error(409, "Enter the keys first.")
    if group == "ringcentral":
        ok, detail = await ringcentral.check()
    elif group == "twilio":
        ok, detail = await connections.check_twilio()
    else:
        raise error(400, "This connection is checked when the first lead arrives.")
    return {"ok": ok, "detail": detail}
