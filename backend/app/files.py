"""Driver documents: decoding uploads, keeping them in the database, reading them back.

Files saved by earlier versions live on disk under UPLOAD_DIR and still open.
"""
import base64
import binascii
import os
import re
import secrets

from fastapi.responses import StreamingResponse

from . import config, tenancy
from . import workspace as ws

_DATAURL_RE = re.compile(r"^data:(.+?);base64,(.*)$", re.DOTALL)
_IN_DB = "db:"


async def decode_and_save(owner_id: str, field: str, payload: dict | None) -> dict | None:
    if not payload or not payload.get("dataUrl"):
        return None
    m = _DATAURL_RE.match(payload["dataUrl"])
    if not m:
        return None
    mime = m.group(1)
    try:
        data = base64.b64decode(m.group(2))
    except binascii.Error:
        return None
    ext = re.sub(r"[^a-z0-9]", "", (mime.split("/")[1] if "/" in mime else "bin"), flags=re.IGNORECASE) or "bin"
    blob_id = f"cand_{owner_id}_{field}_{secrets.token_hex(6)}"
    await ws.put_blob(blob_id, mime, data, "Application")
    return {"name": payload.get("name") or f"{field}.{ext}", "mime": mime, "stored": _IN_DB + blob_id}


async def read_file(stored: str | None) -> bytes | None:
    """The bytes of a stored file, or None if it is invalid or missing."""
    if not stored:
        return None
    if stored.startswith(_IN_DB):
        blob = await ws.get_blob(stored[len(_IN_DB):])
        return blob.bytes if blob else None
    path = resolve_file(stored) if tenancy.is_home() else None  # from before there were several companies
    if not path or not os.path.isfile(path):
        return None
    with open(path, "rb") as fh:
        return fh.read()


def file_stream(data: bytes, media_type: str, headers: dict[str, str]) -> StreamingResponse:
    """Send a file in pieces: Vercel refuses unstreamed replies over 4.5 MB."""
    step = 256 * 1024
    return StreamingResponse((data[i:i + step] for i in range(0, len(data), step)), media_type=media_type, headers=headers)


def resolve_file(stored: str | None) -> str | None:
    """Return the absolute path for a stored file, or None if invalid/missing."""
    if not stored:
        return None
    base = os.path.normpath(config.UPLOAD_DIR)
    full = os.path.normpath(os.path.join(base, stored))
    # Guard against path traversal: full must be base itself or live *inside* it.
    # A plain startswith() would also accept a sibling like "<base>-evil".
    if full != base and not full.startswith(base + os.sep):
        return None
    if not os.path.exists(full):
        return None
    return full
