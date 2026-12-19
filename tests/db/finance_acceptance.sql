-- Finance: employee cost and charge-out rates, and project fee performance. Isolated fixtures only; the final
-- RESULT exception rolls everything back, so no real business data changes.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f102';
 t2 uuid:='00000000-0000-0000-0000-00000000f103';
 u uuid:='10000000-0000-0000-0000-00000000f102';  -- owner, linked
 rc uuid:='10000000-0000-0000-0000-00000000f103'; -- resource manager WITH commercial grant
 r uuid:='10000000-0000-0000-0000-00000000f104';  -- resource manager without the grant
 w uuid:='10000000-0000-0000-0000-00000000f105';  -- employee, linked
 o uuid:='10000000-0000-0000-0000-00000000f107';  -- owner of another business
 su uuid:='10000000-0000-0000-0000-00000000f108'; -- suspended owner of this business
 eo uuid:='20000000-0000-0000-0000-00000000f102';
 ew uuid:='20000000-0000-0000-0000-00000000f105';
 eq uuid:='20000000-0000-0000-0000-00000000f107'; -- person in the other business
 p uuid:='40000000-0000-0000-0000-00000000f102';  -- fee 2000, budget 10 h
 pnb uuid:='40000000-0000-0000-0000-00000000f103'; -- only non-chargeable time
 pm uuid:='40000000-0000-0000-0000-00000000f104'; -- no commercial row
 pn uuid:='40000000-0000-0000-0000-00000000f105'; -- commercial row, fee and budget empty, no time
 pz uuid:='40000000-0000-0000-0000-00000000f106'; -- fee 0, budget 0, no time
 q uuid:='40000000-0000-0000-0000-00000000f109';  -- other business
 w1 date:='2026-11-30'; w2 date:='2026-12-07'; w3 date:='2026-12-14';
 s uuid; ver int; n int; txt text; rec record; r1 uuid; r2 uuid; r3 uuid; who uuid; audit_before bigint;
 passes int:=0; fails text:=''; -- failure messages, run together
begin
 perform set_config('request.jwt.claims','',true);
 select count(*) into audit_before from audit_log;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Finance SQL acceptance','Finance SQL','FNQ',true),(t2,'Finance SQL other','Finance other','FNO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@fnq.test','owner_admin','active',true),(t,rc,'rmc@fnq.test','resource_manager','active',true),
  (t,r,'rm@fnq.test','resource_manager','active',false),(t,w,'emp@fnq.test','employee','active',false),
  (t,su,'gone@fnq.test','owner_admin','suspended',true),(t2,o,'owner@fno.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'SQL Owner',u),(ew,t,'SQL Employee',w),(eq,t2,'Other Person',o);
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date) values
  (p,t,'Fee project','active','2026-11-01','2027-06-01'),(pnb,t,'Non-billable','active','2026-11-01','2027-06-01'),
  (pm,t,'No budget','active','2026-11-01','2027-06-01'),(pn,t,'Empty budget','active','2026-11-01','2027-06-01'),
  (pz,t,'Zero fee','active','2026-11-01','2027-06-01'),(q,t2,'Other business project','active','2026-11-01','2027-06-01');
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values(p,t,2000,10),(pnb,t,500,20),(pn,t,null,null),(pz,t,0,0);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,p,w1,3);

 -- ===== Gate =====
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if finance_admin(t) then passes:=passes+1;else fails:=fails||'owner is finance admin';end if;
 if finance_admin(t2) is false then passes:=passes+1;else fails:=fails||'owner is not finance admin of another business';end if;

 -- ===== Owner sets effective-dated rates =====
 r1:=set_employee_rate(t,eo,'2026-01-01',60000,6000,3000,1000,1400,100,'Opening');
 select * into rec from employee_rates where id=r1;
 if rec.annual_cost=70000 and rec.loaded_hourly_rate=50 and rec.version=1 and rec.created_by=u then passes:=passes+1;else fails:=fails||'derived annual cost and loaded rate';end if;
 r2:=set_employee_rate(t,eo,w2,70000,7000,3500,3500,1400,120);
 select * into rec from employee_rates where id=r2;
 if rec.annual_cost=84000 and rec.loaded_hourly_rate=60 then passes:=passes+1;else fails:=fails||'second dated rate';end if;
 select count(*) into n from employee_rates where tenant_id=t;if n=2 then passes:=passes+1;else fails:=fails||'owner reads rates';end if;
 -- validation
 begin perform set_employee_rate(t,eo,'2026-01-01',1,0,0,0,1,1);fails:=fails||'duplicate start date accepted';exception when others then if sqlerrm like 'RATE_DUPLICATE%' then passes:=passes+1;else fails:=fails||('duplicate: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',-1,0,0,0,1400,1);fails:=fails||'negative salary accepted';exception when others then if sqlerrm like 'RATE_NEGATIVE%' then passes:=passes+1;else fails:=fails||('negative salary: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',1,-0.01,0,0,1400,1);fails:=fails||'negative NI accepted';exception when others then if sqlerrm like 'RATE_NEGATIVE%' then passes:=passes+1;else fails:=fails||('negative NI: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',1,0,-5,0,1400,1);fails:=fails||'negative pension accepted';exception when others then if sqlerrm like 'RATE_NEGATIVE%' then passes:=passes+1;else fails:=fails||('negative pension: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',1,0,0,-5,1400,1);fails:=fails||'negative other accepted';exception when others then if sqlerrm like 'RATE_NEGATIVE%' then passes:=passes+1;else fails:=fails||('negative other: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',1,0,0,0,1400,-1);fails:=fails||'negative charge-out accepted';exception when others then if sqlerrm like 'RATE_NEGATIVE%' then passes:=passes+1;else fails:=fails||('negative charge: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',1,0,0,0,0,1);fails:=fails||'zero productive hours accepted';exception when others then if sqlerrm like 'RATE_HOURS%' then passes:=passes+1;else fails:=fails||('zero hours: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',1,0,0,0,-10,1);fails:=fails||'negative productive hours accepted';exception when others then if sqlerrm like 'RATE_HOURS%' then passes:=passes+1;else fails:=fails||('negative hours: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-02-01',null,0,0,0,1400,1);fails:=fails||'missing salary accepted';exception when others then if sqlerrm like 'RATE_INCOMPLETE%' then passes:=passes+1;else fails:=fails||('missing salary: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,null,1,0,0,0,1400,1);fails:=fails||'missing date accepted';exception when others then if sqlerrm like 'RATE_INCOMPLETE%' then passes:=passes+1;else fails:=fails||('missing date: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eq,'2026-02-01',1,0,0,0,1400,1);fails:=fails||'other business person accepted';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cross-tenant person: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t2,eq,'2026-02-01',1,0,0,0,1400,1);fails:=fails||'rate set in another business';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cross-tenant set: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-01-01',60000,6000,3000,1000,1400,100,'x',r1,99);fails:=fails||'stale correction accepted';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2026-01-01',60000,6000,3000,1000,1400,100,'x',r1,null);fails:=fails||'correction without version accepted';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('no version: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,w2,60000,6000,3000,1000,1400,100,'x',r1,1);fails:=fails||'correction onto an existing date accepted';exception when others then if sqlerrm like 'RATE_DUPLICATE%' then passes:=passes+1;else fails:=fails||('duplicate on correction: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,ew,'2026-01-01',60000,6000,3000,1000,1400,100,'x',r1,1);fails:=fails||'rate moved to another person';exception when others then if sqlerrm like 'RATE_NOT_FOUND%' then passes:=passes+1;else fails:=fails||('move person: '||sqlerrm);end if;end;
 begin perform remove_employee_rate(t,r1,99);fails:=fails||'stale removal accepted';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale removal: '||sqlerrm);end if;end;
 select count(*) into n from employee_rates where tenant_id=t and version=1;if n=2 then passes:=passes+1;else fails:=fails||'refused changes left rates untouched';end if;
 -- direct writes are refused even for the owner
 begin insert into employee_rates(tenant_id,employee_id,effective_from,annual_salary,annual_productive_hours,charge_out_rate) values(t,ew,'2026-01-01',1,1,1);fails:=fails||'direct insert accepted';exception when insufficient_privilege then passes:=passes+1;end;
 begin update employee_rates set charge_out_rate=1 where id=r1;fails:=fails||'direct update accepted';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from employee_rates where id=r1;fails:=fails||'direct delete accepted';exception when insufficient_privilege then passes:=passes+1;end;
 begin insert into employee_rate_changes(tenant_id,rate_id,employee_id,action) values(t,r1,eo,'added');fails:=fails||'direct history insert accepted';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from employee_rate_changes where tenant_id=t;fails:=fails||'direct history delete accepted';exception when insufficient_privilege then passes:=passes+1;end;

 -- ===== Time: owner records approved, draft and non-billable time =====
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',8,'client_narrative','Programme','private_note','SECRET-NOTE'),
  jsonb_build_object('work_date',w1+1,'kind','project_non_chargeable','project_id',p,'actual_hours',4,'client_narrative','Travel'),
  jsonb_build_object('work_date',w1+2,'kind','internal','internal_category','leave','actual_hours',8)));
 ver:=submit_timesheet(s,ver);ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 s:=open_timesheet(t,w2,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w2,'kind','project_chargeable','project_id',p,'actual_hours',2,'client_narrative','Review'),
  jsonb_build_object('work_date',w2+1,'kind','project_non_chargeable','project_id',pnb,'actual_hours',3),
  jsonb_build_object('work_date',w2+2,'kind','project_chargeable','project_id',pm,'actual_hours',1,'client_narrative','Call')));
 ver:=submit_timesheet(s,ver);ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 s:=open_timesheet(t,w3,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w3,'kind','project_chargeable','project_id',p,'actual_hours',5,'client_narrative','Draft')));

 -- ===== Performance: rates by work date, overrun, drafts excluded =====
 select * into rec from project_fee_performance(t) x where x.project_id=p;
 if rec.agreed_fee=2000 and rec.budget_hours=10 and rec.time_enabled then passes:=passes+1;else fails:=fails||'fee and budget returned';end if;
 if rec.approved_chargeable=10 and rec.approved_non_chargeable=4 and rec.approved_hours=14 then passes:=passes+1;else fails:=fails||('approved hours, drafts excluded: '||rec.approved_hours);end if;
 if rec.remaining_hours=-4 then passes:=passes+1;else fails:=fails||'overrun as signed remaining hours';end if;
 if rec.chargeable_value=1040 then passes:=passes+1;else fails:=fails||('chargeable value at work-date rate: '||coalesce(rec.chargeable_value::text,'null'));end if;
 if rec.labour_cost=720 then passes:=passes+1;else fails:=fails||('labour cost over all approved hours: '||coalesce(rec.labour_cost::text,'null'));end if;
 if rec.contribution=320 then passes:=passes+1;else fails:=fails||'indicative contribution';end if;
 if rec.unrated_hours=0 and rec.unrated_chargeable_hours=0 and rec.unrated_people=0 then passes:=passes+1;else fails:=fails||'no unrated hours';end if;
 if rec.first_approved_date=w1 and rec.last_approved_date=w2 then passes:=passes+1;else fails:=fails||'approved date range';end if;
 select * into rec from project_fee_performance(t) x where x.project_id=pnb;
 if rec.chargeable_value=0 and rec.labour_cost=180 and rec.contribution=-180 and rec.approved_chargeable=0 and rec.remaining_hours=17 then passes:=passes+1;else fails:=fails||'non-billable project: no value, cost counted, negative contribution';end if;
 select * into rec from project_fee_performance(t) x where x.project_id=pm;
 if rec.agreed_fee is null and rec.budget_hours is null and rec.remaining_hours is null and rec.chargeable_value=120 and rec.labour_cost=60 then passes:=passes+1;else fails:=fails||'missing fee and budget stay empty, not zero';end if;
 select count(*) into n from project_fee_performance(t);if n=4 then passes:=passes+1;else fails:=fails||('list holds projects with a fee, budget or approved time, n='||n);end if;
 select * into rec from project_fee_performance(t) x where x.project_id=pz;
 if rec.agreed_fee=0 and rec.budget_hours=0 and rec.remaining_hours=0 and rec.approved_hours=0 and rec.chargeable_value=0 then passes:=passes+1;else fails:=fails||'zero fee and budget are real values';end if;
 select count(*) into n from project_fee_performance(t,pn) x where x.agreed_fee is null and x.budget_hours is null and x.approved_hours=0;if n=1 then passes:=passes+1;else fails:=fails||'single project with empty commercials';end if;
 begin perform project_fee_performance(t,q);fails:=fails||'other business project accepted';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cross-tenant project: '||sqlerrm);end if;end;
 begin perform project_fee_performance(t2);fails:=fails||'other business performance read';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cross-tenant performance: '||sqlerrm);end if;end;
 select count(*) into n from project_fee_performance(t) x where to_jsonb(x)::text like '%SECRET%' or to_jsonb(x)::text like '%60000%' or to_jsonb(x) ? 'annual_salary';
 if n=0 then passes:=passes+1;else fails:=fails||'private note or salary in performance';end if;
 select sum(approved_hours) into n from project_fee_performance(t);if n=18 then passes:=passes+1;else fails:=fails||('leave counted as project hours: '||n);end if;

 -- ===== Employee time with no rate: totals withheld =====
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',3,'client_narrative','Survey')));
 ver:=submit_timesheet(s,ver);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select * into rec from project_fee_performance(t,p);
 if rec.approved_hours=14 and rec.chargeable_value=1040 then passes:=passes+1;else fails:=fails||'submitted time not counted';end if;
 ver:=decide_timesheet(s,ver,'approve',null,false);
 select * into rec from project_fee_performance(t,p);
 if rec.approved_hours=17 and rec.remaining_hours=-7 then passes:=passes+1;else fails:=fails||'approved employee hours counted';end if;
 if rec.chargeable_value is null and rec.labour_cost is null and rec.contribution is null then passes:=passes+1;else fails:=fails||'incomplete totals not withheld';end if;
 if rec.unrated_chargeable_hours=3 and rec.unrated_hours=3 and rec.unrated_people=1 then passes:=passes+1;else fails:=fails||'unrated hours and people reported';end if;
 -- a rate starting after the work date does not apply to it
 r3:=set_employee_rate(t,ew,'2026-12-01',28000,0,0,0,1400,80);
 select * into rec from project_fee_performance(t,p);
 if rec.chargeable_value is null and rec.unrated_hours=3 then passes:=passes+1;else fails:=fails||'later rate applied to earlier work';end if;
 -- correcting it to start earlier brings the hours in
 perform set_employee_rate(t,ew,'2026-11-01',28000,0,0,0,1400,80,'Corrected start',r3,1);
 select * into rec from project_fee_performance(t,p);
 if rec.chargeable_value=1280 and rec.labour_cost=780 and rec.contribution=500 and rec.unrated_hours=0 then passes:=passes+1;else fails:=fails||('corrected rate applied by work date: '||coalesce(rec.chargeable_value::text,'null')||'/'||coalesce(rec.labour_cost::text,'null'));end if;
 select version into n from employee_rates where id=r3;if n=2 then passes:=passes+1;else fails:=fails||'correction raises the version';end if;
 -- history
 select count(*) into n from employee_rate_changes where tenant_id=t;if n=4 then passes:=passes+1;else fails:=fails||('history rows, n='||n);end if;
 select count(*) into n from employee_rate_changes where rate_id=r3 and action='corrected' and old_values->>'effective_from'='2026-12-01' and new_values->>'effective_from'='2026-11-01' and changed_by=u;
 if n=1 then passes:=passes+1;else fails:=fails||'correction kept with old and new values';end if;
 perform remove_employee_rate(t,r3,2);
 select count(*) into n from employee_rate_changes where rate_id=r3 and action='removed' and old_values->>'annual_salary'='28000.00' and new_values is null;
 if n=1 then passes:=passes+1;else fails:=fails||'removal kept in history';end if;
 select * into rec from project_fee_performance(t,p);
 if rec.chargeable_value is null and rec.unrated_people=1 then passes:=passes+1;else fails:=fails||'removed rate still applied';end if;
 r3:=set_employee_rate(t,ew,'2026-11-01',28000,0,0,0,1400,80);

 -- ===== Denials: commercial manager, manager, employee, other owner, suspended owner =====
 foreach who in array array[rc,r,w,o,su] loop
  execute 'reset role';
  perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  if finance_admin(t) is false then passes:=passes+1;else fails:=fails||('finance_admin true for '||who);end if;
  select count(*) into n from employee_rates where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||('rates visible to '||who);end if;
  select count(*) into n from employee_rate_changes where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||('rate history visible to '||who);end if;
  begin perform project_fee_performance(t);fails:=fails||('performance read by '||who);exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('performance '||who||': '||sqlerrm);end if;end;
  begin perform project_fee_performance(t,p);fails:=fails||('single project performance read by '||who);exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('performance one '||who||': '||sqlerrm);end if;end;
  begin perform set_employee_rate(t,eo,'2027-01-01',1,0,0,0,1400,1);fails:=fails||('rate set by '||who);exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('set '||who||': '||sqlerrm);end if;end;
  begin perform set_employee_rate(t,eo,'2026-01-01',1,0,0,0,1400,1,'',r1,1);fails:=fails||('rate corrected by '||who);exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('correct '||who||': '||sqlerrm);end if;end;
  begin perform remove_employee_rate(t,r1,1);fails:=fails||('rate removed by '||who);exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('remove '||who||': '||sqlerrm);end if;end;
 end loop;
 -- signed-out caller
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 execute 'set local role anon';
 begin perform project_fee_performance(t);fails:=fails||'performance read signed out';exception when others then passes:=passes+1;end;
 begin perform count(*) from employee_rates;fails:=fails||'rates readable signed out';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform set_employee_rate(t,eo,'2027-01-01',1,0,0,0,1400,1);fails:=fails||'rate set signed out';exception when others then passes:=passes+1;end;
 -- prior commercial permissions are unchanged for the commercial resource manager
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from project_commercials where tenant_id=t;if n=4 then passes:=passes+1;else fails:=fails||'commercial manager lost fees and budgets';end if;
 select count(*) into n from project_hours_review(t);if n>=3 then passes:=passes+1;else fails:=fails||'commercial manager lost the hours review';end if;
 select count(*) into n from audit_log where tenant_id=t and (old_values::text like '%60000%' or new_values::text like '%60000%' or record_table like 'employee_rate%');
 if n=0 then passes:=passes+1;else fails:=fails||'payroll figures in the audit log a commercial manager can read';end if;

 -- ===== Nothing payroll-related in the shared audit log at all =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 select count(*) into n from audit_log where record_table like 'employee_rate%' or new_values ? 'annual_salary' or old_values ? 'annual_salary';
 if n=0 then passes:=passes+1;else fails:=fails||'rates written to audit_log';end if;
 begin update employee_rate_changes set action='added' where tenant_id=t;fails:=fails||'history edited';exception when others then if sqlerrm like 'RATE_HISTORY_LOCKED%' then passes:=passes+1;else fails:=fails||('history edit: '||sqlerrm);end if;end;
 begin delete from employee_rate_changes where tenant_id=t;fails:=fails||'history deleted';exception when others then if sqlerrm like 'RATE_HISTORY_LOCKED%' then passes:=passes+1;else fails:=fails||('history delete: '||sqlerrm);end if;end;
 select count(*) into n from employee_rates where tenant_id not in (t,t2);
 if n=0 then passes:=passes+1;else fails:=fails||'rates appeared in a real business';end if;

 -- ===== Time switched off: setup still works, budgets shown, hours and money unavailable =====
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select * into rec from project_fee_performance(t,p);
 if rec.time_enabled is false and rec.agreed_fee=2000 and rec.budget_hours=10 then passes:=passes+1;else fails:=fails||'budgets not shown with Time off';end if;
 if rec.approved_hours is null and rec.remaining_hours is null and rec.chargeable_value is null and rec.labour_cost is null and rec.contribution is null and rec.unrated_hours is null and rec.first_approved_date is null then passes:=passes+1;else fails:=fails||'hours or money returned with Time off';end if;
 select count(*) into n from project_fee_performance(t);if n=3 then passes:=passes+1;else fails:=fails||('Time off list holds projects with a fee or budget only, n='||n);end if;
 perform set_employee_rate(t,ew,'2027-01-01',30000,0,0,0,1400,85);
 select count(*) into n from employee_rates where tenant_id=t;if n=4 then passes:=passes+1;else fails:=fails||'rate setup blocked with Time off';end if;

 -- ===== Commercial switched off: everything refused, even for the owner =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id='timesheets';
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if finance_admin(t) is false then passes:=passes+1;else fails:=fails||'finance admin with Commercial off';end if;
 select count(*) into n from employee_rates where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'rates visible with Commercial off';end if;
 select count(*) into n from employee_rate_changes where tenant_id=t;if n=0 then passes:=passes+1;else fails:=fails||'history visible with Commercial off';end if;
 begin perform project_fee_performance(t);fails:=fails||'performance with Commercial off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('commercial off: '||sqlerrm);end if;end;
 begin perform set_employee_rate(t,eo,'2027-02-01',1,0,0,0,1400,1);fails:=fails||'rate set with Commercial off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('set commercial off: '||sqlerrm);end if;end;
 begin perform remove_employee_rate(t,r1,1);fails:=fails||'rate removed with Commercial off';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('remove commercial off: '||sqlerrm);end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 select count(*) into n from employee_rates where tenant_id=t;if n=4 then passes:=passes+1;else fails:=fails||'rates lost when Commercial was switched off';end if;
 select count(*) into n from project_commercials where tenant_id=t and project_id=p and agreed_fee=2000 and budget_hours=10;if n=1 then passes:=passes+1;else fails:=fails||'fee or budget changed';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
