import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client():
    from app.main import app

    with TestClient(app) as c:
        yield c


def _m(mid, name, **kw):
    return {"id": mid, "name": name, "role": "Recruiter", **kw}


def test_team_is_shared_and_stale_edits_are_refused(client):
    assert client.get("/api/team").json() == {"rev": 0, "members": []}
    r = client.put("/api/team", json={"rev": 0, "members": [_m("a", " Real  Rita ", extra=1), _m("b", "Al", active=False)]})
    assert r.json() == {"rev": 1, "members": [_m("a", "Real Rita", active=True), _m("b", "Al", active=False)]}
    assert client.put("/api/team", json={"rev": 0, "members": []}).status_code == 409
    assert client.get("/api/team").json() == r.json()


def test_unusable_teams_are_refused(client):
    bad = [None, [_m("a", "")], [_m("a", "X", role="Boss")], [_m("a", "X"), _m("a", "Y")], [_m("a", "Al"), _m("b", "al")], [1]]
    for members in bad:
        assert client.put("/api/team", json={"rev": 0, "members": members}).status_code == 400
    assert client.put("/api/team", content=b"[]").status_code == 400
    # Someone who left can share a name with a new person.
    rev = client.get("/api/team").json()["rev"]
    assert client.put("/api/team", json={"rev": rev, "members": [_m("a", "Al", active=False), _m("b", "Al")]}).status_code == 200
