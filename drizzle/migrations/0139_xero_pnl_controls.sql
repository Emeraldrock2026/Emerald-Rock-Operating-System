-- Xero Profit & Loss: the owner's separate approval for a new use of the read-only Xero connection.
--
-- Reading the Profit & Loss report is a different use from the invoices and payments the ordinary notice covers, and
-- needs one more read-only permission at Xero. This adds only the records that keep that approval honest:
--   1. xero_pnl_policy_versions: the Profit & Loss notice versions published for one business. Empty until the owner
--      has reviewed the wording and instructed publication, so nobody can accept and nothing can be read.
--   2. xero_pnl_assents: the verified owner's own acceptance of exactly that wording. Kept as written.
--   3. xero_pnl_audit_events: one line per step (acceptance, asking Xero for the permission, each read): who, which
--      step, a short outcome code and how many calls. No names, amounts, Xero identifiers, tokens or free text.
-- and three functions: xero_pnl_gate(), record_xero_pnl_assent(), xero_pnl_audit_write().
--
-- Additive only. No existing table, column, row, policy, function or grant is changed, and no Profit & Loss figure is
-- stored anywhere: the report is read on request and shown on screen only. The ordinary notice, its acceptances, the
-- invoice and payment copies and the request budget are untouched; an acceptance here never counts for the ordinary
-- connection or the restricted pilot, and theirs never count here (version names differ and are checked).
-- Verified owner only (xero_owner_guard / xero_named_reader), for reads as well as writes.
-- Prerequisites: 0118, 0126, 0127. Rollback: docs/xero/rollback/xero_pnl_controls_rollback.sql

create table public.xero_pnl_policy_versions (
  tenant_id uuid not null,
  version text not null check (version ~ '^pnl-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$'),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  retired_at timestamptz,
  primary key (tenant_id, version)
);
revoke all on public.xero_pnl_policy_versions from public, anon, authenticated, service_role;
grant select on public.xero_pnl_policy_versions to service_role;
alter table public.xero_pnl_policy_versions enable row level security;
comment on table public.xero_pnl_policy_versions is 'Profit & Loss notice versions published for one business. Written only by a reviewed database change on the owner''s instruction.';

create table public.xero_pnl_assents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  policy_version text not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  assented_at timestamptz not null default now(),
  constraint xero_pnl_assents_once unique (tenant_id, user_id, policy_version),
  constraint xero_pnl_assents_version foreign key (tenant_id, policy_version) references public.xero_pnl_policy_versions (tenant_id, version)
);
revoke all on public.xero_pnl_assents from public, anon, authenticated, service_role;
grant select on public.xero_pnl_assents to authenticated, service_role;
alter table public.xero_pnl_assents enable row level security;
create policy "Only the verified owner reads Profit & Loss notice acceptances" on public.xero_pnl_assents
  for select to authenticated using ((select public.xero_named_reader(tenant_id)));

create table public.xero_pnl_audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  actor_id uuid,
  action text not null check (action in ('assent', 'consent_start', 'consent_complete', 'read')),
  outcome text not null check (outcome ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  request_count integer check (request_count between 0 and 1000),
  policy_version text check (policy_version is null or policy_version ~ '^pnl-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$'),
  created_at timestamptz not null default now()
);
create index xero_pnl_audit_events_tenant_idx on public.xero_pnl_audit_events (tenant_id, created_at desc);
revoke all on public.xero_pnl_audit_events from public, anon, authenticated, service_role;
grant select on public.xero_pnl_audit_events to authenticated, service_role;
alter table public.xero_pnl_audit_events enable row level security;
create policy "Only the verified owner reads the Profit & Loss audit trail" on public.xero_pnl_audit_events
  for select to authenticated using ((select public.xero_named_reader(tenant_id)));

-- Acceptances and audit lines are kept as written (the same guard the ordinary Xero records use).
create trigger xero_pnl_assents_append_only before update or delete on public.xero_pnl_assents for each row execute function public.xero_append_only();
create trigger xero_pnl_assents_no_truncate before truncate on public.xero_pnl_assents for each statement execute function public.xero_append_only();
create trigger xero_pnl_audit_events_append_only before update or delete on public.xero_pnl_audit_events for each row execute function public.xero_append_only();
create trigger xero_pnl_audit_events_no_truncate before truncate on public.xero_pnl_audit_events for each statement execute function public.xero_append_only();

-- Server only. The table itself gives the server no right to write, so every line goes through this one shape.
create function public.xero_pnl_audit_write(_tenant uuid, _actor uuid, _action text, _outcome text, _requests integer)
returns void language sql security definer set search_path = public as $$
  insert into public.xero_pnl_audit_events (tenant_id, actor_id, action, outcome, request_count) values (_tenant, _actor, _action, _outcome, _requests)
$$;
revoke execute on function public.xero_pnl_audit_write(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.xero_pnl_audit_write(uuid, uuid, text, text, integer) to service_role;

-- Asked as the signed-in person before any Profit & Loss step: the wording published for this business and whether
-- this person has accepted exactly it. Anyone but the verified owner is refused.
create function public.xero_pnl_gate(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v public.xero_pnl_policy_versions;
begin
  perform public.xero_owner_guard(_tenant);
  select * into v from public.xero_pnl_policy_versions x where x.tenant_id = _tenant order by x.published_at desc, x.version desc limit 1;
  if not found or v.retired_at is not null then
    return jsonb_build_object('policyVersion', null, 'contentSha256', null, 'assented', false);
  end if;
  return jsonb_build_object('policyVersion', v.version, 'contentSha256', v.content_sha256, 'assented', coalesce(exists (
    select 1 from public.xero_pnl_assents a where a.tenant_id = _tenant and a.user_id = auth.uid()
      and a.policy_version = v.version and a.content_sha256 = v.content_sha256), false));
end $$;
revoke execute on function public.xero_pnl_gate(uuid) from public, anon;
grant execute on function public.xero_pnl_gate(uuid) to authenticated, service_role;

-- The verified owner's own acceptance, by their own action. Nobody can accept for them: the person is auth.uid().
create function public.record_xero_pnl_assent(_tenant uuid, _version text, _content_sha256 text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v public.xero_pnl_policy_versions; t timestamptz;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  perform public.xero_owner_guard(_tenant);
  select * into v from public.xero_pnl_policy_versions x where x.tenant_id = _tenant order by x.published_at desc, x.version desc limit 1;
  if not found or v.retired_at is not null then
    raise exception 'XERO_PNL_NOTICE_UNPUBLISHED: there is no published Profit & Loss notice to accept' using errcode = 'P0001';
  end if;
  if _version is distinct from v.version or _content_sha256 is distinct from v.content_sha256 then
    raise exception 'XERO_PNL_NOTICE_CHANGED: that is not the current published wording' using errcode = 'P0001';
  end if;
  insert into public.xero_pnl_assents (tenant_id, user_id, policy_version, content_sha256) values (_tenant, auth.uid(), v.version, v.content_sha256)
    on conflict on constraint xero_pnl_assents_once do nothing returning assented_at into t;
  if t is not null then
    insert into public.xero_pnl_audit_events (tenant_id, actor_id, action, outcome, policy_version) values (_tenant, auth.uid(), 'assent', 'OK', v.version);
  else
    select a.assented_at into t from public.xero_pnl_assents a where a.tenant_id = _tenant and a.user_id = auth.uid() and a.policy_version = v.version;
  end if;
  return t;
end $$;
revoke execute on function public.record_xero_pnl_assent(uuid, text, text) from public, anon;
grant execute on function public.record_xero_pnl_assent(uuid, text, text) to authenticated, service_role;
