"""Phone calls: place them through RingCentral RingOut, and show history, voicemail and recordings.

Expected refusals (not connected, Do-Not-Contact, bad number) come back as
``{"ok": false, "reason", "message"}`` so the page can explain them.
"""
import json
import re
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from .. import config, ringcentral
from ..calls import OUTCOMES, from_log, from_voicemail, merge_history, phase_of, us_number
from ..deps import require_admin
from ..errors import error
from ..ringcentral import RingCentralError
from ..store import find_by_id, kv_get, kv_prefix, kv_set, new_uuid, norm_phone

router = APIRouter(prefix="/api/calls", dependencies=[Depends(require_admin)])

_CALL, _NOTE = "call:", "callnote:"
_HISTORY_DAYS = 30
_CACHE_SECONDS = 20  # RingCentral allows few call-log reads a minute, and the whole team shares them
_cache: dict = {"at": 0.0, "calls": [], "voicemails": [], "error": ""}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _refuse(reason: str, message: str) -> dict:
    return {"ok": False, "reason": reason, "message": message}


def _json(raw: str | None) -> dict:
    try:
        value = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        return {}
    return value if isinstance(value, dict) else {}


async def _body(request: Request) -> dict:
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise error(400, "Expected a JSON object.")
    return body


def _live() -> bool:
    """Calls cost money, so they need a dashboard password as well as RingCentral."""
    return ringcentral.is_configured() and bool(config.ADMIN_PASSWORD)


async def _do_not_contact(number: str) -> bool:
    n = norm_phone(number)
    for cid, raw in (await kv_prefix("leadboard:")).items():
        if (_json(raw).get("consent") or {}).get("doNotContact"):
            lead = await find_by_id(cid)
            if lead and norm_phone(lead.get("phone")) == n:
                return True
    return False


def _wrap_up(body: dict) -> dict:
    """The parts a recruiter fills in after a call."""
    out = {}
    if "outcome" in body:
        if body["outcome"] not in OUTCOMES:
            raise error(400, "Unknown call outcome.")
        out["outcome"] = body["outcome"]
    if "notes" in body:
        out["notes"] = str(body["notes"] or "")[:4000]
    if "durationSec" in body:
        seconds = body["durationSec"]
        if isinstance(seconds, bool) or not isinstance(seconds, int) or not 0 <= seconds <= 86400:
            raise error(400, "Call length must be a number of seconds.")
        out["durationSec"] = seconds
    return out


def _record(number: str, body: dict, **extra) -> dict:
    return {"id": f"app-{new_uuid()}", "direction": "outbound", "number": number, "name": str(body.get("name") or "")[:120], "location": "",
            "leadId": str(body.get("leadId") or "")[:80] or None, "startedAt": _now(), "durationSec": 0, "result": "placed",
            "recordingId": None, "outcome": None, "notes": "", **extra}


async def _load(call_id: str) -> dict:
    call = _json(await kv_get(_CALL + call_id))
    if not call:
        raise error(404, "Call not found.")
    return call


async def _refresh_history() -> None:
    if time.monotonic() - _cache["at"] < _CACHE_SECONDS and _cache["at"]:
        return
    since = (datetime.now(timezone.utc) - timedelta(days=_HISTORY_DAYS)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    problems = []
    for key, fetch, convert in (("calls", ringcentral.call_log, from_log), ("voicemails", ringcentral.voicemails, from_voicemail)):
        try:
            _cache[key] = [convert(r) for r in await fetch(since)]
        except RingCentralError as e:
            problems.append(str(e))
    _cache.update(at=time.monotonic(), error=problems[0] if problems else "")


@router.get("")
async def history():
    """The last 30 days of calls and voicemail, newest first."""
    live = _live()
    if live:
        await _refresh_history()
    own = [c for c in (_json(v) for v in (await kv_prefix(_CALL)).values()) if c]
    notes = {k: _json(v) for k, v in (await kv_prefix(_NOTE)).items()}
    setup = "" if live else ("password" if ringcentral.is_configured() else "ringcentral")
    return {"connected": live, "setup": setup, "error": _cache["error"] if live else "",
            "calls": merge_history(_cache["calls"] if live else [], own, notes)[:500],
            "voicemails": _cache["voicemails"] if live else []}


@router.post("")
async def place_call(request: Request):
    """Ring the recruiter's phone, then connect it to the driver."""
    body = await _body(request)
    to = us_number(body.get("to"))
    if not to:
        return _refuse("bad_number", "That isn't a US or Canadian phone number we can call.")
    if await _do_not_contact(to):
        return _refuse("do_not_contact", "This driver is marked Do-Not-Contact.")
    if not _live():
        return _refuse("not_connected", "Calling isn't connected yet.")
    me = us_number(body.get("from"))
    if not me:
        return _refuse("my_phone", "Enter the phone RingCentral should ring for you.")
    if me == to:
        return _refuse("my_phone", "Your phone and the number you're calling are the same.")
    try:
        started = await ringcentral.ring_out(me, to)
    except RingCentralError as e:
        return _refuse("ringcentral", str(e))
    if started.get("id") is None:
        return _refuse("ringcentral", "RingCentral didn't confirm the call. Check your phone before trying again.")
    call = _record(to, body, ringOutId=str(started["id"]))
    await kv_set(_CALL + call["id"], json.dumps(call))
    return {"ok": True, "call": call, **phase_of(started.get("status") or {"callStatus": "InProgress"})}


@router.post("/log")
async def log_call(request: Request):
    """Save a call the recruiter made from their own phone."""
    body = await _body(request)
    number = str(body.get("to") or "").strip()[:40]
    if not norm_phone(number):
        raise error(400, "A phone number is required.")
    call = _record(us_number(number) or number, body, result="logged", **_wrap_up(body))
    await kv_set(_CALL + call["id"], json.dumps(call))
    return {"ok": True, "call": call}


@router.get("/{call_id}/status")
async def call_status(call_id: str):
    call = await _load(call_id)
    try:
        return {"ok": True, **phase_of(await ringcentral.ring_out_status(call.get("ringOutId") or ""))}
    except RingCentralError as e:
        if e.status == 404:  # RingCentral forgets a RingOut once it's over
            return {"ok": True, "phase": "ended", "message": ""}
        return _refuse("ringcentral", str(e))


@router.post("/{call_id}/cancel")
async def cancel_call(call_id: str):
    """Stop a call that hasn't connected. After that, only hanging up the phone ends it."""
    call = await _load(call_id)
    try:
        await ringcentral.cancel_ring_out(call.get("ringOutId") or "")
    except RingCentralError as e:
        if e.status != 404:
            return _refuse("ringcentral", str(e))
    return {"ok": True}


@router.patch("/{call_id}")
async def save_wrap_up(call_id: str, request: Request):
    """Outcome and notes, on a call placed here or one from RingCentral's log."""
    patch = _wrap_up(await _body(request))
    if re.fullmatch(r"rc-[\w-]{1,80}", call_id):
        patch.pop("durationSec", None)  # RingCentral's own figure is the real one
        await kv_set(_NOTE + call_id, json.dumps({**_json(await kv_get(_NOTE + call_id)), **patch}))
    else:
        await kv_set(_CALL + call_id, json.dumps({**await _load(call_id), **patch}))
    return {"ok": True}


@router.get("/audio/{kind}/{media_id}")
async def audio(kind: str, media_id: str):
    """A recording or voicemail, fetched with our credentials so the browser never sees them."""
    if kind not in ("recording", "voicemail") or not re.fullmatch(r"\d{1,30}", media_id) or not _live():
        raise error(404, "Not found")
    try:
        if kind == "recording":
            uri = await ringcentral.recording_uri(media_id)
        else:
            uri = await ringcentral.voicemail_uri(media_id)
        content, content_type = await ringcentral.fetch_audio(uri)
    except RingCentralError as e:
        raise error(404 if e.status == 404 else 502, str(e)) from e
    if kind == "voicemail":
        try:
            await ringcentral.mark_voicemail_read(media_id)
            next((v.update(unread=False) for v in _cache["voicemails"] if v["id"] == media_id), None)
        except RingCentralError:
            pass  # playing it matters more than the read mark
    if not content_type.startswith("audio/"):
        content_type = "application/octet-stream"
    return Response(content, media_type=content_type, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
