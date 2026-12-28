# My Diary And Outlook

- My Diary hours/block rules live in domain/diary-plan.ts and mirror the proposed storage in docs/diary, so UI and database enforce the same day boundaries.
- Outlook uses only the supported per-user connector, encrypted user-and-tenant-bound handles and server-minimised meetings, so credentials/private events never enter shared views.

# Plan
- Plan rules live in `domain/plan/`; writes use version-checked `plan_*` functions and proposal appendices freeze in finalisation, so later editing cannot change issued documents.
