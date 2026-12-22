"""Incoming leads on the shared pipeline: shown once, never contacted before a review."""
import pytest

from app import lead_board
from app import workspace as ws
from app.db import async_session
from tests.test_leads import _create_schema, client  # noqa: F401


def put(client, lead):  # noqa: F811
    async def go():
        async with ws.LOCK, async_session() as s:
            await ws.hold(s)
            await ws.write(s, "recruit.leads", lead["id"], lead, "teammate")
            await s.commit()
    client.portal.call(go)


def drop(client, iid):  # noqa: F811
    async def go():
        async with ws.LOCK, async_session() as s:
            await ws.hold(s)
            await ws.write(s, "recruit.leads", iid, None, "teammate")
            await s.commit()
    client.portal.call(go)


def find(client, cid):  # noqa: F811
    return client.portal.call(lead_board.find, cid)


def intake(client, **lead):  # noqa: F811
    return client.post("/api/leads/intake/generic", json=lead).json()["results"][0]["candidateId"]


def test_lands_for_review_with_known_facts_only(client):  # noqa: F811
    cid = intake(client, full_name="Bo Board", email="bo@b.com", phone="+15125550301", city="Tulsa", cdl_class="Class A", years_experience="5 years")
    lead = find(client, cid)
    assert (lead["review"], lead["stageName"], lead["ownerId"]) == (True, "New lead", "")
    assert (lead["location"], lead["licenseType"], lead["experienceYears"], lead["availability"]) == ("Tulsa", "Class A", 5, "")
    blank = find(client, intake(client, full_name="Cy Blank", email="cy@b.com"))
    assert (blank["location"], blank["licenseType"], blank["experienceYears"]) == ("", "", None)


def test_accept_uses_corrected_contact_and_happens_once(client, monkeypatch):  # noqa: F811
    from app.routers import leads as routes
    sent = []

    async def dispatch(c, base, regenerate=False):
        sent.append((c["phone"], c["email"]))
        return {"link": "x", "email": {"sent": True}, "sms": {"sent": False}, "anySuccess": True}

    monkeypatch.setattr(routes, "dispatch_link", dispatch)
    cid = intake(client, full_name="Di Fix", email="typo@b.com", phone="+15125550302")
    put(client, {**find(client, cid), "email": "right@b.com", "location": "Waco"})
    assert client.post(f"/api/leads/{cid}/convert", json={}).status_code == 200
    assert client.post(f"/api/leads/{cid}/convert", json={}).status_code == 409
    assert client.post(f"/api/leads/{cid}/dismiss", json={}).status_code == 409
    assert sent == [("+15125550302", "right@b.com")]
    lead = find(client, cid)
    assert (lead["review"], lead["stageName"], lead["location"]) == (False, "Attempting contact", "Waco")
    assert [a["channel"] for a in lead["activities"] if a["type"] == "comm"] == ["email"]


def test_dismiss_closes_the_lead(client):  # noqa: F811
    cid = intake(client, full_name="Ed Junk", email="ed@b.com")
    assert client.post(f"/api/leads/{cid}/dismiss", json={"reason": "Spam"}).status_code == 200
    lead = find(client, cid)
    assert (lead["review"], lead["stageName"], lead["closeReason"]) == (False, "Not qualified", "Spam")


@pytest.mark.parametrize("phone,email", [("(512) 555-0310", "new@b.com"), ("+15125550399", "OUT@b.com")])
def test_do_not_contact_follows_the_person(client, phone, email):  # noqa: F811
    put(client, {"id": "opted", "name": "Opt", "phone": "+15125550310", "email": "out@b.com", "stageName": "Contacted", "consent": {"doNotContact": True}, "activities": []})
    cid = intake(client, full_name="Opt Again", phone=phone, email=email)
    assert find(client, cid)["consent"]["doNotContact"]
    assert client.post(f"/api/leads/{cid}/convert", json={}).status_code == 409
    assert client.get(f"/api/candidates/{cid}").json()["linkSentCount"] == 0


def test_joins_an_open_lead_the_team_already_has(client):  # noqa: F811
    put(client, {"id": "mine", "name": "Flo", "phone": "512-555-0320", "stageName": "Contacted", "ownerId": "NP", "activities": [{"id": "x", "type": "note"}]})
    cid = intake(client, full_name="Flo F", phone="+15125550320", email="flo@b.com")
    lead = find(client, cid)
    assert (lead["id"], lead["ownerId"], lead["stageName"], lead["review"], len(lead["activities"])) == ("mine", "NP", "Contacted", True, 2)


def test_a_deleted_lead_stays_deleted(client):  # noqa: F811
    cid = intake(client, full_name="Gus Gone", email="gus@b.com")
    drop(client, cid)
    intake(client, full_name="Gus Gone", email="gus@b.com")
    client.portal.call(lead_board.publish_waiting)
    assert find(client, cid) is None
