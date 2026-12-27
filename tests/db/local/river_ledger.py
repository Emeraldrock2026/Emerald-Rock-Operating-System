"""River spending ledger (PROPOSED docs/river/proposed/river_call_ledger.sql), checked in private local PostgreSQL.
Made-up identities and made-up limits only. No live connection, no provider call; the numbers are test values, not an approved budget."""
import pathlib,sys,threading
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
T,T2='00000000-0000-0000-0000-00000000d301','00000000-0000-0000-0000-00000000d302'
U={r:f'10000000-0000-0000-0000-00000000d3{i:02}' for i,r in enumerate(['owner','admin','grantee','employee','other'],1)}
db=fresh('erc_ledger','drizzle/migrations/0116_leave_policy_half_days.sql','drizzle/migrations/0117_river_owner_controls.sql'); c=Checks(db)
role=lambda r:'owner_admin' if r in('owner','admin','other') else 'employee'
must(db,f"""
insert into auth.users(id,email) values {','.join(f"('{v}','{r}@zz-ledger.test')" for r,v in U.items())};
insert into tenants(id,business_name,display_name,is_demo) values('{T}','Ledger private','Ledger private',true),('{T2}','Ledger other','Ledger other',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','programmes');
insert into tenant_memberships(tenant_id,user_id,email,role,status) values {','.join(f"('{T2 if r=='other' else T}','{v}','{r}@zz-ledger.test','{role(r)}','active')" for r,v in U.items())};
update tenants set owner_user_id='{U['owner']}' where id='{T}'; update tenants set owner_user_id='{U['other']}' where id='{T2}';
""")
c.check('before the ledger there is no reservation function',U['owner'],f"select river_reserve_call('{T}')",'err:does not exist')
must(db,file=str(ROOT/'docs/river/proposed/river_call_ledger.sql'),one=True)
O,G=U['owner'],U['grantee']
c.check('owner grants one person',O,f"select river_set_grant('{T}','{G}',array['projects'],0)",'ok')
c.check('no settings: reservation refused',O,f"select river_reserve_call('{T}')",'err:RIVER_CONTROLS_UNVERIFIED')
c.check('no settings: ceiling unverified',O,f"select river_call_controls('{T}')->>'creditCeilingVerified'",'false')
c.check('owner sets limits and a requested budget',O,f"select river_set_settings('{T}',false,5,20000,500,3,0)",'ok')
c.check('a requested budget alone verifies nothing',O,f"select river_call_controls('{T}')->>'creditCeilingVerified'",'false')
c.check('budget without confirmed ceiling: refused',O,f"select river_reserve_call('{T}')",'err:RIVER_CONTROLS_UNVERIFIED')
c.check('owner cannot write the verification directly',O,f"update river_settings set provider_limit_verified_at=now(),provider_limit_credits=3,max_credits_per_call=1 where tenant_id='{T}'",'err:permission denied')
c.check('admin cannot write the verification directly',U['admin'],f"update river_settings set provider_limit_verified_at=now() where tenant_id='{T}'",'err:permission denied')
c.check('nobody can insert a call row directly',O,f"insert into river_calls(tenant_id,user_id,month,charged_credits) values('{T}','{O}',current_date,0.01)",'err:permission denied')
# Privileged confirmation, as the separately approved activation step would do it. Ceiling below the budget must still refuse.
must(db,f"update river_settings set max_credits_per_call=1,provider_limit_credits=2,provider_limit_verified_at=now() where tenant_id='{T}'")
c.check('budget above the confirmed ceiling: refused',O,f"select river_reserve_call('{T}')",'err:RIVER_CONTROLS_UNVERIFIED')
c.check('budget above the confirmed ceiling: reported unverified',O,f"select river_call_controls('{T}')->>'creditCeilingVerified'",'false')
must(db,f"update river_settings set provider_limit_credits=3 where tenant_id='{T}'")
c.check('all controls confirmed',O,f"select river_call_controls('{T}')->>'creditCeilingVerified'",'true')
for r in ['admin','employee','other']:
 c.check(f'{r} cannot reserve',U[r],f"select river_reserve_call('{T}')",'err:NOT_AUTHORISED')
 c.check(f'{r} cannot read controls',U[r],f"select river_call_controls('{T}')",'err:NOT_AUTHORISED')
 c.check(f'{r} sees no usage rows',U[r],"select count(*) from river_calls",'0')
c.check('anonymous cannot reserve','anon',f"select river_reserve_call('{T}')",'err:permission denied')
c.check('other business has no controls: refused',U['other'],f"select river_reserve_call('{T2}')",'err:RIVER_CONTROLS_UNVERIFIED')
c.check('owner reserves call 1',O,f"select river_reserve_call('{T}') is not null",'t')
call=must(db,f"select id from river_calls where tenant_id='{T}' limit 1")
c.check('grantee cannot close the owner\'s call',G,f"select river_close_call('{call}','unsent',0,0)",'err:RIVER_CALL')
c.check('unknown outcome refused',O,f"select river_close_call('{call}','refund',0,0)",'err:RIVER_CALL')
c.check('owner closes it as unsent',O,f"select river_close_call('{call}','unsent',null,null)",'ok')
c.check('closing never releases the charge',O,f"select river_call_controls('{T}')->>'creditsChargedThisMonth'",'1')
c.check('a closed call cannot be closed again',O,f"select river_close_call('{call}','answered',1,1)",'err:RIVER_CALL')
c.check('grantee reserves call 2',G,f"select river_reserve_call('{T}') is not null",'t')
c.check('grantee cannot read the ledger',G,"select count(*) from river_calls",'0')
c.check('grantee gets the limits but no business usage figures',G,f"select (river_call_controls('{T}') ? 'requestLimit')::text||'|'||(river_call_controls('{T}') ? 'requestsThisMonth')::text||'|'||(river_call_controls('{T}') ? 'creditsChargedThisMonth')::text",'true|false|false')
c.check('owner reserves call 3 (budget now full)',O,f"select river_reserve_call('{T}') is not null",'t')
c.check('fourth call refused by budget, not by request count',O,f"select river_reserve_call('{T}')",'err:River budget')
c.check('charges never exceed the budget',O,f"select sum(charged_credits)<=3 from river_calls where tenant_id='{T}'",'t')
c.check('owner sees every call, identifiers only',O,f"select count(*)||'|'||(select string_agg(column_name,',' order by ordinal_position) from information_schema.columns where table_name='river_calls') from river_calls",'3|id,tenant_id,user_id,month,state,charged_credits,input_tokens,output_tokens,created_at,closed_at')
# Request-count limit: cheaper calls, low count.
must(db,f"update river_settings set max_credits_per_call=0.1,request_limit=4,requested_credit_budget=10,provider_limit_credits=10 where tenant_id='{T}'")
c.check('fourth call allowed under a lower worst case',O,f"select river_reserve_call('{T}') is not null",'t')
c.check('fifth refused by request count',O,f"select river_reserve_call('{T}')",'err:River request limit')
# A previous month's calls do not count; this month's do.
must(db,f"update river_calls set month=(month - interval '1 month')::date where tenant_id='{T}'")
c.check('new month starts from zero',O,f"select river_call_controls('{T}')->>'requestsThisMonth'",'0')
# Emergency off and revocation stop reservations immediately.
c.check('grantee can reserve in the new month',G,f"select river_reserve_call('{T}') is not null",'t')
c.check('owner revokes',O,f"select river_set_grant('{T}','{G}',array[]::text[],1)",'ok')
c.check('revoked grantee refused at once',G,f"select river_reserve_call('{T}')",'err:NOT_AUTHORISED')
v=must(db,f"select version from river_settings where tenant_id='{T}'")
c.check('owner switches emergency off',O,f"select river_set_settings('{T}',true,4,20000,500,10,{v})",'ok')
c.check('emergency off refuses the owner too',O,f"select river_reserve_call('{T}')",'err:NOT_AUTHORISED')
c.check('owner switches back on and widens the output bound',O,f"select river_set_settings('{T}',false,4,20000,900,10,{int(v)+1})",'ok')
c.check('changing a bound withdraws the verification',O,f"select river_call_controls('{T}')->>'creditCeilingVerified'",'false')
c.check('and reservations stop until it is redone',O,f"select river_reserve_call('{T}')",'err:RIVER_CONTROLS_UNVERIFIED')
must(db,f"update river_settings set provider_limit_verified_at=now(),max_credits_per_call=1,request_limit=100,requested_credit_budget=3,provider_limit_credits=3 where tenant_id='{T}'")
# Concurrency: 12 simultaneous reservations against room for exactly 2 more (0.1 already charged this month, budget 3, worst case 1).
out=[]
def go(u): out.append(c.run(u,f"select river_reserve_call('{T}')"))
th=[threading.Thread(target=go,args=(O,)) for _ in range(12)]
[t.start() for t in th];[t.join() for t in th]
won=sum(1 for o in out if not o.startswith('err:'));lost=sum(1 for o in out if 'RIVER_LIMIT_REACHED' in o)
c.check('12 simultaneous calls: exactly 2 reserved, 10 refused',O,f"select '{won}|{lost}'",'2|10')
c.check('budget still not exceeded after the race',O,f"select sum(charged_credits) from river_calls where tenant_id='{T}' and month=river_month()",'2.1')
must(db,file=str(ROOT/'docs/river/proposed/river_call_ledger_rollback.sql'),one=True)
c.check('after rollback reservations are gone (app fails closed)',O,f"select river_reserve_call('{T}')",'err:does not exist')
c.check('after rollback owner access and settings remain',O,f"select (river_access('{T}')->>'allowed')||'|'||(select request_limit from river_settings where tenant_id='{T}')",'true|100')
c.done('river_ledger')
