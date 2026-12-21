create or replace function public.guard_hr_document_history() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'hr_document_assignments' and tg_op = 'UPDATE' then
    if old.acknowledged_at is null and new.acknowledged_at is not null and new.acknowledged_by is not null
       and new.id = old.id and new.tenant_id = old.tenant_id and new.version_id = old.version_id and new.employee_id = old.employee_id
       and new.assigned_at = old.assigned_at and new.assigned_by is not distinct from old.assigned_by then
      return new;
    end if;
  end if;
  raise exception 'HRDOC_HISTORY_FIXED: issued documents and acknowledgements cannot be changed or removed' using errcode = 'P0001';
end $$;