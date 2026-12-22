"""Leads that arrive on the server reach the shared board; RingCentral on the server."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from app import accounts, board, config, messaging, ringcentral
from app.calls import from_log, phase_of, stopped_numbers, us_number
from app.main import app
from app.ringcentral import RingCentralError
from app.routers import calls as calls_router
from tests.test_workspace_esign import schema  # noqa: F401  (removes accounts afterwards)

PW = "correct horse battery"


@pytest.fixture(scope="module")
def staff(schema):  # noqa: F811
    accounts._has_users = False
    with TestClient(app) as c:
        r = c.post("/api/auth/setup", json={"organization": "Acme", "name": "Olga", "email": "olga@board.io", "password": PW})
        assert r.status_code == 200, r.text
        yield c
    from sqlalchemy import create_engine
    eng = create_engine(config.DATABASE_URL.replace("+aiosqlite", ""))
    with eng.begin() as db:  # later suites start from an empty board
        db.exec_driver_sql("DELETE FROM ws_items")
    eng.dispose()


def cards(c):
    out, since = {}, 0
    while True:
        d = c.get(f"/api/workspace/changes?since={since}").json()
        for i in d["items"]:
            if i["c"] in ("recruit.leads", "comms.messages", "hire.drivers"):
                out[(i["c"], i["id"])] = i
        since = d["rev"]
        if not d["more"]:
            return out


def lead_of(c, phone):
    return next((i["data"] for (col, _), i in cards(c).items() if col == "recruit.leads" and i["data"] and i["data"]["phone"][-4:] == phone[-4:]), None)


@pytest.fixture(autouse=True)
def secret(monkeypatch):
    monkeypatch.setenv("LEAD_WEBHOOK_SECRET", "s3cret")


def send(c, lead, source="generic", **h):
    return c.post(f"/api/leads/intake/{source}", json=lead, headers={"X-QuickHire-Secret": "s3cret", **h})


def test_a_lead_lands_on_the_board_with_only_what_it_said(staff):
    r = send(staff, {"full_name": "Wanda Roads", "phone": "512-555-7001", "email": "w@x.io", "cdl_class": "CDL Class A", "years_of_experience": "4 years", "city": "Austin", "state": "TX", "campaign": "OTR Q1"})
    assert r.json()["created"] == 1
    d = lead_of(staff, "7001")
    assert (d["stageName"], d["licenseType"], d["experienceYears"], d["location"], d["ownerId"], d["source"]) == ("New lead", "Class A", 4, "Austin, TX", "", "generic")
    assert "OTR Q1" in d["activities"][0]["detail"] and d["consent"]["status"] == "not_asked"
    send(staff, {"full_name": "Quiet Quinn", "phone": "512-555-7002"})
    d = lead_of(staff, "7002")
    assert (d["licenseType"], d["experienceYears"], d["location"]) == ("", None, "")


def test_applying_again_updates_the_same_card(staff):
    send(staff, {"full_name": "Wanda R", "phone": "+1 (512) 555-7001", "email": "other@x.io"})
    mine = [i for (c, _), i in cards(staff).items() if c == "recruit.leads" and i["data"]["phone"][-4:] == "7001"]
    assert len(mine) == 1 and len(mine[0]["data"]["activities"]) == 2 and "Applied again" in mine[0]["data"]["nextAction"]["title"]


def test_someone_already_hired_gets_a_note_not_a_new_lead(staff):
    staff.post("/api/workspace/push", json={"items": [{"c": "hire.drivers", "id": "d1", "base": 0, "data": {"id": "d1", "name": "Hank", "phone": "(512) 555-7003", "activities": []}}]})
    send(staff, {"full_name": "Hank", "phone": "5125557003"})
    assert lead_of(staff, "7003") is None and cards(staff)[("hire.drivers", "d1")]["data"]["activities"]


def test_unsigned_leads_are_refused_once_there_are_accounts(staff, monkeypatch):
    assert staff.post("/api/leads/intake/generic", json={"full_name": "Spam", "phone": "5125557099"}).status_code == 401
    monkeypatch.delenv("LEAD_WEBHOOK_SECRET")
    r = staff.post("/api/leads/intake/generic", json={"full_name": "Spam", "phone": "5125557099"})
    assert r.status_code == 401 and "LEAD_WEBHOOK_SECRET" in r.text and lead_of(staff, "7099") is None


def test_dismiss_and_do_not_contact(staff, monkeypatch):
    sent = []

    async def link(c, *a, **k):
        sent.append(c["id"])
        return {"link": "x", "email": {"sent": True}, "sms": {"sent": False}, "anySuccess": True}
    monkeypatch.setattr("app.routers.leads.dispatch_link", link)
    d = lead_of(staff, "7001")
    assert staff.post(f"/api/leads/{d['intakeId']}/convert", json={}).status_code == 200 and sent == [d["intakeId"]]
    assert lead_of(staff, "7001")["activities"][0]["title"] == "Application link sent"
    row = next(i for (c, _), i in cards(staff).items() if c == "recruit.leads" and i["data"]["phone"][-4:] == "7002")
    row["data"]["consent"]["doNotContact"] = True
    staff.post("/api/workspace/push", json={"items": [{"c": "recruit.leads", "id": row["id"], "base": row["rev"], "data": row["data"]}]})
    assert staff.post(f"/api/leads/{row['data']['intakeId']}/convert", json={}).status_code == 409 and len(sent) == 1
    assert staff.post(f"/api/leads/{d['intakeId']}/dismiss", json={"reason": "Duplicate"}).status_code == 200
    assert lead_of(staff, "7001")["archived"] is True


def test_backfill_runs_once(staff):
    from app import workspace as ws
    from app.db import async_session
    from app.models import WsItem
    from app.store import kv_delete

    async def go():
        async with ws.LOCK, async_session() as s:
            row = next(r for r in (await s.execute(board.select(WsItem).where(WsItem.collection == "recruit.leads"))).scalars() if r.data["phone"][-4:] == "7002")
            await s.delete(row)
            await s.commit()
        await kv_delete("leads_on_board")
        return await board.backfill(), await board.backfill()
    first, again = asyncio.run(go())
    assert first >= 1 and again == 0 and lead_of(staff, "7002")


# ── RingCentral ──────────────────────────────────────────────────────────────
@pytest.fixture
def rc(monkeypatch):
    replies, sent = {}, []

    async def api(method, path, **kw):
        sent.append((method, path.split("/extension/~")[-1], kw.get("json"), (kw.get("params") or {}).get("messageType")))
        for (m, part), reply in replies.items():
            if m == method and part in path and (not isinstance(reply, dict) or reply.get("_type") in (None, (kw.get("params") or {}).get("messageType"))):
                if isinstance(reply, Exception):
                    raise reply
                return reply
        return {}
    monkeypatch.setattr(ringcentral, "is_configured", lambda: True)
    monkeypatch.setattr(ringcentral, "_api", api)
    calls_router._cache.update(at=0.0, calls=[], voicemails=[], error="")
    return replies, sent


@pytest.mark.parametrize("raw,want", [("(512) 555-0171", "+15125550171"), ("+1 512 555 0171", "+15125550171"), ("+44 20 7946 0958", None), ("900-555-0171", None), ("911", None), (None, None)])
def test_only_ordinary_us_numbers(raw, want):
    assert us_number(raw) == want


@pytest.mark.parametrize("me,them,call,phase", [
    ("InProgress", "InProgress", "InProgress", "ringing_me"), ("Success", "InProgress", "InProgress", "ringing_them"),
    ("Success", "Success", "Success", "connected"), ("Finished", "Finished", "Success", "ended"), ("NoAnswer", "InProgress", "InProgress", "failed")])
def test_call_phases(me, them, call, phase):
    assert phase_of({"callerStatus": me, "calleeStatus": them, "callStatus": call})["phase"] == phase


def test_calls_need_a_sign_in(rc):
    with TestClient(app) as anon:
        assert anon.get("/api/calls").status_code == 401 and anon.post("/api/calls", json={"to": "5125550171", "from": "5125550100"}).status_code == 401
    assert not rc[1]


def test_ring_my_phone(staff, rc):
    replies, sent = rc
    replies[("POST", "/ring-out")] = {"id": 77, "status": {"callStatus": "InProgress", "callerStatus": "InProgress"}}
    r = staff.post("/api/calls", json={"to": "512-555-0171", "from": "512-555-0100"}).json()
    assert (r["ok"], r["id"], r["phase"]) == (True, "77", "ringing_me")
    replies[("GET", "/ring-out/77")] = RingCentralError("gone", 404)
    assert staff.get("/api/calls/ring/77").json()["phase"] == "ended"
    n = len(sent)
    assert "Do-Not-Contact" in _mark_dnc_and_call(staff) and len(sent) == n
    assert not staff.post("/api/calls", json={"to": "911", "from": "512-555-0100"}).json()["ok"]


def _mark_dnc_and_call(c):
    row = next(i for (col, _), i in cards(c).items() if col == "recruit.leads" and i["data"]["phone"][-4:] == "7002")
    row["data"]["consent"]["doNotContact"] = True
    c.post("/api/workspace/push", json={"items": [{"c": "recruit.leads", "id": row["id"], "base": row["rev"], "data": row["data"]}]})
    return c.post("/api/calls", json={"to": row["data"]["phone"], "from": "512-555-0100"}).json()["message"]


def test_history_replies_and_stop(staff, rc):
    replies, _ = rc
    replies[("GET", "/call-log")] = {"records": [{"id": "a", "direction": "Inbound", "from": {"phoneNumber": "+15125557001"}, "startTime": "2026-12-20T15:00:00Z", "duration": 0, "result": "Missed"}]}

    def text(i, n, body):
        return {"id": i, "direction": "Inbound", "from": {"phoneNumber": n}, "subject": body, "creationTime": f"2026-12-20T15:0{i}:00Z", "readStatus": "Unread"}
    replies[("GET", "/message-store")] = {"_type": "SMS", "records": [text(1, "+15125557001", "Yes, call me"), text(2, "+15125550000", "private"), text(3, "+15125557777", "STOP")]}
    d = staff.get("/api/calls").json()
    assert d["connected"] and d["calls"][0]["result"] == "missed" and d["voicemails"] == []
    inbox = [i["data"]["body"] for (c, _), i in cards(staff).items() if c == "comms.messages"]
    assert "Yes, call me" in inbox and "private" not in inbox
    calls_router._cache["at"] = 0.0
    staff.get("/api/calls")
    assert [i["data"]["body"] for (c, _), i in cards(staff).items() if c == "comms.messages"].count("Yes, call me") == 1
    assert asyncio.run(messaging.deliver_sms("+15125557777", "hi"))["reason"].startswith("Recipient has opted out")


def test_audio_only_comes_from_ringcentral(rc):
    with pytest.raises(RingCentralError):
        asyncio.run(ringcentral.fetch_audio("https://evil.example/ringcentral.com/x"))


def test_mapping():
    assert from_log({"id": 1, "direction": "Outbound", "to": {"phoneNumber": "+1"}, "result": "Voicemail", "startTime": "x"})["result"] == "voicemail"
    assert stopped_numbers([{"direction": "inbound", "text": "stop", "number": "1", "at": "2026-01-01T00:00:00Z"}, {"direction": "inbound", "text": "START", "number": "1", "at": "2026-01-02T00:00:00Z"}]) == set()
