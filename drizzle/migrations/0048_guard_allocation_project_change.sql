-- Review finding: moving kept work on a blocked day to another project is new work for that project, so it is refused too.
create or replace function public.guard_allocation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_status public.project_status;
  v_active boolean;
  v_closure text;
begin
  select active into v_active from public.employees where tenant_id = new.tenant_id and id = new.employee_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that person does not belong to this business' using errcode = '23503';
  end if;
  select status into v_status from public.projects where tenant_id = new.tenant_id and id = new.project_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that project does not belong to this business' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.employee_id <> old.employee_id) and not v_active then
    raise exception 'EMPLOYEE_INACTIVE: inactive people cannot receive new allocations' using errcode = 'P0001';
  end if;
  if (tg_op = 'INSERT' or new.project_id <> old.project_id or new.allocation_date <> old.allocation_date)
     and v_status in ('draft', 'completed', 'archived') then
    raise exception 'PROJECT_NOT_ALLOCATABLE: % projects cannot receive allocations', v_status using errcode = 'P0001';
  end if;
  -- Work already booked stays; only new work, moved work and extra hours are checked.
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date
     or new.project_id <> old.project_id or new.hours > old.hours then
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
end $$;
