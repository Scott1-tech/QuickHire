"""Envelope rules, pure functions only.

Mirrors web/src/esign/model.ts. The browser runs the same rules for instant
feedback; these are the ones that count.
"""
import hashlib
import json
import re
import secrets
from datetime import datetime, timedelta, timezone

DONE = ("signed", "completed")
IN_FLIGHT = ("sent", "viewed", "partially_signed", "correcting")
AUTO = ("dateSigned", "fullName", "firstName", "lastName", "email")
SIGN = ("signature", "initial", "stamp")
CHOICE = ("checkbox", "radio", "dropdown")
TYPED = ("company", "title", "text", "number", "date")
PASSIVE = AUTO + ("note", "formula", "decline")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse(iso) -> datetime | None:
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def in_days(days: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def recipient(env: dict, rid: str) -> dict | None:
    return next((r for r in env["recipients"] if r["id"] == rid), None)


# ── evidence ─────────────────────────────────────────────────────────────────
def _digest(prev: str, ev: dict) -> str:
    body = {k: v for k, v in ev.items() if k != "hash"}
    return hashlib.sha256((prev + json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)).encode()).hexdigest()


def record(env: dict, event: str, actor: str, detail: str, **extra) -> None:
    """Append to the audit trail. Each entry is hashed together with the one
    before it, so editing or removing an entry breaks the chain."""
    log = env.setdefault("audit", [])
    ev = {"id": "a_" + secrets.token_hex(6), "at": now(), "event": event, "actor": actor, "detail": detail,
          **{k: v for k, v in extra.items() if v}}
    ev["hash"] = _digest(log[-1].get("hash", "") if log else "", ev)
    log.append(ev)
    env["lastActivity"] = env["updatedAt"] = ev["at"]


def chain_ok(env: dict) -> bool:
    prev = ""
    for ev in env.get("audit", []):
        if ev.get("hash") != _digest(prev, ev):
            return False
        prev = ev["hash"]
    return True


# ── routing ──────────────────────────────────────────────────────────────────
def _order(env: dict, r: dict) -> int:
    if not env.get("signingOrder"):
        return 1
    try:
        return max(1, int(r.get("order") or 1))
    except (TypeError, ValueError):
        return 1


def _pending(env: dict) -> list[dict]:
    return [r for r in env["recipients"] if r["action"] != "cc" and r["status"] not in DONE and r["status"] != "declined"]


def active(env: dict) -> list[dict]:
    if env["status"] not in ("sent", "viewed", "partially_signed"):
        return []
    p = _pending(env)
    if not p:
        return []
    cur = min(_order(env, r) for r in p)
    return [r for r in p if _order(env, r) == cur]


def advance(env: dict) -> tuple[list[dict], bool]:
    """Move routing forward. Returns (newly notified recipients, all done)."""
    at, notified = now(), []
    p = _pending(env)
    cur = min((_order(env, r) for r in p), default=None)
    for r in env["recipients"]:
        if r["action"] == "cc":
            if r["status"] == "created" and (cur is None or _order(env, r) <= cur):
                r.update(status="completed", sentAt=at, completedAt=at)
                notified.append(r)
        elif cur is not None and _order(env, r) == cur and r["status"] == "created":
            r.update(status="sent", sentAt=at)
            notified.append(r)
    return notified, cur is None and not any(r["status"] == "declined" for r in env["recipients"])


def derive(env: dict) -> str:
    act = [r for r in env["recipients"] if r["action"] != "cc"]
    if any(r["status"] == "declined" for r in act):
        return "declined"
    if act and all(r["status"] in DONE for r in act):
        return "completed"
    if any(r["status"] in DONE for r in act):
        return "partially_signed"
    return "viewed" if any(r["status"] == "delivered" for r in act) else "sent"


# ── field values ─────────────────────────────────────────────────────────────
def truthy(v) -> bool:
    return bool(v) and v not in ("false", "0", "off")


def _radio(fields, group, rid, values) -> str:
    on = next((f for f in fields if f["type"] == "radio" and f.get("group") == group and f["recipientId"] == rid and truthy(values.get(f["id"]))), None)
    return (on or {}).get("optionValue") or ""


def visible(f: dict, fields: list, values: dict, depth: int = 0) -> bool:
    c = f.get("conditional")
    if not c or not c.get("fieldId"):
        return True
    if depth > 12:
        return False
    parent = next((x for x in fields if x["id"] == c["fieldId"]), None)
    if not parent:
        return True
    if not visible(parent, fields, values, depth + 1):
        return False
    v = _radio(fields, parent["group"], parent["recipientId"], values) if parent["type"] == "radio" and parent.get("group") else str(values.get(parent["id"]) or "")
    op = c.get("op")
    if op == "checked":
        return truthy(v)
    if op == "unchecked":
        return not truthy(v)
    if op == "notEmpty":
        return bool(v.strip())
    if op == "notEquals":
        return bool(v.strip()) and v.strip().lower() != str(c.get("value") or "").strip().lower()
    if op == "equals":
        return v.strip().lower() == str(c.get("value") or "").strip().lower()
    return True


def _is_date(v: str) -> bool:
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", v)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})", v)
        if not m:
            return False
        mo, d, y = map(int, m.groups())
        y += 2000 if y < 100 else 0
    try:
        datetime(y, mo, d)
        return True
    except ValueError:
        return False


def value_error(f: dict, value) -> str | None:
    v = str(value or "")
    if not v.strip():
        return None
    if len(v) > 5000:
        return "That entry is too long."
    rule = f.get("validation") or {}
    if rule.get("maxLength") and len(v) > int(rule["maxLength"]):
        return f"Use {rule['maxLength']} characters or fewer."
    kind = rule.get("kind") or "none"
    if kind == "none":
        kind = f["type"] if f["type"] in ("number", "date", "email") else "none"
    t, bad = v.strip(), str(rule.get("message") or "").strip()
    if kind == "email" and not EMAIL.match(t):
        return bad or "Enter a valid email address."
    if kind == "number":
        try:
            n = float(re.sub(r"[,\s$]", "", t))
        except ValueError:
            return bad or "Enter a number."
        if rule.get("min") is not None and n < rule["min"]:
            return bad or f"Enter {rule['min']} or more."
        if rule.get("max") is not None and n > rule["max"]:
            return bad or f"Enter {rule['max']} or less."
    if kind == "date" and not _is_date(t):
        return bad or "Enter a date like 01/31/2026."
    if kind == "ssn" and not re.fullmatch(r"\d{3}-?\d{2}-?\d{4}", t):
        return bad or "Enter a 9-digit SSN (123-45-6789)."
    if kind == "zip" and not re.fullmatch(r"\d{5}(-\d{4})?", t):
        return bad or "Enter a 5-digit ZIP (or ZIP+4)."
    if kind == "phone" and len(re.sub(r"^1(?=\d{10}$)", "", re.sub(r"\D", "", t))) != 10:
        return bad or "Enter a 10-digit phone number."
    if kind == "regex" and rule.get("pattern") and len(v) <= 500:
        try:
            if not re.fullmatch(rule["pattern"], v):
                return bad or "This value is not in the expected format."
        except re.error:
            return None
    return None


def problem(fields: list, rid: str, values: dict) -> str | None:
    """Why this recipient cannot finish yet, or None when everything is in."""
    mine = [f for f in fields if f["recipientId"] == rid and not f.get("readOnly") and visible(f, fields, values)]
    seen = set()
    for f in mine:
        if f["type"] in PASSIVE:
            continue
        name = f.get("label") or f["type"]
        if f["type"] in ("radio", "checkbox") and f.get("group"):
            key = (f["type"], f["group"])
            if key in seen:
                continue
            seen.add(key)
            grp = [x for x in mine if x["type"] == f["type"] and x.get("group") == f["group"]]
            need = any(x.get("required") for x in grp)
            if f["type"] == "radio":
                if need and not _radio(fields, f["group"], rid, values):
                    return f"Choose an option for “{f['group']}”."
                continue
            n = sum(truthy(values.get(x["id"])) for x in grp)
            lo = grp[0].get("groupMin")
            lo = lo if lo is not None else (1 if need else 0)
            if n < lo:
                return f"Select at least {lo} for “{f['group']}”."
            if grp[0].get("groupMax") and n > grp[0]["groupMax"]:
                return f"Select no more than {grp[0]['groupMax']} for “{f['group']}”."
            continue
        v = values.get(f["id"])
        filled = truthy(v) if f["type"] == "checkbox" else bool(str(v or "").strip())
        if f.get("required") and not filled:
            return f"Complete the required field “{name}”."
        if filled and f["type"] in TYPED and (msg := value_error(f, v)):
            return f"{name}: {msg}"
        if filled and f["type"] == "dropdown" and f.get("options") and v not in f["options"]:
            return f"Choose one of the listed options for “{name}”."
    return None


def auto_value(f: dict, r: dict, at: str) -> str:
    parts = r["name"].split()
    d = parse(at) or datetime.now(timezone.utc)
    return {"dateSigned": d.strftime("%m/%d/%Y"), "fullName": r["name"], "firstName": parts[0] if parts else "",
            "lastName": parts[-1] if len(parts) > 1 else "", "email": r["email"]}.get(f["type"], "")


def formula(expr: str, by_label: dict) -> float | None:
    """Arithmetic over [Label] references: + - * / ( ). None when invalid."""
    toks = re.findall(r"\[[^\]]*\]|\d+(?:\.\d+)?|\.\d+|[-+*/()]|\S", expr or "")
    pos = 0

    def peek():
        return toks[pos] if pos < len(toks) else None

    def unit(depth=0):
        nonlocal pos
        t = peek()
        if t is None or depth > 50:
            raise ValueError
        pos += 1
        if t == "-":
            return -unit(depth + 1)
        if t == "(":
            v = add(depth + 1)
            if peek() != ")":
                raise ValueError
            pos += 1
            return v
        if t[0] == "[":
            return by_label.get(t[1:-1].strip().lower(), 0)
        return float(t)

    def mul(depth):
        nonlocal pos
        v = unit(depth)
        while peek() in ("*", "/"):
            op, pos = peek(), pos + 1
            r = unit(depth)
            v = v * r if op == "*" else v / r
        return v

    def add(depth=0):
        nonlocal pos
        v = mul(depth)
        while peek() in ("+", "-"):
            op, pos = peek(), pos + 1
            r = mul(depth)
            v = v + r if op == "+" else v - r
        return v

    try:
        out = add()
        return round(out, 6) if pos == len(toks) else None
    except (ValueError, ZeroDivisionError):
        return None


def numbers(fields: list, values: dict) -> dict:
    out = {}
    for f in fields:
        if f.get("label"):
            v = values.get(f["id"])
            try:
                n = float(truthy(v)) if f["type"] == "checkbox" else float(re.sub(r"[,\s$]", "", str(v or "")))
            except ValueError:
                n = 0.0
            out[f["label"].strip().lower()] = n
    return out


# ── sending ──────────────────────────────────────────────────────────────────
def send_errors(env: dict) -> list[str]:
    errs = []
    if not env.get("documents"):
        errs.append("Add at least one document.")
    if not any(r["action"] != "cc" for r in env["recipients"]):
        errs.append("Add at least one person who needs to act.")
    psp = next((d for d in env.get("documents") or [] if d.get("catalogKey") == "psp_consent"), None)
    if psp and len(env["documents"]) > 1:
        errs.append("FMCSA does not allow the PSP form to be combined with other documents. Send it in its own envelope.")
    if psp and any(f["docId"] == psp["id"] and f.get("mergeKey") == "carrier.name" and not str(f.get("value") or "").strip() for f in env["fields"]):
        errs.append("Add the carrier: the PSP form must name the employer.")
    ids = {r["id"] for r in env["recipients"]}
    if len(ids) != len(env["recipients"]):
        errs.append("Two recipients share an id.")
    docs = {d["id"] for d in env.get("documents") or []}
    for r in env["recipients"]:
        who = (r.get("name") or "").strip() or r.get("roleName") or "A recipient"
        if not (r.get("name") or "").strip():
            errs.append(f"{who} needs a name.")
        if not EMAIL.match((r.get("email") or "").strip()):
            errs.append(f"{who} needs a valid email.")
        if r["action"] in ("sign", "in_person") and not any(f["recipientId"] == r["id"] and f["type"] in SIGN for f in env["fields"]):
            errs.append(f"{who} has no signature field.")
    if any(f["recipientId"] not in ids or f["docId"] not in docs for f in env["fields"]):
        errs.append("Some fields are not assigned to a recipient or document.")
    # a contract must not go out with a blank only the sender could have filled
    for f in env["fields"]:
        if f.get("mergeKey") and f.get("readOnly") and f.get("required") and not str(f.get("value") or "").strip() and not (psp and f["docId"] == psp["id"]):
            errs.append(f"Fill in “{f.get('label') or f['mergeKey']}”. The record has no value for it.")
    if not str(env.get("subject") or "").strip():
        errs.append("Add an email subject.")
    return errs


def for_signer(env: dict, r: dict) -> dict:
    """What one recipient's browser may see: no other person's contact details,
    codes or unfinished entries, and no staff-only bookkeeping."""
    people = {x["id"]: x for x in env["recipients"]}
    shown = []
    for f in env["fields"]:
        g = {k: v for k, v in f.items() if k != "senderValue"}
        owner = people.get(f["recipientId"], {})
        if f["recipientId"] != r["id"] and not f.get("readOnly") and owner.get("status") not in DONE:
            g["value"] = ""
        shown.append(g)
    recips = []
    for x in env["recipients"]:
        y = {k: x.get(k) for k in ("id", "name", "action", "order", "color", "status", "roleName", "hostName", "signedAt")}
        y["email"] = ""
        if x["status"] in DONE:
            y["signature"] = x.get("signature")
        if x["id"] == r["id"]:
            y.update({k: x.get(k) for k in ("email", "privateMessage", "language", "consentAt", "deliveredAt", "signature", "declineReason")})
        recips.append(y)
    keep = ("id", "title", "status", "documents", "subject", "message", "signingOrder", "expiresAt", "sentAt", "completedAt", "voidReason", "carrier", "selfSign", "createdAt", "disclosure")
    out = {k: env.get(k) for k in keep}
    out["documents"] = [{k: d.get(k) for k in ("id", "name", "pages")} | {"source": "pdf", "blobId": d["id"]} for d in env["documents"]]
    out.update(recipients=recips, fields=shown, audit=[], comments=env.get("comments") or [], sender=env.get("sender") or {}, driverName="",
               certificate=env.get("certificate"), version=2)
    return out
