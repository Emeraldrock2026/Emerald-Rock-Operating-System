-- An enquiry that already has a proposal draft when its workflow is first opened starts at the Proposal stage, so work in progress is not locked out.
create function pg_temp.patch_fn(_name text, _from text, _to text) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  if length(v_def) - length(replace(v_def, _from, '')) <> length(_from) then raise exception 'patch %: expected exactly one match of %', _name, _from; end if;
  execute replace(v_def, _from, _to);
end $$;
select pg_temp.patch_fn('commission_find',
  E'    c.stage := public.commission_derived_stage(public.commission_facts(_tenant, v_opp, v_proj, c.onboarding_id));\n',
  E'    c.stage := public.commission_derived_stage(public.commission_facts(_tenant, v_opp, v_proj, c.onboarding_id));\n'
  || E'    if c.stage = ''enquiry'' and exists (select 1 from public.opportunity_proposals d where d.tenant_id = _tenant and d.opportunity_id = v_opp) then c.stage := ''proposal''; end if;\n');