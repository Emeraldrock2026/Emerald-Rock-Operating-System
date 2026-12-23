-- Invitations, pending/accepted status, resend, withdrawal, profile linking and who can read HR and pay data (migration 0115).
-- A made-up starter ("Megan") is added with an onboarding plan, invited, accepts, and is then checked against everything she must not see.
-- Made-up fixtures only (exact ...ea0x ids, .test addresses); no email is sent: the database never sends one. The final RESULT exception,
-- or any earlier failure, rolls everything back, helpers and made-up sign-ins included. Every change names an exact made-up record and
-- business; counts are limited to the two made-up businesses; the run stops before its first write if a made-up id is already in use.
create function pg_temp.act(_u uuid) returns void language plpgsql as $$
begin execute 'reset role'; if _u is null then perform set_config('request.jwt.claims','',true); else perform set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true); execute 'set local role authenticated'; end if; end $$;
create function pg_temp.refused(_what text, _sql text, _like text) returns text language plpgsql as $$
begin execute _sql; return _what||': was allowed;'; exception when others then if sqlerrm like _like then return ''; else return _what||': '||sqlerrm||';'; end if; end $$;
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000ea01'; t2 uuid:='00000000-0000-0000-0000-00000000ea02';
 u uuid:='10000000-0000-0000-0000-00000000ea01'; mg uuid:='10000000-0000-0000-0000-00000000ea02'; em uuid:='10000000-0000-0000-0000-00000000ea03'; o uuid:='10000000-0000-0000-0000-00000000ea04';
 megan uuid:='10000000-0000-0000-0000-00000000ea05'; dora uuid:='10000000-0000-0000-0000-00000000ea06'; ex uuid:='10000000-0000-0000-0000-00000000ea07';
 eu uuid:='20000000-0000-0000-0000-00000000ea01'; ee uuid:='20000000-0000-0000-0000-00000000ea03'; eo2 uuid:='20000000-0000-0000-0000-00000000ea04';
 tq text:=quote_literal('00000000-0000-0000-0000-00000000ea01');
 j jsonb; oid2 uuid; em_megan uuid; mid uuid; did uuid; x text; n int; stamp timestamptz; passes int:=0; fails text:='';
begin
 perform pg_temp.act(null);
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(u,mg,em,o,megan,dora,ex)) or exists(select 1 from employees where id in(eu,ee,eo2))
    or exists(select 1 from auth.users a where a.id in(megan,dora,ex) or lower(a.email) in('megan@invite-check.test','dora@invite-check.test','existing@invite-check.test')) then
   raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Invitation SQL acceptance','Inv SQL','IVA',true),(t2,'Invitation SQL other','Inv other','IVO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values(t,u,'owner@iva.test','owner_admin','active',true),(t,mg,'manager@iva.test','resource_manager','active',true),(t,em,'employee@iva.test','employee','active',false),(t2,o,'owner@ivo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eu,t,'Olive Owner',u),(ee,t,'Eli Employee',em),(eo2,t2,'Other Person',null);
 -- Made-up sign-ins, as the sign-in service would hold them: Megan and Dora have never accepted, the third has a working sign-in.
 insert into auth.users(id,email) values(megan,'megan@invite-check.test'),(dora,'dora@invite-check.test');
 insert into auth.users(id,email,email_confirmed_at) values(ex,'existing@invite-check.test',now());
 insert into employee_private_profiles(tenant_id,employee_id,personal_phone,emergency_name) values(t,eu,'07000 000000','A Person');
 select id into oid2 from tenant_memberships where tenant_id=t2 and user_id=o;
 perform pg_temp.act(u);
 perform set_employee_rate(t,eu,'2026-01-01',60000,6000,3000,1000,1400,100,'Opening');
 -- The starter is added with an onboarding plan, before any sign-in exists.
 j:=add_employee_with_onboarding(t,'Megan Starter','Planner','megan@invite-check.test',current_date+7,true,array[4,8,12],'30000000-0000-0000-0000-00000000ea01');
 em_megan:=(j->>'employee_id')::uuid;
 if em_megan is not null and (select user_id is null from employees where tenant_id=t and id=em_megan) then passes:=passes+1; else fails:=fails||'starter not added without a sign-in;'; end if;

 -- Who may invite: Owner/Admins of that business only.
 perform pg_temp.act(mg); x:=pg_temp.refused('manager invites','select invite_member('||tq||',''megan@invite-check.test'',''employee'',null,true)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager invites a director','select invite_member('||tq||',''dora@invite-check.test'',''owner_admin'',null,false)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(em); x:=pg_temp.refused('employee invites','select invite_member('||tq||',''megan@invite-check.test'',''employee'',null,false)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(o);  x:=pg_temp.refused('other business invites','select invite_member('||tq||',''megan@invite-check.test'',''employee'',null,false)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null); perform set_config('request.jwt.claims','',true); execute 'set local role anon';
 x:=pg_temp.refused('signed-out visitor invites','select invite_member('||tq||',''megan@invite-check.test'',''employee'',null,false)','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 x:=pg_temp.refused('app reads sign-in state','select auth_login_state(''megan@invite-check.test'')','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('app calls the internal member check','select member_for_admin('||tq||','||tq||')','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- Profile linking is checked before anything is written or sent.
 x:=pg_temp.refused('profile of another business','select invite_member('||tq||',''megan@invite-check.test'',''employee'','||quote_literal(eo2)||',true)','PROFILE_NOT_FOUND%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('profile linked to someone else','select invite_member('||tq||',''megan@invite-check.test'',''employee'','||quote_literal(ee)||',true)','PROFILE_LINKED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('bad address','select invite_member('||tq||',''not-an-address'',''employee'',null,true)','INVALID_EMAIL%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 j:=invite_member(t,'megan@invite-check.test','employee',em_megan,true);
 if (j->>'checked')::boolean and (select count(*) from tenant_memberships where tenant_id=t and user_id=megan)=0 and (select user_id is null from employees where tenant_id=t and id=em_megan) then passes:=passes+1; else fails:=fails||'the pre-send check wrote something;'; end if;

 -- Invited: pending, linked to the profile, and no access until accepted.
 j:=invite_member(t,' Megan@Invite-Check.test ','employee',em_megan,false); mid:=(j->>'membership_id')::uuid;
 if (select status='invited' and role='employee' and not commercial_access and activated_at is null and invited_by=u from tenant_memberships where tenant_id=t and id=mid) and (select user_id=megan from employees where tenant_id=t and id=em_megan) then passes:=passes+1; else fails:=fails||'invitation not pending and linked;'; end if;
 x:=pg_temp.refused('second invitation','select invite_member('||tq||',''megan@invite-check.test'',''employee'',null,false)','ALREADY_INVITED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('same sign-in on a second profile','select invite_member('||tq||',''existing@invite-check.test'',''employee'','||quote_literal(em_megan)||',true)','PROFILE_LINKED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(megan);
 if (select count(*) from employees where tenant_id in(t,t2))+(select count(*) from projects where tenant_id in(t,t2))+(select count(*) from employee_rates where tenant_id in(t,t2))+(select count(*) from employee_private_profiles where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'a pending invitation could read records;'; end if;
 x:=pg_temp.refused('pending person opens onboarding','select employee_onboarding('||tq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- Send again and password reset: Owner/Admins of that business only.
 perform pg_temp.act(mg); x:=pg_temp.refused('manager resends','select resend_member_invitation('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager asks for a reset','select member_reset_target('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager withdraws','select revoke_member_invitation('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(o);  x:=pg_temp.refused('other business resends','select resend_member_invitation('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('other business asks for a reset','select member_reset_target('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('other business withdraws','select revoke_member_invitation('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(em); x:=pg_temp.refused('employee asks for a reset','select member_reset_target('||tq||','||quote_literal(mid)||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 select invited_at into stamp from tenant_memberships where tenant_id=t and id=mid;
 if resend_member_invitation(t,mid)='megan@invite-check.test' and (select status='invited' and invited_at>=stamp from tenant_memberships where tenant_id=t and id=mid) then passes:=passes+1; else fails:=fails||'resend did not keep the invitation pending;'; end if;
 if member_reset_target(t,mid)='megan@invite-check.test' then passes:=passes+1; else fails:=fails||'owner could not target a reset;'; end if;
 x:=pg_temp.refused('reset for a person of another business','select member_reset_target('||tq||','||quote_literal(oid2)||')','MEMBER_NOT_FOUND%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- Megan accepts: active, her own record and starter tasks only.
 perform pg_temp.act(megan); n:=activate_my_memberships();
 if n=1 and (select status='active' and activated_at is not null from tenant_memberships where tenant_id=t and id=mid) then passes:=passes+1; else fails:=fails||'acceptance did not activate;'; end if;
 if (select count(*) from employees where tenant_id in(t,t2))=1 and (select count(*) from tenant_memberships where tenant_id in(t,t2))=1 then passes:=passes+1; else fails:=fails||'employee sees other people or memberships;'; end if;
 if (select count(*) from employee_rates where tenant_id in(t,t2))+(select count(*) from employee_private_profiles where tenant_id in(t,t2))+(select count(*) from projects where tenant_id in(t,t2))+(select count(*) from audit_log where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'employee reads pay, private details, unassigned projects or history;'; end if;
 j:=employee_onboarding(t);
 if j->>'role'='none' and jsonb_array_length(j->'plans')=0 and jsonb_array_length(j->'mine'->'tasks')>0 and not exists(select 1 from jsonb_array_elements(j->'mine'->'tasks') k where k->>'owner'<>'starter') and not (j->'mine') ? 'decisions' then passes:=passes+1; else fails:=fails||'starter does not see only her own starter tasks: '||left(j::text,200)||';'; end if;
 update tenant_memberships set role='owner_admin', commercial_access=true where tenant_id=t and id=mid;
 if (select role='employee' and not commercial_access from tenant_memberships where tenant_id=t and id=mid) then passes:=passes+1; else fails:=fails||'employee raised her own role;'; end if;
 x:=pg_temp.refused('employee invites a director','select invite_member('||tq||',''dora@invite-check.test'',''owner_admin'',null,false)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('employee sets a pay rate','select set_employee_rate('||tq||','||quote_literal(em_megan)||',''2026-02-01'',1,1,1,1,1400,1,''x'')','%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 x:=pg_temp.refused('resend after acceptance','select resend_member_invitation('||tq||','||quote_literal(mid)||')','INVITE_NOT_PENDING%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('withdraw after acceptance','select revoke_member_invitation('||tq||','||quote_literal(mid)||')','INVITE_NOT_PENDING%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- A director is invited, the invitation is withdrawn, and a withdrawn invitation gives nothing.
 j:=invite_member(t,'dora@invite-check.test','owner_admin',null,false); did:=(j->>'membership_id')::uuid;
 perform revoke_member_invitation(t,did);
 if (select status='removed' from tenant_memberships where tenant_id=t and id=did) then passes:=passes+1; else fails:=fails||'withdrawal not recorded;'; end if;
 perform pg_temp.act(dora); n:=activate_my_memberships();
 if n=0 and (select count(*) from employees where tenant_id in(t,t2))+(select count(*) from employee_rates where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'a withdrawn invitation still gave access;'; end if;
 x:=pg_temp.refused('withdrawn director invites','select invite_member('||tq||',''existing@invite-check.test'',''employee'',null,false)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- Invited again and accepted: a director, with pay data, in her own business only.
 perform pg_temp.act(u); j:=invite_member(t,'dora@invite-check.test','owner_admin',null,false);
 if (j->>'membership_id')::uuid=did and (select status='invited' from tenant_memberships where tenant_id=t and id=did) then passes:=passes+1; else fails:=fails||'withdrawn invitation could not be sent afresh;'; end if;
 perform pg_temp.act(dora); n:=activate_my_memberships();
 if n=1 and (select count(*) from employee_rates where tenant_id=t)=1 and (select count(*) from employees where tenant_id=t)=3 and (select count(*) from employees where tenant_id=t2)=0 then passes:=passes+1; else fails:=fails||'accepted director does not have director access in her business only;'; end if;

 -- Managers, employees and other businesses: no pay rates, no private details, no membership list.
 perform pg_temp.act(mg);
 if (select count(*) from employee_rates where tenant_id in(t,t2))+(select count(*) from employee_private_profiles where tenant_id in(t,t2))=0 and (select count(*) from tenant_memberships where tenant_id in(t,t2))=1 then passes:=passes+1; else fails:=fails||'manager reads pay, private details or the membership list;'; end if;
 j:=employee_onboarding(t); if j->>'role'='none' and jsonb_array_length(j->'plans')=0 then passes:=passes+1; else fails:=fails||'manager who is not her line manager sees the starter plan;'; end if;
 perform pg_temp.act(em);
 if (select count(*) from employee_rates where tenant_id in(t,t2))+(select count(*) from employee_private_profiles where tenant_id in(t,t2))=0 and (select count(*) from employees where tenant_id in(t,t2))=1 and (select count(*) from tenant_memberships where tenant_id in(t,t2))=1 then passes:=passes+1; else fails:=fails||'employee reads pay, private details or other people;'; end if;
 perform pg_temp.act(o);
 if (select count(*) from employees where tenant_id=t)+(select count(*) from tenant_memberships where tenant_id=t)+(select count(*) from employee_rates where tenant_id=t)+(select count(*) from employee_private_profiles where tenant_id=t)=0 then passes:=passes+1; else fails:=fails||'other business reads people, memberships, pay or private details;'; end if;
 x:=pg_temp.refused('other business opens onboarding','select employee_onboarding('||tq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null); perform set_config('request.jwt.claims','',true); execute 'set local role anon';
 if (select count(*) from employees where tenant_id in(t,t2))+(select count(*) from tenant_memberships where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'signed-out visitor reads people or memberships;'; end if;
 x:=pg_temp.refused('signed-out visitor reads pay','select count(*) from employee_rates where tenant_id='||tq,'permission denied%');
 if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null);
 -- Membership changes are in the history; pay and private details are not.
 if (select count(*) from audit_log where tenant_id=t and record_id in(mid::text,did::text))>=4 then passes:=passes+1; else fails:=fails||'invitation history missing;'; end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
