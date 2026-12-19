-- Employee CV: one allowlisted, read-only source. Only the person themselves or an Owner/Admin.
-- Returns name and job title, past project experience from the person's own allocation history, and completed training.
-- Never returns notes, private profile, leave, reviews, pay, fees, hours, client contacts or projects the caller cannot see.
create or replace function public.employee_cv_source(_tenant uuid, _employee uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_person jsonb; v_projects jsonb := '[]'::jsonb; v_training jsonb; v_history boolean;
begin
  if auth.uid() is null or not coalesce(public.hr_can_view(_tenant, _employee), false) then
    raise exception 'NOT_AUTHORISED: a CV can only be made by the person themselves or an Owner/Admin' using errcode = 'P0001';
  end if;
  select jsonb_build_object('full_name', e.full_name, 'job_title', e.job_title) into v_person
  from public.employees e where e.tenant_id = _tenant and e.id = _employee;
  if v_person is null then
    raise exception 'NOT_AUTHORISED: that person is not in this business' using errcode = 'P0001';
  end if;
  v_history := coalesce(public.module_enabled(_tenant, 'clients_projects'), false)
           and coalesce(public.module_enabled(_tenant, 'resource_planning'), false);
  if v_history then
    select coalesce(jsonb_agg(jsonb_build_object(
             'project_id', x.project_id, 'reference', x.reference, 'name', x.name, 'client', x.client,
             'first_on', x.first_on, 'last_on', x.last_on, 'ongoing', x.ongoing)
             order by x.last_on desc, x.first_on desc, x.reference), '[]'::jsonb)
      into v_projects
    from (
      select p.id as project_id, p.reference, p.name, c.name as client,
             min(a.allocation_date) filter (where a.allocation_date <= current_date) as first_on,
             max(a.allocation_date) filter (where a.allocation_date <= current_date) as last_on,
             -- Still planned after today: shown as ongoing, never as finished.
             bool_or(a.allocation_date > current_date) as ongoing
      from public.allocations a
      join public.projects p on p.tenant_id = a.tenant_id and p.id = a.project_id
      left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
      where a.tenant_id = _tenant and a.employee_id = _employee
        and p.status <> 'draft'
        and coalesce(public.can_view_project(_tenant, p.id), false)
      group by p.id, p.reference, p.name, c.name
      having min(a.allocation_date) filter (where a.allocation_date <= current_date) is not null
    ) x;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'title', t.title, 'provider', t.provider,
           'completed_on', t.completed_on, 'expires_on', t.expires_on) order by t.completed_on desc, t.title), '[]'::jsonb)
    into v_training
  from public.training_records t
  where t.tenant_id = _tenant and t.employee_id = _employee and t.status = 'completed' and t.completed_on is not null and t.completed_on <= current_date;
  return jsonb_build_object('person', v_person, 'projects', v_projects, 'training', v_training, 'project_history', v_history);
end $$;
revoke execute on function public.employee_cv_source(uuid, uuid) from public, anon;
grant execute on function public.employee_cv_source(uuid, uuid) to authenticated, service_role;