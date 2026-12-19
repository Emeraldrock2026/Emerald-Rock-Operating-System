# Emerald Rock Operating System

Emerald Rock OS — Initial Build Brief

Your role and the product

Build the first working version of Emerald Rock OS, a business management web application for a UK construction planning, programme management and project controls consultancy.

I am the business owner and will develop this application iteratively using Lovable. Make sensible implementation choices, explain essential setup in plain English and ask questions only where a decision materially affects the business workflow.

The immediate objective is to manage projects and allocate staff by day. Later releases will connect resource planning to timesheets, approvals and commercial reporting.

Build functioning workflows backed by persistent data. Do not present simulated functionality as complete.

First build scope

Implement only:

Sign-in and user access.

Employee directory.

Client records.

Project records and budgets.

Daily resource planning.

A simple operational overview.

Do not build timesheets, approval workflows, HR, payroll, accounting integrations, contract registers, property management, subscription billing or AI assistants in this iteration.

Do not add empty navigation items for future modules.

Application structure

Use a responsive desktop-first layout with:

Overview

Projects

Resource Planner

People

Clients

Settings

Optimise the resource planner for a laptop or desktop. On smaller screens, provide a usable list view rather than squeezing a wide planning grid onto the screen.

Use British English, GBP, DD/MM/YYYY dates, Monday-start weeks and Europe/London as the default business timezone. Store audit timestamps consistently and display them in the business timezone.

Visual direction

Create a restrained, professional interface suitable for a consultancy director and busy project managers.

This project was built with [Lovable](https://lovable.dev).

## Revised scope (18/12/2026)

The exclusions above applied to the first iteration only. The current aim is a working internal operating system for Emerald Rock Consultancy; selling it to other businesses, subscriptions and billing remain out of scope.

Built since the first iteration: multi-business tenancy and module switches, configurable project modules, the project dashboard, client profiles and appointments, and **Time** (ERC internal release 1):

- Weekly timesheets per person and Monday week, with a draft created once from planned work, planned against actual hours, chargeable, non-chargeable and internal time, private notes kept apart from the client narrative.
- Submit, recall, Owner/Admin approve or return with a reason, resubmit; approved weeks are locked; history and audit.
- Approved-only client worklog by project and date with CSV download; no private notes or rates.
- Project hours review for people with commercial access: approved hours against budget hours.

Built since: internal invoice drafts for hourly work and a Xero CSV file for manual import (Finance, Owner/Admin only), People > My space, leave with a working calendar, line-manager approvals.

Draft CSV, not a live integration: the app prepares a file from a reviewed draft and records that it did so. It is not connected to Xero, does not send, post or sync anything, and cannot tell whether a file was imported. Invoices exist in Xero only after someone imports the file there by hand.

Still not built: a live Xero connection, sent or posted invoices, VAT calculation, payment tracking, payroll, email sending.

## Release checklist (ERC internal release 1)

| Item | Status |
| --- | --- |
| Rule tests (`bunx vitest run src/lib/domain`) | 235 passed on 19/12/2026 |
| Typecheck | Clean on 19/12/2026 |
| Timesheet database checks (`tests/db/timesheets_acceptance.sql`) | 67 passed, rolled back, 18/12/2026 |
| Project hours review database checks (`tests/db/project_hours_review_acceptance.sql`) | 34 passed, rolled back, 19/12/2026 |
| Finance database checks (`tests/db/finance_acceptance.sql`) | 118 passed, rolled back, 19/12/2026 |
| Finance utilisation and forecast database checks (`tests/db/finance_forecast_acceptance.sql`) | 80 passed, rolled back, 19/12/2026 |
| Invoice draft database checks (`tests/db/invoice_drafts_acceptance.sql`) | 61 passed, rolled back, 19/12/2026 |
| Xero export database checks (`tests/db/invoice_export_acceptance.sql`) | 64 passed, rolled back, 19/12/2026 |
| Cash flow database checks (`tests/db/cash_flow_acceptance.sql`) | 167 passed, rolled back, 19/12/2026 |
| Cash flow screens in a browser, desktop and phone | Not done — unverified (component smoke test only) |
| Xero connection database checks (`tests/db/xero_acceptance.sql`) | 70 passed, rolled back, 19/12/2026 |
| Xero sign-in and refresh rules (`src/lib/xero/oauth.test.ts`, `src/lib/domain/xero-sync.test.ts`) | 24 passed with fixtures; no call to Xero |
| Xero balances in the cash forecast, database checks (`tests/db/xero_cash_acceptance.sql`) | 69 passed, rolled back, 19/12/2026 |
| Cash flow database checks re-run after the Xero handoff (`tests/db/cash_flow_acceptance.sql`) | 167 passed, rolled back, 19/12/2026 |
| Xero server steps end to end with a stand-in database and a scripted Xero (`src/lib/xero.server.test.ts`) | 6 passed; no network call |
| Xero settings, reconciliation and cash flow screens in a browser with stand-in data, 1280, 390 and 320 px | 57 checks passed, 19/12/2026 |
| Xero sign-in, organisation choice, refresh and disconnect against real Xero | Not done — unverified (no credentials configured) |
| Earlier database check scripts re-run after this release | Not re-run — unverified |
| Time screens checked in a browser, desktop and phone | With stand-in data only, 144 passed; not checked signed in against real data. Timesheets is switched on for Emerald Rock and off for the other businesses (read 19/12/2026) |
| Xero export screens and downloaded CSV, desktop 1280, phone 390 and 320 | 216 passed with stand-in data, 19/12/2026; file not imported into a real Xero organisation |
| Time module switched on for Emerald Rock by the platform administrator | Not done |
| People linked to their logins in People | Dan Thorpe linked; others not linked |
| Environment: separate test and live environments | One environment only, labelled Test — a separate live environment is not set up |
| Backup and restore demonstrated | Unverified — no restore has been demonstrated |
| Git: changes committed | Committed in the project repository |
| Git: GitHub connection and remote copy | Unverified |
| Published | No — not published |

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/33227cd4-f4b1-569a-b159-ba78dade449c).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Home and navigation (19/12/2026)

Every role lands on a short personal Home (today's date, My day, Outstanding). The business Overview is unchanged and sits in the navigation beside it. One right-hand navigation panel replaces the left sidebar and the tab rows in Settings, Time, project detail and client profile. Checked with rule tests and a mocked browser harness on desktop and phone only; not yet checked signed in against real data, and dark appearance was not visually checked.

## My Day, My Team, My Business (19/12/2026)

The pinned Home button opens My Day (own planned work and outstanding items). My Team (`/team`) shows this week's planned hours per active person against their own working pattern and who needs attention; it needs Resource Planning and a role that sees everyone's plan. My Business is the former Overview, still at `/overview`, now for Owner/Admins and Resource Managers only, with business figures first and account details last. The module list is shown only in Settings → Modules (read-only, Owner/Admin). Checked with rule tests and a mocked browser harness on desktop and phone only; not checked signed in against real data.

## Working calendar, leave and availability (19/12/2026)

Settings → Working calendar (Owner/Admin only) holds the days the business is closed: UK bank holidays for a chosen region, brought in from the official GOV.UK list through a preview-then-confirm step, and company shutdowns. Closure days are non-working for everyone, cost no leave in new requests and are left out of draft timesheets. Approved leave blocks a person's availability and cancelling it releases the days. The planner, My Team, My Business, My Day and the diary show available hours; work already booked on a blocked day is kept and flagged as a clash, and new work on a blocked day is refused by the database. Leave booked before a closure day was added is flagged for an Owner/Admin to reconcile and is never repriced silently. Planners see only who is unavailable, never why.

Not yet done: bank holidays are not refreshed automatically; an individual bank holiday cannot be removed (it would return on the next refresh); Time's own weekly working-hours figure still ignores leave and closure days; leave on someone's behalf.

## Employee CV (19/12/2026)

People → My space → CV, and the same section on a person's page for Owner/Admins, builds a branded A4 PDF with a live preview. Project experience comes only from work the person was actually planned on up to today (work still planned is shown as ongoing, never as finished) and training only from completed courses and certificates. The summary, role and contribution bullets are typed by whoever prepares the CV; nothing is written for them. Choices are held only in the open preview and are never saved or uploaded.

## Line managers and the Approvals centre (19/12/2026)

On a person's page in People, an Owner/Admin can name one active line manager for them and switch on, separately, whether that manager may decide the person's annual leave and whether they may decide the person's timesheets. Only Owner/Admins can change this; Resource Managers cannot. Approvals in the right-hand menu lists pending leave requests and submitted timesheets with the dates, hours and work breakdown needed to decide, and a reason is required to decline or return. Owner/Admins see everything in the business as before; a line manager sees only their direct reports and only for the approvals switched on. Line managers get no other access: no leave records or entitlements, private timesheet notes, diaries, pay, fees or projects they could not already open. Changing or removing the line manager, making them inactive or suspending their login stops their approvals at once. Nobody decides their own leave or time through this route; the existing Owner/Admin and solo-founder self-approval rules are unchanged. Timesheets are offered only while Time is switched on. Time's weekly "available hours" now leave out closure days and booked leave, without altering any hours recorded.

A line manager who cannot open a project sees neither its name nor its work description on a direct report's timesheet.

## Notifications (19/12/2026)

The Approvals destination is now one Notifications and Approvals page, second in the right-hand menu after Home (named "Approvals" for people who decide them, "Notifications" for everyone else) with a count. Every active, linked person sees their own reminders: returned and draft timesheets (while Time is on), their open check-in actions with due dates where set, and training that has expired or expires within 30 days. People who may approve also see the leave requests and timesheets waiting for them on the same page. My Day's Outstanding card shows the same items in short form with direct links, and My Team shows the same approval counts. Nothing is stored: each item is worked out from the live records, so it clears as soon as the thing behind it is done or decided. No emails or phone alerts are sent. A person can see the name of their own line manager and what that manager may decide, without access to the people directory.

Not yet built: email or push notifications, and a signed-in check of these screens against real data.


## People → My space (19/12/2026)

Supersedes the original "no HR data" exclusion for this scope only. Every linked, active person gets My space under People: My diary, Check-ins, Quarterly reviews, Training & development, Annual leave, Personal profile, Payslips and Employment contracts. Owner/Admins administer the shared sections from People → the individual person (never the diary). It is part of core People, so there is no module switch.

- Privacy is enforced in the database and in file storage: the person themselves or an Owner/Admin of that business. Resource Managers and other employees get nothing of anyone else's. Diary entries are readable only by their author.
- Annual leave is in hours. An Owner/Admin sets each person's leave period and entitlement; nothing is assumed. Requests are counted from the working pattern in force on each day. Public and bank holidays are not held and are not deducted automatically. Nobody decides their own leave.
- Payslips and contracts are PDFs (10 MB or less) uploaded by an Owner/Admin to private storage; files are never overwritten or deleted, only withdrawn. No payroll is generated.
- Migrations 0041 and 0042. Checked with `tests/db/my_space_acceptance.sql` (rolled back), rule tests and a mocked browser harness; not yet checked signed in against real data, and a real file upload and download through storage has not been exercised.


## Visual system (19/12/2026)
The owner's ten designs are applied as the look of the whole app, not as data: every page sits under a black masthead with the real date, the area name and an engineering line drawing; desktop has a fixed black menu rail on the right, phones have a slim bar with Home and Menu and a drawer that slides in from the right. Search finds only pages the signed-in person may open; the bell opens Notifications. Settings opens a hub of cards. The drawings were cut from the designs with the sample figures, text and controls removed. No figures, finance screens or course catalogue from the designs were built. Businesses with their own colours keep their logo and colours. Checked with rule tests, typecheck, build and a mocked browser harness on desktop (1440×900) and phone (390×844); not checked signed in against real data.

## Xero read-only connection: setup

Each business connects its own Xero organisation in Settings > Xero. The app only reads sales invoices and payments (`offline_access accounting.invoices.read accounting.payments.read`); it never writes to Xero. This is separate from the manual Xero CSV export and does not use a shared workspace connector.

1. At developer.xero.com create an app of type **Web app**.
2. Add the redirect URI `https://<the address the app is used at>/xero/callback`, exactly: https, no trailing slash, nothing after the path. The preview and the published site have different addresses; use the one owners will connect from, and add each address you use as its own redirect URI in Xero.
3. Copy the Client id and generate a Client secret in the Xero app's Configuration.
4. In Project Settings > Secrets save `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET` and `XERO_REDIRECT_URI` (the same address as step 2). `XERO_TOKEN_KEY` (protects stored tokens) already exists; replacing it makes every business connect again.
5. Open Settings > Xero as an Owner/Admin. It shows which settings are missing and whether the saved callback matches the address in use. Choose Connect to Xero, sign in, tick one organisation, then choose it in the app.
6. In Finance > Xero reconciliation choose Refresh from Xero.

Requirements checked in code: the callback must be this app's own `/xero/callback` over https, written exactly, with nothing after the path (`redirectProblem`), and it is compared with the value stored when the sign-in started; the only scopes requested are `offline_access accounting.invoices.read accounting.payments.read`, so the app cannot create, change or send anything in Xero.

Xero balances in the cash forecast: nothing from Xero is counted until an Owner/Admin ticks an invoice in Finance > Xero reconciliation and confirms. Only what Xero says is still outstanding is forecast (a 1,000 invoice with 400 due adds 400), by Xero's invoice identity, from a copy under 24 hours old. After each successful refresh the balance follows Xero; a paid, voided, missing, disconnected, other-organisation or hand-recorded invoice stops being counted and is flagged, as is a copy older than 7 days. Xero payments are never added to the bank balance; the page says when the balance needs updating.

Limits: GBP sales invoices that are authorised or paid only; other currencies are left out, not converted; all unpaid invoices, plus paid invoices and payments changed in the last 400 days; up to 5,000 records per list per refresh, otherwise the refresh fails and the earlier copy stays; refresh is manual; figures are as at the last refresh; nothing is counted in Cash flow and payments unless chosen as above. Not verified: any real Xero sign-in, refresh or disconnect; Xero's behaviour when a refresh token is reused; how Xero reports an invoice paid by overpayment or prepayment. A renumbered invoice that was also recorded by hand under its old number cannot be detected. Expected-date changes on a Xero balance keep no history. The Xero copy does not refresh on its own.

## Phase 3: business development (first slice)
My Business > Opportunities is an opportunity and tender register for people with commercial access. Each opportunity links to an existing client (optionally a contact and a responsible person) and carries a stage, deadlines, fee excluding VAT, estimated hours, win probability and a next action. Calls, meetings and notes are logged against the client with optional follow-ups. Assigned actions appear on My Day, and each client profile has an "Opportunities & contact log" section.

### Workload forecast
Opportunities > Workload forecast is a read-only view of the next six months (from today): working capacity from dated working patterns less closures and approved leave, hours already booked, hours remaining, and what open opportunities would add, weighted by win probability and with every open opportunity won. Opportunity hours and fees excluding VAT are spread over Mondays to Fridays between the delivery dates and only the part inside each month is counted. Won, lost and no-bid opportunities are left out. Missing inputs are flagged with a link to fix them and never treated as zero. It also explains booked work against secured work not yet booked. It is a workload view, not an invoice, revenue or cash forecast. Checks run 19/12/2026: `tests/db/workload_forecast_acceptance.sql` 23 passed, 0 failed (rolled back); 66 browser checks with stand-in data at 1280 and 390 px.

### Proposal and quotation generator
From an opportunity, people with commercial access can draft a client proposal or quotation: scope, deliverables, assumptions, exclusions, author, date of issue, validity (14 calendar days by default), fee lines (hours x rate or fixed), an explicit VAT treatment and terms. Drafts are saved with version checking and can be previewed as a branded A4 PDF marked "Draft - not for issue". A final copy is stored as Rev A, Rev B and so on and never changes. A business on the numbering standard needs the opportunity's reserved project number before a final copy can be made; the generator never issues one. Internal notes, costs, estimated hours and win probability are never included. Nothing is sent or signed.

Emerald Rock Consultancy also has an optional guided "ERC tender planning" route in the same place: six short steps (contract confirmation note, Schedule 1, scope by stage, estimate of fee and timeline, client information and exclusions, review) with progress, Back/Next and save-and-resume. It starts from ERC's reusable wording with no client, hours or rates filled in; the stage hours and rates are the only source of the fee total. A final copy is refused while a required input is missing, an excluded stage still carries a price, or a [Date]/[Time] placeholder is left. The general proposal form is unchanged and existing drafts only change if someone chooses the steps. Checks run 19/12/2026: `tests/db/proposals_acceptance.sql` 104 passed, 0 failed (rolled back); 162 browser checks of the steps and 72 of the general form with stand-in data at 1280 and 390 px.
- Limits: VAT is either added at 20%, stated as excluded, or not charged with a typed reason; no other rates. Terms are typed or pasted, none are supplied. The PDF uses built-in fonts, so characters outside Western European text print as "?". SVG logos can't be placed in the PDF; the business name is printed instead. There is no client address on the client record, so it is typed on the document.

Totals cover open opportunities only and state how many are left out for a missing fee or probability. Confirming an appointment (final fee and budget hours typed, tick to confirm) marks the opportunity Won and creates one linked Draft project in the same step. Prospective work never reaches the planner, finance or cash.

Checks run 19/12/2026: `tests/db/opportunities_acceptance.sql` 124 passed, 0 failed (rolled back); rule tests in `src/lib/domain/opportunities.test.ts`; 22 browser checks with stand-in data at 1280 and 390 px. Not yet built: editing a recorded activity, reopening a won opportunity. Not verified: anything signed in against real data.

## Project numbering standard (19/12/2026)

Emerald Rock references follow `ERC-YY-NNNN-SECTOR-SERVICE` (ERMS 01 Naming Convention Standards, ERG-STD-ADM-001 P01). Other businesses keep `PREFIX-0001`.

- **Settings > Project numbering** (Owner/Admin): launch review of existing projects, the number register, historic references typed exactly as issued, and explicit confirmation of the next number. Nothing is issued automatically until that confirmation; numbers up to 0559 are treated as used.
- New projects choose a sector and service and take the next number when saved. An opportunity can reserve its number at proposal stage; the project takes the same reference on award. Numbers are never reused.
- Former references (ERC-0001 to ERC-0003) remain searchable on the Projects list and in the register.
- Migration state: 0065 (tables, rules), 0066 (correction to issuing), 0067 (Emerald Rock setup and the three approved references; skipped where the business is absent, safe to re-run).
- Checks run: `tests/db/project_numbering_acceptance.sql` 102 of 103 passed in a rolled-back run (the one failure was the script itself, corrected and that step re-checked alone); rule tests 477; 34 browser checks with stand-in data at 1280 and 390 px.
- Sector and service labels are exactly ERG-STD-ADM-001 P01 sections 5 and 6; BUI and REM are legacy codes shown as "Legacy code in use". Limits: record references issued before the change keep the old project reference; concurrent issue is guarded by a row lock and unique constraints but was not exercised with parallel sessions; nothing was checked signed in against real data.
