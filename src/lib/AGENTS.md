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
