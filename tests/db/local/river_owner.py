"""River owner-only controls, checked in private local PostgreSQL. No live connection or provider calls."""
import pathlib,sys,threading
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000d201','00000000-0000-0000-0000-00000000d202'
users={r:f'10000000-0000-0000-0000-00000000d2{i:02}' for i,r in enumerate(['owner','admin','manager','employee','other','suspended','invited','removed'],1)}
db=fresh('erc_river'); c=Checks(db)
must(db,f"""
insert into auth.users(id,email) values {','.join(f"('{v}','{r}@zz-river.test')" for r,v in users.items())};
insert into tenants(id,business_name,display_name,is_demo) values('{T}','River private','River private',true),('{T2}','River other','River other',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','programmes');
insert into tenant_memberships(tenant_id,user_id,email,role,status) values {','.join(f"('{T2 if r=='other' else T}','{v}','{r}@zz-river.test','{'owner_admin' if r in ['owner','admin','other'] else 'resource_manager' if r=='manager' else 'employee'}','{r if r in ['suspended','invited','removed'] else 'active'}')" for r,v in users.items())};
""")
c.check('old schema has no capability',users['owner'],f"select river_access('{T}')",'err:does not exist')
must(db,file=str(ROOT/'drizzle/migrations/0117_river_owner_controls.sql'),one=True)
for r in users:
 c.check(f'{r} denied before owner establishment',users[r],f"select river_access('{T}')->>'allowed'",'false')
 c.check(f'{r} cannot open unestablished Control Centre',users[r],f"select river_control_view('{T}')",'err:NOT_AUTHORISED')
# Privileged synthetic identity establishment, only in the private test DB, never in the shared backend.
must(db,f"update tenants set owner_user_id='{users['owner']}' where id='{T}'; update tenants set owner_user_id='{users['other']}' where id='{T2}'")
c.check('authenticated verified owner allowed',users['owner'],f"select (river_access('{T}')->>'owner')||'|'||(river_access('{T}')->>'allowed')",'true|true')
for r in ['admin','manager','employee','other','suspended','invited','removed']:
 c.check(f'{r} denied by default',users[r],f"select river_access('{T}')->>'allowed'",'false')
 c.check(f'{r} denied Control Centre',users[r],f"select river_control_view('{T}')",'err:NOT_AUTHORISED')
 c.check(f'{r} cannot grant themselves',users[r],f"select river_set_grant('{T}','{users[r]}',array['projects'],0)",'err:NOT_AUTHORISED')
c.check('anonymous cannot invoke access','anon',f"select river_access('{T}')",'err:permission denied')
c.check('admin cannot change verified ownership directly',users['admin'],f"update tenants set owner_user_id='{users['admin']}' where id='{T}'",'err:OWNER_PROTECTED')
c.check('owner cannot rebind ownership directly',users['owner'],f"update tenants set owner_user_id='{users['employee']}' where id='{T}'",'err:OWNER_PROTECTED')
c.check('owner Control Centre is genuinely off and usage unverified',users['owner'],f"select (river_control_view('{T}')->>'provider')||'|'||(river_control_view('{T}')->>'creditCeilingVerified')||'|'||(river_control_view('{T}')->'usage')::text",'off|false|null')
c.check('no budget guessed',users['owner'],f"select (river_control_view('{T}')->'settings'->'requested_credit_budget')::text",'null')
for scopes in ["array['payroll']","array['finance']","array['actions']","array['projects','integrity','payroll']","null","array[null]::text[]"]:
 c.check(f'sensitive/malformed scopes {scopes} refused',users['owner'],f"select river_set_grant('{T}','{users['employee']}',{scopes},0)",'err:RIVER_SCOPES')
for r in ['other','suspended','invited','removed','owner']:
 c.check(f'cannot grant {r}',users['owner'],f"select river_set_grant('{T}','{users[r]}',array['projects'],0)",'err:RIVER_TARGET')
c.check('owner grants employee projects only',users['owner'],f"select river_set_grant('{T}','{users['employee']}',array['projects'],0)",'ok')
c.check('employee allowed with projects scope only',users['employee'],f"select (river_access('{T}')->>'allowed')||'|'||(river_access('{T}')->'scopes')::text",'true|["projects"]')
c.check('grant cannot be written directly',users['employee'],f"update river_grants set scopes=array['projects','integrity'] where tenant_id='{T}' and user_id='{users['employee']}'",'err:permission denied')
c.check('employee reads only their own grant',users['employee'],'select count(*) from river_grants','1')
c.check('other admin cannot read it',users['admin'],'select count(*) from river_grants','0')
c.check('cross-tenant owner cannot read it',users['other'],'select count(*) from river_grants','0')
c.check('stale version refused',users['owner'],f"select river_set_grant('{T}','{users['employee']}',array['integrity'],0)",'err:STALE_RECORD')
c.check('null version refused',users['owner'],f"select river_set_grant('{T}','{users['employee']}',array['integrity'],null)",'err:STALE_RECORD')
c.check('owner extends scope',users['owner'],f"select river_set_grant('{T}','{users['employee']}',array['projects','integrity'],1)",'ok')
c.check('grant now includes integrity',users['employee'],f"select (river_access('{T}')->'scopes')::text",'["projects", "integrity"]')
c.check('owner revokes',users['owner'],f"select river_set_grant('{T}','{users['employee']}',array[]::text[],2)",'ok')
c.check('revocation is immediate on next read',users['employee'],f"select river_access('{T}')->>'allowed'",'false')
c.check('owner grants admin integrity only',users['owner'],f"select river_set_grant('{T}','{users['admin']}',array['integrity'],0)",'ok')
c.check('admin can use only the grant, not Control Centre',users['admin'],f"select (river_access('{T}')->>'allowed')||'|'||(river_access('{T}')->>'owner')",'true|false')
c.check('granted admin still cannot change controls',users['admin'],f"select river_set_settings('{T}',true,10,10000,500,1,0)",'err:NOT_AUTHORISED')
c.check('settings cannot be written directly',users['owner'],f"insert into river_settings(tenant_id,emergency_off) values('{T}',true)",'err:permission denied')
c.check('owner emergency disables',users['owner'],f"select river_set_settings('{T}',true,null,null,null,null,0)",'ok')
for r in ['owner','admin']:
 c.check(f'emergency disables {r}',users[r],f"select river_access('{T}')->>'allowed'",'false')
c.check('owner Control Centre survives emergency off',users['owner'],f"select (river_access('{T}')->>'owner')||'|'||(river_control_view('{T}')->'settings'->>'emergency_off')",'true|true')
c.check('stale settings refused',users['owner'],f"select river_set_settings('{T}',false,null,null,null,null,0)",'err:STALE_RECORD')
for bad in ['false,0,10000,500,1','false,10,100,500,1','false,10,10000,3000,1','false,10,10000,500,0','null,10,10000,500,1']:
 c.check(f'invalid controls {bad} refused',users['owner'],f"select river_set_settings('{T}',{bad},1)",'err:RIVER_CONTROLS')
c.check('owner stores explicitly fictional requested budget with bounds',users['owner'],f"select river_set_settings('{T}',false,10,10000,500,1,1)",'ok')
c.check('requested budget does not verify ceiling or usage',users['owner'],f"select (river_control_view('{T}')->>'creditCeilingVerified')||'|'||(river_control_view('{T}')->'usage')::text",'false|null')
c.check('non-owner settings hidden',users['admin'],'select count(*) from river_settings','0')
c.check('audit has only minimised actions and ids',users['owner'],"select string_agg(column_name,',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='river_control_events'",'id,tenant_id,actor_id,target_user_id,action,occurred_at')
c.check('owner sees real audit entries',users['owner'],f"select count(*) from river_control_events where tenant_id='{T}'",'6')
c.check('nonowner cannot read audit',users['admin'],'select count(*) from river_control_events','0')
c.check('nobody can fabricate audit rows',users['owner'],f"insert into river_control_events(tenant_id,actor_id,action) values('{T}','{users['owner']}','grant')",'err:permission denied')
# Revoking owner's membership closes everybody, including existing grants; no one becomes owner by succession.
must(db,f"update tenant_memberships set status='suspended' where tenant_id='{T}' and user_id='{users['owner']}'")
for r in ['owner','admin']:
 c.check(f'owner suspension closes {r}',users[r],f"select river_access('{T}')->>'allowed'",'false')
c.check('owner suspension closes Control Centre',users['owner'],f"select river_control_view('{T}')",'err:NOT_AUTHORISED')
must(db,file=str(ROOT/'docs/river/rollback/river_owner_controls_rollback.sql'),one=True)
c.check('rollback removes owner/control additions without membership changes','',"select count(*) from information_schema.columns where table_schema='public' and (table_name in ('river_grants','river_settings','river_control_events') or (table_name='tenants' and column_name='owner_user_id'))",'0')
c.check('rollback retains every original membership','',"select count(*) from tenant_memberships",'8')
c.check('rollback capability unavailable, not open to everyone',users['admin'],f"select river_access('{T}')",'err:does not exist')
c.done('River owner controls')
