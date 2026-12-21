create table public.internal_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  activity text not null check (activity in ('business_development','admin','training','management','other')),
  allocation_date date not null,
  hours numeric(5,2) not null check (hours > 0 and hours <= 24),
  note text check (note is null or length(note) <= 200),
  needs_review boolean not null default false,
  client_request_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, client_request_id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete restrict
);
comment on table public.internal_allocations is 'Planned internal (non-project, never billable) time in the Resource Planner. Consumes availability; never read by invoicing or project figures.';
create index internal_allocations_tenant_date_idx on public.internal_allocations (tenant_id, allocation_date);
create index internal_allocations_employee_date_idx on public.internal_allocations (tenant_id, employee_id, allocation_date);

grant select, insert, update, delete on public.internal_allocations to authenticated;
grant all on public.internal_allocations to service_role;
alter table public.internal_allocations enable row level security;

create policy "Managers see all internal time; employees see their own" on public.internal_allocations for select to authenticated
  using (public.module_enabled(tenant_id, 'resource_planning') and (public.is_tenant_manager(tenant_id) or (public.is_active_member(tenant_id) and employee_id = public.current_employee_id(tenant_id))));
create policy "Managers can add internal time" on public.internal_allocations for insert to authenticated
  with check (public.module_enabled(tenant_id, 'resource_planning') and public.is_tenant_manager(tenant_id));
create policy "Managers can update internal time" on public.internal_allocations for update to authenticated
  using (public.module_enabled(tenant_id, 'resource_planning') and public.is_tenant_manager(tenant_id))
  with check (public.module_enabled(tenant_id, 'resource_planning') and public.is_tenant_manager(tenant_id));
create policy "Managers can remove internal time" on public.internal_allocations for delete to authenticated
  using (public.module_enabled(tenant_id, 'resource_planning') and public.is_tenant_manager(tenant_id));

create or replace function public.guard_internal_allocation() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_active boolean;
  v_closure text;
begin
  select active into v_active from public.employees where tenant_id = new.tenant_id and id = new.employee_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that person does not belong to this business' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.employee_id <> old.employee_id) and not coalesce(v_active, false) then
    raise exception 'EMPLOYEE_INACTIVE: inactive people cannot receive new allocations' using errcode = 'P0001';
  end if;
  -- Time already planned stays; only new time, moved time and extra hours are checked.
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date or new.hours > old.hours then
    v_closure := public.calendar_closure_name(new.tenant_id, new.allocation_date);
    if v_closure is not null then
      raise exception 'DATE_CLOSED: the business is closed on that date (%)', v_closure using errcode = 'P0001';
    end if;
    if exists (select 1 from public.leave_requests r where r.tenant_id = new.tenant_id and r.employee_id = new.employee_id
               and r.status = 'approved' and r.starts_on <= new.allocation_date and r.ends_on >= new.allocation_date) then
      raise exception 'PERSON_UNAVAILABLE: that person is not available on that date' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $function$;
revoke all on function public.guard_internal_allocation() from public, anon, authenticated;

create trigger internal_allocations_stamp_insert before insert on public.internal_allocations for each row execute function public.stamp_insert();
create trigger internal_allocations_stamp_update before update on public.internal_allocations for each row execute function public.stamp_update();
create trigger internal_allocations_guard before insert or update on public.internal_allocations for each row execute function public.guard_internal_allocation();
create trigger internal_allocations_audit after insert or delete or update on public.internal_allocations for each row execute function public.write_audit('allocation');

create or replace function public.flag_inactive_employee_allocations() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  update public.allocations set needs_review = true
  where tenant_id = new.tenant_id and employee_id = new.id
    and allocation_date >= public.tenant_today(new.tenant_id) and not needs_review;
  update public.internal_allocations set needs_review = true
  where tenant_id = new.tenant_id and employee_id = new.id
    and allocation_date >= public.tenant_today(new.tenant_id) and not needs_review;
  return null;
end $function$;