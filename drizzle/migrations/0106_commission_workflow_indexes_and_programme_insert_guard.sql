-- Follow-up to 0105: cover the new foreign keys, and close a gap where a typed programme could be created already issued, skipping its integrity review.
create index commission_checks_fk_idx on public.commission_checks (tenant_id, commission_id);
create index commission_closeouts_fk_idx on public.commission_closeouts (tenant_id, project_id);
create index commission_events_fk_idx on public.commission_events (tenant_id, commission_id);
create index commission_launch_acks_employee_idx on public.commission_launch_acks (tenant_id, employee_id);
create index commission_launch_acks_pack_idx on public.commission_launch_acks (tenant_id, pack_id);
create index commissions_opportunity_fk_idx on public.commissions (tenant_id, opportunity_id);
create index commissions_project_fk_idx on public.commissions (tenant_id, project_id);
create index commissions_onboarding_fk_idx on public.commissions (tenant_id, onboarding_id);
create index programme_reviews_fk_idx on public.programme_reviews (tenant_id, record_id);

create or replace function public.guard_programme_revision() returns trigger language plpgsql security definer set search_path = public as $$
declare r public.programme_reviews;
begin
  if new.module_id <> 'programmes' then return new; end if;
  if coalesce(new.fields->>'kind', '') not in ('', 'working', 'submission', 'accepted', 'target', 'impact', 'compensation_event') then raise exception 'PROGRAMME_KIND: choose a programme type from the list' using errcode = 'P0001'; end if;
  -- A typed programme always starts as a draft, so it cannot be created already issued.
  if tg_op = 'INSERT' and coalesce(new.fields->>'kind', '') <> '' and new.status <> 'draft' and auth.uid() is not null then
    raise exception 'PROGRAMME_REVIEW: register the programme as a draft; it is issued after its integrity checklist is approved' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' and coalesce(old.fields->>'kind', '') <> ''
     and ((new.fields->>'kind') is distinct from (old.fields->>'kind') or (new.fields->>'programme_id') is distinct from (old.fields->>'programme_id') or (new.fields->>'revision') is distinct from (old.fields->>'revision')) then
    raise exception 'PROGRAMME_IDENTITY: a submitted programme keeps its type, ID and revision; register a new revision instead' using errcode = 'P0001';
  end if;
  -- A typed programme leaves draft only after its integrity checklist was approved for exactly what is being issued.
  if tg_op = 'UPDATE' and coalesce(new.fields->>'kind', '') <> '' and new.status in ('submitted', 'current') and old.status = 'draft' then
    select * into r from public.programme_reviews x where x.record_id = new.id order by x.reviewed_at desc limit 1;
    if r.id is null or r.outcome <> 'approved' or r.record_version <> old.version then raise exception 'PROGRAMME_REVIEW: the integrity checklist must be approved for this version before the programme is issued' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;