# Library (controlled documents)

Added 28/12/2026. Menu item between People and My Space, at `/t/<business>/library` (`?tab=`, `?doc=`, `?rev=`).

## What it holds
Controlled documents only: policies, procedures, templates, guidance, work instructions, forms, checklists, plans, manuals, registers,
standards, training materials and external documents. Completed HR and project records stay in their own modules; SharePoint folder
links are untouched; the leave policy stays in People > Leave & Absence and is linked, never copied.

## Storage and access (migrations 0132, 0133)
- Tables `library_settings`, `library_types`, `library_documents`, `library_revisions`, `library_access`, `library_distribution`,
  `library_acknowledgements`, `library_events`. All function-only: no signed-in table rights and no policies.
- Reads: `library_overview`, `library_document`, `library_revision`, `library_summary`. Changes: `library_create`, `library_save_draft`,
  `library_set_file`, `library_assign`, `library_transition`, `library_document_action`, `library_acknowledge`, `library_settings_save`,
  `library_type_save`.
- Insiders (Owner/Admins, owner, author, reviewer, approver) see drafts, history and the audit trail. Everyone else sees only the
  current released revision of an active document: Public/Internal all active members, Confidential chosen roles or people,
  Restricted named individuals only. Public means "may be shared outside by someone's own decision"; there is no anonymous access.
- Released revisions and `library_events` are guarded by triggers and cannot be changed or deleted. Nothing is deleted automatically;
  a retention review only records a decision.
- Files: private bucket `library-files` (25 MB, listed types), path `<business>/<document>/<revision>/<file>.<ext>`; storage policies
  call `library_object_ok` / `library_object_removable`.
- A business's settings and its own copy of the 13 types are created the first time one of its members opens the Library.

## Workflow
Draft > Review > Approval > Publish, with Return For Changes (reason required) at each check. A change description is required to
submit. Publishing sets the issue date and review date and supersedes the previous revision, which stays current until then.
New revision, periodic review, withdraw, archive, reinstate and retention review are on the document page. Author self-approval is
off unless an Owner/Admin switches it on (recorded).

## Exports
`src/lib/library-export.ts` builds Word and PDF in the browser from the revision on show: header (logo and business), reference and
revision, classification, owner, author, approver, issue and review dates, page numbers, and the five pillars for Emerald Rock only.
Unreleased copies are marked uncontrolled. The register exports as CSV including tagged standards and clauses.
References to standards are cross-references; nothing claims certification.

## Tests
- `python3 tests/db/local/library.py` — private PostgreSQL, made-up businesses: 154 checks.
- `src/lib/domain/library.test.ts`, `src/lib/library-export.test.ts`.
- `python3 tests/browser/library/check.py [1280|390]` — 12 checks with every request intercepted.

## Not yet done
- Teams are the three roles plus named people; there is no separate team entity in the OS.
- Reminders are in-app only (bell and Library > Approvals); no emails.
- Exports are generated on demand from the frozen revision rather than stored as files; an attached file is stored as uploaded.
- Custom-branded businesses get their name but not their logo in exports.

## Integration (migration 0134, 28/12/2026)
### Editable crib cards
- `crib_cards` (function-only): one row per business and page key, holding the title, How To and Rules lines and up to six Library
  document ids. Read with `crib_cards()` by any active member; changed only by an Owner/Admin through `crib_card_save()` /
  `crib_card_reset()`, version-checked and written to `audit_log` (`record_table = 'crib_cards'`).
- A linked document is stored by its stable id and resolved on every read to the **current issued revision**, and only for a person
  `library_can_read()` allows. Drafts, withdrawn, archived, confidential and restricted documents are simply absent for everyone else:
  no title, reference or id. The raw selection goes only to Owner/Admins, for the editor.
- Page links and the River question on a card always come from the standard card in `domain/crib-cards.ts`, filtered to the person's
  own menu. Editing changes wording and documents only. Cards exist for Leave, Time, Expenses, Onboarding, Client Onboarding,
  Projects, Proposals, Plan, PlanSure, Finance, Performance, Library and the other main areas.
- The leave policy is not copied: the Leave card points to Leave & Absence, which remains its single released source.

### River and the Library
- A separate scope, `library`, stored per person in `river_library_access` and switched by the verified owner in Control Centre
  (`river_set_library`). It is off for everyone, the owner included, until switched on. Existing `projects`/`integrity` access,
  usage controls and the emergency stop are unchanged; the emergency stop also closes the Library scope.
- `river_library_search()` is local retrieval: the database returns up to five matching sections of current issued revisions the
  person may read (never drafts, superseded, withdrawn or archived documents, never attached files), each with reference, revision,
  section and a 700-character extract. **Find In Library** shows these as they are; no AI provider is involved.
- When the provider is on, only Public and Internal extracts (at most four) are added to River's context, and the answer cites
  reference, revision and section with a link. Confidential and Restricted extracts are returned to the person's screen only.
- Access is rechecked on the server before the provider call and again before the answer is released; an answer is discarded if the
  scope went or a cited document changed. The page rechecks every 10 seconds (`river_library_current`) and clears stale extracts
  and answers. Conversations are still tab memory only.
- **Assist With River** (`assistRiverDraft`, `river_library_draft`): for the author, owner or an Owner/Admin of an open draft with
  the scope on. It returns suggested wording beside the section; it has no code path to save, submit, approve or publish. The
  section's current text is sent only if the author ticks the box AND the document is Public or Internal; otherwise no document text is sent: a Public or
  Internal draft sends the document type, section heading and the author's request, and a Confidential or Restricted draft sends
  only the document type and the request (not even the heading).

### Backup and restore
- Verified privately (`tests/db/local/library_guidance.py`): a logical dump of the test database restored into a new one keeps every
  Library, crib card and River Library row identical, and the immutability guards, function-only access and read rules still apply.
- Not verified, and real limitations: Lovable Cloud's own scheduled backups and point-in-time restore cannot be exercised from
  this project, so their schedule and retention are not confirmed here. Attached files live in the private `library-files` store,
  which a database restore does not bring back; a restored database could therefore reference a file that is missing. Word/PDF
  exports are generated on demand, so they need no backup. A restore of the whole backend also rewinds every other module.

## Tests added
- `python3 tests/db/local/library_guidance.py` — 107 checks (cards, River Library scope, revocation, dump and restore).
- `src/lib/river-library.test.ts` — 21 checks with a stand-in provider.
- `python3 tests/browser/library/integration.py [1280|390]` — 13 checks each.


## Access checks on their own

`tests/db/library_guidance_access.sql` holds the Library, guidance-card and River Library access checks as one read-only query
(catalogue look-ups only), so they run without the older checks in `tests/db/access_acceptance.sql`, which stop earlier on unrelated
historical failures. Every row should say true.
