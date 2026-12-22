"""Call rules with no I/O: number checks and RingCentral → QuickHire mapping."""
import re
from datetime import datetime

from .store import norm_phone


OUTCOMES = {"connected", "left_voicemail", "no_answer", "wrong_number", "not_interested"}
_CONNECTED = {"Call connected", "Accepted", "Received", "Answered Elsewhere"}

_CONNECTED = {"Call connected", "Accepted", "Received", "Answered Elsewhere"}
_FAILED = {
    "Busy": "The line is busy.", "NoAnswer": "No answer.", "Rejected": "The call was declined.",
    "InternationalDisabled": "International calling is off.", "DestinationBlocked": "That number is blocked.",
    "NotEnoughFunds": "There isn't enough RingCentral credit.",
    "RingOutFromThisNumberIsNotSupported": "RingCentral can't ring that phone. Check your phone number.",
}



def us_number(raw) -> str | None:
    """E.164 for a normal US/Canada number, else None. Premium-rate and international numbers are refused."""
    text = str(raw or "").strip()
    digits = norm_phone(text)
    if text.startswith("+") and not re.sub(r"[^0-9+]", "", text).startswith("+1"):
        return None
    if not re.fullmatch(r"[2-9]\d{2}[2-9]\d{6}", digits) or digits[:3] in {"900", "976"}:
        return None
    return f"+1{digits}"




def phase_of(status: dict) -> dict:
    """RingOut leg statuses → where the call is, in the recruiter's terms."""
    me, them, call = status.get("callerStatus"), status.get("calleeStatus"), status.get("callStatus")
    if "Finished" in (me, them, call) or call == "NoSessionFound" or (call is None and me is None):
        return {"phase": "ended", "message": ""}
    if me not in (None, "InProgress", "Success"):
        return {"phase": "failed", "message": "Your phone didn't pick up." if me == "NoAnswer" else _FAILED.get(me, "Your phone couldn't be reached.")}
    if them not in (None, "InProgress", "Success"):
        return {"phase": "failed", "message": _FAILED.get(them, "The call couldn't be connected.")}
    if them == "Success" or call == "Success":
        return {"phase": "connected", "message": ""}
    if call not in (None, "InProgress"):
        return {"phase": "failed", "message": _FAILED.get(call, "The call couldn't be connected.")}
    return {"phase": "ringing_them" if me == "Success" else "ringing_me", "message": ""}



def from_log(r: dict) -> dict:
    """One RingCentral call-log record."""
    inbound = r.get("direction") == "Inbound"
    other = (r.get("from") if inbound else r.get("to")) or {}
    raw = r.get("result") or ""
    if raw in _CONNECTED:
        result = "connected"
    elif raw in ("Voicemail", "Sent to Voicemail"):
        result = "voicemail"
    elif raw == "In Progress":
        result = "in_progress"
    else:
        result = "missed" if inbound else "no_answer"
    return {"id": f"rc-{r.get('id')}", "direction": "inbound" if inbound else "outbound",
            "number": other.get("phoneNumber") or other.get("extensionNumber") or "", "name": other.get("name") or "",
            "location": other.get("location") or "", "startedAt": r.get("startTime"), "durationSec": int(r.get("duration") or 0),

            "result": result, "recordingId": (r.get("recording") or {}).get("id"), "outcome": None, "notes": "", "leadId": None}

            "result": result, "recordingId": (r.get("recording") or {}).get("id")}



def from_voicemail(m: dict) -> dict:
    frm = m.get("from") or {}
    audio = next((a for a in m.get("attachments") or [] if a.get("type") == "AudioRecording"), {})
    return {"id": str(m.get("id")), "number": frm.get("phoneNumber") or frm.get("extensionNumber") or "", "name": frm.get("name") or "",
            "startedAt": m.get("creationTime"), "durationSec": int(audio.get("vmDuration") or 0), "unread": m.get("readStatus") == "Unread"}


def from_text(m: dict) -> dict:
    inbound = m.get("direction") == "Inbound"
    others = [m.get("from") or {}] if inbound else (m.get("to") or [])
    other = others[0] if others else {}
    return {"id": str(m.get("id")), "direction": "inbound" if inbound else "outbound", "number": other.get("phoneNumber") or "", "name": other.get("name") or "",
            "text": m.get("subject") or "", "at": m.get("creationTime"), "unread": inbound and m.get("readStatus") == "Unread",
            "failed": m.get("messageStatus") in ("DeliveryFailed", "SendingFailed")}


_STOP, _START = {"STOP", "UNSUBSCRIBE", "QUIT", "CANCEL", "END", "STOPALL"}, {"START", "UNSTOP", "YES"}


def stopped_numbers(texts: list[dict]) -> set[str]:
    """Numbers whose latest keyword reply was STOP."""
    latest: dict[str, bool] = {}
    for t in sorted((t for t in texts if t["direction"] == "inbound"), key=lambda t: _ts(t["at"])):
        word = t["text"].strip().strip(".!").upper()
        if word in _STOP or word in _START:
            latest[t["number"]] = word in _STOP
    return {number for number, stopped in latest.items() if stopped}


def _ts(iso) -> float:
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0
