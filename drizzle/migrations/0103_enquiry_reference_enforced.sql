-- Reference on receipt, enforced (follows 0102). On the numbering standard:
--  * no enquiry can be committed without its official reference, whichever function inserted it (deferred check, so
--    receive_enquiry() and approve_client_onboarding() can insert and number in one transaction);
--  * an enquiry's reference never changes once given;
--  * approving a client onboarding form with "create enquiry" issues the reference in the same transaction;
--  * a closed historic enquiry can be given its missing reference without reopening it: lost / no bid take a number,
--    a won enquiry takes exactly its project's registered reference (never a second number).
-- Existing rows are not touched.
create function pg_temp.patch_fn(_name text, _from text, _to text) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_new text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  v_new := replace(v_def, _from, _to);
  if v_new = v_def then raise exception 'patch %: nothing matched %', _name, _from; end if;
  execute v_new;
end $$;

create or replace function public.guard_opportunity_reference() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.reference is not null and new.reference is distinct from old.reference then
      raise exception 'IMMUTABLE: an enquiry keeps the reference it was given' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if exists (select 1 from public.project_numbering_settings s where s.tenant_id = new.tenant_id)
     and exists (select 1 from public.opportunities x where x.id = new.id and x.reference is null) then
    raise exception 'OPP_REFERENCE: a new enquiry needs its official reference; log it with a sector and service' using errcode = 'P0001';
  end if;
  return null;
end $$;
revoke all on function public.guard_opportunity_reference() from public, anon, authenticated;

create trigger opportunities_reference_keep before update of reference on public.opportunities
  for each row execute function public.guard_opportunity_reference();
create constraint trigger opportunities_reference_required after insert on public.opportunities
  deferrable initially deferred for each row execute function public.guard_opportunity_reference();

-- Client onboarding approval: the enquiry it creates is numbered in the same transaction.
select pg_temp.patch_fn('approve_client_onboarding', 'v_active boolean; v_trading text;', 'v_active boolean; v_trading text; v_number uuid; v_ref text;');
select pg_temp.patch_fn('approve_client_onboarding',
  E'values (_tenant, v_opp, ''created'', ''enquiry'', auth.uid());\n  end if;',
  E'values (_tenant, v_opp, ''created'', ''enquiry'', auth.uid());'
  || E'\n    if exists (select 1 from public.project_numbering_settings x where x.tenant_id = _tenant) then'
  || E'\n      begin'
  || E'\n        v_number := nullif(d->>''number_id'', '''')::uuid;'
  || E'\n      exception when data_exception then raise exception ''ONBOARD_INPUT: that reference selection is not valid'' using errcode = ''P0001'';'
  || E'\n      end;'
  || E'\n      v_ref := public.reserve_opportunity_number(_tenant, v_opp, nullif(d->>''sector'', ''''), nullif(d->>''service'', ''''), 1, v_number);'
  || E'\n    end if;'
  || E'\n  end if;');
select pg_temp.patch_fn('approve_client_onboarding',
  'return jsonb_build_object(''client_id'', v_client, ''client_created'', v_created, ''opportunity_id'', v_opp,',
  'return jsonb_build_object(''client_id'', v_client, ''client_created'', v_created, ''opportunity_id'', v_opp, ''reference'', v_ref,');

-- A closed enquiry can take its missing reference without being reopened.
select pg_temp.patch_fn('reserve_opportunity_number',
  'if o.stage in (''won'', ''lost'', ''no_bid'') then raise exception ''OPP_CLOSED: reopen this opportunity before reserving a number'' using errcode = ''P0001''; end if;',
  'if o.stage = ''won'' then'
  || E'\n    -- Same work, same reference: the enquiry takes its project''s registered number and nothing new is issued.'
  || E'\n    select * into r from public.project_numbers n where n.tenant_id = _tenant and n.project_id = o.project_id for update;'
  || E'\n    if not found then raise exception ''NUMBERING_PROJECT_FIRST: give the project its registered reference first; this enquiry then takes the same one'' using errcode = ''P0001''; end if;'
  || E'\n    if r.opportunity_id is not null and r.opportunity_id <> _opportunity then raise exception ''NUMBERING_IN_USE: that project number is already in use'' using errcode = ''P0001''; end if;'
  || E'\n    update public.project_numbers n set opportunity_id = _opportunity where n.tenant_id = _tenant and n.id = r.id and n.opportunity_id is null;'
  || E'\n    update public.opportunities x set reference = r.reference, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.tenant_id = _tenant and x.id = _opportunity;'
  || E'\n    insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, details, changed_by)'
  || E'\n    values (_tenant, _opportunity, ''number'', o.stage, o.stage, jsonb_build_object(''reference'', r.reference), auth.uid());'
  || E'\n    return r.reference;'
  || E'\n  end if;');