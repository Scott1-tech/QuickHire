"""RingCentral integration — SMS send, call logging, communication history.

Set these env vars to enable:
  RINGCENTRAL_CLIENT_ID, RINGCENTRAL_CLIENT_SECRET,
  RINGCENTRAL_JWT_TOKEN  (preferred) or RINGCENTRAL_USERNAME / RINGCENTRAL_PASSWORD,
  RINGCENTRAL_ACCOUNT_ID (default: ~), RINGCENTRAL_FROM (your RC phone/ext number),
  RINGCENTRAL_SERVER (default: https://platform.ringcentral.com)
"""
import os

import httpx

SERVER = os.environ.get("RINGCENTRAL_SERVER", "https://platform.ringcentral.com")
CLIENT_ID = os.environ.get("RINGCENTRAL_CLIENT_ID", "")
CLIENT_SECRET = os.environ.get("RINGCENTRAL_CLIENT_SECRET", "")
JWT_TOKEN = os.environ.get("RINGCENTRAL_JWT_TOKEN", "")
RC_FROM = os.environ.get("RINGCENTRAL_FROM", "")
ACCOUNT_ID = os.environ.get("RINGCENTRAL_ACCOUNT_ID", "~")

_cached_token: dict = {}


def is_configured() -> bool:
    return bool(CLIENT_ID and CLIENT_SECRET and (JWT_TOKEN) and RC_FROM)


async def _get_access_token() -> str:
    """Obtain a short-lived access token via JWT grant."""
    global _cached_token
    import time
    if _cached_token.get("token") and _cached_token.get("expires_at", 0) > time.time() + 60:
        return _cached_token["token"]

    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(
            f"{SERVER}/restapi/oauth/token",
            data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": JWT_TOKEN},
            auth=(CLIENT_ID, CLIENT_SECRET),
        )
        r.raise_for_status()
        data = r.json()
    import time
    _cached_token = {"token": data["access_token"], "expires_at": time.time() + data.get("expires_in", 3600)}
    return _cached_token["token"]


async def send_sms(to: str, text: str) -> dict:
    """Send an SMS via RingCentral."""
    if not is_configured():
        return {"ok": False, "error": "RingCentral not configured"}
    token = await _get_access_token()
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(
            f"{SERVER}/restapi/v1.0/account/{ACCOUNT_ID}/extension/~/sms",
            json={"from": {"phoneNumber": RC_FROM}, "to": [{"phoneNumber": to}], "text": text},
            headers={"Authorization": f"Bearer {token}"},
        )
        r.raise_for_status()
        data = r.json()
    return {"ok": True, "messageId": data.get("id"), "status": data.get("messageStatus")}


async def log_call(to: str, result: str, duration: int = 0, notes: str = "") -> dict:
    """Log a manual call record (internal only — no RC API needed)."""
    from .definitions import now_iso
    return {
        "type": "call_log",
        "to": to,
        "result": result,
        "duration": duration,
        "notes": notes,
        "loggedAt": now_iso(),
        "source": "ringcentral",
    }


async def get_call_history(extension: str = "~", date_from: str = "") -> list:
    """Fetch recent call log entries from RingCentral."""
    if not is_configured():
        return []
    try:
        token = await _get_access_token()
        params = {"perPage": 50, "direction": "Outbound"}
        if date_from:
            params["dateFrom"] = date_from
        async with httpx.AsyncClient(timeout=20) as client:
            r = await client.get(
                f"{SERVER}/restapi/v1.0/account/{ACCOUNT_ID}/extension/{extension}/call-log",
                params=params,
                headers={"Authorization": f"Bearer {token}"},
            )
            r.raise_for_status()
            data = r.json()
        return data.get("records") or []
    except Exception:  # noqa: BLE001
        return []


async def list_phone_numbers() -> list:
    """Fetch the account's provisioned phone numbers with SMS/voice features."""
    if not is_configured():
        return []
    try:
        token = await _get_access_token()
        async with httpx.AsyncClient(timeout=20) as client:
            r = await client.get(
                f"{SERVER}/restapi/v1.0/account/{ACCOUNT_ID}/phone-number",
                params={"perPage": 1000},
                headers={"Authorization": f"Bearer {token}"},
            )
            r.raise_for_status()
            data = r.json()
    except Exception:  # noqa: BLE001
        return []
    out = []
    for rec in data.get("records") or []:
        feats = rec.get("features") or []
        ext = rec.get("extension") or {}
        out.append({
            "phoneNumber": rec.get("phoneNumber", ""),
            "label": rec.get("label") or ext.get("name") or (rec.get("usageType") or "Number").replace("Number", " Number"),
            "extensionId": str(ext.get("id") or ext.get("extensionNumber") or ""),
            "smsEnabled": "SmsSender" in feats or "A2PSmsSender" in feats,
            "callsEnabled": "VoiceUser" in feats or rec.get("type") in (None, "VoiceFax", "Voice"),
            "assignedUser": ext.get("name") or "",
        })
    return out


# ── Voice: RingOut, call history, voicemail, recordings ──────────────────────
class RingCentralError(Exception):
    """A RingCentral request failed; the message is safe to show to a recruiter."""

    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


_EXT = f"/restapi/v1.0/account/{ACCOUNT_ID}/extension/~"


async def _api(method: str, path: str, **kwargs) -> dict:
    try:
        token = await _get_access_token()
        async with httpx.AsyncClient(timeout=20) as client:
            r = await client.request(method, f"{SERVER}{path}", headers={"Authorization": f"Bearer {token}"}, **kwargs)
    except httpx.HTTPStatusError as e:
        raise RingCentralError("RingCentral didn't accept the app's sign-in. Check the RINGCENTRAL_* settings.", e.response.status_code) from e
    except httpx.HTTPError as e:
        raise RingCentralError("RingCentral can't be reached right now.") from e
    if r.status_code == 403:
        raise RingCentralError("The RingCentral app is missing a permission (RingOut, Read Call Log, Read Messages or Read Call Recording).", 403)
    if r.status_code == 429:
        raise RingCentralError("RingCentral is limiting requests. Try again in a minute.", 429)
    if r.is_error:
        try:
            detail = str(r.json().get("message") or "")[:200]
        except (ValueError, AttributeError):
            detail = ""
        raise RingCentralError(detail or f"RingCentral returned an error ({r.status_code}).", r.status_code)
    return r.json() if r.content else {}


async def ring_out(my_phone: str, to: str) -> dict:
    """Ring ``my_phone``; once it's answered, RingCentral dials ``to`` and connects the two."""
    return await _api("POST", f"{_EXT}/ring-out", json={
        "from": {"phoneNumber": my_phone}, "to": {"phoneNumber": to},
        "callerId": {"phoneNumber": RC_FROM}, "playPrompt": False})


async def ring_out_status(ring_out_id: str) -> dict:
    return (await _api("GET", f"{_EXT}/ring-out/{ring_out_id}")).get("status") or {}


async def cancel_ring_out(ring_out_id: str) -> None:
    await _api("DELETE", f"{_EXT}/ring-out/{ring_out_id}")


async def call_log(date_from: str) -> list[dict]:
    data = await _api("GET", f"{_EXT}/call-log", params={"type": "Voice", "dateFrom": date_from, "perPage": 250})
    return data.get("records") or []


async def voicemails(date_from: str) -> list[dict]:
    data = await _api("GET", f"{_EXT}/message-store", params={"messageType": "VoiceMail", "dateFrom": date_from, "perPage": 100})
    return data.get("records") or []


async def text_messages(date_from: str) -> list[dict]:
    data = await _api("GET", f"{_EXT}/message-store", params={"messageType": "SMS", "dateFrom": date_from, "perPage": 500})
    return data.get("records") or []


async def send_text(to: str, text: str) -> dict:
    return await _api("POST", f"{_EXT}/sms", json={"from": {"phoneNumber": RC_FROM}, "to": [{"phoneNumber": to}], "text": text})


async def browser_phone() -> dict:
    """Sign-in details that let a browser act as one of this user's phones."""
    data = await _api("POST", "/restapi/v1.0/client-info/sip-provision", json={"sipInfo": [{"transport": "WSS"}]})
    info = (data.get("sipInfo") or [None])[0]
    if not info:
        raise RingCentralError("RingCentral didn't return a browser phone. Check that this user has a phone line.")
    return info


async def mark_message_read(message_id: str) -> None:
    await _api("PUT", f"{_EXT}/message-store/{message_id}", json={"readStatus": "Read"})


async def recording_uri(recording_id: str) -> str:
    return (await _api("GET", f"/restapi/v1.0/account/{ACCOUNT_ID}/recording/{recording_id}")).get("contentUri") or ""


async def voicemail_uri(message_id: str) -> str:
    message = await _api("GET", f"{_EXT}/message-store/{message_id}")
    return next((a.get("uri") or "" for a in message.get("attachments") or [] if a.get("type") == "AudioRecording"), "")


async def fetch_audio(uri: str) -> tuple[bytes, str]:
    """Download audio, only ever sending our token to RingCentral itself."""
    host = httpx.URL(uri).host if uri else ""
    if not host or not (host == httpx.URL(SERVER).host or host.endswith(".ringcentral.com")):
        raise RingCentralError("That audio isn't available.", 404)
    try:
        token = await _get_access_token()
        async with httpx.AsyncClient(timeout=60) as client:
            r = await client.get(uri, headers={"Authorization": f"Bearer {token}"})
            r.raise_for_status()
    except httpx.HTTPError as e:
        raise RingCentralError("The audio couldn't be downloaded from RingCentral.") from e
    return r.content, r.headers.get("content-type") or "audio/mpeg"
