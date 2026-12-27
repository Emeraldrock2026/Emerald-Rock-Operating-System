-- My Diary storage (planned hours, private time blocks, first OS sign-in, team view) and Outlook connection storage: access and isolation.
-- Isolated made-up fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged, anon, service, or key, or key|method|seconds-ago for a session carrying a sign-in time) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
-- People: u owner, r resource manager, m employee-role line manager of w, w and w2 employees, x member with no person record, o owner of another business; w also works in the other business.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c301","t2":"00000000-0000-0000-0000-00000000c302",
  "u":"10000000-0000-0000-0000-00000000c301","w":"10000000-0000-0000-0000-00000000c303","w2":"10000000-0000-0000-0000-00000000c304",
  "r":"10000000-0000-0000-0000-00000000c305","m":"10000000-0000-0000-0000-00000000c306","x":"10000000-0000-0000-0000-00000000c308","o":"10000000-0000-0000-0000-00000000c307",
  "eo":"20000000-0000-0000-0000-00000000c301","ew":"20000000-0000-0000-0000-00000000c303","ew2":"20000000-0000-0000-0000-00000000c304",
  "er":"20000000-0000-0000-0000-00000000c305","em":"20000000-0000-0000-0000-00000000c306","ex":"20000000-0000-0000-0000-00000000c307","ewb":"20000000-0000-0000-0000-00000000c308",
  "d":"2027-03-01","d1":"2027-03-02","d2":"2027-03-03","d5":"2027-03-06","de":"2027-03-07"}';
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}'; who text; amr jsonb;
 specs text[] := array[
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','ZZ Diary acceptance','ZZ Diary','ZDA',true),('{t2}','ZZ Diary other','ZZ Other','ZDO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status) values('{t}','{u}','owner@zz-os.test','owner_admin','active'),('{t}','{w}','emp@zz-os.test','employee','active'),('{t}','{w2}','emp2@zz-os.test','employee','active'),('{t}','{r}','rm@zz-os.test','resource_manager','active'),('{t}','{m}','lm@zz-os.test','employee','active'),('{t}','{x}','x@zz-os.test','employee','active'),('{t2}','{o}','other@zz-os.test','owner_admin','active'),('{t2}','{w}','emp@zz-os.test','employee','active')$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','ZZ Owner','{u}'),('{ew}','{t}','ZZ Anna','{w}'),('{ew2}','{t}','ZZ Ben','{w2}'),('{er}','{t}','ZZ Planner','{r}'),('{em}','{t}','ZZ Manager','{m}'),('{ex}','{t2}','ZZ Other Owner','{o}'),('{ewb}','{t2}','ZZ Anna B','{w}')$q$,'ok'],
 ['owner assigns the line manager','u',$q$select set_line_manager('{t}','{ew}','{em}',false,false,null)$q$,'ok'],
 ['person sets where they are working','w',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place,detail) values('{t}','{ew}','{d}','client_office','ZZ Leeds')$q$,'rows=1'],
 ['a private diary note','w',$q$insert into diary_entries(tenant_id,employee_id,author_id,entry_date,title,body) values('{t}','{ew}','{w}','{d}','ZZ secret note','ZZ private words')$q$,'rows=1'],

 ['08:30 start with lunch 12:30-13:30 is saved','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d}',true,510,750,60)$q$,'rows=1'],
 ['07:00 start is allowed','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d1}',true,420,720,60)$q$,'rows=1'],
 ['09:00 start with a one-hour lunch (finish 18:00) is allowed','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d2}',true,540,750,60)$q$,'rows=1'],
 ['a start before 07:00 is refused','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d5}',true,390,720,60)$q$,'err:diary_day_plans_hours'],
 ['a start after 09:00 is refused','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d5}',true,570,750,60)$q$,'err:diary_day_plans_hours'],
 ['a start off the half hour is refused','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d5}',true,495,720,60)$q$,'err:diary_day_plans_hours'],
 ['a lunch shorter than an hour is refused','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d5}',true,480,720,30)$q$,'err:diary_day_plans_hours'],
 ['a finish after 18:00 is refused','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t}','{ew}','{d5}',true,540,750,90)$q$,'err:diary_day_plans_hours'],
 ['a working day without times is refused','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{d5}',true)$q$,'err:diary_day_plans_hours'],
 ['a non-working day is saved without times','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{d5}',false)$q$,'rows=1'],
 ['a non-working day cannot carry times','w',$q$update diary_day_plans set start_min=480 where day='{d5}'$q$,'err:diary_day_plans_hours'],
 ['one row per person per day','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{d}',false)$q$,'err:duplicate key'],
 ['a colleague cannot save hours for someone else','w2',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{de}',false)$q$,'err:row-level security'],
 ['an Owner/Admin cannot','u',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{de}',false)$q$,'err:row-level security'],
 ['the line manager cannot','m',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{de}',false)$q$,'err:row-level security'],
 ['another business owner cannot','o',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{de}',false)$q$,'err:row-level security'],
 ['a member with no person record cannot','x',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{de}',false)$q$,'err:row-level security'],
 ['signed-out visitors cannot write hours','anon',$q$insert into diary_day_plans(tenant_id,employee_id,day,working) values('{t}','{ew}','{de}',false)$q$,'err:permission denied'],
 ['signed-out visitors cannot read hours','anon',$q$select count(*) from diary_day_plans$q$,'err:permission denied'],
 ['the person reads their own hours','w',$q$select count(*) from diary_day_plans$q$,'n=4'],
 ['a colleague reads none','w2',$q$select count(*) from diary_day_plans$q$,'n=0'],
 ['the line manager reads none from the table','m',$q$select count(*) from diary_day_plans$q$,'n=0'],
 ['an Owner/Admin reads none from the table','u',$q$select count(*) from diary_day_plans$q$,'n=0'],
 ['a Resource Manager reads none from the table','r',$q$select count(*) from diary_day_plans$q$,'n=0'],
 ['another business owner reads none','o',$q$select count(*) from diary_day_plans$q$,'n=0'],
 ['an Owner/Admin edit changes nothing','u',$q$update diary_day_plans set start_min=420$q$,'rows=0'],
 ['a Resource Manager removal removes nothing','r',$q$delete from diary_day_plans$q$,'rows=0'],
 ['hours cannot be moved to another person','w',$q$update diary_day_plans set employee_id='{ew2}' where day='{d1}'$q$,'err:'],
 ['the same person keeps separate hours in another business','w',$q$insert into diary_day_plans(tenant_id,employee_id,day,working,start_min,lunch_start_min,lunch_minutes) values('{t2}','{ewb}','{d}',true,540,750,60)$q$,'rows=1'],

 ['a person adds a private block','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title,note) values('{t}','{ew}','{d}',540,630,'ZZ write report','ZZ block note')$q$,'rows=1'],
 ['the first slot, 07:00','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',420,450,'ZZ early')$q$,'rows=1'],
 ['the last slot, ending 18:00','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',1050,1080,'ZZ late')$q$,'rows=1'],
 ['before 07:00 is refused','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',390,420,'ZZ a')$q$,'err:diary_blocks_slots'],
 ['after 18:00 is refused','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',1080,1110,'ZZ a')$q$,'err:diary_blocks_slots'],
 ['off the half hour is refused','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',700,730,'ZZ a')$q$,'err:diary_blocks_slots'],
 ['an overlapping block is refused','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',600,660,'ZZ a')$q$,'err:DIARY_OVERLAP'],
 ['a block touching the end of another is fine','w',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d}',630,660,'ZZ next')$q$,'rows=1'],
 ['moving a block onto another is refused','w',$q$update diary_blocks set start_min=540, end_min=570 where title='ZZ next'$q$,'err:DIARY_OVERLAP'],
 ['moving a block to a free day and time works','w',$q$update diary_blocks set day='{d1}', start_min=600, end_min=690 where title='ZZ next'$q$,'rows=1'],
 ['a colleague cannot add to someone else''s diary','w2',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d2}',600,630,'ZZ a')$q$,'err:row-level security'],
 ['nor by naming them as author','w2',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title,author_id) values('{t}','{ew}','{d2}',600,630,'ZZ a','{w}')$q$,'err:row-level security'],
 ['an Owner/Admin cannot either','u',$q$insert into diary_blocks(tenant_id,employee_id,day,start_min,end_min,title) values('{t}','{ew}','{d2}',600,630,'ZZ a')$q$,'err:row-level security'],
 ['the author reads their own blocks','w',$q$select count(*) from diary_blocks$q$,'n=4'],
 ['a colleague reads no private blocks','w2',$q$select count(*) from diary_blocks$q$,'n=0'],
 ['the line manager reads no private blocks','m',$q$select count(*) from diary_blocks$q$,'n=0'],
 ['a Resource Manager reads no private blocks','r',$q$select count(*) from diary_blocks$q$,'n=0'],
 ['an Owner/Admin reads no private blocks','u',$q$select count(*) from diary_blocks$q$,'n=0'],
 ['another business owner reads no private blocks','o',$q$select count(*) from diary_blocks$q$,'n=0'],
 ['a member with no person record reads no private blocks','x',$q$select count(*) from diary_blocks$q$,'n=0'],
 ['signed-out visitors cannot read blocks','anon',$q$select count(*) from diary_blocks$q$,'err:permission denied'],
 ['an Owner/Admin edit changes nothing','u',$q$update diary_blocks set title='ZZ hack'$q$,'rows=0'],
 ['the line manager removal removes nothing','m',$q$delete from diary_blocks$q$,'rows=0'],
 ['the author removes a block','w',$q$delete from diary_blocks where title='ZZ late'$q$,'rows=1'],

 ['a session with no sign-in time records nothing','w2',$q$select record_os_sign_in()$q$,'n=0'],
 ['a refreshed session is not a sign-in','w2|token_refresh|30',$q$select record_os_sign_in()$q$,'n=0'],
 ['a sign-in older than two minutes is not backfilled','w2|password|600',$q$select record_os_sign_in()$q$,'n=0'],
 ['a sign-in time in the future is ignored','w2|password|-86400',$q$select record_os_sign_in()$q$,'n=0'],
 ['a member with no person record records nothing','x|password|60',$q$select record_os_sign_in()$q$,'n=0'],
 ['nothing was recorded so far','',$q$select count(*) from os_sign_ins$q$,'n=0'],
 ['a fresh sign-in is recorded once for each business the person works in','w|password|60',$q$select record_os_sign_in()$q$,'n=2'],
 ['under the UK date with the sign-in time itself','',$q$select count(*) from os_sign_ins where employee_id='{ew}' and day=(first_at at time zone 'Europe/London')::date and first_at=to_timestamp(extract(epoch from now())::bigint-60)$q$,'n=1'],
 ['asking again (a reload) changes nothing','w|password|60',$q$select record_os_sign_in()$q$,'n=0'],
 ['a later sign-in the same day does not replace the first','w|password|10',$q$select record_os_sign_in()$q$,'n=0'],
 ['the first time stands','',$q$select count(*) from os_sign_ins where employee_id='{ew}' and first_at=to_timestamp(extract(epoch from now())::bigint-60)$q$,'n=1'],
 ['signed-out visitors cannot ask','anon',$q$select record_os_sign_in()$q$,'err:permission denied'],
 ['a person cannot type a sign-in time','w',$q$insert into os_sign_ins(tenant_id,employee_id,day,first_at) values('{t}','{ew}','2027-01-01',now())$q$,'err:permission denied'],
 ['nor change one','w',$q$update os_sign_ins set first_at=now()$q$,'err:permission denied'],
 ['nor remove one','w',$q$delete from os_sign_ins$q$,'err:permission denied'],
 ['a person reads their own first sign-ins','w',$q$select count(*) from os_sign_ins$q$,'n=2'],
 ['a colleague reads none from the table','w2',$q$select count(*) from os_sign_ins$q$,'n=0'],
 ['the line manager reads none from the table','m',$q$select count(*) from os_sign_ins$q$,'n=0'],
 ['an Owner/Admin reads none from the table','u',$q$select count(*) from os_sign_ins$q$,'n=0'],

 ['an Owner/Admin sees every active person','u',$q$select jsonb_array_length(diary_team_days('{t}','{d}','{de}')->'people')$q$,'n=5'],
 ['and is told the scope is everyone','u',$q$select count(*) where diary_team_days('{t}','{d}','{de}')->>'scope'='all'$q$,'n=1'],
 ['a Resource Manager sees every active person','r',$q$select jsonb_array_length(diary_team_days('{t}','{d}','{de}')->'people')$q$,'n=5'],
 ['a line manager sees their direct report and themselves only','m',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'people') p where p->>'id' in ('{ew}','{em}')$q$,'n=2'],
 ['and nobody else','m',$q$select jsonb_array_length(diary_team_days('{t}','{d}','{de}')->'people')$q$,'n=2'],
 ['and is told the scope is their reports','m',$q$select count(*) where diary_team_days('{t}','{d}','{de}')->>'scope'='reports'$q$,'n=1'],
 ['the line manager sees place, start and lunch','m',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'days') x where x->>'e'='{ew}' and x->>'d'='{d}' and x->>'place'='client_office' and x->>'detail'='ZZ Leeds' and x->>'start'='510' and x->>'lunch_start'='750' and x->>'lunch_min'='60'$q$,'n=1'],
 ['a non-working day is shown as such','m',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'days') x where x->>'e'='{ew}' and x->>'d'='{d5}' and x->>'working'='false'$q$,'n=1'],
 ['the line manager sees the report''s first sign-in','m',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}',current_date-1,current_date+1)->'days') x where x->>'e'='{ew}' and (x->>'sign_in')::timestamptz=to_timestamp(extract(epoch from now())::bigint-60)$q$,'n=1'],
 ['an employee who manages nobody sees only themselves','w2',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'people') p where p->>'id'<>'{ew2}'$q$,'n=0'],
 ['and no day of anyone else, including sign-ins','w2',$q$select jsonb_array_length(diary_team_days('{t}','{d}','{de}')->'days')+jsonb_array_length(diary_team_days('{t}',current_date-1,current_date+1)->'days')$q$,'n=0'],
 ['scope self','w2',$q$select count(*) where diary_team_days('{t}','{d}','{de}')->>'scope'='self'$q$,'n=1'],
 ['the person sees their own days','w',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'days') x where x->>'e'='{ew}'$q$,'n=4'],
 ['the team view never carries private blocks, notes or titles','u',$q$select count(*) where (diary_team_days('{t}','{d}','{de}')::text || diary_team_days('{t}',current_date-1,current_date+1)::text) ~ '(ZZ write report|ZZ block note|ZZ secret note|ZZ private words|ZZ early|ZZ next)'$q$,'n=0'],
 ['only the agreed fields per day','u',$q$select count(*) from (select string_agg(distinct k,',' order by k) s from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'days') x, jsonb_object_keys(x) k) z where s='d,detail,e,lunch_min,lunch_start,place,sign_in,start,working'$q$,'n=1'],
 ['only id and name per person','u',$q$select count(*) from (select string_agg(distinct k,',' order by k) s from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'people') x, jsonb_object_keys(x) k) z where s='id,name'$q$,'n=1'],
 ['another business owner is refused','o',$q$select diary_team_days('{t}','{d}','{de}')$q$,'err:NOT_AUTHORISED'],
 ['a member with no person record sees nobody','x',$q$select jsonb_array_length(diary_team_days('{t}','{d}','{de}')->'people')$q$,'n=0'],
 ['signed-out visitors are refused','anon',$q$select diary_team_days('{t}','{d}','{de}')$q$,'err:permission denied'],
 ['more than nine weeks is refused','u',$q$select diary_team_days('{t}','2027-01-01','2027-06-01')$q$,'err:DIARY_RANGE'],
 ['eight weeks is allowed','u',$q$select count(*) where diary_team_days('{t}','2027-03-01','2027-04-25')->>'scope'='all'$q$,'n=1'],
 ['the other business sees only its own people','o',$q$select jsonb_array_length(diary_team_days('{t2}','{d}','{de}')->'people')$q$,'n=2'],
 ['and its own hours for the shared person, not the first business''s','o',$q$select count(*) from jsonb_array_elements(diary_team_days('{t2}','{d}','{de}')->'days') x where x->>'start'='540'$q$,'n=1'],
 ['and nothing else','o',$q$select jsonb_array_length(diary_team_days('{t2}','{d}','{de}')->'days')$q$,'n=1'],
 ['line manager link removed','',$q$delete from line_managers where tenant_id='{t}' and employee_id='{ew}'$q$,'rows=1'],
 ['a removed line manager loses the view at once','m',$q$select jsonb_array_length(diary_team_days('{t}','{d}','{de}')->'people')$q$,'n=1'],
 ['and sees none of the former report''s days','m',$q$select count(*) from jsonb_array_elements(diary_team_days('{t}','{d}','{de}')->'days') x where x->>'e'='{ew}'$q$,'n=0'],
 ['existing rule unchanged: private notes stay private','u',$q$select count(*) from diary_entries$q$,'n=0'],
 ['none of this is written to the history log','',$q$select count(*) from audit_log a where to_jsonb(a)::text ~ '(diary_day_plans|diary_blocks|os_sign_ins|ZZ write report|ZZ block note)'$q$,'n=0'],

 ['signed-in people cannot read Outlook connections','w',$q$select count(*) from app_user_connections$q$,'err:permission denied'],
 ['an Owner/Admin cannot read them','u',$q$select count(*) from app_user_connections$q$,'err:permission denied'],
 ['signed-out visitors cannot read them','anon',$q$select count(*) from app_user_connections$q$,'err:permission denied'],
 ['signed-in people cannot add one','w',$q$insert into app_user_connections(user_id,connector_id,tenant_id,connection_key_ciphertext) values('{w}','microsoft_outlook','{t}','ZZ-not-a-key')$q$,'err:permission denied'],
 ['signed-out visitors cannot add one','anon',$q$insert into app_user_connections(user_id,connector_id,tenant_id,connection_key_ciphertext) values('{w}','microsoft_outlook','{t}','ZZ-not-a-key')$q$,'err:permission denied'],
 ['the server stores one sealed handle for a person','service',$q$insert into app_user_connections(user_id,connector_id,tenant_id,connection_key_ciphertext) values('{w}','microsoft_outlook','{t}','ZZ-not-a-key')$q$,'rows=1'],
 ['a second handle for the same person and service is refused','service',$q$insert into app_user_connections(user_id,connector_id,tenant_id,connection_key_ciphertext) values('{w}','microsoft_outlook','{t2}','ZZ-not-a-key-2')$q$,'err:duplicate key'],
 ['a handle for a business that does not exist is refused','service',$q$insert into app_user_connections(user_id,connector_id,tenant_id,connection_key_ciphertext) values('{w2}','microsoft_outlook','00000000-0000-0000-0000-00000000c3ff','ZZ-not-a-key')$q$,'err:foreign key'],
 ['with a handle stored, signed-in people still cannot read, change or remove it','w',$q$update app_user_connections set tenant_id='{t2}'$q$,'err:permission denied'],
 ['nor remove it','w',$q$delete from app_user_connections$q$,'err:permission denied'],
 ['the handle is bound to the business where it was connected','service',$q$select count(*) from app_user_connections where user_id='{w}' and tenant_id='{t}'$q$,'n=1'],
 ['and is not usable from the other business','service',$q$select count(*) from app_user_connections where user_id='{w}' and tenant_id='{t2}'$q$,'n=0'],
 ['the server removes it on disconnect','service',$q$delete from app_user_connections where user_id='{w}' and connector_id='microsoft_outlook'$q$,'rows=1']
 ];
begin
 foreach spec slice 1 in array specs loop
  q := spec[3];
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   who := split_part(spec[2], '|', 1);
   if spec[2] = '' then perform set_config('request.jwt.claims','',true);
   elsif spec[2] = 'anon' then
    perform set_config('request.jwt.claims','{"role":"anon"}',true);
    execute 'set local role anon';
   elsif spec[2] = 'service' then
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    execute 'set local role service_role';
   else
    amr := case when spec[2] like '%|%' then jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', split_part(spec[2],'|',2), 'timestamp', extract(epoch from now())::bigint - split_part(spec[2],'|',3)::bigint))) else '{}'::jsonb end;
    perform set_config('request.jwt.claims',(jsonb_build_object('sub',ids->>who,'role','authenticated') || amr)::text,true);
    execute 'set local role authenticated';
   end if;
   if spec[4] like 'n=%' then
    execute q into n;
    if n = substr(spec[4],3)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (got ' || n || ')'); end if;
   else
    execute q; get diagnostics n = row_count;
    if spec[4] = 'ok' then passes := passes + 1;
    elsif spec[4] like 'rows=%' then
     if n = substr(spec[4],6)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (rows ' || n || ')'); end if;
    else fails := fails || (spec[1] || ' (was allowed)');
    end if;
   end if;
  exception when others then
   if spec[4] like 'err:%' and sqlerrm ilike '%' || substr(spec[4],5) || '%' then passes := passes + 1;
   else fails := fails || (spec[1] || ': ' || left(sqlerrm, 120)); end if;
  end;
 end loop;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
