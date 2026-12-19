create or replace function public.assign_project_reference() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_seq integer; v_prefix text; r public.project_numbers; v_id uuid;
begin
  if not exists (select 1 from public.project_numbering_settings s where s.tenant_id = new.tenant_id) then
    new.number_id := null; new.sector_code := null; new.service_code := null;
    select project_prefix into v_prefix from public.tenants where id = new.tenant_id;
    loop
      insert into public.project_reference_counters (tenant_id, last_value) values (new.tenant_id, 1)
      on conflict (tenant_id) do update set last_value = public.project_reference_counters.last_value + 1
      returning last_value into v_seq;
      new.reference := v_prefix || '-' || case when v_seq >= 1000 then v_seq::text else lpad(v_seq::text, 4, '0') end;
      exit when not exists (select 1 from public.project_reference_aliases a where a.tenant_id = new.tenant_id and a.alias = new.reference);
    end loop;
    return new;
  end if;
  if new.number_id is not null then
    select * into r from public.project_numbers n where n.tenant_id = new.tenant_id and n.id = new.number_id for update;
    if not found then raise exception 'NUMBERING_NOT_FOUND: that project number is not in the register' using errcode = 'P0001'; end if;
    if r.project_id is not null then raise exception 'NUMBERING_IN_USE: that project number already belongs to a project' using errcode = 'P0001'; end if;
    if r.opportunity_id is not null then
      if coalesce(current_setting('erc.award_opportunity', true), '') <> r.opportunity_id::text then
        raise exception 'NUMBERING_RESERVED: that number is reserved for an opportunity and is used when its appointment is confirmed' using errcode = 'P0001';
      end if;
    elsif not coalesce(public.is_tenant_admin(new.tenant_id), false) then
      raise exception 'NOT_AUTHORISED: only an Owner/Admin can use a registered historic number' using errcode = 'P0001';
    end if;
  else
    v_id := public.numbering_issue(new.tenant_id, new.sector_code, new.service_code);
    select * into r from public.project_numbers n where n.id = v_id;
  end if;
  new.number_id := r.id; new.reference := r.reference; new.sector_code := r.sector; new.service_code := r.service;
  return new;
end $$;
revoke all on function public.assign_project_reference() from public, anon, authenticated;