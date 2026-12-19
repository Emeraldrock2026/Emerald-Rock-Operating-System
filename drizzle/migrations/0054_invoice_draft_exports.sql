-- Phase 2 Finance, fourth slice: a kept record of each Xero CSV export of a reviewed invoice draft. Additive only.
-- The file itself is built in the browser and imported into Xero by hand; nothing here connects, posts or sends.

create table public.invoice_draft_exports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  draft_id uuid not null,
  xero_invoice_number text not null check (char_length(xero_invoice_number) between 1 and 50),
  xero_contact_name text not null check (char_length(xero_contact_name) between 1 and 255),
  account_code text not null check (char_length(account_code) between 1 and 20),
  tax_type text not null check (char_length(tax_type) between 1 and 100),
  reference text not null default '' check (char_length(reference) <= 255),
  row_count integer not null check (row_count > 0),
  total_value numeric(14,2) not null,
  draft_version integer not null,
  repeat boolean not null default false,
  exported_by uuid,
  exported_at timestamptz not null default now(),
  constraint invoice_draft_exports_draft_fk foreign key (tenant_id, draft_id) references public.invoice_drafts (tenant_id, id) on delete cascade
);
create index invoice_draft_exports_draft_idx on public.invoice_draft_exports (tenant_id, draft_id, exported_at);
create index invoice_draft_exports_number_idx on public.invoice_draft_exports (tenant_id, lower(xero_invoice_number));
revoke all on public.invoice_draft_exports from public, anon, authenticated;
grant select on public.invoice_draft_exports to authenticated;
grant all on public.invoice_draft_exports to service_role;
alter table public.invoice_draft_exports enable row level security;
create policy "Owner/Admins with Commercial on read invoice export records" on public.invoice_draft_exports
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create or replace function public.guard_invoice_draft_export()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'EXPORT_HISTORY_LOCKED: export records cannot be changed' using errcode = 'P0001';
end $$;
create trigger invoice_draft_exports_locked before update on public.invoice_draft_exports
  for each row execute function public.guard_invoice_draft_export();

-- Text that will be written to a CSV cell: present, bounded, no control characters, and never starting with a
-- character a spreadsheet would treat as a formula.
create or replace function public.invoice_export_text_ok(_value text, _max integer, _required boolean)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(
    case when _value is null or btrim(_value) = '' then not _required
         else char_length(_value) <= _max and _value = btrim(_value) and _value !~ '[[:cntrl:]]' and left(_value, 1) not in ('=', '+', '-', '@')
    end, false)
$$;
revoke execute on function public.invoice_export_text_ok(text, integer, boolean) from public, anon, authenticated;

-- Checks the draft as it is NOW, records the export and returns the frozen figures the file must be built from.
create or replace function public.record_invoice_export(
  _tenant uuid, _draft uuid, _expected_version integer, _xero_invoice_number text, _xero_contact_name text,
  _account_code text, _tax_type text, _reference text, _row_count integer, _total_value numeric, _confirm_repeat boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.invoice_drafts; v_prior integer; v_id uuid; v_lines jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: exports need an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_export:' || _tenant::text, 0));
  select * into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft for update;
  if not found then
    raise exception 'INVOICE_NOT_FOUND: that draft no longer exists' using errcode = 'P0001';
  end if;
  if d.status <> 'reviewed' then
    raise exception 'EXPORT_NOT_REVIEWED: only a reviewed draft that has not been voided can be exported' using errcode = 'P0001';
  end if;
  if _expected_version is null or d.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if not public.invoice_export_text_ok(_xero_invoice_number, 50, true) or not public.invoice_export_text_ok(_xero_contact_name, 255, true)
     or not public.invoice_export_text_ok(_account_code, 20, true) or not public.invoice_export_text_ok(_tax_type, 100, true)
     or not public.invoice_export_text_ok(_reference, 255, false) then
    raise exception 'EXPORT_TEXT: the contact name, invoice number, account code and tax type are needed, without line breaks, and cannot start with = + - or @' using errcode = 'P0001';
  end if;
  if lower(_xero_invoice_number) = lower(d.reference) then
    raise exception 'EXPORT_NUMBER_INTERNAL: the Xero invoice number must be different from the internal draft reference' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoice_draft_exports e where e.tenant_id = _tenant
             and lower(e.xero_invoice_number) = lower(_xero_invoice_number) and e.draft_id <> _draft) then
    raise exception 'EXPORT_NUMBER_USED: that Xero invoice number was already used for another draft' using errcode = 'P0001';
  end if;
  if _row_count is null or _row_count < 1 or _row_count > d.line_count or _total_value is null or round(_total_value, 2) <> d.total_value then
    raise exception 'EXPORT_MISMATCH: the file does not add up to the draft; refresh and check it again' using errcode = 'P0001';
  end if;
  select count(*) into v_prior from public.invoice_draft_exports e where e.tenant_id = _tenant and e.draft_id = _draft;
  if v_prior > 0 and not coalesce(_confirm_repeat, false) then
    raise exception 'EXPORT_REPEAT: this draft has already been exported; confirm before exporting it again' using errcode = 'P0001';
  end if;
  insert into public.invoice_draft_exports (tenant_id, draft_id, xero_invoice_number, xero_contact_name, account_code, tax_type, reference,
    row_count, total_value, draft_version, repeat, exported_by)
  values (_tenant, _draft, _xero_invoice_number, _xero_contact_name, _account_code, _tax_type, coalesce(btrim(_reference), ''),
    _row_count, d.total_value, d.version, v_prior > 0, auth.uid())
  returning id into v_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'employee_id', l.employee_id, 'employee_name', l.employee_name, 'work_date', l.work_date,
      'hours', l.hours, 'rate', l.rate, 'value', l.value) order by l.work_date, l.employee_name, l.id), '[]'::jsonb) into v_lines
  from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = _draft and l.active;
  return jsonb_build_object('export_id', v_id, 'repeat', v_prior > 0,
    'draft', jsonb_build_object('reference', d.reference, 'project_reference', d.project_reference, 'project_name', d.project_name,
      'period_from', d.period_from, 'period_to', d.period_to, 'invoice_date', d.invoice_date, 'due_date', d.due_date,
      'total_hours', d.total_hours, 'total_value', d.total_value, 'version', d.version),
    'lines', v_lines);
end $$;
revoke execute on function public.record_invoice_export(uuid, uuid, integer, text, text, text, text, text, integer, numeric, boolean) from public, anon;
grant execute on function public.record_invoice_export(uuid, uuid, integer, text, text, text, text, text, integer, numeric, boolean) to authenticated, service_role;

-- Same preview as before, with each time entry marked when it was on a draft that had been exported for Xero.
create or replace function public.invoice_eligible(_tenant uuid, _from date, _to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_time boolean; v_projects jsonb := '[]'::jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: invoice preparation needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  perform public.invoice_check_range(_from, _to);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  if v_time then
    select coalesce(jsonb_agg(jsonb_build_object(
        'project_id', p.id, 'reference', p.reference, 'name', p.name, 'client_id', p.client_id, 'client_name', c.name,
        'agreed_fee', pc.agreed_fee,
        'drafted_value', (select coalesce(sum(d.total_value), 0) from public.invoice_drafts d
                          where d.tenant_id = _tenant and d.project_id = p.id and d.status <> 'void'),
        'lines', x.lines) order by p.reference, p.id), '[]'::jsonb) into v_projects
    from (
      select e.project_id, jsonb_agg(jsonb_build_object(
          'line_id', e.line_id, 'employee_id', e.employee_id, 'employee_name', e.employee_name, 'work_date', e.work_date,
          'hours', e.hours, 'rate', e.rate, 'narrative', e.narrative,
          'exported_before', exists (select 1 from public.invoice_draft_lines dl
            join public.invoice_draft_exports ex on ex.tenant_id = dl.tenant_id and ex.draft_id = dl.draft_id
            where dl.tenant_id = _tenant and dl.timesheet_line_id = e.line_id)
        ) order by e.work_date, e.employee_name, e.line_id) as lines
      from public.invoice_eligible_lines(_tenant, null, _from, _to) e
      group by e.project_id) x
    join public.projects p on p.tenant_id = _tenant and p.id = x.project_id
    left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
    left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id;
  end if;
  return jsonb_build_object('from', _from, 'to', _to, 'time_enabled', v_time, 'projects', v_projects);
end $$;