# QuickHire — Driver Qualification Workdeck

A full-stack CDL driver hiring portal for **National Carrier Xpress Corp**.

A company representative invites a driver (name + email, optional phone). The driver
receives a secure link by email/SMS, fills out the two-step qualification application,
and the company sees every submission in one place — a "workdeck" dashboard.

## How it works

```
Company rep  ──invite (name/email/phone)──►  Driver gets link (email/SMS)
     ▲                                                  │
     │                                                  ▼
Workdeck dashboard  ◄──────── completed application ── Driver fills 2-step form
(view all in one place)
```

## Stack

- **Backend:** Python + FastAPI (`backend/`, run with Uvicorn) — see [`backend/README.md`](./backend/README.md)
- **Storage:** PostgreSQL (one JSONB row per entity) + uploaded files on disk (`data/`)
- **Email:** Resend (primary) / SMTP (fallback) · **SMS:** Twilio REST (optional)
- **Frontend:** static HTML + vanilla JS + Tailwind (CDN), Inter font, brand color `#b01d30`

## Pages

| Route | Purpose |
|-------|---------|
| `/` | **Workdeck dashboard** — invite drivers, see all applications, open submitted details (incl. uploaded docs + signature). |
| `/apply.html?token=…` | **Driver application** — Step 1 (qualification) + Step 2 (consents & signature). Only reachable with a valid invite token. |
| `/docusign` | **DocuSign console** — send offer letters & DOT consents for e-signature. Contracts **auto-fill** from the driver's application (CDL, address, DOB…); the driver only reviews & corrects. Falls back to a fully-demoable simulated mode until `DOCUSIGN_*` is configured. |

## Run locally

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt

# Point at a Postgres instance (defaults to localhost/quickhire):
export DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/quickhire

uvicorn app.main:app --host 0.0.0.0 --port 3000   # http://localhost:3000
```

Open `http://localhost:3000`, invite a driver, copy the generated link, open it in another
tab, complete the form, then watch it appear as **Submitted** in the dashboard.

> Without SMTP configured, invite emails aren't sent — the link is shown in the dashboard
> for you to copy/share. Configure SMTP/Twilio (see `.env.example`) to send automatically.

## Deploy to Railway

1. Connect the repo to Railway (it builds the Python image via `railway.json` → `Dockerfile`).
2. **Add a PostgreSQL** service and set `DATABASE_URL` (Railway's `postgres://` URL works —
   the app upgrades it to the async driver automatically).
3. Set environment variables (see `.env.example`) — at minimum `ADMIN_PASSWORD` and `PUBLIC_URL`.
4. **Add a Volume** mounted at `/app/data` (set `DATA_DIR=/app/data`) so documents
   uploaded before they moved into the database still open.
5. Add SMTP/Resend vars to send invite emails, and Twilio vars to send SMS (both optional).

## Deploy to Vercel

Vercel builds `Dockerfile.vercel`. Nothing on its disk lasts, so all data, including
uploaded documents, is kept in Postgres.

1. In Vercel, **Add New → Project** and import this repository. Leave the build settings alone.
2. Before deploying, add the environment variables `ADMIN_PASSWORD` (long and private) and
   `CRON_SECRET` (16+ random letters and numbers), for **Production** only.
3. Deploy. Until a database is connected, every page says what is missing.
4. In the project's **Storage** tab, create a Postgres database (such as Neon) and connect it to
   **Production**. It must add `DATABASE_URL` or `POSTGRES_URL`. Then redeploy.
5. Open `https://<your-project>.vercel.app/app/` and create the owner account.
6. Set `PUBLIC_URL` to that address without `/app/`, add the other keys from `.env.example`, and redeploy.

Good to know: one upload can be at most 4.5 MB (phone photos are shrunk automatically);
e-sign reminders and expiry run once a day (`vercel.json`); automations run while
anyone has QuickHire open, otherwise once a day (`docs/AUTOMATIONS.md`); uploaded documents count
towards the database's storage.

## Application link sending (email + SMS)

When an admin adds a candidate, the system sends a **unique, non-guessable link**
tied to that candidate's record. Submissions automatically tie back to the right
candidate — no manual matching.

- **Email:** [Resend](https://resend.com) (primary). Set `RESEND_API_KEY` + a verified
  `EMAIL_FROM`. Falls back to SMTP (`SMTP_*`) if Resend isn't configured.
- **SMS:** [Twilio](https://twilio.com). Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
  `TWILIO_FROM`.
- **Both provided → both sent.** Sending to every available channel also acts as
  cross-channel fallback, so one failing channel never leaves the driver with nothing.
- **Links expire after `LINK_TTL_DAYS` (default 14).** Expired links show a friendly
  "contact us for a new one" message instead of a broken form.
- **Resend Link** (candidate detail page) generates a *fresh* token + expiry and re-sends
  — works any time, including after expiration. The old link is invalidated.
- Every send attempt (channel, status, timestamp) is logged to the **Activity tab**, and
  the latest status shows on the detail-page sidebar ("Sent N time(s) via email & sms…").

### SMS compliance (TCPA) — action may be required

- The SMS includes **"Reply STOP to opt out."** STOP/START replies are honored: point
  your Twilio number's inbound Messaging webhook at `<PUBLIC_URL>/api/twilio/inbound`
  (HTTP POST). Opted-out numbers are skipped on future sends.
- ⚠️ **A2P 10DLC registration:** Twilio generally requires registering a Brand +
  Campaign before it will reliably deliver business SMS to US numbers. Complete this in
  the Twilio console — flagging it since delivery may be blocked/throttled until done.

## Several companies on one server

Every company has its own workspace, team, phone numbers and lead sources. The first
account you create belongs to the company that runs the server. Its owners see
**Settings → Companies**, where they add a company and invite its owner. They cannot
see inside another company's workspace.

How the separation works (`backend/app/tenancy.py`, `backend/app/db.py`):

- Every table with company data has an `org_id`. One listener adds it to every query and
  stamps it on every new row, so a route cannot forget it. Code that has not said which
  company it works for gets an error instead of data.
- `backend/tests/test_companies.py` fills one company with data, opens every page as
  another, and fails if anything shows.
- Webhooks have an address per company (`/api/in/<key>/…`, shown in **Settings →
  Connections**). The older addresses still work for the company that runs the server.
- Keys entered in Connections are encrypted with `SECRET_KEY`.

Upgrading from a single-company version happens by itself at the first start: the data is
copied into the new tables, and the old tables are left as they were.

Leads and drivers live in the `people` table. What screens search and count by (stage,
owner, next step, phone…) is copied into indexed columns on every save
(`backend/app/people.py`). Companies with more than 1,500
people (`WHOLE_COMPANY`) are too large for a browser to hold: it then keeps only the people on
screen and asks `/api/people/…` for boards, lists, search, counts and reports
(`web/src/shell/workset.ts`). To run the backend tests against Postgres as well, set
`TEST_DATABASE_URL` to an empty database. `web/e2e/` holds the browser tests.

### Many people at once

- Saving a record locks only that record. Teammates' edits to the same one are merged field by field.
- Tasks, documents, messages, calls and activity grow for years. A browser starts with what is
  open or changed in the last 100 days, and asks for the rest when someone opens a person,
  searches, or presses **Load older** (`/api/workspace/older`, `/api/workspace/about`).
  Messages, calls and activity are a log: the server never deletes them because a browser let go of them.
- On Postgres, run several processes with `WEB_CONCURRENCY`, or separate `QUICKHIRE_ROLE=web`
  and `worker` services. If you use `web`, run at least one `worker`, or reminders and
  automations stop. Copies take turns, so no job runs twice (`backend/app/turns.py`).

## Environment variables

See [`.env.example`](./.env.example). Key ones:

- `ADMIN_PASSWORD` — protects the workdeck dashboard (leave blank only for local dev).
- `PUBLIC_URL` — your deployed URL, used to build invite links.
- `DATA_DIR` — where applications/uploads/opt-outs are stored (point at a Railway Volume).
- `RESEND_API_KEY`, `EMAIL_FROM`, `REPLY_TO_EMAIL` — email invites via Resend.
- `SMTP_*` — email fallback if Resend isn't set. `NOTIFY_EMAIL` — new-submission alerts.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` — SMS invites.
- `LINK_TTL_DAYS` — link expiry window (default 14). `SUPPORT_CONTACT` — shown to drivers.
- `ANTHROPIC_API_KEY` — Molly AI summaries. `TELEGRAM_*` — Documents-tab Telegram send.

## DocuSign e-Signature (offer letters & consents)

Send a driver their offer letter or DOT consent forms for legally-binding
e-signature, tracked back on the candidate record.

- **Auto-fill:** every contract is pre-populated from the data QuickHire already
  collected (name, DOB, address, CDL number/state/class/expiration, phone, email).
  The driver only **reviews and corrects** — they never retype. Missing fields
  (e.g. SSN, which we don't collect) render blank-but-editable and are flagged in
  the console. Implemented with DocuSign prefilled, editable text tabs.
- **Connected to the pipeline:** when an offer letter is signed, the
  "Offer Letter Sent/Signed" checklist step auto-completes and the event lands in
  the candidate's Activity trail. Status updates arrive via DocuSign Connect
  webhooks (or a manual refresh).
- **Simulated by default:** with no `DOCUSIGN_*` env vars set, envelopes are
  created locally and clearly flagged `simulated` so the full
  send → review → sign → complete flow works in dev. Set the env vars (JWT Grant
  auth — see `.env.example`) to flip to real, live signing with no code changes.
- See [`backend/README.md`](./backend/README.md) for the backend layout and API.

## Notes

- The Step 1 form uses native, fully-working controls (date pickers, dropdowns), multi-select
  pills (equipment/endorsements), Yes/No toggles, real file uploads, and dynamically
  add/remove previous employers.
- Step 2 has independent consent checkboxes and a working signature pad (draw or type);
  **Submit** stays disabled until all consents are checked and the signature is confirmed.
- FMCSA SAFER/QC auto-fill is **not** integrated (it requires a paid, credentialed
  connection). Employer fields are manual entry, and the UI says so.
