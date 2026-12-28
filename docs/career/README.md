# Professional Profile, Skills, Project Experience and Development Pathway

Status: enabled in the existing OS preview on 28/12/2026 through additive migration `0136_career_profile.sql`,
following 124 isolated checks (including rollback). The private `employee-photos` store accepts JPEG up to 2 MB.
No business profile, photo or pathway levels were created. Existing screens are reused; optional ERC levels require an Owner/Admin action.

## What it adds
- Seven tables: `employee_career_profiles`, `employee_employment_history`, `employee_memberships`, `employee_skills`,
  `employee_project_experience`, `pathway_levels`, `employee_pathway_levels`. All carry `tenant_id` with composite links to the person.
- Six functions: `employee_profile_projects()` (linked projects, no money), `skills_matrix()` (same people as `training_matrix()`),
  `employee_photo_access()` (photo path rule), `employee_on_project()`, and two small guards.
- Three stored-file rules on the `employee-photos` store. The store itself is created separately (private, JPEG only, 2 MB).
- Nothing existing is changed, and none of it is written to the history log.

## Who can do what (enforced in the database)
| | The person | Owner/Admin | Line manager | Resource Manager | Other business / platform admin |
|---|---|---|---|---|---|
| Profile, history, memberships, skills, experience, photo | read and edit own | read and edit | none (matrix ratings of direct reports only, read-only) | none | none |
| Pathway levels | read | create, edit, order, remove unused | read | read | none |
| A person's current level | read own | assign, change, clear | none | none | none |

- Skill ratings record who set them (`self` or `admin`) in the database; the screen cannot choose.
- A linked project can be added once per person, only if they are on its team or planned on it, and never changes the project.
- A level never changes anyone's access role and nobody is moved automatically.
- Photos are converted to black and white in the browser before upload, shown with a black-and-white filter and converted again for the PDF.

## P1.03 completion
The prepared SQL was applied unchanged. An index for the project composite foreign key followed in 0137.
The eight ERC career levels are offered by **Add ERC Standard Levels** in Settings > Development Pathway, with confirmation.
They start with blank role/requirements for the owner to define, can be edited/reordered, and never change permissions.
Skill level 5 is labelled Expert / Mentor. Qualifications continue to use the existing training/certificate records.
Managers retain only existing direct-report skill-matrix access; private professional profiles and full CVs are self/Owner/Admin only.

Rollback: `rollback/career_profile_rollback.sql` (removes the tables and anything saved in them; photos are removed from the store separately).

## Checks
- `tests/db/local/career_profile.py` — private local database, made-up people: 124 checks (roles, tenant separation, photos, matrix scope, linked projects, pathway, business deletion, rollback).
- `src/lib/domain/career.test.ts`, `cv.test.ts` — rules for levels, experience merging, contract type, pathway, matrix cells and CV content.
- `tests/browser/career/check.py [390]` — mocked screens: before/after the update, greyscale photo bytes, CV PDF text and image, matrix, settings, employee denial.

P1.03 verification and remaining real steps: `docs/people/P1.03-people-hr.md`.
