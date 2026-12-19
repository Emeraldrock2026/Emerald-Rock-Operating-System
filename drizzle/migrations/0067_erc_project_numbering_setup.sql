do $$
declare
  t constant uuid := '9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7';
  rec record; cur record; v_new text; v_number uuid;
begin
  if not exists (select 1 from public.tenants where id = t and project_prefix = 'ERC') then
    raise notice 'Emerald Rock is not in this database: numbering setup skipped';
    return;
  end if;
  insert into public.project_numbering_settings (tenant_id, reserved_through) values (t, 559) on conflict (tenant_id) do nothing;
  for rec in select * from (values
      ('688ec392-7e80-4bca-b9e7-34cd7d2c6270'::uuid, 'ERC-0001', 556, 'York Central – Plots E1–E3'),
      ('db374a8c-e0fe-4462-a17e-48d7de8d9f59'::uuid, 'ERC-0002', 555, null),
      ('ec3ef0e2-d18e-42e3-99cd-fca7044fa6ca'::uuid, 'ERC-0003', 553, null)
    ) v(project_id, old_ref, number, new_name) loop
    v_new := 'ERC-26-' || lpad(rec.number::text, 4, '0') || '-BUI-TND';
    select p.reference, p.name, p.number_id into cur from public.projects p where p.tenant_id = t and p.id = rec.project_id for update;
    if not found then
      raise notice 'Project % is not in this database: skipped', rec.project_id;
      continue;
    end if;
    if cur.reference = v_new then continue; end if;
    if cur.reference <> rec.old_ref or cur.number_id is not null then
      raise exception 'ERC numbering: project % is at reference %, expected %; nothing was changed', rec.project_id, cur.reference, rec.old_ref;
    end if;
    if exists (select 1 from public.projects p where p.tenant_id = t and p.reference = v_new)
       or exists (select 1 from public.project_numbers n where n.tenant_id = t and (n.number = rec.number or n.reference = v_new))
       or exists (select 1 from public.project_reference_aliases a where a.tenant_id = t and a.alias in (v_new, rec.old_ref)) then
      raise exception 'ERC numbering: % or % is already in use; nothing was changed', v_new, rec.old_ref;
    end if;
    insert into public.project_numbers (tenant_id, number, year2, sector, service, reference, source, note, project_id)
    values (t, rec.number, 26, 'BUI', 'TND', v_new, 'historic', 'Matched to the issued proposal; approved by Dan Thorpe on 19/12/2026', rec.project_id)
    returning id into v_number;
    insert into public.project_reference_aliases (tenant_id, project_id, alias, reason)
    values (t, rec.project_id, rec.old_ref, 'Replaced by ' || v_new || ' under the numbering standard, 19/12/2026');
    update public.projects p set reference = v_new, number_id = v_number, sector_code = 'BUI', service_code = 'TND',
      name = case when rec.new_name is not null and p.name = v_new then rec.new_name else p.name end
    where p.tenant_id = t and p.id = rec.project_id;
  end loop;
end $$;