-- Removes the professional profile, skills, project experience and Development Pathway storage.
-- Anything people saved there is lost; stored photos must be removed from the employee-photos bucket separately.
drop policy if exists "Person and Owner/Admin read profile photos" on storage.objects;
drop policy if exists "Person and Owner/Admin add profile photos" on storage.objects;
drop policy if exists "Person and Owner/Admin remove profile photos" on storage.objects;
drop function if exists public.employee_photo_access(text);
drop function if exists public.skills_matrix(uuid);
drop function if exists public.employee_profile_projects(uuid, uuid);
drop table if exists public.employee_pathway_levels;
drop table if exists public.pathway_levels;
drop table if exists public.employee_project_experience;
drop table if exists public.employee_skills;
drop table if exists public.employee_memberships;
drop table if exists public.employee_employment_history;
drop table if exists public.employee_career_profiles;
drop function if exists public.employee_experience_guard();
drop function if exists public.employee_on_project(uuid, uuid, uuid);
drop function if exists public.employee_skill_rated_by();
