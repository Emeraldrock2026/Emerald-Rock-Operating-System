-- Working calendar: closure days, leave hours, availability, booking guard and draft timesheets.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Dates are relative: {m0}..{m6} is a Monday-to-Sunday week four weeks ahead, {n0}..{n6} the week after.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000b001","t2":"00000000-0000-0000-0000-00000000b002",
  "u":"10000000-0000-0000-0000-00000000b001","w":"10000000-0000-0000-0000-00000000b003","w2":"10000000-0000-0000-0000-00000000b004",
  "r":"10000000-0000-0000-0000-00000000b005","o":"10000000-0000-0000-0000-00000000b007",
  "eo":"20000000-0000-0000-0000-00000000b001","ew":"20000000-0000-0000-0000-00000000b003","ew2":"20000000-0000-0000-0000-00000000b004",
  "er":"20000000-0000-0000-0000-00000000b005","ex":"20000000-0000-0000-0000-00000000b007",
  "c":"30000000-0000-0000-0000-00000000b001","c2":"30000000-0000-0000-0000-00000000b002",
  "p":"40000000-0000-0000-0000-00000000b001","p3":"40000000-0000-0000-0000-00000000b003","p2":"40000000-0000-0000-0000-00000000b002",
  "a1":"50000000-0000-0000-0000-00000000b001","a2":"50000000-0000-0000-0000-00000000b002","a3":"50000000-0000-0000-0000-00000000b003",
  "a4":"50000000-0000-0000-0000-00000000b004","a5":"50000000-0000-0000-0000-00000000b005"}';
 m date := date_trunc('week', current_date)::date + 28;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 -- ===== set-up (privileged): two businesses, 8 h Mon-Fri patterns, work booked before any closure or leave =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Calendar SQL acceptance','Cal SQL','CSQ',true),('{t2}','Calendar SQL other','Cal other','CSO',true)$q$,'ok'],
 ['setup modules','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id='clients_projects'$q$,'ok'],
 ['setup modules 2','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id in('resource_planning','timesheets')$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@csq.test','owner_admin','active',true),('{t}','{w}','emp@csq.test','employee','active',false),('{t}','{w2}','emp2@csq.test','employee','active',false),('{t}','{r}','rm@csq.test','resource_manager','active',false),('{t2}','{o}','owner@cso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Cal Owner','{u}'),('{ew}','{t}','Cal Employee','{w}'),('{ew2}','{t}','Cal Employee Two','{w2}'),('{er}','{t}','Cal Manager','{r}'),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup 8h patterns','',$q$update working_patterns set mon_hours=8,tue_hours=8,wed_hours=8,thu_hours=8,fri_hours=8,sat_hours=0,sun_hours=0 where tenant_id in('{t}','{t2}')$q$,'rows=5'],
 ['setup clients','',$q$insert into clients(id,tenant_id,name) values('{c}','{t}','Cal Client'),('{c2}','{t2}','Other Client')$q$,'ok'],
 ['setup projects','',$q$insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{p}','{t}','Cal project','{c}','active','2026-01-01','2030-01-01'),('{p3}','{t}','Cal second project','{c}','active','2026-01-01','2030-01-01'),('{p2}','{t2}','Other project','{c2}','active','2026-01-01','2030-01-01')$q$,'ok'],
 ['setup existing work','',$q$insert into allocations(id,tenant_id,employee_id,project_id,allocation_date,hours) values('{a1}','{t}','{ew}','{p}','{m1}',8),('{a2}','{t}','{ew}','{p}','{m2}',4),('{a3}','{t}','{ew2}','{p}','{n1}',8),('{a4}','{t}','{ew}','{p}','{n3}',5),('{a5}','{t}','{ew}','{p}','{n0}',6)$q$,'ok'],
 ['setup leave periods','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew}','{ps}','{pe}',80),('{t}','{ew2}','{ps}','{pe}',80)$q$,'ok'],
 ['setup booked leave before any closure','w2',$q$select request_leave('{t}','{n0}','{n2}','')$q$,'ok'],
 ['setup approve it','u',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{ew2}'),true,'',1)$q$,'ok'],
 -- ===== who may change the working calendar =====
 ['employee cannot add a shutdown','w',$q$select add_shutdown('{t}','x','{m3}','{m6}')$q$,'err:NOT_AUTHORISED'],
 ['manager cannot add a shutdown','r',$q$select add_shutdown('{t}','x','{m3}','{m6}')$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot add a shutdown','o',$q$select add_shutdown('{t}','x','{m3}','{m6}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller cannot add a shutdown','anon',$q$select add_shutdown('{t}','x','{m3}','{m6}')$q$,'err:permission denied'],
 ['manager cannot import bank holidays','r',$q$select import_bank_holidays('{t}','england-and-wales','[{"date":"{m2}","title":"Test Holiday"}]')$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot import','o',$q$select import_bank_holidays('{t}','england-and-wales','[{"date":"{m2}","title":"Test Holiday"}]')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot write closure days directly','u',$q$insert into calendar_closures(tenant_id,kind,name,starts_on,ends_on) values('{t}','shutdown','x','{m3}','{m3}')$q$,'err:permission denied'],
 ['owner cannot write settings directly','u',$q$insert into tenant_calendar_settings(tenant_id,holiday_region) values('{t}','scotland')$q$,'err:permission denied'],
 -- ===== bank holiday import: validated, deduplicated, repeat-safe =====
 ['unknown region refused','u',$q$select import_bank_holidays('{t}','wales','[{"date":"{m2}","title":"Test Holiday"}]')$q$,'err:CALENDAR_BAD_REGION'],
 ['entry without a name refused','u',$q$select import_bank_holidays('{t}','scotland','[{"date":"{m2}","title":" "}]')$q$,'err:CALENDAR_BAD_LIST'],
 ['entry without a valid date refused','u',$q$select import_bank_holidays('{t}','scotland','[{"date":"tomorrow","title":"x"}]')$q$,'err:CALENDAR_BAD_LIST'],
 ['empty list refused','u',$q$select import_bank_holidays('{t}','scotland','[]')$q$,'err:CALENDAR_BAD_LIST'],
 ['list with nothing ahead refused','u',$q$select import_bank_holidays('{t}','scotland','[{"date":"2019-01-01","title":"Old"}]')$q$,'err:CALENDAR_STALE_LIST'],
 ['refused imports left nothing','',$q$select (select count(*) from calendar_closures where tenant_id='{t}')+(select count(*) from tenant_calendar_settings where tenant_id='{t}')$q$,'n=0'],
 ['owner imports the list','u',$q$select import_bank_holidays('{t}','england-and-wales','[{"date":"{m2}","title":"Test Holiday"},{"date":"{m2}","title":"Test Holiday"},{"date":"2019-01-01","title":"Old"},{"date":"{n4}","title":"Second Holiday"}]')$q$,'ok'],
 ['duplicates and old years left out','',$q$select count(*) from calendar_closures where tenant_id='{t}' and kind='bank_holiday'$q$,'n=2'],
 ['region and coverage recorded','',$q$select count(*) from tenant_calendar_settings where tenant_id='{t}' and holiday_region='england-and-wales' and holidays_to='{n4}' and holidays_refreshed_by='{u}'$q$,'n=1'],
 ['refreshing the same list adds nothing','u',$q$select import_bank_holidays('{t}','england-and-wales','[{"date":"{m2}","title":"Test Holiday"},{"date":"{n4}","title":"Second Holiday"}]')$q$,'ok'],
 ['still two bank holidays','',$q$select count(*) from calendar_closures where tenant_id='{t}' and kind='bank_holiday'$q$,'n=2'],
 ['changing region replaces future days','u',$q$select import_bank_holidays('{t}','scotland','[{"date":"{m2}","title":"Test Holiday"},{"date":"{n3}","title":"Scottish Holiday"}]')$q$,'ok'],
 ['old region day removed, new one added','',$q$select count(*) from calendar_closures where tenant_id='{t}' and kind='bank_holiday' and region='scotland' and starts_on in('{m2}','{n3}')$q$,'n=2'],
 ['no stray bank holidays','',$q$select count(*) from calendar_closures where tenant_id='{t}' and starts_on='{n4}'$q$,'n=0'],
 ['imports are in the audit history','',$q$select count(*) from audit_log where tenant_id='{t}' and record_table='calendar_closures' and actor_id='{u}'$q$,'n=3'],
 -- ===== company shutdowns =====
 ['owner adds a shutdown range','u',$q$select add_shutdown('{t}','Office closed','{m3}','{m6}')$q$,'ok'],
 ['same shutdown twice refused','u',$q$select add_shutdown('{t}','Office closed again','{m3}','{m6}')$q$,'err:CALENDAR_DUPLICATE'],
 ['last day before first refused','u',$q$select add_shutdown('{t}','x','{m6}','{m3}')$q$,'err:CALENDAR_BAD_DATES'],
 ['shutdown needs a name','u',$q$select add_shutdown('{t}','  ','{m3}','{m4}')$q$,'err:CALENDAR_NAME'],
 ['everyone in the business reads closure days','w',$q$select count(*) from calendar_closures$q$,'n=3'],
 ['another business reads none','o',$q$select count(*) from calendar_closures$q$,'n=0'],
 ['signed-out caller reads none','anon',$q$select count(*) from calendar_closures$q$,'err:permission denied'],
 ['owner cannot delete closure days directly','u',$q$delete from calendar_closures where tenant_id='{t}'$q$,'err:permission denied'],
 -- ===== new leave leaves closure days out; weekends and overlaps never double count =====
 ['week with a bank holiday and a shutdown','w',$q$select request_leave('{t}','{m0}','{m6}','')$q$,'ok'],
 ['only the two open working days are counted','',$q$select count(*) from leave_requests where employee_id='{ew}' and hours=16 and jsonb_array_length(day_hours)=2 and day_hours->0->>'date'='{m0}' and day_hours->1->>'date'='{m1}'$q$,'n=1'],
 ['withdraw it again','w',$q$select withdraw_leave('{t}',(select id from leave_requests where employee_id='{ew}'),1)$q$,'ok'],
 ['leave on closure days only is refused','w',$q$select request_leave('{t}','{m2}','{m6}','')$q$,'err:LEAVE_NO_WORKING_HOURS'],
 ['request Monday to Friday','w',$q$select request_leave('{t}','{m0}','{m4}','')$q$,'ok'],
 ['owner approves it','u',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{ew}' and status='pending'),true,'',1)$q$,'ok'],
 -- ===== a closure added after leave was booked: flagged, never repriced silently =====
 ['owner adds a closure inside booked leave','u',$q$select add_shutdown('{t}','Training day','{n1}','{n1}')$q$,'ok'],
 ['booked leave keeps its hours','',$q$select count(*) from leave_requests where employee_id='{ew2}' and hours=24 and status='approved' and jsonb_array_length(day_hours)=3$q$,'n=1'],
 ['owner sees the conflict','u',$q$select count(*) from leave_calendar_conflicts('{t}') where employee_id='{ew2}' and day='{n1}' and hours=8 and closure='Training day'$q$,'n=1'],
 ['owner sees one conflict only','u',$q$select count(*) from leave_calendar_conflicts('{t}')$q$,'n=1'],
 ['the person sees their own conflict','w2',$q$select count(*) from leave_calendar_conflicts('{t}')$q$,'n=1'],
 ['another employee sees none','w',$q$select count(*) from leave_calendar_conflicts('{t}')$q$,'n=0'],
 ['manager sees no leave conflicts','r',$q$select count(*) from leave_calendar_conflicts('{t}')$q$,'n=0'],
 ['another business sees none','o',$q$select count(*) from leave_calendar_conflicts('{t}')$q$,'n=0'],
 ['owner sees booked work on closure days','u',$q$select count(*) from calendar_booking_clashes('{t}') where (day='{m2}' and hours=4) or (day='{n1}' and hours=8) or (day='{n3}' and hours=5)$q$,'n=3'],
 ['manager gets no clash report','r',$q$select count(*) from calendar_booking_clashes('{t}')$q$,'n=0'],
 ['another business gets no clash report','o',$q$select count(*) from calendar_booking_clashes('{t}')$q$,'n=0'],
 ['manager cannot reconcile leave','r',$q$select reconcile_leave_closures('{t}',(select id from leave_requests where employee_id='{ew2}'),2)$q$,'err:NOT_AUTHORISED'],
 ['the person cannot reconcile their own leave','w2',$q$select reconcile_leave_closures('{t}',(select id from leave_requests where employee_id='{ew2}'),2)$q$,'err:NOT_AUTHORISED'],
 ['stale reconcile refused','u',$q$select reconcile_leave_closures('{t}',(select id from leave_requests where employee_id='{ew2}'),1)$q$,'err:STALE_RECORD'],
 -- ===== availability: managers learn who is unavailable and nothing else =====
 ['manager sees unavailable days','r',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}')$q$,'n=8'],
 ['exactly the booked leave days','r',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}') where (employee_id='{ew}' and day between '{m0}' and '{m4}') or (employee_id='{ew2}' and day between '{n0}' and '{n2}')$q$,'n=8'],
 ['manager still cannot read leave records','r',$q$select (select count(*) from leave_requests)+(select count(*) from leave_periods)$q$,'n=0'],
 ['employee sees only their own','w',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}') where employee_id='{ew}'$q$,'n=5'],
 ['employee sees nobody else','w',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}') where employee_id<>'{ew}'$q$,'n=0'],
 ['another business sees none','o',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}')$q$,'n=0'],
 ['signed-out caller refused','anon',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}')$q$,'err:permission denied'],
 ['very long ranges refused','r',$q$select count(*) from availability_blocks('{t}','{m0}','{pe}')$q$,'err:BAD_RANGE'],
 ['pending leave does not block','w',$q$select request_leave('{t}','{n4}','{n4}','')$q$,'ok'],
 ['still eight unavailable days','r',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}')$q$,'n=8'],
 -- ===== bookings: existing work kept, new work refused on blocked days, by every path =====
 ['work booked earlier is still there','',$q$select count(*) from allocations where id in('{a1}','{a2}','{a3}','{a4}','{a5}')$q$,'n=5'],
 ['new work on booked leave refused','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{p}','{m0}',2)$q$,'err:PERSON_UNAVAILABLE'],
 ['new work on a bank holiday refused','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{er}','{p}','{m2}',2)$q$,'err:DATE_CLOSED'],
 ['new work on a shutdown weekend day refused','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{er}','{p}','{m5}',2)$q$,'err:DATE_CLOSED'],
 ['owner is refused too','u',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{er}','{p}','{m3}',2)$q$,'err:DATE_CLOSED'],
 ['bulk booking with one blocked day refused whole','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{er}','{p}','{m1}',2),('{t}','{er}','{p}','{m3}',2)$q$,'err:DATE_CLOSED'],
 ['nothing from the bulk booking was kept','',$q$select count(*) from allocations where employee_id='{er}'$q$,'n=0'],
 ['work on an open day is booked','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{er}','{p}','{m1}',2)$q$,'ok'],
 ['existing clashing work can be reduced','r',$q$update allocations set hours=6 where id='{a1}'$q$,'rows=1'],
 ['existing clashing work can have its note changed','r',$q$update allocations set note='kept' where id='{a1}'$q$,'rows=1'],
 ['kept work cannot move to another project','r',$q$update allocations set project_id='{p3}' where id='{a1}'$q$,'err:PERSON_UNAVAILABLE'],
 ['existing clashing work cannot grow','r',$q$update allocations set hours=7 where id='{a1}'$q$,'err:PERSON_UNAVAILABLE'],
 ['work cannot be moved onto booked leave','r',$q$update allocations set employee_id='{ew}' where employee_id='{er}'$q$,'err:PERSON_UNAVAILABLE'],
 ['work cannot be moved onto a closure day','r',$q$update allocations set allocation_date='{m4}' where employee_id='{er}'$q$,'err:DATE_CLOSED'],
 ['pending leave does not stop a booking','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{p}','{n4}',3)$q$,'ok'],
 ['employee still cannot book work','w',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{p}','{n2}',1)$q$,'err:row-level security'],
 ['another business is not affected by these closures','o',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t2}','{ex}','{p2}','{m2}',2)$q$,'ok'],
 ['another business cannot book here','o',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{er}','{p}','{n2}',2)$q$,'err:row-level security'],
 -- ===== draft timesheet from planned work =====
 ['draft for a week with one closure day','w',$q$select open_timesheet('{t}','{n0}',true)$q$,'ok'],
 ['open days brought in, closure day left out','',$q$select count(*) from timesheet_lines l join timesheets s on s.id=l.timesheet_id where s.employee_id='{ew}' and s.week_start='{n0}' and l.work_date in('{n0}','{n4}')$q$,'n=2'],
 ['nothing on the closure day','',$q$select count(*) from timesheet_lines l join timesheets s on s.id=l.timesheet_id where s.employee_id='{ew}' and l.work_date='{n3}'$q$,'n=0'],
 ['the skipped work is recorded in history','',$q$select count(*) from timesheet_events e join timesheets s on s.id=e.timesheet_id where s.employee_id='{ew}' and s.week_start='{n0}' and e.action='generated' and e.detail->>'planned_lines'='2' and e.detail->>'skipped_unavailable'='1'$q$,'n=1'],
 ['asking again changes nothing','w',$q$select open_timesheet('{t}','{n0}',true)$q$,'ok'],
 ['no duplicate lines','',$q$select count(*) from timesheet_lines l join timesheets s on s.id=l.timesheet_id where s.employee_id='{ew}' and s.week_start='{n0}'$q$,'n=2'],
 ['brought in once','',$q$select count(*) from timesheet_events e join timesheets s on s.id=e.timesheet_id where s.employee_id='{ew}' and e.action='generated'$q$,'n=1'],
 ['draft for a week entirely on leave','w',$q$select open_timesheet('{t}','{m0}',true)$q$,'ok'],
 ['it is empty','',$q$select count(*) from timesheet_lines l join timesheets s on s.id=l.timesheet_id where s.employee_id='{ew}' and s.week_start='{m0}'$q$,'n=0'],
 ['and says why','',$q$select count(*) from timesheet_events e join timesheets s on s.id=e.timesheet_id where s.employee_id='{ew}' and s.week_start='{m0}' and e.action='generated' and e.detail->>'planned_lines'='0' and e.detail->>'skipped_unavailable'='2'$q$,'n=1'],
 ['the planned work itself is untouched','',$q$select count(*) from allocations where id in('{a1}','{a2}','{a4}','{a5}') and employee_id='{ew}'$q$,'n=4'],
 -- ===== reconciliation and release =====
 ['owner reconciles the flagged leave','u',$q$select reconcile_leave_closures('{t}',(select id from leave_requests where employee_id='{ew2}'),2)$q$,'ok'],
 ['hours now leave the closure day out','',$q$select count(*) from leave_requests where employee_id='{ew2}' and hours=16 and jsonb_array_length(day_hours)=2 and status='approved'$q$,'n=1'],
 ['no conflicts left','u',$q$select count(*) from leave_calendar_conflicts('{t}')$q$,'n=0'],
 ['nothing left to reconcile','u',$q$select reconcile_leave_closures('{t}',(select id from leave_requests where employee_id='{ew2}'),3)$q$,'err:LEAVE_NOTHING_TO_RECONCILE'],
 ['booked leave still blocks','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew2}','{p}','{n0}',2)$q$,'err:PERSON_UNAVAILABLE'],
 ['owner cancels the booked leave','u',$q$select cancel_leave('{t}',(select id from leave_requests where employee_id='{ew2}'),'Plans changed',3)$q$,'ok'],
 ['cancelling releases the days','r',$q$select count(*) from availability_blocks('{t}','{m0}','{n6}') where employee_id='{ew2}'$q$,'n=0'],
 ['the person can be booked again','r',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew2}','{p}','{n0}',2)$q$,'ok'],
 ['the closure day still blocks','r',$q$update allocations set hours=9 where id='{a3}'$q$,'err:DATE_CLOSED'],
 ['manager cannot remove a shutdown','r',$q$select remove_shutdown('{t}',(select id from calendar_closures where name='Training day'))$q$,'err:NOT_AUTHORISED'],
 ['owner removes the shutdown','u',$q$select remove_shutdown('{t}',(select id from calendar_closures where name='Training day'))$q$,'ok'],
 ['bank holidays cannot be removed as shutdowns','u',$q$select remove_shutdown('{t}',(select id from calendar_closures where starts_on='{m2}'))$q$,'err:CALENDAR_NOT_FOUND'],
 ['removing the shutdown releases the day','r',$q$update allocations set hours=9 where id='{a3}'$q$,'rows=1'],
 ['shutdown changes are in the audit history','',$q$select count(*) from audit_log where tenant_id='{t}' and record_table='calendar_closures' and action in('insert','delete')$q$,'n=3']
 ];
begin
 for k in 0..6 loop
  ids := ids || jsonb_build_object('m' || k, (m + k)::text, 'n' || k, (m + 7 + k)::text);
 end loop;
 ids := ids || jsonb_build_object('ps', (m - 100)::text, 'pe', (m + 200)::text);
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
