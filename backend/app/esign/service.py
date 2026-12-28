"""Sent envelopes: storage, signing links, delivery and completion."""
import asyncio
import base64
import copy
import json
import os
import re
import secrets
import time
from contextlib import asynccontextmanager
from html import escape

from sqlalchemy import select, update

from .. import accounts, companies, config, messaging, people, store, tenancy, turns
from .. import workspace as ws
from ..db import ALL_COMPANIES, async_session, one
from ..models import EsignEnvelope, EsignLink
from . import disclosure, engine, pdf

COLLECTION = "esign.envelopes"
STAFF_FIELDS = ("folder", "deletedAt", "signedFileId", "staleNotifiedAt", "driverId", "leadId")
# Agency forms must go out exactly as published (web/src/esign/forms)
OFFICIAL = {"w9": "3aacb1a1a988608fb81454beef2718d92706e15bcb12d398d681025006e06f72",
            "psp_consent": "580426257765fdad5c8e23411f10042f394304d8450e58b6e23dce036c69a86b"}
MASK = "•••••"
SECRET_LABEL = re.compile(r"\b(ssn|social security|ein|tax id|tin|routing|account (number|no))\b", re.I)
_tasks: set[asyncio.Task] = set()


def spawn(coro) -> None:
    t = asyncio.create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


async def settle(timeout: float = 45) -> None:
    """Wait for spawned work, including work it spawns in turn."""
    deadline = time.monotonic() + timeout
    while _tasks and (left := deadline - time.monotonic()) > 0:
        await asyncio.wait(set(_tasks), timeout=left)


# ── storage ──────────────────────────────────────────────────────────────────
def when_sent(env: dict) -> float:
    return people.ts(env.get("sentAt"))


def when_done(env: dict) -> float:
    return people.ts(env.get("completedAt"))


def when_next(env: dict) -> float:
    """When housekeeping has something to do for this envelope."""
    if env.get("status") == "completed":
        return 0.0
    due = [people.ts(env.get("expiresAt")) or 0.0]
    rem = env.get("reminders") or {}
    if rem.get("enabled") and env.get("remindersSent", 0) < env.get("maxReminders", 0):
        due.append(people.ts(rem.get("lastAt") or env.get("sentAt")) + float(rem.get("everyDays") or 1) * 86400)
    return min(due)


async def _save(s, env: dict, by: str) -> None:
    row = await one(s, EsignEnvelope, env["id"])
    is_open = env["status"] in engine.IN_FLIGHT or (env["status"] == "completed" and not env.get("signedBlobId"))
    if not row:
        row = EsignEnvelope(id=env["id"])
        s.add(row)
    row.data, row.open, row.sent, row.completed, row.next = env, is_open, when_sent(env), when_done(env), when_next(env)
    await ws.write(s, COLLECTION, env["id"], shared_view(env), by)


def _secret(f: dict) -> bool:
    kind = (f.get("validation") or {}).get("kind")
    return kind == "ssn" or bool(SECRET_LABEL.search(f"{f.get('label') or ''} {f.get('tooltip') or ''}"))


def shared_view(env: dict) -> dict:
    """What every teammate's browser gets. Social security, tax and bank numbers
    stay on the server and in the signed PDF; the team sees the last digits."""
    out = copy.deepcopy(env)
    for f in out["fields"]:
        if not _secret(f):
            continue
        for k in ("value", "senderValue"):
            v = str(f.get(k) or "")
            if len(v) > 3:
                f[k] = MASK + "".join(c for c in v if c.isalnum())[-4:]
    return out


def unmask(new: list[dict], old: list[dict]) -> None:
    """A teammate sends back what they saw; put the real numbers back."""
    was = {f["id"]: f for f in old}
    for f in new:
        for k in ("value", "senderValue"):
            if str(f.get(k) or "").startswith(MASK):
                f[k] = was.get(f["id"], {}).get(k) or ""


@asynccontextmanager
async def edit(eid: str, by: str):
    """Load an envelope, let the caller change it, save it. One at a time."""
    async with ws.writing() as s:
        row = (await s.execute(select(EsignEnvelope).where(EsignEnvelope.id == eid).with_for_update())).scalars().first()
        if not row:
            yield None
            return
        env = copy.deepcopy(row.data)
        yield env
        if env != row.data:
            await _save(s, env, by)
            await s.commit()


async def load(eid: str) -> dict | None:
    async with async_session() as s:
        row = await one(s, EsignEnvelope, eid)
        return copy.deepcopy(row.data) if row else None


async def staff_edit(s, eid: str, pushed: dict | None) -> dict | None:
    """Workspace pushes may file a sent envelope, never rewrite it. Returns the
    record to keep, or None when the envelope is still a private draft."""
    row = await one(s, EsignEnvelope, eid)
    if not row:
        return None
    env = copy.deepcopy(row.data)
    for k in STAFF_FIELDS if pushed else ():
        if k in pushed:
            env[k] = pushed[k]
        elif k == "folder":
            env.pop(k, None)
    row.data = env
    return env


# ── links ────────────────────────────────────────────────────────────────────
async def issue(env: dict, r: dict, kind: str, by: str) -> str:
    token = secrets.token_urlsafe(32)
    async with ws.writing() as s:
        s.add(EsignLink(token_hash=accounts.sha(token), envelope_id=env["id"], recipient_id=r["id"], kind=kind, created_by=by))
        await s.commit()
    return f"{env['baseUrl']}/app/sign/{token}"


async def revoke(eid: str, rid: str | None = None) -> None:
    q = update(EsignLink).where(EsignLink.envelope_id == eid)
    if rid:
        q = q.where(EsignLink.recipient_id == rid)
    async with ws.writing() as s:
        await s.execute(q.values(revoked=True))
        await s.commit()


async def find_link(token: str) -> EsignLink | None:
    """The signer's personal link. From here on the request works for the company that sent it."""
    async with async_session() as s:
        row = (await s.execute(select(EsignLink).where(EsignLink.token_hash == accounts.sha(token)), execution_options=ALL_COMPANIES)).scalars().first()
    return row if row and not row.revoked and await companies.enter(row.org_id) else None


async def set_link(token_hash: str, **values) -> None:
    async with ws.writing() as s:
        await s.execute(update(EsignLink).where(EsignLink.token_hash == token_hash).values(**values))
        await s.commit()


# ── delivery ─────────────────────────────────────────────────────────────────
def _html(title: str, paras: list[str], cta: str, link: str, foot: str) -> str:
    body = "".join(f'<p style="line-height:1.5;margin:0 0 12px;white-space:pre-line">{escape(p)}</p>' for p in paras if p)
    return (f'<div style="font-family:Arial,sans-serif;max-width:540px;margin:0 auto;padding:24px;color:#1d1d1f"><h2 style="margin:0 0 14px">{escape(title)}</h2>{body}'
            f'<p style="margin:22px 0"><a href="{escape(link, quote=True)}" style="background:#007AFF;color:#fff;padding:13px 22px;border-radius:10px;text-decoration:none;font-weight:600">{escape(cta)}</a></p>'
            f'<p style="font-size:12px;color:#6e6e73;line-height:1.5">{escape(foot)}</p></div>')


async def notify(env: dict, people: list[dict], kind: str = "invite", by: str = "System") -> list[dict]:
    """Email each person their own link. Returns who could not be reached."""
    missed = []
    sender = env["sender"].get("name") or await companies.name()
    for r in people:
        if r["action"] == "in_person":
            continue
        link = await issue(env, r, "email", by)
        if kind == "copy" or r["action"] == "cc":
            done = env["status"] == "completed"
            title = f"{'Completed' if done else 'Copy'}: {env['title']}"
            paras = [f"Hi {r['name']},", "Everyone has signed. Your copy is ready to download." if done else f"{sender} is sending you a copy of this document."]
            cta, foot = "Open document", "This link is personal to you. Please do not forward it."
        else:
            verb = {"approve": "approve", "view": "review"}.get(r["action"], "sign")
            title = env["subject"] if kind == "invite" else f"Reminder: {env['subject']}"
            paras = [f"Hi {r['name']},", f"{sender} asked you to {verb} “{env['title']}”.", r.get("privateMessage") or "", env.get("message") or "",
                     "You will need the access code the sender gave you." if r.get("accessCode") else ""]
            cta, foot = f"Review and {verb}", f"This link is personal to you. Please do not forward it. It works until {env['expiresAt'][:10]}."
        res = await messaging.deliver_email(r["email"], title, _html(title, paras, cta, link, foot), "\n\n".join(p for p in paras if p) + f"\n\n{link}")
        ok = bool(res.get("sent"))
        async with edit(env["id"], by) as live:
            if live:
                engine.record(live, "delivered_email" if ok else "delivery_failed", "System",
                              f"{'Email sent' if ok else 'Email could not be sent'} to {r['name']} <{r['email']}>", recipientId=r["id"])
        if not ok:
            missed.append({"recipientId": r["id"], "name": r["name"], "link": link, "reason": res.get("reason") or "Email not delivered"})
    return missed


# ── lifecycle ────────────────────────────────────────────────────────────────
def _clean_recipient(r: dict) -> dict:
    keep = ("id", "name", "email", "phone", "action", "order", "color", "roleName", "privateMessage", "accessCode", "smsAuth", "language", "hostName", "hostEmail", "driverId")
    out = {k: r[k] for k in keep if r.get(k) not in (None, "")}
    out.update(name=str(r.get("name") or "").strip(), email=str(r.get("email") or "").strip(), status="created")
    out["action"] = r.get("action") if r.get("action") in pdf.ACTIONS else "sign"
    return out


async def create(raw: dict, sender: dict, base: str) -> tuple[dict | None, list[str], list[dict]]:
    if not ws.ID_RE.match(str(raw.get("id") or "")) or not all(isinstance(raw.get(k), list) for k in ("recipients", "fields", "documents")):
        return None, ["The envelope is incomplete."], []
    if await load(raw["id"]):
        return None, ["This envelope was already sent."], []
    env = {k: raw.get(k) for k in ("id", "title", "subject", "message", "signingOrder", "driverId", "leadId", "driverName", "carrier", "templateId", "batchId",
                                   "selfSign", "folder", "createdAt", "warnDays") if raw.get(k) is not None}
    env["title"] = str(raw.get("title") or "Document")[:300]
    env["recipients"] = [_clean_recipient(r) for r in raw["recipients"]]
    env["fields"] = [{k: v for k, v in f.items() if k not in ("filledAt", "locked")} | {"senderValue": f.get("value")} for f in raw["fields"]]
    env["documents"] = [{k: d.get(k) for k in ("id", "name", "blobId", "catalogKey", "carrier") if d.get(k)} for d in raw["documents"]]
    errs = engine.send_errors(env)
    if any(r.get("smsAuth") for r in env["recipients"]) and not messaging.can_text():
        errs.append("SMS codes need Twilio or RingCentral. Turn off the SMS code or connect one of them.")
    for d in env["documents"]:
        blob = await ws.get_blob(d.get("blobId") or "")
        if not blob:
            errs.append(f"“{d.get('name')}” was not uploaded. Try sending again.")
            continue
        if d.get("catalogKey") in OFFICIAL and blob.sha256 != OFFICIAL[d["catalogKey"]]:
            errs.append(f"“{d.get('name')}” is not the current official form. Remove it and add it again.")
            continue
        try:
            sizes = await asyncio.to_thread(pdf_pages, blob.bytes)
        except Exception:  # noqa: BLE001 - any parser failure means the same thing here
            errs.append(f"“{d.get('name')}” is not a PDF that can be signed.")
            continue
        d.update(source="pdf", pages=sizes, sha256=blob.sha256, size=blob.size)
    if errs:
        return None, list(dict.fromkeys(errs)), []
    days = min(365, max(1, int(raw.get("expireDays") or 30)))
    rem = raw.get("reminders") or {}
    env["disclosure"] = disclosure.build(str(sender.get("company") or await companies.name()), sender["email"], str(raw.get("disclosureExtra") or ""))
    env.update(version=2, server=True, status="sent", sender=sender, baseUrl=base, sentAt=engine.now(), expireDays=days, expiresAt=engine.in_days(days),
               reminders={"enabled": bool(rem.get("enabled")), "everyDays": max(1, int(rem.get("everyDays") or 3))}, remindersSent=0,
               maxReminders=int(raw.get("maxReminders") or 5), audit=[], comments=[], certificate=None, createdAt=env.get("createdAt") or engine.now())
    engine.record(env, "sent", sender["name"], f"Sent for signature. Expires {env['expiresAt'][:10]}")
    people, _ = engine.advance(env)
    async with ws.writing() as s:
        await _save(s, env, sender["name"])
        await s.commit()
    missed = [] if env.get("selfSign") else await notify(env, people)
    return await load(env["id"]), [], missed


def pdf_pages(data: bytes) -> list[dict]:
    from io import BytesIO

    from pypdf import PdfReader
    r = PdfReader(BytesIO(data))
    if r.is_encrypted:
        raise ValueError("encrypted")
    out = []
    for p in r.pages:
        w, h = float(p.cropbox.width), float(p.cropbox.height)
        if (p.rotation or 0) % 180:
            w, h = h, w
        out.append({"w": pdf.PAGE_W, "h": round(h * pdf.PAGE_W / w, 2)})
    if not out:
        raise ValueError("no pages")
    return out


async def after_step(eid: str) -> None:
    """Run after somebody finishes: invite the next people, or complete."""
    async with edit(eid, "System") as env:
        if not env or env["status"] not in ("sent", "viewed", "partially_signed"):
            return
        people, done = engine.advance(env)
        env["status"] = engine.derive(env)
        if done:
            env["status"], env["completedAt"] = "completed", engine.now()
            env["certificate"] = {"completedAt": env["completedAt"], "sealId": "SEAL_" + secrets.token_hex(6).upper()}
            engine.record(env, "completed", "System", "Everyone finished. Envelope completed")
            people = []
    if done:
        spawn(finalize(eid))
    elif people:
        spawn(notify(env, people))


async def _seal_key() -> tuple[bytes, bytes | None]:
    if tenancy.is_home() and os.environ.get("ESIGN_CERT_P12"):  # base64 of your own signing certificate
        return base64.b64decode(os.environ["ESIGN_CERT_P12"]), (os.environ.get("ESIGN_CERT_PASSWORD") or "").encode() or None
    saved = await store.kv_get("esign:seal")
    if not saved:
        saved = base64.b64encode(await asyncio.to_thread(pdf.new_seal_key, await companies.name())).decode()
        await store.kv_set("esign:seal", saved)
    return base64.b64decode(saved), None




async def finalize(eid: str) -> None:
    """Build, seal and store the signed PDF, then send everyone a copy."""
    async with turns.mine(f"finalize:{eid}") as ok:
        if ok:  # otherwise another copy of the app is at it
            await _finalize(eid)


async def _finalize(eid: str) -> None:
    try:
        env = await load(eid)
        if not env or env["status"] != "completed" or env.get("signedBlobId"):
            return
        docs = {d["id"]: (await ws.get_blob(d["blobId"])).bytes for d in env["documents"]}
        files = {}
        for f in env["fields"]:
            if f["type"] == "attachment" and f.get("value"):
                a = json.loads(f["value"])
                if blob := await ws.get_blob(a.get("blobId") or ""):
                    files[f["id"]] = (a.get("name") or "Attachment", blob.type, blob.bytes)
        signed = await asyncio.to_thread(pdf.flatten, env, docs, files)
        digest = pdf.sha256(signed)
        cert = await asyncio.to_thread(pdf.certificate, env, digest)
        key = await _seal_key()
        final, stamped = await pdf.seal(await asyncio.to_thread(pdf.join, signed, cert), *key)
        # each document also stands on its own: some consents may not be combined with anything else
        parts = {}
        for d in env["documents"]:
            mine = {k: v for k, v in files.items() if any(f["id"] == k and f["docId"] == d["id"] for f in env["fields"])}
            alone, _ = await pdf.seal(await asyncio.to_thread(pdf.flatten, {**env, "documents": [d]}, docs, mine), *key)
            parts[d["id"]] = f"signed_{eid}_{secrets.token_hex(5)}"
            await ws.put_blob(parts[d["id"]], "application/pdf", alone, "System")
        bid = f"signed_{eid}_{secrets.token_hex(3)}"
        await ws.put_blob(bid, "application/pdf", final, "System")
        async with edit(eid, "System") as live:
            if live.get("signedBlobId"):
                return
            live["signedBlobId"] = bid
            live["signedDocs"] = parts
            live["certificate"].update(docHash=digest, fileHash=pdf.sha256(final))
            engine.record(live, "sealed", "System", "Signed PDF and certificate sealed" + (" with an independent timestamp" if stamped else ""))
        if not env.get("selfSign"):
            await notify(live, live["recipients"], "copy")
    except Exception as e:  # noqa: BLE001 - the housekeeping loop tries again
        print(f"ERROR: e-sign completion failed for {eid}: {type(e).__name__}: {e}")


async def housekeeping() -> None:
    """Look after the open envelopes of every company."""
    async with async_session() as s:
        orgs = (await s.execute(select(EsignEnvelope.org_id).where(EsignEnvelope.open, EsignEnvelope.next <= time.time()).distinct(), execution_options=ALL_COMPANIES)).scalars().all()
    await companies.for_each(set(orgs) & set(await companies.active()), look_after, "e-sign housekeeping")


async def look_after() -> None:
    """Expire old envelopes, send scheduled reminders, retry completion."""
    async with async_session() as s:
        ids = (await s.execute(select(EsignEnvelope.id).where(EsignEnvelope.open, EsignEnvelope.next <= time.time()).order_by(EsignEnvelope.next).limit(2000))).scalars().all()
    for eid in ids:
        remind = []
        async with edit(eid, "System") as env:
            if not env:
                continue
            if env["status"] == "completed":
                spawn(finalize(eid))
                continue
            if env["expiresAt"] <= engine.now():
                env["status"] = "expired"
                engine.record(env, "expired", "System", "Expired before everyone signed")
                continue
            rem = env.get("reminders") or {}
            last = engine.parse(rem.get("lastAt") or env["sentAt"])
            if rem.get("enabled") and env["remindersSent"] < env["maxReminders"] and last and time.time() - last.timestamp() >= rem["everyDays"] * 86400:
                remind = [r for r in engine.active(env) if r["action"] != "in_person"]
                if remind:
                    env["remindersSent"] += 1
                    env["reminders"]["lastAt"] = engine.now()
                    engine.record(env, "reminder_sent", "System", "Automatic reminder to " + ", ".join(r["name"] for r in remind))
        if remind:
            await notify(env, remind, "reminder")


async def housekeeping_loop() -> None:
    while True:
        await asyncio.sleep(300)
        try:
            await housekeeping()
        except Exception as e:  # noqa: BLE001
            print(f"WARNING: e-sign housekeeping failed: {e}")
