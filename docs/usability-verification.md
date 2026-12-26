# OS usability verification — 26 December 2026

## Scope

- Primary creation buttons: **New Projects**, opening the same enquiry form and numbering workflow as before (the form is still **New Enquiry**, and its action **Log Enquiry**).
- Title Case on static UI headings, menus, tabs, buttons, field labels and standalone shortcuts. No global CSS change; sentences, typed data, file names, acronyms, brand names and internal keys stay as they were. Title Case means capitalising the first letter of each space-separated word, including short words (Save And Invite); hyphenated words such as Check-ins retain their established spelling. `src/lib/domain/title-case.ts` and its 5 tests document the rule.
- Disabled project features: `inProjectMenus` in `src/lib/domain/project-files.ts` names the existing active-only presentation rule. The project page uses it for all module tabs and module dashboard cards. Setup still lists the project's disabled modules and its authorised switches; records and permissions untouched. Two new rule tests, and `tests/browser/projects/hidden_features.py` with five checks.
- Annual leave: `src/lib/domain/leave-days.ts` adds the 25-day / calendar-year default and day-to-hour rules (9 tests). **Use Standard Allowance** fills the new-period form only; an Owner/Admin checks and adds it. Existing periods, balances and contractual entitlements never change. It skips years already touched by a period. It only suggests hours for a pattern working at least five days a week; part-time or missing patterns need the agreed figure entering. Uniformly shorter five-day patterns cannot be identified as part-time from the current schema, so the operator must check the contract.
- Half days: not yet available for requesting or approval; the screen says so. The rules for full/AM/PM and partial endpoints are written and tested but not wired into a save. No fake partial request is sent to the whole-day function. The additive proposal is in `docs/leave/half-days-proposal.md`, outside migration history, not applied.

## Limits

- The business-wide configurable default and AM/PM leave both need database work, deliberately held for approval. The current database's leave functions and availability return whole days only.
- Pro-rata entitlement, carry-over, whether contracts include bank holidays and exact AM/PM working hours are unresolved policy, not assumed. Existing bank holidays and shutdowns remain closure days costing no leave; the screen states this separately.
- No real data, invitations, files, emails, providers or deployments were used. All browser checks intercept traffic before navigation with synthetic fixtures. River remains off.

## Checks

Results are recorded below once the runs finish.
