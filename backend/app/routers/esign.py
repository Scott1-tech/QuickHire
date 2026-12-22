"""E-sign API: staff actions on sent envelopes, and the recipient's own page."""
import hmac
import json
import re
import secrets
import time

from fastapi import APIRouter, Depends, Request

from .. import accounts, messaging
from .. import workspace as ws
from ..deps import base_url, client_ip, require_user
from ..errors import error
from ..esign import engine, service
from .auth import _company
from .workspace import file_response, read_limited

router = APIRouter()
SIG_URL = re.compile(r"^data:image/(png|jpe?g);base64,[A-Za-z0-9+/=]+$")


async def _json(request: Request) -> dict:
    try:
        b = json.loads(await read_limited(request, 4 * 1024 * 1024))
    except ValueError:
        b = None
    if not isinstance(b, dict):
        raise error(400, "Body must be a JSON object")
    return b


async def _one(eid: str) -> dict:
    env = await service.load(eid)
    if not env:
        raise error(404, "Envelope not found")
    return env


async def _shown(eid: str) -> dict:
    return service.shared_view(await _one(eid))


# ── staff ────────────────────────────────────────────────────────────────────
@router.post("/api/esign/envelopes")
async def send(request: Request, user=Depends(require_user)):
    b = await _json(request)
    env, errs, missed = await service.create(b, {"name": user.name, "email": user.email, "company": await _company()}, base_url(request))
    if errs:
        raise error(422, errs[0], errors=errs)
    return {"envelope": service.shared_view(env), "undelivered": missed}


@router.post("/api/esign/envelopes/{eid}/remind")
async def remind(eid: str, user=Depends(require_user)):
    async with service.edit(eid, user.name) as env:
        if not env:
            raise error(404, "Envelope not found")
        people = [r for r in engine.active(env) if r["action"] != "in_person"]
        if not people:
            raise error(409, "Nobody is waiting to sign right now.")
        env["remindersSent"] += 1
        env["reminders"]["lastAt"] = engine.now()
        engine.record(env, "reminder_sent", user.name, "Reminder to " + ", ".join(r["name"] for r in people))
    missed = await service.notify(env, people, "reminder", user.name)
    return {"envelope": await _shown(eid), "undelivered": missed}


@router.post("/api/esign/envelopes/{eid}/void")
async def void(eid: str, request: Request, user=Depends(require_user)):
    reason = str((await _json(request)).get("reason") or "").strip()[:500]
    if not reason:
        raise error(400, "Add a reason.")
    async with service.edit(eid, user.name) as env:
        if not env or env["status"] not in engine.IN_FLIGHT:
            raise error(409, "This envelope can no longer be voided.")
        env.update(status="voided", voidedAt=engine.now(), voidReason=reason)
        engine.record(env, "voided", user.name, f"Voided: {reason}")
    return {"envelope": service.shared_view(env)}


@router.post("/api/esign/envelopes/{eid}/correct/{step}")
async def correct(eid: str, step: str, request: Request, user=Depends(require_user)):
    if step not in ("begin", "cancel", "finish"):
        raise error(404, "Not found")
    b = await _json(request) if step == "finish" else {}
    changed, people, done = [], [], False
    async with service.edit(eid, user.name) as env:
        if not env or env["status"] not in engine.IN_FLIGHT or (step != "begin" and env["status"] != "correcting"):
            raise error(409, "This envelope can no longer be corrected.")
        if step == "begin":
            env["status"] = "correcting"
            engine.record(env, "correcting", user.name, "Correction started. Signing is paused")
        else:
            if step == "finish":
                changed = _apply_correction(env, b)
            env["status"] = "sent"
            before = {r["id"] for r in engine.active(env)}
            people, done = engine.advance(env)
            env["status"] = engine.derive(env)
            people += [r for r in engine.active(env) if r["id"] in before and step == "finish"]
            engine.record(env, "corrected", user.name, "Corrected and sent again" if step == "finish" else "Correction cancelled")
    for rid in changed:
        await service.revoke(eid, rid)
    if done:
        await service.after_step(eid)
    missed = await service.notify(env, people, "invite", user.name) if people and not done else []
    return {"envelope": await _shown(eid), "undelivered": missed}


def _apply_correction(env: dict, b: dict) -> list[str]:
    """Take the sender's edits, except for anyone who already finished: their
    entry and fields stay exactly as signed. Returns whose old links must die."""
    if not isinstance(b.get("recipients"), list) or not isinstance(b.get("fields"), list):
        raise error(400, "The correction is incomplete.")
    old = {r["id"]: r for r in env["recipients"]}
    finished = {i for i, r in old.items() if r["status"] in engine.DONE}
    new, changed = [], []
    for raw in b["recipients"]:
        r = service._clean_recipient(raw)
        prev = old.get(r["id"])
        if prev and r["id"] in finished:
            new.append(prev)
        elif prev and all((prev.get(k) or "") == (r.get(k) or "") for k in ("email", "name", "accessCode", "smsAuth", "phone")):
            new.append({**prev, **{k: v for k, v in r.items() if k != "status"}})
        else:
            if prev:
                changed.append(r["id"])
            new.append(r)
    ids = {r["id"] for r in new}
    new += [old[i] for i in finished if i not in ids]
    changed += [i for i in old if i not in ids and i not in finished]
    fields = [f for f in env["fields"] if f["recipientId"] in finished]
    service.unmask(b["fields"], env["fields"])
    fields += [{k: v for k, v in f.items() if k not in ("locked", "filledAt")} for f in b["fields"] if f.get("recipientId") not in finished]
    trial = {**env, "recipients": new, "fields": fields, "subject": str(b.get("subject") or env["subject"])[:300]}
    errs = engine.send_errors(trial)
    if errs:
        raise error(422, errs[0], errors=errs)
    env.update(recipients=new, fields=fields, subject=trial["subject"], message=str(b.get("message") or "")[:5000], signingOrder=bool(b.get("signingOrder")))
    return changed


@router.post("/api/esign/envelopes/{eid}/link/{rid}")
async def staff_link(eid: str, rid: str, user=Depends(require_user)):
    """A signing link to hand over in person or share another way."""
    async with service.edit(eid, user.name) as env:
        r = engine.recipient(env, rid) if env else None
        if not r:
            raise error(404, "Recipient not found")
        if r not in engine.active(env) and env["status"] != "completed":
            raise error(409, f"It is not {r['name']}'s turn yet.")
        host = r["action"] == "in_person" or bool(env.get("selfSign"))
        engine.record(env, "hosted" if host else "link_shared", user.name,
                      f"{'Opened a signing session on this device for' if host else 'Copied the personal signing link of'} {r['name']}", recipientId=rid)
    return {"link": await service.issue(env, r, "host" if host else "copy", user.name), "host": host}


@router.get("/api/esign/envelopes/{eid}/pdf")
async def staff_pdf(eid: str, doc: str = "", _user=Depends(require_user)):
    env = await _one(eid)
    b = await ws.get_blob(((env.get("signedDocs") or {}).get(doc) if doc else env.get("signedBlobId")) or "")
    if not b:
        raise error(409, "The signed PDF is still being prepared. Try again in a moment.")
    return file_response(b.bytes, "application/pdf", "signed.pdf")


# ── recipient page ───────────────────────────────────────────────────────────
def _closed(env: dict, r: dict) -> str | None:
    """Why this person cannot act now."""
    if env["status"] in ("completed", "voided", "expired", "declined", "correcting"):
        return env["status"]
    if env["expiresAt"] <= engine.now():
        return "expired"
    if r["status"] in engine.DONE:
        return "done"
    return None if r in engine.active(env) else "waiting"


async def _open(token: str, request: Request, act: bool = False):
    link = await service.find_link(token)
    env = await service.load(link.envelope_id) if link else None
    r = engine.recipient(env, link.recipient_id) if env else None
    if not r:
        raise error(404, "This link is not valid any more. Ask the sender for a new one.")
    if _needs(r, link):
        sess = request.headers.get("x-sign-session") or ""
        if not link.session_hash or not hmac.compare_digest(link.session_hash, accounts.sha(sess)):
            raise error(401, "Confirm it is you first.", needs=_needs(r, link))
    if act and (why := _closed(env, r)):
        raise error(409, "This document is not waiting for you.", state=why)
    return link, env, r


def _needs(r: dict, link) -> list[str]:
    return [k for k, on in (("code", r.get("accessCode")), ("sms", r.get("smsAuth"))) if on]


def _who(request: Request, r: dict) -> dict:
    return {"recipientId": r["id"], "ip": client_ip(request), "ua": (request.headers.get("user-agent") or "")[:300]}


@router.get("/api/sign/{token}")
async def session(token: str, request: Request):
    try:
        link, env, r = await _open(token, request)
    except Exception as e:
        detail = getattr(e, "detail", None)
        if isinstance(detail, dict) and detail.get("needs"):
            link = await service.find_link(token)
            env = await service.load(link.envelope_id)
            r = engine.recipient(env, link.recipient_id)
            todo = [n for n in detail["needs"] if not (n == "code" and link.code_ok)]
            return {"needs": todo, "title": env["title"], "sender": env["sender"].get("name"), "name": r["name"], "phoneEnd": re.sub(r"\D", "", r.get("phone") or "")[-4:]}
        raise
    return {"envelope": engine.for_signer(env, r), "recipientId": r["id"], "state": _closed(env, r), "host": link.kind == "host"}


@router.post("/api/sign/{token}/verify")
async def verify(token: str, request: Request):
    """Access code and/or SMS code. Five misses lock the link for 15 minutes."""
    b = await _json(request)
    link = await service.find_link(token)
    env = await service.load(link.envelope_id) if link else None
    r = engine.recipient(env, link.recipient_id) if env else None
    if not r:
        raise error(404, "This link is not valid any more.")
    if link.locked_until and link.locked_until > time.time():
        raise error(429, "Too many wrong codes. Try again in 15 minutes.")
    if b.get("sendSms"):
        if not r.get("smsAuth"):
            raise error(400, "No SMS code is needed.")
        if link.sms_expires and link.sms_expires - 600 > time.time() - 30:
            raise error(429, "A code was just sent. Wait 30 seconds before asking again.")
        code = f"{secrets.randbelow(10 ** 6):06d}"
        res = await messaging.deliver_sms(r["phone"], f"Your QuickHire signing code is {code}. It expires in 10 minutes.")
        if not res.get("sent"):
            raise error(502, "The SMS could not be sent. Contact the sender.")
        await service.set_link(link.token_hash, sms_hash=accounts.sha(token + code), sms_expires=time.time() + 600)
        return {"sent": True}
    given = str(b.get("code") or "").strip()
    step = "code" if r.get("accessCode") and not link.code_ok else "sms" if r.get("smsAuth") else None
    if not step:
        raise error(400, "No code is needed.")
    if step == "code":
        good = hmac.compare_digest(given.encode(), str(r["accessCode"]).strip().encode())
    else:
        good = bool(link.sms_hash) and (link.sms_expires or 0) > time.time() and hmac.compare_digest(accounts.sha(token + given), link.sms_hash)
    label = "access code" if step == "code" else "SMS code"
    async with service.edit(env["id"], r["name"]) as live:
        lr = engine.recipient(live, r["id"])
        engine.record(live, "auth_passed" if good else "auth_failed", r["name"], f"{'Correct' if good else 'Wrong'} {label} entered", **_who(request, r))
        if good:
            lr["authAt"] = engine.now()
    if not good:
        fails = link.fails + 1
        await service.set_link(link.token_hash, fails=0 if fails >= 5 else fails, locked_until=time.time() + 900 if fails >= 5 else None)
        raise error(403, "That code is not correct.")
    if step == "code" and r.get("smsAuth"):
        await service.set_link(link.token_hash, code_ok=True, fails=0)
        return {"needs": ["sms"]}
    sess = secrets.token_urlsafe(32)
    await service.set_link(link.token_hash, session_hash=accounts.sha(sess), sms_hash=None, fails=0)
    return {"session": sess}


@router.get("/api/sign/{token}/doc/{did}")
async def sign_doc(token: str, did: str, request: Request):
    _, env, _r = await _open(token, request)
    d = next((x for x in env["documents"] if x["id"] == did), None)
    b = await ws.get_blob(d["blobId"]) if d else None
    if not b:
        raise error(404, "Document not found")
    return file_response(b.bytes, "application/pdf", "document.pdf")


@router.get("/api/sign/{token}/pdf")
async def sign_pdf(token: str, request: Request):
    _, env, r = await _open(token, request)
    b = await ws.get_blob(env.get("signedBlobId") or "")
    if not b:
        raise error(409, "The signed PDF will be ready once everyone has finished.")
    async with service.edit(env["id"], r["name"]) as live:
        engine.record(live, "downloaded", r["name"], "Downloaded the signed PDF", **_who(request, r))
    return file_response(b.bytes, "application/pdf", "signed.pdf")


@router.put("/api/sign/{token}/attachment")
async def sign_attachment(token: str, request: Request):
    _, env, r = await _open(token, request, act=True)
    if not any(f["type"] == "attachment" and f["recipientId"] == r["id"] for f in env["fields"]):
        raise error(400, "No attachment was requested.")
    data = await read_limited(request, 10 * 1024 * 1024)
    kind = "application/pdf" if data[:5] == b"%PDF-" else "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg" if data[:3] == b"\xff\xd8\xff" else None
    if not kind:
        raise error(415, "Attach a PDF, PNG or JPG file.")
    bid = f"att_{r['id']}_{secrets.token_hex(8)}"
    await ws.put_blob(bid, kind, data, r["name"])
    return {"blobId": bid}


def _take_values(env: dict, r: dict, given) -> dict:
    """Merge a signer's answers over the stored ones; only their own open fields."""
    values = {f["id"]: f.get("value") for f in env["fields"]}
    for f in env["fields"]:
        if f["recipientId"] != r["id"] or f.get("readOnly") or f["type"] in engine.PASSIVE or f["id"] not in (given or {}):
            continue
        v = given[f["id"]]
        v = "" if v is None else str(v)
        if f["type"] in engine.SIGN:
            v = "signed" if v else ""
        elif f["type"] == "drawing" and v and (len(v) > 1_500_000 or not SIG_URL.match(v)):
            raise error(400, "The drawing could not be read.")
        elif f["type"] == "attachment" and v:
            try:
                a = json.loads(v)
                assert str(a["blobId"]).startswith(f"att_{r['id']}_")
            except (ValueError, KeyError, TypeError, AssertionError):
                raise error(400, "Attach the file again.")
            v = json.dumps({"blobId": a["blobId"], "name": str(a.get("name") or "Attachment")[:200]})
        elif f["type"] not in ("drawing", "attachment"):
            v = v[:5000]
        values[f["id"]] = v
    return values


@router.post("/api/sign/{token}/{action}")
async def sign_action(token: str, action: str, request: Request):
    if action not in ("open", "consent", "save", "finish", "decline", "delegate", "comment"):
        raise error(404, "Not found")
    b = await _json(request)
    link, env, r = await _open(token, request, act=action != "comment")
    who = _who(request, r)
    revoke = False
    async with service.edit(env["id"], r["name"]) as live:
        r = engine.recipient(live, r["id"])
        if action != "comment" and (why := _closed(live, r)):
            raise error(409, "This document is not waiting for you.", state=why)
        if action == "open":
            if not r.get("deliveredAt"):
                r.update(deliveredAt=engine.now(), status="delivered")
                live["status"] = engine.derive(live)
                engine.record(live, "viewed", r["name"], "Opened the documents" + (f" in a session hosted by {link.created_by}" if link.kind == "host" else ""), **who)
        elif action == "consent":
            d = live.get("disclosure") or {}
            if b.get("disclosure") != d.get("sha256"):
                raise error(409, "Read and accept the electronic signature disclosure first.")
            r["consentAt"] = engine.now()
            r["consentTo"] = d.get("sha256")
            engine.record(live, "consent", r["name"], f"Read and accepted the electronic record and signature disclosure (version {d.get('version')}, {str(d.get('sha256'))[:12]})", **who)
        elif action == "save":
            values = _take_values(live, r, b.get("values"))
            for f in live["fields"]:
                if f["recipientId"] == r["id"] and f["type"] not in engine.SIGN:
                    f["value"] = values[f["id"]]
            engine.record(live, "finish_later", r["name"], "Saved progress to finish later", **who)
        elif action == "comment":
            text = str(b.get("text") or "").strip()[:2000]
            if not text or len(live["comments"]) >= 200:
                raise error(400, "Write a comment first.")
            live["comments"].append({"id": "c_" + secrets.token_hex(6), "at": engine.now(), "author": r["name"], "text": text, "recipientId": r["id"]})
            engine.record(live, "comment", r["name"], "Added a comment", **who)
        elif action == "decline":
            reason = str(b.get("reason") or "").strip()[:1000]
            if not reason:
                raise error(400, "Tell the sender why.")
            at = engine.now()
            r.update(status="declined", declinedAt=at, declineReason=reason)
            live.update(status="declined", declinedAt=at, declineReason=reason)
            engine.record(live, "declined", r["name"], f"Declined to sign: {reason}", **who)
        elif action == "delegate":
            name, email = str(b.get("name") or "").strip()[:120], str(b.get("email") or "").strip()[:200]
            if link.kind == "host" or not name or not engine.EMAIL.match(email):
                raise error(400, "Enter the other person's name and email.")
            prev = {"name": r["name"], "email": r["email"], "reason": str(b.get("reason") or "")[:500], "at": engine.now()}
            engine.record(live, "delegated", r["name"], f"Assigned their part to {name} <{email}>", **who)
            for k in ("deliveredAt", "consentAt", "authAt", "signature", "driverId", "phone", "smsAuth"):
                r.pop(k, None)
            r.update(name=name, email=email, delegatedFrom=prev, status="sent", sentAt=engine.now())
            revoke = True
        else:
            _finish(live, r, b, who)
    if revoke:
        await service.revoke(env["id"], r["id"])
        service.spawn(service.notify(live, [r]))
        return {"ok": True}
    if action == "finish":
        await service.after_step(env["id"])
        live = await service.load(env["id"])
        r = engine.recipient(live, r["id"])
    return {"ok": True, "envelope": engine.for_signer(live, r)}


def _finish(env: dict, r: dict, b: dict, who: dict) -> None:
    if not r.get("consentAt"):
        raise error(409, "Agree to electronic records before signing.")
    at = engine.now()
    values = _take_values(env, r, b.get("values"))
    if r["action"] != "view" and (msg := engine.problem(env["fields"], r["id"], values)):
        raise error(422, msg)
    mine = [f for f in env["fields"] if f["recipientId"] == r["id"]]
    if any(f["type"] in engine.SIGN and values.get(f["id"]) for f in mine):
        s = b.get("signature")
        if not isinstance(s, dict) or not str(s.get("name") or "").strip():
            raise error(422, "Adopt a signature first.")
        for k in ("sigUrl", "iniUrl", "stampUrl"):
            if s.get(k) and (len(str(s[k])) > 700_000 or not SIG_URL.match(str(s[k]))):
                raise error(400, "The signature image could not be read. Try another one.")
        if not s.get("sigUrl"):
            raise error(422, "Adopt a signature first.")
        kind = s.get("kind") if s.get("kind") in ("typed", "drawn", "uploaded") else "typed"
        r["signature"] = {"kind": kind, "name": str(s["name"])[:120], "initials": str(s.get("initials") or "")[:8], "adoptedAt": at,
                          **{k: s[k] for k in ("sigUrl", "iniUrl", "stampUrl") if s.get(k)}}
    for f in mine:
        f["value"] = engine.auto_value(f, r, at) if f["type"] in engine.AUTO else values.get(f["id"])
        # Answers behind a condition that is no longer met are not part of the contract.
        if not f.get("readOnly") and not engine.visible(f, env["fields"], values):
            f["value"] = ""
        if f.get("value"):
            f["filledAt"] = at
    view = r["action"] == "view"
    r.update(status="completed" if view else "signed", ip=who["ip"], userAgent=who["ua"], **({"completedAt": at} if view else {"signedAt": at}))
    env["status"] = "partially_signed"
    verb = {"view": "Reviewed the documents", "approve": "Approved"}.get(r["action"], "Signed")
    engine.record(env, "viewed_done" if view else "approved" if r["action"] == "approve" else "signed", r["name"], verb, **who)
