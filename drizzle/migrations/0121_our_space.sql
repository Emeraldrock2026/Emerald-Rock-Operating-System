-- Our Space: company updates, events, recognition and Knowledge Forums for a business's own staff.
-- Adds four tables, six functions and their access rules. Changes no existing table, row, function, policy or trigger.
-- Every read and write needs an active membership of the business; signed-out visitors get nothing.
-- The author is always the signed-in person, and their name is taken from their own person record by the database.
-- Nothing here is written to the history log.

-- ============ 1. Who may do what ============
-- The founder: the business's recorded owner, while still an active Owner/Admin there. Never a name or an address.
create function public.space_founder(_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select auth.uid()) is not null and public.is_tenant_admin(_tenant)
    and exists (select 1 from public.tenants t where t.id = _tenant and t.owner_user_id = (select auth.uid())), false)
$$;
revoke all on function public.space_founder(uuid) from public, anon;
grant execute on function public.space_founder(uuid) to authenticated, service_role;

-- Names only, for choosing who to recognise. Active staff of the business, for active members of it.
create function public.space_colleagues(_tenant uuid) returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select e.id, e.full_name from public.employees e
  where e.tenant_id = _tenant and e.active and coalesce(public.is_active_member(_tenant), false)
  order by e.full_name, e.id
$$;
revoke all on function public.space_colleagues(uuid) from public, anon;
grant execute on function public.space_colleagues(uuid) to authenticated, service_role;

-- ============ 2. Company updates (founder's note, news, achievements, recognition, project and community updates) ============
create table public.space_posts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  kind text not null check (kind in ('founder_note', 'news', 'achievement', 'recognition', 'project', 'community')),
  title text not null check (length(btrim(title)) between 1 and 140),
  body text not null check (length(btrim(body)) between 1 and 4000),
  recognised_employee_id uuid,
  recognised_name text not null default '',
  author_user_id uuid not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz,
  version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, recognised_employee_id) references public.employees (tenant_id, id) on delete restrict,
  check ((kind = 'recognition') = (recognised_employee_id is not null))
);
create index space_posts_latest_idx on public.space_posts (tenant_id, created_at desc, id);
create index space_posts_recognised_idx on public.space_posts (tenant_id, recognised_employee_id);

-- ============ 3. Events ============
create table public.space_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 140),
  starts_on date not null,
  ends_on date,
  time_note text not null default '' check (length(time_note) <= 60),
  location text not null default '' check (length(location) <= 160),
  details text not null default '' check (length(details) <= 2000),
  author_user_id uuid not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz,
  version integer not null default 1,
  check (ends_on is null or ends_on >= starts_on)
);
create index space_events_when_idx on public.space_events (tenant_id, starts_on, id);

-- ============ 4. Knowledge Forums ============
create table public.forum_topics (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  category text not null check (category in ('planning', 'software', 'contracts', 'lessons', 'general')),
  title text not null check (length(btrim(title)) between 1 and 160),
  body text not null check (length(btrim(body)) between 1 and 6000),
  author_user_id uuid not null,
  author_name text not null,
  reply_count integer not null default 0 check (reply_count >= 0),
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz,
  version integer not null default 1,
  search_text text generated always as (lower(title || ' ' || body)) stored,
  unique (tenant_id, id)
);
create index forum_topics_recent_idx on public.forum_topics (tenant_id, last_activity_at desc, id);

create table public.forum_replies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  topic_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 6000),
  author_user_id uuid not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz,
  version integer not null default 1,
  foreign key (tenant_id, topic_id) references public.forum_topics (tenant_id, id) on delete cascade
);
create index forum_replies_topic_idx on public.forum_replies (tenant_id, topic_id, created_at, id);

-- ============ 5. The database, not the browser, records who wrote something and when ============
create function public.space_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare _name text; _row jsonb; _old jsonb; _changed boolean;
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is null then raise exception 'SPACE_SIGN_IN' using errcode = '42501'; end if;
    select e.full_name into _name from public.employees e where e.tenant_id = new.tenant_id and e.user_id = (select auth.uid()) and e.active limit 1;
    if _name is null or btrim(_name) = '' then raise exception 'SPACE_NO_PERSON' using errcode = 'P0001'; end if;
    new.author_user_id := (select auth.uid());
    new.author_name := _name;
    new.created_at := now(); new.updated_at := now(); new.edited_at := null; new.version := 1;
    if tg_table_name = 'forum_topics' then new.reply_count := 0; new.last_activity_at := now(); end if;
    if tg_table_name = 'space_posts' then
      new.recognised_name := '';
      if new.recognised_employee_id is not null then
        select e.full_name into new.recognised_name from public.employees e where e.tenant_id = new.tenant_id and e.id = new.recognised_employee_id and e.active;
        if new.recognised_name is null then raise exception 'SPACE_NO_COLLEAGUE' using errcode = 'P0001'; end if;
        if exists (select 1 from public.employees e where e.tenant_id = new.tenant_id and e.id = new.recognised_employee_id and e.user_id = (select auth.uid())) then
          raise exception 'SPACE_SELF_RECOGNITION' using errcode = 'P0001';
        end if;
      end if;
    end if;
    return new;
  end if;
  -- An edit changes the words only: never the business, the author, the kind, the thread or the dates.
  _row := to_jsonb(new); _old := to_jsonb(old);
  if new.tenant_id is distinct from old.tenant_id or new.id is distinct from old.id
     or (_row -> 'kind') is distinct from (_old -> 'kind') or (_row -> 'topic_id') is distinct from (_old -> 'topic_id')
     or (_row -> 'recognised_employee_id') is distinct from (_old -> 'recognised_employee_id') then
    raise exception 'SPACE_IMMUTABLE' using errcode = 'P0001';
  end if;
  new.author_user_id := old.author_user_id; new.author_name := old.author_name; new.created_at := old.created_at;
  if tg_table_name = 'space_posts' then new.recognised_name := old.recognised_name; end if;
  if tg_table_name = 'forum_topics' and pg_trigger_depth() < 2 then
    new.reply_count := old.reply_count; new.last_activity_at := old.last_activity_at;
  end if;
  _changed := (_row - array['updated_at', 'edited_at', 'version', 'reply_count', 'last_activity_at', 'search_text'])
           is distinct from (_old - array['updated_at', 'edited_at', 'version', 'reply_count', 'last_activity_at', 'search_text']);
  new.updated_at := now();
  if _changed then new.edited_at := now(); new.version := old.version + 1; else new.edited_at := old.edited_at; new.version := old.version; end if;
  return new;
end $$;
revoke all on function public.space_stamp() from public, anon, authenticated;

create trigger space_posts_stamp before insert or update on public.space_posts for each row execute function public.space_stamp();
create trigger space_events_stamp before insert or update on public.space_events for each row execute function public.space_stamp();
create trigger forum_topics_stamp before insert or update on public.forum_topics for each row execute function public.space_stamp();
create trigger forum_replies_stamp before insert or update on public.forum_replies for each row execute function public.space_stamp();

-- A discussion's reply count and latest activity follow its replies; nobody types them.
create function public.forum_reply_tally() returns trigger
language plpgsql security definer set search_path = public as $$
declare _tenant uuid := coalesce(new.tenant_id, old.tenant_id); _topic uuid := coalesce(new.topic_id, old.topic_id);
begin
  update public.forum_topics t set
    reply_count = (select count(*) from public.forum_replies r where r.tenant_id = _tenant and r.topic_id = _topic),
    last_activity_at = greatest(t.created_at, coalesce((select max(r.created_at) from public.forum_replies r where r.tenant_id = _tenant and r.topic_id = _topic), t.created_at))
  where t.tenant_id = _tenant and t.id = _topic;
  return null;
end $$;
revoke all on function public.forum_reply_tally() from public, anon, authenticated;
create trigger forum_replies_tally after insert or delete on public.forum_replies for each row execute function public.forum_reply_tally();

-- ============ 6. Access ============
revoke all on public.space_posts, public.space_events, public.forum_topics, public.forum_replies from public, anon, authenticated;
grant select, insert, update, delete on public.space_posts, public.space_events, public.forum_topics, public.forum_replies to authenticated;
grant all on public.space_posts, public.space_events, public.forum_topics, public.forum_replies to service_role;
alter table public.space_posts enable row level security;
alter table public.space_events enable row level security;
alter table public.forum_topics enable row level security;
alter table public.forum_replies enable row level security;

-- What a person may publish: the founder's note is the founder's alone; recognition is open to all staff;
-- news, achievements, project and community updates are for Owner/Admins and Resource Managers.
create function public.space_can_publish(_tenant uuid, _kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case _kind
    when 'founder_note' then public.space_founder(_tenant)
    when 'recognition' then public.is_active_member(_tenant)
    else public.is_tenant_manager(_tenant) end, false)
$$;
revoke all on function public.space_can_publish(uuid, text) from public, anon;
grant execute on function public.space_can_publish(uuid, text) to authenticated, service_role;

create policy "Staff read company updates" on public.space_posts for select to authenticated
  using (public.is_active_member(tenant_id));
create policy "Staff publish what their role allows" on public.space_posts for insert to authenticated
  with check (author_user_id = (select auth.uid()) and public.space_can_publish(tenant_id, kind));
create policy "Authors edit their own updates" on public.space_posts for update to authenticated
  using (public.space_can_publish(tenant_id, kind) and (kind not in ('recognition', 'founder_note') or author_user_id = (select auth.uid())))
  with check (public.space_can_publish(tenant_id, kind) and (kind not in ('recognition', 'founder_note') or author_user_id = (select auth.uid())));
create policy "Authors and managers remove updates" on public.space_posts for delete to authenticated
  using (case when kind = 'founder_note' then public.space_founder(tenant_id)
              when kind = 'recognition' then (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id)) or public.is_tenant_manager(tenant_id)
              else public.is_tenant_manager(tenant_id) end);

create policy "Staff read events" on public.space_events for select to authenticated
  using (public.is_active_member(tenant_id));
create policy "Managers add events" on public.space_events for insert to authenticated
  with check (author_user_id = (select auth.uid()) and public.is_tenant_manager(tenant_id));
create policy "Managers edit events" on public.space_events for update to authenticated
  using (public.is_tenant_manager(tenant_id)) with check (public.is_tenant_manager(tenant_id));
create policy "Managers remove events" on public.space_events for delete to authenticated
  using (public.is_tenant_manager(tenant_id));

create policy "Staff read discussions" on public.forum_topics for select to authenticated
  using (public.is_active_member(tenant_id));
create policy "Staff start discussions" on public.forum_topics for insert to authenticated
  with check (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy "Authors edit their own discussions" on public.forum_topics for update to authenticated
  using (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id))
  with check (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy "Authors and managers remove discussions" on public.forum_topics for delete to authenticated
  using ((author_user_id = (select auth.uid()) and public.is_active_member(tenant_id)) or public.is_tenant_manager(tenant_id));

create policy "Staff read replies" on public.forum_replies for select to authenticated
  using (public.is_active_member(tenant_id));
create policy "Staff reply" on public.forum_replies for insert to authenticated
  with check (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy "Authors edit their own replies" on public.forum_replies for update to authenticated
  using (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id))
  with check (author_user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy "Authors and managers remove replies" on public.forum_replies for delete to authenticated
  using ((author_user_id = (select auth.uid()) and public.is_active_member(tenant_id)) or public.is_tenant_manager(tenant_id));
