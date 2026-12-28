-- Removes the P1.03 recruitment, to-do and offboarding additions and everything saved in them. CV files are removed from the store separately.
drop policy if exists "Recruitment files: Owner/Admin read" on storage.objects;
drop policy if exists "Recruitment files: Owner/Admin upload" on storage.objects;
drop policy if exists "Recruitment files: Owner/Admin remove unused files" on storage.objects;
drop function if exists public.recruitment_object_removable(text), public.recruitment_object_ok(text), public.recruitment_overview(uuid), public.recruitment_vacancy_save(uuid, uuid, jsonb, integer),
  public.recruitment_vacancy_archive(uuid, uuid, boolean, integer), public.recruitment_application_save(uuid, uuid, uuid, uuid, jsonb, integer), public.recruitment_move(uuid, uuid, text, text, integer),
  public.recruitment_handover(uuid, uuid, date, boolean, integer[], integer), public.recruitment_set_cv(uuid, uuid, text, text, integer), public.recruitment_archive(uuid, uuid, boolean, integer),
  public.offboarding_get(uuid, uuid), public.offboarding_start(uuid, uuid, date), public.offboarding_item(uuid, uuid, text, boolean, text, integer), public.offboarding_close(uuid, uuid, text, integer),
  public.recruit_log(uuid, uuid, uuid, text, text, text, text), public.recruit_date(text), public.recruit_person_ok(uuid, uuid), public.recruit_guard(uuid);
drop table if exists public.employee_offboarding, public.personal_tasks, public.recruitment_events, public.recruitment_applications, public.recruitment_candidates, public.recruitment_vacancies;
drop function if exists public.guard_recruitment_events(), public.guard_personal_task();
drop index if exists public.employee_project_experience_project_idx;
