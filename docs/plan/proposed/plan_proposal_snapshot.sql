-- Programme appendices join the existing proposal finalisation transaction. Every existing check is preserved.
create function public.plan_appendix_snapshot(_tenant uuid, _opportunity uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.plan_proposal_appendices;
begin
 if not public.bd_access(_tenant) then raise exception 'NOT_AUTHORISED' using errcode='P0001'; end if;
 select * into a from public.plan_proposal_appendices x where x.tenant_id=_tenant and x.opportunity_id=_opportunity;
 if not found then return null; end if;
 return jsonb_build_object('id',a.id,'programme_id',a.programme_id,'programme_version',a.programme_version,'programme_title',a.programme_title,'programme_revision',a.programme_revision,'page_size',a.page_size,'pages',a.pages,'sha256',a.sha256);
end $$;
revoke execute on function public.plan_appendix_snapshot(uuid,uuid) from public,anon;
grant execute on function public.plan_appendix_snapshot(uuid,uuid) to authenticated,service_role;

-- Patch the installed version, not an older migration: every replaced piece must occur exactly once.
do $$
declare src text; old text; new text;
begin
 src:=pg_get_functiondef('public.finalise_proposal'::regproc);
 old:='  -- The PDF was built in the browser from what the person saw; refuse it unless that is exactly what is being frozen.';
 new:=$patch$  -- Freeze the attached programme alongside the proposal. Its fingerprint is part of the basis, so a changed appendix is a new revision.
  if public.plan_appendix_snapshot(_tenant, _opportunity) is not null then
    v_snapshot := v_snapshot || jsonb_build_object('plan_appendix', public.plan_appendix_snapshot(_tenant, _opportunity));
  end if;
  -- The PDF was built in the browser from what the person saw; refuse it unless that is exactly what is being frozen.$patch$;
 if (length(src)-length(replace(src,old,'')))/length(old) <> 1 then raise exception 'PLAN_PATCH_MISMATCH: snapshot check was not found exactly once'; end if;
 src:=replace(src,old,new);
 old:='  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, reason, changed_by)';
 new:=$patch$  -- Recorded in the same transaction as the final copy; either both are kept or neither is.
  if v_snapshot ? 'plan_appendix' then
    perform public.plan_record_appendix_issue(_tenant, _opportunity,
      (select x.id from public.opportunity_proposal_revisions x where x.tenant_id=_tenant and x.request_id=_request_id), v_snapshot->'plan_appendix'->>'sha256');
  end if;
  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, reason, changed_by)$patch$;
 if (length(src)-length(replace(src,old,'')))/length(old) <> 1 then raise exception 'PLAN_PATCH_MISMATCH: final-copy insert was not found exactly once'; end if;
 src:=replace(src,old,new);
 execute src;
 -- Removal must lock the same enquiry as attachment and finalisation, so it cannot change while a final copy is being made.
 src:=pg_get_functiondef('public.plan_remove_appendix(uuid,uuid)'::regprocedure);
 old:='  delete from public.plan_proposal_appendices a where a.tenant_id = _tenant and a.opportunity_id = _opportunity returning a.storage_path, a.id into v_path, v_id;';
 new:=$patch$  perform 1 from public.opportunities o where o.tenant_id=_tenant and o.id=_opportunity for update;
  delete from public.plan_proposal_appendices a where a.tenant_id = _tenant and a.opportunity_id = _opportunity returning a.storage_path, a.id into v_path, v_id;$patch$;
 if (length(src)-length(replace(src,old,'')))/length(old) <> 1 then raise exception 'PLAN_PATCH_MISMATCH: remove lock was not found exactly once'; end if;
 execute replace(src,old,new);
end $$;
