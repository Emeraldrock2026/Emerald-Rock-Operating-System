-- Diary whereabouts, flags to a line manager and training reminders: storage, access and tenant isolation (migration 0092).
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
-- People: u owner, r resource manager, m employee-role line manager (no team rights), w and w2 employees, x member with no person record, o owner of another business.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c201","t2":"00000000-0000-0000-0000-00000000c202",
  "u":"10000000-0000-0000-0000-00000000c201","w":"10000000-0000-0000-0000-00000000c203","w2":"10000000-0000-0000-0000-00000000c204",
  "r":"10000000-0000-0000-0000-00000000c205","m":"10000000-0000-0000-0000-00000000c206","x":"10000000-0000-0000-0000-00000000c208","o":"10000000-0000-0000-0000-00000000c207",
  "eo":"20000000-0000-0000-0000-00000000c201","ew":"20000000-0000-0000-0000-00000000c203","ew2":"20000000-0000-0000-0000-00000000c204",
  "er":"20000000-0000-0000-0000-00000000c205","em":"20000000-0000-0000-0000-00000000c206","ex":"20000000-0000-0000-0000-00000000c207",
  "q1":"70000000-0000-0000-0000-00000000c201","q2":"70000000-0000-0000-0000-00000000c202","q3":"70000000-0000-0000-0000-00000000c203","q4":"70000000-0000-0000-0000-00000000c204","q5":"70000000-0000-0000-0000-00000000c205","q6":"70000000-0000-0000-0000-00000000c206"}';
 m date := current_date;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Diary SQL acceptance','Diary SQL','DSQ',true),('{t2}','Diary SQL other','Diary other','DSO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@dsq.test','owner_admin','active',true),('{t}','{w}','emp@dsq.test','employee','active',false),('{t}','{w2}','emp2@dsq.test','employee','active',false),('{t}','{r}','rm@dsq.test','resource_manager','active',false),('{t}','{m}','lm@dsq.test','employee','active',false),('{t}','{x}','nolink@dsq.test','employee','active',false),('{t2}','{o}','owner@dso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Flag Owner','{u}'),('{ew}','{t}','Flag Employee','{w}'),('{ew2}','{t}','Flag Employee Two','{w2}'),('{er}','{t}','Flag Planner','{r}'),('{em}','{t}','Flag Manager','{m}'),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['person sets where they are working','w',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d0}','on_site')$q$,'rows=1'],
 ['person changes it','w',$q$update diary_whereabouts set place='remote', detail='Home' where tenant_id='{t}' and employee_id='{ew}' and day='{d0}'$q$,'rows=1'],
 ['the change is stored','',$q$select count(*) from diary_whereabouts where employee_id='{ew}' and day='{d0}' and place='remote' and version=2$q$,'n=1'],
 ['one choice per day','w',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d0}','office')$q$,'err:duplicate key'],
 ['an invented place is refused','w',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d1}','pub')$q$,'err:check constraint'],
 ['a long detail is refused','w',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place,detail) values('{t}','{ew}','{d1}','other',repeat('x',81))$q$,'err:check constraint'],
 ['person cannot set a colleagues','w',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew2}','{d0}','office')$q$,'err:row-level security'],
 ['resource manager cannot set someone elses','r',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d1}','office')$q$,'err:row-level security'],
 ['owner cannot set someone elses','u',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d1}','office')$q$,'err:row-level security'],
 ['member with no person record cannot set any','x',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d1}','office')$q$,'err:row-level security'],
 ['other business owner cannot set here','o',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d1}','office')$q$,'err:row-level security'],
 ['nor file one of our people under their business','o',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t2}','{ew}','{d1}','office')$q$,'err:row-level security'],
 ['signed-out caller cannot write','anon',$q$insert into diary_whereabouts(tenant_id,employee_id,day,place) values('{t}','{ew}','{d1}','office')$q$,'err:permission denied'],
 ['signed-out caller cannot read','anon',$q$select count(*) from diary_whereabouts$q$,'err:permission denied'],
 ['person reads their own','w',$q$select count(*) from diary_whereabouts$q$,'n=1'],
 ['resource manager reads the teams','r',$q$select count(*) from diary_whereabouts where employee_id='{ew}'$q$,'n=1'],
 ['owner reads the teams','u',$q$select count(*) from diary_whereabouts where employee_id='{ew}'$q$,'n=1'],
 ['a colleague reads nothing','w2',$q$select count(*) from diary_whereabouts$q$,'n=0'],
 ['an employee-role line manager reads nothing','m',$q$select count(*) from diary_whereabouts$q$,'n=0'],
 ['member with no person record reads nothing','x',$q$select count(*) from diary_whereabouts$q$,'n=0'],
 ['other business owner reads nothing','o',$q$select count(*) from diary_whereabouts$q$,'n=0'],
 ['resource manager cannot change it','r',$q$update diary_whereabouts set place='office' where employee_id='{ew}'$q$,'rows=0'],
 ['resource manager cannot clear it','r',$q$delete from diary_whereabouts where employee_id='{ew}'$q$,'rows=0'],
 ['person cannot move it to a colleague','w',$q$update diary_whereabouts set employee_id='{ew2}' where employee_id='{ew}'$q$,'err:row-level security'],
 ['person clears it','w',$q$delete from diary_whereabouts where employee_id='{ew}' and day='{d0}'$q$,'rows=1'],
 ['no line manager: flag refused','w',$q$select raise_manager_flag('{t}','{d0}','Site access problem','{q1}')$q$,'err:FLAG_NO_MANAGER'],
 ['nothing was stored','',$q$select count(*) from manager_flags where tenant_id='{t}'$q$,'n=0'],
 ['owner assigns the line manager','u',$q$select set_line_manager('{t}','{ew}','{em}',false,false,null)$q$,'ok'],
 ['flag raised to the line manager','w',$q$select raise_manager_flag('{t}','{d0}','  Site access problem  ','{q1}')$q$,'ok'],
 ['stored once, trimmed, open, addressed to the manager','',$q$select count(*) from manager_flags where tenant_id='{t}' and employee_id='{ew}' and manager_employee_id='{em}' and message='Site access problem' and status='open'$q$,'n=1'],
 ['a retried send is not stored twice','w',$q$select raise_manager_flag('{t}','{d0}','Site access problem','{q1}')$q$,'ok'],
 ['still one flag','',$q$select count(*) from manager_flags where tenant_id='{t}'$q$,'n=1'],
 ['another person cannot reuse the request','w2',$q$select raise_manager_flag('{t}','{d0}','Mine','{q1}')$q$,'err:FLAG_'],
 ['empty message refused','w',$q$select raise_manager_flag('{t}','{d0}','   ','{q2}')$q$,'err:FLAG_INVALID'],
 ['long message refused','w',$q$select raise_manager_flag('{t}','{d0}',repeat('x',501),'{q2}')$q$,'err:FLAG_INVALID'],
 ['far-off date refused','w',$q$select raise_manager_flag('{t}','{far}','Later','{q2}')$q$,'err:FLAG_INVALID'],
 ['member with no person record cannot flag','x',$q$select raise_manager_flag('{t}','{d0}','Hello','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot flag here','o',$q$select raise_manager_flag('{t}','{d0}','Hello','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller cannot flag','anon',$q$select raise_manager_flag('{t}','{d0}','Hello','{q2}')$q$,'err:permission denied'],
 ['raiser cannot read the table directly','w',$q$select count(*) from manager_flags$q$,'err:permission denied'],
 ['manager cannot read the table directly','m',$q$select count(*) from manager_flags$q$,'err:permission denied'],
 ['owner cannot read the table directly','u',$q$select count(*) from manager_flags$q$,'err:permission denied'],
 ['nobody can insert directly','w',$q$insert into manager_flags(tenant_id,employee_id,manager_employee_id,flag_date,message,raised_by,request_id) values('{t}','{ew}','{em}','{d0}','x','{w}','{q6}')$q$,'err:permission denied'],
 ['nobody can edit directly','m',$q$update manager_flags set status='resolved', resolved_at=now()$q$,'err:permission denied'],
 ['the line manager receives it, with who and what','m',$q$select count(*) from jsonb_array_elements(manager_flag_inbox('{t}')) j where j->>'message'='Site access problem' and j->>'from'='Flag Employee' and j->>'status'='open' and j->>'flag_date'='{d0}'$q$,'n=1'],
 ['owner receives nothing','u',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['resource manager receives nothing','r',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['a colleague receives nothing','w2',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['the raisers own inbox is empty','w',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['member with no person record receives nothing','x',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['other business owner is refused','o',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'err:NOT_AUTHORISED'],
 ['other business owner sees nothing in their own business','o',$q$select jsonb_array_length(manager_flag_inbox('{t2}'))$q$,'n=0'],
 ['signed-out caller is refused','anon',$q$select manager_flag_inbox('{t}')$q$,'err:permission denied'],
 ['raiser sees their flag and who it went to','w',$q$select count(*) from jsonb_array_elements(my_manager_flags('{t}')) j where j->>'recipient'='Flag Manager' and (j->>'recipient_current')::boolean and j->>'status'='open'$q$,'n=1'],
 ['a colleague sees none of it','w2',$q$select jsonb_array_length(my_manager_flags('{t}'))$q$,'n=0'],
 ['the managers own list is empty','m',$q$select jsonb_array_length(my_manager_flags('{t}'))$q$,'n=0'],
 ['owners own list is empty','u',$q$select jsonb_array_length(my_manager_flags('{t}'))$q$,'n=0'],
 ['other business owner is refused the list','o',$q$select my_manager_flags('{t}')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot resolve it','u',$q$select resolve_manager_flag('{t}','00000000-0000-0000-0000-000000000000','',1)$q$,'err:FLAG_NOT_FOUND'],
 ['remember the flag id','',$q$select set_config('test.f1', (select id::text from manager_flags where request_id='{q1}'), true) is not null$q$,'ok'],
 ['owner cannot resolve the real flag','u',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',1)$q$,'err:FLAG_NOT_FOUND'],
 ['resource manager cannot resolve the real flag','r',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',1)$q$,'err:FLAG_NOT_FOUND'],
 ['a colleague cannot resolve it','w2',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',1)$q$,'err:FLAG_NOT_FOUND'],
 ['other business owner cannot resolve it','o',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',1)$q$,'err:NOT_AUTHORISED'],
 ['nor through their own business','o',$q$select resolve_manager_flag('{t2}',current_setting('test.f1')::uuid,'',1)$q$,'err:FLAG_NOT_FOUND'],
 ['member with no person record cannot resolve it','x',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',1)$q$,'err:NOT_AUTHORISED'],
 ['a stale resolve is refused','m',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',9)$q$,'err:STALE_RECORD'],
 ['the line manager resolves it with a note','m',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'Pass arranged',1)$q$,'ok'],
 ['resolved once','',$q$select count(*) from manager_flags where request_id='{q1}' and status='resolved' and version=2 and resolved_by='{m}' and resolution_note='Pass arranged'$q$,'n=1'],
 ['a retried resolve changes nothing','m',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'Again',1)$q$,'ok'],
 ['version unchanged after the retry','',$q$select version from manager_flags where request_id='{q1}'$q$,'n=2'],
 ['the raiser cannot resolve it a second time','w',$q$select resolve_manager_flag('{t}',current_setting('test.f1')::uuid,'',2)$q$,'err:STALE_RECORD'],
 ['raiser sees it resolved with the note','w',$q$select count(*) from jsonb_array_elements(my_manager_flags('{t}')) j where j->>'status'='resolved' and j->>'resolution_note'='Pass arranged' and not (j->>'resolved_by_me')::boolean$q$,'n=1'],
 ['a second flag','w',$q$select raise_manager_flag('{t}','{d1}','Laptop fault','{q2}')$q$,'ok'],
 ['the raiser resolves their own','w',$q$select resolve_manager_flag('{t}',(select (j->>'id')::uuid from jsonb_array_elements(my_manager_flags('{t}')) j where j->>'message'='Laptop fault'),'Sorted',1)$q$,'ok'],
 ['the manager sees who resolved it','m',$q$select count(*) from jsonb_array_elements(manager_flag_inbox('{t}')) j where j->>'message'='Laptop fault' and j->>'status'='resolved' and not (j->>'resolved_by_me')::boolean$q$,'n=1'],
 ['a third flag stays open','w',$q$select raise_manager_flag('{t}','{d2}','Programme risk','{q3}')$q$,'ok'],
 ['owner moves the person to another line manager','u',$q$select set_line_manager('{t}','{ew}','{er}',false,false,(select version from line_managers where tenant_id='{t}' and employee_id='{ew}'))$q$,'ok'],
 ['the former manager loses every flag at once','m',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['remember the open flag','',$q$select set_config('test.f3', (select id::text from manager_flags where request_id='{q3}'), true) is not null$q$,'ok'],
 ['the former manager cannot resolve the open flag','m',$q$select resolve_manager_flag('{t}',current_setting('test.f3')::uuid,'',1)$q$,'err:FLAG_NOT_FOUND'],
 ['the new manager is not shown messages addressed to someone else','r',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['the new manager cannot resolve them','r',$q$select resolve_manager_flag('{t}',current_setting('test.f3')::uuid,'',1)$q$,'err:FLAG_NOT_FOUND'],
 ['raiser is told the recipient is no longer their manager','w',$q$select count(*) from jsonb_array_elements(my_manager_flags('{t}')) j where j->>'message'='Programme risk' and not (j->>'recipient_current')::boolean$q$,'n=1'],
 ['a new flag goes to the new manager','w',$q$select raise_manager_flag('{t}','{d2}','Programme risk again','{q4}')$q$,'ok'],
 ['the new manager receives only that one','r',$q$select count(*) from jsonb_array_elements(manager_flag_inbox('{t}')) j where j->>'message'='Programme risk again'$q$,'n=1'],
 ['and nothing else','r',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=1'],
 ['remember the newest flag','',$q$select set_config('test.f4', (select id::text from manager_flags where request_id='{q4}'), true) is not null$q$,'ok'],
 ['the managers access is suspended','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{r}'$q$,'ok'],
 ['a suspended manager reads nothing','r',$q$select manager_flag_inbox('{t}')$q$,'err:NOT_AUTHORISED'],
 ['a suspended manager cannot resolve','r',$q$select resolve_manager_flag('{t}',current_setting('test.f4')::uuid,'',1)$q$,'err:NOT_AUTHORISED'],
 ['nobody active to flag to','w',$q$select raise_manager_flag('{t}','{d0}','Anyone there','{q5}')$q$,'err:FLAG_NO_MANAGER'],
 ['access restored','',$q$update tenant_memberships set status='active' where tenant_id='{t}' and user_id='{r}'$q$,'ok'],
 ['the manager is marked inactive','',$q$update employees set active=false where id='{er}'$q$,'ok'],
 ['an inactive manager reads nothing','r',$q$select jsonb_array_length(manager_flag_inbox('{t}'))$q$,'n=0'],
 ['an inactive manager cannot resolve','r',$q$select resolve_manager_flag('{t}',current_setting('test.f4')::uuid,'',1)$q$,'err:NOT_AUTHORISED'],
 ['no active manager: flag refused','w',$q$select raise_manager_flag('{t}','{d0}','Anyone there','{q5}')$q$,'err:FLAG_NO_MANAGER'],
 ['flag content never reaches the audit log','',$q$select count(*) from audit_log a where a.tenant_id='{t}' and a::text ilike '%Programme risk%'$q$,'n=0'],
 ['a private diary note','w',$q$insert into diary_entries(tenant_id,employee_id,author_id,entry_date,title,body) values('{t}','{ew}','{w}','{d0}','Private','Only for me')$q$,'rows=1'],
 ['the author reads it','w',$q$select count(*) from diary_entries$q$,'n=1'],
 ['owner cannot read it','u',$q$select count(*) from diary_entries$q$,'n=0'],
 ['line manager cannot read it','m',$q$select count(*) from diary_entries$q$,'n=0'],
 ['resource manager cannot read it','r',$q$select count(*) from diary_entries$q$,'n=0'],
 ['person records a certificate','w',$q$insert into training_records(tenant_id,employee_id,kind,title,status,completed_on,expires_on) values('{t}','{ew}','certification','CSCS card','completed','{d0}','{d2}')$q$,'rows=1'],
 ['person reads their own training','w',$q$select count(*) from training_records$q$,'n=1'],
 ['owner reads it for reminders','u',$q$select count(*) from training_records where tenant_id='{t}'$q$,'n=1'],
 ['resource manager reads no training','r',$q$select count(*) from training_records$q$,'n=0'],
 ['line manager reads no training','m',$q$select count(*) from training_records$q$,'n=0'],
 ['a colleague reads no training','w2',$q$select count(*) from training_records$q$,'n=0'],
 ['other business owner reads no training','o',$q$select count(*) from training_records$q$,'n=0']
 ];
begin
 ids := ids || jsonb_build_object('d0', current_date::text, 'd1', (current_date + 1)::text, 'd2', (current_date + 2)::text, 'far', (current_date + 400)::text);
 foreach spec slice 1 in array specs loop
  q := spec[3];
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   if spec[2] = '' then perform set_config('request.jwt.claims','',true);
   elsif spec[2] = 'anon' then
    perform set_config('request.jwt.claims','{"role":"anon"}',true);
    execute 'set local role anon';
   else
    perform set_config('request.jwt.claims',json_build_object('sub',ids->>spec[2],'role','authenticated')::text,true);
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
