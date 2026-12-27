# Permanent business deletion

Applied 27/12/2026 as `drizzle/migrations/0119_platform_business_deletion.sql` (adds one table and two functions; changed no existing row).
Rollback: `rollback/business_deletion_rollback.sql` (removes the feature; cannot restore a deleted business).
Hardened 27/12/2026 by `drizzle/migrations/0120_platform_business_deletion_hardening.sql`: `platform_delete_business()` is now a short fixed check that hands over to `platform_delete_business_run()`, which holds the original body and cannot be run by any API role. Rollback of that step alone: `rollback/business_deletion_hardening_rollback.sql`.

- Who: database-verified platform administrators only (`is_platform_admin()`); refused for everyone else at the database.
- When: the business must already be suspended and its display name typed exactly.
- What goes: every row in the business tables for that business, the business itself and its record counters, in one all-or-nothing step.
- What stays: sign-in accounts, other businesses, Xero records (a business holding any is refused), all protections.
- Record: `platform_business_deletions` keeps names, who, when and counts; platform administrators read it, nobody edits it.
- Stored files: removed by the server after the business is gone, only inside that business's folder. If removal fails they stay unreadable.
- Recovery: only by restoring a whole-database daily backup (about 14 days) or from an export; stored files are in neither.

Checks: `python3 tests/db/local/business_delete.py` (private database), `src/lib/platform.server.test.ts`, `tests/browser/admin-delete/check.py`.
