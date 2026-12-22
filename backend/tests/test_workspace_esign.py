"""Accounts, shared workspace and server-side e-sign, end to end over HTTP."""
import asyncio
import base64
import io
import re

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader
from reportlab.pdfgen import canvas

from app import accounts, config, messaging
from app.esign import engine, service
from app.main import app
from app.routers import auth as auth_routes

PW = "correct horse battery"


@pytest.fixture(scope="module", autouse=True)
def schema():
    from sqlalchemy import create_engine

    from app.db import Base
    eng = create_engine(config.DATABASE_URL.replace("+aiosqlite", ""))
    Base.metadata.create_all(eng)
    yield
    # Leave the shared test database account-free: other suites expect it open.
    with eng.begin() as c:
        for t in ("users", "auth_sessions"):
            c.exec_driver_sql(f"DELETE FROM {t}")
    accounts._has_users = False
    eng.dispose()


@pytest.fixture(autouse=True)
def outbox(monkeypatch):
    sent = []

    async def mail(to, subject, html, text=None):
        sent.append({"to": to, "subject": subject, "text": text or ""})
        return {"sent": True}

    async def sms(to, body):
        sent.append({"to": to, "subject": "sms", "text": body})
        return {"sent": True}
    monkeypatch.setattr(messaging, "deliver_email", mail)
    monkeypatch.setattr(messaging, "deliver_sms", sms)
    monkeypatch.setattr(config, "sms_enabled", lambda: True)
    auth_routes._fails.clear()
    return sent


@pytest.fixture(scope="module")
def owner():
    with TestClient(app) as c:
        r = c.post("/api/auth/setup", json={"name": "Olga Owner", "email": "olga@x.io", "password": PW, "company": "Grand One"})
        assert r.status_code == 200, r.text
        assert r.json()["user"]["code"] == "OO"
        yield c


def link_in(msg):
    return re.search(r"/app/(?:sign|join)/(\S+)", msg["text"])[1]


def pdf_bytes(text="Contract"):
    b = io.BytesIO()
    c = canvas.Canvas(b, pagesize=(612, 792))
    for i in range(2):
        c.drawString(72, 720, f"{text} page {i + 1}")
        c.showPage()
    c.save()
    return b.getvalue()


def png():
    b = io.BytesIO()
    Image.new("RGBA", (120, 40), (20, 30, 60, 255)).save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()


SIG = {"kind": "drawn", "name": "Ali Valiyev", "initials": "AV", "sigUrl": png(), "iniUrl": png()}


def envelope(eid, blob, **kw):
    f = lambda i, t, r, y, **k: {"id": i, "docId": "d1", "page": 0, "x": 80, "y": y, "w": 170, "h": 30, "type": t, "recipientId": r, "required": True, **k}  # noqa: E731
    return {"id": eid, "title": "Offer letter", "subject": "Please sign", "message": "Hi", "signingOrder": True, "expireDays": 10,
            "documents": [{"id": "d1", "name": "Offer", "blobId": blob}],
            "recipients": [{"id": "r1", "name": "Ali Valiyev", "email": "ali@x.io", "action": "sign", "order": 1, "accessCode": "4321"},
                           {"id": "r2", "name": "Boss", "email": "boss@x.io", "action": "sign", "order": 2}],
            "fields": [f("s1", "signature", "r1", 100), f("t1", "text", "r1", 160, label="City"),
                       f("c1", "checkbox", "r1", 200, required=False), f("t2", "text", "r1", 240, label="Why", conditional={"fieldId": "c1", "op": "checked"}),
                       f("dt", "dateSigned", "r1", 280), f("s2", "signature", "r2", 400)], **kw}


def agree(c, tok):
    sha = c.get(f"/api/sign/{tok}").json()["envelope"]["disclosure"]["sha256"]
    assert c.post(f"/api/sign/{tok}/consent", json={"disclosure": sha}).status_code == 200


def upload(c, bid):
    r = c.put(f"/api/workspace/blobs/{bid}", content=pdf_bytes(bid), headers={"content-type": "application/pdf"})
    assert r.status_code == 200, r.text


# ── accounts ─────────────────────────────────────────────────────────────────
def test_everything_needs_a_sign_in_once_set_up(owner):
    with TestClient(app) as anon:
        assert anon.get("/api/auth/me").json()["user"] is None
        for path in ("/api/candidates", "/api/workspace/changes", "/api/team", "/api/esign/envelopes/x/pdf"):
            assert anon.get(path).status_code == 401, path
        assert anon.post("/api/auth/setup", json={"name": "Eve", "email": "eve@x.io", "password": PW}).status_code == 409
    assert owner.get("/api/candidates").status_code == 200


def test_login_rules(owner):
    with TestClient(app) as c:
        bad = c.post("/api/auth/login", json={"email": "olga@x.io", "password": "nope"})
        ghost = c.post("/api/auth/login", json={"email": "ghost@x.io", "password": "nope"})
        assert bad.status_code == ghost.status_code == 401 and bad.json() == ghost.json()
        for _ in range(8):
            c.post("/api/auth/login", json={"email": "olga@x.io", "password": "nope"})
        assert c.post("/api/auth/login", json={"email": "olga@x.io", "password": PW}).status_code == 429
        auth_routes._fails.clear()
        ok = c.post("/api/auth/login", json={"email": "OLGA@x.io", "password": PW})
        assert ok.status_code == 200 and "httponly" in ok.headers["set-cookie"].lower()


def test_cross_site_writes_are_refused(owner):
    r = owner.post("/api/workspace/push", json={"items": []}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403


def test_invite_join_disable(owner, outbox):
    r = owner.post("/api/team/invite", json={"email": "rec@x.io", "name": "Rita Rec", "role": "recruiter"})
    assert r.json()["emailed"] is True and "link" not in r.json()
    uid, token = r.json()["user"]["id"], link_in(outbox[-1])
    with TestClient(app) as c:
        assert c.post(f"/api/auth/link/{token}", json={"password": "short"}).status_code == 400
        assert c.post(f"/api/auth/link/{token}", json={"name": "Rita Rec", "password": PW}).status_code == 200
        assert c.post(f"/api/auth/link/{token}", json={"password": PW}).status_code == 404  # one use
        assert c.get("/api/team").status_code == 200
        assert c.post("/api/team/invite", json={"email": "z@x.io"}).status_code == 403  # recruiters cannot invite
        assert owner.patch(f"/api/team/{uid}", json={"status": "disabled"}).status_code == 200
        assert c.get("/api/team").status_code == 401  # signed out at once
    me = next(u for u in owner.get("/api/team").json() if u["role"] == "owner")
    assert owner.patch(f"/api/team/{me['id']}", json={"role": "recruiter"}).status_code == 409


# ── workspace ────────────────────────────────────────────────────────────────
def test_sync_detects_conflicts(owner):
    push = lambda items: owner.post("/api/workspace/push", json={"items": items}).json()["results"]  # noqa: E731
    a = push([{"c": "recruit.leads", "id": "l1", "base": 0, "data": {"id": "l1", "name": "A"}}])[0]
    b = push([{"c": "recruit.leads", "id": "l1", "base": a["rev"], "data": {"id": "l1", "name": "B"}}])[0]
    assert b["rev"] > a["rev"]
    late = push([{"c": "recruit.leads", "id": "l1", "base": a["rev"], "data": {"id": "l1", "name": "C"}}])[0]
    assert late["conflict"] and late["data"]["name"] == "B"
    assert [i["data"]["name"] for i in owner.get(f"/api/workspace/changes?since={a['rev']}").json()["items"] if i["id"] == "l1"] == ["B"]
    push([{"c": "recruit.leads", "id": "l1", "base": b["rev"], "data": None}])
    assert owner.get(f"/api/workspace/changes?since={b['rev']}").json()["items"][-1]["data"] is None
    assert owner.post("/api/workspace/push", json={"items": [{"c": "users", "id": "x", "data": {}}]}).status_code == 400


def test_blob_ids_are_write_once(owner):
    upload(owner, "blob_once")
    assert owner.put("/api/workspace/blobs/blob_once", content=b"other").status_code == 409
    assert owner.put("/api/workspace/blobs/signed_fake", content=b"x").status_code == 400


# ── signing ──────────────────────────────────────────────────────────────────
def wait_for(owner, eid, ok, n=100):
    import time
    for _ in range(n):
        env = next(i["data"] for i in reversed(owner.get("/api/workspace/changes?since=0").json()["items"]) if i["c"] == "esign.envelopes" and i["id"] == eid)
        if ok(env):
            return env
        time.sleep(0.05)
    raise AssertionError(f"timed out: {env['status']} {[a['detail'] for a in env['audit']]}")


def test_full_signing(owner, outbox):
    upload(owner, "blob_full")
    r = owner.post("/api/esign/envelopes", json=envelope("env_full", "blob_full"))
    assert r.status_code == 200, r.text
    assert [m["to"] for m in outbox] == ["ali@x.io"]  # signing order: the boss waits
    tok = link_in(outbox[0])
    with TestClient(app) as ali:
        gate = ali.get(f"/api/sign/{tok}").json()
        assert gate["needs"] == ["code"] and "envelope" not in gate
        assert ali.get(f"/api/sign/{tok}/doc/d1").status_code == 401
        assert ali.post(f"/api/sign/{tok}/verify", json={"code": "0000"}).status_code == 403
        h = {"X-Sign-Session": ali.post(f"/api/sign/{tok}/verify", json={"code": "4321"}).json()["session"], "User-Agent": "TestPhone"}
        seen = ali.get(f"/api/sign/{tok}", headers=h).json()
        assert seen["state"] is None and "boss@x.io" not in str(seen) and "4321" not in str(seen)
        assert ali.get(f"/api/sign/{tok}/doc/d1", headers=h).content[:5] == b"%PDF-"
        post = lambda a, b=None: ali.post(f"/api/sign/{tok}/{a}", json=b or {}, headers=h)  # noqa: E731
        post("open")
        assert post("finish", {"values": {"s1": "x", "t1": "Tashkent"}, "signature": SIG}).status_code == 409  # no consent yet
        assert post("consent").status_code == 409  # must name the text that was read
        assert seen["envelope"]["disclosure"]["sha256"] and "olga@x.io" in seen["envelope"]["disclosure"]["text"]
        post("consent", {"disclosure": seen["envelope"]["disclosure"]["sha256"]})
        assert post("finish", {"values": {"s1": "x"}, "signature": SIG}).status_code == 422
        assert "Why" in post("finish", {"values": {"s1": "x", "t1": "T", "c1": "true"}, "signature": SIG}).json()["error"]
        done = post("finish", {"values": {"s1": "x", "t1": "Tashkent", "t2": "hidden", "s2": "forged"}, "signature": SIG})
        assert done.status_code == 200, done.text
        assert post("finish", {"values": {}, "signature": SIG}).status_code == 409  # cannot sign twice
        env = wait_for(owner, "env_full", lambda e: e["status"] == "partially_signed" and len(outbox) == 2)
        vals = {f["id"]: f.get("value") for f in env["fields"]}
        assert vals["t2"] == "" and not vals["s2"] and re.match(r"\d\d/\d\d/\d{4}", vals["dt"])

        # A teammate's browser cannot rewrite what was signed.
        item = next(i for i in owner.get("/api/workspace/changes?since=0").json()["items"] if i["id"] == "env_full")
        forged = {**item["data"], "status": "completed", "folder": "fld_1"}
        kept = owner.post("/api/workspace/push", json={"items": [{"c": "esign.envelopes", "id": "env_full", "base": item["rev"], "data": forged}]}).json()["results"][0]
        assert kept["data"]["status"] == "partially_signed" and kept["data"]["folder"] == "fld_1"

        t2 = link_in(outbox[1])
        agree(ali, t2)
        assert ali.post(f"/api/sign/{t2}/finish", json={"values": {"s2": "x"}, "signature": SIG}).status_code == 200
        env = wait_for(owner, "env_full", lambda e: e.get("signedBlobId"))
        assert env["status"] == "completed" and engine.chain_ok(env)
        r1 = env["recipients"][0]
        assert r1["userAgent"] == "TestPhone" and r1["ip"] and r1["authAt"]
        env["audit"][2]["detail"] = "edited"
        assert not engine.chain_ok(env)
        final = ali.get(f"/api/sign/{tok}/pdf", headers=h).content
    pages = PdfReader(io.BytesIO(final)).pages
    text = "\n".join(p.extract_text() for p in pages)
    assert "Tashkent" in text and "Certificate of Completion" in text and "hidden" not in text
    check_seal(final)


def check_seal(data):
    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko.sign.validation import async_validate_pdf_signature

    async def status(b):
        return await async_validate_pdf_signature(PdfFileReader(io.BytesIO(b)).embedded_signatures[0])
    good = asyncio.run(status(data))
    assert good.intact and good.valid
    i = data.index(b"stream") + 40
    bad = asyncio.run(status(data[:i] + bytes([data[i] ^ 1]) + data[i + 1:]))
    assert not bad.intact


def test_sms_code_and_lockout(owner, outbox):
    upload(owner, "blob_sms")
    e = envelope("env_sms", "blob_sms")
    e["recipients"][0].update(accessCode="", smsAuth=True, phone="2145550101")
    assert owner.post("/api/esign/envelopes", json=e).status_code == 200
    tok = link_in(outbox[0])
    assert owner.post(f"/api/sign/{tok}/verify", json={"sendSms": True}).json() == {"sent": True}
    assert owner.post(f"/api/sign/{tok}/verify", json={"sendSms": True}).status_code == 429
    code = re.search(r"\d{6}", outbox[-1]["text"])[0]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        assert owner.post(f"/api/sign/{tok}/verify", json={"code": wrong}).status_code == 403
    assert owner.post(f"/api/sign/{tok}/verify", json={"code": code}).status_code == 429


def test_delegate_kills_the_old_link_and_decline_closes(owner, outbox):
    upload(owner, "blob_del")
    e = envelope("env_del", "blob_del")
    e["recipients"][0].pop("accessCode")
    owner.post("/api/esign/envelopes", json=e)
    tok = link_in(outbox[0])
    assert owner.post(f"/api/sign/{tok}/delegate", json={"name": "Vali", "email": "vali@x.io"}).status_code == 200
    assert owner.get(f"/api/sign/{tok}").status_code == 404
    wait_for(owner, "env_del", lambda _e: len(outbox) == 2)
    new = link_in(outbox[1])
    assert outbox[1]["to"] == "vali@x.io"
    assert owner.post(f"/api/sign/{new}/decline", json={"reason": "Pay"}).status_code == 200
    assert owner.get(f"/api/sign/{new}").json()["state"] == "declined"


def test_correction_keeps_finished_signatures(owner, outbox):
    upload(owner, "blob_cor")
    e = envelope("env_cor", "blob_cor")
    e["recipients"][0].pop("accessCode")
    owner.post("/api/esign/envelopes", json=e)
    tok = link_in(outbox[0])
    agree(owner, tok)
    owner.post(f"/api/sign/{tok}/finish", json={"values": {"s1": "x", "t1": "Samarkand"}, "signature": SIG})
    wait_for(owner, "env_cor", lambda _e: len(outbox) == 2)
    old_boss = link_in(outbox[1])
    assert owner.post("/api/esign/envelopes/env_cor/correct/begin").status_code == 200
    assert owner.get(f"/api/sign/{old_boss}").json()["state"] == "correcting"
    e["recipients"][0]["name"] = "Changed"
    e["recipients"][1].update(email="ceo@x.io", name="CEO")
    e["fields"][1]["value"] = "Tampered"
    r = owner.post("/api/esign/envelopes/env_cor/correct/finish", json=e)
    assert r.status_code == 200, r.text
    env = r.json()["envelope"]
    assert env["recipients"][0]["name"] == "Ali Valiyev" and next(f for f in env["fields"] if f["id"] == "t1")["value"] == "Samarkand"
    assert owner.get(f"/api/sign/{old_boss}").status_code == 404 and outbox[-1]["to"] == "ceo@x.io"


def test_expiry_and_automatic_reminders(owner, outbox):
    upload(owner, "blob_exp")
    e = envelope("env_exp", "blob_exp", reminders={"enabled": True, "everyDays": 2})
    owner.post("/api/esign/envelopes", json=e)

    async def age(**kw):
        async with service.edit("env_exp", "t") as env:
            env.update(kw)
        await service.housekeeping()
    owner.portal.call(lambda: age(sentAt=engine.in_days(-3)))
    assert outbox[-1]["subject"].startswith("Reminder:")
    n = len(outbox)
    owner.portal.call(service.housekeeping)
    assert len(outbox) == n  # not again until two more days pass
    owner.portal.call(lambda: age(expiresAt=engine.in_days(-1)))
    assert owner.get(f"/api/sign/{link_in(outbox[0])}").json()["needs"] == ["code"]
    assert owner.post("/api/esign/envelopes/env_exp/remind").status_code == 409


def test_unreachable_recipients_are_reported(owner, monkeypatch):
    async def fail(*_a, **_k):
        return {"sent": False, "reason": "Email not configured"}
    monkeypatch.setattr(messaging, "deliver_email", fail)
    upload(owner, "blob_un")
    r = owner.post("/api/esign/envelopes", json=envelope("env_un", "blob_un")).json()
    assert r["undelivered"][0]["name"] == "Ali Valiyev" and "/app/sign/" in r["undelivered"][0]["link"]


@pytest.mark.parametrize("expr,want", [("[A]*2+1", 7), ("(1+[a])/2", 2), ("1/0", None), ("2+", None), ("-3--1", -2), ("__import__", None)])
def test_formula(expr, want):
    assert engine.formula(expr, {"a": 3}) == want


def test_inbound_texts_need_twilios_signature(owner, monkeypatch):
    import hashlib
    import hmac
    monkeypatch.setattr(config, "TWILIO_AUTH_TOKEN", "tok")
    form = {"From": "+19725550142", "To": "+12145550100", "Body": "I can start Monday", "MessageSid": "SM1"}
    texts = lambda: [i["data"]["body"] for i in owner.get("/api/workspace/changes?since=0").json()["items"] if i["c"] == "comms.messages"]  # noqa: E731
    assert owner.post("/api/twilio/inbound", data=form, headers={"X-Twilio-Signature": "forged"}).status_code == 200 and texts() == []
    raw = "http://testserver/api/twilio/inbound" + "".join(k + form[k] for k in sorted(form))
    good = base64.b64encode(hmac.new(b"tok", raw.encode(), hashlib.sha1).digest()).decode()
    for _ in range(2):  # Twilio retries
        owner.post("/api/twilio/inbound", data=form, headers={"X-Twilio-Signature": good})
    assert texts() == ["I can start Monday"]


def test_sending_reports_the_truth(owner, monkeypatch):
    assert owner.post("/api/messages/sms", json={"to": "9725550142", "body": "Hi"}).json() == {"sent": True}
    assert owner.post("/api/messages/email", json={"to": "", "subject": "x", "body": "y"}).status_code == 400

    async def off(*_a, **_k):
        return {"sent": False, "reason": "Twilio not configured"}
    monkeypatch.setattr(messaging, "deliver_sms", off)
    r = owner.post("/api/messages/sms", json={"to": "9725550142", "body": "Hi"})
    assert r.status_code == 502 and "Twilio" in r.json()["error"]


def test_tax_numbers_stay_on_the_server(owner, outbox):
    upload(owner, "blob_ssn")
    upload(owner, "blob_ssn2")
    e = envelope("env_ssn", "blob_ssn")
    e["documents"].append({"id": "d2", "name": "Consent", "blobId": "blob_ssn2"})
    e["recipients"] = [{"id": "r1", "name": "Ali Valiyev", "email": "ali@x.io", "action": "sign", "order": 1}]
    e["fields"] = [e["fields"][0], {**e["fields"][1], "label": "SSN or EIN"}]
    owner.post("/api/esign/envelopes", json=e)
    tok = link_in(outbox[0])
    agree(owner, tok)
    assert owner.post(f"/api/sign/{tok}/finish", json={"values": {"s1": "x", "t1": "123-45-6789"}, "signature": SIG}).status_code == 200
    env = wait_for(owner, "env_ssn", lambda x: x.get("signedBlobId"))
    assert "6789" in str(env["fields"]) and "123-45" not in str(owner.get("/api/workspace/changes?since=0").json())
    whole = owner.get("/api/esign/envelopes/env_ssn/pdf").content
    text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(whole)).pages)
    assert "123-45-6789" in text and "You can choose paper" in text  # the PDF and the accepted disclosure are complete
    alone = owner.get("/api/esign/envelopes/env_ssn/pdf?doc=d2").content  # every document also exists by itself
    assert len(PdfReader(io.BytesIO(alone)).pages) == 2
    check_seal(alone)
    # a signed envelope cannot be deleted from the workspace
    item = [i for i in owner.get("/api/workspace/changes?since=0").json()["items"] if i["id"] == "env_ssn"][-1]
    owner.post("/api/workspace/push", json={"items": [{"c": "esign.envelopes", "id": "env_ssn", "base": item["rev"], "data": None}]})
    assert owner.get("/api/esign/envelopes/env_ssn/pdf").status_code == 200


def test_agency_forms_go_out_untouched_and_alone(owner, outbox):
    import pathlib
    form = next(pathlib.Path(__file__).parents[2].glob("web/src/esign/forms/fmcsa-psp-*.pdf")).read_bytes()
    assert owner.put("/api/workspace/blobs/blob_psp", content=form).status_code == 200
    upload(owner, "blob_fake")
    e = envelope("env_psp", "blob_psp")
    e["recipients"] = [{"id": "r1", "name": "Ali Valiyev", "email": "ali@x.io", "action": "sign", "order": 1}]
    e["fields"] = [e["fields"][0]]
    e["documents"][0]["catalogKey"] = "psp_consent"
    changed = {**e, "id": "env_psp2", "documents": [{**e["documents"][0], "blobId": "blob_fake"}]}
    assert "not the current official form" in owner.post("/api/esign/envelopes", json=changed).json()["error"]
    mixed = {**e, "id": "env_psp3", "documents": [*e["documents"], {"id": "d2", "name": "Other", "blobId": "blob_fake"}]}
    assert "combined" in owner.post("/api/esign/envelopes", json=mixed).json()["error"]
    assert owner.post("/api/esign/envelopes", json=e).status_code == 200
