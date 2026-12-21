-- Training & Competence matrix: one checked read over the existing training_records. Scope is decided here, before retrieval.
create or replace function public.training_matrix(_tenant uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare v_me uuid; v_admin boolean; v_scope text; v_people jsonb; v_records jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: training is not available to you in this business' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  v_me := public.flag_me(_tenant);

  create temporary table if not exists pg_temp.tm_none (x int) on commit drop;

  with scope as (
    select e.id, e.full_name, e.job_title
    from public.employees e
    where e.tenant_id = _tenant and e.active
      and (v_admin or (v_me is not null and e.id <> v_me and exists (
        select 1 from public.line_managers lm
        where lm.tenant_id = _tenant and lm.employee_id = e.id and lm.manager_employee_id = v_me)))
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'full_name', s.full_name, 'job_title', s.job_title) order by lower(s.full_name), s.id) from scope s), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'employee_id', t.employee_id, 'kind', t.kind, 'title', btrim(t.title), 'status', t.status,
        'completed_on', t.completed_on, 'expires_on', t.expires_on) order by t.employee_id, t.id)
      from public.training_records t join scope s on s.id = t.employee_id
      where t.tenant_id = _tenant and t.status <> 'cancelled' and t.kind in ('course', 'certification')), '[]'::jsonb)
  into v_people, v_records;

  v_scope := case when v_admin then 'all' when jsonb_array_length(v_people) > 0 then 'reports' else 'none' end;
  return jsonb_build_object('scope', v_scope, 'can_edit', v_admin, 'me', v_me, 'people', v_people, 'records', v_records);
end $function$;

revoke all on function public.training_matrix(uuid) from public, anon;
grant execute on function public.training_matrix(uuid) to authenticated, service_role;