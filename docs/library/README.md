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
- Crib card and River integration for Library content is the next phase.
