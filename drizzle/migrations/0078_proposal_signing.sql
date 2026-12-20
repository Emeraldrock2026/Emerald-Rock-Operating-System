create table public.tenant_signing_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  docusign_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create table public.proposal_signings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  opportunity_id uuid not null,
  revision_id uuid not null references public.opportunity_proposal_revisions(id),
  request_id uuid not null,
  status text not null default 'review' check (status in ('review', 'revise', 'approved', 'issued', 'signed', 'declined', 'withdrawn', 'superseded')),
  method text check (method in ('manual', 'docusign')),
  revision_code text not null, reference text, title text not null default '', client_name text not null default '', total_pence bigint, valid_until date,
  signer_name text not null check (char_length(btrim(signer_name)) between 2 and 120),
  signer_email text not null check (signer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(signer_email) <= 254),
  review_note text not null default '', reviewed_at timestamptz, reviewed_by uuid,
  issued_on date, issued_by uuid, issue_note text not null default '', reminder_on date,
  signed_on date, signed_name text, verified boolean not null default false,
  signed_pdf_path text unique, signed_pdf_sha256 text, certificate_path text unique, certificate_sha256 text, signed_recorded_at timestamptz, signed_recorded_by uuid,
  close_reason text not null default '',
  po_state text not null default 'unknown' check (po_state in ('unknown', 'not_required', 'pending', 'received')), po_number text not null default '',
  envelope_id text, envelope_status text, envelope_synced_at timestamptz, send_request_id uuid,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), version integer not null default 1,
  unique (tenant_id, id), unique (tenant_id, request_id),
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id),
  check (not verified or method = 'docusign'),
  check (status <> 'signed' or (signed_on is not null and signed_pdf_path is not null))
);
create unique index proposal_signings_one_live on public.proposal_signings (revision_id) where status in ('review', 'approved', 'issued', 'signed');
create unique index proposal_signings_envelope on public.proposal_signings (envelope_id) where envelope_id is not null;
create index proposal_signings_opp_idx on public.proposal_signings (tenant_id, opportunity_id, created_at desc);
create table public.proposal_signing_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, signing_id uuid not null,
  action text not null, detail jsonb not null default '{}'::jsonb, actor_id uuid, occurred_at timestamptz not null default now(),
  foreign key (tenant_id, signing_id) references public.proposal_signings (tenant_id, id) on delete cascade
);
create index proposal_signing_events_parent_idx on public.proposal_signing_events (tenant_id, signing_id, occurred_at);

revoke all on public.tenant_signing_settings, public.proposal_signings, public.proposal_signing_events from public, anon, authenticated;
grant select on public.tenant_signing_settings, public.proposal_signings, public.proposal_signing_events to authenticated;
grant all on public.tenant_signing_settings, public.proposal_signings, public.proposal_signing_events to service_role;
alter table public.tenant_signing_settings enable row level security;
alter table public.proposal_signings enable row level security;
alter table public.proposal_signing_events enable row level security;
create policy "Business development reads signing settings" on public.tenant_signing_settings for select to authenticated using (public.bd_access(tenant_id));
create policy "Business development reads signings" on public.proposal_signings for select to authenticated using (public.bd_access(tenant_id));
create policy "Business development reads signing events" on public.proposal_signing_events for select to authenticated using (public.bd_access(tenant_id));
create trigger proposal_signing_events_locked before update on public.proposal_signing_events for each row execute function public.guard_onboarding_history();

create or replace function public.signing_event(_tenant uuid, _signing uuid, _action text, _detail jsonb, _actor uuid) returns void language sql security definer set search_path to 'public' as $$
  insert into public.proposal_signing_events (tenant_id, signing_id, action, detail, actor_id) values (_tenant, _signing, _action, coalesce(_detail, '{}'::jsonb), _actor);
$$;
revoke execute on function public.signing_event(uuid, uuid, text, jsonb, uuid) from public, anon, authenticated;

-- Locks and returns a signing after the access and version checks every action shares.
create or replace function public.signing_for_update(_tenant uuid, _signing uuid, _expected_version integer) returns public.proposal_signings language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings;
begin
  perform public.bd_guard(_tenant);
  select * into s from public.proposal_signings x where x.tenant_id = _tenant and x.id = _signing for update;
  if not found then raise exception 'SIGNING_NOT_FOUND: that signing record no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or s.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  return s;
end $$;
revoke execute on function public.signing_for_update(uuid, uuid, integer) from public, anon, authenticated;

create or replace function public.signing_is_newest(_tenant uuid, _revision uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select r.revision_no = (select max(x.revision_no) from public.opportunity_proposal_revisions x where x.tenant_id = r.tenant_id and x.opportunity_id = r.opportunity_id)
    from public.opportunity_proposal_revisions r where r.tenant_id = _tenant and r.id = _revision), false);
$$;
revoke execute on function public.signing_is_newest(uuid, uuid) from public, anon, authenticated;

create or replace function public.set_docusign_enabled(_tenant uuid, _enabled boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform public.bd_guard(_tenant);
  if not coalesce(public.is_tenant_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: only an Owner/Admin can switch DocuSign on or off' using errcode = 'P0001'; end if;
  insert into public.tenant_signing_settings (tenant_id, docusign_enabled, updated_by) values (_tenant, coalesce(_enabled, false), auth.uid())
  on conflict (tenant_id) do update set docusign_enabled = excluded.docusign_enabled, updated_at = now(), updated_by = auth.uid();
end $$;

create or replace function public.start_proposal_signing(_tenant uuid, _revision uuid, _signer_name text, _signer_email text, _request_id uuid) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare r public.opportunity_proposal_revisions; o public.opportunities; v_id uuid; v_name text := btrim(coalesce(_signer_name, '')); v_email text := lower(btrim(coalesce(_signer_email, '')));
  v_po text := 'unknown'; v_po_no text := ''; c jsonb;
begin
  perform public.bd_guard(_tenant);
  if _request_id is null then raise exception 'SIGNING_INPUT: that could not be saved' using errcode = 'P0001'; end if;
  select x.id into v_id from public.proposal_signings x where x.tenant_id = _tenant and x.request_id = _request_id;
  if found then return v_id; end if;
  select * into r from public.opportunity_proposal_revisions x where x.tenant_id = _tenant and x.id = _revision;
  if not found then raise exception 'SIGNING_NOT_FOUND: that final copy no longer exists' using errcode = 'P0001'; end if;
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = r.opportunity_id for update;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'SIGNING_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  if not public.signing_is_newest(_tenant, _revision) then raise exception 'SIGNING_SUPERSEDED: a newer final copy exists; only the newest can be put forward for signature' using errcode = 'P0001'; end if;
  if exists (select 1 from public.proposal_signings x where x.revision_id = _revision and x.status in ('review', 'approved', 'issued', 'signed')) then
    raise exception 'SIGNING_DUPLICATE: this final copy is already being tracked for signature' using errcode = 'P0001';
  end if;
  if char_length(v_name) not between 2 and 120 or char_length(v_email) > 254 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'SIGNING_SIGNER: enter the authorised signer''s name and a complete email address' using errcode = 'P0001';
  end if;
  select b.submission->'commercial' into c from public.client_onboardings b where b.tenant_id = _tenant and b.result_opportunity_id = o.id and b.status = 'approved' limit 1;
  if c is not null then
    v_po := case c->>'po_required' when 'no' then 'not_required' when 'pending' then 'pending' when 'yes' then 'received' else 'unknown' end;
    v_po_no := case when v_po = 'received' then left(btrim(coalesce(c->>'po_number', '')), 80) else '' end;
    if v_po = 'received' and v_po_no = '' then v_po := 'pending'; end if;
  end if;
  insert into public.proposal_signings (tenant_id, opportunity_id, revision_id, request_id, revision_code, reference, title, client_name, total_pence, valid_until, signer_name, signer_email, po_state, po_number, created_by)
  values (_tenant, o.id, r.id, _request_id, r.revision_code, r.reference, coalesce(r.snapshot->'content'->>'title', ''), coalesce(r.snapshot->>'client_name', ''),
    case when (r.snapshot->'totals'->>'total') ~ '^\d+$' then (r.snapshot->'totals'->>'total')::bigint end, public.onboarding_date(r.snapshot->>'valid_until'), v_name, v_email, v_po, v_po_no, auth.uid())
  returning id into v_id;
  perform public.signing_event(_tenant, v_id, 'started', jsonb_build_object('revision', r.revision_code, 'signer', v_name), auth.uid());
  return v_id;
end $$;

-- Internal review: approve the copy for issue, or send it back for a new revision.
create or replace function public.decide_proposal_signing(_tenant uuid, _signing uuid, _expected_version integer, _approve boolean, _note text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_note text := btrim(coalesce(_note, '')); x record;
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if s.status <> 'review' then raise exception 'SIGNING_STATE: only a copy waiting for internal review can be decided' using errcode = 'P0001'; end if;
  if char_length(v_note) > 1000 then raise exception 'SIGNING_TEXT: keep the note to 1,000 characters' using errcode = 'P0001'; end if;
  if _approve is true then
    if not public.signing_is_newest(_tenant, s.revision_id) then raise exception 'SIGNING_SUPERSEDED: a newer final copy exists; only the newest can be approved' using errcode = 'P0001'; end if;
    if exists (select 1 from public.proposal_signings y where y.tenant_id = _tenant and y.opportunity_id = s.opportunity_id and y.id <> s.id and y.status = 'issued') then
      raise exception 'SIGNING_LIVE: an earlier copy is out for signature; withdraw it before approving this one' using errcode = 'P0001';
    end if;
    for x in select y.id from public.proposal_signings y where y.tenant_id = _tenant and y.opportunity_id = s.opportunity_id and y.id <> s.id and y.status in ('review', 'approved') for update loop
      update public.proposal_signings y set status = 'superseded', close_reason = 'Replaced by Rev ' || s.revision_code, version = y.version + 1, updated_at = now() where y.id = x.id;
      perform public.signing_event(_tenant, x.id, 'superseded', jsonb_build_object('by', s.revision_code), auth.uid());
    end loop;
    update public.proposal_signings y set status = 'approved', review_note = v_note, reviewed_at = now(), reviewed_by = auth.uid(), version = y.version + 1, updated_at = now() where y.id = s.id;
    perform public.signing_event(_tenant, s.id, 'approved', jsonb_build_object('note', v_note), auth.uid());
  else
    if char_length(v_note) < 3 then raise exception 'SIGNING_REASON: say what needs revising' using errcode = 'P0001'; end if;
    update public.proposal_signings y set status = 'revise', review_note = v_note, reviewed_at = now(), reviewed_by = auth.uid(), version = y.version + 1, updated_at = now() where y.id = s.id;
    perform public.signing_event(_tenant, s.id, 'revise', jsonb_build_object('note', v_note), auth.uid());
  end if;
end $$;

-- A record that the approved copy was issued outside the system (for example by email). Nothing is sent by this.
create or replace function public.record_signing_issue(_tenant uuid, _signing uuid, _expected_version integer, _issued_on date, _reminder_on date, _note text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_note text := btrim(coalesce(_note, ''));
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if s.status <> 'approved' or s.envelope_status is not null then raise exception 'SIGNING_STATE: only an approved copy that has not been sent can be recorded as issued' using errcode = 'P0001'; end if;
  if not public.signing_is_newest(_tenant, s.revision_id) then raise exception 'SIGNING_SUPERSEDED: a newer final copy exists; this one can no longer be issued' using errcode = 'P0001'; end if;
  if _issued_on is null or _issued_on > (now() at time zone 'Europe/London')::date or (_reminder_on is not null and _reminder_on < _issued_on) or char_length(v_note) > 1000 then
    raise exception 'SIGNING_DATES: the issue date can''t be in the future and a reminder can''t be before it' using errcode = 'P0001';
  end if;
  update public.proposal_signings y set status = 'issued', method = 'manual', issued_on = _issued_on, issued_by = auth.uid(), issue_note = v_note, reminder_on = _reminder_on, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, 'issued_manual', jsonb_build_object('issued_on', _issued_on, 'note', v_note), auth.uid());
end $$;

create or replace function public.set_signing_reminder(_tenant uuid, _signing uuid, _expected_version integer, _reminder_on date) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings;
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if s.status <> 'issued' then raise exception 'SIGNING_STATE: a reminder date applies while a copy is out for signature' using errcode = 'P0001'; end if;
  update public.proposal_signings y set reminder_on = _reminder_on, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, 'reminder', jsonb_build_object('reminder_on', _reminder_on), auth.uid());
end $$;

create or replace function public.set_signing_po(_tenant uuid, _signing uuid, _expected_version integer, _state text, _number text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_no text := btrim(coalesce(_number, ''));
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if s.status in ('withdrawn', 'superseded') then raise exception 'SIGNING_STATE: this record is closed' using errcode = 'P0001'; end if;
  if _state is null or _state not in ('unknown', 'not_required', 'pending', 'received') or char_length(v_no) > 80 or (_state = 'received' and v_no = '') then
    raise exception 'SIGNING_PO: choose the purchase order status, and enter the number once it has been received' using errcode = 'P0001';
  end if;
  update public.proposal_signings y set po_state = _state, po_number = case when _state = 'received' then v_no else '' end, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, 'po', jsonb_build_object('state', _state), auth.uid());
end $$;

-- Close a copy that is not going ahead. A copy sent through DocuSign is voided by the server instead.
create or replace function public.close_proposal_signing(_tenant uuid, _signing uuid, _expected_version integer, _outcome text, _reason text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_reason text := btrim(coalesce(_reason, ''));
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if _outcome is null or _outcome not in ('declined', 'withdrawn') or char_length(v_reason) not between 3 and 500 then raise exception 'SIGNING_REASON: give a reason (up to 500 characters)' using errcode = 'P0001'; end if;
  if s.method = 'docusign' and s.status = 'issued' or s.envelope_status = 'sending' then raise exception 'SIGNING_PROVIDER: this copy is with DocuSign; void it there through "Void in DocuSign"' using errcode = 'P0001'; end if;
  if (_outcome = 'declined' and s.status <> 'issued') or (_outcome = 'withdrawn' and s.status not in ('review', 'revise', 'approved', 'issued', 'declined')) then
    raise exception 'SIGNING_STATE: that isn''t possible at this stage' using errcode = 'P0001';
  end if;
  update public.proposal_signings y set status = _outcome, close_reason = v_reason, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, _outcome, jsonb_build_object('reason', v_reason, 'was', s.status), auth.uid());
end $$;

-- Stored files live at <business>/<opportunity>/<signing>/<file>.pdf; access follows the opportunities permission.
create or replace function public.signing_object_ok(_name text) returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare parts text[] := string_to_array(coalesce(_name, ''), '/'); u constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) is distinct from 4 or parts[1] !~ u or parts[2] !~ u or parts[3] !~ u or parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' then return false; end if;
  return coalesce(public.bd_access(parts[1]::uuid) and exists (select 1 from public.proposal_signings s where s.tenant_id = parts[1]::uuid and s.opportunity_id = parts[2]::uuid and s.id = parts[3]::uuid), false);
end $$;
create policy "Commercial users read signed proposal files" on storage.objects for select to authenticated using (bucket_id = 'signed-proposals' and public.signing_object_ok(name));
create policy "Commercial users store signed proposal files" on storage.objects for insert to authenticated with check (bucket_id = 'signed-proposals' and public.signing_object_ok(name));

create or replace function public.signing_file_ok(_tenant uuid, _s public.proposal_signings, _path text, _sha text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(_path ~ ('^' || _tenant::text || '/' || _s.opportunity_id::text || '/' || _s.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
    and _sha ~ '^[0-9a-f]{64}$' and exists (select 1 from storage.objects o where o.bucket_id = 'signed-proposals' and o.name = _path)
    and not exists (select 1 from public.proposal_signings x where x.signed_pdf_path = _path or x.certificate_path = _path), false);
$$;
revoke execute on function public.signing_file_ok(uuid, public.proposal_signings, text, text) from public, anon, authenticated;

-- Archives a signed copy received outside the system. It is recorded as archived by hand, never as a verified e-signature.
create or replace function public.record_signed_copy(_tenant uuid, _signing uuid, _expected_version integer, _signed_on date, _signed_name text, _signed_path text, _signed_sha text, _cert_path text, _cert_sha text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_name text := btrim(coalesce(_signed_name, ''));
begin
  s := public.signing_for_update(_tenant, _signing, _expected_version);
  if s.status <> 'issued' or s.method <> 'manual' then raise exception 'SIGNING_STATE: record the copy as issued first; a copy sent through DocuSign is archived by checking its status' using errcode = 'P0001'; end if;
  if _signed_on is null or _signed_on > (now() at time zone 'Europe/London')::date or _signed_on < s.issued_on or char_length(v_name) not between 2 and 120 then
    raise exception 'SIGNING_DATES: enter who signed and a signing date between the issue date and today' using errcode = 'P0001';
  end if;
  if not public.signing_file_ok(_tenant, s, _signed_path, _signed_sha) or (_cert_path is not null and (_cert_path = _signed_path or not public.signing_file_ok(_tenant, s, _cert_path, _cert_sha))) then
    raise exception 'SIGNING_FILE: the signed PDF was not stored' using errcode = 'P0001';
  end if;
  update public.proposal_signings y set status = 'signed', verified = false, signed_on = _signed_on, signed_name = v_name, signed_pdf_path = _signed_path, signed_pdf_sha256 = _signed_sha,
    certificate_path = _cert_path, certificate_sha256 = case when _cert_path is null then null else _cert_sha end, signed_recorded_at = now(), signed_recorded_by = auth.uid(), version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, 'signed_manual', jsonb_build_object('signed_on', _signed_on, 'signed_name', v_name, 'certificate', _cert_path is not null), auth.uid());
end $$;

-- DocuSign: service role only. The app's server calls these after checking the person as themselves and talking to DocuSign.
create or replace function public.signing_docusign_begin(_tenant uuid, _signing uuid, _request_id uuid, _actor uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; r public.opportunity_proposal_revisions; v_state text;
begin
  select * into s from public.proposal_signings x where x.tenant_id = _tenant and x.id = _signing for update;
  if not found then raise exception 'SIGNING_NOT_FOUND: that signing record no longer exists' using errcode = 'P0001'; end if;
  if s.envelope_id is not null then return jsonb_build_object('state', 'exists', 'envelope_id', s.envelope_id); end if;
  if not coalesce((select t.docusign_enabled from public.tenant_signing_settings t where t.tenant_id = _tenant), false) then raise exception 'SIGNING_PROVIDER_OFF: DocuSign is switched off for this business' using errcode = 'P0001'; end if;
  if s.status <> 'approved' or s.method is not null then raise exception 'SIGNING_STATE: only an internally approved copy can be sent for signature' using errcode = 'P0001'; end if;
  if not public.signing_is_newest(_tenant, s.revision_id) then raise exception 'SIGNING_SUPERSEDED: a newer final copy exists; this one can no longer be sent' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'SIGNING_INPUT: that could not be sent' using errcode = 'P0001'; end if;
  v_state := case when s.envelope_status = 'sending' then 'reconcile' else 'send' end;
  update public.proposal_signings y set envelope_status = 'sending', send_request_id = coalesce(y.send_request_id, _request_id), version = y.version + 1, updated_at = now() where y.id = s.id;
  select * into r from public.opportunity_proposal_revisions x where x.id = s.revision_id;
  perform public.signing_event(_tenant, s.id, 'send_started', jsonb_build_object('state', v_state), _actor);
  return jsonb_build_object('state', v_state, 'path', r.storage_path, 'sha256', r.sha256, 'signer_name', s.signer_name, 'signer_email', s.signer_email,
    'subject', btrim(concat_ws(' ', s.reference, 'Rev ' || s.revision_code, nullif(s.title, ''))));
end $$;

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
  update public.proposal_signings y set status = 'issued', method = 'docusign', envelope_id = lower(_envelope_id), envelope_status = 'sent', envelope_synced_at = now(),
    issued_on = (now() at time zone 'Europe/London')::date, issued_by = _actor, version = y.version + 1, updated_at = now() where y.id = s.id;
  perform public.signing_event(_tenant, s.id, 'sent_docusign', jsonb_build_object('envelope', lower(_envelope_id)), _actor);
end $$;

-- DocuSign refused before anything was created: the copy goes back to approved so it can be sent again or issued by hand.
create or replace function public.signing_docusign_abort(_tenant uuid, _signing uuid, _actor uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update public.proposal_signings y set envelope_status = null, send_request_id = null, version = y.version + 1, updated_at = now()
  where y.tenant_id = _tenant and y.id = _signing and y.envelope_id is null and y.envelope_status = 'sending';
  if found then perform public.signing_event(_tenant, _signing, 'send_failed', '{}'::jsonb, _actor); end if;
end $$;

create or replace function public.signing_docusign_apply(_tenant uuid, _signing uuid, _status text, _signed_on date, _signed_path text, _signed_sha text, _cert_path text, _cert_sha text, _reason text, _actor uuid)
returns text language plpgsql security definer set search_path to 'public' as $$
declare s public.proposal_signings; v_status text := lower(coalesce(_status, ''));
begin
  select * into s from public.proposal_signings x where x.tenant_id = _tenant and x.id = _signing for update;
  if not found or s.method is distinct from 'docusign' or s.envelope_id is null then raise exception 'SIGNING_STATE: this copy was not sent through DocuSign' using errcode = 'P0001'; end if;
  if s.status <> 'issued' then return s.status; end if;
  if v_status = 'completed' then
    if _signed_on is null or _cert_path is null or _cert_path = _signed_path or not public.signing_file_ok(_tenant, s, _signed_path, _signed_sha) or not public.signing_file_ok(_tenant, s, _cert_path, _cert_sha) then
      raise exception 'SIGNING_FILE: the signed PDF and certificate were not stored' using errcode = 'P0001';
    end if;
    update public.proposal_signings y set status = 'signed', verified = true, signed_on = _signed_on, signed_name = y.signer_name, signed_pdf_path = _signed_path, signed_pdf_sha256 = _signed_sha,
      certificate_path = _cert_path, certificate_sha256 = _cert_sha, signed_recorded_at = now(), signed_recorded_by = _actor, envelope_status = 'completed', envelope_synced_at = now(), version = y.version + 1, updated_at = now() where y.id = s.id;
    perform public.signing_event(_tenant, s.id, 'signed_verified', jsonb_build_object('signed_on', _signed_on), _actor);
    return 'signed';
  elsif v_status = 'declined' then
    update public.proposal_signings y set status = 'declined', close_reason = left(coalesce(nullif(btrim(_reason), ''), 'Declined in DocuSign'), 500), envelope_status = 'declined', envelope_synced_at = now(), version = y.version + 1, updated_at = now() where y.id = s.id;
    perform public.signing_event(_tenant, s.id, 'declined', jsonb_build_object('via', 'docusign'), _actor);
    return 'declined';
  elsif v_status = 'voided' then
    update public.proposal_signings y set status = 'withdrawn', close_reason = left(coalesce(nullif(btrim(_reason), ''), 'Voided in DocuSign'), 500), envelope_status = 'voided', envelope_synced_at = now(), version = y.version + 1, updated_at = now() where y.id = s.id;
    perform public.signing_event(_tenant, s.id, 'voided', jsonb_build_object('via', 'docusign'), _actor);
    return 'withdrawn';
  end if;
  update public.proposal_signings y set envelope_status = left(v_status, 40), envelope_synced_at = now(), version = y.version + 1, updated_at = now() where y.id = s.id;
  return 'issued';
end $$;

-- Once a proposal is being tracked for signature, the appointment can't be confirmed until the newest tracked copy is signed.
create or replace function public.guard_opportunity_signing() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_status text; v_code text;
begin
  if new.stage = 'won' and old.stage is distinct from 'won' then
    select s.status, s.revision_code into v_status, v_code from public.proposal_signings s join public.opportunity_proposal_revisions r on r.id = s.revision_id
    where s.tenant_id = new.tenant_id and s.opportunity_id = new.id and s.status not in ('withdrawn', 'superseded') order by r.revision_no desc, s.created_at desc limit 1;
    if found and v_status <> 'signed' then
      raise exception 'SIGNING_REQUIRED: proposal Rev % is being tracked for signature and is not signed yet; archive the signed copy or withdraw the tracking before confirming the appointment', v_code using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger opportunities_signing_gate before update on public.opportunities for each row execute function public.guard_opportunity_signing();

revoke execute on function public.set_docusign_enabled(uuid, boolean), public.start_proposal_signing(uuid, uuid, text, text, uuid), public.decide_proposal_signing(uuid, uuid, integer, boolean, text),
  public.record_signing_issue(uuid, uuid, integer, date, date, text), public.set_signing_reminder(uuid, uuid, integer, date), public.set_signing_po(uuid, uuid, integer, text, text),
  public.close_proposal_signing(uuid, uuid, integer, text, text), public.record_signed_copy(uuid, uuid, integer, date, text, text, text, text, text), public.signing_object_ok(text),
  public.signing_docusign_begin(uuid, uuid, uuid, uuid), public.signing_docusign_sent(uuid, uuid, text, uuid), public.signing_docusign_abort(uuid, uuid, uuid),
  public.signing_docusign_apply(uuid, uuid, text, date, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.set_docusign_enabled(uuid, boolean), public.start_proposal_signing(uuid, uuid, text, text, uuid), public.decide_proposal_signing(uuid, uuid, integer, boolean, text),
  public.record_signing_issue(uuid, uuid, integer, date, date, text), public.set_signing_reminder(uuid, uuid, integer, date), public.set_signing_po(uuid, uuid, integer, text, text),
  public.close_proposal_signing(uuid, uuid, integer, text, text), public.record_signed_copy(uuid, uuid, integer, date, text, text, text, text, text), public.signing_object_ok(text) to authenticated, service_role;
grant execute on function public.signing_docusign_begin(uuid, uuid, uuid, uuid), public.signing_docusign_sent(uuid, uuid, text, uuid), public.signing_docusign_abort(uuid, uuid, uuid),
  public.signing_docusign_apply(uuid, uuid, text, date, text, text, text, text, text, uuid) to service_role;