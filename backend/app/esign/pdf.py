"""Final PDF: burn the answers onto the original pages, append a certificate
of completion, and apply a digital signature that breaks if anyone edits it."""
import base64
import hashlib
import io
import os
import re
import unicodedata
from datetime import datetime, timedelta, timezone

from pypdf import PdfReader, PdfWriter, Transformation
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from .. import config
from . import engine

PAGE_W = 680.0  # display units used by the editor for every page width
BLUE, INK, GREY = (0.12, 0.37, 0.84), (0.08, 0.08, 0.1), (0.43, 0.43, 0.46)

_UNICODE = None
for _p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",):
    if os.path.exists(_p):
        pdfmetrics.registerFont(TTFont("QHUnicode", _p))
        _UNICODE = "QHUnicode"


def _font(text: str, bold: bool = False) -> tuple[str, str]:
    """A font that can show the text, and the text (Cyrillic, accents, ...)."""
    text = re.sub(r"[\r\n\t]+", " ", str(text or ""))
    try:
        text.encode("cp1252")
        return ("Helvetica-Bold" if bold else "Helvetica"), text
    except UnicodeEncodeError:
        if _UNICODE:
            return _UNICODE, text
        flat = unicodedata.normalize("NFKD", text).encode("cp1252", "ignore").decode("cp1252")
        return ("Helvetica-Bold" if bold else "Helvetica"), flat or "?"


def _image(data_url) -> ImageReader | None:
    m = re.match(r"data:image/(png|jpe?g);base64,(.+)$", str(data_url or ""), re.S)
    if not m:
        return None
    try:
        return ImageReader(io.BytesIO(base64.b64decode(m[2])))
    except Exception:  # noqa: BLE001 - a broken image must not lose the contract
        return None


def _fit(c, text, x, y, w, size, color=INK, bold=False):
    font, text = _font(text, bold)
    while size > 5 and pdfmetrics.stringWidth(text, font, size) > w:
        size -= 0.25
    c.setFillColorRGB(*color)
    c.setFont(font, size)
    c.drawString(x, y, text)


def _draw_field(c, f, r, values, fields, s, H, env):
    v = values.get(f["id"])
    x, w, h = f["x"] * s, f["w"] * s, f["h"] * s
    y = H - (f["y"] + f["h"]) * s  # bottom-left corner, PDF space
    t = f["type"]
    if t in engine.SIGN:
        if not v:
            return
        sig = (r or {}).get("signature") or {}
        img = _image(sig.get({"signature": "sigUrl", "initial": "iniUrl", "stamp": "stampUrl"}[t]) or sig.get("sigUrl"))
        if img:
            iw, ih = img.getSize()
            k = min(w / iw, h * 0.86 / ih)
            c.drawImage(img, x, y + (h * 0.92 - ih * k) / 2, iw * k, ih * k, mask="auto")
        else:
            _fit(c, sig.get("initials") if t == "initial" else (sig.get("name") or (r or {}).get("name")), x + 2, y + h * 0.35, w - 4, h * 0.55)
        _fit(c, f"e-Signed {(f.get('filledAt') or '')[:10]} · {env['id'].replace('env_', '')[:8].upper()}", x, y + h + 1, max(w, 90), 4.6 * s, BLUE)
        return
    if t == "drawing":
        if img := _image(v):
            c.drawImage(img, x, y, w, h, mask="auto")
        return
    if t in ("checkbox", "radio"):
        c.setStrokeColorRGB(0.35, 0.35, 0.4)
        c.setLineWidth(0.7)
        if t == "radio":
            rad = min(w, h) / 2
            c.circle(x + w / 2, y + h / 2, rad, stroke=1, fill=0)
            if engine.truthy(v):
                c.setFillColorRGB(*INK)
                c.circle(x + w / 2, y + h / 2, rad * 0.5, stroke=0, fill=1)
        else:
            c.rect(x, y, w, h, stroke=1, fill=0)
            if engine.truthy(v):
                c.setStrokeColorRGB(*INK)
                c.setLineWidth(max(0.9, w * 0.13))
                c.lines([(x + w * .2, y + h * .48, x + w * .42, y + h * .24), (x + w * .42, y + h * .24, x + w * .82, y + h * .76)])
        return
    if t in ("note", "decline", "attachment"):
        return
    if t == "formula":
        n = engine.formula(f.get("formula") or "", engine.numbers(fields, values))
        v = "" if n is None else f"{n:g}" if n == int(n) and abs(n) < 1e6 else f"{n:,.2f}"
    elif t == "approve":
        v = "Approved" if v else ""
    comb = f.get("comb")
    if v and comb:  # one character per printed box
        cell, size, chars = w / len(comb), min(h * 0.62, 12 * s), [ch for ch in str(v) if ch.isalnum() or ch == "•"]
        for i, slot in enumerate(comb):
            if slot == "#" and chars:
                ch = chars.pop(0)
                font, ch = _font(ch, False)
                cw = pdfmetrics.stringWidth(ch, font, size)
                _fit(c, ch, x + cell * (i + 0.5) - cw / 2, y + h / 2 - size * 0.36, cell, size)
        return
    if v:
        size = (f.get("fontSize") or 11) * 0.9 * s
        _fit(c, v, x + 2 * s, y + h / 2 - size * 0.36, w - 4 * s, size)


def flatten(env: dict, docs: dict[str, bytes], attachments: dict[str, tuple[str, str, bytes]]) -> bytes:
    """``docs``: document id -> PDF bytes. ``attachments``: field id -> (name, type, bytes)."""
    values = {f["id"]: f.get("value") for f in env["fields"]}
    people = {r["id"]: r for r in env["recipients"]}
    out = PdfWriter()
    for d in env["documents"]:
        for i, page in enumerate(PdfReader(io.BytesIO(docs[d["id"]])).pages):
            page = out.add_page(page)
            page.transfer_rotation_to_content()
            box = page.cropbox
            W, H = float(box.width), float(box.height)
            mine = [f for f in env["fields"] if f["docId"] == d["id"] and f["page"] == i and engine.visible(f, env["fields"], values)]
            if not mine:
                continue
            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=(W, H))
            for f in mine:
                _draw_field(c, f, people.get(f["recipientId"]), values, env["fields"], W / PAGE_W, H, env)
            c.showPage()
            c.save()
            over = PdfReader(io.BytesIO(buf.getvalue())).pages[0]
            page.merge_transformed_page(over, Transformation().translate(float(box.left), float(box.bottom)))
    for name, kind, data in attachments.values():
        try:
            if kind == "application/pdf":
                out.append(io.BytesIO(data))
                continue
            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=letter)
            _fit(c, f"Attachment: {name}", 40, letter[1] - 50, 520, 10)
            img = ImageReader(io.BytesIO(data))
            iw, ih = img.getSize()
            k = min((letter[0] - 80) / iw, (letter[1] - 120) / ih, 1)
            c.drawImage(img, 40, letter[1] - 70 - ih * k, iw * k, ih * k, mask="auto")
            c.showPage()
            c.save()
            out.append(io.BytesIO(buf.getvalue()))
        except Exception as e:  # noqa: BLE001 - keep the signed pages, note the gap
            print(f"WARNING: e-sign attachment could not be appended: {e}")
    buf = io.BytesIO()
    out.write(buf)
    return buf.getvalue()


def _when(iso) -> str:
    d = engine.parse(iso) if iso else None
    return d.astimezone(timezone.utc).strftime("%b %d, %Y %H:%M:%S UTC") if d else "—"


ACTIONS = {"sign": "Signer", "in_person": "In-person signer", "cc": "Received a copy", "view": "Viewer", "approve": "Approver"}


def certificate(env: dict, signed_hash: str) -> bytes:
    buf = io.BytesIO()
    W, H = letter
    M = 48
    c = canvas.Canvas(buf, pagesize=letter)
    c.setTitle(f"Certificate of Completion - {env['title']}")
    y = 0

    def page(first=False):
        nonlocal y
        if not first:
            c.showPage()
        c.setFillColorRGB(0, 0.42, 0.85)
        c.rect(0, H - 6, W, 6, stroke=0, fill=1)
        _fit(c, "QuickHire e-Sign", M, H - 34, 200, 9, (0, 0.42, 0.85), True)
        _fit(c, f"Envelope ID: {env['id'].replace('env_', '').upper()}", W - M - 200, H - 34, 200, 8, GREY)
        y = H - 62

    def line(text, size=9, color=INK, bold=False, x=M, gap=4):
        nonlocal y
        font, text = _font(text, bold)
        width, cur = W - M - x, ""
        words = [w[i:i + 90] for w in text.split(" ") for i in range(0, max(len(w), 1), 90)]
        for w in words + [None]:
            nxt = f"{cur} {w}".strip() if w is not None else None
            if nxt is not None and pdfmetrics.stringWidth(nxt, font, size) <= width:
                cur = nxt
                continue
            if y < 60:
                page()
            c.setFont(font, size)
            c.setFillColorRGB(*color)
            c.drawString(x, y, cur)
            y -= size + gap
            cur = w or ""

    def section(title):
        nonlocal y
        if y < 110:
            page()
        y -= 10
        line(title.upper(), 8, GREY, True)
        c.setStrokeColorRGB(0.88, 0.88, 0.9)
        c.line(M, y + 5, W - M, y + 5)
        y -= 8

    page(True)
    line("Certificate of Completion", 18, bold=True, gap=12)
    for k, v in (("Subject", env.get("subject") or env["title"]), ("Sender", f"{env['sender'].get('name', '')} <{env['sender'].get('email', '')}>"),
                 ("Sent", _when(env.get("sentAt"))), ("Completed", _when(env.get("completedAt"))),
                 ("Driver / carrier", " · ".join(x for x in (env.get("driverName"), env.get("carrier")) if x) or "—")):
        line(f"{k}: {v}")
    section("Document integrity")
    for d in env["documents"]:
        line(f"{d['name']} ({len(d['pages'])} page{'' if len(d['pages']) == 1 else 's'})", bold=True)
        line(f"SHA-256 as sent: {d['sha256']}", 7.5, GREY)
    line("Signed document (before this certificate)", bold=True)
    line(f"SHA-256: {signed_hash}", 7.5, GREY)
    section("People")
    for r in env["recipients"]:
        line(f"{r['name']} <{r['email']}>", 10, bold=True)
        auth = ["Hosted in person by " + (r.get("hostName") or env["sender"].get("name", "")) if r["action"] == "in_person" else "Personal signing link",
                "access code" if r.get("accessCode") else "", "SMS code" if r.get("smsAuth") else ""]
        line(f"{ACTIONS.get(r['action'], r['action'])} · {' + '.join(a for a in auth if a)}", 8.5, GREY)
        marks = [("Sent", "sentAt"), ("Opened", "deliveredAt"), ("Agreed to electronic records", "consentAt"), ("Identity check passed", "authAt"), ("Signed", "signedAt"), ("Completed", "completedAt")]
        line("   ".join(f"{k}: {_when(r[f])}" for k, f in marks if r.get(f)), 8)
        if r.get("ip"):
            line(f"IP address: {r['ip']}   Device: {r.get('userAgent', '')[:160]}", 7.5, GREY)
        if r.get("delegatedFrom"):
            line(f"Assigned by {r['delegatedFrom']['name']} <{r['delegatedFrom']['email']}>", 8, GREY)
        img = _image((r.get("signature") or {}).get("sigUrl"))
        if img:
            if y < 100:
                page()
            iw, ih = img.getSize()
            k = min(150 / iw, 34 / ih)
            c.drawImage(img, M, y - ih * k + 6, iw * k, ih * k, mask="auto")
            y -= ih * k + 4
        y -= 6
    section("History")
    for ev in env["audit"]:
        extra = f" · IP {ev['ip']}" if ev.get("ip") else ""
        line(f"{_when(ev['at'])}   {ev['actor']}: {ev['detail']}{extra}", 8)
    d = env.get("disclosure")
    if d:
        section("Electronic record and signature disclosure accepted by each signer")
        line(f"Version {d['version']} · SHA-256 {d['sha256']}", 7.5, GREY)
        for para in d["text"].split("\n\n")[1:]:
            line(para.replace("\n", " "), 8, gap=3)
            y -= 4
    section("How to check this document")
    line("Times, IP addresses and hashes above were recorded by the QuickHire server. This PDF carries a digital signature: open it in a PDF reader "
         "with a signature panel, and any change made after signing will be reported there. Each history entry is chained to the one before it "
         f"(final entry {env['audit'][-1]['hash'][:32]}).", 8.5)
    c.save()
    return buf.getvalue()


# ── sealing ──────────────────────────────────────────────────────────────────
def new_seal_key(company: str) -> bytes:
    """A signing key + self-issued certificate, as PKCS#12 bytes."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID

    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "QuickHire e-Sign"), x509.NameAttribute(NameOID.ORGANIZATION_NAME, company[:64] or "QuickHire")])
    start = datetime.now(timezone.utc) - timedelta(days=1)
    usage = x509.KeyUsage(digital_signature=True, content_commitment=True, key_encipherment=False, data_encipherment=False, key_agreement=False,
                          key_cert_sign=False, crl_sign=False, encipher_only=False, decipher_only=False)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(start).not_valid_after(start + timedelta(days=3650)).add_extension(usage, critical=True).sign(key, hashes.SHA256()))
    return pkcs12.serialize_key_and_certificates(b"quickhire", key, cert, None, serialization.NoEncryption())


async def seal(pdf: bytes, p12: bytes, passphrase: bytes | None = None) -> tuple[bytes, bool]:
    """Returns the sealed file and whether an outside clock vouched for the time."""
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.sign import fields, signers

    signer = signers.SimpleSigner.load_pkcs12_data(p12, other_certs=[], passphrase=passphrase)
    if signer is None:
        raise RuntimeError("The e-sign certificate could not be read")
    meta = signers.PdfSignatureMetadata(field_name="QuickHireSeal", reason="Completed with QuickHire e-Sign", certify=True,
                                        docmdp_permissions=fields.MDPPerm.NO_CHANGES)
    if config.ESIGN_TSA_URL:
        from pyhanko.sign.timestamps import HTTPTimeStamper
        try:
            out = await signers.async_sign_pdf(IncrementalPdfFileWriter(io.BytesIO(pdf)), meta, signer=signer, timestamper=HTTPTimeStamper(config.ESIGN_TSA_URL, timeout=15))
            return out.getvalue(), True
        except Exception as e:  # noqa: BLE001 - a signed contract must not wait for a timestamp service
            print(f"WARNING: timestamp service failed, sealing without it: {e}")
    out = await signers.async_sign_pdf(IncrementalPdfFileWriter(io.BytesIO(pdf)), meta, signer=signer)
    return out.getvalue(), False


def join(*parts: bytes) -> bytes:
    w = PdfWriter()
    for p in parts:
        w.append(io.BytesIO(p))
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()
