revoke all on public.final_invoices, public.invoice_settings from public, anon, authenticated;
grant select on public.final_invoices, public.invoice_settings to authenticated;
create index final_invoices_issued_idx on public.final_invoices (tenant_id, issued_invoice_id);