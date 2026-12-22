"""Calls: number rules, status mapping, history merge, and the routes against a fake RingCentral."""
import pytest
from fastapi.testclient import TestClient

from app import config, ringcentral
from app.calls import from_log, merge_history, phase_of, stopped_numbers, us_number
from app.routers import calls as calls_router
from tests.test_leads import _create_schema  # noqa: F401


@pytest.fixture
def client():
    from app.main import app

    with TestClient(app) as c:
        yield c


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
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "pw")
    client.headers["X-Admin-Token"] = "pw"
    calls_router._cache.update(at=0.0, calls=[], voicemails=[], error="")
    calls_router._texts.update(at=0.0, items=[])
    calls_router._browser_phone.update(at=0.0, info=None)
    return fake


@pytest.mark.parametrize("raw,want", [
    ("(512) 555-0171", "+15125550171"), ("1-512-555-0171", "+15125550171"), ("+1 512 555 0171", "+15125550171"),
    ("+44 20 7946 0958", None), ("+52 5125550171", None), ("900-555-0171", None), ("911", None), ("", None), (None, None)])
def test_only_ordinary_us_numbers(raw, want):
    assert us_number(raw) == want


@pytest.mark.parametrize("me,them,call,phase", [
    ("InProgress", "InProgress", "InProgress", "ringing_me"), ("Success", "InProgress", "InProgress", "ringing_them"),
    ("Success", "Success", "Success", "connected"), ("Finished", "Finished", "Success", "ended"),
    ("NoAnswer", "InProgress", "InProgress", "failed"), ("Success", "Busy", "InProgress", "failed")])
def test_call_phases(me, them, call, phase):
    assert phase_of({"callerStatus": me, "calleeStatus": them, "callStatus": call})["phase"] == phase


def _rc(i, number, at, direction="Outbound", result="Call connected"):
    side = "to" if direction == "Outbound" else "from"
    return from_log({"id": i, "direction": direction, side: {"phoneNumber": number}, "startTime": at, "duration": 60, "result": result})


def test_history_shows_a_call_placed_here_once():
    own = {"id": "app-1", "direction": "outbound", "ringOutId": "9", "number": "+15125550171", "startedAt": "2026-01-05T15:00:00+00:00", "leadId": "L", "name": "Walt", "outcome": "connected", "notes": "hi"}
    merged = merge_history([_rc("a", "+15125550171", "2026-01-05T15:00:20.000Z"), _rc("b", "+15125550171", "2026-01-05T18:00:00.000Z"),
                            _rc("c", "+15125550199", "2026-01-05T14:00:00.000Z", "Inbound", "Missed")], [own], {"rc-c": {"notes": "called back"}})
    assert [(c["id"], c["notes"], c["leadId"]) for c in merged] == [("rc-b", "", None), ("rc-a", "hi", "L"), ("rc-c", "called back", None)]
    assert merged[2]["result"] == "missed" and merged[1]["durationSec"] == 60


def test_place_poll_cancel_and_wrap_up(client, live):
    live.replies = {("POST", "/ring-out"): {"id": 77, "status": {"callStatus": "InProgress", "callerStatus": "InProgress", "calleeStatus": "InProgress"}},
                    ("GET", "/ring-out/77"): {"status": {"callStatus": "Success", "callerStatus": "Success", "calleeStatus": "Success"}}}
    r = client.post("/api/calls", json={"to": "512-555-0171", "from": "512-555-0100", "name": "Walt"}).json()
    assert r["ok"] and r["phase"] == "ringing_me"
    sent = live.sent[0][2]
    assert (sent["from"]["phoneNumber"], sent["to"]["phoneNumber"]) == ("+15125550100", "+15125550171")
    cid = r["call"]["id"]
    assert client.get(f"/api/calls/{cid}/status").json()["phase"] == "connected"
    live.replies[("GET", "/ring-out/77")] = ringcentral.RingCentralError("gone", 404)
    assert client.get(f"/api/calls/{cid}/status").json()["phase"] == "ended"
    assert client.post(f"/api/calls/{cid}/cancel").json()["ok"]
    assert client.patch(f"/api/calls/{cid}", json={"outcome": "connected", "notes": "ok", "durationSec": 42}).status_code == 200
    saved = next(c for c in client.get("/api/calls").json()["calls"] if c["id"] == cid)
    assert (saved["outcome"], saved["notes"], saved["durationSec"]) == ("connected", "ok", 42)
    assert client.patch(f"/api/calls/{cid}", json={"outcome": "nope"}).status_code == 400
    assert client.get("/api/calls/app-missing/status").status_code == 404


def test_never_dials_when_it_should_not(client, live, monkeypatch):
    lead = client.post("/api/leads/intake/generic", json={"name": "Dana", "phone": "+15125550666", "email": "dnc@ex.com"}).json()["results"][0]["candidateId"]
    client.put(f"/api/leads/{lead}/board", json={"consent": {"doNotContact": True}})
    live.sent.clear()
    reason = lambda **b: client.post("/api/calls", json={"from": "512-555-0100", **b}).json()["reason"]  # noqa: E731
    assert reason(to="(512) 555-0666") == "do_not_contact"
    assert reason(to="+44 20 7946 0958") == "bad_number"
    assert reason(to="512-555-0171", **{"from": ""}) == "my_phone"
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "")  # an open dashboard must not place paid calls
    assert reason(to="512-555-0171") == "not_connected"
    assert client.get("/api/calls").json()["setup"] == "password"
    assert live.sent == []


def test_history_reports_ringcentral_trouble_and_needs_login(client, live):
    live.replies = {("GET", "/call-log"): ringcentral.RingCentralError("missing a permission", 403),
                    ("GET", "/message-store"): {"records": [{"id": 5, "from": {"phoneNumber": "+15125550171"}, "readStatus": "Unread", "creationTime": "2026-01-05T15:00:00Z",
                                                            "attachments": [{"type": "AudioRecording", "vmDuration": 12}]}]}}
    got = client.get("/api/calls").json()
    assert got["error"] == "missing a permission"
    assert (got["voicemails"][0]["durationSec"], got["voicemails"][0]["unread"]) == (12, True)
    del client.headers["X-Admin-Token"]
    assert client.get("/api/calls").status_code == 401


def test_audio_never_leaves_ringcentral(client, live):
    live.replies = {("GET", "/recording/8"): {"contentUri": "https://evil.example/ringcentral.com"}}
    assert client.get("/api/calls/audio/recording/8").status_code == 404
    assert client.get("/api/calls/audio/recording/..%2f8").status_code == 404


def test_manual_log_works_without_ringcentral(client):
    r = client.post("/api/calls/log", json={"to": "512-555-0172", "outcome": "no_answer", "notes": "try later"}).json()
    assert any(c["id"] == r["call"]["id"] and c["outcome"] == "no_answer" for c in client.get("/api/calls").json()["calls"])
    assert client.post("/api/calls/log", json={"to": ""}).status_code == 400


def test_browser_call_is_checked_and_recorded_but_not_rung(client, live):
    r = client.post("/api/calls", json={"to": "512-555-0171", "browser": True}).json()
    assert r["ok"] and live.sent == []
    assert client.post("/api/calls", json={"to": "*813", "browser": True}).json()["ok"]
    assert client.post("/api/calls", json={"to": "*813", "from": "512-555-0100"}).json()["reason"] == "bad_number"
    assert client.post("/api/calls", json={"to": "911", "browser": True}).json()["reason"] == "bad_number"


def test_answered_browser_call_appears_once(client, live):
    live.replies = {("GET", "/call-log"): {"records": [{"id": "z", "direction": "Inbound", "from": {"phoneNumber": "+15125550173"}, "startTime": "2026-01-05T15:00:00Z", "duration": 61, "result": "Accepted"}]}}
    client.post("/api/calls/log", json={"to": "+15125550173", "direction": "inbound", "browser": True, "startedAt": "2026-01-05T15:00:09Z", "outcome": "connected", "notes": "hired?"})
    mine = [c for c in client.get("/api/calls").json()["calls"] if c["number"] == "+15125550173"]
    assert [(c["id"], c["notes"], c["durationSec"], c["direction"]) for c in mine] == [("rc-z", "hired?", 61, "inbound")]


def test_browser_phone_sign_in(client, live, monkeypatch):
    live.replies = {("POST", "/sip-provision"): {"sipInfo": [{"username": "u", "domain": "d"}]}}
    ask = lambda **b: client.post("/api/calls/browser-phone", json=b)  # noqa: E731
    assert ask().json()["sipInfo"]["username"] == "u" and ask().headers["cache-control"] == "no-store"
    assert len(live.sent) == 1
    ask(fresh=True)
    assert len(live.sent) == 2
    del client.headers["X-Admin-Token"]
    assert ask().status_code == 401
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "")
    assert ask().json()["ok"] is False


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
