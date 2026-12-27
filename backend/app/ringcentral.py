"""RingCentral integration — SMS send, call logging, communication history.

Each company has its own account (app/connections.py). The company that runs the
server may set it in the environment instead:
  RINGCENTRAL_CLIENT_ID, RINGCENTRAL_CLIENT_SECRET, RINGCENTRAL_JWT_TOKEN,
  RINGCENTRAL_ACCOUNT_ID (default: ~), RINGCENTRAL_FROM (your RC phone number),
  RINGCENTRAL_SERVER (default: https://platform.ringcentral.com)
"""
import time

import httpx

from . import connections

_tokens: dict[tuple, dict] = {}  # by account, so companies never share one


def _server() -> str:
    return connections.get("RINGCENTRAL_SERVER", "https://platform.ringcentral.com")


def _account() -> str:
    return f"{_server()}/restapi/v1.0/account/{connections.get('RINGCENTRAL_ACCOUNT_ID', '~')}"


def _from() -> str:
    return connections.get("RINGCENTRAL_FROM")


def is_configured() -> bool:
    return connections.has("ringcentral")


async def _get_access_token() -> str:
    """Obtain a short-lived access token via JWT grant."""
    who, jwt = (connections.get("RINGCENTRAL_CLIENT_ID"), connections.get("RINGCENTRAL_CLIENT_SECRET")), connections.get("RINGCENTRAL_JWT_TOKEN")
    key = (_server(), *who, jwt)
    held = _tokens.get(key)
    if held and held["expires_at"] > time.time() + 60:
        return held["token"]
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(
            f"{_server()}/restapi/oauth/token",
            data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": jwt},
            auth=who,
        )
        r.raise_for_status()
        data = r.json()
    _tokens[key] = {"token": data["access_token"], "expires_at": time.time() + data.get("expires_in", 3600)}
    return data["access_token"]


async def check() -> tuple[bool, str]:
    """Whether RingCentral accepts this company's keys."""
    try:
        await _get_access_token()
    except httpx.HTTPStatusError as e:
        if e.response.status_code in (400, 401, 403):
            return False, "RingCentral did not accept the Client ID, Client Secret or JWT."
        return False, f"RingCentral answered with an error ({e.response.status_code})."
    except httpx.HTTPError:
        return False, "RingCentral could not be reached. Try again in a minute."
    return True, "RingCentral accepted the keys."


async def send_sms(to: str, text: str) -> dict:
    """Send an SMS via RingCentral."""
    if not is_configured():
        return {"ok": False, "error": "RingCentral not configured"}
    token = await _get_access_token()
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(
            f"{_account()}/extension/~/sms",
            json={"from": {"phoneNumber": _from()}, "to": [{"phoneNumber": to}], "text": text},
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
                f"{_account()}/extension/{extension}/call-log",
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
                f"{_account()}/phone-number",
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


# ── Call history, voicemail, recordings, texts ──────────────────────
class RingCentralError(Exception):
    """A RingCentral request failed; the message is safe to show to a recruiter."""

    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status




async def _api(method: str, path: str, **kwargs) -> dict:
    """``path`` is under this company's RingCentral account."""
    try:
        token = await _get_access_token()
        async with httpx.AsyncClient(timeout=20) as client:
            r = await client.request(method, f"{_account()}{path}", headers={"Authorization": f"Bearer {token}"}, **kwargs)
    except httpx.HTTPStatusError as e:
        raise RingCentralError("RingCentral didn't accept the app's sign-in. Check the RingCentral keys in Settings.", e.response.status_code) from e
    except httpx.HTTPError as e:
        raise RingCentralError("RingCentral can't be reached right now.") from e
    if r.status_code == 403:
        raise RingCentralError("The RingCentral app is missing a permission (Read Call Log, Read Messages, Edit Messages, SMS or Read Call Recording).", 403)
    if r.status_code == 429:
        raise RingCentralError("RingCentral is limiting requests. Try again in a minute.", 429)
    if r.is_error:
        try:
            detail = str(r.json().get("message") or "")[:200]
        except (ValueError, AttributeError):
            detail = ""
        raise RingCentralError(detail or f"RingCentral returned an error ({r.status_code}).", r.status_code)
    return r.json() if r.content else {}


async def call_log(date_from: str) -> list[dict]:
    data = await _api("GET", "/extension/~/call-log", params={"type": "Voice", "dateFrom": date_from, "perPage": 250})
    return data.get("records") or []


async def voicemails(date_from: str) -> list[dict]:
    data = await _api("GET", "/extension/~/message-store", params={"messageType": "VoiceMail", "dateFrom": date_from, "perPage": 100})
    return data.get("records") or []


async def text_messages(date_from: str) -> list[dict]:
    data = await _api("GET", "/extension/~/message-store", params={"messageType": "SMS", "dateFrom": date_from, "perPage": 500})
    return data.get("records") or []


async def send_text(to: str, text: str) -> dict:
    return await _api("POST", "/extension/~/sms", json={"from": {"phoneNumber": _from()}, "to": [{"phoneNumber": to}], "text": text})


async def mark_message_read(message_id: str) -> None:
    await _api("PUT", f"/extension/~/message-store/{message_id}", json={"readStatus": "Read"})


async def recording_uri(recording_id: str) -> str:
    return (await _api("GET", f"/recording/{recording_id}")).get("contentUri") or ""


async def voicemail_uri(message_id: str) -> str:
    message = await _api("GET", f"/extension/~/message-store/{message_id}")
    return next((a.get("uri") or "" for a in message.get("attachments") or [] if a.get("type") == "AudioRecording"), "")


async def fetch_audio(uri: str) -> tuple[bytes, str]:
    """Download audio, only ever sending our token to RingCentral itself."""
    host = httpx.URL(uri).host if uri else ""
    if not host or not (host == httpx.URL(_server()).host or host.endswith(".ringcentral.com")):
        raise RingCentralError("That audio isn't available.", 404)
    try:
        token = await _get_access_token()
        async with httpx.AsyncClient(timeout=60) as client:
            r = await client.get(uri, headers={"Authorization": f"Bearer {token}"})
            r.raise_for_status()
    except httpx.HTTPError as e:
        raise RingCentralError("The audio couldn't be downloaded from RingCentral.") from e
    return r.content, r.headers.get("content-type") or "audio/mpeg"
