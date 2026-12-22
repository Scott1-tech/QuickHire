# Connecting QuickHire integrations

QuickHire reads all integration credentials from **environment variables** on
the server (Railway → *Variables*, or `docker run --env-file`). The backend does
**not** read a `.env` file at runtime, so set them in your deployment
environment and redeploy. With no variables set, every integration runs in a
safe **demo mode** (simulated sends, sample FMCSA data) so the UI keeps working.

After setting variables and redeploying, open **Settings** in the app — each
integration card shows a green **Connected** dot when its variables are
detected. The status is pulled live from the backend when the page loads.

---

## 1. Connect your RingCentral numbers (SMS, calls, voicemail)

QuickHire uses RingCentral's **JWT (server-to-server) auth** — no interactive
login, ideal for a backend.

### Get the credentials
1. Sign in at <https://developers.ringcentral.com> with your RingCentral admin
   account.
2. **Console → Apps → Create App → REST API App.**
   - Auth type: **JWT auth flow**
   - Scopes: **SMS**, **RingOut**, **Read Messages**, **Edit Messages**,
     **Read Call Log**, **Read Call Recording**, **Read Accounts**
     (add **Webhook Subscriptions** if you want inbound messages).
3. After creating it, copy the **Client ID** and **Client Secret**.
4. **Credentials → JWT** (or *Console → Credentials*) → **Create JWT** for your
   user, scoped to this app → copy the JWT token.
5. Note the RingCentral phone number you'll send from, in E.164 format
   (e.g. `+12145551000`).

### Set these variables, then redeploy
| Variable | Value |
|---|---|
| `RINGCENTRAL_CLIENT_ID` | App Client ID |
| `RINGCENTRAL_CLIENT_SECRET` | App Client Secret |
| `RINGCENTRAL_JWT_TOKEN` | The JWT you created |
| `RINGCENTRAL_FROM` | Your sending number, E.164 (`+1...`) |
| `RINGCENTRAL_ACCOUNT_ID` | `~` (default — your own account) |
| `RINGCENTRAL_SERVER` | `https://platform.ringcentral.com` (production) or `https://platform.devtest.ringcentral.com` (sandbox) |

All four of CLIENT_ID, CLIENT_SECRET, JWT_TOKEN and FROM must be present for the
card to show **Connected**.

### Pull in your numbers
1. Go to **Settings → RingCentral**.
2. Click **Sync numbers**. QuickHire calls RingCentral, lists every provisioned
   number on the account, and detects which ones are SMS- and voice-enabled.
   - Existing per-number routing toggles (Receive SMS / Receive calls / default
     outbound) are preserved by phone number.
   - If RingCentral isn't configured yet, Sync leaves the demo numbers in place
     and tells you the env vars are missing.
3. For each number, set **Receive SMS / Receive calls**, assign a user/team, and
   pick one **Default outbound** number. That's the number used when you text or
   call a driver from the Messages page.

### Calling, history and voicemail
Once connected, everyone calls through this one RingCentral user. Each person
enters their own number under **Ring me at** in the phone panel: RingCentral rings
that phone first, then the driver. Recent calls, recordings and voicemail show in
the same panel, and text replies from people on file appear in **Messages**.

### (Optional) Inbound SMS & STOP handling
Add a webhook in RingCentral pointing to:
```
https://YOUR-DOMAIN/api/ringcentral/webhook
```
Inbound texts then appear in **Messages**, and `STOP`/`UNSUBSCRIBE` replies
auto-flag the driver as opted-out.

### Test it
**Settings → RingCentral → Test SMS** sends a real message when connected
(simulated in demo mode).

---

## 1b. In-app calling (RingCentral Embeddable)

Recruiters make and receive calls inside QuickHire: click any phone number (or
the phone button bottom-right / in the top bar), and an incoming call pops up a
card with the driver's name, stage, last note and open tasks. When the call
ends, a short wrap-up (outcome, note, follow-up time like "friday 2pm") logs the
call on the right driver or lead, creates the follow-up task, and — for a brand
new lead that you reached — moves it to the next stage.

This uses **RingCentral Embeddable**, RingCentral's official softphone widget.
It is separate from the server-side JWT app in section 1: it is a *browser* app,
each recruiter signs in with their own RingCentral login, and **no secret is
stored in QuickHire** — only the app's public Client ID.

Without a Client ID the phone runs in **demo mode** (simulated calls, a "Demo
mode — connect RingCentral in Settings" label, and a *Simulate incoming call*
action) so the whole flow can be tried and trained on with no credentials.

### The Calls page
- **History, voicemail, recordings and texts** come from the server-side JWT app in
  section 1, and cover the last 30 days for the RingCentral user who created the
  JWT. It needs **Read Call Log**, **Read Call Recording**, **Read Messages**,
  **Edit Messages** and **SMS**. Everyone signed in to QuickHire sees them.
- Recordings appear only if RingCentral recorded the call. Many states require you
  to tell the driver first.
- **Texts** sends real SMS from `RINGCENTRAL_FROM`. Numbers whose last reply was
  STOP are refused.
- **Call list** lines up your own and unassigned leads one at a time. It never
  dials by itself.
- **Do-Not-Contact** numbers can't be called or texted from QuickHire. The
  RingCentral widget's own dial pad doesn't know about them.

### Create the app (once, RingCentral admin)
1. <https://developers.ringcentral.com> → **Console → Apps → Create App**.
2. Choose a **client-side web app** (browser-based; "3-legged OAuth flow
   authorization code" with PKCE — no client secret is used by Embeddable).
3. **Permissions:** VoIP Calling, Call Control, Read Call Log, Read Messages,
   SMS, WebSocket Subscriptions. (Add Read Contacts / Read Presence only if you
   want those widget features.)
4. **OAuth redirect URI:**
   `https://apps.ringcentral.com/integration/ringcentral-embeddable/latest/redirect.html`
   — *verify in RingCentral's current Embeddable docs; RingCentral occasionally
   changes this path.*
5. Save, then copy the app's **Client ID**. New apps start in the sandbox;
   request production graduation in the console before go-live. The shared demo
   Client ID that ships with Embeddable is rate-limited and **not for
   production**.

### Connect QuickHire
1. **Settings → RingCentral → In-app calling** → paste the **Client ID** →
   **Save**. QuickHire stores it for the whole workspace
   (`PUT /api/ringcentral/embed-config`, admin only) and in the browser.
   Alternatively set `RINGCENTRAL_EMBED_CLIENT_ID` on the server as the default.
2. Pick the **calling mode**:
   - **Browser** — talk through the computer's headset; answer, mute, hold,
     record and transfer right from QuickHire's call panel.
   - **RingOut** — RingCentral rings the recruiter's desk/mobile phone first,
     then connects the driver. Good for recruiters without a headset; in-call
     controls then live on that phone.
3. Pick the **default caller ID** (the numbers come from *Sync numbers* above).
4. Each recruiter clicks **Open phone** and **signs in once**; the status line
   turns green ("Signed in as …"). Allow microphone access when the browser asks.

### How calls are logged
- Every saved call lands on the driver's or lead's activity timeline, in the
  activity log, in the Messages thread (when that contact exists there), and is
  posted to `POST /api/drivers/{id}/call-log` with its RingCentral session id.
- Missed calls are logged automatically, raise a notification, add a "Call
  back" task, and show a red badge on the phone button.
- Only the focused browser tab receives call events
  (`disableInactiveTabCallEvent=1`), so a call is logged once even with several
  QuickHire tabs open.
- **Recordings:** subscribe your RingCentral webhook (section 1) to
  telephony-session events; when a notification carries a recording for a
  session QuickHire logged, the recording id/URL is attached to that call log.
  Set `RINGCENTRAL_WEBHOOK_TOKEN` to the subscription's verification token to
  reject forged notifications. Check call-recording consent laws in the states
  you recruit in (several require all-party consent).

---

## 2. Connect your email inboxes

Pick **one** sending provider. **Resend** is the simplest; **SMTP** works with
Google Workspace, Microsoft 365, or any mailbox.

### Option A — Resend (recommended)
1. Create an account at <https://resend.com> and verify your sending domain
   (add the DKIM/SPF DNS records they give you).
2. **API Keys → Create** → copy the key (`re_...`).
3. Set:

| Variable | Value |
|---|---|
| `RESEND_API_KEY` | `re_...` |
| `EMAIL_FROM` | `recruiting@yourdomain.com` (must be on the verified domain) |
| `REPLY_TO_EMAIL` | where replies should land (optional) |

### Option B — SMTP (Google Workspace / Microsoft 365 / other)
| Variable | Example |
|---|---|
| `SMTP_HOST` | `smtp.gmail.com` / `smtp.office365.com` |
| `SMTP_PORT` | `587` |
| `SMTP_SECURE` | `false` for 587 (STARTTLS), `true` for 465 |
| `SMTP_USER` | full mailbox address |
| `SMTP_PASS` | **app password**, not your normal password |
| `SMTP_FROM` | the From address (often same as `SMTP_USER`) |

> Gmail/Workspace: enable 2-Step Verification, then create an **App Password**
> and use that for `SMTP_PASS`. Microsoft 365: create an app password or use a
> licensed mailbox that allows SMTP AUTH.

Redeploy. **Settings → Email** then shows **Connected**.

### Manage senders & test
- **Settings → Email** lists your sending inboxes — set the default sender,
  signature, and per-inbox toggles.
- **Test send** delivers a real email when connected.
- Unlike phone numbers, mailboxes don't have a "list all inboxes" API, so the
  inbox list here is configured in-app; the provider above is what actually
  delivers the mail.

---

## 3. Is FMCSA working?

Yes. FMCSA lookups run against the official **FMCSA QCMobile / SAFER** API.

- **Without a key:** demo mode returns realistic sample carriers so the UI works.
- **With a key:** real, live carrier data (authority status, safety rating,
  power units, address, phone) by **DOT** or **MC** number.

### Turn on live data
1. Get a free **webKey** at
   <https://mobile.fmcsa.dot.gov/QCDevsite/docs/getStarted> (FMCSA QCMobile).
2. Set:

| Variable | Value |
|---|---|
| `FMCSA_API_KEY` | your QCMobile webKey |

3. Redeploy. **Settings → FMCSA** shows **Connected / API mode**.
4. Verify with **Settings → FMCSA → Test lookup** (queries DOT 998812 live).

The backend correctly reads the nested QCMobile response (`content.carrier`,
fields like `phyZipcode`, `totalPowerUnits`, `allowedToOperate`), so authority
status, address and fleet size populate carrier records and the PEV flow.

> **PSP and the Drug & Alcohol Clearinghouse are *not* part of this** — they
> require the driver's signed consent and separate FMCSA authorization. Public
> SAFER/QCMobile carrier lookup is what's wired here.

---

## 4. PEV — knowing exactly which company you're sending to

When you send a Previous Employment Verification (FMCSA §391.23) from a driver's
profile, the **Send verification** dialog makes the recipient unmistakable:

1. **Recipient card at the top** shows the company you picked from FMCSA — its
   **legal name**, a **Verified** badge, **DOT / MC number**, and **physical
   address** pulled from FMCSA. This is the exact carrier the driver listed and
   the one the request goes to.
2. **"Sending to" line** is channel-aware:
   - **Email** → the destination email address (or a prompt to add one).
   - **SMS** → the phone number on the FMCSA record (or a notice that none is on
     file).
   - **Tenstreet** → routed through the Tenstreet network.
3. **Send is blocked** until the chosen channel has a valid destination, so you
   can't accidentally send into the void.

Because the company is selected via FMCSA DOT/MC lookup, the name, authority and
address are the verified FMCSA record — not free text — so there's no ambiguity
about which employer is being contacted.

---

## 5. Connect your lead sources (Meta, Indeed, Zapier, CSV…)

QuickHire has **one universal intake** that turns leads from any app into

leads on the team's **Leads pipeline**, tagged **Needs review**. The same leads are
listed under **Settings → Lead Sources**.

cards on the **Leads** pipeline, and lists them in the **Lead Inbox**. New leads
belong to no one until someone contacts or assigns them.

Each source posts to the same URL shape:

```
https://YOUR-DOMAIN/api/leads/intake/<source>      # source = generic | meta | indeed
```


> **Leads are never auto-contacted.** A recruiter
> reviews each one; the application link is sent only when they press **Accept**
> (**Convert** in Settings). Do-Not-Contact people can't be accepted. This

> **Leads are never auto-contacted.** They land in the inbox for a recruiter to
> review; the application link is sent only when you press **Send application**. This

> keeps cold-lead SMS on the right side of TCPA. Junk can be **Dismissed**
> without ever contacting the person. Duplicates (same email/phone/lead-id) are
> merged into the existing candidate, not created twice.

Once your workspace has an owner account, a source is **refused until its secret is
set** below. Without that, anyone could post fake leads. `Settings → Lead Sources → Send test lead` injects a
sample lead into the inbox.

### Option A — Generic webhook / Zapier / Make (fastest, works with almost anything)
The catch-all. Zapier and Make have native triggers for Meta Lead Ads, Indeed,
ZipRecruiter, Google/TikTok lead forms and thousands more — point their "webhook"
action at `.../api/leads/intake/generic` and every field maps automatically.

| Variable | Value |
|---|---|
| `LEAD_WEBHOOK_SECRET` | any strong random string |

Send it as the `X-QuickHire-Secret` header (or `?secret=…`). If unset,
leads from this source are refused.

### Option B — Meta (Facebook / Instagram) Lead Ads (native)
1. Create a **Facebook App**, add **Webhooks**, subscribe the Page to the
   **`leadgen`** field. Set the callback URL to `.../api/leads/intake/meta` and a
   **Verify Token** (Meta calls GET with `hub.challenge`; we echo it when the
   token matches).
2. Generate a long-lived **Page / System-User token** with `leads_retrieval`
   (requires App Review for live pages).

| Variable | Value |
|---|---|
| `META_APP_SECRET` | App secret — verifies the `X-Hub-Signature-256` on each webhook |
| `META_VERIFY_TOKEN` | the token you entered when subscribing the webhook |
| `META_PAGE_TOKEN` | long-lived Page token — lets us fetch full lead data from the Graph API |

Meta sends only a `leadgen_id`; with `META_PAGE_TOKEN` set we fetch the actual
name/email/phone/custom answers from the Graph API. (Leads relayed through Zapier
already include the field data and work with just `META_APP_SECRET`.)

### Option C — Indeed Apply (native, partner-gated)
Once you have Indeed Apply / ATS partner access, point it at
`.../api/leads/intake/indeed`.

| Variable | Value |
|---|---|
| `INDEED_WEBHOOK_SECRET` | shared secret (same `X-QuickHire-Secret` header/query) |

### Option D — CSV / bulk import
`POST /api/leads/import` with a `csv` string (or a `rows` array). Column headers
can be named however your export tool named them — the same normalization used by
the webhooks maps them to name/email/phone and keeps the rest as custom fields.

---

## Quick reference — what makes each card "Connected"

| Integration | Required variables |
|---|---|
| RingCentral | `RINGCENTRAL_CLIENT_ID` + `RINGCENTRAL_CLIENT_SECRET` + `RINGCENTRAL_JWT_TOKEN` + `RINGCENTRAL_FROM` |
| In-app calling | Client ID pasted in **Settings → RingCentral → In-app calling** (or `RINGCENTRAL_EMBED_CLIENT_ID`); optional `RINGCENTRAL_WEBHOOK_TOKEN` |
| Email (Resend) | `RESEND_API_KEY` + `EMAIL_FROM` |
| Email (SMTP) | `SMTP_HOST` + `SMTP_USER` + `SMTP_PASS` + `SMTP_FROM` |
| FMCSA | `FMCSA_API_KEY` |
| Lead intake — generic/Zapier | `LEAD_WEBHOOK_SECRET` |
| Lead intake — Meta | `META_APP_SECRET` (+ `META_VERIFY_TOKEN`, `META_PAGE_TOKEN`) |
| Lead intake — Indeed | `INDEED_WEBHOOK_SECRET` |

Set them in your host's environment, redeploy, then open **Settings** to
confirm the green dots.
