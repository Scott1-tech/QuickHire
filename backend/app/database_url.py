"""Turn the Postgres address a host gives us into one our driver accepts."""
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

# libpq options that asyncpg does not take in the address
_LIBPQ_ONLY = {"sslmode", "channel_binding", "pgbouncer", "supa", "connect_timeout", "options", "sslrootcert"}


def normalize(url: str) -> tuple[str, dict]:
    """Return (SQLAlchemy URL, driver connect arguments)."""
    url = url.strip()
    if url.startswith("sqlite://"):
        return url.replace("sqlite://", "sqlite+aiosqlite://", 1), {}
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+asyncpg://" + url[len(prefix):]
    if not url.startswith("postgresql+asyncpg://"):
        return url, {}
    parts = urlsplit(url)
    query = parse_qsl(parts.query, keep_blank_values=True)
    mode = dict(query).get("sslmode")
    kept = [(k, v) for k, v in query if k not in _LIBPQ_ONLY]
    return urlunsplit(parts._replace(query=urlencode(kept))), ({"ssl": mode} if mode else {})
