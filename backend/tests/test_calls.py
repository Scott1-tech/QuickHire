"""Calls: number rules, status mapping, history merge, and the routes against a fake RingCentral."""
import pytest
from fastapi.testclient import TestClient

from app import ringcentral
from app.calls import from_log, stopped_numbers, us_number
from app.deps import require_user
from app.routers import calls as calls_router
from tests.test_leads import _create_schema  # noqa: F401


@pytest.fixture
def client():
    from app.main import app

    app.dependency_overrides[require_user] = lambda: None
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.pop(require_user)


@pytest.fixture
def live(monkeypatch, client):
    """RingCentral configured, with every request answered by ``fake.replies``."""
    class Fake:
        sent = []
        replies = {}

    fake = Fake()
    fake.sent, fake.replies = [], {}

    async def api(method, path, **kw):
        fake.sent.append((method, path.split("/extension/~")[-1], kw.get("json")))
        for (m, part), reply in fake.replies.items():
            if m == method and part in path:
                if isinstance(reply, Exception):
                    raise reply
                return reply
        return {}

    monkeypatch.setattr(ringcentral, "is_configured", lambda: True)
    monkeypatch.setattr(ringcentral, "_api", api)
    calls_router._cache.update(at=0.0, calls=[], voicemails=[], error="")
    calls_router._texts.update(at=0.0, items=[])
    return fake


@pytest.mark.parametrize("raw,want", [
    ("(512) 555-0171", "+15125550171"), ("1-512-555-0171", "+15125550171"), ("+1 512 555 0171", "+15125550171"),
    ("+44 20 7946 0958", None), ("+52 5125550171", None), ("900-555-0171", None), ("911", None), ("", None), (None, None)])
def test_only_ordinary_us_numbers(raw, want):
    assert us_number(raw) == want


def test_history_reports_ringcentral_trouble_and_needs_login(client, live):
    live.replies = {("GET", "/call-log"): ringcentral.RingCentralError("missing a permission", 403),
                    ("GET", "/message-store"): {"records": [{"id": 5, "from": {"phoneNumber": "+15125550171"}, "readStatus": "Unread", "creationTime": "2026-01-05T15:00:00Z",
                                                            "attachments": [{"type": "AudioRecording", "vmDuration": 12}]}]}}
    got = client.get("/api/calls").json()
    assert got["error"] == "missing a permission"
    assert (got["voicemails"][0]["durationSec"], got["voicemails"][0]["unread"]) == (12, True)
    client.app.dependency_overrides.pop(require_user)
    assert client.get("/api/calls").status_code == 401
    client.app.dependency_overrides[require_user] = lambda: None


def test_audio_never_leaves_ringcentral(client, live):
    live.replies = {("GET", "/recording/8"): {"contentUri": "https://evil.example/ringcentral.com"}}
    assert client.get("/api/calls/audio/recording/8").status_code == 404
    assert client.get("/api/calls/audio/recording/..%2f8").status_code == 404


def _sms(i, number, text, at, direction="Inbound", read="Unread"):
    side = {"from": {"phoneNumber": number}} if direction == "Inbound" else {"to": [{"phoneNumber": number}]}
    return {"id": i, "direction": direction, "subject": text, "creationTime": at, "readStatus": read, **side}


def test_texts_list_read_send_and_stop(client, live):
    live.replies = {("GET", "/message-store"): {"records": [_sms(2, "+15125550181", "Stop.", "2026-01-05T15:00:00Z"), _sms(1, "+15125550182", "Hi", "2026-01-05T14:00:00Z")]},
                    ("POST", "/sms"): {"id": 9, "messageStatus": "Queued"}}
    got = client.get("/api/calls/texts").json()["texts"]
    assert [(t["id"], t["unread"]) for t in got] == [("1", True), ("2", True)]
    client.post("/api/calls/texts/read", json={"ids": ["1", "777"]})
    assert [s[1] for s in live.sent if s[0] == "PUT"] == ["/message-store/1"]
    send = lambda to, text="hello": client.post("/api/calls/texts", json={"to": to, "text": text}).json()  # noqa: E731
    assert send("512-555-0181")["reason"] == "opted_out"
    assert send("512-555-0182", " ")["reason"] == "bad_text"
    assert send("512-555-0182")["text"]["text"] == "hello"
    assert len([s for s in live.sent if s[0] == "POST"]) == 1
    assert client.post("/api/calls/texts/read", json={"ids": ["../1"]}).status_code == 400


def test_latest_keyword_wins():
    t = lambda text, at: {"direction": "inbound", "number": "+1", "text": text, "at": at}  # noqa: E731
    assert stopped_numbers([t("STOP", "2026-01-01T00:00:00Z"), t("start", "2026-01-02T00:00:00Z")]) == set()
    assert stopped_numbers([t("stop", "2026-01-03T00:00:00Z"), t("start", "2026-01-02T00:00:00Z")]) == {"+1"}


def test_log_mapping_and_notes(client, live):
    live.replies = {("GET", "/call-log"): {"records": [
        {"id": "z", "direction": "Inbound", "from": {"phoneNumber": "+15125550173"}, "startTime": "2026-01-05T15:00:00Z", "duration": 61, "result": "Missed", "recording": {"id": 4}}]}}
    assert client.patch("/api/calls/rc-z", json={"outcome": "connected", "notes": "ok"}).status_code == 200
    call = client.get("/api/calls").json()["calls"][0]
    assert (call["result"], call["recordingId"], call["outcome"], call["notes"]) == ("missed", 4, "connected", "ok")
    assert client.patch("/api/calls/rc-z", json={"outcome": "nope"}).status_code == 400
    assert client.patch("/api/calls/other", json={"notes": "x"}).status_code == 404


def test_texts_respect_do_not_contact(client, live):
    from app import workspace as ws
    from app.db import async_session

    async def opt_out():
        async with async_session() as s:
            await ws.write(s, "recruit.leads", "dnc-lead", {"id": "dnc-lead", "phone": "(512) 555-0666", "consent": {"doNotContact": True}}, "t")
            await s.commit()

    client.portal.call(opt_out)
    assert client.post("/api/calls/texts", json={"to": "512-555-0666", "text": "hi"}).json()["reason"] == "do_not_contact"
    assert live.sent == []
