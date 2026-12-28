"""What the app needs on a host that starts and stops it at will."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from app import config
from app.database_url import normalize
from app.db import init_db
from app.main import app
from tests.conftest import as_home


@pytest.fixture(scope="module", autouse=True)
def tables():
    asyncio.run(init_db())


def test_hosted_postgres_address_is_accepted():
    url, args = normalize("postgres://u:p%40x@h-pooler.neon.tech/db?sslmode=require&channel_binding=require")
    assert url == "postgresql+asyncpg://u:p%40x@h-pooler.neon.tech/db"
    assert args == {"ssl": "require"}
    assert normalize("postgresql+asyncpg://u:p@localhost:5432/db") == ("postgresql+asyncpg://u:p@localhost:5432/db", {})


@pytest.mark.parametrize("secret,header,code", [("", "Bearer ", 401), ("s3cret", None, 401), ("s3cret", "Bearer no", 401), ("s3cret", "Bearer s3cret", 200)])
def test_scheduled_upkeep_needs_its_secret(monkeypatch, secret, header, code):
    monkeypatch.setattr(config, "CRON_SECRET", secret)
    with TestClient(app) as c:
        r = c.get("/api/cron/housekeeping", headers={"Authorization": header} if header else {})
    assert r.status_code == code


def test_missing_settings_only_matter_when_serverless(monkeypatch):
    assert config.missing_settings() == []
    monkeypatch.setattr(config, "SERVERLESS", True)
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "")
    monkeypatch.setattr(config, "DATABASE_IS_SQLITE", True)
    assert config.missing_settings() == ["DATABASE_URL", "ADMIN_PASSWORD"]


def test_lead_source_needs_a_secret_once_a_team_exists(monkeypatch):
    from app import accounts

    async def yes():
        return True
    monkeypatch.delenv("LEAD_WEBHOOK_SECRET", raising=False)
    monkeypatch.setattr(accounts, "has_users", yes)
    with TestClient(app) as c:
        r = c.post("/api/leads/intake/generic", json={"name": "A B", "phone": "+15125550999"})
    assert r.status_code == 401 and "LEAD_WEBHOOK_SECRET" in r.json()["error"]


def test_texts_go_through_ringcentral_without_twilio(monkeypatch):
    from app import messaging, ringcentral
    sent = []

    async def send_text(to, body):
        sent.append(to)
    monkeypatch.setattr(config, "sms_enabled", lambda: False)
    monkeypatch.setattr(ringcentral, "is_configured", lambda: True)
    monkeypatch.setattr(ringcentral, "send_text", send_text)
    assert asyncio.run(as_home(messaging.deliver_sms)("+15125550188", "hi"))["sent"]
    assert sent == ["+15125550188"]
