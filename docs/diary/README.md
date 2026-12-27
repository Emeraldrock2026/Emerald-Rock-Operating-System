# My Diary, My Team And Personal Outlook

Prepared in main code on 27/12/2026. **No database migration applied; no publication; no live records written; no real Microsoft user consent or calendar request made.** Existing whereabouts, private notes, manager flags, Planner, MySpace, Our Space and admin-first entry remain usable.

## Where To Preview

- My Space → My Diary (the existing `people/me?section=diary` page).
- Resources → Team Workload → **Where And When**. A current line manager without team-wide access can open the same `/team` address for their direct reports only, or its My Team local link once the database confirms reports exist.
- Pre-migration the diary shows Monday–Sunday with a view-only grid and a clear notice; whereabouts, notes and flags continue to work. New hours/private blocks and shared hours cannot save or display until the My Diary storage exists (applied 27/12/2026).
- Outlook says its private connection storage is not switched on until the separately proposed Outlook storage is approved. It does not contact Microsoft in that state.

## Implemented Behaviour

- Seven Monday–Sunday columns on desktop, mobile individual-day switch; sticky day headers; the existing six whereabouts with consistent colour dots/tags, detail, text labels and keys.
- 22 half-hour slots from 07:00 to 18:00. Private blocks can be created by click/keyboard or a contiguous mouse selection, edited, moved by date/time or half-hour nudges and deleted. Notes remain private. Lunch and non-working time are distinctly shaded.
- Hours are entered deliberately, never invented on load: start 07:00–09:00 inclusive on half-hour steps; eight working hours plus one continuous lunch of at least one hour; lunch inside the day with at least half an hour's work before and after; finish ≤18:00. Non-working days hold no times. Weekends are off by default; unset weekdays say Hours Not Set.
- Explicit weekday pattern copy identifies existing plans before replacement. Copy Last Week's Hours fills only empty days, with ignore-duplicate semantics so another tab's newly saved day is protected. It never copies private tasks, notes or meetings.
- Existing project bookings, availability, leave/closure context and flags remain read-only or on their existing paths.
- My Team keeps 1/4/8 weeks; the shared-days table uses a full label or compact location code with accessible label and a day-detail dialog. It refreshes every 30 seconds while open and on focus. Only location, planned hours/lunch and first OS sign-in are shared.
- The first OS sign-in is derived from trusted authentication data, not a browser time, and accepted only on a fresh sign-in within two minutes. No reload/refresh/backfill and no attendance interpretation. A missing claim or offline/delayed capture gives no record, never a guessed time. Real account capture is not yet verified because the storage is unapplied.
- Outlook uses the supported per-person connector, as Dan selected, **not custom MSAL/SPA auth**. GET-only personal calendarView with delegated Calendars.ReadBasic; window-driven connection/reconnection, explicit disconnect, refresh, automatic week/load/focus and five-minute refresh while open. Recurring occurrences, cancellations, overlapping lanes, all-day events and UK DST are handled. Private/confidential titles are reduced to Busy on the server. Meeting data is not persisted, appears only in the person's diary and is cleared on sign-out. The encrypted connection handle persists until explicit Disconnect, so this supported alternative is not a wholly ephemeral browser-token flow.

## Applied To Live (27/12/2026)

Dan approved both storage changes by name on 27/12/2026. Each was applied byte-for-byte through the migration workflow, with nothing else:

- `drizzle/migrations/0122_my_diary.sql` — diary_day_plans, diary_blocks, os_sign_ins; diary_block_guard, record_os_sign_in, diary_team_days. Rollback: docs/diary/rollback/my_diary_rollback.sql (irreversibly deletes saved hours, blocks and sign-in records).
- `drizzle/migrations/0123_outlook_connections.sql` — server-only app_user_connections. Rollback: docs/diary/rollback/outlook_connections_rollback.sql (people must reconnect).

Live verification: `tests/db/my_diary_acceptance.sql` — 120 checks with made-up businesses and people in one statement that always ends by raising, so nothing is kept (run through the privileged query tool; expect `RESULT passes=120 fails={}`). Afterwards: no test businesses, members or people, audit log count unchanged (83), history 124 entries, Outlook storage empty. Professional Profile and SharePoint storage remain unapplied and separate.

Preview and the published app share this database, so the storage is live for both; only the preview code uses it until Dan chooses to publish.

## Microsoft Activation Steps

The workspace client **Emerald Rock OS – Outlook** is now linked to this project with offline access enabled. Its public Application (client) ID is `58854374-cbb0-4299-bf35-3c7b99961020`; its account selector is currently `common`.

- Register **this exact provider callback**, not SPA app addresses, in its Microsoft Entra OAuth application:
  `https://connector-gateway.lovable.dev/api/v1/app-users/oauth2/callback`
- The supported alternative requires **no Entra SPA redirect URI** and no public MSAL configuration in OS code. The OS popup returns at `/api/public/oauth/outlook/return`; the Microsoft provider sees only the connector callback above.
- Grant delegated `Calendars.ReadBasic` (no write or application-wide calendar permission). Consent also requests openid, profile, email and offline_access so the connector can maintain the user's grant. No Mail scopes are requested.
- If the Entra registration is single-tenant, its workspace connector Directory (tenant) ID must be that tenant's GUID rather than `common`. Personal Microsoft accounts need an Entra registration whose supported account types include them. These registration settings have not been independently verified here.
- The encrypted storage is live. A linked active employee manually chooses Connect Outlook in their own diary. Do not do real consent or calendar reads as part of development without Dan's separate permission.
- Per-person connector credentials are provisioned and stored server-side by Lovable; none are printed or browser-configured. The app is prepared but has not exercised actual Microsoft OAuth or calendar responses.

Sources: [Microsoft calendarView and least-privileged Calendars.ReadBasic](https://learn.microsoft.com/en-us/graph/api/user-list-calendarview?view=graph-rest-1.0); [authentication AMR claims](https://supabase.com/docs/guides/auth/jwt-fields); Lovable's delivered App User Connector guides.

## Verification

- Private local PostgreSQL: My Diary 121 checks; Outlook storage 13 checks. Synthetic businesses/users only, local Unix socket, no hosted variables. Hours ranges, self-only private tasks, current line-manager scope including no approval grants, revoked/inactive/suspended/cross-tenant refusals, trusted first sign-in rules, no browser sign-in writes, business deletion compatibility and rollback verified.
- Browser: 17 scenarios at each of 1280 light, 390 light and 1280 dark (51 checks). `python3 tests/browser/my-diary/check.py 1280` and `390`; dark appearance with `1280 dark`. Fully mocked auth/data/Outlook; all writes in script memory, no live requests. Flexible hours, weekdays/weekend state, blocks/save/reload/move/delete, overlap refusal, locations, copy-preserve, Outlook connect/private/cancelled/all-day/overlap/refresh/week change/periodic/disconnect, shared-data minimisation, 30-second refresh and 1/4/8-week details.
- Pure rule/server tests beside implementation cover hour/day rules, copy, block overlap, trusted sign-in call, Outlook UK DST and pagination/credential classification, encryption/tamper protection, callback source/origin/user/tenant binding, active staff guard and unconfigured behaviour.
- Full rule/server suite: 1,392 tests passed across 122 files; current platform build/typecheck reports clean.
- Existing admin landing browser regression: 28 synthetic scenarios, desktop/mobile. Our Space regression: 21 synthetic scenarios at 1280.
- Independent privacy review returned no critical or high-severity findings. Later small cancellation, time-selector and scroll-boundary fixes were tested locally.
- Not yet verified with a real account: first OS sign-in capture on a real fresh sign-in, real Outlook consent and calendar reads, the Entra registration's callback/permission/account-type settings, and the published runtime.

## Outlook action and states (27/12/2026)

- One compact Outlook action sits directly under the week controls in My Diary (My Space → My Diary is the only entry point; Owner/Admins use the same page). It is never hidden.
- `outlookStatus` returns `ready`, or its own cause: `connector` (the app's Outlook link or its keys are absent), `storage` (the connection table is missing), `profile` (login not linked to an active person) or `member`. A failed check is shown as a failed check with Check Again, never as a set-up fault and never as connected. The check re-runs on return to the window.
- The diary uses the supported per-person client from its first render. Browser checks run that client (no stand-in) for every state, the sign-in window opening on the click, a blocked pop-up and a refused start.
- The proof binding the one-time code to the person and business stays in the opening page and is no longer carried in the return address.
- Verified without Microsoft sign-in: the four server keys are present in the running preview (names only), the store answers the server and is empty, and Lovable's connection service returned a Microsoft sign-in address for the registered directory, the gateway callback and `openid profile email offline_access Calendars.ReadBasic`. Consent and a calendar read remain unexercised.
