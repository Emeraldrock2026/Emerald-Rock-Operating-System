-- A draft that carries an agreement text may only be made final with the newest stored version, so a corrected version supersedes the one before it.
-- Additive: issued revisions and stored agreement versions are untouched.
create function pg_temp.patch_fn(_name text, _from text, _to text) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  if length(v_def) - length(replace(v_def, _from, '')) <> length(_from) then raise exception 'patch %: expected exactly one match of %', _name, _from; end if;
  execute replace(v_def, _from, _to);
end $$;
select pg_temp.patch_fn('finalise_proposal', $a$    raise exception 'PROPOSAL_TERMS_REVIEW: a director has not yet confirmed the clause numbering of this agreement text' using errcode = 'P0001';
  end if;$a$, $a$    raise exception 'PROPOSAL_TERMS_REVIEW: a director has not yet confirmed the clause numbering of this agreement text' using errcode = 'P0001';
  end if;
  if d.content #> '{commission,agreement}' is not null and (d.content #>> '{commission,agreement,version}')::integer
      <> (select max(ct.version) from public.commission_terms ct where ct.tenant_id = _tenant) then
    raise exception 'PROPOSAL_TERMS_SUPERSEDED: a newer version of the agreement text has been saved; take it into this draft first' using errcode = 'P0001';
  end if;$a$);