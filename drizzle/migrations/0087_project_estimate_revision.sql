-- Estimates: "newest" is now a per-project revision number handed out in the order estimates are recorded, not the clock time
-- (two estimates in one transaction share a timestamp, and the tie was broken by a random id). Existing rows are numbered in their
-- recorded order; nothing is removed.

alter table public.project_financial_estimates add column revision integer;
alter table public.project_financial_estimates disable trigger project_financial_estimates_locked;
update public.project_financial_estimates e set revision = n.rn
from (select id, row_number() over (partition by tenant_id, project_id order by created_at, as_at, id) as rn from public.project_financial_estimates) n
where n.id = e.id and e.revision is null;
alter table public.project_financial_estimates enable trigger project_financial_estimates_locked;
alter table public.project_financial_estimates add constraint project_financial_estimates_revision_set check (revision is not null and revision >= 1);
create unique index project_financial_estimates_revision_key on public.project_financial_estimates (tenant_id, project_id, revision);
comment on column public.project_financial_estimates.revision is 'Per-project sequence, 1 upwards in the order recorded. The highest revision is the current estimate; as_at is the date the person gave and never decides which is current.';

-- Every insert, whoever makes it, gets the next revision for its project under the project's lock.
create or replace function public.number_project_estimate() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  perform pg_advisory_xact_lock(hashtextextended('project_estimate:' || new.tenant_id::text || ':' || new.project_id::text, 0));
  select coalesce(max(e.revision), 0) + 1 into new.revision from public.project_financial_estimates e where e.tenant_id = new.tenant_id and e.project_id = new.project_id;
  return new;
end $function$;
revoke execute on function public.number_project_estimate() from public, anon, authenticated;
create trigger project_financial_estimates_number before insert on public.project_financial_estimates for each row execute function public.number_project_estimate();

CREATE OR REPLACE FUNCTION public.set_project_estimate(_tenant uuid, _project uuid, _data jsonb, _request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_progress numeric; v_cost numeric; v_as_at date; v_note text := btrim(coalesce(_data->>'note', ''));
begin
  if not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: project financials need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project) then raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'ESTIMATE_INVALID: the request is incomplete' using errcode = 'P0001'; end if;
  -- One estimate at a time per project: a repeat that waited here finds the first, and revisions are handed out in order.
  perform pg_advisory_xact_lock(hashtextextended('project_estimate:' || _tenant::text || ':' || _project::text, 0));
  select e.id into v_id from public.project_financial_estimates e where e.tenant_id = _tenant and e.request_id = _request_id;
  if found then return v_id; end if;
  begin
    v_progress := nullif(_data->>'progress_percent', '')::numeric; v_cost := nullif(_data->>'cost_to_complete', '')::numeric; v_as_at := nullif(_data->>'as_at', '')::date;
  exception when others then raise exception 'ESTIMATE_INVALID: check the percentage, amount and date' using errcode = 'P0001'; end;
  if v_as_at is null or v_as_at > public.cash_today(_tenant) or (v_progress is not null and (v_progress < 0 or v_progress > 100 or v_progress <> round(v_progress, 2)))
     or (v_cost is not null and (v_cost < 0 or v_cost > 999999999.99 or v_cost <> round(v_cost, 2))) or char_length(v_note) > 500 then
    raise exception 'ESTIMATE_INVALID: progress is 0 to 100, the cost is 0 or more, and the date cannot be in the future' using errcode = 'P0001';
  end if;
  insert into public.project_financial_estimates (tenant_id, project_id, request_id, as_at, progress_percent, cost_to_complete, note, created_by)
  values (_tenant, _project, _request_id, v_as_at, v_progress, v_cost, v_note, auth.uid()) returning id into v_id;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.project_financials(_tenant uuid, _project uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_today date; v_time boolean; v_projects jsonb; v_unlinked jsonb; v_client uuid;
begin
  if not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: project financials need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _project is not null then
    select p.client_id into v_client from public.projects p where p.tenant_id = _tenant and p.id = _project;
    if not found then raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001'; end if;
  end if;
  v_today := public.cash_today(_tenant);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);

  with pr as (
    select p.id, p.reference, p.name, p.status::text as status, p.client_id, cl.name as client_name, pc.agreed_fee, pc.budget_hours, pc.budget_basis, pc.original_budget,
           a.basis, a.original_fee, a.original_hours, a.unit_rate, a.hours_per_day, a.monthly_amount, a.agreement_reference
    from public.projects p
    left join public.clients cl on cl.tenant_id = p.tenant_id and cl.id = p.client_id
    left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id
    left join public.project_fee_agreements a on a.tenant_id = p.tenant_id and a.project_id = p.id
    where p.tenant_id = _tenant and (_project is null or p.id = _project)),
  tm as (
    select l.project_id as pid, sum(l.actual_hours) as tot,
           coalesce(sum(l.actual_hours) filter (where l.kind = 'project_chargeable'), 0) as ac,
           round(sum(l.actual_hours * r.loaded_hourly_rate), 2) as cost,
           coalesce(sum(l.actual_hours) filter (where r.id is null), 0) as unrated,
           round(sum(l.actual_hours * r.charge_out_rate) filter (where l.kind = 'project_chargeable'), 2) as val,
           coalesce(sum(l.actual_hours) filter (where r.id is null and l.kind = 'project_chargeable'), 0) as unrated_c,
           sum(case f.mode when 'agreed_hourly' then round(l.actual_hours * f.unit_rate, 2) when 'agreed_day' then round(l.actual_hours * f.unit_rate / f.hours_per_day, 2) end)
             filter (where l.kind = 'project_chargeable') as val_agreed,
           max(l.work_date) filter (where l.actual_hours > 0) as last_d
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    left join lateral (select er.id, er.charge_out_rate, er.loaded_hourly_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date order by er.effective_from desc limit 1) r on true
    left join lateral public.fee_time_rule(l.tenant_id, l.project_id) f on true
    where v_time and l.tenant_id = _tenant and t.status = 'approved' and l.kind in ('project_chargeable', 'project_non_chargeable') and l.actual_hours > 0
      and (_project is null or l.project_id = _project)
    group by l.project_id),
  ex as (
    select e.project_id as pid, count(*) as n, coalesce(sum(e.cost_amount - coalesce(e.vat_amount, 0)), 0) as cost, count(*) filter (where e.vat_amount is null and e.miles is null) as vat_unknown,
           coalesce(sum(e.recharge_amount) filter (where e.rechargeable), 0) as recharge, count(*) filter (where e.rechargeable and e.recharge_amount is null) as unpriced
    from public.expenses e where e.tenant_id = _tenant and e.status = 'approved' and e.project_id is not null and (_project is null or e.project_id = _project) group by e.project_id),
  al as (
    select a.project_id as pid, sum(a.hours) as hours, round(sum(a.hours * r.loaded_hourly_rate), 2) as cost, coalesce(sum(a.hours) filter (where r.id is null), 0) as unrated
    from public.allocations a
    join public.employees e on e.tenant_id = a.tenant_id and e.id = a.employee_id and e.active
    left join lateral (select er.id, er.loaded_hourly_rate from public.employee_rates er
      where er.tenant_id = a.tenant_id and er.employee_id = a.employee_id and er.effective_from <= a.allocation_date order by er.effective_from desc limit 1) r on true
    where a.tenant_id = _tenant and a.allocation_date >= v_today and a.hours > 0 and (_project is null or a.project_id = _project) group by a.project_id),
  adj as (select b.project_id as pid, sum(b.amount) as total from public.budget_adjustments b where b.tenant_id = _tenant group by b.project_id),
  est as (
    select distinct on (e.project_id) e.project_id as pid, e.as_at, e.progress_percent, e.cost_to_complete, e.note, e.created_at, e.revision
    from public.project_financial_estimates e where e.tenant_id = _tenant order by e.project_id, e.revision desc),
  va as (
    select v.project_id as pid, count(*) filter (where v.status = 'approved') as a_n, coalesce(sum(v.approved_price) filter (where v.status = 'approved'), 0) as a_fee,
           coalesce(sum(v.approved_hours) filter (where v.status = 'approved'), 0) as a_hours,
           count(*) filter (where v.status in ('draft', 'submitted')) as p_n, coalesce(sum(v.price) filter (where v.status in ('draft', 'submitted')), 0) as p_fee,
           coalesce(sum(v.extra_hours) filter (where v.status in ('draft', 'submitted')), 0) as p_hours, count(*) filter (where v.status in ('draft', 'submitted') and v.price is null) as p_unpriced
    from public.fee_variations v where v.tenant_id = _tenant group by v.project_id),
  ch as (
    select c.project_id as pid,
           coalesce(sum(c.amount) filter (where c.kind = 'milestone' and c.achieved_on is not null and c.achieved_on <= v_today), 0) as ms_reached,
           coalesce(sum(c.amount) filter (where c.kind = 'milestone'), 0) as ms_total, count(*) filter (where c.kind = 'milestone' and c.achieved_on is null) as ms_open,
           coalesce(sum(c.amount) filter (where c.kind = 'retainer' and (c.period_month + interval '1 month')::date <= v_today), 0) as rt_ended,
           coalesce(sum(c.amount) filter (where c.kind = 'retainer'), 0) as rt_total,
           coalesce(sum(c.amount) filter (where c.kind = 'instalment'), 0) as in_total, count(*) filter (where c.kind = 'instalment') as in_n
    from public.fee_charges c where c.tenant_id = _tenant and c.status = 'planned' group by c.project_id),
  dr as (
    select d.project_id as pid, count(*) as n, sum(d.total_value) as time_value, sum(d.fee_total) as fees, sum(d.expense_total) as expenses,
           coalesce(sum(round((d.total_value + d.fee_total + d.expense_total) * d.vat_rate / 100, 2)) filter (where d.vat_rate is not null), 0) as vat,
           count(*) filter (where d.vat_rate is null) as vat_unstated
    from public.invoice_drafts d where d.tenant_id = _tenant and d.status <> 'void'
      and not exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and i.draft_id = d.id and i.cancelled_at is null) group by d.project_id),
  iss as (
    select d.project_id as pid,
           count(*) filter (where i.cancelled_at is null) as n,
           coalesce(sum(i.gross_total) filter (where i.cancelled_at is null), 0) as gross,
           coalesce(sum(d.total_value) filter (where i.cancelled_at is null), 0) as net_time,
           coalesce(sum(d.fee_total) filter (where i.cancelled_at is null), 0) as net_fees,
           coalesce(sum(d.expense_total) filter (where i.cancelled_at is null), 0) as net_expenses,
           count(*) filter (where i.cancelled_at is null and d.vat_rate is not null
             and i.gross_total <> (d.total_value + d.fee_total + d.expense_total) + round((d.total_value + d.fee_total + d.expense_total) * d.vat_rate / 100, 2)) as mismatch,
           count(*) filter (where i.cancelled_at is null and d.vat_rate is null) as vat_unstated,
           coalesce(sum(rc.received) filter (where i.cancelled_at is null), 0) as received,
           coalesce(sum(i.gross_total - coalesce(rc.received, 0)) filter (where i.cancelled_at is null), 0) as outstanding,
           coalesce(sum(i.gross_total - coalesce(rc.received, 0)) filter (where i.cancelled_at is null and i.due_date < v_today and i.gross_total - coalesce(rc.received, 0) > 0), 0) as overdue,
           min(i.due_date) filter (where i.cancelled_at is null and i.gross_total - coalesce(rc.received, 0) > 0) as next_due,
           coalesce(sum(rc.reversed_n), 0) as reversed_n, coalesce(sum(rc.reversed), 0) as reversed,
           count(*) filter (where i.cancelled_at is not null) as cancelled_n, coalesce(sum(i.gross_total) filter (where i.cancelled_at is not null), 0) as cancelled_gross
    from public.issued_invoices i
    join public.invoice_drafts d on d.tenant_id = i.tenant_id and d.id = i.draft_id
    left join lateral (select sum(x.amount) as received, count(*) filter (where x.reverses_id is not null) as reversed_n, coalesce(-sum(x.amount) filter (where x.reverses_id is not null), 0) as reversed
      from public.invoice_receipts x where x.tenant_id = i.tenant_id and x.invoice_id = i.id) rc on true
    where i.tenant_id = _tenant group by d.project_id)
  select coalesce(jsonb_agg(jsonb_build_object(
    'project_id', pr.id, 'reference', pr.reference, 'name', pr.name, 'status', pr.status, 'client_id', pr.client_id, 'client_name', pr.client_name,
    'fee', jsonb_build_object('basis', pr.basis, 'original_fee', pr.original_fee, 'original_hours', pr.original_hours, 'agreed_fee', pr.agreed_fee, 'budget_hours', pr.budget_hours,
      'unit_rate', pr.unit_rate, 'hours_per_day', pr.hours_per_day, 'monthly_amount', pr.monthly_amount, 'agreement_reference', pr.agreement_reference,
      'approved', jsonb_build_object('count', coalesce(va.a_n, 0), 'fee', coalesce(va.a_fee, 0), 'hours', coalesce(va.a_hours, 0)),
      'pending', jsonb_build_object('count', coalesce(va.p_n, 0), 'fee', coalesce(va.p_fee, 0), 'hours', coalesce(va.p_hours, 0), 'unpriced', coalesce(va.p_unpriced, 0))),
    'time', case when v_time then jsonb_build_object('approved_hours', coalesce(tm.tot, 0), 'chargeable_hours', coalesce(tm.ac, 0),
      'labour_cost', case when coalesce(tm.unrated, 0) = 0 then coalesce(tm.cost, 0) end, 'unrated_hours', coalesce(tm.unrated, 0),
      'value_standard', case when coalesce(tm.unrated_c, 0) = 0 then coalesce(tm.val, 0) end, 'unrated_chargeable_hours', coalesce(tm.unrated_c, 0),
      'value_agreed', case when pr.basis in ('hourly', 'day') and exists (select 1 from public.fee_time_rule(_tenant, pr.id) f where f.mode in ('agreed_hourly', 'agreed_day')) then coalesce(tm.val_agreed, 0) end,
      'last_approved_date', tm.last_d) end,
    'expenses', jsonb_build_object('count', coalesce(ex.n, 0), 'cost', coalesce(ex.cost, 0), 'vat_unknown', coalesce(ex.vat_unknown, 0), 'recharge', coalesce(ex.recharge, 0), 'unpriced', coalesce(ex.unpriced, 0)),
    'budget', jsonb_build_object('basis', pr.budget_basis, 'current', case when pr.original_budget is not null then pr.original_budget + coalesce(adj.total, 0) end),
    'planned', jsonb_build_object('hours', coalesce(al.hours, 0), 'cost', case when coalesce(al.unrated, 0) = 0 then coalesce(al.cost, 0) end, 'unrated_hours', coalesce(al.unrated, 0)),
    'estimate', case when est.pid is not null then jsonb_build_object('as_at', est.as_at, 'progress_percent', est.progress_percent, 'cost_to_complete', est.cost_to_complete, 'note', est.note, 'recorded_at', est.created_at, 'revision', est.revision) end,
    'estimate_history', case when _project is not null then (select coalesce(jsonb_agg(jsonb_build_object('revision', h.revision, 'as_at', h.as_at, 'progress_percent', h.progress_percent,
        'cost_to_complete', h.cost_to_complete, 'note', h.note, 'recorded_at', h.created_at) order by h.revision desc), '[]'::jsonb)
      from (select * from public.project_financial_estimates e where e.tenant_id = _tenant and e.project_id = pr.id order by e.revision desc limit 50) h) end,
    'charges', jsonb_build_object('milestone_reached', coalesce(ch.ms_reached, 0), 'milestone_total', coalesce(ch.ms_total, 0), 'milestone_open', coalesce(ch.ms_open, 0),
      'retainer_ended', coalesce(ch.rt_ended, 0), 'retainer_total', coalesce(ch.rt_total, 0), 'instalment_total', coalesce(ch.in_total, 0), 'instalment_count', coalesce(ch.in_n, 0)),
    'drafts', jsonb_build_object('count', coalesce(dr.n, 0), 'time', coalesce(dr.time_value, 0), 'fees', coalesce(dr.fees, 0), 'expenses', coalesce(dr.expenses, 0), 'vat', coalesce(dr.vat, 0), 'vat_unstated', coalesce(dr.vat_unstated, 0)),
    'issued', jsonb_build_object('count', coalesce(iss.n, 0), 'gross', coalesce(iss.gross, 0), 'net_time', coalesce(iss.net_time, 0), 'net_fees', coalesce(iss.net_fees, 0), 'net_expenses', coalesce(iss.net_expenses, 0),
      'mismatch', coalesce(iss.mismatch, 0), 'vat_unstated', coalesce(iss.vat_unstated, 0), 'received', coalesce(iss.received, 0), 'outstanding', coalesce(iss.outstanding, 0), 'overdue', coalesce(iss.overdue, 0),
      'next_due', iss.next_due, 'reversed_count', coalesce(iss.reversed_n, 0), 'reversed', coalesce(iss.reversed, 0), 'cancelled_count', coalesce(iss.cancelled_n, 0), 'cancelled_gross', coalesce(iss.cancelled_gross, 0))
    ) order by pr.reference, pr.id), '[]'::jsonb) into v_projects
  from pr
  left join tm on tm.pid = pr.id left join ex on ex.pid = pr.id left join al on al.pid = pr.id left join adj on adj.pid = pr.id left join est on est.pid = pr.id
  left join va on va.pid = pr.id left join ch on ch.pid = pr.id left join dr on dr.pid = pr.id left join iss on iss.pid = pr.id
  where _project is not null or pr.agreed_fee is not null or pr.budget_hours is not null or pr.basis is not null or tm.pid is not null or ex.pid is not null
     or dr.pid is not null or iss.pid is not null or est.pid is not null;

  -- Invoices recorded by hand with no draft behind them carry no project, so they are listed apart and never counted in any project's figures.
  select jsonb_build_object('count', count(*), 'gross', coalesce(sum(q.gross_total), 0), 'outstanding', coalesce(sum(q.outstanding), 0),
    'items', coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'invoice_number', q.invoice_number, 'client_id', q.client_id, 'client_name', q.client_name, 'issue_date', q.issue_date,
      'due_date', q.due_date, 'gross', q.gross_total, 'outstanding', q.outstanding) order by q.issue_date desc, q.id) filter (where q.rn <= 200), '[]'::jsonb)) into v_unlinked
  from (select i.id, i.invoice_number, i.client_id, i.client_name, i.issue_date, i.due_date, i.gross_total,
          i.gross_total - coalesce((select sum(x.amount) from public.invoice_receipts x where x.tenant_id = i.tenant_id and x.invoice_id = i.id), 0) as outstanding,
          row_number() over (order by i.issue_date desc, i.id) as rn
        from public.issued_invoices i
        where i.tenant_id = _tenant and i.draft_id is null and i.cancelled_at is null and (_project is null or i.client_id is not distinct from v_client)) q;

  return jsonb_build_object('today', v_today, 'time_enabled', v_time, 'projects', v_projects, 'unlinked', v_unlinked);
end $function$;
