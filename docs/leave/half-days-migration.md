# Leave Policy And Half Days — Activation Gate

> **Status, 27/12/2026 — APPLIED to the shared Lovable Cloud database with Dan's approval.** The reviewed file was applied byte for byte as `drizzle/migrations/0116_leave_policy_half_days.sql` through the migration tool (one transaction; its prerequisite fingerprints of all eight replaced functions matched immediately beforehand). The text below describes the gate as it stood before approval and is kept for the record; where it says "unapplied" or "proposed", read "applied". The rollback file now lives at `docs/leave/rollback/leave_policy_half_days_rollback.sql` and has **not** been run.
>
> Approved set-up applied the same day to **Emerald Rock Consultancy only** (tenant `5ee27623-…`): 32 official England and Wales bank holidays for 2026–2029 from https://www.gov.uk/bank-holidays.json (fetched 27/12/2026; includes the 28/12/2026, 27–28/12/2027 and 03/01/2028 substitute days), calendar coverage 01/01/2026–26/12/2029, and a saved policy of 25 days, leave year from 1 January, half days allowed. Both are in the audit trail with no named actor and a note that the development agent applied them on the owner's instruction. No leave period, request, balance or personal allowance was created or changed: the one existing 2026 period (200 h) and the one pending request in the suspended pre-launch archive are exactly as before, and that request reads as full days. No other business received holidays or a policy; they keep the standard policy read-only and must import their own calendar before new requests.
>
> Not verified on the shared database: behaviour as a signed-in person (the agent cannot sign in as anyone). Verified instead: structure, grants, policies and row counts by read-only query; refusal of every signed-out request to the new tables and functions through the public API; and the same SQL in the private database (145 checks). One existing record to review, unchanged by this work: an employee's working pattern from 23/12/2026 is 0 hours on every day, so leave requested after that date would cost nothing and a half day would be refused.


Code is implemented; **the shared database has not been changed**. The two SQL files in `docs/leave/proposed/` are deliberately outside `drizzle/migrations/` and its journal. Nothing imports or auto-applies them.

## What The Code Supports

- Default full-time allowance: 25 days, 1 January–31 December, **plus separate paid England/Wales bank holiday closures**. The policy is a starting point for a new period; no period is created automatically. An Owner/Admin may configure days, start month and whether new half-day requests are allowed.
- Fewer than five working days: the same number of weeks of the person's own working week (`policy days / 5 × weekly pattern hours`), rounded **up** to a quarter hour. A five-day shorter-hours pattern receives the policy's days at its own full day. An explicit employee allowance replaces the suggestion without further pro-rating. No part-year calculation, carry-over or contractual bank-holiday adjustment is invented. Existing contractual hours always remain authoritative.
- One date: Full Day, Morning (AM), Afternoon (PM). A range may start PM and end AM; intervening working days are full. Half = half that day's effective pattern hours. Weekends/nonworking/closure dates cost no leave. A half on a nonworking or closure date is refused.
- Pending + approved requests reserve the allowance. AM+PM on one date is allowed; same slot or full overlap refused under the existing per-person transaction advisory lock. Approval/decline/withdraw/cancel still operates on the entire request and preserves no-self-approval, role and version rules.
- Approved halves reduce daily availability across Planner, Diary, My Team, overview and timesheet capacity; pending halves do not. Morning+afternoon approved is a whole day blocked. Existing bookings remain visible; new/increased work above the free half is refused. Draft timesheets skip a day's bookings if they exceed half-day availability, never silently turn those booked hours into worked time.
- Calendar and approvals show AM/PM. Shared calendar says only “Unavailable”, never HR details. HR allowance overrides stay person/Owner-Admin only and are never audited.

## Holidays And Coverage

Source: [GOV.UK official bank holiday JSON](https://www.gov.uk/bank-holidays.json), checked 26 December 2026. It included England/Wales 2021–2029, including 28 December 2026 (Boxing Day substitute), 27/28 December 2027 (Christmas/Boxing substitutes), and 3 January 2028 (New Year substitute). The unchanged public dates for 2026–2029 are a test fixture only, not a runtime calendar. No annual dates are extrapolated.

Use existing **Settings → Working Calendar** official validated preview/import for England and Wales. New requests under the proposed schema are refused without imported dated coverage for the request year(s), wrong region, or unknown years. The import's first/last year represents that published calendar's coverage through 31 December; it never covers a later unknown year. An added closure overlapping a prior request uses the existing explicit reconciliation, never silent repricing. Closure overlaps count once. A holiday on a part-timer's nonworking day gives no extra leave here; if a contract requires a pro-rata bank holiday credit, enter its agreed allowance instead. That contractual rule is not inferred.

## Current Shared Database Fallback

`leave_policy` absent (PGRST202) → read-only standard policy, full-day requests only, no fake allowance persistence. Any other policy error is shown, not silently treated as an old schema. Existing period editing and whole-day requests remain available. With the proposed schema, unknown holiday coverage blocks submission on both UI and server.

## Approval And Deployment

1. Separate Dan approval to apply `leave_policy_half_days.sql` to the shared Lovable Cloud database. Do **not** copy it into automatic migration history or run it during development.
2. Re-read the target function definitions. The file verifies MD5 fingerprints for the exact installed functions before any changes (these matched read-only target checks during development). If changed, rebase from the installed definitions, including later billing/time patches, and rerun private tests.
3. Apply the entire file as one transaction using the approved migration tool. Additive columns default old requests to full days; no existing entitlement, request hours or balance is rewritten. The two new tables are function-write only with explicit grants and RLS.
4. Regenerate database types via the migration tool, then smoke-test as employee, line manager, Owner/Admin, and suspended member with approved isolated fixtures. The current app uses one narrow typed adapter while the shared schema is old.
5. Separate approval for **live data writes**: import the official calendar, configure policy, enter an employee override, add a period or request leave. Do not do these as part of development.
6. Publication remains another gate; no publication has been performed.

## Rollback

`leave_policy_half_days_rollback.sql` is also unapplied. Run as one transaction. It refuses while any AM/PM request is pending or approved: decline/withdraw/cancel such requests only with appropriate live-data approval. It restores exact prior function definitions and grants. It removes policy/override settings and AM/PM columns. Closed half-day requests keep their hours/history but lose the separate first/last-part columns (the saved `day_hours` part remains); export any required records before rollback. Existing leave period hours are never changed. Rollback was exercised in a private test database, not the shared database.

## Local Verification

`python3 tests/db/local/leave_half_days.py` creates a private PostgreSQL 17 database via a local-only Unix socket, replays the 116 existing SQL migration files onto minimal synthetic auth/storage schemas, applies the proposal in a transaction and checks legacy data, permissions, slots, balances, holidays, leap dates, draft time, three real concurrent request pairs and rollback. This is genuine local SQL/RLS/locking testing; **not** hosted-auth or shared-database integration. `tests/db/local/pg.py` strips all hosted PG connection variables. The local shim has no production credentials or records.
