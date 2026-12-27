"""Each company's own phone, text and lead accounts.

The server's environment belongs to the company that runs it (tenancy.HOME). Every
other company enters its own keys, which are stored encrypted. A company without
keys is simply not connected; it never falls back to someone else's account.
"""
import base64
import hashlib
import json
import os

import httpx
from cryptography.fernet import Fernet, InvalidToken

from . import tenancy

GROUPS = {
    "ringcentral": ("RINGCENTRAL_CLIENT_ID", "RINGCENTRAL_CLIENT_SECRET", "RINGCENTRAL_JWT_TOKEN", "RINGCENTRAL_FROM"),
    "twilio": ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"),
    "leads": ("LEAD_WEBHOOK_SECRET",),
    "meta": ("META_APP_SECRET", "META_VERIFY_TOKEN", "META_PAGE_TOKEN"),
    "indeed": ("INDEED_WEBHOOK_SECRET",),
}
NAMES = {n for g in GROUPS.values() for n in g} | {"RINGCENTRAL_SERVER", "RINGCENTRAL_ACCOUNT_ID", "RINGCENTRAL_EXTENSION_ID", "RINGCENTRAL_WEBHOOK_TOKEN", "RINGCENTRAL_EMBED_CLIENT_ID"}
OPEN = {"RINGCENTRAL_CLIENT_ID", "RINGCENTRAL_FROM", "TWILIO_ACCOUNT_SID", "TWILIO_FROM"}  # may be shown again


class NoKey(RuntimeError):
    """The server has no SECRET_KEY, so nothing secret can be stored."""


def get(name: str, default: str = "") -> str:
    """This company's value. The server's environment answers only for the company that runs it."""
    own = tenancy.connection_values().get(name)
    if own:
        return own
    return os.environ.get(name, "") or default if tenancy.is_home() else default


def has(group: str) -> bool:
    return all(get(n) for n in GROUPS[group])


def _box() -> Fernet:
    secret = os.environ.get("SECRET_KEY", "").strip()
    if len(secret) < 16:
        raise NoKey("Set SECRET_KEY on the server (16 or more random characters) before saving keys")
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(b"quickhire connections|" + secret.encode()).digest()))


def can_save() -> bool:
    try:
        return bool(_box())
    except NoKey:
        return False


def seal(values: dict) -> str:
    return _box().encrypt(json.dumps(values).encode()).decode()


def unseal(stored: str | None) -> dict:
    if not stored:
        return {}
    try:
        return json.loads(_box().decrypt(stored.encode()))
    except (NoKey, InvalidToken, ValueError):
        return {}  # shown as not connected; the keys can be entered again


async def check_twilio() -> tuple[bool, str]:
    sid = get("TWILIO_ACCOUNT_SID")
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.get(f"https://api.twilio.com/2010-04-01/Accounts/{sid}.json", auth=(sid, get("TWILIO_AUTH_TOKEN")))
    except httpx.HTTPError:
        return False, "Twilio could not be reached. Try again in a minute."
    if r.status_code in (401, 403, 404):
        return False, "Twilio did not accept the Account SID and Auth Token."
    return (True, "Twilio accepted the keys.") if r.is_success else (False, f"Twilio answered with an error ({r.status_code}).")
