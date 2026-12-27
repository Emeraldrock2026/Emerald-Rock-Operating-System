-- PROPOSED ONLY. Never auto-applied. One transaction after separate approval. See docs/river/activation.md.
-- No owner is inferred from created_by, email, display name or owner_admin. Each business starts with NO verified owner.
-- A privileged, separately approved identity-establishment step must set owner_user_id to its authenticated owner's UUID.
-- No AI activation, budget approval or provider ceiling is implied by this migration.
alter table public.tenants add column owner_user_id uuid;
create index tenants_owner_user_idx on public.tenants(owner_user_id);
create function public.guard_tenant_owner() returns trigger language plpgsql set search_path = public as $$
begin
  if (tg_op='INSERT' and new.owner_user_id is not null) or (tg_op='UPDATE' and new.owner_user_id is distinct from old.owner_user_id) then
    if current_user not in ('postgres','service_role') then raise exception 'OWNER_PROTECTED: verified ownership cannot be changed here'; end if;
  end if;
  return new;
end $$;
create trigger tenants_owner_guard before insert or update on public.tenants for each row execute function public.guard_tenant_owner();
revoke execute on function public.guard_tenant_owner() from public, anon, authenticated;

create function public.river_owner(_tenant uuid) returns boolean language sql stable security definer set search_path=public as $$
 select coalesce(auth.uid() is not null and public.is_active_member(_tenant) and exists(select 1 from public.tenants t where t.id=_tenant and t.owner_user_id=auth.uid())
   and public.is_tenant_admin(_tenant), false)
$$;
revoke execute on function public.river_owner(uuid) from public, anon;
grant execute on function public.river_owner(uuid) to authenticated;

create table public.river_settings (
 tenant_id uuid primary key references public.tenants(id) on delete restrict,
 emergency_off boolean not null default false,
 request_limit integer constraint river_request_limit check(request_limit between 1 and 10000),
 input_char_limit integer constraint river_input_limit check(input_char_limit between 2000 and 150000),
 output_token_limit integer constraint river_output_limit check(output_token_limit between 1 and 2500),
 -- An owner's requested monthly ceiling, NOT evidence of an enforced provider credit ceiling. Null = unapproved.
 requested_credit_budget numeric constraint river_requested_budget check(requested_credit_budget>0 and requested_credit_budget<=1000000),
 version integer not null default 1, updated_at timestamptz not null default now()
);
revoke all on public.river_settings from public, anon, authenticated;
grant select on public.river_settings to authenticated;
grant all on public.river_settings to service_role;
alter table public.river_settings enable row level security;
create policy "Only verified owner reads River settings" on public.river_settings for select to authenticated using ((select public.river_owner(tenant_id)));
create table public.river_grants (
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 user_id uuid not null, scopes text[] not null, version integer not null default 1, updated_at timestamptz not null default now(),
 primary key(tenant_id,user_id), foreign key(tenant_id,user_id) references public.tenant_memberships(tenant_id,user_id) on delete restrict,
 constraint river_grant_scopes check(cardinality(scopes) between 1 and 2 and scopes <@ array['projects','integrity']::text[])
);
create index river_grants_user_idx on public.river_grants(user_id,tenant_id);
revoke all on public.river_grants from public, anon, authenticated;
grant select on public.river_grants to authenticated;
grant all on public.river_grants to service_role;
alter table public.river_grants enable row level security;
create policy "Verified owner or recipient reads River grants" on public.river_grants for select to authenticated
 using ((select public.river_owner(tenant_id)) or (user_id=(select auth.uid()) and (select public.is_active_member(tenant_id))));
-- Only identifiers and actions: no prompts, excerpts, answers, names, emails or private content.
create table public.river_control_events (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 actor_id uuid not null, target_user_id uuid, action text not null constraint river_event_action check(action in ('grant','revoke','settings')),
 occurred_at timestamptz not null default now()
);
create index river_control_events_tenant_idx on public.river_control_events(tenant_id,occurred_at desc,id);
revoke all on public.river_control_events from public, anon, authenticated;
grant select on public.river_control_events to authenticated;
grant all on public.river_control_events to service_role;
alter table public.river_control_events enable row level security;
create policy "Only verified owner reads River audit" on public.river_control_events for select to authenticated using ((select public.river_owner(tenant_id)));

-- The sole capability response. Denied by default if owner is not established, business/user suspended, modules off or emergency off.
create function public.river_access(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare own boolean; enabled boolean; scopes text[]; established boolean;
begin
 select t.owner_user_id is not null into established from public.tenants t where t.id=_tenant;
 if not coalesce(established,false) or not coalesce(public.is_active_member(_tenant),false) then
   return jsonb_build_object('ready',true,'owner',false,'allowed',false,'scopes','[]'::jsonb,'emergencyOff',false,'ownerEstablished',false);
 end if;
 own:=public.river_owner(_tenant);
 if not exists(select 1 from public.tenants t join public.tenant_memberships m on m.tenant_id=t.id and m.user_id=t.owner_user_id
    where t.id=_tenant and m.status='active' and m.role='owner_admin') then
   return jsonb_build_object('ready',true,'owner',false,'allowed',false,'scopes','[]'::jsonb,'emergencyOff',false,'ownerEstablished',false);
 end if;
 if own then scopes:=array['projects','integrity']::text[];
 else select g.scopes into scopes from public.river_grants g where g.tenant_id=_tenant and g.user_id=auth.uid(); end if;
 enabled:=not coalesce((select s.emergency_off from public.river_settings s where s.tenant_id=_tenant),false);
 return jsonb_build_object('ready',true,'owner',own,'allowed',enabled and cardinality(coalesce(scopes,'{}'))>0 and public.module_enabled(_tenant,'clients_projects'),
  'scopes',to_jsonb(coalesce(scopes,'{}')),'emergencyOff',not enabled,'ownerEstablished',true);
end $$;
revoke execute on function public.river_access(uuid) from public, anon;
grant execute on function public.river_access(uuid) to authenticated;

create function public.river_control_view(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
 if not public.river_owner(_tenant) then raise exception 'NOT_AUTHORISED: only the verified owner can open River Control Centre'; end if;
 return jsonb_build_object('settings',coalesce((select to_jsonb(s)-'tenant_id'-'updated_at' from public.river_settings s where s.tenant_id=_tenant),
    jsonb_build_object('emergency_off',false,'request_limit',null,'input_char_limit',null,'output_token_limit',null,'requested_credit_budget',null,'version',0)),
  'people',coalesce((select jsonb_agg(jsonb_build_object('userId',m.user_id,'label',coalesce(nullif(e.full_name,''),m.email),'role',m.role,
     'scopes',coalesce(g.scopes,'{}'),'version',coalesce(g.version,0)) order by m.email,m.user_id)
    from public.tenant_memberships m left join public.employees e on e.tenant_id=m.tenant_id and e.user_id=m.user_id
    left join public.river_grants g on g.tenant_id=m.tenant_id and g.user_id=m.user_id
    where m.tenant_id=_tenant and m.status='active' and m.user_id<>auth.uid()),'[]'),
  'events',coalesce((select jsonb_agg(x) from (select action,actor_id,target_user_id,occurred_at from public.river_control_events where tenant_id=_tenant order by occurred_at desc,id limit 50) x),'[]'),
  'provider','off','creditCeilingVerified',false,'usage',null);
end $$;
create function public.river_set_grant(_tenant uuid,_user uuid,_scopes text[],_version integer) returns void language plpgsql security definer set search_path=public as $$
declare g public.river_grants;
begin
 if not public.river_owner(_tenant) then raise exception 'NOT_AUTHORISED: only the verified owner can grant River access'; end if;
 if _version is null or _version<0 then raise exception 'STALE_RECORD: supply the current version'; end if;
 perform pg_advisory_xact_lock(hashtextextended('river-control:'||_tenant::text,0));
 if not exists(select 1 from public.tenant_memberships m where m.tenant_id=_tenant and m.user_id=_user and m.status='active') or _user=auth.uid() then
    raise exception 'RIVER_TARGET: choose another active member of this business'; end if;
 if _scopes is null or cardinality(_scopes)>2 or not (_scopes <@ array['projects','integrity']::text[]) or exists(select 1 from unnest(_scopes) x where x is null) then
    raise exception 'RIVER_SCOPES: only read-only projects and integrity are allowed'; end if;
 select * into g from public.river_grants where tenant_id=_tenant and user_id=_user for update;
 if coalesce(g.version,0)<>_version then raise exception 'STALE_RECORD: River access changed'; end if;
 if cardinality(_scopes)=0 then delete from public.river_grants where tenant_id=_tenant and user_id=_user;
 elsif g.user_id is null then insert into public.river_grants(tenant_id,user_id,scopes) values(_tenant,_user,_scopes);
 else update public.river_grants set scopes=_scopes,version=version+1,updated_at=now() where tenant_id=_tenant and user_id=_user; end if;
 insert into public.river_control_events(tenant_id,actor_id,target_user_id,action) values(_tenant,auth.uid(),_user,case when cardinality(_scopes)=0 then 'revoke' else 'grant' end);
end $$;
create function public.river_set_settings(_tenant uuid,_off boolean,_requests integer,_input integer,_output integer,_budget numeric,_version integer) returns void
language plpgsql security definer set search_path=public as $$
declare s public.river_settings;
begin
 if not public.river_owner(_tenant) then raise exception 'NOT_AUTHORISED: only the verified owner can change River controls'; end if;
 if _off is null or (_requests is not null and _requests not between 1 and 10000) or (_input is not null and _input not between 2000 and 150000)
    or (_output is not null and _output not between 1 and 2500) or (_budget is not null and (_budget<=0 or _budget>1000000)) then raise exception 'RIVER_CONTROLS: choose valid request, input and output limits'; end if;
 if _version is null or _version<0 then raise exception 'STALE_RECORD: supply the current version'; end if;
 perform pg_advisory_xact_lock(hashtextextended('river-control:'||_tenant::text,0));
 select * into s from public.river_settings where tenant_id=_tenant for update;
 if coalesce(s.version,0)<>_version then raise exception 'STALE_RECORD: River settings changed'; end if;
 if s.tenant_id is null then insert into public.river_settings(tenant_id,emergency_off,request_limit,input_char_limit,output_token_limit,requested_credit_budget) values(_tenant,_off,_requests,_input,_output,_budget);
 else update public.river_settings set emergency_off=_off,request_limit=_requests,input_char_limit=_input,output_token_limit=_output,requested_credit_budget=_budget,version=version+1,updated_at=now() where tenant_id=_tenant; end if;
 insert into public.river_control_events(tenant_id,actor_id,action) values(_tenant,auth.uid(),'settings');
end $$;
revoke execute on function public.river_control_view(uuid),public.river_set_grant(uuid,uuid,text[],integer),public.river_set_settings(uuid,boolean,integer,integer,integer,numeric,integer) from public,anon;
grant execute on function public.river_control_view(uuid),public.river_set_grant(uuid,uuid,text[],integer),public.river_set_settings(uuid,boolean,integer,integer,integer,numeric,integer) to authenticated;
-- Intentionally no provider-call reservation/usage ledger: no provider ceiling verification or actual usage source exists yet.
-- All generation remains OFF. Requests and token limits are configuration, NOT evidence of enforced credit control.
