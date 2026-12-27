# Professional Profile, Skills, Project Experience and Development Pathway

Status: built in preview. **The database change is prepared and not applied**: `proposed/career_profile.sql` (adds only). Until it is
applied and the private `employee-photos` file store is created, the screens show "isn't switched on yet" and save nothing; the CV,
training matrix and the rest of My Space work as before.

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

## To switch on (needs Dan's approval; preview and published share the database)
1. Apply `proposed/career_profile.sql` unchanged.
2. Create the private file store `employee-photos` (JPEG only, 2 MB limit).
3. Verify live by structure and counts only, then move the file reference out of `proposed`.

Rollback: `rollback/career_profile_rollback.sql` (removes the tables and anything saved in them; photos are removed from the store separately).

## Checks
- `tests/db/local/career_profile.py` — private local database, made-up people: 124 checks (roles, tenant separation, photos, matrix scope, linked projects, pathway, business deletion, rollback).
- `src/lib/domain/career.test.ts`, `cv.test.ts` — rules for levels, experience merging, contract type, pathway, matrix cells and CV content.
- `tests/browser/career/check.py [390]` — mocked screens: before/after the update, greyscale photo bytes, CV PDF text and image, matrix, settings, employee denial.
