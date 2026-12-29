# My Diary And Outlook

- My Diary hours/block rules live in domain/diary-plan.ts and mirror the proposed storage in docs/diary, so UI and database enforce the same day boundaries.
- Outlook uses only the supported per-user connector, encrypted user-and-tenant-bound handles and server-minimised meetings, so credentials/private events never enter shared views.

# Plan
- Plan rules live in `domain/plan/`; writes use version-checked `plan_*` functions and proposal appendices freeze in finalisation, so later editing cannot change issued documents.

# Leave
- Native leave rules mirror the database in `domain/leave-native.ts`; all leave writes use authorised `leave_*` functions, so days, approvals and privacy cannot be bypassed by the screen.
- Shared company availability uses only `company_availability`; keep raw leave, sickness, private facts and checklist reads out of shared views.
- Create the private `leave-policies` bucket through the Storage API, never migration SQL; policy files and wording become staff-readable only on explicit release.

# Guidance And River Panel
- Crib card content lives in `domain/crib-cards.ts` with links limited to the person's own menu (`cribFor`); River is never a menu item and the floating panel reuses the gated `RiverChat`, so guidance and the assistant never widen access.

# Library
- Library tables are function-only (`library_*`, migration 0132); screens mirror the steps in `domain/library.ts` but the database decides, so drafts, history and restricted documents never reach people outside them.
- Released revisions and `library_events` are guarded as immutable; change a published document only through a new revision.
- A business's crib card wording lives in `crib_cards` (function-only, Owner/Admin writes); linked Library documents are stored by id and resolved per person to the current issued revision in the database, so a card can never show a document its reader may not open.
- River reaches the Library only through `river_library_*` under the owner-switched `library` scope; only Public/Internal extracts may enter a provider prompt, and Assist returns text without any save path, so River never widens Library access or changes a document.

# People & HR
- Recruitment and offboarding are HR-admin function-only; personal tasks are owner-only even from admins. Keep their reads out of River, global search, shared exports and audit_log, because they hold private material.

# Labour Control
- `domain/labour-control.ts` composes `project_financials()` and `project_labour_signals()` (finance_admin only): burn is approved time only and cost stays separate from selling value, so every screen shows the same commission position.
