alter table public.proposal_signings add column if not exists demo boolean not null default false;
comment on column public.proposal_signings.demo is 'True when the copy went through DocuSign''s demo (test) environment. A demo signature never satisfies the appointment gate.';

-- The adapter only talks to DocuSign's demo environment, so every envelope it records is marked demo.
create or replace function public.signing_docusign_sent(_tenant uuid, _signing uuid, _envelope_id text, _actor uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings;
begin
  select * into s from public.proposal_signings x where x.tenant_id = _tenant and x.id = _signing for update;
  if not found then raise exception 'SIGNING_NOT_FOUND: that signing record no longer exists' using errcode = 'P0001'; end if;
  if s.envelope_id is not null then
    if s.envelope_id = _envelope_id then return; end if;
    raise exception 'SIGNING_DUPLICATE: this copy already has a DocuSign envelope' using errcode = 'P0001';
  end if;
  if coalesce(_envelope_id, '') !~ '^[0-9a-fA-F-]{36}$' or s.status <> 'approved' or s.envelope_status is distinct from 'sending' then raise exception 'SIGNING_STATE: that could not be recorded' using errcode = 'P0001'; end if;
  update public.proposal_signings y set status = 'issued', method = 'docusign', demo = true, envelope_id = lower(_envelope_id), envelope_status = 'sent', envelope_synced_at = now(),
    issued_on = (now() at time zone 'Europe/London')::date, issued_by = _actor, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, 'sent_docusign', jsonb_build_object('envelope', lower(_envelope_id), 'environment', 'demo'), _actor);
end $$;

-- A demo-signed record may be withdrawn, so the copy can be put forward again and the real signed copy archived by hand.
create or replace function public.close_proposal_signing(_tenant uuid, _signing uuid, _expected_version integer, _outcome text, _reason text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_reason text := btrim(coalesce(_reason, ''));
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if _outcome is null or _outcome not in ('declined', 'withdrawn') or char_length(v_reason) not between 3 and 500 then raise exception 'SIGNING_REASON: give a reason (up to 500 characters)' using errcode = 'P0001'; end if;
  if s.method = 'docusign' and s.status = 'issued' or s.envelope_status = 'sending' then raise exception 'SIGNING_PROVIDER: this copy is with DocuSign; void it there through "Void in DocuSign"' using errcode = 'P0001'; end if;
  if (_outcome = 'declined' and s.status <> 'issued')
     or (_outcome = 'withdrawn' and s.status not in ('review', 'revise', 'approved', 'issued', 'declined') and not (s.status = 'signed' and s.demo)) then
    raise exception 'SIGNING_STATE: that isn''t possible at this stage' using errcode = 'P0001';
  end if;
  update public.proposal_signings y set status = _outcome, close_reason = v_reason, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, _outcome, jsonb_build_object('reason', v_reason, 'was', s.status), auth.uid());
end $$;

create or replace function public.guard_opportunity_signing() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_status text; v_code text; v_demo boolean;
begin
  if new.stage = 'won' and old.stage is distinct from 'won' then
    select s.status, s.revision_code, s.demo into v_status, v_code, v_demo from public.proposal_signings s join public.opportunity_proposal_revisions r on r.id = s.revision_id
    where s.tenant_id = new.tenant_id and s.opportunity_id = new.id and s.status not in ('withdrawn', 'superseded') order by r.revision_no desc, s.created_at desc limit 1;
    if found and v_status = 'signed' and coalesce(v_demo, false) then
      raise exception 'SIGNING_DEMO: proposal Rev % was signed in DocuSign''s demo (test) environment only, which does not count; withdraw it, put the copy forward again and archive the real signed copy before confirming the appointment', v_code using errcode = 'P0001';
    end if;
    if found and v_status <> 'signed' then
      raise exception 'SIGNING_REQUIRED: proposal Rev % is being tracked for signature and is not signed yet; archive the signed copy or withdraw the tracking before confirming the appointment', v_code using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;