# Implementation Update

Dan authorised code and isolated tests on 26/12/2026, but not shared schema activation. The implementation and separate approval steps are in [half-days-migration.md](half-days-migration.md); the unapplied SQL is under `proposed/`. The earlier proposal below is retained as history; its unanswered questions are superseded only where Dan supplied a rule.

# Annual leave: half days and a business-wide default — proposal, not applied

Status: **waiting for Dan's approval.** Nothing here has been run. Preview and the published app share one database, so this
stays outside `drizzle/migrations/` until approved.

## What works today, with no database change

- Leave is stored in hours (`leave_periods.entitlement_hours`, `leave_requests.hours` and `day_hours`), counted from the person's working pattern, with closure days left out.
- My Space → Annual Leave shows every figure in hours and in days at the person's full working day (`src/lib/domain/leave-days.ts`).
- An Owner/Admin adding a leave period can press **Use Standard Allowance**: 1 January to 31 December and, for a full-time pattern, 25 days at that person's full day (200 h at 8 h, 187.5 h at 7.5 h). It only fills the form in. Existing periods, entitlements and balances are never touched, and no period is created for anyone automatically.
- Each person's entitlement is already set per period, so it is configurable per employee.

## What cannot be done without a change

1. **AM and PM half days.** `request_leave(_tenant, _from, _to, _note)` takes whole dates only, `leave_requests` has no column saying which part of a day is taken, and `availability_blocks()` returns whole days, so the Planner, Diary, My Team, timesheet drafts and finance capacity can only block a whole day.
2. **A default the business can change.** There is no column for a business-wide default allowance or leave year; 25 days and 1 January are constants in `leave-days.ts`.

## Rules already written and tested (`leave-days.test.ts`), ready to wire in

- Full day = 1 day and that day's pattern hours; AM or PM = 0.5 day and half that day's hours.
- One date: full, AM or PM. Several dates: first day full or PM, last day full or AM, days between full.
- Weekends, non-working days and closure days cost nothing; a half day cannot fall on one.
- Two requests clash on a shared date unless one is that morning and the other that afternoon.

## Proposed change (additive only; no existing row is rewritten)

```sql
-- 1. Which part of the first and last day is taken. Existing requests stay full days.
alter table public.leave_requests
  add column first_part text not null default 'full' check (first_part in ('full','am','pm')),
  add column last_part  text not null default 'full' check (last_part  in ('full','am','pm'));

-- 2. Business default, used only to pre-fill a new leave period.
alter table public.tenant_calendar_settings
  add column leave_default_days numeric not null default 25 check (leave_default_days >= 0 and leave_default_days <= 366),
  add column leave_year_start_month smallint not null default 1 check (leave_year_start_month between 1 and 12);
```

Functions to replace in the same migration, each starting from the definition installed at the time (see the note in
`codebase-gotchas` about later patches):

- `request_leave(_tenant, _from, _to, _note, _first_part default 'full', _last_part default 'full')`: validate the parts as above, halve the first/last day's hours, store `day_hours` as `{date, hours, part}`, and treat an existing pending or approved request as overlapping unless the shared date is AM against PM. Keep the old four-argument call working.
- `availability_blocks()` keeps returning whole blocked days only (a day with both halves taken, or a full day), so nothing that relies on it changes meaning. A new `availability_part_blocks(_tenant, _from, _to)` returns `(employee_id, day, hours_blocked)` for half days, with the same privacy rule (managers see only "unavailable").
- The booking guard that refuses new work on a blocked day must refuse only hours beyond what is left on a half day.
- `leave_calendar_conflicts()`, `reconcile_leave_closures()` and `cancel_leave()` read `day_hours`, so they need the new shape checked.
- `decide_leave()` needs no change: it approves or declines a request whatever its parts.

App work after the migration: AM/PM choices on the request form, half-day marks in the Leave & Absence calendar, Diary and Planner (reduced capacity rather than a blocked day), draft timesheets, and `tests/db/access_acceptance.sql` extended.

## Policy questions for Dan (not assumed anywhere)

1. Is the 25 days **in addition to** bank holidays? The system treats bank holidays held in the working calendar as closure days that cost no leave, which matches "25 days plus bank holidays".
2. Part-time and part-year entitlement: pro rata by days worked, by hours, or as written in each contract?
3. Carry-over of unused leave into the next year: allowed, capped, or none?
4. Is a half day always half of that day's hours, or fixed AM/PM hours (for example 4 h and 3.5 h)?
5. ERC's standard chargeable day is 8 h, but working patterns default to 7.5 h a day. Should a "day" of leave follow each person's pattern (as now) or always be 8 h?
