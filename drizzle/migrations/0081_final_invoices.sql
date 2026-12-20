create table public.invoice_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  legal_name text not null default '', address text not null default '', company_number text not null default '', vat_number text not null default '',
  payment_details text not null default '', terms text not null default '',
  number_prefix text not null default 'INV' check (number_prefix ~ '^[A-Z0-9]{1,8}$'),
  next_number integer not null default 1 check (next_number between 1 and 9999999),
  numbering_confirmed_at timestamptz, numbering_confirmed_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid, version integer not null default 1);
grant select on public.invoice_settings to authenticated;
grant all on public.invoice_settings to service_role;
alter table public.invoice_settings enable row level security;
create policy "Owner/Admins with Commercial on read invoice settings" on public.invoice_settings for select to authenticated using (public.finance_admin(tenant_id));

create table public.final_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  draft_id uuid not null, request_id uuid not null,
  invoice_number text not null, number_prefix text not null, number_seq integer not null,
  client_id uuid not null, issue_date date not null, due_date date not null,
  net numeric(12,2) not null check (net > 0), vat_rate numeric(5,2) not null check (vat_rate between 0 and 100),
  vat numeric(12,2) not null check (vat >= 0), gross numeric(12,2) not null,
  snapshot jsonb not null, snapshot_sha256 text not null,
  generated_by uuid, generated_at timestamptz not null default now(),
  issued_invoice_id uuid, issued_at timestamptz, issued_by uuid,
  cancelled_at timestamptz, cancelled_by uuid, cancel_reason text,
  constraint final_invoices_adds_up check (gross = net + vat),
  constraint final_invoices_tenant_id_id_key unique (tenant_id, id),
  constraint final_invoices_request_key unique (tenant_id, request_id),
  constraint final_invoices_draft_fk foreign key (tenant_id, draft_id) references public.invoice_drafts (tenant_id, id),
  constraint final_invoices_client_fk foreign key (tenant_id, client_id) references public.clients (tenant_id, id),
  constraint final_invoices_issued_fk foreign key (tenant_id, issued_invoice_id) references public.issued_invoices (tenant_id, id));
create unique index final_invoices_number_key on public.final_invoices (tenant_id, lower(invoice_number));
create unique index final_invoices_one_live on public.final_invoices (tenant_id, draft_id) where cancelled_at is null;
create unique index final_invoices_issued_once on public.final_invoices (issued_invoice_id) where issued_invoice_id is not null;
create index final_invoices_client_idx on public.final_invoices (tenant_id, client_id);
grant select on public.final_invoices to authenticated;
grant all on public.final_invoices to service_role;
alter table public.final_invoices enable row level security;
create policy "Owner/Admins with Commercial on read final invoices" on public.final_invoices for select to authenticated using (public.finance_admin(tenant_id));

-- The frozen copy never changes. Only the one-off link to Cash and the one-off cancellation may be written, each once.
create function public.guard_final_invoice() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'FINAL_LOCKED: a final invoice is kept permanently' using errcode = 'P0001'; end if;
  if new.tenant_id is distinct from old.tenant_id or new.draft_id is distinct from old.draft_id or new.request_id is distinct from old.request_id
     or new.invoice_number is distinct from old.invoice_number or new.number_prefix is distinct from old.number_prefix or new.number_seq is distinct from old.number_seq
     or new.client_id is distinct from old.client_id or new.issue_date is distinct from old.issue_date or new.due_date is distinct from old.due_date
     or new.net is distinct from old.net or new.vat_rate is distinct from old.vat_rate or new.vat is distinct from old.vat or new.gross is distinct from old.gross
     or new.snapshot is distinct from old.snapshot or new.snapshot_sha256 is distinct from old.snapshot_sha256
     or new.generated_by is distinct from old.generated_by or new.generated_at is distinct from old.generated_at
     or (old.issued_invoice_id is not null and new.issued_invoice_id is distinct from old.issued_invoice_id)
     or (old.cancelled_at is not null and (new.cancelled_at is distinct from old.cancelled_at or new.cancel_reason is distinct from old.cancel_reason)) then
    raise exception 'FINAL_LOCKED: a final invoice keeps its original details' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger final_invoices_locked before update or delete on public.final_invoices for each row execute function public.guard_final_invoice();

create function public.guard_final_invoice_draft() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'reviewed' and new.status <> 'reviewed' and exists (
      select 1 from public.final_invoices f where f.tenant_id = old.tenant_id and f.draft_id = old.id and f.cancelled_at is null) then
    raise exception 'DRAFT_HAS_FINAL: a final invoice was created from this draft; cancel that invoice first' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoice_drafts_final_guard before update on public.invoice_drafts for each row execute function public.guard_final_invoice_draft();

create function public.final_invoice_number(_prefix text, _seq integer) returns text language sql immutable set search_path = public as $$
  select _prefix || '-' || lpad(_seq::text, 5, '0')
$$;

create function public.set_invoice_settings(_tenant uuid, _expected_version integer, _legal_name text, _address text, _company_number text, _vat_number text, _payment_details text, _terms text) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoice details need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(_legal_name, ''))) not between 2 and 200 or char_length(btrim(coalesce(_address, ''))) not between 5 and 600
     or char_length(coalesce(_company_number, '')) > 40 or char_length(coalesce(_vat_number, '')) > 40
     or char_length(coalesce(_payment_details, '')) > 1000 or char_length(coalesce(_terms, '')) > 1000 then
    raise exception 'FINAL_SETTINGS_TEXT: the legal name and address are needed; keep each box within its limit' using errcode = 'P0001';
  end if;
  select s.version into v from public.invoice_settings s where s.tenant_id = _tenant for update;
  if not found then
    if _expected_version is not null then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    insert into public.invoice_settings (tenant_id, legal_name, address, company_number, vat_number, payment_details, terms, updated_by)
    values (_tenant, btrim(_legal_name), btrim(_address), btrim(coalesce(_company_number, '')), btrim(coalesce(_vat_number, '')), btrim(coalesce(_payment_details, '')), btrim(coalesce(_terms, '')), auth.uid());
    return 1;
  end if;
  if _expected_version is distinct from v then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  update public.invoice_settings s set legal_name = btrim(_legal_name), address = btrim(_address), company_number = btrim(coalesce(_company_number, '')),
    vat_number = btrim(coalesce(_vat_number, '')), payment_details = btrim(coalesce(_payment_details, '')), terms = btrim(coalesce(_terms, '')),
    updated_at = now(), updated_by = auth.uid(), version = s.version + 1 where s.tenant_id = _tenant;
  return v + 1;
end $$;

-- Confirms the prefix and the next number. It may only move past numbers already used, never back onto one.
create function public.confirm_invoice_numbering(_tenant uuid, _expected_version integer, _prefix text, _next_number integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer; v_no text;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoice numbering needs an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _prefix is null or _prefix !~ '^[A-Z0-9]{1,8}$' or _next_number is null or _next_number < 1 or _next_number > 9999999 then
    raise exception 'FINAL_NUMBERING_BAD: use a prefix of up to 8 capital letters or digits and a next number of 1 or more' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('final_invoice:' || _tenant::text, 0));
  select s.version into v from public.invoice_settings s where s.tenant_id = _tenant for update;
  if not found then raise exception 'FINAL_SETTINGS: enter the business invoice details first' using errcode = 'P0001'; end if;
  if _expected_version is distinct from v then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if _next_number <= coalesce((select max(f.number_seq) from public.final_invoices f where f.tenant_id = _tenant and f.number_prefix = _prefix), 0) then
    raise exception 'FINAL_NUMBER_USED: that number has already been used; choose a higher one' using errcode = 'P0001';
  end if;
  v_no := public.final_invoice_number(_prefix, _next_number);
  if exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and lower(i.invoice_number) = lower(v_no))
     or exists (select 1 from public.invoice_draft_exports e where e.tenant_id = _tenant and lower(e.xero_invoice_number) = lower(v_no)) then
    raise exception 'FINAL_NUMBER_USED: % is already recorded for another invoice; choose a higher number', v_no using errcode = 'P0001';
  end if;
  update public.invoice_settings s set number_prefix = _prefix, next_number = _next_number, numbering_confirmed_at = now(), numbering_confirmed_by = auth.uid(),
    updated_at = now(), updated_by = auth.uid(), version = s.version + 1 where s.tenant_id = _tenant;
  return v + 1;
end $$;

create function public.generate_final_invoice(_tenant uuid, _draft uuid, _expected_version integer, _request_id uuid, _bill_to text, _vat_rate numeric, _expected_gross numeric, _confirm boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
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
    'money', m - 'consistent' - 'expense_lines');
  update public.invoice_settings x set next_number = x.next_number + 1, updated_at = now(), version = x.version + 1 where x.tenant_id = _tenant;
  insert into public.final_invoices (tenant_id, draft_id, request_id, invoice_number, number_prefix, number_seq, client_id, issue_date, due_date, net, vat_rate, vat, gross, snapshot, snapshot_sha256, generated_by)
  values (_tenant, _draft, _request_id, v_no, s.number_prefix, s.next_number, d.client_id, d.invoice_date, d.due_date, (m->>'net')::numeric, (m->>'vat_rate')::numeric, (m->>'vat')::numeric,
    (m->>'gross')::numeric, v_snap, encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex'), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'invoice_number', v_no, 'repeat', false);
end $$;

-- The only way a generated invoice becomes an issued one: an explicit action, once, through the existing Cash rules.
create function public.issue_final_invoice(_tenant uuid, _final uuid, _request_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare f public.final_invoices; v_id uuid;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoices need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001'; end if;
  select * into f from public.final_invoices x where x.tenant_id = _tenant and x.id = _final for update;
  if not found then raise exception 'FINAL_NOT_FOUND: that invoice no longer exists' using errcode = 'P0001'; end if;
  if f.issued_invoice_id is not null then return f.issued_invoice_id; end if;
  if f.cancelled_at is not null then raise exception 'FINAL_CANCELLED: that invoice was cancelled' using errcode = 'P0001'; end if;
  v_id := public.record_issued_invoice(_tenant, f.client_id, f.invoice_number, f.issue_date, f.due_date, f.gross, f.draft_id, 'Created here as ' || f.invoice_number, _request_id);
  update public.final_invoices x set issued_invoice_id = v_id, issued_at = now(), issued_by = auth.uid() where x.tenant_id = _tenant and x.id = _final;
  return v_id;
end $$;

-- Cancelling keeps the invoice and its number on record; the number is never used again. An invoice recorded as issued must be cancelled in Cash first.
create function public.cancel_final_invoice(_tenant uuid, _final uuid, _reason text) returns void
language plpgsql security definer set search_path = public as $$
declare f public.final_invoices; v_reason text := btrim(coalesce(_reason, ''));
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoices need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  select * into f from public.final_invoices x where x.tenant_id = _tenant and x.id = _final for update;
  if not found then raise exception 'FINAL_NOT_FOUND: that invoice no longer exists' using errcode = 'P0001'; end if;
  if f.cancelled_at is not null then raise exception 'FINAL_CANCELLED: that invoice was already cancelled' using errcode = 'P0001'; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'INVOICE_REASON: say why, in up to 500 characters' using errcode = 'P0001'; end if;
  if f.issued_invoice_id is not null and exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and i.id = f.issued_invoice_id and i.cancelled_at is null) then
    raise exception 'FINAL_ISSUED: this invoice is recorded as issued; cancel it in Cash first' using errcode = 'P0001';
  end if;
  update public.final_invoices x set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason where x.tenant_id = _tenant and x.id = _final;
end $$;

revoke execute on function public.set_invoice_settings(uuid, integer, text, text, text, text, text, text) from public, anon;
revoke execute on function public.confirm_invoice_numbering(uuid, integer, text, integer) from public, anon;
revoke execute on function public.generate_final_invoice(uuid, uuid, integer, uuid, text, numeric, numeric, boolean) from public, anon;
revoke execute on function public.issue_final_invoice(uuid, uuid, uuid) from public, anon;
revoke execute on function public.cancel_final_invoice(uuid, uuid, text) from public, anon;
grant execute on function public.set_invoice_settings(uuid, integer, text, text, text, text, text, text) to authenticated;
grant execute on function public.confirm_invoice_numbering(uuid, integer, text, integer) to authenticated;
grant execute on function public.generate_final_invoice(uuid, uuid, integer, uuid, text, numeric, numeric, boolean) to authenticated;
grant execute on function public.issue_final_invoice(uuid, uuid, uuid) to authenticated;
grant execute on function public.cancel_final_invoice(uuid, uuid, text) to authenticated;