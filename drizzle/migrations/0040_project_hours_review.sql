-- Restricted project hours review: lifetime approved project hours against budget hours.
-- Additive. Read-only function; no rates, fees or private notes are returned.
create or replace function public.project_hours_review(_tenant uuid, _project uuid default null)
returns table (
  project_id uuid, project_reference text, project_name text, project_status text,
  budget_hours numeric, approved_chargeable numeric, approved_non_chargeable numeric, approved_hours numeric,
  remaining_hours numeric, draft_hours numeric, submitted_hours numeric, returned_hours numeric,
  first_approved_date date, last_approved_date date
) language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- has_commercial_access covers: active member of an active business, Owner/Admin or a Resource Manager
  -- with the commercial grant, and both Commercial and Clients & Projects switched on.
  if auth.uid() is null
     or not coalesce(public.module_enabled(_tenant, 'timesheets'), false)
     or not coalesce(public.has_commercial_access(_tenant), false)
     or (_project is not null and not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project)) then
    raise exception 'NOT_AUTHORISED: the project hours review needs commercial access' using errcode = 'P0001';
  end if;
  return query
  select p.id, p.reference, p.name, p.status::text, pc.budget_hours,
         coalesce(h.ac, 0), coalesce(h.anc, 0), coalesce(h.ac, 0) + coalesce(h.anc, 0),
         case when pc.budget_hours is null then null
              else pc.budget_hours - (coalesce(h.ac, 0) + coalesce(h.anc, 0)) end,
         coalesce(h.dr, 0), coalesce(h.su, 0), coalesce(h.re, 0), h.first_d, h.last_d
  from public.projects p
  left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id
  left join (
    select l.project_id as pid,
           sum(l.actual_hours) filter (where t.status = 'approved' and l.kind = 'project_chargeable') as ac,
           sum(l.actual_hours) filter (where t.status = 'approved' and l.kind = 'project_non_chargeable') as anc,
           sum(l.actual_hours) filter (where t.status = 'draft') as dr,
           sum(l.actual_hours) filter (where t.status = 'submitted') as su,
           sum(l.actual_hours) filter (where t.status = 'returned') as re,
           min(l.work_date) filter (where t.status = 'approved' and l.actual_hours > 0) as first_d,
           max(l.work_date) filter (where t.status = 'approved' and l.actual_hours > 0) as last_d
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    where l.tenant_id = _tenant and l.kind in ('project_chargeable', 'project_non_chargeable')
    group by l.project_id
  ) h on h.pid = p.id
  where p.tenant_id = _tenant
    and (_project is null or p.id = _project)
    and (_project is not null or pc.budget_hours is not null or h.pid is not null)
  order by p.reference, p.id;
end $$;

revoke execute on function public.project_hours_review(uuid, uuid) from public, anon;
grant execute on function public.project_hours_review(uuid, uuid) to authenticated, service_role;