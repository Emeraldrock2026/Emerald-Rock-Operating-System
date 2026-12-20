create table public.client_onboardings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('prospect', 'commission', 'update')),
  client_id uuid,
  invitee_name text not null check (char_length(btrim(invitee_name)) between 2 and 120),
  invitee_company text not null check (char_length(btrim(invitee_company)) between 1 and 200),
  invitee_email text not null check (invitee_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(invitee_email) <= 254),
  token_hash text unique,
  expires_at timestamptz,
  status text not null default 'invited' check (status in ('invited', 'submitted', 'corrections', 'approved', 'revoked')),
  submission jsonb,
  submission_no integer not null default 0,
  submitted_at timestamptz,
  correction_note text not null default '',
  revoke_reason text not null default '',
  result_client_id uuid,
  result_opportunity_id uuid,
  result jsonb,
  approved_at timestamptz,
  approved_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references public.clients (tenant_id, id),
  foreign key (tenant_id, result_client_id) references public.clients (tenant_id, id),
  foreign key (tenant_id, result_opportunity_id) references public.opportunities (tenant_id, id),
  check ((kind = 'prospect') = (client_id is null))
);
create index client_onboardings_tenant_idx on public.client_onboardings (tenant_id, created_at desc);
create index client_onboardings_client_idx on public.client_onboardings (tenant_id, client_id);
create index client_onboardings_result_client_idx on public.client_onboardings (tenant_id, result_client_id);
create index client_onboardings_result_opp_idx on public.client_onboardings (tenant_id, result_opportunity_id);

create table public.client_onboarding_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  onboarding_id uuid not null,
  submission_no integer not null,
  snapshot jsonb not null,
  sha256 text not null,
  declared_name text not null,
  submitted_at timestamptz not null default now(),
  unique (onboarding_id, submission_no),
  foreign key (tenant_id, onboarding_id) references public.client_onboardings (tenant_id, id) on delete cascade
);
create index client_onboarding_submissions_parent_idx on public.client_onboarding_submissions (tenant_id, onboarding_id);

create table public.client_onboarding_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  onboarding_id uuid not null,
  action text not null check (action in ('created', 'link_issued', 'submitted', 'corrections', 'revoked', 'approved')),
  detail jsonb not null default '{}'::jsonb,
  actor_id uuid,
  occurred_at timestamptz not null default now(),
  foreign key (tenant_id, onboarding_id) references public.client_onboardings (tenant_id, id) on delete cascade
);
create index client_onboarding_events_parent_idx on public.client_onboarding_events (tenant_id, onboarding_id, occurred_at);

revoke all on public.client_onboardings, public.client_onboarding_submissions, public.client_onboarding_events from public, anon, authenticated;
grant select (id, tenant_id, kind, client_id, invitee_name, invitee_company, invitee_email, expires_at, status, submission, submission_no, submitted_at, correction_note, revoke_reason,
  result_client_id, result_opportunity_id, result, approved_at, approved_by, created_at, created_by, updated_at, version) on public.client_onboardings to authenticated;
grant select on public.client_onboarding_submissions, public.client_onboarding_events to authenticated;
grant all on public.client_onboardings, public.client_onboarding_submissions, public.client_onboarding_events to service_role;
alter table public.client_onboardings enable row level security;
alter table public.client_onboarding_submissions enable row level security;
alter table public.client_onboarding_events enable row level security;
create policy "Business development reads onboarding" on public.client_onboardings for select to authenticated using (public.bd_access(tenant_id));
create policy "Business development reads onboarding submissions" on public.client_onboarding_submissions for select to authenticated using (public.bd_access(tenant_id));
create policy "Business development reads onboarding events" on public.client_onboarding_events for select to authenticated using (public.bd_access(tenant_id));

create or replace function public.guard_onboarding_history() returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'ONBOARD_HISTORY_LOCKED: submitted forms and onboarding history are kept as recorded' using errcode = 'P0001';
end $$;
create trigger client_onboarding_submissions_locked before update on public.client_onboarding_submissions for each row execute function public.guard_onboarding_history();
create trigger client_onboarding_events_locked before update on public.client_onboarding_events for each row execute function public.guard_onboarding_history();

create or replace function public.onboarding_date(_t text) returns date language plpgsql immutable set search_path to 'public' as $$
begin
  if _t is null or _t !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return _t::date;
exception when others then return null;
end $$;

-- What is wrong with a submitted form, or null. The server checks every field first; this is the database's own floor.
create or replace function public.onboarding_problem(_kind text, _data jsonb) returns text language plpgsql immutable set search_path to 'public' as $$
declare k text; c jsonb; v_primary boolean := false;
begin
  if _data is null or jsonb_typeof(_data) <> 'object' or octet_length(_data::text) > 60000 then return 'shape'; end if;
  for k in select jsonb_object_keys(_data) loop
    if k not in ('entity', 'contacts', 'project', 'commercial', 'declaration') then return 'shape'; end if;
  end loop;
  if jsonb_typeof(_data->'entity') is distinct from 'object' or jsonb_typeof(_data->'contacts') is distinct from 'array' or jsonb_typeof(_data->'declaration') is distinct from 'object'
     or jsonb_typeof(coalesce(_data->'project', '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(_data->'commercial', '{}'::jsonb)) <> 'object' then return 'shape'; end if;
  if char_length(btrim(coalesce(_data->'entity'->>'invoiced_name', ''))) not between 1 and 200 then return 'entity'; end if;
  if jsonb_array_length(_data->'contacts') not between 1 and 12 then return 'contacts'; end if;
  for c in select * from jsonb_array_elements(_data->'contacts') loop
    if jsonb_typeof(c) <> 'object' or char_length(btrim(coalesce(c->>'name', ''))) not between 1 and 200 or coalesce(c->>'email', '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       or jsonb_typeof(c->'roles') is distinct from 'array' then return 'contacts'; end if;
    if c->'roles' ? 'primary' then v_primary := true; end if;
  end loop;
  if not v_primary then return 'contacts'; end if;
  if _kind <> 'update' and char_length(btrim(coalesce(_data->'project'->>'name', ''))) not between 1 and 200 then return 'project'; end if;
  if char_length(btrim(coalesce(_data->'declaration'->>'name', ''))) < 2 or char_length(btrim(coalesce(_data->'declaration'->>'role', ''))) < 2
     or (_data->'declaration'->'accurate') is distinct from 'true'::jsonb or (_data->'declaration'->'authorised') is distinct from 'true'::jsonb
     or (_data->'declaration'->'privacy') is distinct from 'true'::jsonb then return 'declaration'; end if;
  return null;
end $$;

create or replace function public.create_client_onboarding(_tenant uuid, _kind text, _client uuid, _name text, _company text, _email text, _days integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := gen_random_uuid(); v_token text; v_expires timestamptz; v_name text := btrim(coalesce(_name, '')); v_company text := btrim(coalesce(_company, ''));
  v_email text := lower(btrim(coalesce(_email, ''))); v_client_name text;
begin
  perform public.bd_guard(_tenant);
  if _kind is null or _kind not in ('prospect', 'commission', 'update') then raise exception 'ONBOARD_INPUT: choose what this onboarding is for' using errcode = 'P0001'; end if;
  if _days is null or _days < 1 or _days > 30 then raise exception 'ONBOARD_DAYS: an onboarding link lasts between 1 and 30 days' using errcode = 'P0001'; end if;
  if _kind = 'prospect' then
    if _client is not null then raise exception 'ONBOARD_INPUT: a new prospect has no client yet' using errcode = 'P0001'; end if;
  else
    select c.name into v_client_name from public.clients c where c.tenant_id = _tenant and c.id = _client and c.active;
    if not found then raise exception 'ONBOARD_CLIENT: choose an active client of this business' using errcode = 'P0001'; end if;
    if v_company = '' then v_company := v_client_name; end if;
  end if;
  if char_length(v_name) not between 2 and 120 or char_length(v_company) not between 1 and 200 or char_length(v_email) > 254 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'ONBOARD_INVITEE: enter the person''s name, their company and a complete email address' using errcode = 'P0001';
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => _days);
  insert into public.client_onboardings (id, tenant_id, kind, client_id, invitee_name, invitee_company, invitee_email, token_hash, expires_at, created_by)
  values (v_id, _tenant, _kind, _client, v_name, v_company, v_email, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_expires, auth.uid());
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail, actor_id)
  values (_tenant, v_id, 'created', jsonb_build_object('kind', _kind, 'expires_at', v_expires), auth.uid());
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end $$;

-- A fresh link for an onboarding that is still waiting for the client. The previous link stops working.
create or replace function public.issue_onboarding_link(_tenant uuid, _onboarding uuid, _days integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.client_onboardings; v_token text; v_expires timestamptz;
begin
  perform public.bd_guard(_tenant);
  if _days is null or _days < 1 or _days > 30 then raise exception 'ONBOARD_DAYS: an onboarding link lasts between 1 and 30 days' using errcode = 'P0001'; end if;
  select * into r from public.client_onboardings o where o.tenant_id = _tenant and o.id = _onboarding for update;
  if not found then raise exception 'ONBOARD_NOT_FOUND: that onboarding no longer exists' using errcode = 'P0001'; end if;
  if r.status not in ('invited', 'corrections') then raise exception 'ONBOARD_STATE: a new link can only be made while waiting for the client' using errcode = 'P0001'; end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => _days);
  update public.client_onboardings o set token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), expires_at = v_expires, version = o.version + 1, updated_at = now()
  where o.tenant_id = _tenant and o.id = _onboarding;
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail, actor_id) values (_tenant, _onboarding, 'link_issued', jsonb_build_object('expires_at', v_expires), auth.uid());
  return jsonb_build_object('id', _onboarding, 'token', v_token, 'expires_at', v_expires);
end $$;

create or replace function public.revoke_client_onboarding(_tenant uuid, _onboarding uuid, _reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.client_onboardings; v_reason text := btrim(coalesce(_reason, ''));
begin
  perform public.bd_guard(_tenant);
  if char_length(v_reason) not between 3 and 500 then raise exception 'ONBOARD_REASON: say why this is being withdrawn (up to 500 characters)' using errcode = 'P0001'; end if;
  select * into r from public.client_onboardings o where o.tenant_id = _tenant and o.id = _onboarding for update;
  if not found then raise exception 'ONBOARD_NOT_FOUND: that onboarding no longer exists' using errcode = 'P0001'; end if;
  if r.status not in ('invited', 'corrections', 'submitted') then raise exception 'ONBOARD_STATE: this onboarding is already closed' using errcode = 'P0001'; end if;
  update public.client_onboardings o set status = 'revoked', token_hash = null, revoke_reason = v_reason, version = o.version + 1, updated_at = now() where o.tenant_id = _tenant and o.id = _onboarding;
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail, actor_id) values (_tenant, _onboarding, 'revoked', jsonb_build_object('reason', v_reason, 'was', r.status), auth.uid());
end $$;

-- Sends a submitted form back to the client with a note and a new single-use link.
create or replace function public.return_client_onboarding(_tenant uuid, _onboarding uuid, _expected_version integer, _note text, _days integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.client_onboardings; v_token text; v_expires timestamptz; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.bd_guard(_tenant);
  if char_length(v_note) not between 3 and 2000 then raise exception 'ONBOARD_NOTE: say what needs correcting (up to 2,000 characters)' using errcode = 'P0001'; end if;
  if _days is null or _days < 1 or _days > 30 then raise exception 'ONBOARD_DAYS: an onboarding link lasts between 1 and 30 days' using errcode = 'P0001'; end if;
  select * into r from public.client_onboardings o where o.tenant_id = _tenant and o.id = _onboarding for update;
  if not found then raise exception 'ONBOARD_NOT_FOUND: that onboarding no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or r.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if r.status <> 'submitted' then raise exception 'ONBOARD_STATE: only a submitted form can be sent back' using errcode = 'P0001'; end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => _days);
  update public.client_onboardings o set status = 'corrections', correction_note = v_note, token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), expires_at = v_expires,
    version = o.version + 1, updated_at = now() where o.tenant_id = _tenant and o.id = _onboarding;
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail, actor_id)
  values (_tenant, _onboarding, 'corrections', jsonb_build_object('note', v_note, 'submission_no', r.submission_no, 'expires_at', v_expires), auth.uid());
  return jsonb_build_object('id', _onboarding, 'token', v_token, 'expires_at', v_expires);
end $$;

-- The client's side. Service role only: the app's server calls these with the link's secret and nothing else.
create or replace function public.client_onboarding_open(_token text) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r public.client_onboardings; v_business text; v_colour text;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('state', 'unavailable'); end if;
  select * into r from public.client_onboardings o where o.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex');
  if not found or r.status = 'revoked' then return jsonb_build_object('state', 'unavailable'); end if;
  if r.status in ('submitted', 'approved') then return jsonb_build_object('state', 'answered'); end if;
  if r.expires_at is null or r.expires_at <= now() then return jsonb_build_object('state', 'unavailable'); end if;
  select coalesce(nullif(t.display_name, ''), t.business_name), t.brand_colour into v_business, v_colour from public.tenants t where t.id = r.tenant_id and t.status = 'active';
  if not found then return jsonb_build_object('state', 'unavailable'); end if;
  return jsonb_build_object('state', 'open', 'business', v_business, 'colour', v_colour, 'kind', r.kind, 'name', r.invitee_name, 'company', r.invitee_company, 'email', r.invitee_email,
    'expires_at', r.expires_at, 'correction_note', case when r.status = 'corrections' then r.correction_note else '' end,
    'previous', case when r.status = 'corrections' then r.submission else null end);
end $$;

create or replace function public.client_onboarding_submit(_token text, _data jsonb) returns text language plpgsql security definer set search_path to 'public' as $$
declare r public.client_onboardings; v_no integer;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return 'unavailable'; end if;
  select * into r from public.client_onboardings o where o.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') for update;
  if not found or r.status = 'revoked' then return 'unavailable'; end if;
  if r.status in ('submitted', 'approved') then return 'answered'; end if;
  if r.expires_at is null or r.expires_at <= now() then return 'unavailable'; end if;
  if not exists (select 1 from public.tenants t where t.id = r.tenant_id and t.status = 'active') then return 'unavailable'; end if;
  if public.onboarding_problem(r.kind, _data) is not null then return 'check'; end if;
  v_no := r.submission_no + 1;
  update public.client_onboardings o set status = 'submitted', submission = _data, submission_no = v_no, submitted_at = now(), version = o.version + 1, updated_at = now() where o.id = r.id;
  insert into public.client_onboarding_submissions (tenant_id, onboarding_id, submission_no, snapshot, sha256, declared_name)
  values (r.tenant_id, r.id, v_no, _data, encode(sha256(convert_to(_data::text, 'UTF8')), 'hex'), btrim(_data->'declaration'->>'name'));
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail) values (r.tenant_id, r.id, 'submitted', jsonb_build_object('submission_no', v_no));
  return 'submitted';
end $$;

-- Existing clients that look like the submitted company, and why. Read by the reviewer before approving.
create or replace function public.client_onboarding_matches(_tenant uuid, _onboarding uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r public.client_onboardings; e jsonb; v_names text[]; v_reg text; v_vat text; v_emails text[]; v_out jsonb;
begin
  perform public.bd_guard(_tenant);
  select * into r from public.client_onboardings o where o.tenant_id = _tenant and o.id = _onboarding;
  if not found or r.submission is null then return '[]'::jsonb; end if;
  e := r.submission->'entity';
  v_names := array_remove(array[lower(btrim(coalesce(e->>'invoiced_name', ''))), lower(btrim(coalesce(e->>'trading_name', '')))], '');
  v_reg := upper(regexp_replace(coalesce(e->>'company_number', ''), '\s', '', 'g'));
  v_vat := regexp_replace(upper(regexp_replace(coalesce(e->>'vat_number', ''), '\s', '', 'g')), '^GB', '');
  select coalesce(array_agg(distinct lower(btrim(x->>'email'))), '{}') into v_emails from jsonb_array_elements(r.submission->'contacts') x where coalesce(x->>'email', '') <> '';
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'active', m.active, 'verified', m.verified, 'reasons', m.reasons) order by m.name), '[]'::jsonb) into v_out
  from (
    select c.id, c.name, c.active, c.verified_at is not null as verified, array_remove(array[
      case when lower(btrim(c.name)) = any (v_names) or lower(btrim(coalesce(c.profile->>'legal_name', ''))) = any (v_names) then 'name' end,
      case when v_reg <> '' and upper(regexp_replace(coalesce(c.profile->>'registration_number', ''), '\s', '', 'g')) = v_reg then 'company_number' end,
      case when v_vat <> '' and regexp_replace(upper(regexp_replace(coalesce(c.profile->>'vat_number', ''), '\s', '', 'g')), '^GB', '') = v_vat then 'vat_number' end,
      case when lower(coalesce(c.contact_email, '')) = any (v_emails)
        or exists (select 1 from public.client_contacts k where k.tenant_id = c.tenant_id and k.client_id = c.id and lower(coalesce(k.email, '')) = any (v_emails)) then 'email' end
    ], null) as reasons
    from public.clients c where c.tenant_id = _tenant
  ) m where cardinality(m.reasons) > 0;
  return v_out;
end $$;

-- Approves a submitted form once. Creates or links the client, adds contacts that are not already there, and can create one opportunity.
-- An existing client's details change only for the fields the reviewer ticked, and never when that client is verified.
create or replace function public.approve_client_onboarding(_tenant uuid, _onboarding uuid, _expected_version integer, _decision jsonb, _confirmed boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.client_onboardings; s jsonb; e jsonb; p jsonb; k jsonb; d jsonb := coalesce(_decision, '{}'::jsonb);
  v_client uuid; v_created boolean := false; v_name text; v_profile jsonb := '{}'::jsonb; v_key text; v_val text; v_fields text[] := '{}'; v_applied text[] := '{}';
  v_primary jsonb; v_contact uuid; v_primary_contact uuid; v_added integer := 0; v_existing integer := 0; v_roles text[]; v_position text; v_email text;
  v_opp uuid; v_title text; v_scope text; v_ds date; v_de date; v_verified boolean; v_active boolean; v_trading text;
begin
  perform public.bd_guard(_tenant);
  if _confirmed is not true then raise exception 'ONBOARD_CONFIRM: confirm that you have reviewed this form' using errcode = 'P0001'; end if;
  if jsonb_typeof(d) <> 'object' then raise exception 'ONBOARD_INPUT: the approval details are missing' using errcode = 'P0001'; end if;
  select * into r from public.client_onboardings o where o.tenant_id = _tenant and o.id = _onboarding for update;
  if not found then raise exception 'ONBOARD_NOT_FOUND: that onboarding no longer exists' using errcode = 'P0001'; end if;
  if r.status = 'approved' then raise exception 'ONBOARD_DONE: this form has already been approved' using errcode = 'P0001'; end if;
  if _expected_version is null or r.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if r.status <> 'submitted' or r.submission is null then raise exception 'ONBOARD_STATE: only a submitted form can be approved' using errcode = 'P0001'; end if;
  if public.onboarding_problem(r.kind, r.submission) is not null then raise exception 'ONBOARD_INPUT: the submitted form is incomplete; send it back for correction' using errcode = 'P0001'; end if;
  s := r.submission; e := s->'entity'; p := coalesce(s->'project', '{}'::jsonb);
  perform pg_advisory_xact_lock(hashtextextended('onboarding:' || _tenant::text, 0));
  select x into v_primary from jsonb_array_elements(s->'contacts') x where x->'roles' ? 'primary' limit 1;
  v_trading := case when (e->'trading_same') = 'true'::jsonb then btrim(coalesce(e->>'registered_address', '')) else btrim(coalesce(e->>'trading_address', '')) end;
  for v_key, v_val in select * from (values ('legal_name', btrim(coalesce(e->>'invoiced_name', ''))), ('registration_number', btrim(coalesce(e->>'company_number', ''))),
      ('registered_address', btrim(coalesce(e->>'registered_address', ''))), ('correspondence_address', v_trading), ('website', btrim(coalesce(e->>'website', ''))),
      ('vat_number', btrim(coalesce(e->>'vat_number', '')))) as t(a, b) loop
    if v_val <> '' then v_profile := v_profile || jsonb_build_object(v_key, v_val); end if;
  end loop;
  begin
    v_client := coalesce(r.client_id, nullif(d->>'client_id', '')::uuid);
  exception when data_exception then raise exception 'ONBOARD_INPUT: that client selection is not valid' using errcode = 'P0001';
  end;
  if v_client is null then
    v_name := btrim(coalesce(nullif(btrim(coalesce(d->>'client_name', '')), ''), e->>'invoiced_name'));
    if char_length(v_name) not between 1 and 200 then raise exception 'ONBOARD_INPUT: the client name must be 1 to 200 characters' using errcode = 'P0001'; end if;
    if exists (select 1 from public.clients c where c.tenant_id = _tenant and lower(c.name) = lower(v_name)) then
      raise exception 'ONBOARD_DUPLICATE_NAME: a client with this name already exists; link this form to that client instead' using errcode = 'P0001';
    end if;
    if (d->'accept_duplicates') is distinct from 'true'::jsonb and jsonb_array_length(public.client_onboarding_matches(_tenant, _onboarding)) > 0 then
      raise exception 'ONBOARD_DUPLICATE: an existing client looks like this company; link to it, or confirm that this is a different company' using errcode = 'P0001';
    end if;
    insert into public.clients (tenant_id, name, contact_name, contact_email, active, profile)
    values (_tenant, v_name, btrim(v_primary->>'name'), lower(btrim(v_primary->>'email')), true, v_profile || jsonb_build_object('relationship_status', 'prospect'))
    returning id into v_client;
    v_created := true;
  else
    select c.verified_at is not null, c.active into v_verified, v_active from public.clients c where c.tenant_id = _tenant and c.id = v_client for update;
    if not found then raise exception 'ONBOARD_CLIENT: choose a client of this business' using errcode = 'P0001'; end if;
    if jsonb_typeof(d->'apply_fields') = 'array' then
      select coalesce(array_agg(x), '{}') into v_fields from jsonb_array_elements_text(d->'apply_fields') x;
    end if;
    foreach v_key in array v_fields loop
      if not (v_profile ? v_key) then raise exception 'ONBOARD_INPUT: that detail was not on the submitted form' using errcode = 'P0001'; end if;
      v_applied := v_applied || v_key;
    end loop;
    if cardinality(v_applied) > 0 then
      if v_verified then raise exception 'ONBOARD_VERIFIED: this client''s details are verified and only change through a reviewed change on the client''s profile' using errcode = 'P0001'; end if;
      update public.clients c set profile = c.profile || (select jsonb_object_agg(q.key, q.value) from jsonb_each(v_profile) q where q.key = any (v_applied))
      where c.tenant_id = _tenant and c.id = v_client;
    end if;
  end if;
  for k in select * from jsonb_array_elements(s->'contacts') loop
    v_email := lower(btrim(k->>'email'));
    select c.id into v_contact from public.client_contacts c where c.tenant_id = _tenant and c.client_id = v_client and lower(c.email) = v_email order by c.active desc, c.created_at limit 1;
    if found then
      v_existing := v_existing + 1;
    else
      select coalesce(array_agg(distinct m.r), '{}') into v_roles from (
        select case x when 'primary' then 'project' when 'commercial' then 'commercial' when 'timesheet_approver' then 'timesheet_approver' when 'invoice_approver' then 'invoice_approver'
          when 'accounts' then 'accounts_payable' when 'payment_escalation' then 'payment_escalation' end as r from jsonb_array_elements_text(k->'roles') x) m where m.r is not null;
      v_position := left(btrim(coalesce(k->>'role', '')) || case when k->'roles' ? 'signer' then case when btrim(coalesce(k->>'role', '')) = '' then 'Authorised signatory' else ' (authorised signatory)' end else '' end, 200);
      insert into public.client_contacts (tenant_id, client_id, name, position, email, telephone, division, roles, active)
      values (_tenant, v_client, btrim(k->>'name'), v_position, v_email, left(btrim(coalesce(k->>'phone', '')), 60), '', v_roles, true) returning id into v_contact;
      v_added := v_added + 1;
    end if;
    if v_primary_contact is null and k->'roles' ? 'primary' then v_primary_contact := v_contact; end if;
  end loop;
  if r.kind <> 'update' and (d->'create_opportunity') = 'true'::jsonb then
    if not v_created and not v_active then raise exception 'OPP_CLIENT: choose an active client of this business' using errcode = 'P0001'; end if;
    v_title := btrim(coalesce(nullif(btrim(coalesce(d->>'opportunity_title', '')), ''), p->>'name'));
    if char_length(v_title) not between 1 and 200 then raise exception 'OPP_TEXT: a title is needed (up to 200 characters)' using errcode = 'P0001'; end if;
    v_scope := left(concat_ws(E'\n\n', nullif(btrim(coalesce(p->>'scope_request', '')), ''), nullif(btrim(coalesce(p->>'description', '')), ''),
      'Deliverables: ' || nullif(btrim(coalesce(p->>'deliverables', '')), ''), 'Location: ' || nullif(btrim(concat_ws(' ', p->>'location', p->>'postcode')), '')), 2000);
    v_ds := case when (p->'start_tbc') = 'true'::jsonb then null else public.onboarding_date(p->>'start_date') end;
    v_de := case when (p->'finish_tbc') = 'true'::jsonb then null else public.onboarding_date(p->>'finish_date') end;
    if v_ds is not null and v_de is not null and v_de < v_ds then v_de := null; end if;
    insert into public.opportunities (tenant_id, request_id, client_id, contact_id, title, scope, stage, submission_deadline, delivery_start, delivery_end, created_by, updated_by)
    values (_tenant, r.id, v_client, v_primary_contact, v_title, coalesce(v_scope, ''), 'enquiry', public.onboarding_date(p->>'tender_deadline'), v_ds, v_de, auth.uid(), auth.uid())
    returning id into v_opp;
    insert into public.opportunity_events (tenant_id, opportunity_id, action, to_stage, changed_by) values (_tenant, v_opp, 'created', 'enquiry', auth.uid());
  end if;
  update public.client_onboardings o set status = 'approved', token_hash = null, result_client_id = v_client, result_opportunity_id = v_opp, approved_at = now(), approved_by = auth.uid(),
    result = jsonb_build_object('client_created', v_created, 'contacts_added', v_added, 'contacts_existing', v_existing, 'fields_applied', to_jsonb(v_applied), 'submission_no', r.submission_no),
    version = o.version + 1, updated_at = now() where o.tenant_id = _tenant and o.id = _onboarding;
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail, actor_id)
  values (_tenant, _onboarding, 'approved', jsonb_build_object('client_id', v_client, 'client_created', v_created, 'opportunity_id', v_opp, 'contacts_added', v_added,
    'contacts_existing', v_existing, 'fields_applied', to_jsonb(v_applied), 'submission_no', r.submission_no), auth.uid());
  return jsonb_build_object('client_id', v_client, 'client_created', v_created, 'opportunity_id', v_opp, 'contacts_added', v_added, 'contacts_existing', v_existing, 'fields_applied', to_jsonb(v_applied));
end $$;

revoke execute on function public.create_client_onboarding(uuid, text, uuid, text, text, text, integer), public.issue_onboarding_link(uuid, uuid, integer), public.revoke_client_onboarding(uuid, uuid, text),
  public.return_client_onboarding(uuid, uuid, integer, text, integer), public.client_onboarding_matches(uuid, uuid), public.approve_client_onboarding(uuid, uuid, integer, jsonb, boolean),
  public.client_onboarding_open(text), public.client_onboarding_submit(text, jsonb) from public, anon, authenticated;
grant execute on function public.create_client_onboarding(uuid, text, uuid, text, text, text, integer), public.issue_onboarding_link(uuid, uuid, integer), public.revoke_client_onboarding(uuid, uuid, text),
  public.return_client_onboarding(uuid, uuid, integer, text, integer), public.client_onboarding_matches(uuid, uuid), public.approve_client_onboarding(uuid, uuid, integer, jsonb, boolean) to authenticated, service_role;
grant execute on function public.client_onboarding_open(text), public.client_onboarding_submit(text, jsonb) to service_role;