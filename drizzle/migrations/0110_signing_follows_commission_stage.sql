-- Putting a final copy forward for approval and recording its issue to the client follow the commission workflow:
-- refused before the Proposal stage and while the commission is on hold, whatever link or page the request came from. Additive; existing records are untouched.
create function pg_temp.patch_fn(_name text, _from text, _to text) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  if length(v_def) - length(replace(v_def, _from, '')) <> length(_from) then raise exception 'patch %: expected exactly one match of %', _name, _from; end if;
  execute replace(v_def, _from, _to);
end $$;
select pg_temp.patch_fn('record_signing_issue', $a$  s := public.signing_for_update(_tenant, _signing, _expected_version);
$a$, $a$  s := public.signing_for_update(_tenant, _signing, _expected_version);
  perform public.proposal_stage_guard(_tenant, s.opportunity_id);
$a$);
select pg_temp.patch_fn('start_proposal_signing', $a$  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'SIGNING_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;$a$,
$a$  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'SIGNING_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  perform public.proposal_stage_guard(_tenant, r.opportunity_id);$a$);