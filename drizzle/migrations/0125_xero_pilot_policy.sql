-- PROPOSED, NOT APPLIED. Needs Dan's explicit approval before it is applied through the project's migration workflow.
-- Restricted Xero pilot: its OWN published notice version and personal acceptances, kept apart from the ordinary
-- connection's (xero_policy_versions / xero_assents / xero_gate / record_xero_assent), which this file does not touch.
-- Additive only: two new tables and two new functions. No existing table, row, function, policy or grant changes.
-- Applying this file publishes nothing and records no acceptance: both tables start empty, so the pilot stays refused.
-- Prerequisites: 0118 (xero_append_only, finance_admin). Undo: docs/xero/rollback/xero_pilot_policy_rollback.sql
--
-- Why separate storage: the ordinary gate treats the newest row of xero_policy_versions as current for every business.
-- A pilot text published there would displace the ordinary one, and the reverse. Here a version belongs to ONE business,
-- its name must start "pilot-" (which the ordinary table refuses), and an acceptance can only point at a version
-- published for the same business. So a pilot acceptance can never satisfy the ordinary flow, nor the other way round.

create table public.xero_pilot_policy_versions (
  version text primary key check (version ~ '^pilot-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$'),
  tenant_id uuid not null references public.tenants(id),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  retired_at timestamptz,
  constraint xero_pilot_policy_versions_business unique (version, tenant_id)
);

create table public.xero_pilot_assents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid not null,
  policy_version text not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  assented_at timestamptz not null default now(),
  constraint xero_pilot_assents_once unique (tenant_id, user_id, policy_version),
  -- An acceptance exists only for a version published for that same business.
  constraint xero_pilot_assents_version_business foreign key (policy_version, tenant_id) references public.xero_pilot_policy_versions (version, tenant_id)
);

alter table public.xero_pilot_policy_versions enable row level security;
alter table public.xero_pilot_assents enable row level security;
-- The hosted database gives the server role every right on new tables by default, so it is revoked here as well.
revoke all on public.xero_pilot_policy_versions, public.xero_pilot_assents from public, anon, authenticated, service_role;
-- The server may publish and retire a version and read both. It cannot write, change or remove an acceptance row
-- directly: an acceptance is written only inside record_xero_pilot_assent(), after that function's own checks.
grant select, insert, update on public.xero_pilot_policy_versions to service_role;
grant select on public.xero_pilot_assents to service_role;

-- A published version's wording, business and date never change; only its retirement can be recorded.
create function public.xero_pilot_policy_version_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.version = old.version and new.tenant_id = old.tenant_id and new.content_sha256 = old.content_sha256
     and new.published_at = old.published_at and old.retired_at is null and new.retired_at is not null then
    return new;
  end if;
  raise exception 'XERO_APPEND_ONLY: a published pilot notice can only be retired' using errcode = 'P0001';
end $$;
revoke execute on function public.xero_pilot_policy_version_guard() from public, anon, authenticated;
create trigger xero_pilot_policy_versions_guard before update or delete on public.xero_pilot_policy_versions for each row execute function public.xero_pilot_policy_version_guard();
create trigger xero_pilot_policy_versions_no_truncate before truncate on public.xero_pilot_policy_versions for each statement execute function public.xero_append_only();
create trigger xero_pilot_assents_append_only before update or delete on public.xero_pilot_assents for each row execute function public.xero_append_only();
create trigger xero_pilot_assents_no_truncate before truncate on public.xero_pilot_assents for each statement execute function public.xero_append_only();

-- Asked by the server, as the signed-in person, before any pilot step: the current pilot text for THIS business and
-- whether this person has accepted exactly that text for it. Another business's version counts for nothing.
create function public.xero_pilot_policy_gate(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v public.xero_pilot_policy_versions; t timestamptz;
begin
  if auth.uid() is null or not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  select * into v from public.xero_pilot_policy_versions x where x.tenant_id = _tenant order by x.published_at desc, x.version desc limit 1;
  if not found or v.retired_at is not null then
    return jsonb_build_object('scope', 'erc-restricted-pilot', 'policyVersion', null, 'contentSha256', null, 'assented', false, 'assentedAt', null);
  end if;
  select a.assented_at into t from public.xero_pilot_assents a
    where a.tenant_id = _tenant and a.user_id = auth.uid() and a.policy_version = v.version and a.content_sha256 = v.content_sha256;
  return jsonb_build_object('scope', 'erc-restricted-pilot', 'policyVersion', v.version, 'contentSha256', v.content_sha256, 'assented', t is not null, 'assentedAt', t);
end $$;
revoke execute on function public.xero_pilot_policy_gate(uuid) from public, anon;
grant execute on function public.xero_pilot_policy_gate(uuid) to authenticated, service_role;

-- Records one person's acceptance of the current pilot text for this business. Callable ONLY by the app's server,
-- which calls it for the signed-in person after checking the registered preview address, the named person and
-- business, the ordinary connection being off and the published wording. Signed-in users cannot call it, so an
-- acceptance can never be written straight from a browser or from the published site. The function still checks for
-- itself that the person is an active Owner/Admin of an active business with Commercial on (the finance_admin rule,
-- which cannot be used here because it reads the caller's own sign-in), and the exact version and wording.
create function public.record_xero_pilot_assent(_tenant uuid, _user uuid, _version text, _content_sha256 text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v public.xero_pilot_policy_versions; t timestamptz;
begin
  if _user is null or _tenant is null or not coalesce(exists (
      select 1 from public.tenant_memberships m join public.tenants b on b.id = m.tenant_id
      where m.tenant_id = _tenant and m.user_id = _user and m.status = 'active' and b.status = 'active' and m.role = 'owner_admin')
    and public.module_enabled(_tenant, 'commercial') and public.module_enabled(_tenant, 'clients_projects'), false) then
    raise exception 'NOT_AUTHORISED' using errcode = 'P0001';
  end if;
  select * into v from public.xero_pilot_policy_versions x where x.tenant_id = _tenant order by x.published_at desc, x.version desc limit 1;
  if not found or v.retired_at is not null then
    raise exception 'XERO_PILOT_POLICY_UNPUBLISHED: there is no published pilot notice and terms for this business' using errcode = 'P0001';
  end if;
  if _version is distinct from v.version or _content_sha256 is distinct from v.content_sha256 then
    raise exception 'XERO_PILOT_POLICY_CHANGED: that is not the current published pilot text' using errcode = 'P0001';
  end if;
  insert into public.xero_pilot_assents (tenant_id, user_id, policy_version, content_sha256) values (_tenant, _user, v.version, v.content_sha256)
    on conflict on constraint xero_pilot_assents_once do nothing returning assented_at into t;
  if t is null then
    select a.assented_at into t from public.xero_pilot_assents a where a.tenant_id = _tenant and a.user_id = _user and a.policy_version = v.version;
  end if;
  return t;
end $$;
revoke execute on function public.record_xero_pilot_assent(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_xero_pilot_assent(uuid, uuid, text, text) to service_role;

comment on table public.xero_pilot_policy_versions is 'Restricted Xero pilot: the notice version published for one business. Never read by the ordinary Xero gate.';
comment on table public.xero_pilot_assents is 'Restricted Xero pilot: personal acceptances of that notice. Append-only. Never counts for the ordinary Xero connection.';
