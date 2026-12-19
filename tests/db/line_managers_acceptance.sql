-- Line managers and the Approvals centre: who may assign, what a line manager may see and decide, and what stops it.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- {m0} is the Monday two weeks ago, {n0} the Monday after it; {f0}..{f4} are Monday-Friday four weeks ahead.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c001","t2":"00000000-0000-0000-0000-00000000c002",
  "u":"10000000-0000-0000-0000-00000000c001","m":"10000000-0000-0000-0000-00000000c002","w":"10000000-0000-0000-0000-00000000c003",
  "w2":"10000000-0000-0000-0000-00000000c004","r":"10000000-0000-0000-0000-00000000c005","o":"10000000-0000-0000-0000-00000000c007",
  "eo":"20000000-0000-0000-0000-00000000c001","em":"20000000-0000-0000-0000-00000000c002","ew":"20000000-0000-0000-0000-00000000c003",
  "ew2":"20000000-0000-0000-0000-00000000c004","er":"20000000-0000-0000-0000-00000000c005","ex":"20000000-0000-0000-0000-00000000c007",
  "c":"30000000-0000-0000-0000-00000000c001","p":"40000000-0000-0000-0000-00000000c001",
  "s1":"60000000-0000-0000-0000-00000000c001","s2":"60000000-0000-0000-0000-00000000c002","s3":"60000000-0000-0000-0000-00000000c003","s5":"60000000-0000-0000-0000-00000000c005",
  "lp1":"70000000-0000-0000-0000-00000000c001","lp2":"70000000-0000-0000-0000-00000000c002","lp3":"70000000-0000-0000-0000-00000000c003",
  "l1":"80000000-0000-0000-0000-00000000c001","l2":"80000000-0000-0000-0000-00000000c002","l3":"80000000-0000-0000-0000-00000000c003",
  "l4":"80000000-0000-0000-0000-00000000c004","l5":"80000000-0000-0000-0000-00000000c005"}';
 m date := date_trunc('week', current_date)::date - 14;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 -- ===== set-up (privileged): owner, line manager (employee role), two employees, a resource manager, another business =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Line SQL acceptance','Line SQL','LSQ',true),('{t2}','Line SQL other','Line other','LSO',true)$q$,'ok'],
 ['setup modules','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id='clients_projects'$q$,'ok'],
 ['setup modules 2','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id in('resource_planning','timesheets')$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@lsq.test','owner_admin','active',true),('{t}','{m}','lead@lsq.test','employee','active',false),('{t}','{w}','emp@lsq.test','employee','active',false),('{t}','{w2}','emp2@lsq.test','employee','active',false),('{t}','{r}','rm@lsq.test','resource_manager','active',false),('{t2}','{o}','owner@lso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Line Owner','{u}'),('{em}','{t}','Line Lead','{m}'),('{ew}','{t}','Line Report','{w}'),('{ew2}','{t}','Line Other','{w2}'),('{er}','{t}','Line Planner','{r}'),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup client','',$q$insert into clients(id,tenant_id,name) values('{c}','{t}','Line Client')$q$,'ok'],
 ['setup project','',$q$insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{p}','{t}','Hidden Quarry Job','{c}','active','2026-01-01','2030-01-01')$q$,'ok'],
 ['setup draft timesheets','',$q$insert into timesheets(id,tenant_id,employee_id,week_start) values('{s1}','{t}','{ew}','{m0}'),('{s5}','{t}','{ew}','{n0}'),('{s2}','{t}','{ew2}','{m0}'),('{s3}','{t}','{em}','{m0}')$q$,'ok'],
 ['setup lines','',$q$insert into timesheet_lines(tenant_id,timesheet_id,work_date,kind,project_id,internal_category,actual_hours,private_note,client_narrative) values('{t}','{s1}','{m0}','project_chargeable','{p}',null,6,'SECRETNOTE','Visible narrative'),('{t}','{s1}','{m1}','internal',null,'admin',2,'SECRETNOTE',''),('{t}','{s5}','{n0}','internal',null,'training',4,'SECRETNOTE',''),('{t}','{s2}','{m0}','internal',null,'admin',3,'',''),('{t}','{s3}','{m0}','internal',null,'admin',5,'','')$q$,'ok'],
 ['setup submit them','',$q$update timesheets set status='submitted',submitted_at=now() where id in('{s1}','{s5}','{s2}','{s3}')$q$,'rows=4'],
 ['setup leave periods','u',$q$insert into leave_periods(id,tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{lp1}','{t}','{ew}','{ps}','{pe}',20),('{lp2}','{t}','{ew2}','{ps}','{pe}',80),('{lp3}','{t}','{em}','{ps}','{pe}',80)$q$,'ok'],
 ['setup pending leave','',$q$insert into leave_requests(id,tenant_id,employee_id,period_id,starts_on,ends_on,hours,day_hours,note) values('{l1}','{t}','{ew}','{lp1}','{f0}','{f1}',16,'[]','Family visit'),('{l2}','{t}','{ew2}','{lp2}','{f0}','{f0}',8,'[]',''),('{l3}','{t}','{em}','{lp3}','{f0}','{f0}',8,'[]','')$q$,'ok'],
 -- ===== who may assign a line manager =====
 ['resource manager cannot assign','r',$q$select set_line_manager('{t}','{ew}','{er}',true,true,null)$q$,'err:NOT_AUTHORISED'],
 ['employee cannot assign','w',$q$select set_line_manager('{t}','{ew2}','{ew}',true,true,null)$q$,'err:NOT_AUTHORISED'],
 ['would-be manager cannot assign themselves','m',$q$select set_line_manager('{t}','{ew}','{em}',true,true,null)$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot assign','o',$q$select set_line_manager('{t}','{ew}','{em}',true,true,null)$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller cannot assign','anon',$q$select set_line_manager('{t}','{ew}','{em}',true,true,null)$q$,'err:permission denied'],
 ['resource manager cannot write the table','r',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew}','{er}',true,true)$q$,'err:permission denied'],
 ['owner cannot write the table directly','u',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id) values('{t}','{ew}','{em}')$q$,'err:permission denied'],
 ['nobody is their own line manager','u',$q$select set_line_manager('{t}','{ew}','{ew}',true,true,null)$q$,'err:MANAGER_SELF'],
 ['manager from another business refused','u',$q$select set_line_manager('{t}','{ew}','{ex}',true,true,null)$q$,'err:MANAGER_INACTIVE'],
 ['person from another business refused','u',$q$select set_line_manager('{t}','{ex}','{em}',true,true,null)$q$,'err:NOT_AUTHORISED'],
 ['inactive manager refused: deactivate','',$q$update employees set active=false where id='{ew2}'$q$,'rows=1'],
 ['inactive manager refused','u',$q$select set_line_manager('{t}','{ew}','{ew2}',true,true,null)$q$,'err:MANAGER_INACTIVE'],
 ['reactivate','',$q$update employees set active=true where id='{ew2}'$q$,'rows=1'],
 ['nothing assigned yet','',$q$select count(*) from line_managers where tenant_id='{t}'$q$,'n=0'],
 ['before any grant the lead is not an approver','m',$q$select count(*) where (approval_summary('{t}')->>'approver')::boolean$q$,'n=0'],
 ['before any grant the lead cannot decide a timesheet','m',$q$select decide_timesheet('{s1}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['before any grant the lead cannot decide leave','m',$q$select decide_leave('{t}','{l1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['owner assigns the lead with the timesheet grant only','u',$q$select set_line_manager('{t}','{ew}','{em}',false,true,null)$q$,'ok'],
 ['a second unversioned change is stale','u',$q$select set_line_manager('{t}','{ew}','{em}',true,true,null)$q$,'err:STALE_RECORD'],
 ['two people cannot manage each other','u',$q$select set_line_manager('{t}','{em}','{ew}',true,true,null)$q$,'err:MANAGER_LOOP'],
 ['assignment is in the audit history','',$q$select count(*) from audit_log where tenant_id='{t}' and record_table='line_managers' and action='insert' and actor_id='{u}' and record_id='{ew}'$q$,'n=1'],
 ['owner reads it','u',$q$select count(*) from line_managers$q$,'n=1'],
 ['the person reads their own','w',$q$select count(*) from line_managers$q$,'n=1'],
 ['the line manager reads it','m',$q$select count(*) from line_managers$q$,'n=1'],
 ['another employee reads none','w2',$q$select count(*) from line_managers$q$,'n=0'],
 ['resource manager reads none','r',$q$select count(*) from line_managers$q$,'n=0'],
 ['another business reads none','o',$q$select count(*) from line_managers$q$,'n=0'],
 ['signed-out caller reads none','anon',$q$select count(*) from line_managers$q$,'err:permission denied'],
 -- ===== timesheet grant only: direct reports, nothing else =====
 ['lead is now an approver','m',$q$select count(*) where (approval_summary('{t}')->>'approver')::boolean$q$,'n=1'],
 ['lead has two timesheets waiting','m',$q$select (approval_summary('{t}')->>'timesheets')::int$q$,'n=2'],
 ['lead has no leave waiting without the leave grant','m',$q$select (approval_summary('{t}')->>'leave')::int$q$,'n=0'],
 ['inbox lists only the direct report','m',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets') x where x->>'employee_id'='{ew}'$q$,'n=2'],
 ['inbox lists nobody else','m',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets') x where x->>'employee_id'<>'{ew}'$q$,'n=0'],
 ['inbox has no leave','m',$q$select jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=0'],
 ['inbox carries the hours','m',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'timesheets') x where (x->>'hours')::numeric=8$q$,'n=1'],
 ['narrative of a project the lead cannot open is withheld','m',$q$select count(*) where approval_inbox('{t}')::text like '%Visible narrative%'$q$,'n=0'],
 ['owner inbox carries the narrative','u',$q$select count(*) where approval_inbox('{t}')::text like '%Visible narrative%'$q$,'n=1'],
 ['the person sees their line manager by name only','w',$q$select count(*) where my_line_manager('{t}')->>'name'='Line Lead' and (my_line_manager('{t}')->>'approve_timesheets')::boolean and not (my_line_manager('{t}')->>'approve_leave')::boolean and not (my_line_manager('{t}') ?| array['id','email','user_id','manager_employee_id'])$q$,'n=1'],
 ['knowing the manager does not open the directory','w',$q$select count(*) from employees where id<>'{ew}'$q$,'n=0'],
 ['someone with no line manager gets nothing','w2',$q$select count(*) where my_line_manager('{t}') is null$q$,'n=1'],
 ['another business cannot ask','o',$q$select my_line_manager('{t}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller cannot ask','anon',$q$select my_line_manager('{t}')$q$,'err:permission denied'],
 ['inbox never carries private notes','m',$q$select count(*) where approval_inbox('{t}')::text like '%SECRETNOTE%' or approval_inbox('{t}')::text like '%private_note%'$q$,'n=0'],
 ['a project the lead cannot open is not named','m',$q$select count(*) where approval_inbox('{t}')::text like '%Hidden Quarry Job%'$q$,'n=0'],
 ['it is shown as not open to them','m',$q$select count(*) where approval_inbox('{t}')::text like '%Project not open to you%'$q$,'n=1'],
 ['owner inbox names the project','u',$q$select count(*) where approval_inbox('{t}')::text like '%Hidden Quarry Job%'$q$,'n=1'],
 ['owner inbox has every submitted timesheet','u',$q$select jsonb_array_length(approval_inbox('{t}')->'timesheets')$q$,'n=4'],
 ['owner inbox has every pending leave','u',$q$select jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=3'],
 ['owner inbox has no private notes either','u',$q$select count(*) where approval_inbox('{t}')::text like '%SECRETNOTE%'$q$,'n=0'],
 ['employee inbox is empty','w2',$q$select jsonb_array_length(approval_inbox('{t}')->'timesheets')+jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=0'],
 ['resource manager inbox is empty','r',$q$select jsonb_array_length(approval_inbox('{t}')->'timesheets')+jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=0'],
 ['another business gets no inbox','o',$q$select approval_inbox('{t}')$q$,'err:NOT_AUTHORISED'],
 ['another business gets no summary','o',$q$select approval_summary('{t}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller gets no inbox','anon',$q$select approval_inbox('{t}')$q$,'err:permission denied'],
 ['lead gains no timesheet table access','m',$q$select (select count(*) from timesheets where employee_id<>'{em}')+(select count(*) from timesheet_lines where timesheet_id<>'{s3}')+(select count(*) from timesheet_events where timesheet_id<>'{s3}')$q$,'n=0'],
 ['lead gains no HR access','m',$q$select (select count(*) from leave_requests where employee_id<>'{em}')+(select count(*) from leave_periods where employee_id<>'{em}')+(select count(*) from employee_private_profiles)+(select count(*) from diary_entries)+(select count(*) from employee_documents)$q$,'n=0'],
 ['lead gains no people or project access','m',$q$select (select count(*) from employees where id<>'{em}')+(select count(*) from projects)+(select count(*) from project_commercials)$q$,'n=0'],
 ['lead cannot decide leave without the leave grant','m',$q$select decide_leave('{t}','{l1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['lead cannot decide someone else''s timesheet','m',$q$select decide_timesheet('{s2}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['lead cannot approve their own timesheet','m',$q$select decide_timesheet('{s3}',2,'approve','mine',true)$q$,'err:NOT_AUTHORISED'],
 ['the person cannot approve their own timesheet','w',$q$select decide_timesheet('{s1}',2,'approve','mine',true)$q$,'err:NOT_AUTHORISED'],
 ['another employee cannot decide it','w2',$q$select decide_timesheet('{s1}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot decide it','r',$q$select decide_timesheet('{s1}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['another business cannot decide it','o',$q$select decide_timesheet('{s1}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['return needs a reason','m',$q$select decide_timesheet('{s1}',2,'return','  ')$q$,'err:RETURN_REASON_REQUIRED'],
 ['stale decision refused','m',$q$select decide_timesheet('{s1}',1,'approve')$q$,'err:STALE_RECORD'],
 ['lead returns the timesheet with a reason','m',$q$select decide_timesheet('{s1}',2,'return','Split Monday please')$q$,'ok'],
 ['it is returned by the lead','',$q$select count(*) from timesheets where id='{s1}' and status='returned' and decided_by='{m}' and return_reason='Split Monday please'$q$,'n=1'],
 ['history records the line manager route','',$q$select count(*) from timesheet_events where timesheet_id='{s1}' and action='returned' and actor_id='{m}' and detail->>'via'='line_manager'$q$,'n=1'],
 ['a returned timesheet cannot be decided again','m',$q$select decide_timesheet('{s1}',3,'approve')$q$,'err:NOT_SUBMITTED'],
 ['resubmit (fixture)','',$q$update timesheets set status='submitted',submitted_at=now() where id='{s1}'$q$,'rows=1'],
 ['lead approves the resubmission','m',$q$select decide_timesheet('{s1}',4,'approve')$q$,'ok'],
 ['approved, locked and not a self-approval','',$q$select count(*) from timesheets where id='{s1}' and status='approved' and decided_by='{m}' and not self_approved$q$,'n=1'],
 ['approved time cannot be reopened by the lead','m',$q$select decide_timesheet('{s1}',5,'return','again')$q$,'err:NOT_SUBMITTED'],
 ['owner approval still works as before','u',$q$select decide_timesheet('{s2}',2,'approve')$q$,'ok'],
 ['owner approval is not marked as line manager','',$q$select count(*) from timesheet_events where timesheet_id='{s2}' and action='approved' and detail ? 'via'$q$,'n=0'],
 -- ===== leave grant only =====
 ['owner swaps to the leave grant only','u',$q$select set_line_manager('{t}','{ew}','{em}',true,false,1)$q$,'ok'],
 ['timesheet grant revoked at once','m',$q$select decide_timesheet('{s5}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['no timesheets waiting for the lead now','m',$q$select (approval_summary('{t}')->>'timesheets')::int+jsonb_array_length(approval_inbox('{t}')->'timesheets')$q$,'n=0'],
 ['one leave request waiting','m',$q$select (approval_summary('{t}')->>'leave')::int$q$,'n=1'],
 ['inbox shows the dates, hours and note','m',$q$select count(*) from jsonb_array_elements(approval_inbox('{t}')->'leave') x where x->>'id'='{l1}' and x->>'starts_on'='{f0}' and x->>'ends_on'='{f1}' and (x->>'hours')::numeric=16 and x->>'note'='Family visit'$q$,'n=1'],
 ['inbox does not carry the entitlement','m',$q$select count(*) where approval_inbox('{t}')::text like '%entitlement%'$q$,'n=0'],
 ['stale leave decision refused','m',$q$select decide_leave('{t}','{l1}',true,'',9)$q$,'err:STALE_RECORD'],
 ['decline needs a reason','m',$q$select decide_leave('{t}','{l1}',false,' ',1)$q$,'err:LEAVE_REASON_REQUIRED'],
 ['lead cannot decide another person''s leave','m',$q$select decide_leave('{t}','{l2}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['lead cannot decide their own leave','m',$q$select decide_leave('{t}','{l3}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['the person cannot decide their own leave','w',$q$select decide_leave('{t}','{l1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot decide leave','r',$q$select decide_leave('{t}','{l1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['another business cannot decide leave','o',$q$select decide_leave('{t}','{l1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['lead approves the leave','m',$q$select decide_leave('{t}','{l1}',true,'',1)$q$,'ok'],
 ['it is booked by the lead','',$q$select count(*) from leave_requests where id='{l1}' and status='approved' and decided_by='{m}'$q$,'n=1'],
 ['it cannot be decided twice','m',$q$select decide_leave('{t}','{l1}',false,'changed my mind',2)$q$,'err:LEAVE_NOT_PENDING'],
 ['cancelling booked leave stays with Owner/Admins','m',$q$select cancel_leave('{t}','{l1}','no',2)$q$,'err:NOT_AUTHORISED'],
 ['lead still cannot read leave records','m',$q$select count(*) from leave_requests where employee_id='{ew}'$q$,'n=0'],
 ['owner still decides other leave','u',$q$select decide_leave('{t}','{l2}',true,'',1)$q$,'ok'],
 ['owner still cannot decide their own (none pending, lead''s is decided by owner)','u',$q$select decide_leave('{t}','{l3}',false,'Busy week',1)$q$,'ok'],
 ['over-entitlement request (fixture)','',$q$insert into leave_requests(id,tenant_id,employee_id,period_id,starts_on,ends_on,hours,day_hours) values('{l4}','{t}','{ew}','{lp1}','{f2}','{f3}',16,'[]')$q$,'ok'],
 ['entitlement check applies to the lead too','m',$q$select decide_leave('{t}','{l4}',true,'',1)$q$,'err:LEAVE_OVERBOOKED'],
 ['lead declines it with a reason','m',$q$select decide_leave('{t}','{l4}',false,'Over allowance',1)$q$,'ok'],
 -- ===== module off, inactive manager, suspended login, reassignment, removal =====
 ['owner gives both grants','u',$q$select set_line_manager('{t}','{ew}','{em}',true,true,2)$q$,'ok'],
 ['another pending request (fixture)','',$q$insert into leave_requests(id,tenant_id,employee_id,period_id,starts_on,ends_on,hours,day_hours) values('{l5}','{t}','{ew}','{lp1}','{f4}','{f4}',4,'[]')$q$,'ok'],
 ['both kinds waiting','m',$q$select (approval_summary('{t}')->>'timesheets')::int+(approval_summary('{t}')->>'leave')::int$q$,'n=2'],
 ['Time switched off (fixture)','',$q$update tenant_modules set enabled=false where tenant_id='{t}' and module_id='timesheets'$q$,'rows=1'],
 ['with Time off no timesheets are offered','m',$q$select (approval_summary('{t}')->>'timesheets')::int+jsonb_array_length(approval_inbox('{t}')->'timesheets')$q$,'n=0'],
 ['with Time off a timesheet cannot be decided','m',$q$select decide_timesheet('{s5}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['with Time off the owner cannot decide one either','u',$q$select decide_timesheet('{s5}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['with Time off leave is still offered','m',$q$select (approval_summary('{t}')->>'leave')::int$q$,'n=1'],
 ['Time switched back on (fixture)','',$q$update tenant_modules set enabled=true where tenant_id='{t}' and module_id='timesheets'$q$,'rows=1'],
 ['lead made inactive (fixture)','',$q$update employees set active=false where id='{em}'$q$,'rows=1'],
 ['inactive lead cannot decide a timesheet','m',$q$select decide_timesheet('{s5}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['inactive lead cannot decide leave','m',$q$select decide_leave('{t}','{l5}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['inactive lead is offered nothing','m',$q$select (approval_summary('{t}')->>'timesheets')::int+(approval_summary('{t}')->>'leave')::int+jsonb_array_length(approval_inbox('{t}')->'timesheets')+jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=0'],
 ['inactive lead is not an approver','m',$q$select count(*) where (approval_summary('{t}')->>'approver')::boolean$q$,'n=0'],
 ['lead made active again (fixture)','',$q$update employees set active=true where id='{em}'$q$,'rows=1'],
 ['lead login suspended (fixture)','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{m}'$q$,'rows=1'],
 ['suspended lead cannot decide a timesheet','m',$q$select decide_timesheet('{s5}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['suspended lead cannot decide leave','m',$q$select decide_leave('{t}','{l5}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['suspended lead gets no inbox','m',$q$select approval_inbox('{t}')$q$,'err:NOT_AUTHORISED'],
 ['lead login restored (fixture)','',$q$update tenant_memberships set status='active' where tenant_id='{t}' and user_id='{m}'$q$,'rows=1'],
 ['owner reassigns the person to the resource manager','u',$q$select set_line_manager('{t}','{ew}','{er}',true,true,3)$q$,'ok'],
 ['previous lead cannot decide a timesheet','m',$q$select decide_timesheet('{s5}',2,'approve')$q$,'err:NOT_AUTHORISED'],
 ['previous lead cannot decide leave','m',$q$select decide_leave('{t}','{l5}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['previous lead is offered nothing','m',$q$select jsonb_array_length(approval_inbox('{t}')->'timesheets')+jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=0'],
 ['new line manager is offered both','r',$q$select jsonb_array_length(approval_inbox('{t}')->'timesheets')+jsonb_array_length(approval_inbox('{t}')->'leave')$q$,'n=2'],
 ['being a line manager does not let them assign','r',$q$select set_line_manager('{t}','{ew2}','{er}',true,true,null)$q$,'err:NOT_AUTHORISED'],
 ['or change their own grants','r',$q$update line_managers set approve_leave=true where tenant_id='{t}'$q$,'err:permission denied'],
 ['or read leave records','r',$q$select (select count(*) from leave_requests)+(select count(*) from leave_periods)$q$,'n=0'],
 ['or decide other people''s leave','r',$q$select decide_leave('{t}','{l3}',true,'',2)$q$,'err:NOT_AUTHORISED'],
 ['new line manager approves the timesheet','r',$q$select decide_timesheet('{s5}',2,'approve')$q$,'ok'],
 ['owner removes the line manager','u',$q$select set_line_manager('{t}','{ew}',null,false,false,4)$q$,'ok'],
 ['removed line manager cannot decide leave','r',$q$select decide_leave('{t}','{l5}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['removed line manager is not an approver','r',$q$select count(*) where (approval_summary('{t}')->>'approver')::boolean$q$,'n=0'],
 ['nothing is left assigned','',$q$select count(*) from line_managers where tenant_id='{t}'$q$,'n=0'],
 ['removing again is harmless','u',$q$select set_line_manager('{t}','{ew}',null,false,false,null)$q$,'ok'],
 ['every change is in the audit history','',$q$select count(*) from audit_log where tenant_id='{t}' and record_table='line_managers' and actor_id='{u}'$q$,'n=5'],
 ['removal recorded what was removed','',$q$select count(*) from audit_log where tenant_id='{t}' and record_table='line_managers' and action='delete' and old_values->>'manager_employee_id'='{er}'$q$,'n=1'],
 ['owner still decides the remaining leave','u',$q$select decide_leave('{t}','{l5}',false,'Not this week',1)$q$,'ok'],
 ['the other business was never touched','',$q$select (select count(*) from line_managers where tenant_id='{t2}')+(select count(*) from audit_log where tenant_id='{t2}' and record_table='line_managers')$q$,'n=0']
 ];
begin
 for k in 0..6 loop
  ids := ids || jsonb_build_object('m' || k, (m + k)::text, 'n' || k, (m + 7 + k)::text, 'f' || k, (m + 42 + k)::text);
 end loop;
 ids := ids || jsonb_build_object('ps', (m - 100)::text, 'pe', (m + 300)::text);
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
