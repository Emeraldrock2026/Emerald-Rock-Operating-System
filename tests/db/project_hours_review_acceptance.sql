-- Restricted project hours review, planner-to-Time handoff and leave. Isolated fixtures only; the final
-- RESULT exception rolls everything back, so no real business data changes.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000af02';
 t2 uuid:='00000000-0000-0000-0000-00000000af03';
 u uuid:='10000000-0000-0000-0000-00000000af02';  -- owner, linked, solo
 rc uuid:='10000000-0000-0000-0000-00000000af03'; -- resource manager WITH commercial grant
 r uuid:='10000000-0000-0000-0000-00000000af04';  -- resource manager without the grant
 w uuid:='10000000-0000-0000-0000-00000000af05';  -- employee, linked
 w2 uuid:='10000000-0000-0000-0000-00000000af06'; -- second employee, linked
 o uuid:='10000000-0000-0000-0000-00000000af07';  -- owner of another business
 eo uuid:='20000000-0000-0000-0000-00000000af02';
 ew uuid:='20000000-0000-0000-0000-00000000af05';
 ew2 uuid:='20000000-0000-0000-0000-00000000af06';
 p uuid:='40000000-0000-0000-0000-00000000af02';  -- budget 10 h
 pz uuid:='40000000-0000-0000-0000-00000000af03'; -- budget 0 h
 pm uuid:='40000000-0000-0000-0000-00000000af04'; -- no commercial row
 pn uuid:='40000000-0000-0000-0000-00000000af05'; -- commercial row, budget hours empty, no time
 q uuid:='40000000-0000-0000-0000-00000000af06';  -- other business
 w1 date:='2026-11-30'; w2d date:='2026-12-07'; w3 date:='2026-12-14'; w4 date:='2026-12-21';
 s uuid; ver int; n int; txt text; rec record;
 passes int:=0; fails text[]:='{}';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Hours review SQL acceptance','Hours SQL','HRQ',true),(t2,'Hours review SQL other','Hours other','HRO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@hrq.test','owner_admin','active',true),(t,rc,'rmc@hrq.test','resource_manager','active',true),
  (t,r,'rm@hrq.test','resource_manager','active',false),(t,w,'emp@hrq.test','employee','active',false),
  (t,w2,'emp2@hrq.test','employee','active',false),(t2,o,'owner@hro.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'SQL Owner',u),(ew,t,'SQL Employee',w),(ew2,t,'SQL Employee Two',w2);
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date) values
  (p,t,'Budgeted','active','2026-11-01','2027-06-01'),(pz,t,'Zero budget','active','2026-11-01','2027-06-01'),
  (pm,t,'No budget','active','2026-11-01','2027-06-01'),(pn,t,'Empty budget','active','2026-11-01','2027-06-01'),
  (q,t2,'Other business project','active','2026-11-01','2027-06-01');
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values(p,t,99999,10),(pz,t,null,0),(pn,t,null,null);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,p,w3,7.5),(t,ew,p,w3+1,4),(t,ew2,p,w3,6);

 -- ===== Owner records time in four states =====
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',8,'client_narrative','Programme'),
  jsonb_build_object('work_date',w1+1,'kind','project_non_chargeable','project_id',p,'actual_hours',4,'client_narrative','Travel'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',pz,'actual_hours',1,'client_narrative','Call'),
  jsonb_build_object('work_date',w1+3,'kind','internal','internal_category','leave','actual_hours',7.5,'private_note','SECRET-LEAVE')));
 ver:=submit_timesheet(s,ver);
 ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 s:=open_timesheet(t,w2d,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w2d,'kind','project_chargeable','project_id',p,'actual_hours',3,'client_narrative','Review')));
 ver:=submit_timesheet(s,ver);
 s:=open_timesheet(t,w3,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w3,'kind','project_chargeable','project_id',p,'actual_hours',2,'client_narrative','Draft'),
  jsonb_build_object('work_date',w3,'kind','project_non_chargeable','project_id',pm,'actual_hours',5)));
 s:=open_timesheet(t,w4,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w4,'kind','project_chargeable','project_id',p,'actual_hours',1.5,'client_narrative','Returned')));
 ver:=submit_timesheet(s,ver);
 ver:=decide_timesheet(s,ver,'return','Check hours');

 -- ===== Owner reads the review =====
 select * into rec from project_hours_review(t) x where x.project_id=p;
 if rec.budget_hours=10 and rec.approved_chargeable=8 and rec.approved_non_chargeable=4 and rec.approved_hours=12 then passes:=passes+1;else fails:=fails||'approved chargeable/non-chargeable breakdown';end if;
 if rec.remaining_hours=-2 then passes:=passes+1;else fails:=fails||('overrun shown as signed remaining: '||coalesce(rec.remaining_hours::text,'null'));end if;
 if rec.draft_hours=2 and rec.submitted_hours=3 and rec.returned_hours=1.5 then passes:=passes+1;else fails:=fails||'unapproved hours kept separate';end if;
 if rec.first_approved_date=w1 and rec.last_approved_date=w1+1 then passes:=passes+1;else fails:=fails||'approved date range';end if;
 select * into rec from project_hours_review(t) x where x.project_id=pz;
 if rec.budget_hours is not null and rec.budget_hours=0 and rec.approved_hours=1 and rec.remaining_hours=-1 then passes:=passes+1;else fails:=fails||'zero budget is a real budget';end if;
 select * into rec from project_hours_review(t) x where x.project_id=pm;
 if rec.budget_hours is null and rec.remaining_hours is null and rec.approved_hours=0 and rec.draft_hours=5 then passes:=passes+1;else fails:=fails||'missing budget distinct from zero';end if;
 select count(*) into n from project_hours_review(t);if n=3 then passes:=passes+1;else fails:=fails||('list holds projects with a budget or time, n='||n);end if;
 select count(*) into n from project_hours_review(t,pn) x where x.budget_hours is null and x.remaining_hours is null and x.approved_hours=0;if n=1 then passes:=passes+1;else fails:=fails||'empty budget hours reported as not set';end if;
 select sum(approved_hours)::text into txt from project_hours_review(t);if txt::numeric=13 then passes:=passes+1;else fails:=fails||('leave counted as project hours: '||txt);end if;
 select count(*) into n from project_hours_review(t) x where to_jsonb(x)::text like '%SECRET%' or to_jsonb(x)::text like '%99999%' or to_jsonb(x) ? 'agreed_fee' or to_jsonb(x) ? 'private_note';
 if n=0 then passes:=passes+1;else fails:=fails||'private note or fee in review';end if;
 select count(*) into n from project_hours_review(t,p);if n=1 then passes:=passes+1;else fails:=fails||'single project filter';end if;
 begin perform project_hours_review(t,q);fails:=fails||'other business project accepted';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cross-tenant project: '||sqlerrm);end if;end;
 begin perform project_hours_review(t2);fails:=fails||'owner read another business';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cross-tenant: '||sqlerrm);end if;end;
 select count(*) into n from client_worklog(t,w1,w1+6,p);if n=2 then passes:=passes+1;else fails:=fails||('worklog link: approved lines for the project and dates, n='||n);end if;
 select count(*) into n from client_worklog(t,w1,w4+6) x where to_jsonb(x)::text like '%SECRET%' or x.work_date>=w2d;if n=0 then passes:=passes+1;else fails:=fails||'worklog shows unapproved time or private notes';end if;
 execute 'reset role';

 -- ===== Resource Manager with the commercial grant =====
 perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from project_hours_review(t);if n=3 then passes:=passes+1;else fails:=fails||'granted RM refused';end if;
 select count(*) into n from timesheets where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'granted RM sees individual timesheets';end if;
 execute 'reset role';

 -- ===== Resource Manager without the grant: direct call refused, worklog access unchanged =====
 perform set_config('request.jwt.claims',json_build_object('sub',r,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform project_hours_review(t);fails:=fails||'RM without grant read review';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('RM no grant: '||sqlerrm);end if;end;
 begin perform project_hours_review(t,p);fails:=fails||'RM without grant read one project';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('RM no grant project: '||sqlerrm);end if;end;
 select count(*) into n from client_worklog(t,w1,w1+6);if n=3 then passes:=passes+1;else fails:=fails||('RM worklog access changed, n='||n);end if;
 select count(*) into n from project_commercials where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'RM without grant sees budgets';end if;
 execute 'reset role';

 -- ===== Employee: refused; planner-to-Time handoff once per person and Monday =====
 perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform project_hours_review(t);fails:=fails||'employee read review';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee: '||sqlerrm);end if;end;
 begin perform client_worklog(t,w1,w1+6);fails:=fails||'employee read worklog';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee worklog: '||sqlerrm);end if;end;
 s:=open_timesheet(t,w3,true);perform open_timesheet(t,w3,true);perform open_timesheet(t,w3,true);
 select count(*) into n from timesheets where tenant_id=t and employee_id=ew and week_start=w3;if n=1 then passes:=passes+1;else fails:=fails||'handoff made more than one timesheet';end if;
 select count(*),sum(planned_hours)::text into n,txt from timesheet_lines where timesheet_id=s;if n=2 and txt::numeric=11.5 then passes:=passes+1;else fails:=fails||('handoff copies this person''s plan once: '||n||' lines '||coalesce(txt,'null'));end if;
 select count(*) into n from timesheet_events where timesheet_id=s and action='generated';if n=1 then passes:=passes+1;else fails:=fails||'handoff ran more than once';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',w2,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=open_timesheet(t,w3,true);
 select count(*),sum(planned_hours)::text into n,txt from timesheet_lines where timesheet_id=s;if n=1 and txt::numeric=6 then passes:=passes+1;else fails:=fails||'second person got the wrong plan';end if;
 execute 'reset role';

 -- ===== Other business and signed-out callers =====
 perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform project_hours_review(t);fails:=fails||'other business read review';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('other business: '||sqlerrm);end if;end;
 begin perform project_hours_review(t,p);fails:=fails||'other business read project';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('other business project: '||sqlerrm);end if;end;
 select count(*) into n from project_hours_review(t2);if n=0 then passes:=passes+1;else fails:=fails||'other business sees foreign rows';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 execute 'set local role authenticated';
 begin perform project_hours_review(t);fails:=fails||'signed-out caller read review';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('signed out: '||sqlerrm);end if;end;
 execute 'reset role';

 -- ===== Module switches =====
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform project_hours_review(t);fails:=fails||'review with Commercial off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('commercial off: '||sqlerrm);end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id='commercial';
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform project_hours_review(t);fails:=fails||'review with Time off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('time off: '||sqlerrm);end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 select count(*) into n from project_commercials where tenant_id=t and project_id=p and budget_hours=10 and agreed_fee=99999;if n=1 then passes:=passes+1;else fails:=fails||'budget changed by the review';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
