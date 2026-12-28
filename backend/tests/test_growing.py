"""Tasks, messages, calls and documents pile up for years: a browser starts with what matters now."""
import asyncio
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app import turns
from app import workspace as ws
from app.db import async_session
from app.esign import service
from app.main import app
from app.models import WsItem
from tests.conftest import as_home, everything, wipe

T, M, E = "tasks.items", "comms.messages", "esign.envelopes"


@pytest.fixture(scope="module")
def c():
    wipe("records", "people")
    with TestClient(app) as c:
        assert c.post("/api/auth/setup", json={"name": "Olga Owner", "email": "o@x.io", "password": "correct horse battery"}).status_code == 200
        push(c, T, [{"id": f"t{i}", "title": f"Task {i}", "related": "Bo Driver", "recordId": "d1", "status": "complete" if i < 5 else "todo"} for i in range(8)])
        push(c, M, [{"id": f"m{i}", "contactId": "d1" if i % 2 else "d2", "direction": "inbound", "read": i != 1, "body": f"hi {i}"} for i in range(6)])
        push(c, E, [{"id": "e1", "title": "Lease 2019", "status": "completed", "driverId": "d1", "recipients": [{"name": "Zo Signer"}]}])
        push(c, "pipes.config", [{"id": "leads", "x": 1}])
        c.portal.call(as_home(age), 200)  # everything so far happened long ago
        push(c, T, [{"id": "new", "title": "Fresh", "status": "complete"}])
        yield c
    wipe("records", "people")


async def age(days):
    async with async_session() as s:
        await s.execute(update(WsItem).values(changed=WsItem.changed - days * 86400), execution_options={"synchronize_session": False})
        await s.commit()


def push(c, col, items):
    r = c.post("/api/workspace/push", json={"items": [{"c": col, "id": d["id"], "data": d} for d in items]})
    assert r.status_code == 200, r.text


def ids(items, col):
    return {i["id"] for i in items if i["c"] == col}


def test_the_start_has_what_is_open_and_what_is_recent(c):
    got = everything(c)
    assert ids(got, T) == {"t5", "t6", "t7", "new"} and ids(got, M) == {"m1"} and ids(got, E) == set() and ids(got, "pipes.config") == {"leads"}


def test_a_busy_company_starts_with_the_newest_and_is_told(c, monkeypatch):
    monkeypatch.setattr(ws, "MOST", 2)
    since, cut, seen = "0", [], []
    while True:
        r = c.get("/api/workspace/changes", params={"since": since}).json()
        seen += r["items"]
        cut = r.get("cutOff", cut)
        since = r["rev"]
        if not r["more"]:
            break
    assert len(ids(seen, T) - {"new"}) == 2 and cut == [T]


def test_older_ones_page_by_page_and_by_search(c):
    first = c.post("/api/workspace/older", json={"c": T}).json()
    assert ids(first["items"], T) == {"new", "t0", "t1", "t2", "t3", "t4"} and not first["more"]
    assert ids(c.post("/api/workspace/older", json={"c": E, "q": "zo lease"}).json()["items"], E) == {"e1"}
    assert c.post("/api/workspace/older", json={"c": "hire.drivers"}).status_code == 400


def test_everything_about_one_person(c):
    got = c.post("/api/workspace/about", json={"ids": ["d1"]}).json()["items"]
    assert ids(got, M) == {"m1", "m3", "m5"} and ids(got, E) == {"e1"} and len(ids(got, T)) == 8


def test_what_happened_is_never_deleted(c):
    r = c.post("/api/workspace/push", json={"items": [{"c": M, "id": "m3", "base": 1, "data": None}]})
    assert r.status_code == 200 and "conflict" not in r.json()["results"][0]
    assert "m3" in ids(c.post("/api/workspace/about", json={"ids": ["d1"]}).json()["items"], M)


def test_a_job_runs_in_one_place(c):
    async def go():
        seen = []

        async def job():
            async with turns.mine("x") as ok:
                seen.append(ok)
                await asyncio.sleep(0.05)
        await asyncio.gather(job(), job(), job())
        async with turns.mine("x") as again:
            seen.append(again)
        return seen
    assert sorted(c.portal.call(go)) == [False, False, True, True]


def test_when_an_envelope_needs_attention():
    env = {"status": "sent", "sentAt": "2026-01-01T00:00:00Z", "expiresAt": "2026-03-01T00:00:00Z", "reminders": {"enabled": True, "everyDays": 2}, "remindersSent": 0, "maxReminders": 3}
    day = service.people.ts
    assert service.when_next(env) == day("2026-01-03T00:00:00Z")
    assert service.when_next({**env, "remindersSent": 3}) == day("2026-03-01T00:00:00Z")
    assert service.when_next({**env, "status": "completed"}) == 0 < time.time()
