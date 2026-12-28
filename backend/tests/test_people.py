"""Questions about leads and drivers that the database answers for large companies."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import wipe

L, D = "recruit.leads", "hire.drivers"
TABLES = ("records", "people", "papers", "applications", "lead_sources")  # waiting applications return to the board at every start


def iso(days=0.0):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat().replace("+00:00", "Z")


@pytest.fixture(scope="module")
def c():
    wipe(*TABLES)
    with TestClient(app) as c:
        assert c.post("/api/auth/setup", json={"name": "Olga Owner", "email": "o@x.io", "password": "correct horse battery"}).status_code == 200
        items = [{"c": L, "id": f"l{i}", "data": {"id": f"l{i}", "name": f"Lead {i:02}", "phone": f"(512) 555-01{i:02}", "source": "meta" if i % 2 else "indeed", "ownerId": "OO" if i < 5 else "",
                  "stageName": "New lead" if i < 20 else "Contacted", "stageSince": iso(-i - 1), "createdAt": iso(-i - 1), "activities": [],
                  "nextAction": {"title": "Call", "due": iso(-2), "status": "open"} if i < 3 else None}, "x": {"quality": "high" if i < 4 else "low"}} for i in range(30)]
        items[29]["data"].update(name="Maria O'Neil_50%", archived=True)
        items.append({"c": L, "id": "fresh", "data": {"id": "fresh", "name": "Just Came", "stageName": "New lead", "stageSince": iso(), "createdAt": iso(), "activities": []}})
        items.append({"c": D, "id": "d1", "data": {"id": "d1", "name": "Di Driver", "lifecycle": "active", "activeStage": "Active", "ownerName": "Olga Owner", "source": "meta", "appliedAt": iso(-9), "hireDate": iso(-3), "activities": [],
                      "documents": [{"key": "cdl", "name": "CDL Front", "status": "collected", "required": True, "exp": iso(-1)}, {"key": "med", "name": "Medical Card", "status": "collected", "exp": iso(10)},
                                    {"key": "mvr", "name": "MVR", "status": "missing", "required": True}, {"key": "w9", "name": "W-9", "status": "pending", "required": True}]}})
        assert c.post("/api/workspace/push", json={"items": items}).status_code == 200
        yield c
    wipe(*TABLES)


def ask(c, path, **b):
    r = c.post("/api/people/" + path, json=b)
    assert r.status_code == 200, r.text
    return r.json()


def test_board_shows_the_top_of_each_column_and_pages(c):
    b = ask(c, "board", f={"pipe": "leads"}, stages=["New lead", "Contacted", "Empty"], per=5)
    new = b["columns"]["New lead"]
    assert (new["count"], b["columns"]["Contacted"]["count"], b["columns"]["Empty"]["count"]) == (21, 9, 0)
    assert new["ids"] == ["fresh", "l19", "l18", "l17", "l16"]
    seen = list(new["ids"])
    for skip in (5, 10, 15, 20):
        seen += ask(c, "board", f={"pipe": "leads"}, stages=["New lead"], per=5, skip=skip)["columns"]["New lead"]["ids"]
    assert len(seen) == len(set(seen)) == 21


def test_filters_and_counts(c):
    assert ask(c, "counts", f={"pipe": "leads", "mine": True})["total"] == 5
    n = ask(c, "counts", f={"pipe": "leads"}, late={"Contacted": 25})
    assert (n["overdue"], n["noNext"], n["late"]) == (3, 27, 4)
    assert ask(c, "find", f={"pipe": "leads", "quality": "high", "source": "meta"})["total"] == 2
    assert c.get("/api/people/pipes").json()["active"] == {"Active": 1}
    assert c.post("/api/people/counts", json={"f": {"late": 3}}).status_code == 400


@pytest.mark.parametrize("q,want", [("lead 07", ["l7"]), ("512-555-0107", ["l7"]), ("+1 512 555 0107", ["l7"]), ("0107", ["l7"]), ("%", []), ("driver di", ["d1"])])
def test_search(c, q, want):
    assert [i["id"] for i in ask(c, "find", f={"q": q})["items"]] == want


def test_archived_people_are_found_only_when_asked(c):
    assert ask(c, "find", f={"q": "o'neil_50%"})["items"] == []
    assert [i["id"] for i in ask(c, "find", f={"q": "o'neil_50%", "archived": True})["items"]] == ["l29"]


def test_open_one_and_who_is_the_same(c):
    assert c.get(f"/api/people/{L}/l7").json()["data"]["name"] == "Lead 07"
    assert c.get(f"/api/people/{L}/nobody").status_code == 404 and c.get("/api/people/tasks.items/l7").status_code == 404
    assert [i["id"] for i in ask(c, "same", phone="+15125550107")["items"]] == ["l7"] and ask(c, "same")["items"] == []
    assert {i["id"] for i in ask(c, "get", ids=["l1", "d1", "zz"])["items"]} == {"l1", "d1"}


def test_papers(c):
    p = ask(c, "papers", f={"show": "missing"})
    assert [x["name"] for x in p["items"]] == ["CDL Front", "MVR"] and p["total"] == 2
    assert {k: p["stats"][k] for k in ("all", "missing", "exp30", "approval", "expcdl")} == {"all": 4, "missing": 2, "exp30": 1, "approval": 1, "expcdl": 1}


def test_report(c):
    now = datetime.now(timezone.utc).timestamp()
    r = c.post("/api/people/report", json={"from": now - 10.5 * 86400, "to": now + 60}).json()
    assert r["totals"] == {"leads": 11, "applications": 1, "hires": 1} and r["sources"]["meta"]["hires"] == 1 and r["recruiters"]["OO"]["leads"] == 5


def test_poll_tells_only_about_people_the_browser_holds(c):
    first = {"rev": "0", "more": True}
    while first["more"]:
        first = c.post("/api/workspace/poll", json={"since": first["rev"], "have": {f"{L}|l1": 1, f"{L}|l2": 1}}).json()
        assert first["people"] == [] and not [i for i in first["items"] if i["c"] in (L, D)]
    d = c.get(f"/api/people/{L}/l1").json()
    c.post("/api/workspace/push", json={"items": [{"c": L, "id": "l1", "base": d["rev"], "data": {**d["data"], "lane": "OTR"}}, {"c": L, "id": "l9", "base": 1, "data": {"id": "l9", "name": "x"}}]})
    again = c.post("/api/workspace/poll", json={"since": first["rev"], "have": {f"{L}|l1": 1, f"{L}|l2": 1}}).json()
    assert [(i["id"], i["rev"]) for i in again["people"]] == [("l1", 2)]
    assert c.get("/api/people/size").json()["whole"] is True


def test_slow_totals_are_shared_but_never_between_companies(c, monkeypatch):
    import asyncio

    from app import people, tenancy
    monkeypatch.setattr(people, "SLOW", 0)
    asked = []

    async def go():
        async def ask():
            asked.append(tenancy.current())
            await asyncio.sleep(0.01)
            return tenancy.current()

        async def of(org):
            with tenancy.acting_as(org):
                return await people.shared("t", [1], ask)
        first = await asyncio.gather(*(of(o) for o in ("a", "b", "a", "b")))
        return first, await of("a")
    assert c.portal.call(go) == (["a", "b", "a", "b"], "a") and sorted(asked) == ["a", "b"]
