"""Central configuration read from the environment.

Mirrors the constants at the top of the original ``server.js`` so the Python
backend honours the exact same env vars documented in ``.env.example``.
"""
import os

from .database_url import normalize as normalize_database_url

PORT = int(os.environ.get("PORT", "3000"))
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
PUBLIC_URL = os.environ.get("PUBLIC_URL", "").rstrip("/")
COMPANY_NAME = os.environ.get("COMPANY_NAME", "National Carrier Xpress Corp")
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
TELEGRAM_CHAT_ID = os.environ.get("TELEGRAM_CHAT_ID", "")

# Link sending
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
EMAIL_FROM = os.environ.get("EMAIL_FROM") or os.environ.get("SMTP_FROM") or f"{COMPANY_NAME} <onboarding@resend.dev>"
REPLY_TO_EMAIL = os.environ.get("REPLY_TO_EMAIL", "")
SUPPORT_CONTACT = os.environ.get("SUPPORT_CONTACT", "safety@ncxpress.com")
LINK_TTL_DAYS = int(os.environ.get("LINK_TTL_DAYS", "14"))

NOTIFY_EMAIL = os.environ.get("NOTIFY_EMAIL", "")

# SMTP (fallback)
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_SECURE = os.environ.get("SMTP_SECURE", "false") == "true"
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASS = os.environ.get("SMTP_PASS", "")

# AI / screening
SCREENING_MODEL = os.environ.get("SCREENING_MODEL", "claude-opus-4-8")
ANNA_CONCURRENCY = int(os.environ.get("ANNA_CONCURRENCY", "4"))

# Storage
_BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # backend/
_PROJECT_DIR = os.path.dirname(_BASE_DIR)
DATA_DIR = os.environ.get("DATA_DIR") or os.path.join(_PROJECT_DIR, "data")
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")

# Static assets (the existing frontend lives in ../public)
PUBLIC_DIR = os.path.join(_PROJECT_DIR, "public")

# Database. If DATABASE_URL is set (e.g. a Railway/Render Postgres) use it;
# otherwise fall back to a local SQLite file so the app works out of the box with
# no external database — ideal for a fresh deploy or local dev. (On an ephemeral
# free-tier filesystem SQLite resets on redeploy; set DATABASE_URL to a Postgres
# URL — and optionally a persistent disk/volume — for durable, shared storage.)
# Hosted databases connected from Vercel's dashboard may use POSTGRES_URL instead.
_DATABASE_URL_ENV = (os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL") or "").strip()
DATABASE_URL, DATABASE_CONNECT_ARGS = normalize_database_url(
    _DATABASE_URL_ENV or f"sqlite:///{os.path.join(DATA_DIR, 'quickhire.db')}")

DATABASE_IS_SQLITE = DATABASE_URL.startswith("sqlite")


def email_enabled() -> bool:
    return bool(RESEND_API_KEY or SMTP_HOST)


def sms_enabled() -> bool:
    """The current company can text with Twilio."""
    from . import connections
    return connections.has("twilio")

# E-sign: address of an RFC 3161 timestamp service that vouches for signing times
ESIGN_TSA_URL = os.environ.get("ESIGN_TSA_URL", "")


# What this copy does: "all" (default), "web" (answers people) or "worker" (sends what is
# due, reminds, expires). With many users, run several "web" copies and one or two "worker".
ROLE = os.environ.get("QUICKHIRE_ROLE", "all").strip().lower()
DB_POOL = int(os.environ.get("DB_POOL", "10"))  # database connections per process; as many again under load

# Set by Dockerfile.vercel. The host starts and stops copies of the app at will:
# nothing on disk lasts, and work left running after a reply may be frozen.
SERVERLESS = os.environ.get("QUICKHIRE_SERVERLESS") == "1"
CRON_SECRET = os.environ.get("CRON_SECRET", "").strip()


def missing_settings() -> list[str]:
    """Settings a public serverless copy must have before it takes any data."""
    if not SERVERLESS:
        return []
    return [name for name, ok in (("DATABASE_URL", not DATABASE_IS_SQLITE), ("ADMIN_PASSWORD", bool(ADMIN_PASSWORD))) if not ok]
