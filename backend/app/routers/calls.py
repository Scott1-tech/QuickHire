"""Phone calls: place them through RingCentral RingOut, and show history, voicemail and recordings.

Expected refusals (not connected, Do-Not-Contact, bad number) come back as
``{"ok": false, "reason", "message"}`` so the page can explain them.
"""
import json
import re
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response

from .. import config, ringcentral
from ..calls import OUTCOMES, from_log, from_text, from_voicemail, merge_history, phase_of, stopped_numbers, us_number
from ..deps import require_admin
from ..errors import error
from ..ringcentral import RingCentralError
from ..store import add_optout, find_by_id, is_opted_out, kv_get, kv_prefix, kv_set, new_uuid, norm_phone

router = APIRouter(prefix="/api/calls", dependencies=[Depends(require_admin)])

_CALL, _NOTE = "call:", "callnote:"
_HISTORY_DAYS = 30
_CACHE_SECONDS = 20  # RingCentral allows few call-log reads a minute, and the whole team shares them
_texts: dict = {"at": 0.0, "items": []}
_browser_phone: dict = {"at": 0.0, "info": None}
_cache: dict = {"at": 0.0, "calls": [], "voicemails": [], "error": ""}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _since() -> str:
    return (datetime.now(timezone.utc) - timedelta(days=_HISTORY_DAYS)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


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
    since = _since()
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
    """Ring the recruiter's phone, then connect it to the driver.

    With ``browser`` set, only check and record the call: the browser dials it.
    """
    body = await _body(request)
    browser = body.get("browser") is True
    raw = str(body.get("to") or "").strip()
    pickup = browser and re.fullmatch(r"\*\d{3,5}", raw)  # a parked call
    to = raw if pickup else us_number(raw)
    if not to:
        return _refuse("bad_number", "That isn't a US or Canadian phone number we can call.")
    if await _do_not_contact(to):
        return _refuse("do_not_contact", "This driver is marked Do-Not-Contact.")
    if not _live():
        return _refuse("not_connected", "Calling isn't connected yet.")
    if browser:
        call = _record(to, body, browser=True)
        await kv_set(_CALL + call["id"], json.dumps(call))
        return {"ok": True, "call": call, "callerId": ringcentral.RC_FROM}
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
    """Save a call made from the recruiter's own phone, or one answered in the browser."""
    body = await _body(request)
    number = str(body.get("to") or "").strip()[:40]
    if not norm_phone(number):
        raise error(400, "A phone number is required.")
    extra = _wrap_up(body)
    if body.get("direction") == "inbound":
        extra["direction"] = "inbound"
    if body.get("browser") is True:
        extra.update(browser=True, result="connected")
        try:
            started = datetime.fromisoformat(str(body.get("startedAt")).replace("Z", "+00:00"))
        except ValueError:
            started = None
        if started and started.tzinfo:
            extra["startedAt"] = started.isoformat()
    call = _record(us_number(number) or number, body, **{"result": "logged", **extra})
    await kv_set(_CALL + call["id"], json.dumps(call))
    return {"ok": True, "call": call}


@router.post("/browser-phone")
async def browser_phone(request: Request):
    """Let this signed-in browser register as a phone on the connected RingCentral user."""
    fresh = (await _body(request)).get("fresh") is True
    if not _live():
        return _refuse("not_connected", "Calling isn't connected yet.")
    if fresh or not _browser_phone["info"] or time.monotonic() - _browser_phone["at"] > 3600:
        try:
            _browser_phone.update(at=time.monotonic(), info=await ringcentral.browser_phone())
        except RingCentralError as e:
            return _refuse("ringcentral", "The RingCentral app needs the VoIP Calling permission." if e.status == 403 else str(e))
    return JSONResponse({"ok": True, "sipInfo": _browser_phone["info"]}, headers={"Cache-Control": "no-store"})


@router.get("/texts")
async def texts():
    """The last 30 days of text messages, oldest first."""
    if not _live():
        return {"connected": False, "error": "", "texts": []}
    problem = ""
    if not _texts["at"] or time.monotonic() - _texts["at"] > _CACHE_SECONDS:
        try:
            _texts["items"] = [from_text(m) for m in await ringcentral.text_messages(_since())]
            for number in stopped_numbers(_texts["items"]):
                await add_optout(number)
        except RingCentralError as e:
            problem = str(e)
        _texts["at"] = time.monotonic()
    return {"connected": True, "error": problem, "texts": sorted(_texts["items"], key=lambda t: str(t["at"]))}


@router.post("/texts")
async def send_text(request: Request):
    body = await _body(request)
    to, text = us_number(body.get("to")), str(body.get("text") or "").strip()
    if not to:
        return _refuse("bad_number", "That isn't a US or Canadian phone number we can text.")
    if not text or len(text) > 1000:
        return _refuse("bad_text", "Write a message of up to 1,000 characters.")
    if await _do_not_contact(to):
        return _refuse("do_not_contact", "This driver is marked Do-Not-Contact.")
    if await is_opted_out(to):
        return _refuse("opted_out", "This driver replied STOP, so they can't be texted.")
    if not _live():
        return _refuse("not_connected", "Texting isn't connected yet.")
    try:
        sent = from_text({"direction": "Outbound", "to": [{"phoneNumber": to}], "subject": text, "creationTime": _now(), **await ringcentral.send_text(to, text)})
    except RingCentralError as e:
        return _refuse("ringcentral", str(e))
    _texts["items"].append(sent)
    return {"ok": True, "text": sent}


@router.post("/texts/read")
async def read_texts(request: Request):
    ids = (await _body(request)).get("ids")
    if not isinstance(ids, list) or len(ids) > 50 or not all(isinstance(i, str) and re.fullmatch(r"\d{1,30}", i) for i in ids):
        raise error(400, "Expected up to 50 message ids.")
    known = {t["id"]: t for t in _texts["items"] if t["unread"]}
    if _live():
        for i in ids:
            if i in known:
                try:
                    await ringcentral.mark_message_read(i)
                    known[i]["unread"] = False
                except RingCentralError:
                    break  # still unread, so it's tried again next time
    return {"ok": True}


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
            await ringcentral.mark_message_read(media_id)
            next((v.update(unread=False) for v in _cache["voicemails"] if v["id"] == media_id), None)
        except RingCentralError:
            pass  # playing it matters more than the read mark
    if not content_type.startswith("audio/"):
        content_type = "application/octet-stream"
    return Response(content, media_type=content_type, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
