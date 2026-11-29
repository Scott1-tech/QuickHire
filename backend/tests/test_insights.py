"""/api/insights/ask — validation, AI-unavailable fallback and the mocked
Anthropic call (no network: httpx.AsyncClient.post is monkeypatched)."""
import httpx
import pytest
from fastapi.testclient import TestClient

from app.routers import insights


@pytest.fixture
def client(monkeypatch):
    from app.main import app

    # never touch the KV store / DB for the key lookup in these tests
    monkeypatch.setattr(insights, "anthropic_key", _key(""))
    with TestClient(app) as c:
        yield c


def _key(value):
    async def f():
        return value
    return f


class _Resp:
    def __init__(self, status, payload):
        self.status_code = status
        self._payload = payload
        self.is_success = 200 <= status < 300

    def json(self):
        return self._payload


METRICS = {"goal": {"monthly": 12, "hiresSoFar": 7, "projected": 8}, "includesExampleData": True}


def test_rejects_missing_or_blank_question(client):
    assert client.post("/api/insights/ask", json={"metrics": METRICS}).status_code == 422
    assert client.post("/api/insights/ask", json={"question": "   ", "metrics": METRICS}).status_code == 422


def test_rejects_overlong_question_and_bad_metrics(client):
    assert client.post("/api/insights/ask", json={"question": "x" * 501, "metrics": METRICS}).status_code == 422
    assert client.post("/api/insights/ask", json={"question": "Why?", "metrics": ["not", "an", "object"]}).status_code == 422


def test_rejects_oversized_metrics_with_fallback_flag(client):
    r = client.post("/api/insights/ask", json={"question": "Why?", "metrics": {"blob": "x" * 30_000}})
    assert r.status_code == 413
    assert r.json()["fallback"] is True


def test_no_api_key_returns_503_fallback(client):
    r = client.post("/api/insights/ask", json={"question": "Why did hires drop this month?", "metrics": METRICS})
    assert r.status_code == 503
    body = r.json()
    assert body["fallback"] is True and "not configured" in body["error"]


def test_returns_text_from_mocked_anthropic_call(client, monkeypatch):
    monkeypatch.setattr(insights, "anthropic_key", _key("sk-test"))
    monkeypatch.delenv("INSIGHTS_MODEL", raising=False)
    seen = {}

    async def fake_post(self, url, headers=None, json=None, **kw):
        seen.update(url=url, headers=headers, body=json)
        return _Resp(200, {"stop_reason": "end_turn", "content": [
            {"type": "thinking", "thinking": ""},
            {"type": "text", "text": "Hires are pacing 7 vs 11 last month; Ad campaign explains the drop."},
        ]})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    r = client.post("/api/insights/ask", json={"question": "Why did hires drop this month?", "metrics": METRICS})
    assert r.status_code == 200, r.text
    assert r.json() == {"answer": "Hires are pacing 7 vs 11 last month; Ad campaign explains the drop.", "model": "claude-opus-5-5", "source": "ai"}
    assert seen["url"] == insights.ANTHROPIC_URL
    assert seen["headers"]["x-api-key"] == "sk-test"
    assert seen["body"]["model"] == "claude-opus-5-5"
    assert seen["body"]["fallbacks"] == "default"
    assert "Why did hires drop this month?" in seen["body"]["messages"][0]["content"]
    assert '"hiresSoFar":7' in seen["body"]["messages"][0]["content"]


def test_model_is_configurable_via_env(client, monkeypatch):
    monkeypatch.setattr(insights, "anthropic_key", _key("sk-test"))
    monkeypatch.setenv("INSIGHTS_MODEL", "claude-haiku-4-5")
    seen = {}

    async def fake_post(self, url, headers=None, json=None, **kw):
        seen.update(headers=headers, body=json)
        return _Resp(200, {"content": [{"type": "text", "text": "ok"}]})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    r = client.post("/api/insights/ask", json={"question": "Are we on track?", "metrics": METRICS})
    assert r.status_code == 200 and r.json()["model"] == "claude-haiku-4-5"
    assert seen["body"]["model"] == "claude-haiku-4-5"
    assert "fallbacks" not in seen["body"] and "anthropic-beta" not in seen["headers"]


@pytest.mark.parametrize("resp", [
    _Resp(500, {"error": "overloaded"}),
    _Resp(200, {"stop_reason": "refusal", "content": []}),
    _Resp(200, {"content": [{"type": "text", "text": "   "}]}),
])
def test_provider_failures_return_502_fallback(client, monkeypatch, resp):
    monkeypatch.setattr(insights, "anthropic_key", _key("sk-test"))

    async def fake_post(self, url, headers=None, json=None, **kw):
        return resp

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    r = client.post("/api/insights/ask", json={"question": "Why?", "metrics": METRICS})
    assert r.status_code == 502
    assert r.json()["fallback"] is True


def test_network_error_returns_502_fallback(client, monkeypatch):
    monkeypatch.setattr(insights, "anthropic_key", _key("sk-test"))

    async def boom(self, url, headers=None, json=None, **kw):
        raise httpx.ConnectError("no route")

    monkeypatch.setattr(httpx.AsyncClient, "post", boom)
    r = client.post("/api/insights/ask", json={"question": "Why?", "metrics": METRICS})
    assert r.status_code == 502 and r.json()["fallback"] is True
