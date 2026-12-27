"""Two companies on one server: neither may ever see, change or reach the other's data."""
import asyncio
import re

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import accounts, companies, connections, messaging, people, tenancy
from app import workspace as ws
from app.db import async_session, one
from app.main import app
from app.models import Company, Owned, Person, User, WsItem
from tests.conftest import as_home, wipe

PW = "correct horse battery"
TABLES = ("records", "people", "papers", "rules", "rule_runs", "company_settings", "files", "applications", "lead_sources", "carrier_profiles", "envelopes", "envelope_links", "text_optouts")
SECRET = "Zebra-Only-B"  # written all over company B; must never appear for company A


def visitor(c):
    """Another browser on the same running server."""
    v = TestClient(app)
    v.portal = c.portal
    return v


@pytest.fixture(scope="module")
def two():
    wipe(*TABLES)
    sent = []

    async def mail(to, subject, html, text=None, reply_to=None):
        sent.append((to, text or ""))
        return {"sent": True}
    real, messaging.deliver_email = messaging.deliver_email, mail
    with TestClient(app) as a:
        b = visitor(a)
        assert a.post("/api/auth/setup", json={"name": "Ann Alpha", "email": "ann@alpha.io", "password": PW, "company": "Alpha"}).status_code == 200
        r = a.post("/api/companies", json={"name": SECRET + " Inc", "email": "bob@beta.io", "ownerName": "Bob Beta"})
        assert r.status_code == 200, r.text
        token = re.search(r"/app/join/(\S+)", sent[-1][1])[1]
        assert b.get(f"/api/auth/link/{token}").json()["company"] == SECRET + " Inc"
        assert b.post(f"/api/auth/link/{token}", json={"name": "Bob Beta", "password": PW}).status_code == 200
        a.org, b.org = "home", r.json()["company"]["id"]
        yield a, b
    messaging.deliver_email = real
    wipe(*TABLES)


def save(c, col, iid, data, base=0):
    r = c.post("/api/workspace/push", json={"items": [{"c": col, "id": iid, "data": data, "base": base}]})
    assert r.status_code == 200, r.text
    return r.json()["results"][0]


def seen(c):
    return {(i["c"], i["id"]): i["data"] for i in c.get("/api/workspace/changes").json()["items"]}


def fill(b):
    """Company B uses every part of the product."""
    lead = {"id": "same-id", "name": SECRET, "phone": "(512) 555-0101", "email": "z@beta.io", "stageName": "Contacted", "createdAt": "2026-01-02T00:00:00Z", "activities": []}
    save(b, "recruit.leads", "same-id", lead)
    save(b, "hire.drivers", "same-drv", {"id": "same-drv", "name": SECRET, "lifecycle": "active", "activeStage": "Active", "documents": [{"key": "cdl", "name": "CDL", "exp": "2030-01-01"}], "activities": []})
    save(b, "tasks.items", "same-task", {"id": "same-task", "title": SECRET})
    assert b.put("/api/workspace/blobs/same-file", content=SECRET.encode(), headers={"content-type": "text/plain"}).status_code == 200
    rule = {"name": SECRET, "when": {"type": "created", "pipe": "leads"}, "actions": [{"do": "task", "title": SECRET, "assignee": "owner", "days": 1, "priority": "high"}]}
    assert b.put("/api/automations/same-rule", json=rule).status_code == 200
    assert b.post("/api/candidates", json={"name": SECRET, "email": "z@beta.io", "phone": "5125550101"}).status_code == 200
    assert b.post("/api/carriers", json={"name": SECRET, "email": "c@beta.io"}).status_code == 200


def test_every_page_of_one_company_is_silent_about_the_other(two):
    a, b = two
    fill(b)
    routes = sorted({r.path for r in app.routes if "GET" in (getattr(r, "methods", None) or ()) and r.path.startswith("/api/")})
    assert len(routes) > 40
    ids = [re.sub(r"\{\w+(:\w+)?\}", "same-id", p) for p in routes] + ["/api/workspace/blobs/same-file"]
    told = [p for p in ids if SECRET.lower() in a.get(p).text.lower() and not p.startswith("/api/companies")]
    assert told == []
    assert any(SECRET in b.get(p).text for p in ("/api/workspace/changes", "/api/automations"))
    assert a.get("/api/workspace/blobs/same-file").status_code == 404 and b.get("/api/workspace/blobs/same-file").text == SECRET


def test_the_same_id_in_two_companies_is_two_records(two):
    a, b = two
    r = save(a, "recruit.leads", "same-id", {"id": "same-id", "name": "Alpha lead", "stageName": "New lead", "activities": []})
    assert r["rev"] == 1 and not r.get("conflict")
    assert seen(a)["recruit.leads", "same-id"]["name"] == "Alpha lead" and seen(b)["recruit.leads", "same-id"]["name"] == SECRET
    save(a, "recruit.leads", "same-id", None, base=1)
    assert seen(b)["recruit.leads", "same-id"]["name"] == SECRET


def test_team_lists_and_roles_stay_inside_the_company(two):
    a, b = two
    bob = b.get("/api/auth/me").json()["user"]["id"]
    assert [u["name"] for u in a.get("/api/team").json()] == ["Ann Alpha"]
    assert a.patch(f"/api/team/{bob}", json={"role": "recruiter"}).status_code == 404
    assert a.post("/api/team/invite", json={"email": "bob@beta.io", "name": "Bob", "role": "recruiter"}).status_code == 409


def test_only_the_people_who_run_the_server_manage_companies(two):
    a, b = two
    assert a.get("/api/auth/me").json()["operator"] is True and b.get("/api/auth/me").json()["operator"] is False
    for call in (b.get("/api/companies"), b.post("/api/companies", json={"name": "x", "email": "x@x.io"}), b.patch(f"/api/companies/{a.org}", json={"name": "x"})):
        assert call.status_code == 403
    row = next(c for c in a.get("/api/companies").json() if c["id"] == b.org)
    assert (row["name"], row["people"]) == (SECRET + " Inc", 1) and set(row) == {"id", "name", "status", "createdAt", "people", "joined", "home"}


def test_a_suspended_company_is_locked_out_at_once_and_comes_back(two):
    a, b = two
    assert a.patch(f"/api/companies/{b.org}", json={"status": "suspended"}).status_code == 200
    assert b.get("/api/workspace/changes").status_code == 401
    assert visitor(a).post("/api/auth/login", json={"email": "bob@beta.io", "password": PW}).status_code == 403
    assert a.patch(f"/api/companies/{b.org}", json={"status": "active"}).status_code == 200
    assert b.get("/api/workspace/changes").status_code == 200
    assert a.patch(f"/api/companies/{a.org}", json={"status": "suspended"}).status_code == 400


def test_a_webhook_reaches_the_company_it_is_addressed_to(two, monkeypatch):
    a, b = two
    monkeypatch.setenv("SECRET_KEY", "a-long-enough-test-secret")
    monkeypatch.setenv("LEAD_WEBHOOK_SECRET", "alpha-secret")

    async def setup():
        await companies.change(b.org, connections=connections.seal({"LEAD_WEBHOOK_SECRET": "beta-secret"}))
        async with async_session() as s:
            return (await s.get(Company, b.org)).intake_key
    key = a.portal.call(setup)
    body = {"full_name": "Cy Caller", "email": "cy@x.io", "phone": "+15125550777"}
    assert a.post(f"/api/in/{key}/leads/generic", json=body, headers={"x-quickhire-secret": "alpha-secret"}).status_code == 401
    assert a.post("/api/in/nobody/leads/generic", json=body, headers={"x-quickhire-secret": "beta-secret"}).status_code == 404
    assert a.post(f"/api/in/{key}/leads/generic", json=body, headers={"x-quickhire-secret": "beta-secret"}).status_code == 200
    names = [{d.get("name") for (c, _), d in seen(x).items() if c == "recruit.leads" and d} for x in (a, b)]
    assert "Cy Caller" not in names[0] and "Cy Caller" in names[1]


def test_the_servers_own_keys_are_never_used_for_another_company(two, monkeypatch):
    _, b = two
    for name in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM", "RINGCENTRAL_CLIENT_ID", "RINGCENTRAL_CLIENT_SECRET", "RINGCENTRAL_JWT_TOKEN"):
        monkeypatch.setenv(name, "homes-own")
    with tenancy.acting_as(tenancy.HOME):
        assert messaging.can_text() and connections.has("twilio")
    with tenancy.acting_as(b.org):
        assert not messaging.can_text() and connections.get("TWILIO_AUTH_TOKEN") == ""


def test_company_data_cannot_be_read_without_choosing_a_company(two):
    a, _ = two

    async def careless():
        async with async_session() as s:
            await s.execute(select(WsItem))
    with pytest.raises(tenancy.NoCompany):
        a.portal.call(careless)


def test_every_table_with_company_data_is_guarded(two):
    """A new table that forgets the company would be readable by everyone."""
    from app.db import Base
    shared = {"companies", "platform", "auth_sessions"}
    guarded = {m.class_.__tablename__ for m in Base.registry.mappers if issubclass(m.class_, Owned)}
    assert set(Base.metadata.tables) - guarded == shared
    assert all("org_id" in Base.metadata.tables[t].c for t in guarded)


def test_counting_and_changing_in_bulk_stay_inside_too(two):
    a, b = two

    async def count(org):
        with tenancy.acting_as(org):
            async with async_session() as s:
                plain = (await s.execute(select(func.count()).select_from(Person))).scalar()
                inner = (await s.execute(select(func.count()).select_from(select(Person).subquery()))).scalar()
                users = (await s.execute(select(func.count()).select_from(User))).scalar()
                other = await one(s, Person, people.LEADS, "same-id")
                return plain, inner, users, other.data and other.data["name"]
    one_, two_ = a.portal.call(count, a.org), a.portal.call(count, b.org)
    assert one_[0] == one_[1] and two_[0] == two_[1] == 3 and one_[2] == two_[2] == 1
    assert two_[3] == SECRET

    async def rename():
        from sqlalchemy import update
        with tenancy.acting_as(a.org):
            async with async_session() as s:
                n = (await s.execute(update(Person).values(carrier="mine").execution_options(synchronize_session=False))).rowcount
                await s.commit()
                return n
    assert a.portal.call(rename) == one_[0]


def test_two_companies_at_the_same_time(two):
    """Requests that overlap keep their own company."""
    a, b = two

    async def many():
        async def look(org, n):
            with tenancy.acting_as(org):
                await asyncio.sleep(0.001 * (n % 3))
                return org, {i["id"] for i in (await ws.changes())["items"] if i["c"] == "tasks.items"}
        return await asyncio.gather(*(look(o, n) for n in range(20) for o in (a.org, b.org)))
    for org, ids in a.portal.call(many):
        assert ("same-task" in ids) == (org == b.org)


def test_signing_in_works_for_whichever_company(two):
    c = visitor(two[0])
    assert c.post("/api/auth/login", json={"email": "bob@beta.io", "password": PW}).json()["user"]["name"] == "Bob Beta"
    assert c.get("/api/auth/me").json()["company"] == SECRET + " Inc"
    assert visitor(c).get("/api/auth/me").json()["company"] == ""


def test_who_signs_the_emails(two, monkeypatch):
    from app import config
    _, b = two
    monkeypatch.setattr(config, "EMAIL_FROM", "Alpha <mail@server.io>")

    async def card(org):
        async with companies.working_for(org):
            return messaging._sender(), messaging.notify_email(), messaging.invite_text("Al", "L")
    sender, notify, text = b.portal.call(card, b.org)
    assert sender == f"{SECRET} Inc <mail@server.io>" and notify == "bob@beta.io"
    assert SECRET in text and "bob@beta.io" in text and config.SUPPORT_CONTACT not in text
    assert asyncio.run(as_home(accounts.has_users)())


def test_a_company_connects_its_own_accounts(two, monkeypatch):
    _, b = two
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "homes-own")
    keys = {"TWILIO_ACCOUNT_SID": "ACbeta", "TWILIO_AUTH_TOKEN": "beta-token-123", "TWILIO_FROM": "+12145550100"}
    monkeypatch.delenv("SECRET_KEY", raising=False)
    r = b.put("/api/connections/twilio", json=keys)
    assert r.status_code == 503 and "SECRET_KEY" in r.json()["error"]
    monkeypatch.setenv("SECRET_KEY", "a-long-enough-test-secret")
    assert b.put("/api/connections/twilio", json={"TWILIO_FROM": "+1"}).status_code == 400
    r = b.put("/api/connections/twilio", json=keys)
    assert r.status_code == 200, r.text
    twilio = r.json()["groups"]["twilio"]
    assert twilio["connected"] and twilio["fields"]["TWILIO_ACCOUNT_SID"]["value"] == "ACbeta"
    assert twilio["fields"]["TWILIO_AUTH_TOKEN"] == {"set": True, "value": ""} and "beta-token-123" not in r.text

    async def stored():
        async with async_session() as s:
            return (await s.get(Company, b.org)).connections
    assert "beta-token-123" not in b.portal.call(stored)
    # an empty field keeps its value; other connections stay
    assert b.put("/api/connections/twilio", json={"TWILIO_FROM": "+12145550199"}).json()["groups"]["twilio"]["fields"]["TWILIO_FROM"]["value"] == "+12145550199"

    # a signed text to this company's address arrives here and nowhere else
    import base64
    import hashlib
    import hmac
    path = "/api/in/" + r.json()["addresses"]["twilio"].split("/api/in/")[1]
    form = {"From": "+19725550142", "To": "+12145550199", "Body": "Hello Beta", "MessageSid": "SMB1"}
    raw = "http://testserver" + path + "".join(k + form[k] for k in sorted(form))
    sign = lambda key: base64.b64encode(hmac.new(key, raw.encode(), hashlib.sha1).digest()).decode()  # noqa: E731
    texts = lambda c: [d["body"] for (col, _), d in seen(c).items() if col == "comms.messages"]  # noqa: E731
    b.post(path, data=form, headers={"X-Twilio-Signature": sign(b"homes-own")})
    assert texts(b) == []
    b.post(path, data=form, headers={"X-Twilio-Signature": sign(b"beta-token-123")})
    assert texts(b) == ["Hello Beta"] and texts(two[0]) == []

    assert b.delete("/api/connections/twilio").json()["groups"]["twilio"]["connected"] is False
    monkeypatch.setenv("SECRET_KEY", "another-secret-entirely")
    assert b.get("/api/connections").status_code == 200


def test_recruiters_cannot_open_connections(two):
    _, b = two
    link = b.post("/api/team/invite", json={"email": "rec@beta.io", "name": "Rae Recruiter", "role": "recruiter"})
    assert link.status_code == 200, link.text

    async def join():
        async with companies.working_for(b.org):
            u = await accounts.by_email("rec@beta.io")
            await accounts.update_user(u.id, password_hash=accounts.hash_password(PW), status="active")
    b.portal.call(join)
    rec = visitor(b)
    assert rec.post("/api/auth/login", json={"email": "rec@beta.io", "password": PW}).status_code == 200
    assert rec.get("/api/connections").status_code == 403 and rec.get("/api/company").status_code == 200
    assert rec.patch("/api/company", json={"name": "Mine"}).status_code == 403


def test_two_people_saving_the_same_record(two):
    a, _ = two
    assert save(a, "tasks.items", "race", {"id": "race", "title": "one"})["rev"] == 1
    assert save(a, "tasks.items", "race", {"id": "race", "title": "two"}, base=1)["rev"] == 2
    late = save(a, "tasks.items", "race", {"id": "race", "title": "late"}, base=1)
    assert late["conflict"] and late["data"]["title"] == "two" and late["rev"] == 2
    save(a, "tasks.items", "race", None, base=2)
    assert save(a, "tasks.items", "race", {"id": "race", "title": "back"})["rev"] == 4  # written again after a delete
