-- Fee management and variation control. Opt-in per project: a project with no fee agreement behaves exactly as before.
-- Originals are kept on the agreement; only an approved variation moves the project's agreed fee and budget hours, once.

create table public.project_fee_agreements (
  project_id uuid primary key,
  tenant_id uuid not null,
  basis text not null check (basis in ('fixed', 'hourly', 'day', 'retainer', 'milestone', 'capped')),
  original_fee numeric(12,2) check (original_fee is null or (original_fee >= 0 and original_fee <= 999999999.99)),
  original_hours numeric(9,2) check (original_hours is null or (original_hours >= 0 and original_hours <= 999999.99)),
  hours_per_day numeric(4,2) check (hours_per_day is null or (hours_per_day > 0 and hours_per_day <= 24)),
  unit_rate numeric(10,2) check (unit_rate is null or (unit_rate >= 0 and unit_rate <= 99999999.99)),
  monthly_amount numeric(12,2) check (monthly_amount is null or (monthly_amount > 0 and monthly_amount <= 999999999.99)),
  appointment_id uuid,
  agreement_reference text not null default '' check (char_length(agreement_reference) <= 120),
  agreed_on date,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, project_id),
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, appointment_id) references public.project_appointments (tenant_id, id)
);
create index project_fee_agreements_tenant_idx on public.project_fee_agreements (tenant_id);
create index project_fee_agreements_appointment_idx on public.project_fee_agreements (tenant_id, appointment_id);
grant select on public.project_fee_agreements to authenticated;
grant all on public.project_fee_agreements to service_role;
alter table public.project_fee_agreements enable row level security;
create policy "Commercial users see fee agreements on projects they can view" on public.project_fee_agreements for select to authenticated
  using ((select public.has_commercial_access(tenant_id)) and public.can_view_project(tenant_id, project_id));
create trigger project_fee_agreements_audit after insert or update on public.project_fee_agreements for each row execute function public.write_audit('commercial');

create table public.fee_variation_counters (tenant_id uuid primary key references public.tenants (id) on delete cascade, last_number integer not null);
alter table public.fee_variation_counters enable row level security;
grant all on public.fee_variation_counters to service_role;

create table public.fee_variations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  reference text not null,
  request_id uuid not null,
  title text not null check (char_length(title) between 3 and 200),
  request_details text not null default '' check (char_length(request_details) <= 4000),
  requested_by text not null default '' check (char_length(requested_by) <= 200),
  requested_on date,
  change_record_id uuid,
  price numeric(12,2) check (price is null or (price >= -999999999.99 and price <= 999999999.99)),
  extra_hours numeric(9,2) check (extra_hours is null or (extra_hours >= -999999.99 and extra_hours <= 999999.99)),
  programme_impact text not null default '' check (char_length(programme_impact) <= 1000),
  programme_days integer check (programme_days is null or (programme_days between -3650 and 3650)),
  valid_until date,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'withdrawn')),
  submitted_on date, submitted_to text not null default '' check (char_length(submitted_to) <= 200),
  decided_on date, authoriser text not null default '' check (char_length(authoriser) <= 200),
  evidence_reference text not null default '' check (char_length(evidence_reference) <= 200),
  decision_note text not null default '' check (char_length(decision_note) <= 1000),
  decided_at timestamptz, decided_by uuid, decision_request_id uuid,
  approved_price numeric(12,2), approved_hours numeric(9,2), budget_adjustment_id uuid,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id), unique (tenant_id, reference), unique (tenant_id, request_id),
  foreign key (tenant_id, project_id) references public.project_fee_agreements (tenant_id, project_id) on delete cascade,
  foreign key (tenant_id, change_record_id) references public.project_records (tenant_id, id)
);
create index fee_variations_project_idx on public.fee_variations (tenant_id, project_id, created_at desc);
create index fee_variations_change_idx on public.fee_variations (tenant_id, change_record_id);
grant select on public.fee_variations to authenticated;
grant all on public.fee_variations to service_role;
alter table public.fee_variations enable row level security;
create policy "Commercial users see variations on projects they can view" on public.fee_variations for select to authenticated
  using ((select public.has_commercial_access(tenant_id)) and public.can_view_project(tenant_id, project_id));
create trigger fee_variations_audit after insert or update on public.fee_variations for each row execute function public.write_audit('commercial');

create table public.fee_variation_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, project_id uuid not null, variation_id uuid not null,
  action text not null check (action in ('created', 'edited', 'submitted', 'reopened', 'approved', 'rejected', 'withdrawn')),
  detail jsonb not null default '{}'::jsonb,
  actor_id uuid, occurred_at timestamptz not null default now(),
  foreign key (tenant_id, variation_id) references public.fee_variations (tenant_id, id) on delete cascade
);
create index fee_variation_events_variation_idx on public.fee_variation_events (tenant_id, variation_id, occurred_at);
grant select on public.fee_variation_events to authenticated;
grant all on public.fee_variation_events to service_role;
alter table public.fee_variation_events enable row level security;
create policy "Commercial users see variation history on projects they can view" on public.fee_variation_events for select to authenticated
  using ((select public.has_commercial_access(tenant_id)) and public.can_view_project(tenant_id, project_id));

create table public.fee_charges (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, project_id uuid not null,
  request_id uuid not null,
  kind text not null check (kind in ('instalment', 'retainer', 'milestone')),
  label text not null check (char_length(label) between 3 and 200),
  amount numeric(12,2) not null check (amount > 0 and amount <= 999999999.99),
  period_month date check (period_month is null or extract(day from period_month) = 1),
  due_on date, achieved_on date,
  variation_id uuid,
  status text not null default 'planned' check (status in ('planned', 'cancelled')),
  cancel_reason text not null default '' check (char_length(cancel_reason) <= 500),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  check ((kind = 'retainer') = (period_month is not null)),
  unique (tenant_id, id), unique (tenant_id, request_id),
  foreign key (tenant_id, project_id) references public.project_fee_agreements (tenant_id, project_id) on delete cascade,
  foreign key (tenant_id, variation_id) references public.fee_variations (tenant_id, id)
);
create unique index fee_charges_one_retainer_month on public.fee_charges (tenant_id, project_id, period_month) where kind = 'retainer' and status = 'planned';
create index fee_charges_project_idx on public.fee_charges (tenant_id, project_id, created_at);
create index fee_charges_variation_idx on public.fee_charges (tenant_id, variation_id);
grant select on public.fee_charges to authenticated;
grant all on public.fee_charges to service_role;
alter table public.fee_charges enable row level security;
create policy "Commercial users see agreed charges on projects they can view" on public.fee_charges for select to authenticated
  using ((select public.has_commercial_access(tenant_id)) and public.can_view_project(tenant_id, project_id));
create trigger fee_charges_audit after insert or update on public.fee_charges for each row execute function public.write_audit('commercial');

-- Agreed charges frozen onto an invoice draft. A charge can be on one live draft only.
alter table public.invoice_drafts add column fee_total numeric(12,2) not null default 0 check (fee_total >= 0);
create table public.invoice_draft_charges (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, draft_id uuid not null, charge_id uuid not null,
  kind text not null, label text not null, amount numeric(12,2) not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, draft_id) references public.invoice_drafts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, charge_id) references public.fee_charges (tenant_id, id)
);
create unique index invoice_draft_charges_one_live on public.invoice_draft_charges (tenant_id, charge_id) where active;
create index invoice_draft_charges_draft_idx on public.invoice_draft_charges (tenant_id, draft_id);
grant select on public.invoice_draft_charges to authenticated;
grant all on public.invoice_draft_charges to service_role;
alter table public.invoice_draft_charges enable row level security;
create policy "Owner/Admins with Commercial on read draft charges" on public.invoice_draft_charges for select to authenticated
  using ((select public.finance_admin(tenant_id)));

-- ---------- helpers ----------
create function public.fee_access(_tenant uuid, _project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.has_commercial_access(_tenant) and public.can_view_project(_tenant, _project), false)
$$;

create function public.fee_event(_tenant uuid, _project uuid, _variation uuid, _action text, _detail jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.fee_variation_events (tenant_id, project_id, variation_id, action, detail, actor_id)
  values (_tenant, _project, _variation, _action, coalesce(_detail, '{}'::jsonb), auth.uid())
$$;

/** Time and agreed charges on live drafts for a project (expenses are recharges, not fee). */
create function public.fee_drafted(_tenant uuid, _project uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(d.total_value + d.fee_total), 0) from public.invoice_drafts d
  where d.tenant_id = _tenant and d.project_id = _project and d.status <> 'void'
$$;

-- A project under fee management has its agreed fee and budget hours moved only by the fee functions.
create function public.guard_fee_managed_commercials() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.agreed_fee is distinct from old.agreed_fee or new.budget_hours is distinct from old.budget_hours)
     and coalesce(current_setting('erc.fee_write', true), '') <> '1'
     and exists (select 1 from public.project_fee_agreements a where a.tenant_id = new.tenant_id and a.project_id = new.project_id) then
    raise exception 'FEE_MANAGED: this project is under fee management; change the fee or hours with an approved variation' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger project_commercials_fee_managed before update on public.project_commercials for each row execute function public.guard_fee_managed_commercials();

-- ---------- fee agreement ----------
create function public.set_fee_agreement(_tenant uuid, _project uuid, _expected_version integer, _data jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare a public.project_fee_agreements; v_basis text := _data->>'basis'; v_fee numeric; v_hours numeric; v_hpd numeric; v_rate numeric; v_month numeric;
  v_appt uuid; v_ref text := btrim(coalesce(_data->>'agreement_reference', '')); v_on date; v_note text := btrim(coalesce(_data->>'note', '')); v_locked boolean; v_ver integer;
begin
  if not public.fee_access(_tenant, _project) then raise exception 'NOT_AUTHORISED: fee management needs commercial access to this project' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project) then raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001'; end if;
  begin
    v_fee := nullif(_data->>'original_fee', '')::numeric; v_hours := nullif(_data->>'original_hours', '')::numeric; v_hpd := nullif(_data->>'hours_per_day', '')::numeric;
    v_rate := nullif(_data->>'unit_rate', '')::numeric; v_month := nullif(_data->>'monthly_amount', '')::numeric;
    v_appt := nullif(_data->>'appointment_id', '')::uuid; v_on := nullif(_data->>'agreed_on', '')::date;
  exception when others then raise exception 'FEE_INVALID: check the amounts, hours and dates' using errcode = 'P0001'; end;
  if v_basis is null or v_basis not in ('fixed', 'hourly', 'day', 'retainer', 'milestone', 'capped') then raise exception 'FEE_INVALID: choose how the fee is charged' using errcode = 'P0001'; end if;
  if v_fee < 0 or v_hours < 0 or v_fee <> round(v_fee, 2) or v_hours <> round(v_hours, 2) or char_length(v_ref) > 120 or char_length(v_note) > 1000 then
    raise exception 'FEE_INVALID: check the amounts, hours and dates' using errcode = 'P0001';
  end if;
  if v_basis in ('fixed', 'milestone', 'capped') and v_fee is null then raise exception 'FEE_NEEDS_FEE: enter the agreed fee for a fixed, milestone or capped fee' using errcode = 'P0001'; end if;
  if v_basis = 'day' and (v_hpd is null or v_hpd <= 0 or v_hpd > 24) then raise exception 'FEE_NEEDS_DAY: a day rate needs the hours in a day' using errcode = 'P0001'; end if;
  if v_basis = 'retainer' and (v_month is null or v_month <= 0) then raise exception 'FEE_NEEDS_MONTH: a monthly retainer needs the monthly amount' using errcode = 'P0001'; end if;
  if v_appt is not null and not exists (select 1 from public.project_appointments x where x.tenant_id = _tenant and x.id = v_appt and x.project_id = _project) then
    raise exception 'FEE_INVALID: that appointment is not on this project' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || _project::text, 0));
  perform set_config('erc.fee_write', '1', true);
  select * into a from public.project_fee_agreements x where x.tenant_id = _tenant and x.project_id = _project for update;
  if not found then
    if _expected_version is not null then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    if v_basis in ('fixed', 'milestone', 'capped') and public.fee_drafted(_tenant, _project) > v_fee then
      raise exception 'FEE_BELOW_BILLED: more than that is already on invoice drafts for this project' using errcode = 'P0001';
    end if;
    insert into public.project_fee_agreements (project_id, tenant_id, basis, original_fee, original_hours, hours_per_day, unit_rate, monthly_amount, appointment_id, agreement_reference, agreed_on, note, created_by, updated_by)
    values (_project, _tenant, v_basis, v_fee, v_hours, v_hpd, v_rate, v_month, v_appt, v_ref, v_on, v_note, auth.uid(), auth.uid());
    insert into public.project_commercials (project_id, tenant_id, agreed_fee, budget_hours) values (_project, _tenant, v_fee, v_hours)
    on conflict (project_id) do update set agreed_fee = excluded.agreed_fee, budget_hours = excluded.budget_hours;
    perform set_config('erc.fee_write', '', true);
    return 1;
  end if;
  if _expected_version is null or a.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  v_locked := exists (select 1 from public.fee_variations v where v.tenant_id = _tenant and v.project_id = _project and v.status = 'approved')
    or exists (select 1 from public.fee_charges c where c.tenant_id = _tenant and c.project_id = _project and c.status = 'planned');
  if v_locked and (v_basis <> a.basis or v_fee is distinct from a.original_fee or v_hours is distinct from a.original_hours) then
    raise exception 'FEE_LOCKED: the original agreement is kept once a variation is approved or a charge is planned; record a variation instead' using errcode = 'P0001';
  end if;
  if not v_locked and v_basis in ('fixed', 'milestone', 'capped') and public.fee_drafted(_tenant, _project) > v_fee then
    raise exception 'FEE_BELOW_BILLED: more than that is already on invoice drafts for this project' using errcode = 'P0001';
  end if;
  update public.project_fee_agreements x set basis = v_basis, original_fee = v_fee, original_hours = v_hours, hours_per_day = v_hpd, unit_rate = v_rate, monthly_amount = v_month,
    appointment_id = v_appt, agreement_reference = v_ref, agreed_on = v_on, note = v_note, updated_at = now(), updated_by = auth.uid(), version = x.version + 1
  where x.tenant_id = _tenant and x.project_id = _project returning version into v_ver;
  if not v_locked then
    update public.project_commercials c set agreed_fee = v_fee, budget_hours = v_hours where c.tenant_id = _tenant and c.project_id = _project;
  end if;
  perform set_config('erc.fee_write', '', true);
  return v_ver;
end $$;

-- ---------- variations ----------
create function public.save_fee_variation(_tenant uuid, _project uuid, _variation uuid, _expected_version integer, _data jsonb, _request_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.fee_variations; v_title text := btrim(coalesce(_data->>'title', '')); v_price numeric; v_hours numeric; v_days integer; v_req date; v_valid date; v_change uuid; v_no integer; v_id uuid; v_ref text;
begin
  if not public.fee_access(_tenant, _project) then raise exception 'NOT_AUTHORISED: variations need commercial access to this project' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.project_fee_agreements a where a.tenant_id = _tenant and a.project_id = _project) then
    raise exception 'FEE_NOT_SET_UP: record the original fee agreement for this project first' using errcode = 'P0001';
  end if;
  begin
    v_price := nullif(_data->>'price', '')::numeric; v_hours := nullif(_data->>'extra_hours', '')::numeric; v_days := nullif(_data->>'programme_days', '')::integer;
    v_req := nullif(_data->>'requested_on', '')::date; v_valid := nullif(_data->>'valid_until', '')::date; v_change := nullif(_data->>'change_record_id', '')::uuid;
  exception when others then raise exception 'VARIATION_INVALID: check the price, hours, days and dates' using errcode = 'P0001'; end;
  if char_length(v_title) < 3 or char_length(v_title) > 200 or v_price <> round(v_price, 2) or v_hours <> round(v_hours, 2)
     or char_length(coalesce(_data->>'request_details', '')) > 4000 or char_length(coalesce(_data->>'requested_by', '')) > 200 or char_length(coalesce(_data->>'programme_impact', '')) > 1000 then
    raise exception 'VARIATION_INVALID: give the request a title, and keep amounts to 2 decimal places' using errcode = 'P0001';
  end if;
  if v_change is not null and not exists (select 1 from public.project_records r where r.tenant_id = _tenant and r.id = v_change and r.project_id = _project and r.module_id = 'change_control') then
    raise exception 'VARIATION_INVALID: that change is not on this project''s change register' using errcode = 'P0001';
  end if;
  if _variation is null then
    if _request_id is null then raise exception 'VARIATION_INVALID: the request is incomplete' using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtextextended('fee_variation:' || _tenant::text, 0));
    select * into v from public.fee_variations x where x.tenant_id = _tenant and x.request_id = _request_id;
    if found then return jsonb_build_object('id', v.id, 'reference', v.reference, 'version', v.version, 'repeat', true); end if;
    insert into public.fee_variation_counters (tenant_id, last_number) values (_tenant, 1)
    on conflict (tenant_id) do update set last_number = public.fee_variation_counters.last_number + 1 returning last_number into v_no;
    v_ref := 'VAR-' || lpad(v_no::text, 4, '0');
    insert into public.fee_variations (tenant_id, project_id, reference, request_id, title, request_details, requested_by, requested_on, change_record_id, price, extra_hours, programme_impact, programme_days, valid_until, created_by, updated_by)
    values (_tenant, _project, v_ref, _request_id, v_title, btrim(coalesce(_data->>'request_details', '')), btrim(coalesce(_data->>'requested_by', '')), v_req, v_change, v_price, v_hours,
      btrim(coalesce(_data->>'programme_impact', '')), v_days, v_valid, auth.uid(), auth.uid()) returning id into v_id;
    perform public.fee_event(_tenant, _project, v_id, 'created', jsonb_build_object('price', v_price, 'extra_hours', v_hours));
    return jsonb_build_object('id', v_id, 'reference', v_ref, 'version', 1, 'repeat', false);
  end if;
  select * into v from public.fee_variations x where x.tenant_id = _tenant and x.id = _variation and x.project_id = _project for update;
  if not found then raise exception 'VARIATION_NOT_FOUND: that request no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or v.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if v.status <> 'draft' then raise exception 'VARIATION_LOCKED: only a request that has not been submitted can be edited' using errcode = 'P0001'; end if;
  update public.fee_variations x set title = v_title, request_details = btrim(coalesce(_data->>'request_details', '')), requested_by = btrim(coalesce(_data->>'requested_by', '')), requested_on = v_req,
    change_record_id = v_change, price = v_price, extra_hours = v_hours, programme_impact = btrim(coalesce(_data->>'programme_impact', '')), programme_days = v_days, valid_until = v_valid,
    updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.tenant_id = _tenant and x.id = _variation;
  perform public.fee_event(_tenant, _project, _variation, 'edited', jsonb_build_object('price', v_price, 'extra_hours', v_hours, 'was_price', v.price, 'was_hours', v.extra_hours));
  return jsonb_build_object('id', _variation, 'reference', v.reference, 'version', v.version + 1, 'repeat', false);
end $$;

create function public.move_fee_variation(_tenant uuid, _variation uuid, _expected_version integer, _action text, _data jsonb, _request_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.fee_variations; a public.project_fee_agreements; c public.project_commercials; v_today date := public.tenant_today(_tenant); v_on date;
  v_who text := btrim(coalesce(_data->>'authoriser', '')); v_ev text := btrim(coalesce(_data->>'evidence_reference', '')); v_note text := btrim(coalesce(_data->>'note', ''));
  v_to text := btrim(coalesce(_data->>'submitted_to', '')); v_fee numeric; v_hours numeric; v_adj uuid;
begin
  select * into v from public.fee_variations x where x.tenant_id = _tenant and x.id = _variation;
  if not found or not public.fee_access(_tenant, v.project_id) then raise exception 'NOT_AUTHORISED: variations need commercial access to this project' using errcode = 'P0001'; end if;
  begin v_on := nullif(_data->>'on', '')::date; exception when others then raise exception 'VARIATION_INVALID: check the date' using errcode = 'P0001'; end;
  if char_length(v_who) > 200 or char_length(v_ev) > 200 or char_length(v_note) > 1000 or char_length(v_to) > 200 then raise exception 'VARIATION_INVALID: that text is too long' using errcode = 'P0001'; end if;
  -- The same lock invoice drafts take, so a draft and an approval can never both read the old fee.
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || v.project_id::text, 0));
  select * into v from public.fee_variations x where x.tenant_id = _tenant and x.id = _variation for update;
  if _action = 'approve' and v.status = 'approved' and _request_id is not null and v.decision_request_id = _request_id then
    return jsonb_build_object('id', v.id, 'status', v.status, 'version', v.version, 'repeat', true);
  end if;
  if _expected_version is null or v.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if _action = 'submit' and v.status = 'draft' then
    if v.price is null and v.extra_hours is null then raise exception 'VARIATION_NO_QUOTE: add the price or the extra hours before recording it as sent' using errcode = 'P0001'; end if;
    if v_on is null or v_on > v_today or char_length(v_to) < 2 then raise exception 'VARIATION_SUBMISSION: say who it was sent to and when (not a future date)' using errcode = 'P0001'; end if;
    update public.fee_variations x set status = 'submitted', submitted_on = v_on, submitted_to = v_to, updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = v.id;
    perform public.fee_event(_tenant, v.project_id, v.id, 'submitted', jsonb_build_object('on', v_on, 'to', v_to, 'price', v.price, 'extra_hours', v.extra_hours));
  elsif _action = 'reopen' and v.status = 'submitted' then
    if char_length(v_note) < 3 then raise exception 'VARIATION_REASON: say why' using errcode = 'P0001'; end if;
    update public.fee_variations x set status = 'draft', submitted_on = null, submitted_to = '', updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = v.id;
    perform public.fee_event(_tenant, v.project_id, v.id, 'reopened', jsonb_build_object('reason', v_note));
  elsif _action = 'approve' and v.status = 'submitted' then
    if _request_id is null then raise exception 'VARIATION_INVALID: the request is incomplete' using errcode = 'P0001'; end if;
    if char_length(v_who) < 2 or char_length(v_ev) < 2 or v_on is null or v_on > v_today or v_on < v.submitted_on then
      raise exception 'VARIATION_EVIDENCE: approval needs who authorised it, the date (on or after it was sent, not in the future) and the reference of their instruction' using errcode = 'P0001';
    end if;
    select * into a from public.project_fee_agreements x where x.tenant_id = _tenant and x.project_id = v.project_id for update;
    select * into c from public.project_commercials x where x.tenant_id = _tenant and x.project_id = v.project_id for update;
    if not found then raise exception 'FEE_NOT_SET_UP: record the original fee agreement for this project first' using errcode = 'P0001'; end if;
    v_fee := case when c.agreed_fee is null or v.price is null then c.agreed_fee else c.agreed_fee + v.price end;
    v_hours := case when c.budget_hours is null or v.extra_hours is null then c.budget_hours else c.budget_hours + v.extra_hours end;
    if v_fee < 0 or v_hours < 0 then raise exception 'VARIATION_BELOW_ZERO: this would take the fee or hours below zero' using errcode = 'P0001'; end if;
    if a.basis in ('fixed', 'milestone', 'capped') and v_fee is not null and v_fee < public.fee_drafted(_tenant, v.project_id) then
      raise exception 'FEE_BELOW_BILLED: more than the reduced fee is already on invoice drafts for this project' using errcode = 'P0001';
    end if;
    perform set_config('erc.fee_write', '1', true);
    update public.project_commercials x set agreed_fee = v_fee, budget_hours = v_hours where x.tenant_id = _tenant and x.project_id = v.project_id;
    perform set_config('erc.fee_write', '', true);
    if c.budget_basis = 'revenue' and c.original_budget is not null and coalesce(v.price, 0) <> 0 then
      insert into public.budget_adjustments (tenant_id, project_id, amount, reason, effective_on, created_by)
      values (_tenant, v.project_id, v.price, 'Approved variation ' || v.reference || ': ' || left(v.title, 150), v_on, auth.uid()) returning id into v_adj;
    end if;
    update public.fee_variations x set status = 'approved', decided_on = v_on, authoriser = v_who, evidence_reference = v_ev, decision_note = v_note, decided_at = now(), decided_by = auth.uid(),
      decision_request_id = _request_id, approved_price = v.price, approved_hours = v.extra_hours, budget_adjustment_id = v_adj, updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = v.id;
    perform public.fee_event(_tenant, v.project_id, v.id, 'approved', jsonb_build_object('on', v_on, 'authoriser', v_who, 'evidence', v_ev, 'price', v.price, 'extra_hours', v.extra_hours,
      'fee_before', c.agreed_fee, 'fee_after', v_fee, 'hours_before', c.budget_hours, 'hours_after', v_hours));
  elsif _action = 'reject' and v.status = 'submitted' then
    if char_length(v_note) < 3 or v_on is null or v_on > v_today then raise exception 'VARIATION_REASON: say why it was rejected and when (not a future date)' using errcode = 'P0001'; end if;
    update public.fee_variations x set status = 'rejected', decided_on = v_on, authoriser = v_who, evidence_reference = v_ev, decision_note = v_note, decided_at = now(), decided_by = auth.uid(),
      updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = v.id;
    perform public.fee_event(_tenant, v.project_id, v.id, 'rejected', jsonb_build_object('on', v_on, 'by', v_who, 'reason', v_note));
  elsif _action = 'withdraw' and v.status in ('draft', 'submitted') then
    if char_length(v_note) < 3 then raise exception 'VARIATION_REASON: say why it is being withdrawn' using errcode = 'P0001'; end if;
    update public.fee_variations x set status = 'withdrawn', decision_note = v_note, decided_at = now(), decided_by = auth.uid(), updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = v.id;
    perform public.fee_event(_tenant, v.project_id, v.id, 'withdrawn', jsonb_build_object('reason', v_note));
  else
    raise exception 'VARIATION_DECIDED: a % request cannot be changed that way', v.status using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', v.id, 'status', (select x.status from public.fee_variations x where x.id = v.id), 'version', v.version + 1, 'repeat', false);
end $$;

-- ---------- agreed charges ----------
create function public.save_fee_charge(_tenant uuid, _project uuid, _data jsonb, _request_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.project_fee_agreements; v_kind text := _data->>'kind'; v_label text := btrim(coalesce(_data->>'label', '')); v_amount numeric; v_month date; v_due date; v_var uuid; v_id uuid; v_fee numeric; v_planned numeric;
begin
  if not public.fee_access(_tenant, _project) then raise exception 'NOT_AUTHORISED: agreed charges need commercial access to this project' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'FEE_INVALID: the request is incomplete' using errcode = 'P0001'; end if;
  begin
    v_amount := nullif(_data->>'amount', '')::numeric; v_month := nullif(_data->>'period_month', '')::date; v_due := nullif(_data->>'due_on', '')::date; v_var := nullif(_data->>'variation_id', '')::uuid;
  exception when others then raise exception 'FEE_INVALID: check the amount and dates' using errcode = 'P0001'; end;
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || _project::text, 0));
  select c.id into v_id from public.fee_charges c where c.tenant_id = _tenant and c.request_id = _request_id;
  if found then return v_id; end if;
  select * into a from public.project_fee_agreements x where x.tenant_id = _tenant and x.project_id = _project;
  if not found then raise exception 'FEE_NOT_SET_UP: record the original fee agreement for this project first' using errcode = 'P0001'; end if;
  if v_kind is null or v_kind not in ('instalment', 'retainer', 'milestone') or char_length(v_label) < 3 or char_length(v_label) > 200 or v_amount is null or v_amount <= 0 or v_amount <> round(v_amount, 2) then
    raise exception 'FEE_INVALID: give the charge a description and an amount above 0' using errcode = 'P0001';
  end if;
  if v_var is not null and not exists (select 1 from public.fee_variations x where x.tenant_id = _tenant and x.id = v_var and x.project_id = _project and x.status = 'approved') then
    raise exception 'FEE_CHARGE_BASIS: a charge can only be tied to an approved variation on this project' using errcode = 'P0001';
  end if;
  if (v_kind = 'retainer' and a.basis <> 'retainer') or (v_kind = 'milestone' and a.basis <> 'milestone') or (v_kind = 'instalment' and a.basis <> 'fixed' and v_var is null) then
    raise exception 'FEE_CHARGE_BASIS: that kind of charge does not match how this project''s fee is agreed' using errcode = 'P0001';
  end if;
  if v_kind = 'retainer' then
    if v_month is null or v_month <> date_trunc('month', v_month)::date then raise exception 'FEE_INVALID: choose the month the retainer covers' using errcode = 'P0001'; end if;
    if v_amount > a.monthly_amount and v_var is null then raise exception 'FEE_OVER_AGREED: that is more than the agreed monthly amount' using errcode = 'P0001'; end if;
  else
    v_month := null;
    select c.agreed_fee into v_fee from public.project_commercials c where c.tenant_id = _tenant and c.project_id = _project;
    select coalesce(sum(c.amount), 0) into v_planned from public.fee_charges c where c.tenant_id = _tenant and c.project_id = _project and c.status = 'planned' and c.kind <> 'retainer';
    if v_fee is not null and a.basis in ('fixed', 'milestone', 'capped') and v_planned + v_amount > v_fee then
      raise exception 'FEE_OVER_AGREED: the planned charges would add up to more than the agreed fee' using errcode = 'P0001';
    end if;
  end if;
  begin
    insert into public.fee_charges (tenant_id, project_id, request_id, kind, label, amount, period_month, due_on, variation_id, created_by, updated_by)
    values (_tenant, _project, _request_id, v_kind, v_label, v_amount, v_month, v_due, v_var, auth.uid(), auth.uid()) returning id into v_id;
  exception when unique_violation then raise exception 'FEE_CHARGE_DUPLICATE: that month already has a retainer charge' using errcode = 'P0001'; end;
  return v_id;
end $$;

create function public.update_fee_charge(_tenant uuid, _charge uuid, _expected_version integer, _action text, _data jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare c public.fee_charges; v_on date; v_reason text := btrim(coalesce(_data->>'reason', '')); v_live boolean;
begin
  select * into c from public.fee_charges x where x.tenant_id = _tenant and x.id = _charge;
  if not found or not public.fee_access(_tenant, c.project_id) then raise exception 'NOT_AUTHORISED: agreed charges need commercial access to this project' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || c.project_id::text, 0));
  select * into c from public.fee_charges x where x.tenant_id = _tenant and x.id = _charge for update;
  if _expected_version is null or c.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  v_live := exists (select 1 from public.invoice_draft_charges d where d.tenant_id = _tenant and d.charge_id = _charge and d.active);
  if v_live then raise exception 'FEE_CHARGE_DRAFTED: this charge is on an invoice draft; void that draft first' using errcode = 'P0001'; end if;
  if c.status <> 'planned' then raise exception 'FEE_CHARGE_CANCELLED: this charge was cancelled' using errcode = 'P0001'; end if;
  if _action = 'cancel' then
    if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'FEE_REASON: say why the charge is being cancelled' using errcode = 'P0001'; end if;
    update public.fee_charges x set status = 'cancelled', cancel_reason = v_reason, updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = _charge;
  elsif _action = 'achieved' and c.kind = 'milestone' then
    begin v_on := nullif(_data->>'on', '')::date; exception when others then raise exception 'FEE_INVALID: check the date' using errcode = 'P0001'; end;
    if v_on > public.tenant_today(_tenant) then raise exception 'FEE_INVALID: a milestone cannot be reached in the future' using errcode = 'P0001'; end if;
    update public.fee_charges x set achieved_on = v_on, updated_at = now(), updated_by = auth.uid(), version = x.version + 1 where x.id = _charge;
  else
    raise exception 'FEE_INVALID: that change is not available for this charge' using errcode = 'P0001';
  end if;
  return c.version + 1;
end $$;

-- A draft made of agreed charges only: no timesheet lines are invented. Internal, like every draft.
create function public.create_fee_charge_draft(_tenant uuid, _project uuid, _charge_ids uuid[], _invoice_date date, _due_date date, _po_reference text, _note text, _vat_rate numeric, _expected_value numeric, _request_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_proj record; v_number integer; v_n integer; v_total numeric; v_from date; v_to date; v_bad integer;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoice drafts need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001'; end if;
  if _invoice_date is null or _due_date is null or _due_date < _invoice_date or _due_date - _invoice_date > 366 then
    raise exception 'INVOICE_DATES: the due date must be on or after the invoice date, within a year' using errcode = 'P0001';
  end if;
  if _vat_rate is not null and (_vat_rate < 0 or _vat_rate > 100 or _vat_rate <> round(_vat_rate, 2)) then raise exception 'INVOICE_VAT: enter the VAT rate as a percentage' using errcode = 'P0001'; end if;
  if char_length(coalesce(_po_reference, '')) > 120 or char_length(coalesce(_note, '')) > 500 then raise exception 'INVOICE_TEXT: keep the reference to 120 characters and the note to 500' using errcode = 'P0001'; end if;
  if _charge_ids is null or cardinality(_charge_ids) < 1 or cardinality(_charge_ids) > 50 or cardinality(_charge_ids) <> (select count(distinct x) from unnest(_charge_ids) x) then
    raise exception 'INVOICE_NOTHING: choose the agreed charges to draft' using errcode = 'P0001';
  end if;
  select p.id, p.reference, p.name, p.client_id, c.name as client_name into v_proj
  from public.projects p left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id where p.tenant_id = _tenant and p.id = _project;
  if not found then raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001'; end if;
  if v_proj.client_id is null then raise exception 'INVOICE_NO_CLIENT: this project has no client to invoice' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || _project::text, 0));
  select d.id into v_id from public.invoice_drafts d where d.tenant_id = _tenant and d.request_id = _request_id;
  if found then return jsonb_build_object('id', v_id, 'repeat', true); end if;
  select count(*), coalesce(sum(c.amount), 0), count(*) filter (where c.kind = 'milestone' and c.achieved_on is null),
         min(coalesce(c.period_month, c.achieved_on, _invoice_date)), max(coalesce((c.period_month + interval '1 month - 1 day')::date, c.achieved_on, _invoice_date))
    into v_n, v_total, v_bad, v_from, v_to
  from public.fee_charges c where c.tenant_id = _tenant and c.project_id = _project and c.status = 'planned' and c.id = any (_charge_ids);
  if v_n <> cardinality(_charge_ids) or _expected_value is null or round(_expected_value, 2) <> v_total then
    raise exception 'STALE_PREVIEW: the agreed charges changed since the preview; check them again' using errcode = 'P0001';
  end if;
  if v_bad > 0 then raise exception 'FEE_MILESTONE_NOT_REACHED: record the date a milestone was reached before invoicing it' using errcode = 'P0001'; end if;
  insert into public.invoice_draft_counters (tenant_id, last_number) values (_tenant, 1)
  on conflict (tenant_id) do update set last_number = public.invoice_draft_counters.last_number + 1 returning last_number into v_number;
  v_id := gen_random_uuid();
  insert into public.invoice_drafts (id, tenant_id, reference, request_id, project_id, client_id, project_reference, project_name, client_name,
    period_from, period_to, invoice_date, due_date, po_reference, note, vat_rate, created_by)
  values (v_id, _tenant, 'DRAFT-' || lpad(v_number::text, 4, '0'), _request_id, _project, v_proj.client_id, v_proj.reference, v_proj.name, v_proj.client_name,
    v_from, v_to, _invoice_date, _due_date, btrim(coalesce(_po_reference, '')), btrim(coalesce(_note, '')), _vat_rate, auth.uid());
  begin
    insert into public.invoice_draft_charges (tenant_id, draft_id, charge_id, kind, label, amount)
    select _tenant, v_id, c.id, c.kind, c.label, c.amount from public.fee_charges c where c.tenant_id = _tenant and c.project_id = _project and c.id = any (_charge_ids);
  exception when unique_violation then raise exception 'FEE_CHARGE_DRAFTED: one of these charges is already on an invoice draft' using errcode = 'P0001'; end;
  update public.invoice_drafts d set fee_total = v_total where d.tenant_id = _tenant and d.id = v_id;
  insert into public.invoice_draft_events (tenant_id, draft_id, action, actor_id) values (_tenant, v_id, 'created', auth.uid());
  return jsonb_build_object('id', v_id, 'repeat', false);
end $$;

-- ---------- guards on every draft, however it is made ----------
create function public.guard_invoice_draft_fee() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_basis text; v_fee numeric; v_billed numeric;
begin
  if tg_op = 'UPDATE' and new.status = 'void' and old.status <> 'void' then
    update public.invoice_draft_charges c set active = false where c.tenant_id = new.tenant_id and c.draft_id = new.id and c.active;
  end if;
  if new.status = 'void' then return null; end if;
  select a.basis into v_basis from public.project_fee_agreements a where a.tenant_id = new.tenant_id and a.project_id = new.project_id;
  if not found or v_basis not in ('fixed', 'milestone', 'capped') then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || new.tenant_id::text || ':' || new.project_id::text, 0));
  select c.agreed_fee into v_fee from public.project_commercials c where c.tenant_id = new.tenant_id and c.project_id = new.project_id;
  if v_fee is null then return null; end if;
  v_billed := public.fee_drafted(new.tenant_id, new.project_id);
  if v_billed > v_fee then
    raise exception 'FEE_CAP_EXCEEDED: % would take invoice drafts for % to % against an agreed fee of %; get the extra approved as a variation first', new.reference, new.project_reference, v_billed, v_fee using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger invoice_drafts_fee_guard after insert or update of total_value, fee_total, status on public.invoice_drafts for each row execute function public.guard_invoice_draft_fee();

create function public.guard_charge_draft_export() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.invoice_drafts d where d.tenant_id = new.tenant_id and d.id = new.draft_id and d.fee_total > 0) then
    raise exception 'EXPORT_HAS_CHARGES: this draft includes agreed fee charges, which the time-only export cannot carry' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoice_draft_exports_no_charges before insert on public.invoice_draft_exports for each row execute function public.guard_charge_draft_export();
create trigger xero_invoice_pushes_no_charges before insert on public.xero_invoice_pushes for each row execute function public.guard_charge_draft_export();

-- The one money calculation now carries agreed charges as a third part of net.
create or replace function public.invoice_draft_money(_tenant uuid, _draft uuid, _vat_rate numeric default null::numeric) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare d record; v_lines numeric; v_exp numeric; v_expn integer; v_fee numeric; v_feen integer; v_net numeric; v_rate numeric; v_vat numeric;
begin
  select x.total_value, x.expense_total, x.fee_total, x.vat_rate into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft;
  if not found then return null; end if;
  select coalesce(sum(l.value), 0) into v_lines from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = _draft;
  select coalesce(sum(e.amount), 0), count(*) into v_exp, v_expn from public.invoice_draft_expenses e where e.tenant_id = _tenant and e.draft_id = _draft;
  select coalesce(sum(c.amount), 0), count(*) into v_fee, v_feen from public.invoice_draft_charges c where c.tenant_id = _tenant and c.draft_id = _draft;
  v_net := d.total_value + d.expense_total + d.fee_total;
  v_rate := coalesce(d.vat_rate, _vat_rate);
  v_vat := case when v_rate is null then null else round(v_net * v_rate / 100, 2) end;
  return jsonb_build_object('labour', d.total_value, 'expenses', d.expense_total, 'fees', d.fee_total, 'net', v_net, 'vat_rate', v_rate, 'vat', v_vat, 'gross', v_net + v_vat,
    'expense_lines', v_expn, 'fee_lines', v_feen, 'consistent', v_lines = d.total_value and v_exp = d.expense_total and v_fee = d.fee_total);
end $function$;

-- ---------- one read for the fee position ----------
create function public.fee_position(_tenant uuid, _project uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_fin boolean := public.finance_admin(_tenant); v_work jsonb := '{}'::jsonb;
begin
  if not coalesce(public.has_commercial_access(_tenant), false) then raise exception 'NOT_AUTHORISED: fee management needs commercial access' using errcode = 'P0001'; end if;
  -- Hours and billing are Finance figures: only an Owner/Admin with Commercial on receives them.
  if v_fin then
    select coalesce(jsonb_object_agg(x.project_id::text, jsonb_build_object('time_enabled', x.time_enabled, 'approved_hours', x.approved_hours, 'chargeable_value', x.chargeable_value, 'unrated_hours', x.unrated_chargeable_hours)), '{}'::jsonb)
      into v_work from public.project_fee_performance(_tenant, _project) x;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'project_id', p.id, 'reference', p.reference, 'name', p.name, 'status', p.status, 'client_name', cl.name,
    'agreement', to_jsonb(a), 'agreed_fee', c.agreed_fee, 'budget_hours', c.budget_hours,
    'approved', (select jsonb_build_object('count', count(*), 'fee', coalesce(sum(v.approved_price), 0), 'hours', coalesce(sum(v.approved_hours), 0))
                 from public.fee_variations v where v.tenant_id = _tenant and v.project_id = p.id and v.status = 'approved'),
    'pending', (select jsonb_build_object('count', count(*), 'fee', coalesce(sum(v.price), 0), 'hours', coalesce(sum(v.extra_hours), 0), 'unpriced', count(*) filter (where v.price is null),
                 'submitted', count(*) filter (where v.status = 'submitted'))
                 from public.fee_variations v where v.tenant_id = _tenant and v.project_id = p.id and v.status in ('draft', 'submitted')),
    'billing', case when v_fin then (select jsonb_build_object('time', coalesce(sum(d.total_value), 0), 'charges', coalesce(sum(d.fee_total), 0), 'expenses', coalesce(sum(d.expense_total), 0),
                 'invoiced', coalesce(sum(d.total_value + d.fee_total) filter (where exists (select 1 from public.final_invoices f where f.tenant_id = _tenant and f.draft_id = d.id and f.cancelled_at is null)
                    or exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and i.draft_id = d.id and i.cancelled_at is null)), 0))
                 from public.invoice_drafts d where d.tenant_id = _tenant and d.project_id = p.id and d.status <> 'void') end,
    'work', v_work -> p.id::text
  ) order by p.reference, p.id), '[]'::jsonb) into v
  from public.projects p
  left join public.project_fee_agreements a on a.tenant_id = p.tenant_id and a.project_id = p.id
  left join public.project_commercials c on c.tenant_id = p.tenant_id and c.project_id = p.id
  left join public.clients cl on cl.tenant_id = p.tenant_id and cl.id = p.client_id
  where p.tenant_id = _tenant and (_project is null or p.id = _project) and (a.project_id is not null or _project is not null) and public.can_view_project(_tenant, p.id);
  return v;
end $$;

do $$
declare f text;
begin
  foreach f in array array['fee_access(uuid,uuid)', 'set_fee_agreement(uuid,uuid,integer,jsonb)', 'save_fee_variation(uuid,uuid,uuid,integer,jsonb,uuid)', 'move_fee_variation(uuid,uuid,integer,text,jsonb,uuid)',
    'save_fee_charge(uuid,uuid,jsonb,uuid)', 'update_fee_charge(uuid,uuid,integer,text,jsonb)', 'create_fee_charge_draft(uuid,uuid,uuid[],date,date,text,text,numeric,numeric,uuid)', 'fee_position(uuid,uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  foreach f in array array['fee_event(uuid,uuid,uuid,text,jsonb)', 'fee_drafted(uuid,uuid)', 'guard_fee_managed_commercials()', 'guard_invoice_draft_fee()', 'guard_charge_draft_export()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

CREATE OR REPLACE FUNCTION public.generate_final_invoice(_tenant uuid, _draft uuid, _expected_version integer, _request_id uuid, _bill_to text, _vat_rate numeric, _expected_gross numeric, _confirm boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d public.invoice_drafts; s public.invoice_settings; f record; m jsonb; v_no text; v_snap jsonb; v_id uuid; v_bill text := btrim(coalesce(_bill_to, '')); v_business text;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoices need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('final_invoice:' || _tenant::text, 0));
  select x.id, x.invoice_number, x.draft_id into f from public.final_invoices x where x.tenant_id = _tenant and x.request_id = _request_id;
  if found then
    if f.draft_id <> _draft then raise exception 'INVOICE_REQUEST: that request was used for another draft' using errcode = 'P0001'; end if;
    return jsonb_build_object('id', f.id, 'invoice_number', f.invoice_number, 'repeat', true);
  end if;
  if not coalesce(_confirm, false) then raise exception 'FINAL_CONFIRM: confirm that the invoice should be created' using errcode = 'P0001'; end if;
  select * into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft for update;
  if not found then raise exception 'INVOICE_NOT_FOUND: that draft no longer exists' using errcode = 'P0001'; end if;
  if d.status <> 'reviewed' then raise exception 'FINAL_NOT_REVIEWED: only a reviewed draft that has not been voided can become an invoice' using errcode = 'P0001'; end if;
  if _expected_version is null or d.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if exists (select 1 from public.final_invoices x where x.tenant_id = _tenant and x.draft_id = _draft and x.cancelled_at is null) then
    raise exception 'FINAL_EXISTS: a final invoice was already created from this draft' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and i.draft_id = _draft and i.cancelled_at is null) then
    raise exception 'FINAL_ALREADY_ISSUED: this draft is already recorded in Cash as an invoice issued by hand' using errcode = 'P0001';
  end if;
  select * into s from public.invoice_settings x where x.tenant_id = _tenant for update;
  if not found or s.legal_name = '' or s.address = '' then raise exception 'FINAL_SETTINGS: enter the business invoice details first' using errcode = 'P0001'; end if;
  if s.numbering_confirmed_at is null then raise exception 'FINAL_NUMBERING: confirm the next invoice number first' using errcode = 'P0001'; end if;
  if char_length(v_bill) < 5 or char_length(v_bill) > 600 then raise exception 'FINAL_BILL_TO: enter the client''s billing name and address' using errcode = 'P0001'; end if;
  if _vat_rate is not null and (_vat_rate < 0 or _vat_rate > 100 or _vat_rate <> round(_vat_rate, 2)) then raise exception 'INVOICE_VAT: enter the VAT rate as a percentage' using errcode = 'P0001'; end if;
  if d.vat_rate is not null and _vat_rate is not null and _vat_rate <> d.vat_rate then
    raise exception 'FINAL_VAT_CHANGED: this draft was made at % percent VAT, which cannot be changed here', d.vat_rate using errcode = 'P0001';
  end if;
  m := public.invoice_draft_money(_tenant, _draft, _vat_rate);
  if not (m->>'consistent')::boolean then raise exception 'FINAL_INCONSISTENT: this draft''s totals do not equal its lines' using errcode = 'P0001'; end if;
  if m->>'vat_rate' is null then raise exception 'FINAL_VAT_UNSET: choose the VAT rate; no rate is not the same as 0 percent' using errcode = 'P0001'; end if;
  if (m->>'net')::numeric <= 0 then raise exception 'FINAL_EMPTY: there is nothing to invoice on this draft' using errcode = 'P0001'; end if;
  if (m->>'vat')::numeric > 0 and s.vat_number = '' then raise exception 'FINAL_VAT_NUMBER: add the business VAT number before charging VAT' using errcode = 'P0001'; end if;
  if _expected_gross is null or round(_expected_gross, 2) <> (m->>'gross')::numeric then
    raise exception 'FINAL_MISMATCH: the total shown does not match the draft; refresh and check it again' using errcode = 'P0001';
  end if;
  v_no := public.final_invoice_number(s.number_prefix, s.next_number);
  if exists (select 1 from public.final_invoices x where x.tenant_id = _tenant and lower(x.invoice_number) = lower(v_no))
     or exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and lower(i.invoice_number) = lower(v_no))
     or exists (select 1 from public.invoice_draft_exports e where e.tenant_id = _tenant and lower(e.xero_invoice_number) = lower(v_no)) then
    raise exception 'FINAL_NUMBER_USED: % is already recorded for another invoice; confirm a higher next number', v_no using errcode = 'P0001';
  end if;
  select t.business_name into v_business from public.tenants t where t.id = _tenant;
  v_snap := jsonb_build_object(
    'invoice_number', v_no, 'draft_reference', d.reference, 'issue_date', d.invoice_date, 'due_date', d.due_date,
    'business', jsonb_build_object('name', v_business, 'legal_name', s.legal_name, 'address', s.address, 'company_number', s.company_number, 'vat_number', s.vat_number,
      'payment_details', s.payment_details, 'terms', s.terms),
    'bill_to', jsonb_build_object('client_name', d.client_name, 'address', v_bill),
    'project', jsonb_build_object('reference', d.project_reference, 'name', d.project_name),
    'po_reference', d.po_reference, 'period_from', d.period_from, 'period_to', d.period_to,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('date', l.work_date, 'person', l.employee_name, 'hours', l.hours, 'rate', l.rate, 'value', l.value, 'narrative', l.narrative)
      order by l.work_date, l.employee_name, l.id) from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = _draft), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('date', e.expense_date, 'category', e.category, 'details', e.details, 'amount', e.amount)
      order by e.expense_date, e.id) from public.invoice_draft_expenses e where e.tenant_id = _tenant and e.draft_id = _draft), '[]'::jsonb),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('label', c.label, 'kind', c.kind, 'amount', c.amount)
      order by c.created_at, c.id) from public.invoice_draft_charges c where c.tenant_id = _tenant and c.draft_id = _draft), '[]'::jsonb),
    'money', m - 'consistent' - 'expense_lines' - 'fee_lines');
  update public.invoice_settings x set next_number = x.next_number + 1, updated_at = now(), version = x.version + 1 where x.tenant_id = _tenant;
  insert into public.final_invoices (tenant_id, draft_id, request_id, invoice_number, number_prefix, number_seq, client_id, issue_date, due_date, net, vat_rate, vat, gross, snapshot, snapshot_sha256, generated_by)
  values (_tenant, _draft, _request_id, v_no, s.number_prefix, s.next_number, d.client_id, d.invoice_date, d.due_date, (m->>'net')::numeric, (m->>'vat_rate')::numeric, (m->>'vat')::numeric,
    (m->>'gross')::numeric, v_snap, encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex'), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'invoice_number', v_no, 'repeat', false);
end $function$;
