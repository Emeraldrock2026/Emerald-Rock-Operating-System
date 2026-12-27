# Our Space and Knowledge Forums

Home (`/t/$tenantId`) is **Our Space**: a greeting, one featured note *From The Founder*, the newest three company updates,
the next three events and one compact Knowledge Forums entry. The earlier Home dashboard is unchanged at `/t/$tenantId/day`
(**My Day Overview** link on Home). Other pages: `/news` (all updates, filter by type), `/events` (upcoming and past),
`/forums` (search and category filter) and `/forums/$topicId` (a discussion and its replies). No new main menu item.

## Status

**Applied on 27/12/2026** as `drizzle/migrations/0121_our_space.sql`, byte-identical to the reviewed proposal (SHA-256 1c1fba14…09f8); rollback in `docs/our-space/rollback/` needs Dan's approval. Verified live with a rollback-only check as the owner, an employee, a signed-in stranger and a signed-out visitor; no test rows kept.
If the tables are ever missing (for example in a fresh copy) Home shows the greeting and the My Day link and the other pages say Our Space isn't switched on.

## Rules (enforced by the database; `src/lib/domain/our-space.ts` only mirrors them)

| What | Read | Write | Edit | Remove |
| --- | --- | --- | --- | --- |
| Founder's note | active staff | the business's recorded owner (`tenants.owner_user_id`) while an Owner/Admin | that author | the founder |
| News, achievement, project, community | active staff | Owner/Admin, Resource Manager | Owner/Admin, Resource Manager | Owner/Admin, Resource Manager |
| Recognition | active staff | any staff member, never of themselves | its author | its author, or a manager |
| Events | active staff | Owner/Admin, Resource Manager | same | same |
| Forum discussions and replies | active staff | any staff member | its author | its author, or a manager (moderation) |

- "Active staff" is an active membership of an active business. Other businesses, platform administrators without a membership,
  invited people who have not joined and signed-out visitors get nothing. There is no client sign-in.
- The author, the author's name (from their own person record), the recognised person's name, reply counts and latest activity
  are set by the database. A login with no active person record cannot post.
- The founder is never a name or an email address in code: each business's own recorded owner is its founder.
- Text is plain text, length-limited, cleaned of control characters and always rendered as text.
- Nothing here is written to the history log. Nothing is sent to anyone: there are no emails or notifications.
- Forum categories: Planning & Project Controls, Asta & P6, NEC & JCT, Lessons Learned, General.

## Checks

- `python3 tests/db/local/our_space.py` — private local PostgreSQL: roles, other businesses, signed-out, founder rule, moderation,
  database-set authors and counts, business deletion, rollback to an identical structure.
- `python3 tests/browser/our-space/check.py [390]` — mocked screens at desktop and phone width.
- `src/lib/domain/our-space.test.ts` — the mirrored rules, safe text, dates.
