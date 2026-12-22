"""The statement a signer must see and accept before signing electronically.

Follows 15 U.S.C. 7001(c)(1): paper option, right and way to withdraw and what
it leads to, scope of the consent, how to update contact details, how to get a
paper copy and its cost, what hardware and software is needed, and consent
given in a way that shows the signer can open the electronic records. The exact
text each person accepted is stored with the envelope and printed in its
certificate. Change VERSION whenever the wording changes.
"""
import hashlib

VERSION = "2026-12"


def build(company: str, email: str, extra: str = "") -> dict:
    company = company.strip() or "The sender"
    text = f"""Electronic Record and Signature Disclosure

{company} ("we") would like to give you documents, notices and copies electronically and to have you sign electronically. Please read this before you agree.

1. You can choose paper. You do not have to receive or sign these documents electronically. To receive them on paper instead, write to {email} before you sign.

2. What your agreement covers. It covers the documents in this envelope, and notices and copies about them. It does not cover any other transaction.

3. You can withdraw. You may withdraw your agreement at any time before you finish signing by choosing "Decline to sign", or by writing to {email}. There is no fee. If you withdraw, we may continue with you on paper, which can take longer. Withdrawing does not undo anything you already signed or received electronically.

4. Paper copies later. After signing you can download the finished documents from the link we email you. You may also ask for a paper copy at any time by writing to {email}. There is no charge.

5. Keep your contact details current. If your email address or phone number changes, tell us at {email}.

6. What you need. A phone, tablet or computer with internet access; a current version of Chrome, Safari, Edge or Firefox; an email account; a program that opens PDF files; and enough storage, or a printer, to keep a copy.

7. By agreeing, you confirm that you could open and read this disclosure electronically, that you can keep or print a copy of it, and that you intend your electronic signature to have the same effect as signing by hand."""
    if extra.strip():
        text += "\n\nAdditional terms from " + company + ":\n" + extra.strip()[:5000]
    return {"version": VERSION, "text": text, "sha256": hashlib.sha256(text.encode()).hexdigest()}
