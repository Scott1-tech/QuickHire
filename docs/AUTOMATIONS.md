# Automations

Open them in **Tasks → Automations**, or with **Automation** on any pipeline. Owners and
managers write them; everyone can see what they did.

**When:** a card reaches a stage, someone new is added, a card stays too long, nobody has been in
touch, a paper is about to expire, documents are signed, declined, or not signed in time.
**Then:** create a task, send a text, send an email, send documents to sign, give the person to a recruiter.

- A stage change waits at least one minute. If the card is moved back before then, nothing happens.
- Each action happens once per person and occasion, even with several copies of the app running.
- Nobody marked Do-Not-Contact is contacted. New leads are not contacted before a person reviews
  them, and leads get texts only when their consent to texts is recorded.
- Texts go out between 8 AM and 9 PM in the time zone of whoever saved the automation.
- Documents are prepared by an open browser, so they go out while someone on the team is online.
- A time-based automation starts with people who match from now on, unless "Also for people who
  already match" is ticked.
- Something that failed is never repeated by itself. **What they did** shows why, with **Try again**.

**On Vercel** nothing runs between requests: automations run while anyone has QuickHire open, and
otherwise once a day with the scheduled job. On a server that is always on they run every 20 seconds.

**Monday email:** Reports → Email every Monday. Needs email connected on the server.
