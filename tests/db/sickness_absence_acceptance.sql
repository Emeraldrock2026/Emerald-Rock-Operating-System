-- Sickness reporting and the leave & absence calendar (migration 0096): who may record, read, change and cancel; overlap both ways; capacity; calendar privacy.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>. {s:<request id>} becomes that sickness record's id.
-- People: u owner, r resource manager, m employee-role line manager of ew2 and the inactive ei, w and w2 employees, x member with no person record, o owner of another business.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c401","t2":"00000000-0000-0000-0000-00000000c402",
  "u":"10000000-0000-0000-0000-00000000c401","w":"10000000-0000-0000-0000-00000000c403","w2":"10000000-0000-0000-0000-00000000c404",
  "r":"10000000-0000-0000-0000-00000000c405","m":"10000000-0000-0000-0000-00000000c406","x":"10000000-0000-0000-0000-00000000c408","o":"10000000-0000-0000-0000-00000000c407",
  "eo":"20000000-0000-0000-0000-00000000c401","ew":"20000000-0000-0000-0000-00000000c403","ew2":"20000000-0000-0000-0000-00000000c404",
  "er":"20000000-0000-0000-0000-00000000c405","em":"20000000-0000-0000-0000-00000000c406","ei":"20000000-0000-0000-0000-00000000c40a","ex":"20000000-0000-0000-0000-00000000c407",
  "c":"30000000-0000-0000-0000-00000000c401","p":"40000000-0000-0000-0000-00000000c401",
  "q1":"70000000-0000-0000-0000-00000000c401","q2":"70000000-0000-0000-0000-00000000c402","q3":"70000000-0000-0000-0000-00000000c403",
  "q4":"70000000-0000-0000-0000-00000000c404","q5":"70000000-0000-0000-0000-00000000c405","q6":"70000000-0000-0000-0000-00000000c406"}';
 l date := date_trunc('week', current_date)::date - 7;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}'; sr record;
 specs text[] := array[
 -- ===== set-up (privileged): two businesses, default Monday-Friday 7.5 h patterns, one project, a booking made before any sickness =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Absence SQL acceptance','Abs SQL','ASQ',true),('{t2}','Absence SQL other','Abs other','ASO',true)$q$,'ok'],
 ['setup modules','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id='clients_projects'$q$,'ok'],
 ['setup modules 2','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id in('resource_planning','timesheets')$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@asq.test','owner_admin','active',true),('{t}','{w}','emp@asq.test','employee','active',false),('{t}','{w2}','emp2@asq.test','employee','active',false),('{t}','{r}','rm@asq.test','resource_manager','active',false),('{t}','{m}','lm@asq.test','employee','active',false),('{t}','{x}','nolink@asq.test','employee','active',false),('{t2}','{o}','owner@aso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Abs Owner','{u}'),('{ew}','{t}','Abs Employee','{w}'),('{ew2}','{t}','Abs Employee Two','{w2}'),('{er}','{t}','Abs Planner','{r}'),('{em}','{t}','Abs Manager','{m}'),('{ei}','{t}','Abs Leaver',null),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup line manager with leave approval','',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew2}','{em}',true,false),('{t}','{ei}','{em}',true,false)$q$,'ok'],
 ['the leaver is inactive','',$q$update employees set active=false where id='{ei}'$q$,'ok'],
 ['setup client','',$q$insert into clients(id,tenant_id,name) values('{c}','{t}','Abs Client')$q$,'ok'],
 ['setup project','',$q$insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{p}','{t}','Abs project','{c}','active','2026-01-01','2030-01-01')$q$,'ok'],
 ['setup leave periods','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew}','{ps}','{pe}',80),('{t}','{ew2}','{ps}','{pe}',80)$q$,'ok'],
 ['setup a booking before any sickness','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','training','{l1}',3)$q$,'rows=1'],

 -- ===== recording: self or Owner/Admin only, retry-safe, sensible dates =====
 ['employee records own sickness Monday to Wednesday','w',$q$select record_sickness('{t}','{ew}','{l0}','{l2}','{q1}')$q$,'ok'],
 ['a retry with the same request changes nothing','w',$q$select record_sickness('{t}','{ew}','{l0}','{l2}','{q1}')$q$,'ok'],
 ['one record after the retry','',$q$select count(*) from sickness_absences where employee_id='{ew}'$q$,'n=1'],
 ['one history entry after the retry','',$q$select count(*) from sickness_absence_events where employee_id='{ew}' and action='recorded' and by_self$q$,'n=1'],
 ['a request id cannot be reused for someone else','u',$q$select record_sickness('{t}','{ew2}','{l0}','{l0}','{q1}')$q$,'err:SICKNESS_BAD_REQUEST'],
 ['duplicate or overlapping sickness is refused','w',$q$select record_sickness('{t}','{ew}','{l2}','{l3}','{q2}')$q$,'err:SICKNESS_OVERLAP'],
 ['last day before first is refused','w',$q$select record_sickness('{t}','{ew}','{l4}','{l3}','{q2}')$q$,'err:SICKNESS_BAD_DATES'],
 ['sickness cannot start after tomorrow','w',$q$select record_sickness('{t}','{ew}','{d2}','{d2}','{q2}')$q$,'err:SICKNESS_FUTURE'],
 ['last day more than 31 days ahead is refused','w',$q$select record_sickness('{t}','{ew}','{tm}','{far}','{q2}')$q$,'err:SICKNESS_TOO_FAR'],
 ['sickness over a year old is refused','w',$q$select record_sickness('{t}','{ew}','{old}','{old}','{q2}')$q$,'err:SICKNESS_TOO_OLD'],
 ['nothing was saved by the refusals','',$q$select count(*) from sickness_absences where tenant_id='{t}'$q$,'n=1'],
 ['employee cannot record for a colleague','w',$q$select record_sickness('{t}','{ew2}','{l0}','{l0}','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot record for others','r',$q$select record_sickness('{t}','{ew2}','{l0}','{l0}','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot record for a direct report','m',$q$select record_sickness('{t}','{ew2}','{l0}','{l0}','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['another business owner cannot record here','o',$q$select record_sickness('{t}','{ew}','{l4}','{l4}','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot record for another business person','u',$q$select record_sickness('{t}','{ex}','{l0}','{l0}','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['member with no person record cannot record','x',$q$select record_sickness('{t}','{ew}','{l4}','{l4}','{q2}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers are refused','anon',$q$select record_sickness('{t}','{ew}','{l4}','{l4}','{q2}')$q$,'err:permission denied'],
 ['owner records on behalf','u',$q$select record_sickness('{t}','{ew2}','{l0}','{l0}','{q3}')$q$,'ok'],
 ['on-behalf record is marked as not self-reported','',$q$select count(*) from sickness_absences where request_id='{q3}' and not recorded_for_self$q$,'n=1'],
 ['owner cannot record for an inactive person','u',$q$select record_sickness('{t}','{ei}','{l0}','{l0}','{q2}')$q$,'err:SICKNESS_INACTIVE'],
 ['weekend sickness can be recorded','u',$q$select record_sickness('{t}','{ew2}','{l5}','{l6}','{q5}')$q$,'ok'],

 -- ===== reading: the person and Owner/Admins only, through the function =====
 ['tables are not readable directly','w',$q$select count(*) from sickness_absences$q$,'err:permission denied'],
 ['history is not readable directly','u',$q$select count(*) from sickness_absence_events$q$,'err:permission denied'],
 ['the helper is not callable','w',$q$select employee_absent('{t}','{ew}','{l0}')$q$,'err:permission denied'],
 ['employee reads own sickness','w',$q$select jsonb_array_length(sickness_records('{t}','{ew}')->'records')$q$,'n=1'],
 ['owner reads it','u',$q$select jsonb_array_length(sickness_records('{t}','{ew}')->'records')$q$,'n=1'],
 ['only dates and status come back, nothing medical','u',$q$select count(*) from jsonb_array_elements(sickness_records('{t}','{ew}')->'records') x where (select count(*) from jsonb_object_keys(x)) <> 7$q$,'n=0'],
 ['resource manager cannot read sickness','r',$q$select sickness_records('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot read a report''s sickness','m',$q$select sickness_records('{t}','{ew2}')$q$,'err:NOT_AUTHORISED'],
 ['colleague cannot read','w',$q$select sickness_records('{t}','{ew2}')$q$,'err:NOT_AUTHORISED'],
 ['other business cannot read','o',$q$select sickness_records('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot read another business','u',$q$select sickness_records('{t2}','{ex}')$q$,'err:NOT_AUTHORISED'],

 -- ===== holiday and sickness never overlap, both ways; pending holiday does not block =====
 ['holiday over recorded sickness is refused','w',$q$select request_leave('{t}','{l1}','{l1}','')$q$,'err:LEAVE_SICKNESS_CONFLICT'],
 ['holiday on a clear day is requested','w',$q$select request_leave('{t}','{l4}','{l4}','')$q$,'ok'],
 ['sickness over pending holiday is refused','w',$q$select record_sickness('{t}','{ew}','{l4}','{l4}','{q4}')$q$,'err:SICKNESS_LEAVE_PENDING'],
 ['pending holiday does not block: only the three sick days do','r',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}') where employee_id='{ew}'$q$,'n=3'],
 ['owner books the holiday','u',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{ew}'),true,'',1)$q$,'ok'],
 ['sickness over booked holiday is refused','w',$q$select record_sickness('{t}','{ew}','{l4}','{l4}','{q4}')$q$,'err:SICKNESS_LEAVE_BOOKED'],
 ['extending sickness into booked holiday is refused','w',$q$select change_sickness('{t}','{s:{q1}}','{l0}','{l4}',1)$q$,'err:SICKNESS_LEAVE_BOOKED'],
 ['sickness never touched the holiday allowance','',$q$select count(*) from leave_requests r join leave_periods p on p.id=r.period_id where r.employee_id='{ew}' and r.hours=7.5 and p.entitlement_hours=80$q$,'n=1'],

 -- ===== extension, correction, stale and retry =====
 ['employee extends sickness to Thursday','w',$q$select change_sickness('{t}','{s:{q1}}','{l0}','{l3}',1)$q$,'ok'],
 ['a stale change is refused','w',$q$select change_sickness('{t}','{s:{q1}}','{l0}','{l1}',1)$q$,'err:STALE_RECORD'],
 ['a retry of the same extension changes nothing','w',$q$select change_sickness('{t}','{s:{q1}}','{l0}','{l3}',1)$q$,'ok'],
 ['the record moved on once','',$q$select count(*) from sickness_absences where request_id='{q1}' and version=2 and ends_on='{l3}'$q$,'n=1'],
 ['history keeps the previous dates','',$q$select count(*) from sickness_absence_events where employee_id='{ew}' and action='changed' and previous_ends_on='{l2}' and ends_on='{l3}'$q$,'n=1'],
 ['line manager cannot change a report''s sickness','m',$q$select change_sickness('{t}','{s:{q3}}','{l0}','{l1}',1)$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot cancel a report''s sickness','m',$q$select cancel_sickness('{t}','{s:{q3}}',1)$q$,'err:NOT_AUTHORISED'],
 ['other business cannot cancel','o',$q$select cancel_sickness('{t}','{s:{q3}}',1)$q$,'err:NOT_AUTHORISED'],
 ['owner corrects on behalf','u',$q$select change_sickness('{t}','{s:{q3}}','{l0}','{l1}',1)$q$,'ok'],
 ['history cannot be edited','',$q$update sickness_absence_events set actor_name='x' where tenant_id='{t}'$q$,'err:SICKNESS_HISTORY_FIXED'],
 ['history cannot be removed','',$q$delete from sickness_absence_events where tenant_id='{t}'$q$,'err:SICKNESS_HISTORY_FIXED'],
 ['records cannot be removed','',$q$delete from sickness_absences where tenant_id='{t}'$q$,'err:SICKNESS_HISTORY_FIXED'],
 ['a record cannot move to another person','',$q$update sickness_absences set employee_id='{ew2}' where request_id='{q1}'$q$,'err:TENANT_IMMUTABLE'],

 -- ===== capacity: sickness and booked holiday block; scope of availability unchanged; bookings kept =====
 ['planner sees four sick days and the holiday for the employee','r',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}') where employee_id='{ew}'$q$,'n=5'],
 ['planner sees everyone''s days with no reason','r',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}')$q$,'n=9'],
 ['employee sees only their own days','w',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}')$q$,'n=5'],
 ['line manager without planning rights sees only their own','m',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}')$q$,'n=0'],
 ['other business sees nothing','o',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}')$q$,'n=0'],
 ['new internal time on a sick day is refused','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{l2}',2)$q$,'err:PERSON_UNAVAILABLE'],
 ['new project work on a sick day is refused','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{p}','{l2}',2)$q$,'err:PERSON_UNAVAILABLE'],
 ['the booking made before the sickness is kept','',$q$select count(*) from internal_allocations where employee_id='{ew}' and allocation_date='{l1}'$q$,'n=1'],
 ['finance capacity treats the five days as unavailable, once each','',$q$select count(*) from finance_day_capacity('{t}','{l0}','{l6}') where employee_id='{ew}' and on_leave and available=0$q$,'n=5'],
 ['weekend days stay at their pattern: nothing double counted','',$q$select count(*) from finance_day_capacity('{t}','{l0}','{l6}') where employee_id='{ew2}' and pattern_hours=0$q$,'n=2'],
 ['every booked-holiday rule now also asks about sickness','',$q$select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in('guard_allocation','guard_internal_allocation','open_timesheet','finance_day_capacity','project_financials') and prosrc like '%employee_absent%' and prosrc not like '%leave_requests%'$q$,'n=5'],

 -- ===== team calendar: scope and privacy =====
 ['a second employee asks for holiday (pending)','w2',$q$select request_leave('{t}','{l3}','{l3}','')$q$,'ok'],
 ['owner sees every active person','u',$q$select jsonb_array_length(absence_calendar('{t}','{l0}','{l6}')->'people')$q$,'n=5'],
 ['owner scope is the whole business','u',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}') j) s where j->>'scope'='all'$q$,'n=1'],
 ['owner sees the kind: two sick weekdays for the second employee, weekend left out','u',$q$select count(*) from jsonb_array_elements(absence_calendar('{t}','{l0}','{l6}')->'days') d where d->>'employee_id'='{ew2}' and d->>'kind'='sickness'$q$,'n=2'],
 ['owner sees pending holiday','u',$q$select count(*) from jsonb_array_elements(absence_calendar('{t}','{l0}','{l6}')->'days') d where d->>'employee_id'='{ew2}' and d->>'kind'='pending'$q$,'n=1'],
 ['line manager sees themselves and active direct reports only','m',$q$select count(*) from jsonb_array_elements(absence_calendar('{t}','{l0}','{l6}')->'people') x where x->>'id' in('{em}','{ew2}')$q$,'n=2'],
 ['line manager list has nobody else','m',$q$select jsonb_array_length(absence_calendar('{t}','{l0}','{l6}')->'people')$q$,'n=2'],
 ['line manager scope is direct reports','m',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}') j) s where j->>'scope'='reports'$q$,'n=1'],
 ['line manager sees the report as unavailable on the two days','m',$q$select count(*) from jsonb_array_elements(absence_calendar('{t}','{l0}','{l6}')->'days') d where d->>'employee_id'='{ew2}' and d->>'kind'='unavailable'$q$,'n=2'],
 ['line manager gets no kind and no pending holiday','m',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}')::text j) s where j like '%sickness%' or j like '%pending%' or j like '%"leave"%' or j like '%Abs Leaver%' or j like '%Abs Employee"%'$q$,'n=0'],
 ['employee sees only themselves','w',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}') j) s where j->>'scope'='own' and jsonb_array_length(j->'people')=1$q$,'n=1'],
 ['employee sees their own kinds','w',$q$select count(*) from jsonb_array_elements(absence_calendar('{t}','{l0}','{l6}')->'days') d where (d->>'kind'='sickness' and d->>'day' between '{l0}' and '{l3}') or (d->>'kind'='leave' and d->>'day'='{l4}')$q$,'n=5'],
 ['resource manager without reports sees only themselves','r',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}') j) s where j->>'scope'='own' and jsonb_array_length(j->'people')=1$q$,'n=1'],
 ['member with no person record sees nobody','x',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}') j) s where j->>'scope'='none' and jsonb_array_length(j->'people')=0 and jsonb_array_length(j->'days')=0$q$,'n=1'],
 ['other business is refused','o',$q$select absence_calendar('{t}','{l0}','{l6}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers are refused','anon',$q$select absence_calendar('{t}','{l0}','{l6}')$q$,'err:permission denied'],
 ['more than nine weeks is refused','u',$q$select absence_calendar('{t}','{l0}','{far}')$q$,'err:BAD_RANGE'],
 ['a report reassigned away disappears at once','',$q$delete from line_managers where tenant_id='{t}' and employee_id='{ew2}'$q$,'ok'],
 ['former line manager now sees only themselves','m',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}') j) s where j->>'scope'='own' and jsonb_array_length(j->'people')=1 and jsonb_array_length(j->'days')=0$q$,'n=1'],

 -- ===== cancellation restores capacity and keeps history =====
 ['a stale cancellation is refused','w',$q$select cancel_sickness('{t}','{s:{q1}}',1)$q$,'err:STALE_RECORD'],
 ['employee cancels sickness recorded in error','w',$q$select cancel_sickness('{t}','{s:{q1}}',2)$q$,'ok'],
 ['a retry of the cancellation changes nothing','w',$q$select cancel_sickness('{t}','{s:{q1}}',2)$q$,'ok'],
 ['history holds recorded, changed, cancelled once each','',$q$select count(*) from sickness_absence_events where employee_id='{ew}'$q$,'n=3'],
 ['the cancelled record is kept and still readable','w',$q$select count(*) from jsonb_array_elements(sickness_records('{t}','{ew}')->'records') x where x->>'status'='cancelled'$q$,'n=1'],
 ['a cancelled record cannot be changed','w',$q$select change_sickness('{t}','{s:{q1}}','{l0}','{l0}',3)$q$,'err:SICKNESS_CANCELLED'],
 ['capacity is restored: only the booked holiday still blocks','r',$q$select count(*) from availability_blocks('{t}','{l0}','{l6}') where employee_id='{ew}'$q$,'n=1'],
 ['work can be booked on the freed day','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{l2}',2)$q$,'rows=1'],
 ['holiday can be requested on the freed day','w',$q$select request_leave('{t}','{l1}','{l1}','')$q$,'ok'],
 ['sickness can be recorded again on freed days','w',$q$select record_sickness('{t}','{ew}','{l2}','{l3}','{q4}')$q$,'ok'],
 ['the other business works on its own','o',$q$select record_sickness('{t2}','{ex}','{l0}','{l0}','{q6}')$q$,'ok'],
 ['and stays out of this business''s calendar','u',$q$select count(*) from (select absence_calendar('{t}','{l0}','{l6}')::text j) s where j like '%Other Owner%'$q$,'n=0']
 ];
begin
 for k in select generate_series(0,6)::text loop ids := ids || jsonb_build_object('l' || k, (l + k::int)::text); end loop;
 ids := ids || jsonb_build_object('ps', (l - 100)::text, 'pe', (l + 200)::text, 'tm', (current_date + 1)::text, 'd2', (current_date + 2)::text,
   'far', (current_date + 70)::text, 'old', (current_date - 400)::text);
 foreach spec slice 1 in array specs loop
  q := spec[3];
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   perform set_config('request.jwt.claims','',true);
   for sr in select s.request_id, s.id from sickness_absences s where s.tenant_id in ((ids->>'t')::uuid, (ids->>'t2')::uuid) loop
    q := replace(q, '{s:' || sr.request_id || '}', sr.id::text);
   end loop;
   if spec[2] = '' then null;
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
