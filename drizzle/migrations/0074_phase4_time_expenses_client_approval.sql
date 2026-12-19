create function pg_temp.patch_fn(_fn regprocedure, _from text, _to text) returns void language plpgsql as $$
declare d text;
begin
  d := pg_get_functiondef(_fn);
  if position(_from in d) = 0 then raise exception 'patch target not found in %: %', _fn, _from; end if;
  execute replace(d, _from, _to);
end $$;

-- 4.1 activity on timesheet lines
alter table public.timesheet_lines add column activity text not null default '' check (char_length(activity) <= 120);
select pg_temp.patch_fn('public.save_timesheet(uuid,integer,jsonb)'::regprocedure, 'v_narr text;', E'v_narr text;\n  v_act text;');
select pg_temp.patch_fn('public.save_timesheet(uuid,integer,jsonb)'::regprocedure, 'v_narr := coalesce(r->>''client_narrative'', '''');', E'v_narr := coalesce(r->>''client_narrative'', '''');\n    v_act := left(btrim(coalesce(r->>''activity'', '''')), 120);');
select pg_temp.patch_fn('public.save_timesheet(uuid,integer,jsonb)'::regprocedure, 'internal_category, actual_hours, private_note, client_narrative)', 'internal_category, actual_hours, private_note, client_narrative, activity)');
select pg_temp.patch_fn('public.save_timesheet(uuid,integer,jsonb)'::regprocedure, 'v_cat, v_hours, v_note, v_narr)', 'v_cat, v_hours, v_note, v_narr, v_act)');
select pg_temp.patch_fn('public.save_timesheet(uuid,integer,jsonb)'::regprocedure, 'or v_old.private_note <> v_note or v_old.client_narrative <> v_narr then', 'or v_old.private_note <> v_note or v_old.client_narrative <> v_narr or v_old.activity <> v_act then');
select pg_temp.patch_fn('public.save_timesheet(uuid,integer,jsonb)'::regprocedure, 'actual_hours = v_hours, private_note = v_note, client_narrative = v_narr', 'actual_hours = v_hours, private_note = v_note, client_narrative = v_narr, activity = v_act');

-- 4.2 expenses
create table public.expense_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  reimburse_rate numeric(6,4) check (reimburse_rate is null or reimburse_rate between 0 and 10),
  recharge_rate numeric(6,4) check (recharge_rate is null or recharge_rate between 0 and 10),
  updated_at timestamptz not null default now(), updated_by uuid, version integer not null default 1);
grant select on public.expense_settings to authenticated;
grant all on public.expense_settings to service_role;
alter table public.expense_settings enable row level security;
create policy "Members read mileage rates" on public.expense_settings for select to authenticated
  using (public.is_active_member(tenant_id) and public.module_enabled(tenant_id, 'timesheets'));

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  expense_date date not null,
  project_id uuid,
  category text not null check (category in ('travel','accommodation','subsistence','materials','training','other')),
  details text not null check (char_length(details) between 3 and 500),
  private_note text not null default '' check (char_length(private_note) <= 1000),
  from_place text not null default '' check (char_length(from_place) <= 120),
  to_place text not null default '' check (char_length(to_place) <= 120),
  miles numeric(8,1) check (miles is null or (miles > 0 and miles <= 2000)),
  mileage_rate numeric(6,4),
  paid_by text not null default 'employee' check (paid_by in ('employee','company')),
  cost_amount numeric(12,2) not null check (cost_amount >= 0),
  vat_amount numeric(12,2) check (vat_amount is null or (vat_amount >= 0 and vat_amount <= cost_amount)),
  reimburse_amount numeric(12,2) not null default 0 check (reimburse_amount >= 0 and reimburse_amount <= cost_amount),
  rechargeable boolean not null default false,
  recharge_amount numeric(12,2) check (recharge_amount is null or recharge_amount >= 0),
  receipt_path text, receipt_name text,
  status text not null default 'draft' check (status in ('draft','submitted','approved','returned')),
  return_reason text, submitted_at timestamptz, decided_at timestamptz, decided_by uuid, self_approved boolean not null default false,
  reimbursed_on date, reimbursed_ref text not null default '', reimbursed_by uuid,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id),
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id),
  check (paid_by = 'employee' or reimburse_amount = 0),
  check (not rechargeable or project_id is not null),
  check (rechargeable or recharge_amount is null));
create index expenses_person_idx on public.expenses (tenant_id, employee_id, expense_date desc);
create index expenses_project_idx on public.expenses (tenant_id, project_id);
create index expenses_status_idx on public.expenses (tenant_id, status);
grant select on public.expenses to authenticated;
grant all on public.expenses to service_role;
alter table public.expenses enable row level security;
create policy "People read their own expenses; Owner/Admins read all" on public.expenses for select to authenticated
  using (public.module_enabled(tenant_id, 'timesheets') and (public.is_tenant_admin(tenant_id)
    or (public.is_active_member(tenant_id) and employee_id = public.current_employee_id(tenant_id))));

create table public.expense_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null, expense_id uuid not null,
  action text not null, actor_id uuid, detail jsonb not null default '{}'::jsonb, occurred_at timestamptz not null default now(),
  foreign key (tenant_id, expense_id) references public.expenses(tenant_id, id) on delete cascade);
create index expense_events_expense_idx on public.expense_events (tenant_id, expense_id, id);
grant select on public.expense_events to authenticated;
grant all on public.expense_events to service_role;
alter table public.expense_events enable row level security;
create policy "Expense history follows the expense" on public.expense_events for select to authenticated
  using (exists (select 1 from public.expenses e where e.tenant_id = expense_events.tenant_id and e.id = expense_events.expense_id));

create function public.log_expense_event(_tenant uuid, _expense uuid, _action text, _detail jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.expense_events (tenant_id, expense_id, action, actor_id, detail) values (_tenant, _expense, _action, auth.uid(), coalesce(_detail, '{}'::jsonb))
$$;
revoke execute on function public.log_expense_event(uuid, uuid, text, jsonb) from public, anon, authenticated;

create function public.set_expense_settings(_tenant uuid, _reimburse numeric, _recharge numeric, _version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v_ver integer;
begin
  if not coalesce(public.is_tenant_admin(_tenant), false) or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: mileage rates are set by an Owner/Admin' using errcode = 'P0001';
  end if;
  if (_reimburse is not null and (_reimburse < 0 or _reimburse > 10)) or (_recharge is not null and (_recharge < 0 or _recharge > 10)) then
    raise exception 'EXPENSE_RATE: a mileage rate is between £0 and £10 a mile' using errcode = 'P0001';
  end if;
  select s.version into v_ver from public.expense_settings s where s.tenant_id = _tenant for update;
  if found then
    if _version is distinct from v_ver then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    update public.expense_settings set reimburse_rate = _reimburse, recharge_rate = _recharge, updated_at = now(), updated_by = auth.uid(), version = version + 1
      where tenant_id = _tenant returning version into v_ver;
  else
    insert into public.expense_settings (tenant_id, reimburse_rate, recharge_rate, updated_by) values (_tenant, _reimburse, _recharge, auth.uid()) returning version into v_ver;
  end if;
  return v_ver;
end $$;

create function public.save_expense(_tenant uuid, _expense uuid, _version integer, _data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid; v public.expenses; v_id uuid; v_date date; v_project uuid; v_cat text; v_details text; v_note text; v_from text; v_to text;
  v_miles numeric; v_paid text; v_cost numeric; v_vat numeric; v_reimb numeric; v_rech boolean; v_rech_amt numeric; v_rate numeric; v_rrate numeric;
  v_status public.project_status; v_today date := public.tenant_today(_tenant);
begin
  v_emp := public.my_timesheet_employee(_tenant);
  if _data is null or jsonb_typeof(_data) <> 'object' then
    raise exception 'EXPENSE_BAD: the expense is incomplete' using errcode = 'P0001';
  end if;
  if _expense is not null then
    select * into v from public.expenses e where e.tenant_id = _tenant and e.id = _expense for update;
    if not found or v.employee_id <> v_emp then raise exception 'NOT_AUTHORISED: you can only change your own expenses' using errcode = 'P0001'; end if;
    if v.status not in ('draft', 'returned') then raise exception 'EXPENSE_LOCKED: this expense has been submitted or approved' using errcode = 'P0001'; end if;
    if v.version is distinct from _version then raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001'; end if;
  end if;
  v_date := (_data->>'expense_date')::date;
  if v_date is null or v_date > v_today or v_date < v_today - 730 then
    raise exception 'EXPENSE_DATE: the date must be today or earlier, within the last two years' using errcode = 'P0001';
  end if;
  v_project := nullif(_data->>'project_id', '')::uuid;
  v_cat := _data->>'category';
  if v_cat is null or v_cat not in ('travel','accommodation','subsistence','materials','training','other') then
    raise exception 'EXPENSE_CATEGORY: choose a category' using errcode = 'P0001';
  end if;
  v_details := btrim(coalesce(_data->>'details', ''));
  v_note := btrim(coalesce(_data->>'private_note', ''));
  v_from := btrim(coalesce(_data->>'from_place', ''));
  v_to := btrim(coalesce(_data->>'to_place', ''));
  if char_length(v_details) < 3 or char_length(v_details) > 500 or char_length(v_note) > 1000 or char_length(v_from) > 120 or char_length(v_to) > 120 then
    raise exception 'EXPENSE_TEXT: say what the expense was for (3 to 500 characters)' using errcode = 'P0001';
  end if;
  v_miles := nullif(_data->>'miles', '')::numeric;
  v_paid := coalesce(nullif(_data->>'paid_by', ''), 'employee');
  if v_paid not in ('employee', 'company') then raise exception 'EXPENSE_BAD: say who paid' using errcode = 'P0001'; end if;
  v_rech := coalesce((_data->>'rechargeable')::boolean, false);
  if v_rech and v_project is null then
    raise exception 'EXPENSE_RECHARGE_PROJECT: an expense recharged to a client needs a project' using errcode = 'P0001';
  end if;
  if v_miles is not null then
    if v_cat <> 'travel' or v_miles <= 0 or v_miles > 2000 or v_miles <> round(v_miles, 1) or v_from = '' or v_to = '' then
      raise exception 'EXPENSE_MILEAGE: mileage is a travel expense with where from, where to and miles (up to 2,000, one decimal place)' using errcode = 'P0001';
    end if;
    select s.reimburse_rate, s.recharge_rate into v_rate, v_rrate from public.expense_settings s where s.tenant_id = _tenant;
    if v_rate is null then
      raise exception 'EXPENSE_MILEAGE_RATE: no mileage rate has been set for this business yet' using errcode = 'P0001';
    end if;
    v_paid := 'employee'; v_cost := round(v_miles * v_rate, 2); v_reimb := v_cost; v_vat := null;
    v_rech_amt := case when v_rech and v_rrate is not null then round(v_miles * v_rrate, 2) end;
  else
    v_rate := null; v_from := ''; v_to := '';
    v_cost := nullif(_data->>'cost_amount', '')::numeric;
    v_vat := nullif(_data->>'vat_amount', '')::numeric;
    if v_cost is null or v_cost <= 0 or v_cost > 1000000 or v_cost <> round(v_cost, 2) then
      raise exception 'EXPENSE_AMOUNT: enter the amount paid, in pounds and pence' using errcode = 'P0001';
    end if;
    if v_vat is not null and (v_vat < 0 or v_vat > v_cost or v_vat <> round(v_vat, 2)) then
      raise exception 'EXPENSE_VAT: the VAT can''t be more than the amount paid' using errcode = 'P0001';
    end if;
    v_reimb := case when v_paid = 'employee' then coalesce(nullif(_data->>'reimburse_amount', '')::numeric, v_cost) else 0 end;
    if v_reimb < 0 or v_reimb > v_cost or v_reimb <> round(v_reimb, 2) then
      raise exception 'EXPENSE_REIMBURSE: the amount to reimburse can''t be more than the amount paid' using errcode = 'P0001';
    end if;
    v_rech_amt := case when v_rech then nullif(_data->>'recharge_amount', '')::numeric end;
    if v_rech_amt is not null and (v_rech_amt < 0 or v_rech_amt > 1000000 or v_rech_amt <> round(v_rech_amt, 2)) then
      raise exception 'EXPENSE_RECHARGE: enter the recharge in pounds and pence' using errcode = 'P0001';
    end if;
  end if;
  if v_project is not null and (_expense is null or v.project_id is distinct from v_project) then
    select p.status into v_status from public.projects p where p.tenant_id = _tenant and p.id = v_project;
    if not found then raise exception 'CROSS_TENANT_REFERENCE: that project is not in this business' using errcode = 'P0001'; end if;
    if v_status in ('draft', 'archived') then raise exception 'PROJECT_NOT_BOOKABLE: expenses cannot be recorded on % projects', v_status using errcode = 'P0001'; end if;
    if not coalesce(public.is_tenant_manager(_tenant), false) and not coalesce(public.employee_allocated_to(_tenant, v_project), false) then
      raise exception 'PROJECT_NOT_YOURS: you can only record expenses on projects you are planned on' using errcode = 'P0001';
    end if;
  end if;
  if _expense is null then
    insert into public.expenses (tenant_id, employee_id, expense_date, project_id, category, details, private_note, from_place, to_place, miles, mileage_rate,
      paid_by, cost_amount, vat_amount, reimburse_amount, rechargeable, recharge_amount, created_by)
    values (_tenant, v_emp, v_date, v_project, v_cat, v_details, v_note, v_from, v_to, v_miles, v_rate, v_paid, v_cost, v_vat, v_reimb, v_rech, v_rech_amt, auth.uid())
    returning id into v_id;
    perform public.log_expense_event(_tenant, v_id, 'created', jsonb_build_object('cost', v_cost));
  else
    v_id := _expense;
    update public.expenses set expense_date = v_date, project_id = v_project, category = v_cat, details = v_details, private_note = v_note, from_place = v_from,
      to_place = v_to, miles = v_miles, mileage_rate = v_rate, paid_by = v_paid, cost_amount = v_cost, vat_amount = v_vat, reimburse_amount = v_reimb,
      rechargeable = v_rech, recharge_amount = v_rech_amt, updated_at = now(), version = version + 1
    where tenant_id = _tenant and id = _expense;
    perform public.log_expense_event(_tenant, v_id, 'saved', jsonb_build_object('cost', v_cost));
  end if;
  return v_id;
end $$;

create function public.attach_expense_receipt(_tenant uuid, _expense uuid, _version integer, _path text, _name text) returns integer
language plpgsql security definer set search_path = public as $$
declare v public.expenses; v_emp uuid := public.my_timesheet_employee(_tenant); v_ver integer;
begin
  select * into v from public.expenses e where e.tenant_id = _tenant and e.id = _expense for update;
  if not found or v.employee_id <> v_emp then raise exception 'NOT_AUTHORISED: you can only change your own expenses' using errcode = 'P0001'; end if;
  if v.status not in ('draft', 'returned') then raise exception 'EXPENSE_LOCKED: this expense has been submitted or approved' using errcode = 'P0001'; end if;
  if v.version is distinct from _version then raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001'; end if;
  if _path is not null and (_path !~ ('^' || _tenant::text || '/' || v_emp::text || '/' || _expense::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|pdf)$') or char_length(coalesce(_name, '')) > 200) then
    raise exception 'EXPENSE_RECEIPT: that receipt file can''t be attached' using errcode = 'P0001';
  end if;
  update public.expenses set receipt_path = _path, receipt_name = case when _path is null then null else nullif(btrim(coalesce(_name, '')), '') end,
    updated_at = now(), version = version + 1 where tenant_id = _tenant and id = _expense returning version into v_ver;
  perform public.log_expense_event(_tenant, _expense, case when _path is null then 'receipt_removed' else 'receipt_attached' end, '{}'::jsonb);
  return v_ver;
end $$;

create function public.move_expense(_tenant uuid, _expense uuid, _version integer, _action text) returns integer
language plpgsql security definer set search_path = public as $$
declare v public.expenses; v_emp uuid := public.my_timesheet_employee(_tenant); v_ver integer;
begin
  select * into v from public.expenses e where e.tenant_id = _tenant and e.id = _expense for update;
  if not found or v.employee_id <> v_emp then raise exception 'NOT_AUTHORISED: you can only change your own expenses' using errcode = 'P0001'; end if;
  if v.version is distinct from _version then raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001'; end if;
  if _action = 'submit' and v.status in ('draft', 'returned') then
    update public.expenses set status = 'submitted', submitted_at = now(), decided_at = null, decided_by = null, updated_at = now(), version = version + 1
      where tenant_id = _tenant and id = _expense returning version into v_ver;
    perform public.log_expense_event(_tenant, _expense, 'submitted', jsonb_build_object('resubmission', v.status = 'returned', 'receipt', v.receipt_path is not null));
  elsif _action = 'recall' and v.status = 'submitted' then
    update public.expenses set status = 'draft', updated_at = now(), version = version + 1 where tenant_id = _tenant and id = _expense returning version into v_ver;
    perform public.log_expense_event(_tenant, _expense, 'recalled', '{}'::jsonb);
  elsif _action = 'delete' and v.status = 'draft' and v.submitted_at is null then
    delete from public.expenses where tenant_id = _tenant and id = _expense;
    v_ver := 0;
  else
    raise exception 'EXPENSE_LOCKED: that can''t be done to a % expense', v.status using errcode = 'P0001';
  end if;
  return v_ver;
end $$;

create function public.decide_expense(_tenant uuid, _expense uuid, _version integer, _decision text, _reason text default null, _recharge numeric default null, _confirm_self boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare v public.expenses; v_admin boolean; v_self boolean; v_reason text := btrim(coalesce(_reason, '')); v_ver integer;
begin
  select * into v from public.expenses e where e.tenant_id = _tenant and e.id = _expense for update;
  if not found or auth.uid() is null or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: you cannot approve or return this expense' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.is_tenant_admin(_tenant), false);
  v_self := exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = v.employee_id and e.user_id = auth.uid());
  if not v_admin and (v_self or not public.line_manager_of(_tenant, v.employee_id, 'timesheets')) then
    raise exception 'NOT_AUTHORISED: you cannot approve or return this expense' using errcode = 'P0001';
  end if;
  if v.status <> 'submitted' then raise exception 'NOT_SUBMITTED: only an expense awaiting approval can be decided' using errcode = 'P0001'; end if;
  if v.version is distinct from _version then raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001'; end if;
  if char_length(v_reason) > 2000 then raise exception 'REASON_TOO_LONG: keep the reason under 2,000 characters' using errcode = 'P0001'; end if;
  if _decision = 'return' then
    if v_reason = '' then raise exception 'RETURN_REASON_REQUIRED: say what needs changing' using errcode = 'P0001'; end if;
    update public.expenses set status = 'returned', decided_at = now(), decided_by = auth.uid(), return_reason = v_reason, updated_at = now(), version = version + 1
      where tenant_id = _tenant and id = _expense returning version into v_ver;
    perform public.log_expense_event(_tenant, _expense, 'returned', jsonb_build_object('reason', v_reason) || case when v_admin then '{}'::jsonb else jsonb_build_object('via', 'line_manager') end);
  elsif _decision = 'approve' then
    if v_self then
      if exists (select 1 from public.tenant_memberships m where m.tenant_id = _tenant and m.role = 'owner_admin' and m.status = 'active' and m.user_id is distinct from auth.uid()) then
        raise exception 'SELF_APPROVAL_NOT_ALLOWED: another Owner/Admin must approve your expenses' using errcode = 'P0001';
      end if;
      if not coalesce(_confirm_self, false) or v_reason = '' then
        raise exception 'SELF_APPROVAL_CONFIRM: confirm that you are approving your own expense and give a reason' using errcode = 'P0001';
      end if;
    end if;
    if _recharge is not null and (not v_admin or not v.rechargeable or _recharge < 0 or _recharge > 1000000 or _recharge <> round(_recharge, 2)) then
      raise exception 'EXPENSE_RECHARGE: only an Owner/Admin can set the recharge, on an expense marked for recharge' using errcode = 'P0001';
    end if;
    update public.expenses set status = 'approved', decided_at = now(), decided_by = auth.uid(), return_reason = null, self_approved = v_self,
      recharge_amount = coalesce(_recharge, recharge_amount), updated_at = now(), version = version + 1
      where tenant_id = _tenant and id = _expense returning version into v_ver;
    perform public.log_expense_event(_tenant, _expense, case when v_self then 'self_approved' else 'approved' end,
      (case when v_reason = '' then '{}'::jsonb else jsonb_build_object('reason', v_reason) end) || case when v_admin then '{}'::jsonb else jsonb_build_object('via', 'line_manager') end);
  else
    raise exception 'BAD_DECISION: choose approve or return' using errcode = 'P0001';
  end if;
  return v_ver;
end $$;

create function public.set_expense_reimbursed(_tenant uuid, _expense uuid, _version integer, _paid_on date, _reference text) returns integer
language plpgsql security definer set search_path = public as $$
declare v public.expenses; v_ref text := btrim(coalesce(_reference, '')); v_ver integer;
begin
  if not coalesce(public.is_tenant_admin(_tenant), false) or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: reimbursement is recorded by an Owner/Admin' using errcode = 'P0001';
  end if;
  select * into v from public.expenses e where e.tenant_id = _tenant and e.id = _expense for update;
  if not found then raise exception 'NOT_AUTHORISED: expense not found' using errcode = 'P0001'; end if;
  if v.version is distinct from _version then raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001'; end if;
  if v.status <> 'approved' or v.paid_by <> 'employee' or v.reimburse_amount <= 0 then
    raise exception 'EXPENSE_NOT_REIMBURSABLE: only an approved expense the person paid for can be reimbursed' using errcode = 'P0001';
  end if;
  if char_length(v_ref) > 200 then raise exception 'EXPENSE_TEXT: keep the reference to 200 characters' using errcode = 'P0001'; end if;
  if _paid_on is not null then
    if v.reimbursed_on is not null or _paid_on > public.tenant_today(_tenant) or _paid_on < v.expense_date then
      raise exception 'EXPENSE_REIMBURSED: check the payment date; an expense is reimbursed once' using errcode = 'P0001';
    end if;
    update public.expenses set reimbursed_on = _paid_on, reimbursed_ref = v_ref, reimbursed_by = auth.uid(), updated_at = now(), version = version + 1
      where tenant_id = _tenant and id = _expense returning version into v_ver;
    perform public.log_expense_event(_tenant, _expense, 'reimbursed', jsonb_build_object('paid_on', _paid_on, 'amount', v.reimburse_amount, 'reference', v_ref));
  else
    if v.reimbursed_on is null or char_length(v_ref) < 3 then
      raise exception 'EXPENSE_REASON: say why the reimbursement is being withdrawn' using errcode = 'P0001';
    end if;
    update public.expenses set reimbursed_on = null, reimbursed_ref = '', reimbursed_by = null, updated_at = now(), version = version + 1
      where tenant_id = _tenant and id = _expense returning version into v_ver;
    perform public.log_expense_event(_tenant, _expense, 'reimbursement_withdrawn', jsonb_build_object('reason', v_ref, 'was', v.reimbursed_on));
  end if;
  return v_ver;
end $$;

create function public.expense_inbox(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean; v_me uuid; v jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: approvals are not available to you in this business' using errcode = 'P0001';
  end if;
  if not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then return '[]'::jsonb; end if;
  v_admin := coalesce(public.is_tenant_admin(_tenant), false);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'version', x.version, 'employee_id', x.employee_id, 'person', e.full_name, 'own', x.employee_id is not distinct from v_me,
    'expense_date', x.expense_date, 'category', x.category, 'details', x.details, 'from_place', x.from_place, 'to_place', x.to_place, 'miles', x.miles,
    'paid_by', x.paid_by, 'cost_amount', x.cost_amount, 'vat_amount', x.vat_amount, 'reimburse_amount', x.reimburse_amount,
    'rechargeable', x.rechargeable, 'recharge_amount', x.recharge_amount, 'receipt_path', x.receipt_path, 'submitted_at', x.submitted_at,
    'project', case when x.project_id is null then null when v_admin or coalesce(public.can_view_project(_tenant, x.project_id), false) then p.reference || ' ' || p.name else 'Project not open to you' end)
    order by x.expense_date, e.full_name, x.id), '[]'::jsonb) into v
  from public.expenses x
  join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
  left join public.projects p on p.tenant_id = x.tenant_id and p.id = x.project_id
  where x.tenant_id = _tenant and x.status = 'submitted'
    and (v_admin or (x.employee_id is distinct from v_me and public.line_manager_of(_tenant, x.employee_id, 'timesheets')));
  return v;
end $$;

create function public.expense_receipt_access(_name text, _write boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p text[] := string_to_array(_name, '/'); v public.expenses; u constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if auth.uid() is null or coalesce(cardinality(p), 0) <> 4 or p[1] !~ u or p[2] !~ u or p[3] !~ u or p[4] !~ '^[0-9a-f-]{36}\.(jpg|jpeg|png|pdf)$' then return false; end if;
  select * into v from public.expenses e where e.tenant_id = p[1]::uuid and e.employee_id = p[2]::uuid and e.id = p[3]::uuid;
  if not found or not coalesce(public.module_enabled(v.tenant_id, 'timesheets'), false) or not coalesce(public.is_active_member(v.tenant_id), false) then return false; end if;
  if v.employee_id is not distinct from public.current_employee_id(v.tenant_id) then return (not coalesce(_write, true)) or v.status in ('draft', 'returned'); end if;
  if coalesce(_write, true) then return false; end if;
  return coalesce(public.is_tenant_admin(v.tenant_id), false) or (v.status = 'submitted' and coalesce(public.line_manager_of(v.tenant_id, v.employee_id, 'timesheets'), false));
end $$;

create policy "Authorised people read expense receipts" on storage.objects for select to authenticated
  using (bucket_id = 'expense-receipts' and public.expense_receipt_access(name, false));
create policy "People upload receipts to their own open expenses" on storage.objects for insert to authenticated
  with check (bucket_id = 'expense-receipts' and public.expense_receipt_access(name, true));
create policy "People remove receipts from their own open expenses" on storage.objects for delete to authenticated
  using (bucket_id = 'expense-receipts' and public.expense_receipt_access(name, true));

-- 4.3 client approval
create table public.project_client_approval (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null,
  time_required boolean not null default false,
  expenses_required boolean not null default false,
  updated_at timestamptz not null default now(), updated_by uuid, version integer not null default 1,
  primary key (tenant_id, project_id),
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete cascade);
grant select on public.project_client_approval to authenticated;
grant all on public.project_client_approval to service_role;
alter table public.project_client_approval enable row level security;
create policy "Project managers and finance read the client approval rule" on public.project_client_approval for select to authenticated
  using (public.can_manage_project(tenant_id, project_id) or public.finance_admin(tenant_id));

create table public.client_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null,
  period_from date not null, period_to date not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  status text not null default 'open' check (status in ('open','approved','returned','revoked','expired')),
  snapshot jsonb not null,
  manager_note text not null default '' check (char_length(manager_note) <= 1000),
  item_count integer not null, total_hours numeric(10,2) not null default 0, expense_total numeric(12,2) not null default 0,
  decided_at timestamptz, decided_name text, decision_note text,
  revoked_at timestamptz, revoked_by uuid, revoke_reason text,
  created_at timestamptz not null default now(), created_by uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete cascade);
create index client_reviews_project_idx on public.client_reviews (tenant_id, project_id, created_at desc);
grant select (id, tenant_id, project_id, period_from, period_to, expires_at, status, snapshot, manager_note, item_count, total_hours, expense_total,
  decided_at, decided_name, decision_note, revoked_at, revoke_reason, created_at, created_by) on public.client_reviews to authenticated;
grant all on public.client_reviews to service_role;
alter table public.client_reviews enable row level security;
create policy "Project managers and finance read client reviews" on public.client_reviews for select to authenticated
  using (public.can_manage_project(tenant_id, project_id) or public.finance_admin(tenant_id));

create table public.client_review_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, review_id uuid not null,
  kind text not null check (kind in ('time','expense')),
  timesheet_line_id uuid references public.timesheet_lines(id),
  expense_id uuid references public.expenses(id),
  live boolean not null default true,
  foreign key (tenant_id, review_id) references public.client_reviews(tenant_id, id) on delete cascade,
  check ((kind = 'time' and timesheet_line_id is not null and expense_id is null) or (kind = 'expense' and expense_id is not null and timesheet_line_id is null)));
create unique index client_review_items_time_live on public.client_review_items (tenant_id, timesheet_line_id) where live and timesheet_line_id is not null;
create unique index client_review_items_expense_live on public.client_review_items (tenant_id, expense_id) where live and expense_id is not null;
create index client_review_items_review_idx on public.client_review_items (tenant_id, review_id);
create index client_review_items_line_idx on public.client_review_items (timesheet_line_id);
create index client_review_items_expense_idx on public.client_review_items (expense_id);
grant all on public.client_review_items to service_role;
alter table public.client_review_items enable row level security;

create table public.client_approval_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null, project_id uuid not null, review_id uuid,
  action text not null, detail jsonb not null default '{}'::jsonb, actor_id uuid, actor_label text not null default '', occurred_at timestamptz not null default now(),
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete cascade);
create index client_approval_events_project_idx on public.client_approval_events (tenant_id, project_id, id);
grant select on public.client_approval_events to authenticated;
grant all on public.client_approval_events to service_role;
alter table public.client_approval_events enable row level security;
create policy "Project managers and finance read client approval history" on public.client_approval_events for select to authenticated
  using (public.can_manage_project(tenant_id, project_id) or public.finance_admin(tenant_id));

create function public.client_cleared(_tenant uuid, _project uuid, _kind text, _id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    not coalesce((select case _kind when 'time' then a.time_required else a.expenses_required end
                  from public.project_client_approval a where a.tenant_id = _tenant and a.project_id = _project), false)
    or exists (select 1 from public.client_review_items i
               join public.client_reviews r on r.tenant_id = i.tenant_id and r.id = i.review_id
               where i.tenant_id = _tenant and r.status = 'approved'
                 and ((_kind = 'time' and i.timesheet_line_id = _id) or (_kind = 'expense' and i.expense_id = _id))), false)
$$;

create function public.client_review_sweep(_tenant uuid) returns void
language sql security definer set search_path = public as $$
  with gone as (update public.client_reviews r set status = 'expired' where r.tenant_id = _tenant and r.status = 'open' and r.expires_at <= now() returning r.id)
  update public.client_review_items i set live = false from gone where i.tenant_id = _tenant and i.review_id = gone.id and i.live
$$;
revoke execute on function public.client_review_sweep(uuid) from public, anon, authenticated;

create function public.set_client_approval(_tenant uuid, _project uuid, _time boolean, _expenses boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_old public.project_client_approval;
begin
  if not coalesce(public.can_manage_project(_tenant, _project), false) or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: client approval is set by someone who manages this project' using errcode = 'P0001';
  end if;
  select * into v_old from public.project_client_approval a where a.tenant_id = _tenant and a.project_id = _project for update;
  insert into public.project_client_approval (tenant_id, project_id, time_required, expenses_required, updated_by)
  values (_tenant, _project, coalesce(_time, false), coalesce(_expenses, false), auth.uid())
  on conflict (tenant_id, project_id) do update set time_required = excluded.time_required, expenses_required = excluded.expenses_required,
    updated_at = now(), updated_by = auth.uid(), version = public.project_client_approval.version + 1;
  insert into public.client_approval_events (tenant_id, project_id, action, detail, actor_id)
  values (_tenant, _project, 'requirement_changed', jsonb_build_object('time_was', coalesce(v_old.time_required, false), 'expenses_was', coalesce(v_old.expenses_required, false),
    'time', coalesce(_time, false), 'expenses', coalesce(_expenses, false)), auth.uid());
end $$;

create function public.client_review_candidates(_tenant uuid, _project uuid, _from date, _to date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_time jsonb; v_exp jsonb; v_rule public.project_client_approval;
begin
  if not coalesce(public.can_manage_project(_tenant, _project), false) or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: client approval is managed by someone who manages this project' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 366 then
    raise exception 'REVIEW_DATES: choose a period of up to a year' using errcode = 'P0001';
  end if;
  perform public.client_review_sweep(_tenant);
  select * into v_rule from public.project_client_approval a where a.tenant_id = _tenant and a.project_id = _project;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'date', l.work_date, 'person', e.full_name, 'hours', l.actual_hours, 'activity', l.activity, 'narrative', l.client_narrative,
      'state', coalesce((select case when r.status = 'approved' then 'approved' else 'in_review' end from public.client_review_items i
                         join public.client_reviews r on r.tenant_id = i.tenant_id and r.id = i.review_id
                         where i.tenant_id = _tenant and i.timesheet_line_id = l.id and i.live), 'free'))
      order by l.work_date, e.full_name, l.id), '[]'::jsonb) into v_time
  from public.timesheet_lines l
  join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
  join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
  where l.tenant_id = _tenant and l.project_id = _project and t.status = 'approved' and l.kind = 'project_chargeable' and l.actual_hours > 0
    and l.work_date between _from and _to;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'date', x.expense_date, 'person', e.full_name, 'category', x.category, 'details', x.details, 'amount', x.recharge_amount,
      'state', coalesce((select case when r.status = 'approved' then 'approved' else 'in_review' end from public.client_review_items i
                         join public.client_reviews r on r.tenant_id = i.tenant_id and r.id = i.review_id
                         where i.tenant_id = _tenant and i.expense_id = x.id and i.live), 'free'))
      order by x.expense_date, e.full_name, x.id), '[]'::jsonb) into v_exp
  from public.expenses x
  join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
  where x.tenant_id = _tenant and x.project_id = _project and x.status = 'approved' and x.rechargeable and x.recharge_amount is not null
    and x.expense_date between _from and _to;
  return jsonb_build_object('time_required', coalesce(v_rule.time_required, false), 'expenses_required', coalesce(v_rule.expenses_required, false), 'time', v_time, 'expenses', v_exp);
end $$;

create function public.create_client_review(_tenant uuid, _project uuid, _from date, _to date, _line_ids uuid[], _expense_ids uuid[], _days integer, _note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_token text; v_time jsonb; v_exp jsonb; v_tn integer; v_en integer; v_hours numeric; v_total numeric;
  v_lines uuid[] := coalesce(_line_ids, '{}'); v_exps uuid[] := coalesce(_expense_ids, '{}'); v_note text := btrim(coalesce(_note, '')); v_expires timestamptz;
begin
  if not coalesce(public.can_manage_project(_tenant, _project), false) or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: client approval is managed by someone who manages this project' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'REVIEW_DATES: choose a period of up to a year' using errcode = 'P0001'; end if;
  if _days is null or _days < 1 or _days > 30 then raise exception 'REVIEW_DAYS: a review link lasts between 1 and 30 days' using errcode = 'P0001'; end if;
  if char_length(v_note) > 1000 then raise exception 'REVIEW_TEXT: keep the note to 1,000 characters' using errcode = 'P0001'; end if;
  if cardinality(v_lines) + cardinality(v_exps) = 0 or cardinality(v_lines) + cardinality(v_exps) > 2000 then
    raise exception 'REVIEW_EMPTY: choose the time or expenses to send for review' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('client_review:' || _tenant::text || ':' || _project::text, 0));
  perform public.client_review_sweep(_tenant);
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'date', l.work_date, 'person', e.full_name, 'hours', l.actual_hours, 'activity', l.activity, 'narrative', l.client_narrative)
      order by l.work_date, e.full_name, l.id), '[]'::jsonb), count(*), coalesce(sum(l.actual_hours), 0) into v_time, v_tn, v_hours
  from public.timesheet_lines l
  join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
  join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
  where l.tenant_id = _tenant and l.project_id = _project and t.status = 'approved' and l.kind = 'project_chargeable' and l.actual_hours > 0
    and l.work_date between _from and _to and l.id = any (v_lines)
    and not exists (select 1 from public.client_review_items i where i.tenant_id = _tenant and i.timesheet_line_id = l.id and i.live);
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'date', x.expense_date, 'person', e.full_name, 'category', x.category, 'details', x.details, 'amount', x.recharge_amount)
      order by x.expense_date, e.full_name, x.id), '[]'::jsonb), count(*), coalesce(sum(x.recharge_amount), 0) into v_exp, v_en, v_total
  from public.expenses x
  join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
  where x.tenant_id = _tenant and x.project_id = _project and x.status = 'approved' and x.rechargeable and x.recharge_amount is not null
    and x.expense_date between _from and _to and x.id = any (v_exps)
    and not exists (select 1 from public.client_review_items i where i.tenant_id = _tenant and i.expense_id = x.id and i.live);
  if v_tn <> cardinality(v_lines) or v_en <> cardinality(v_exps) then
    raise exception 'STALE_PREVIEW: some of those items changed or are already with the client; check the list again' using errcode = 'P0001';
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => _days);
  insert into public.client_reviews (id, tenant_id, project_id, period_from, period_to, token_hash, expires_at, snapshot, manager_note, item_count, total_hours, expense_total, created_by)
  values (v_id, _tenant, _project, _from, _to, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_expires,
    jsonb_build_object('time', v_time, 'expenses', v_exp), v_note, v_tn + v_en, v_hours, v_total, auth.uid());
  insert into public.client_review_items (tenant_id, review_id, kind, timesheet_line_id) select _tenant, v_id, 'time', unnest(v_lines);
  insert into public.client_review_items (tenant_id, review_id, kind, expense_id) select _tenant, v_id, 'expense', unnest(v_exps);
  insert into public.client_approval_events (tenant_id, project_id, review_id, action, detail, actor_id)
  values (_tenant, _project, v_id, 'review_created', jsonb_build_object('time_lines', v_tn, 'hours', v_hours, 'expenses', v_en, 'expense_total', v_total, 'expires_at', v_expires), auth.uid());
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end $$;

create function public.revoke_client_review(_tenant uuid, _review uuid, _reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.client_reviews; v_reason text := btrim(coalesce(_reason, ''));
begin
  select * into r from public.client_reviews c where c.tenant_id = _tenant and c.id = _review for update;
  if not found or not coalesce(public.can_manage_project(_tenant, r.project_id), false) then
    raise exception 'NOT_AUTHORISED: client approval is managed by someone who manages this project' using errcode = 'P0001';
  end if;
  if r.status <> 'open' then raise exception 'REVIEW_CLOSED: only a review still waiting for the client can be withdrawn' using errcode = 'P0001'; end if;
  if char_length(v_reason) > 500 then raise exception 'REVIEW_TEXT: keep the reason to 500 characters' using errcode = 'P0001'; end if;
  update public.client_reviews set status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revoke_reason = v_reason where tenant_id = _tenant and id = _review;
  update public.client_review_items set live = false where tenant_id = _tenant and review_id = _review and live;
  insert into public.client_approval_events (tenant_id, project_id, review_id, action, detail, actor_id)
  values (_tenant, r.project_id, _review, 'review_revoked', jsonb_build_object('reason', v_reason), auth.uid());
end $$;

create function public.client_review_open(_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.client_reviews; v_ref text; v_name text; v_business text;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('state', 'unavailable'); end if;
  select * into r from public.client_reviews c where c.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex');
  if not found or r.status in ('revoked', 'expired') then return jsonb_build_object('state', 'unavailable'); end if;
  if r.status in ('approved', 'returned') then return jsonb_build_object('state', 'answered'); end if;
  if r.expires_at <= now() then return jsonb_build_object('state', 'unavailable'); end if;
  select p.reference, p.name into v_ref, v_name from public.projects p where p.tenant_id = r.tenant_id and p.id = r.project_id;
  select coalesce(nullif(t.display_name, ''), t.business_name) into v_business from public.tenants t where t.id = r.tenant_id;
  return jsonb_build_object('state', 'open', 'business', v_business, 'project_reference', v_ref, 'project_name', v_name, 'period_from', r.period_from, 'period_to', r.period_to,
    'expires_at', r.expires_at, 'note', r.manager_note, 'time', r.snapshot->'time', 'expenses', r.snapshot->'expenses', 'total_hours', r.total_hours, 'expense_total', r.expense_total);
end $$;

create function public.client_review_decide(_token text, _approve boolean, _name text, _note text) returns text
language plpgsql security definer set search_path = public as $$
declare r public.client_reviews; v_name text := btrim(coalesce(_name, '')); v_note text := btrim(coalesce(_note, ''));
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' or _approve is null then return 'unavailable'; end if;
  select * into r from public.client_reviews c where c.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') for update;
  if not found or r.status in ('revoked', 'expired') then return 'unavailable'; end if;
  if r.status <> 'open' then return 'answered'; end if;
  if r.expires_at <= now() then
    update public.client_reviews set status = 'expired' where id = r.id;
    update public.client_review_items set live = false where tenant_id = r.tenant_id and review_id = r.id and live;
    return 'unavailable';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'REVIEW_NAME: enter your name' using errcode = 'P0001'; end if;
  if char_length(v_note) > 2000 or (not _approve and char_length(v_note) < 3) then raise exception 'REVIEW_REASON: say what needs correcting' using errcode = 'P0001'; end if;
  update public.client_reviews set status = case when _approve then 'approved' else 'returned' end, decided_at = now(), decided_name = v_name, decision_note = v_note where id = r.id;
  if not _approve then
    update public.client_review_items set live = false where tenant_id = r.tenant_id and review_id = r.id and live;
  end if;
  insert into public.client_approval_events (tenant_id, project_id, review_id, action, detail, actor_label)
  values (r.tenant_id, r.project_id, r.id, case when _approve then 'client_approved' else 'client_returned' end, jsonb_build_object('note', v_note), 'Client: ' || v_name);
  return case when _approve then 'approved' else 'returned' end;
end $$;
revoke execute on function public.client_review_open(text) from public, anon, authenticated;
revoke execute on function public.client_review_decide(text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.client_review_open(text) to service_role;
grant execute on function public.client_review_decide(text, boolean, text, text) to service_role;

do $$
declare f text;
begin
  foreach f in array array['set_expense_settings(uuid,numeric,numeric,integer)', 'save_expense(uuid,uuid,integer,jsonb)', 'attach_expense_receipt(uuid,uuid,integer,text,text)',
    'move_expense(uuid,uuid,integer,text)', 'decide_expense(uuid,uuid,integer,text,text,numeric,boolean)', 'set_expense_reimbursed(uuid,uuid,integer,date,text)',
    'expense_inbox(uuid)', 'expense_receipt_access(text,boolean)', 'client_cleared(uuid,uuid,text,uuid)', 'set_client_approval(uuid,uuid,boolean,boolean)',
    'client_review_candidates(uuid,uuid,date,date)', 'create_client_review(uuid,uuid,date,date,uuid[],uuid[],integer,text)', 'revoke_client_review(uuid,uuid,text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- Time awaiting a required client approval is held back from invoice drafts.
select pg_temp.patch_fn('public.invoice_eligible_lines(uuid,uuid,date,date)'::regprocedure, 'and not exists (select 1 from public.invoice_draft_lines d',
  E'and public.client_cleared(l.tenant_id, l.project_id, ''time'', l.id)\n    and not exists (select 1 from public.invoice_draft_lines d');