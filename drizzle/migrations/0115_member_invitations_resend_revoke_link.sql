-- Service-only: whether an email has a login and whether that login has ever been confirmed or used.
create or replace function public.auth_login_state(_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', u.id, 'accepted', (u.email_confirmed_at is not null or u.last_sign_in_at is not null))
  from auth.users u where lower(u.email) = lower(btrim(_email)) limit 1
$$;
revoke execute on function public.auth_login_state(text) from public, anon, authenticated;
grant execute on function public.auth_login_state(text) to service_role;

-- Invites a person and optionally links the invitation to an existing People profile.
-- _dry_run checks everything that can be checked before an email is sent and writes nothing.
create or replace function public.invite_member(_tenant uuid, _email text, _role public.tenant_role, _employee uuid, _dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(_email, '')));
  v_admin boolean := coalesce(public.is_tenant_admin(_tenant), false);
  v_user uuid;
  v_existing public.tenant_memberships;
  v_emp public.employees;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHORISED: sign in first' using errcode = 'P0001';
  end if;
  if not (v_admin or (coalesce(public.is_platform_admin(), false) and _role = 'owner_admin')) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can invite people' using errcode = 'P0001';
  end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'INVALID_EMAIL: enter a valid email address' using errcode = 'P0001';
  end if;
  select id into v_user from auth.users where lower(email) = v_email limit 1;

  if _employee is not null then
    if not v_admin then
      raise exception 'NOT_AUTHORISED: only an Owner/Admin of this business can link a profile' using errcode = 'P0001';
    end if;
    select * into v_emp from public.employees e where e.tenant_id = _tenant and e.id = _employee;
    if not found then
      raise exception 'PROFILE_NOT_FOUND: that person is not in this business' using errcode = 'P0001';
    end if;
    if v_emp.user_id is not null and (v_user is null or v_emp.user_id <> v_user) then
      raise exception 'PROFILE_LINKED: that profile is already linked to another sign-in' using errcode = 'P0001';
    end if;
    if v_user is not null and exists (select 1 from public.employees e where e.tenant_id = _tenant and e.user_id = v_user and e.id <> _employee) then
      raise exception 'LOGIN_LINKED: that email is already linked to another profile in this business' using errcode = 'P0001';
    end if;
  end if;

  if v_user is not null then
    select * into v_existing from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = v_user;
    if found and v_existing.status = 'invited' then
      raise exception 'ALREADY_INVITED: that person already has a pending invitation; send it again from Users' using errcode = 'P0001';
    elsif found and v_existing.status <> 'removed' then
      raise exception 'ALREADY_MEMBER: that person already has access to this business' using errcode = 'P0001';
    end if;
  end if;

  if coalesce(_dry_run, false) then
    return jsonb_build_object('checked', true, 'has_login', v_user is not null);
  end if;
  if v_user is null then
    raise exception 'NO_ACCOUNT: no login exists for that email yet' using errcode = 'P0001';
  end if;

  if v_existing.id is not null then
    update public.tenant_memberships
      set role = _role, status = 'invited', commercial_access = false,
          invited_by = auth.uid(), invited_at = now(), activated_at = null
      where tenant_id = _tenant and id = v_existing.id
      returning id into v_id;
  else
    insert into public.tenant_memberships (tenant_id, user_id, email, role, status, invited_by)
    values (_tenant, v_user, v_email, _role, 'invited', auth.uid())
    returning id into v_id;
  end if;

  if _employee is not null and v_emp.user_id is null then
    update public.employees set user_id = v_user where tenant_id = _tenant and id = _employee;
  end if;
  return jsonb_build_object('membership_id', v_id, 'employee_id', _employee);
end $$;
revoke execute on function public.invite_member(uuid, text, public.tenant_role, uuid, boolean) from public, anon;
grant execute on function public.invite_member(uuid, text, public.tenant_role, uuid, boolean) to authenticated, service_role;

-- Shared check for acting on one membership of one business.
create or replace function public.member_for_admin(_tenant uuid, _membership uuid)
returns public.tenant_memberships language plpgsql stable security definer set search_path = public as $$
declare v public.tenant_memberships;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHORISED: sign in first' using errcode = 'P0001';
  end if;
  select * into v from public.tenant_memberships m where m.tenant_id = _tenant and m.id = _membership;
  if not coalesce(public.is_tenant_admin(_tenant), false)
     and not (found and coalesce(public.is_platform_admin(), false) and v.role = 'owner_admin') then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can manage invitations' using errcode = 'P0001';
  end if;
  if v.id is null then
    raise exception 'MEMBER_NOT_FOUND: that person is not in this business' using errcode = 'P0001';
  end if;
  return v;
end $$;
revoke execute on function public.member_for_admin(uuid, uuid) from public, anon, authenticated;

-- Records that a pending invitation is being sent again and returns the address to send it to.
create or replace function public.resend_member_invitation(_tenant uuid, _membership uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v public.tenant_memberships;
begin
  v := public.member_for_admin(_tenant, _membership);
  if v.status <> 'invited' then
    raise exception 'INVITE_NOT_PENDING: only a pending invitation can be sent again' using errcode = 'P0001';
  end if;
  update public.tenant_memberships set invited_at = now(), invited_by = auth.uid()
    where tenant_id = _tenant and id = _membership;
  return v.email;
end $$;
revoke execute on function public.resend_member_invitation(uuid, uuid) from public, anon;
grant execute on function public.resend_member_invitation(uuid, uuid) to authenticated, service_role;

-- Withdraws a pending invitation. People who already accepted are suspended or removed from Users instead.
create or replace function public.revoke_member_invitation(_tenant uuid, _membership uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.tenant_memberships;
begin
  v := public.member_for_admin(_tenant, _membership);
  if v.status <> 'invited' then
    raise exception 'INVITE_NOT_PENDING: only a pending invitation can be withdrawn' using errcode = 'P0001';
  end if;
  update public.tenant_memberships set status = 'removed'
    where tenant_id = _tenant and id = _membership;
end $$;
revoke execute on function public.revoke_member_invitation(uuid, uuid) from public, anon;
grant execute on function public.revoke_member_invitation(uuid, uuid) to authenticated, service_role;

-- The address a password reset may be sent to: a current member of the caller's own business only.
create or replace function public.member_reset_target(_tenant uuid, _membership uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare v public.tenant_memberships;
begin
  if not coalesce(public.is_tenant_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can send a password reset' using errcode = 'P0001';
  end if;
  v := public.member_for_admin(_tenant, _membership);
  if v.status not in ('active', 'invited') then
    raise exception 'MEMBER_INACTIVE: reactivate or invite this person first' using errcode = 'P0001';
  end if;
  return v.email;
end $$;
revoke execute on function public.member_reset_target(uuid, uuid) from public, anon;
grant execute on function public.member_reset_target(uuid, uuid) to authenticated, service_role;