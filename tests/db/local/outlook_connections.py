"""Outlook encrypted handle storage, private database only; no Microsoft calls."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and 'outlook_connections' not in f.name]
applied=sorted((ROOT/'drizzle/migrations').glob('*outlook_connections*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/diary/proposed/outlook_connections.sql'
db=fresh('erc_outlook_connections',*MIG); c=Checks(db)
T=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Outlook','ZZ Outlook','ZOL') returning id")
U='10000000-0000-0000-0000-0000008f0001'
must(db,file=str(ROOT/FEATURE),one=True)
c.check('server-only table enables RLS with no browser policy','',"select relrowsecurity::text||'|'||(select count(*) from pg_policy where polrelid='app_user_connections'::regclass) from pg_class where oid='app_user_connections'::regclass",'true|0')
for who in ('anon',U):
 for action in ('select * from app_user_connections',f"insert into app_user_connections(user_id,tenant_id,connector_id,connection_key_ciphertext) values('{U}','{T}','microsoft_outlook','synthetic ciphertext')","update app_user_connections set connection_key_ciphertext='bad'","delete from app_user_connections"):
  c.check('browser cannot read or write handles',who,action,'err:permission denied')
c.check('server stores a ciphertext bound to user and business','',f"set role service_role; insert into app_user_connections(user_id,tenant_id,connector_id,connection_key_ciphertext) values('{U}','{T}','microsoft_outlook','synthetic ciphertext'); select count(*) from app_user_connections",'1')
c.check('one handle per user and provider','',f"insert into app_user_connections(user_id,tenant_id,connector_id,connection_key_ciphertext) values('{U}','{T}','microsoft_outlook','second')",'err:duplicate key')
c.check('tenant must exist','',f"insert into app_user_connections(user_id,tenant_id,connector_id,connection_key_ciphertext) values('{U}','00000000-0000-0000-0000-000000000000','other','synthetic')",'err:foreign key')
must(db,file=str(ROOT/'docs/diary/rollback/outlook_connections_rollback.sql'),one=True)
c.check('rollback removes only new storage','',"select to_regclass('public.app_user_connections') is null",'t')
c.done('outlook connections')
