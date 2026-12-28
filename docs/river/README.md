# Current Owner-Only Release

See [activation and security gates](activation.md). This supersedes the earlier all-active-member access and one-line activation instructions below: River now fails closed until verified owner identity and the proposed schema exist. Provider remains off, and unverified credit controls prevent calls even if its choice is changed. The prior Phase 1 details below describe the preserved read-only sources/adapter, not current permission or activation approval.

Library access (28/12/2026): a separate owner-switched `library` scope, local look-up and Assist With River are described in
`docs/library/README.md` under Integration. The provider remains off.

# River — Phase 1 (read-only assistant)

River is the assistant inside Emerald Rock OS. Phase 1 is deliberately small: it reads a narrow, allowlisted context as the
signed-in person, sends one bounded request to a model, and shows the answer. It cannot change, save, send or approve anything.

**State on main:** built and tested with a stand-in model; **the AI connection is switched off** (`RIVER_PROVIDER = "none"` in
`src/lib/river.server.ts`). No real model call has been made, so nothing here claims that generation works.

## Where it lives

| Part | File |
| --- | --- |
| Menu item, area | `src/lib/domain/navigation.ts` (`river`), `src/components/app/app-shell.tsx`, `masthead.tsx` |
| Page | `src/routes/_authenticated/t.$tenantId.river.tsx` (`/t/<business>/river?project=<id>`) |
| Chat UI | `src/components/river/river-chat.tsx` |
| In-memory session | `src/lib/river-session.ts` |
| Who may use it, what it never sees, tiers | `src/lib/domain/river/access.ts` |
| Limits, findings schema, sources, suggestions | `src/lib/domain/river/context.ts` |
| Standing instructions and request assembly | `src/lib/domain/river/prompt.ts` |
| Provider interface and failure wording | `src/lib/domain/river/provider.ts` |
| Access checks, context loading, model adapter | `src/lib/river.server.ts` |
| The two server functions and the allowlisted reads | `src/lib/river.functions.ts` |
| Ask River from a completed check | `src/components/programme-integrity/integrity-{checker,results,extras}.tsx` |
| Result kept for the way back (tab memory only, access rechecked) | `src/lib/integrity-session.ts`, link in `src/components/river/river-chat.tsx` |
| Tests | `src/lib/domain/river/river.test.ts`, `src/lib/river.server.test.ts`, `src/lib/river-session.test.ts`, `tests/browser/river/check.py`, `tests/browser/river/return_journey.py` |

## What River is given

1. **Your access** (always): business name, your role, the areas switched on, how many projects you can open, and the list of things River is never given.
2. **One project you choose** (optional): reference, name, status, workflow stage, on hold, next action and its due date, and whether Programmes is on for it. The next action comes from `commission_overview()`, which already hides it from people who may not see it.
3. **Programme integrity findings** (optional, only at your request and after confirming): the existing bounded `riverContext()` excerpt — failed and Not assessed checks with at most 15 examples each, every string shortened. It is marked session-supplied and unverified. The file itself is never sent.

Never given, for anyone including Owner/Admins: pay, rates and payslips; HR, absence, medical and performance records; fees, costs,
invoices and cash; client contacts, enquiries, proposals and pipeline; stored files; settings and users.

## How access is enforced

- Both server functions use the existing `requireSupabaseAuth` middleware; the user ID comes from the verified session.
- The browser sends a business ID, an optional project ID, the conversation and optional findings. It never sends a role, a module list or a user ID, and none would be read.
- `loadScope` asks the database, as the signed-in person: `is_active_member(tenant)`, then their own membership row, the business status and module switches. Suspended, invited and removed members, strangers, suspended businesses and businesses without Clients & Projects all get the same refusal.
- A project must pass both the row read under row-level security and `can_view_project()`. Anything else is "not available to you", without saying whether it exists.
- Findings must match the strict schema, be within size limits, be bound to the same business and (if labelled) the selected project, and Programmes must be on for the business and that project. Unknown fields are dropped, so nothing can claim to be verified.
- A refusal at any step returns before the provider is called.
- The reads are an allowlisted interface (`RiverReads`). There is no general query, write, storage read, privileged client or outbound fetch in River's server code; a test fails if one appears.

## Prompt safety

- The standing instructions are a constant. Nothing typed and nothing read from a record is added to them.
- All facts go in one `<os_context>` block as JSON with `<` and `>` escaped, so a name cannot close the block. The instructions say every value there is data.
- Bounds: question 2,000 characters; 24 messages accepted, the latest 8 sent; findings 60 KB, 40 checks, 15 examples each; reply capped at 2,500 output tokens. One call per question, no tools, no loops, no automatic retry.
- Answers are shown as plain text. Source links are built by the app from IDs the server returned, never from the model's words.

## Session

The conversation, typed text and attached findings are held in memory for one person in one business. They are never written to
browser storage or the database, and are dropped on sign-out, on switching business, on reload and on Clear chat.

## Turning the AI on (needs Dan's approval)

The project already has the built-in Lovable AI connection used by project health, rebalancing and drawing comparison; River's
adapter uses the same connection with model `openai/gpt-6.1-sol` (no retention on this endpoint). Each question uses workspace AI credits.

1. Dan approves using the built-in AI for River.
2. Change `RIVER_PROVIDER` to `"lovable-ai"` in `src/lib/river.server.ts` (one reviewed line; no secret is typed anywhere).
3. Make one supervised question with a fictional project in preview and confirm the answer, the citation and the AI request log.
4. Publish when ready. The preview and the published app share one backend, but River stores nothing in it.

To use a different provider later, implement `RiverProvider` (one `generate` method) in `river.server.ts` and select it there.
Any key belongs in Project Settings → Secrets, never in chat or code.

## Cost and rate control (strategy, not yet built)

- Now: hard per-request bounds above, one call per question, no retries, Stop cancels the request, and the workspace's AI usage limits and alerts in the project's AI tab.
- Next: a per-business daily question allowance and a per-person allowance counted in a small append-only usage table, with a clear "allowance used" message; an Owner/Admin view of usage. This needs a schema change and is not in Phase 1.

## Business switch (strategy, not yet built)

River currently follows Clients & Projects for every active member. The intended switch is a `river` business module in the existing
`modules` catalogue, turned on per business by the platform administrator like every other module, checked by `module_enabled()` on
the server and by `RequireModule` on the page. It needs one additive migration, so it waits for approval.

## Future permission tiers (documented only)

| Tier | Meaning | State |
| --- | --- | --- |
| `read` | Explain and summarise what the person can already see | **Phase 1** |
| `draft` | Produce text a person copies into a record themselves | Phase 1 does this in chat only |
| `propose_action` | River prepares a specific change (for example a register note) shown as a diff | Not built |
| `approved_action` | A person with the existing right for that change approves the exact proposal; the OS, not the model, performs it through the existing function, with an audit entry naming both | Not built |

Rules for when actions arrive: the model never calls a write; it can only return a structured proposal. Each proposal is re-checked
on the server against the same database rules a person would meet, expires quickly, is bound to the record's current version, and
is carried out only by the existing function for that change after a named person approves it. Sending email, issuing documents,
money, HR and access changes stay out of scope until separately agreed.

## Verified, and not

Verified with fictional data and a stand-in model: see the test files above. Not verified: any real model answer, real customer
data, the published app, and behaviour under real AI errors beyond the mapped cases.
