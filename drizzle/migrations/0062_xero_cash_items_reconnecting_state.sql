create or replace function public.xero_cash_items(_tenant uuid)
returns table (id uuid, xero_invoice_id text, invoice_number text, contact_name text, due_date date, expected_date date,
               total numeric, amount_paid numeric, amount_credited numeric, amount_due numeric, state text, version integer)
language sql stable security definer set search_path = public as $$
  select s.id, s.xero_invoice_id,
    case when i.id is null then s.invoice_number else i.invoice_number end,
    case when i.id is null then s.contact_name else i.contact_name end,
    case when i.id is null then s.due_date else i.due_date end,
    s.expected_date,
    case when i.id is null then s.total else i.total end,
    i.amount_paid, i.amount_credited,
    case when i.id is null then s.amount_due else i.amount_due end,
    case
      when c.tenant_id is null then 'disconnected'
      -- Signed in again but the organisation is not picked yet: nothing to compare with, so not "another organisation".
      when c.status = 'pending' or c.xero_tenant_id is null then 'no_copy'
      when c.xero_tenant_id is distinct from s.xero_tenant_id then 'other_organisation'
      when c.current_run_id is null or c.last_success_at is null then 'no_copy'
      when c.last_success_at < now() - interval '7 days' then 'too_old'
      when i.id is null then 'missing'
      when i.status = 'PAID' then 'paid'
      when i.amount_due <= 0 then 'nothing_due'
      when i.invoice_number <> '' and exists (select 1 from public.issued_invoices m where m.tenant_id = s.tenant_id
             and m.cancelled_at is null and lower(m.invoice_number) = lower(i.invoice_number)) then 'recorded_by_hand'
      else 'counted'
    end,
    s.version
  from public.xero_cash_selections s
  left join public.xero_connections c on c.tenant_id = s.tenant_id
  left join public.xero_invoice_snapshots i on i.tenant_id = s.tenant_id and i.run_id = c.current_run_id
       and c.xero_tenant_id = s.xero_tenant_id and i.xero_invoice_id = s.xero_invoice_id
  where s.tenant_id = _tenant and s.removed_at is null
$$;
revoke execute on function public.xero_cash_items(uuid) from public, anon, authenticated;