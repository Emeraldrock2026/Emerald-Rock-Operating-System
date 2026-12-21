-- Director-controlled project access, follow-up: the rule "no time or expenses on a project you are not assigned to" also holds for lines and expenses
-- that already exist (older drafts made from bookings, or anything left after removal from a team). Existing rows are kept and may still be reduced.
create function pg_temp.patch_fn(_name text, _from text, _to text, _regex boolean) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_new text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  v_new := case when _regex then regexp_replace(v_def, _from, _to) else replace(v_def, _from, _to) end;
  if v_new = v_def then raise exception 'patch %: nothing matched %', _name, _from; end if;
  execute v_new;
end $$;

select pg_temp.patch_fn('save_timesheet',
  '(\n\s+if v_id is null then\s+insert into public\.timesheet_lines \(tenant_id)',
  E'\n    -- A line already on a project the person has not been given access to may only be left as it is or reduced.'
  || E'\n    if v_project is not null and v_id is not null and v_old.project_id is not distinct from v_project'
  || E'\n       and not coalesce(public.can_view_project(v_sheet.tenant_id, v_project), false)'
  || E'\n       and (v_old.work_date <> v_date or v_old.kind <> v_kind or v_hours > v_old.actual_hours'
  || E'\n            or v_old.client_narrative <> v_narr or v_old.activity <> v_act) then'
  || E'\n      raise exception ''PROJECT_NOT_YOURS: you have not been given access to that project; its hours can only be left as they are or reduced'' using errcode = ''P0001'';'
  || E'\n    end if;' || '\1', true);

select pg_temp.patch_fn('submit_timesheet',
  '(\n\s+update public\.timesheets\s+set status = ''submitted'')',
  E'\n  if exists (select 1 from public.timesheet_lines l where l.timesheet_id = _timesheet and l.project_id is not null and l.actual_hours > 0'
  || E'\n             and not coalesce(public.can_view_project(l.tenant_id, l.project_id), false)) then'
  || E'\n    raise exception ''PROJECT_NOT_YOURS: this timesheet has hours on a project you have not been given access to; set them to 0 or ask an Owner/Admin for access'' using errcode = ''P0001'';'
  || E'\n  end if;' || '\1', true);

select pg_temp.patch_fn('save_expense',
  '(\n\s+if _expense is null then\s+insert into public\.expenses \(tenant_id)',
  E'\n  if v_project is not null and _expense is not null and v.project_id is not distinct from v_project'
  || E'\n     and not coalesce(public.can_view_project(_tenant, v_project), false) then'
  || E'\n    raise exception ''PROJECT_NOT_YOURS: you have not been given access to that project; take the project off the expense or ask an Owner/Admin for access'' using errcode = ''P0001'';'
  || E'\n  end if;' || '\1', true);

select pg_temp.patch_fn('move_expense',
  'if _action = ''submit'' and v.status in (''draft'', ''returned'') then',
  'if _action = ''submit'' and v.status in (''draft'', ''returned'') then'
  || E'\n    if v.project_id is not null and not coalesce(public.can_view_project(_tenant, v.project_id), false) then'
  || E'\n      raise exception ''PROJECT_NOT_YOURS: you have not been given access to that project; take the project off the expense or ask an Owner/Admin for access'' using errcode = ''P0001'';'
  || E'\n    end if;', false);

drop function pg_temp.patch_fn(text, text, text, boolean);