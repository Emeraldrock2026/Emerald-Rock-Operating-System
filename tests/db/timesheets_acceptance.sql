-- Time: weekly timesheets, approval and client worklog. Isolated fixtures only; the final
-- RESULT exception rolls everything back, so no real business data changes.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000ae02';
 t2 uuid:='00000000-0000-0000-0000-00000000ae03';
 u uuid:='10000000-0000-0000-0000-00000000ae02';  -- owner, linked
 u2 uuid:='10000000-0000-0000-0000-00000000ae06'; -- second owner (added later)
 w uuid:='10000000-0000-0000-0000-00000000ae03';  -- employee, linked
 r uuid:='10000000-0000-0000-0000-00000000ae04';  -- resource manager, linked
 x uuid:='10000000-0000-0000-0000-00000000ae05';  -- employee login with no person record
 o uuid:='10000000-0000-0000-0000-00000000ae07';  -- owner of another business
 eo uuid:='20000000-0000-0000-0000-00000000ae02';
 ew uuid:='20000000-0000-0000-0000-00000000ae03';
 er uuid:='20000000-0000-0000-0000-00000000ae04';
 c uuid:='30000000-0000-0000-0000-00000000ae02';
 p uuid:='40000000-0000-0000-0000-00000000ae02';  -- active, w planned on it
 p2 uuid:='40000000-0000-0000-0000-00000000ae03'; -- active, w not planned
 pd uuid:='40000000-0000-0000-0000-00000000ae04'; -- draft
 wk date:='2026-12-14';
 s uuid; so uuid; l1 uuid; l2 uuid; ver int; n int; txt text; js jsonb;
 passes int:=0; fails text[]:='{}';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Time SQL acceptance','Time SQL','TSQ',true),(t2,'Time SQL other','Time other','TSO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@tsq.test','owner_admin','active',true),(t,w,'emp@tsq.test','employee','active',false),
  (t,r,'rm@tsq.test','resource_manager','active',false),(t,x,'unlinked@tsq.test','employee','active',false),
  (t2,o,'owner@tso.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'SQL Owner',u),(ew,t,'SQL Employee',w),(er,t,'SQL Manager',r);
 insert into clients(id,tenant_id,name) values(c,t,'SQL Client');
 insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values
  (p,t,'Planned project',c,'active','2026-11-10','2027-06-01'),(p2,t,'Other project',c,'active','2026-11-10','2027-06-01'),(pd,t,'Draft project',c,'draft','2026-11-10','2027-06-01');
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,p,wk,7.5),(t,ew,p,wk+1,4),(t,ew,p,wk+7,3);

 -- ===== Employee: generate, idempotence, edits =====
 perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform open_timesheet(t,wk+1,true);fails:=fails||'non-Monday week accepted';exception when others then if sqlerrm like 'BAD_WEEK%' then passes:=passes+1;else fails:=fails||('non-Monday: '||sqlerrm);end if;end;
 s:=open_timesheet(t,wk,true);
 select count(*) into n from timesheet_lines where timesheet_id=s;
 if n=2 then passes:=passes+1;else fails:=fails||('draft generated from this week''s plan only, lines='||n);end if;
 select sum(planned_hours)::text into txt from timesheet_lines where timesheet_id=s;if txt='11.50' then passes:=passes+1;else fails:=fails||('planned hours copied: '||coalesce(txt,'null'));end if;
 select id into l1 from timesheet_lines where timesheet_id=s and work_date=wk;
 select id into l2 from timesheet_lines where timesheet_id=s and work_date=wk+1;
 select version into ver from timesheets where id=s;
 -- manual change: Monday 6h with notes, split Monday 1.5h non-chargeable, internal admin 1h
 js:=jsonb_build_array(
  jsonb_build_object('id',l1,'work_date',wk,'kind','project_chargeable','project_id',p,'actual_hours',6,'private_note','SECRET-PRIVATE','client_narrative','Programme update'),
  jsonb_build_object('id',l2,'work_date',wk+1,'kind','project_chargeable','project_id',p,'actual_hours',4,'client_narrative',''),
  jsonb_build_object('work_date',wk,'kind','project_non_chargeable','project_id',p,'actual_hours',1.5,'client_narrative','Travel'),
  jsonb_build_object('work_date',wk+2,'kind','internal','internal_category','admin','actual_hours',1));
 ver:=save_timesheet(s,ver,js);
 select count(*) into n from timesheet_lines where timesheet_id=s;if n=4 then passes:=passes+1;else fails:=fails||'save adds split and internal lines';end if;
 perform open_timesheet(t,wk,true);perform open_timesheet(t,wk,true);
 select count(*) into n from timesheet_lines where timesheet_id=s;
 select actual_hours::text into txt from timesheet_lines where id=l1;
 if n=4 and txt='6.00' then passes:=passes+1;else fails:=fails||'repeat generation changed manual edits';end if;
 select count(*) into n from timesheet_events where timesheet_id=s and action='generated';if n=1 then passes:=passes+1;else fails:=fails||'generated more than once';end if;
 select count(*) into n from timesheets where tenant_id=t and employee_id=ew and week_start=wk;if n=1 then passes:=passes+1;else fails:=fails||'one timesheet per week';end if;
 select version into ver from timesheets where id=s;
 begin perform save_timesheet(s,ver-1,js);fails:=fails||'stale save accepted';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('id',l1,'work_date',wk,'kind','project_chargeable','project_id',p,'actual_hours',6)));fails:=fails||'planned line removed';exception when others then if sqlerrm like 'PLANNED_LINE_KEPT%' then passes:=passes+1;else fails:=fails||('remove planned: '||sqlerrm);end if;end;
 select jsonb_agg(jsonb_build_object('id',id,'work_date',work_date,'kind',kind,'project_id',project_id,'internal_category',internal_category,'actual_hours',actual_hours,'private_note',private_note,'client_narrative',client_narrative)) into js from timesheet_lines where timesheet_id=s;
 begin perform save_timesheet(s,ver,js||jsonb_build_object('work_date',wk,'kind','project_chargeable','project_id',p2,'actual_hours',1));fails:=fails||'unplanned project accepted for employee';exception when others then if sqlerrm like 'PROJECT_NOT_YOURS%' then passes:=passes+1;else fails:=fails||('unplanned project: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,js||jsonb_build_object('work_date',wk+7,'kind','internal','internal_category','admin','actual_hours',1));fails:=fails||'date outside week accepted';exception when others then if sqlerrm like 'DATE_OUTSIDE_WEEK%' then passes:=passes+1;else fails:=fails||('outside week: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,js||jsonb_build_object('work_date',wk,'kind','internal','internal_category','admin','actual_hours',25));fails:=fails||'25 hours accepted';exception when others then if sqlerrm like 'BAD_HOURS%' then passes:=passes+1;else fails:=fails||('25h: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,js||jsonb_build_object('work_date',wk,'kind','internal','internal_category','admin','actual_hours',17));fails:=fails||'day over 24 accepted';exception when others then if sqlerrm like 'DAY_OVER_24%' then passes:=passes+1;else fails:=fails||('day total: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,js||jsonb_build_object('work_date',wk,'kind','internal','internal_category','golf','actual_hours',1));fails:=fails||'unknown category accepted';exception when others then passes:=passes+1;end;
 begin perform save_timesheet(s,ver,js||jsonb_build_object('work_date',wk,'kind','project_chargeable','project_id',p2,'internal_category',null,'actual_hours',-1));fails:=fails||'negative hours accepted';exception when others then if sqlerrm like 'BAD_HOURS%' then passes:=passes+1;else fails:=fails||('negative: '||sqlerrm);end if;end;
 select count(*) into n from timesheet_lines where timesheet_id=s;if n=4 then passes:=passes+1;else fails:=fails||'refused saves left partial changes';end if;
 begin perform submit_timesheet(s,ver);fails:=fails||'submitted without narrative';exception when others then if sqlerrm like 'NARRATIVE_REQUIRED%' then passes:=passes+1;else fails:=fails||('narrative: '||sqlerrm);end if;end;
 begin update timesheets set status='approved' where id=s;get diagnostics n=row_count;if n=0 then passes:=passes+1;else fails:=fails||'employee approved by direct update';end if;exception when others then passes:=passes+1;end;
 begin update timesheet_lines set actual_hours=1 where id=l1;get diagnostics n=row_count;if n=0 then passes:=passes+1;else fails:=fails||'direct line update allowed';end if;exception when others then passes:=passes+1;end;
 begin insert into timesheets(tenant_id,employee_id,week_start) values(t,ew,wk+7);fails:=fails||'direct timesheet insert allowed';exception when others then passes:=passes+1;end;
 js:=(select jsonb_agg(case when e->>'id'=l2::text then e||jsonb_build_object('client_narrative','Site visit') else e end) from jsonb_array_elements(js) e);
 ver:=save_timesheet(s,ver,js);
 ver:=submit_timesheet(s,ver);
 select status into txt from timesheets where id=s;if txt='submitted' then passes:=passes+1;else fails:=fails||'submit';end if;
 begin perform save_timesheet(s,ver,js);fails:=fails||'saved after submission';exception when others then if sqlerrm like 'TIMESHEET_LOCKED%' then passes:=passes+1;else fails:=fails||('locked save: '||sqlerrm);end if;end;
 begin perform decide_timesheet(s,ver,'approve');fails:=fails||'employee approved own time';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee approve: '||sqlerrm);end if;end;
 begin perform client_worklog(t,wk,wk+6);fails:=fails||'employee read worklog';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee worklog: '||sqlerrm);end if;end;
 ver:=recall_timesheet(s,ver);
 select status into txt from timesheets where id=s;if txt='draft' then passes:=passes+1;else fails:=fails||'recall';end if;
 ver:=submit_timesheet(s,ver);
 execute 'reset role';

 -- ===== Resource Manager: no access to others' time, no approval, worklog only =====
 perform set_config('request.jwt.claims',json_build_object('sub',r,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from timesheets where id=s;if n=0 then passes:=passes+1;else fails:=fails||'RM sees another person''s timesheet';end if;
 select count(*) into n from timesheet_lines where timesheet_id=s;if n=0 then passes:=passes+1;else fails:=fails||'RM sees another person''s lines';end if;
 begin perform decide_timesheet(s,ver,'approve');fails:=fails||'RM approved';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('RM approve: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,'[]');fails:=fails||'RM saved another person''s time';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('RM save: '||sqlerrm);end if;end;
 select count(*) into n from client_worklog(t,wk,wk+6);if n=0 then passes:=passes+1;else fails:=fails||'unapproved time in worklog';end if;
 execute 'reset role';

 -- ===== Unlinked login and other business =====
 perform set_config('request.jwt.claims',json_build_object('sub',x,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform open_timesheet(t,wk,true);fails:=fails||'unlinked login got a timesheet';exception when others then if sqlerrm like 'NOT_LINKED%' then passes:=passes+1;else fails:=fails||('unlinked: '||sqlerrm);end if;end;
 select count(*) into n from timesheets where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'unlinked login sees timesheets';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from timesheets where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'other business sees timesheets';end if;
 select count(*) into n from timesheet_events where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'other business sees history';end if;
 begin perform open_timesheet(t,wk,false);fails:=fails||'other business opened timesheet';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('other open: '||sqlerrm);end if;end;
 begin perform decide_timesheet(s,ver,'approve');fails:=fails||'other business approved';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('other approve: '||sqlerrm);end if;end;
 begin perform client_worklog(t,wk,wk+6);fails:=fails||'other business read worklog';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('other worklog: '||sqlerrm);end if;end;
 execute 'reset role';

 -- ===== Owner/Admin: return with reason, resubmission, approval, lock =====
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from timesheet_lines where timesheet_id=s;if n=4 then passes:=passes+1;else fails:=fails||'owner reads submitted lines';end if;
 begin perform decide_timesheet(s,ver,'return','  ');fails:=fails||'returned without reason';exception when others then if sqlerrm like 'RETURN_REASON_REQUIRED%' then passes:=passes+1;else fails:=fails||('return reason: '||sqlerrm);end if;end;
 begin perform decide_timesheet(s,ver-1,'approve');fails:=fails||'stale approval accepted';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale approve: '||sqlerrm);end if;end;
 begin perform save_timesheet(s,ver,'[]');fails:=fails||'owner edited another person''s time';exception when others then if sqlerrm like 'NOT_AUTHORISED%' or sqlerrm like 'TIMESHEET_LOCKED%' then passes:=passes+1;else fails:=fails||('owner edit: '||sqlerrm);end if;end;
 ver:=decide_timesheet(s,ver,'return','Split Tuesday please');
 select status||'|'||return_reason into txt from timesheets where id=s;if txt='returned|Split Tuesday please' then passes:=passes+1;else fails:=fails||'return with reason';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 ver:=save_timesheet(s,ver,js);
 ver:=submit_timesheet(s,ver);
 select status into txt from timesheets where id=s;if txt='submitted' then passes:=passes+1;else fails:=fails||'resubmit after return';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 ver:=decide_timesheet(s,ver,'approve');
 select status||'|'||self_approved::text into txt from timesheets where id=s;if txt='approved|false' then passes:=passes+1;else fails:=fails||'approve';end if;
 begin perform decide_timesheet(s,ver,'return','again');fails:=fails||'approved timesheet returned';exception when others then if sqlerrm like 'NOT_SUBMITTED%' then passes:=passes+1;else fails:=fails||('re-decide: '||sqlerrm);end if;end;
 select count(*) into n from client_worklog(t,wk,wk+6);if n=3 then passes:=passes+1;else fails:=fails||('worklog approved project lines, n='||n);end if;
 select count(*) into n from client_worklog(t,wk,wk+6) wl where to_jsonb(wl)::text like '%SECRET-PRIVATE%';if n=0 then passes:=passes+1;else fails:=fails||'private note in worklog';end if;
 select count(*) into n from client_worklog(t,wk,wk+6,p2);if n=0 then passes:=passes+1;else fails:=fails||'worklog project filter';end if;
 begin perform client_worklog(t,wk+6,wk);fails:=fails||'reversed range accepted';exception when others then if sqlerrm like 'BAD_RANGE%' then passes:=passes+1;else fails:=fails||('range: '||sqlerrm);end if;end;

 -- ===== Owner's own time and explicit self-approval =====
 so:=open_timesheet(t,wk,true);
 select count(*) into n from timesheet_lines where timesheet_id=so;if n=0 then passes:=passes+1;else fails:=fails||'owner draft took someone else''s plan';end if;
 select version into ver from timesheets where id=so;
 begin perform save_timesheet(so,ver,jsonb_build_array(jsonb_build_object('work_date',wk,'kind','project_chargeable','project_id',pd,'actual_hours',2,'client_narrative','x')));fails:=fails||'draft project accepted';exception when others then if sqlerrm like 'PROJECT_NOT_BOOKABLE%' then passes:=passes+1;else fails:=fails||('draft project: '||sqlerrm);end if;end;
 ver:=save_timesheet(so,ver,jsonb_build_array(jsonb_build_object('work_date',wk,'kind','project_chargeable','project_id',p2,'actual_hours',8,'client_narrative','Owner review')));
 ver:=submit_timesheet(so,ver);
 begin perform decide_timesheet(so,ver,'approve');fails:=fails||'silent self-approval';exception when others then if sqlerrm like 'SELF_APPROVAL_CONFIRM%' then passes:=passes+1;else fails:=fails||('silent self: '||sqlerrm);end if;end;
 begin perform decide_timesheet(so,ver,'approve','',true);fails:=fails||'self-approval without reason';exception when others then if sqlerrm like 'SELF_APPROVAL_CONFIRM%' then passes:=passes+1;else fails:=fails||('self no reason: '||sqlerrm);end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values(t,u2,'owner2@tsq.test','owner_admin','active',true);
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform decide_timesheet(so,ver,'approve','Solo founder',true);fails:=fails||'self-approval with another Owner/Admin present';exception when others then if sqlerrm like 'SELF_APPROVAL_NOT_ALLOWED%' then passes:=passes+1;else fails:=fails||('self with other admin: '||sqlerrm);end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update tenant_memberships set status='suspended' where tenant_id=t and user_id=u2;
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 ver:=decide_timesheet(so,ver,'approve','Solo founder; no other approver',true);
 select status||'|'||self_approved::text||'|'||self_approval_reason into txt from timesheets where id=so;if txt='approved|true|Solo founder; no other approver' then passes:=passes+1;else fails:=fails||'explicit self-approval';end if;
 select count(*) into n from timesheet_events where timesheet_id=so and action='self_approved' and actor_id=u and detail->>'reason'='Solo founder; no other approver';if n=1 then passes:=passes+1;else fails:=fails||'self-approval recorded in history';end if;
 select count(*) into n from audit_log where tenant_id=t and category='timesheet' and record_table='timesheets' and record_id=so::text and (new_values->>'self_approved')::boolean;if n=1 then passes:=passes+1;else fails:=fails||'self-approval audited';end if;
 select count(*) into n from audit_log where tenant_id=t and category='timesheet' and record_table='timesheet_lines';if n>=5 then passes:=passes+1;else fails:=fails||'line changes audited';end if;
 select count(*) into n from timesheet_events where timesheet_id=s and action in('created','generated','saved','submitted','recalled','returned','approved');if n>=9 then passes:=passes+1;else fails:=fails||('history complete, n='||n);end if;
 execute 'reset role';

 -- ===== Locks hold even for privileged writers; history is append-only =====
 perform set_config('request.jwt.claims','',true);
 begin update timesheets set status='draft' where id=s;fails:=fails||'approved timesheet reopened';exception when others then if sqlerrm like 'TIMESHEET_LOCKED%' then passes:=passes+1;else fails:=fails||('reopen: '||sqlerrm);end if;end;
 begin update timesheet_lines set actual_hours=1 where id=l1;fails:=fails||'approved line changed';exception when others then if sqlerrm like 'TIMESHEET_LOCKED%' then passes:=passes+1;else fails:=fails||('line lock: '||sqlerrm);end if;end;
 begin delete from timesheet_lines where id=l1;fails:=fails||'approved line deleted';exception when others then if sqlerrm like 'TIMESHEET_LOCKED%' then passes:=passes+1;else fails:=fails||('line delete: '||sqlerrm);end if;end;
 begin update timesheet_events set action='saved' where timesheet_id=s;fails:=fails||'history rewritten';exception when others then passes:=passes+1;end;
 select count(*) into n from allocations where tenant_id=t and employee_id=ew and hours in(7.5,4,3);if n=3 then passes:=passes+1;else fails:=fails||'plan changed by timesheet';end if;

 -- ===== Module switched off: nothing readable or writable =====
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from timesheets where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'timesheets readable with module off';end if;
 begin perform open_timesheet(t,wk+7,false);fails:=fails||'opened with module off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('module off open: '||sqlerrm);end if;end;
 begin perform client_worklog(t,wk,wk+6);fails:=fails||'worklog with module off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('module off worklog: '||sqlerrm);end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
