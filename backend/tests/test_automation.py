"""Automations: the right thing, for the right person, exactly once."""
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, update

from app import accounts, automation, config, messaging
from app.db import Base, async_session
from app.main import app
from app.models import AutomationRun


def iso(days=0.0):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat().replace("+00:00", "Z")


@pytest.fixture(scope="module")
def client():
    eng = create_engine(config.DATABASE_URL.replace("+aiosqlite", ""))
    Base.metadata.create_all(eng)

    def wipe():
        with eng.begin() as c:
            for t in ("users", "auth_sessions", "ws_items", "automation_rules", "automation_runs"):
                c.exec_driver_sql(f"DELETE FROM {t}")
        accounts._has_users = False
    wipe()
    with TestClient(app) as c:
        assert c.post("/api/auth/setup", json={"name": "Olga Owner", "email": "o@x.io", "password": "correct horse battery", "company": "Grand One"}).status_code == 200
        yield c
    wipe()
    eng.dispose()


@pytest.fixture(autouse=True)
def outbox(monkeypatch, client):
    sent = []

    async def sms(to, body):
        sent.append((to, body))
        return {"sent": True}

    async def mail(to, subject, html, text=None, reply_to=None):
        sent.append((to, subject, text))
        return {"sent": True}
    monkeypatch.setattr(messaging, "deliver_sms", sms)
    monkeypatch.setattr(messaging, "deliver_email", mail)
    monkeypatch.setattr(automation, "TEXT_HOURS", (0, 24))
    for r in client.get("/api/automations").json()["rules"]:
        client.delete(f"/api/automations/{r['id']}")
    return sent


def rule(client, when, *actions, rid="r1", **kw):
    r = client.put(f"/api/automations/{rid}", json={"name": "Rule " + rid, "when": when, "actions": list(actions), **kw})
    assert r.status_code == 200, r.text
    return r.json()


def put(client, collection, iid, data):
    items = {(i["c"], i["id"]): i for i in client.get("/api/workspace/changes").json()["items"]}
    r = client.post("/api/workspace/push", json={"items": [{"c": collection, "id": iid, "base": items.get((collection, iid), {}).get("rev", 0), "data": data}]}).json()["results"][0]
    assert not r.get("conflict"), r


def get(client, collection, iid):
    return next((i["data"] for i in client.get("/api/workspace/changes").json()["items"] if (i["c"], i["id"]) == (collection, iid)), None)


def items(client, collection):
    return [i["data"] for i in client.get("/api/workspace/changes").json()["items"] if i["c"] == collection and i["data"]]


def lead(iid, stage="New lead", since=0.0, **kw):
    return {"id": iid, "name": f"Bo {iid}", "phone": "+15125550" + str(100 + sum(map(ord, iid)) % 800), "email": f"{iid}@x.io", "stageName": stage, "stageSince": iso(since), "createdAt": iso(since),
            "ownerId": "OO", "consent": {"status": "in", "doNotContact": False}, "activities": [], **kw}


def run(client, later=True):
    """Everything that is waiting becomes due now."""
    async def go():
        if later:
            async with async_session() as s:
                await s.execute(update(AutomationRun).where(AutomationRun.status == "waiting").values(due=time.time() - 1))
                await s.commit()
        automation._scanned = 0.0
        await automation.tick()
    client.portal.call(go)


def runs(client, iid):
    return [(r["do"], r["status"], r["detail"]) for r in client.get("/api/automations").json()["runs"] if r["record"] == iid]


ENTER = {"type": "enter", "pipe": "leads", "stage": "Qualified"}
TEXT = {"do": "text", "body": "Hi {first}, {recruiter} from {company} here."}
TASK = {"do": "task", "title": "Call {name}", "assignee": "owner", "days": 1, "priority": "high"}


def test_moving_a_card_creates_a_task_and_texts_once(client, outbox):
    rule(client, ENTER, TASK, TEXT)
    put(client, "recruit.leads", "a1", lead("a1"))
    assert runs(client, "a1") == []
    moved = lead("a1", "Qualified")
    put(client, "recruit.leads", "a1", moved)
    run(client, later=False)
    assert not outbox  # held back so Undo still works
    run(client)
    run(client)
    assert outbox == [(moved["phone"], "Hi Bo, Olga from Grand One here.")]
    task = next(t for t in items(client, "tasks.items") if t["recordId"] == "a1")
    assert (task["title"], task["assignee"], task["priority"], task["recordKind"]) == ("Call Bo a1", "OO", "high", "lead")
    assert {a["title"] for a in get(client, "recruit.leads", "a1")["activities"]} == {"Task created: Call Bo a1", "Text sent automatically"}
    put(client, "recruit.leads", "a1", {**get(client, "recruit.leads", "a1"), "location": "Waco"})  # an ordinary edit is not a move
    run(client)
    assert len(outbox) == 1


def test_undo_cancels_it(client, outbox):
    rule(client, ENTER, TEXT)
    first = lead("b1")
    put(client, "recruit.leads", "b1", first)
    put(client, "recruit.leads", "b1", lead("b1", "Qualified"))
    put(client, "recruit.leads", "b1", first)
    run(client)
    assert not outbox and runs(client, "b1") == [("text", "skipped", "Moved on before it ran")]


@pytest.mark.parametrize("change,why", [
    ({"consent": {"status": "out", "doNotContact": True}}, "Marked Do-Not-Contact"),
    ({"consent": {"status": "not_asked"}}, "No consent to text is recorded for this lead"),
    ({"review": True}, "New lead: a person has to review it first"),
])
def test_never_texts_someone_it_should_not(client, outbox, change, why):
    rule(client, ENTER, TEXT)
    iid = "c" + str(len(why))
    put(client, "recruit.leads", iid, lead(iid, "Qualified", **change))
    run(client)
    assert not outbox and runs(client, iid) == [("text", "skipped", why)]


def test_texts_wait_for_the_morning(client, outbox, monkeypatch):
    rule(client, ENTER, TEXT)
    put(client, "recruit.leads", "d1", lead("d1", "Qualified"))
    closed = (datetime.now(ZoneInfo("America/Chicago")).hour + 1) % 24
    monkeypatch.setattr(automation, "TEXT_HOURS", (closed, closed))
    run(client)
    assert not outbox and runs(client, "d1")[0][1] == "waiting"


def test_imports_and_old_moves_do_not_fire(client, outbox):
    rule(client, ENTER, TEXT)
    put(client, "recruit.leads", "e1", lead("e1", "Qualified", since=-3))
    put(client, "recruit.leads", "e2", lead("e2", "Qualified", example=True))
    run(client)
    assert not outbox and not runs(client, "e1") and not runs(client, "e2")


def test_time_rules_respect_who_already_matches(client):
    put(client, "recruit.leads", "f1", lead("f1", "Contacted", since=-5))
    when = {"type": "stuck", "pipe": "leads", "stage": "Contacted", "days": 3}
    body = {"name": "x", "when": when, "actions": [TASK]}
    assert client.post("/api/automations/preview", json=body).json() == {"count": 1, "names": ["Bo f1"]}
    rule(client, when, TASK, rid="new")
    run(client)
    assert not runs(client, "f1")
    rule(client, when, TASK, rid="all", existing=True)
    run(client)
    run(client)
    assert [r[:2] for r in runs(client, "f1")] == [("task", "done")]


def test_expiring_papers(client):
    rule(client, {"type": "expiring", "pipe": "active", "doc": "CDL", "days": 30}, TASK, existing=True)
    docs = [{"name": "CDL", "exp": iso(10)}, {"name": "Medical Card", "exp": iso(10)}]
    put(client, "hire.drivers", "g1", {"id": "g1", "name": "Di Driver", "lifecycle": "active", "activeStage": "Active", "activeSince": iso(-90), "ownerName": "Olga Owner", "documents": docs, "activities": []})
    run(client)
    assert [r[:2] for r in runs(client, "g1")] == [("task", "done")]
    task = next(t for t in items(client, "tasks.items") if t["recordId"] == "g1")
    assert task["description"].startswith("CDL expires") and task["recordKind"] == "driver"


def test_new_leads_are_shared_out(client):
    async def add():
        for n in ("Ann Abel", "Bob Bell"):
            u = await accounts.create_user(n.split()[0].lower() + "@x.io", n, "recruiter", "correct horse battery")
            await accounts.update_user(u.id, status="active")
    client.portal.call(add)
    rule(client, {"type": "created", "pipe": "leads"}, {"do": "assign", "to": "turn"})
    for i in ("h1", "h2"):
        put(client, "recruit.leads", i, lead(i, ownerId="", review=True))
        run(client, later=False)
    assert {get(client, "recruit.leads", i)["ownerId"] for i in ("h1", "h2")} == {"AA", "BB"}
    put(client, "recruit.leads", "h3", lead("h3", ownerId="OO"))
    run(client)
    assert get(client, "recruit.leads", "h3")["ownerId"] == "OO"


def test_documents_go_to_one_browser(client):
    rule(client, ENTER, {"do": "sign", "template": "t1", "templateName": "Offer"})
    put(client, "recruit.leads", "i1", lead("i1", "Qualified"))
    assert client.post("/api/automations/jobs/next").json() == {"job": None}
    run(client)
    job = client.post("/api/automations/jobs/next").json()["job"]
    assert (job["record"], job["kind"], job["template"]) == ("i1", "lead", "t1")
    assert client.post("/api/automations/jobs/next").json() == {"job": None}
    client.post(f"/api/automations/jobs/{job['id']}", json={"ok": False, "detail": "Pay rate is blank"})
    assert runs(client, "i1") == [("sign", "failed", "Pay rate is blank")]
    assert client.post(f"/api/automations/runs/{job['id']}/retry").status_code == 200
    assert client.post(f"/api/automations/runs/{job['id']}/retry").status_code == 409


def test_failure_is_shown_and_not_repeated(client, monkeypatch):
    async def down(to, body):
        return {"sent": False, "reason": "Texting is not connected"}
    monkeypatch.setattr(messaging, "deliver_sms", down)
    rule(client, ENTER, TEXT)
    put(client, "recruit.leads", "j1", lead("j1", "Qualified"))
    run(client)
    run(client)
    assert runs(client, "j1") == [("text", "failed", "Texting is not connected")]


def test_switching_off_stops_what_is_waiting(client, outbox):
    rule(client, ENTER, TEXT)
    put(client, "recruit.leads", "k1", lead("k1", "Qualified"))
    rule(client, ENTER, TEXT, enabled=False)
    run(client)
    assert not outbox and runs(client, "k1")[0][1] == "skipped"


@pytest.mark.parametrize("bad,why", [
    ({"when": {"type": "enter", "pipe": "leads"}, "actions": [TASK]}, "Choose a stage"),
    ({"when": ENTER, "actions": []}, "Add at least one thing to do"),
    ({"when": ENTER, "actions": [{"do": "text", "body": "Hi {ssn}"}]}, "{ssn} is not something we can fill in"),
    ({"when": {**ENTER, "type": "stuck", "days": 0}, "actions": [TASK]}, "Days must be between 1 and 365"),
])
def test_bad_rules_are_explained(client, bad, why):
    r = client.put("/api/automations/bad", json=bad)
    assert (r.status_code, r.json()["error"]) == (400, why)


def test_only_managers_change_rules(client):
    from fastapi.testclient import TestClient as TC
    rule(client, ENTER, TASK)
    c = TC(app)
    assert c.get("/api/automations").status_code == 401
    assert c.post("/api/auth/login", json={"email": "ann@x.io", "password": "correct horse battery"}).status_code == 200
    assert c.get("/api/automations").status_code == 200
    assert c.put("/api/automations/r1", json={"when": ENTER, "actions": [TASK]}).status_code == 403
    assert c.delete("/api/automations/r1").status_code == 403


def test_signed_and_declined_documents(client):
    from app import workspace as ws

    async def save(status):
        async with ws.LOCK, async_session() as s:
            await ws.hold(s)
            await ws.write(s, "esign.envelopes", "env9", {"id": "env9", "title": "Offer", "status": status, "leadId": "a1", "server": True, "sentAt": iso(-3)}, "System")
            await s.commit()
    rule(client, {"type": "declined"}, TASK)
    client.portal.call(save, "sent")
    client.portal.call(save, "declined")
    run(client)
    assert [r[:2] for r in runs(client, "env9")] == [("task", "done")]


def test_monday_email(client, outbox, monkeypatch):
    from app import weekly
    assert client.put("/api/reports/weekly", json={"enabled": True, "to": ["ZZ"]}).status_code == 400
    assert client.put("/api/reports/weekly", json={"enabled": True, "to": ["OO"], "tz": "America/Chicago"}).status_code == 200
    monkeypatch.setattr(config, "email_enabled", lambda: True)
    monday = datetime(2020, 12, 21, 8, tzinfo=ZoneInfo("America/Chicago"))
    put(client, "recruit.leads", "w1", {**lead("w1"), "createdAt": "2020-12-16T15:00:00Z"})
    assert client.portal.call(weekly.tick, monday - timedelta(days=1)) is False
    assert client.portal.call(weekly.tick, monday) is True
    assert client.portal.call(weekly.tick, monday) is False
    assert len(outbox) == 1 and outbox[0][0] == "o@x.io"
    assert "Dec 14 to Dec 20" in outbox[0][2] and "New leads: 1 (1 more than the week before)" in outbox[0][2]
