-- No row changes. Uncertain entitlement must be explicitly reviewed by HR, not silently converted or assumed.
do $$
declare def text; before text := '  if v_total is null then'; after text;
begin
  def := pg_get_functiondef('public.leave_annual_guard(uuid,uuid,date,date,numeric,uuid)'::regprocedure);
  if (length(def)-length(replace(def,before,'')))/length(before)<>1 then raise exception 'PREREQUISITE_CHANGED: leave annual guard changed'; end if;
  after := $new$  if (ent->'flags') ?| array['no_service_date','legacy_no_pattern','legacy_rounded','uneven_days','pattern_changes','pattern_starts_midyear'] then
    raise exception 'LEAVE_NEEDS_HR: HR must confirm the days for this leave year because a private service date, conversion or working pattern needs review' using errcode='P0001';
  end if;
  if v_total is null then$new$;
  execute replace(def,before,after);
end $$;
-- Managers shown as available approvers must also have an active membership in the same business.
do $$
declare def text; before text := 'lm.approve_leave and m.active and m.user_id is not null';
begin
  def := pg_get_functiondef('public.leave_overview(uuid,uuid,date)'::regprocedure);
  if (length(def)-length(replace(def,before,'')))/length(before)<>1 then raise exception 'PREREQUISITE_CHANGED: leave overview changed'; end if;
  execute replace(def,before,before||' and exists (select 1 from public.tenant_memberships tm where tm.tenant_id=_tenant and tm.user_id=m.user_id and tm.status=''active'')');
end $$;
