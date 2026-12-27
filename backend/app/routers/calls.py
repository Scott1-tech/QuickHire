"""Call history, voicemail, recordings and texts from RingCentral. The in-app phone places the calls.

Expected refusals (not connected, Do-Not-Contact, bad number) come back as
``{"ok": false, "reason", "message"}`` so the page can explain them.
"""
import json
import re
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request

from .. import ringcentral, tenancy
from ..calls import OUTCOMES, from_log, from_text, from_voicemail, stopped_numbers, us_number
from ..deps import require_user
from ..errors import error
from ..files import file_stream
from ..lead_board import do_not_contact
from ..ringcentral import RingCentralError
from ..store import add_optout, is_opted_out, kv_get, kv_prefix, kv_set

router = APIRouter(prefix="/api/calls", dependencies=[Depends(require_user)])

_NOTE = "callnote:"
_HISTORY_DAYS = 30
_CACHE_SECONDS = 20  # RingCentral allows few call-log reads a minute, and the whole team shares them
_all_texts: dict[str, dict] = {}  # by company
_all_calls: dict[str, dict] = {}


def _texts() -> dict:
    return _all_texts.setdefault(tenancy.current(), {"at": 0.0, "items": []})


def _cache() -> dict:
    return _all_calls.setdefault(tenancy.current(), {"at": 0.0, "calls": [], "voicemails": [], "error": ""})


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


def _wrap_up(body: dict) -> dict:
    """The parts a recruiter fills in after a call."""
    out = {}
    if "outcome" in body:
        if body["outcome"] not in OUTCOMES:
            raise error(400, "Unknown call outcome.")
        out["outcome"] = body["outcome"]
    if "notes" in body:
        out["notes"] = str(body["notes"] or "")[:4000]
    return out


async def _refresh_history() -> None:
    if time.monotonic() - _cache()["at"] < _CACHE_SECONDS and _cache()["at"]:
        return
    since = _since()
    problems = []
    for key, fetch, convert in (("calls", ringcentral.call_log, from_log), ("voicemails", ringcentral.voicemails, from_voicemail)):
        try:
            _cache()[key] = [convert(r) for r in await fetch(since)]
        except RingCentralError as e:
            problems.append(str(e))
    _cache().update(at=time.monotonic(), error=problems[0] if problems else "")


@router.get("")
async def history():
    """The last 30 days of calls and voicemail from RingCentral, newest first."""
    if not ringcentral.is_configured():
        return {"connected": False, "error": "", "calls": [], "voicemails": []}
    await _refresh_history()
    notes = {k: _json(v) for k, v in (await kv_prefix(_NOTE)).items()}
    return {"connected": True, "error": _cache()["error"], "calls": [{**c, **notes.get(c["id"], {})} for c in _cache()["calls"]], "voicemails": _cache()["voicemails"]}


@router.get("/texts")
async def texts():
    """The last 30 days of text messages, oldest first."""
    if not ringcentral.is_configured():
        return {"connected": False, "error": "", "texts": []}
    problem = ""
    if not _texts()["at"] or time.monotonic() - _texts()["at"] > _CACHE_SECONDS:
        try:
            _texts()["items"] = [from_text(m) for m in await ringcentral.text_messages(_since())]
            for number in stopped_numbers(_texts()["items"]):
                await add_optout(number)
        except RingCentralError as e:
            problem = str(e)
        _texts()["at"] = time.monotonic()
    return {"connected": True, "error": problem, "texts": sorted(_texts()["items"], key=lambda t: str(t["at"]))}


@router.post("/texts")
async def send_text(request: Request):
    body = await _body(request)
    to, text = us_number(body.get("to")), str(body.get("text") or "").strip()
    if not to:
        return _refuse("bad_number", "That isn't a US or Canadian phone number we can text.")
    if not text or len(text) > 1000:
        return _refuse("bad_text", "Write a message of up to 1,000 characters.")
    if await do_not_contact(to):
        return _refuse("do_not_contact", "This driver is marked Do-Not-Contact.")
    if await is_opted_out(to):
        return _refuse("opted_out", "This driver replied STOP, so they can't be texted.")
    if not ringcentral.is_configured():
        return _refuse("not_connected", "Texting isn't connected yet.")
    try:
        sent = from_text({"direction": "Outbound", "to": [{"phoneNumber": to}], "subject": text, "creationTime": _now(), **await ringcentral.send_text(to, text)})
    except RingCentralError as e:
        return _refuse("ringcentral", str(e))
    _texts()["items"].append(sent)
    return {"ok": True, "text": sent}


@router.post("/texts/read")
async def read_texts(request: Request):
    ids = (await _body(request)).get("ids")
    if not isinstance(ids, list) or len(ids) > 50 or not all(isinstance(i, str) and re.fullmatch(r"\d{1,30}", i) for i in ids):
        raise error(400, "Expected up to 50 message ids.")
    known = {t["id"]: t for t in _texts()["items"] if t["unread"]}
    if ringcentral.is_configured():
        for i in ids:
            if i in known:
                try:
                    await ringcentral.mark_message_read(i)
                    known[i]["unread"] = False
                except RingCentralError:
                    break  # still unread, so it's tried again next time
    return {"ok": True}


@router.patch("/{call_id}")
async def save_wrap_up(call_id: str, request: Request):
    """Outcome and notes on a call from RingCentral's log."""
    patch = _wrap_up(await _body(request))
    if not re.fullmatch(r"rc-[\w-]{1,80}", call_id):
        raise error(404, "Call not found.")
    await kv_set(_NOTE + call_id, json.dumps({**_json(await kv_get(_NOTE + call_id)), **patch}))
    return {"ok": True}


@router.get("/audio/{kind}/{media_id}")
async def audio(kind: str, media_id: str):
    """A recording or voicemail, fetched with our credentials so the browser never sees them."""
    if kind not in ("recording", "voicemail") or not re.fullmatch(r"\d{1,30}", media_id) or not ringcentral.is_configured():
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
            next((v.update(unread=False) for v in _cache()["voicemails"] if v["id"] == media_id), None)
        except RingCentralError:
            pass  # playing it matters more than the read mark
    if not content_type.startswith("audio/"):
        content_type = "application/octet-stream"
    return file_stream(content, media_type=content_type, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
