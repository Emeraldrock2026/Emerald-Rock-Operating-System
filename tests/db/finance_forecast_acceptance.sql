-- Finance: utilisation, six-month forecast and monthly business costs. Isolated fixtures only; dates are relative
-- to today (Europe/London) because the forecast splits on "yesterday". The final RESULT exception rolls everything
-- back, so no real business data changes.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f202';
 t2 uuid:='00000000-0000-0000-0000-00000000f203';
 u uuid:='10000000-0000-0000-0000-00000000f202';  -- owner, linked
 rc uuid:='10000000-0000-0000-0000-00000000f203'; -- resource manager WITH commercial grant
 w uuid:='10000000-0000-0000-0000-00000000f205';  -- employee, linked
 o uuid:='10000000-0000-0000-0000-00000000f207';  -- owner of another business
 su uuid:='10000000-0000-0000-0000-00000000f208'; -- suspended owner of this business
 eo uuid:='20000000-0000-0000-0000-00000000f202';
 ew uuid:='20000000-0000-0000-0000-00000000f205';
 eq uuid:='20000000-0000-0000-0000-00000000f207';
 p uuid:='40000000-0000-0000-0000-00000000f202';  -- fee 1000
 pu uuid:='40000000-0000-0000-0000-00000000f203'; -- no commercial row: billability uncertain
 lp uuid:='50000000-0000-0000-0000-00000000f202';
 d date:=(now() at time zone 'Europe/London')::date; y date; my date; mf date; ydays int; mdays int;
 s uuid; ver int; n int; x numeric; j jsonb; k jsonb; m date; who uuid; audit_before bigint;
 a_closure numeric:=0; a_leave numeric:=0; a_planned numeric:=0; a_blocked numeric:=0; a_over numeric:=0; a_ch numeric:=0; a_nch numeric:=0;
 passes int:=0; fails text:='';
begin
 y:=d-1; my:=date_trunc('month',y)::date; mf:=(date_trunc('month',d)+interval '3 months')::date;
 ydays:=make_date(extract(year from mf)::int+1,1,1)-make_date(extract(year from mf)::int,1,1);
 mdays:=((mf+interval '1 month')::date-mf);
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo,default_weekly_hours) values
  (t,'Forecast SQL acceptance','Forecast SQL','FCQ',true,'{8,8,8,8,8,8,8}'),(t2,'Forecast SQL other','Forecast other','FCO',true,'{8,8,8,8,8,8,8}');
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@fcq.test','owner_admin','active',true),(t,rc,'rmc@fcq.test','resource_manager','active',true),
  (t,w,'emp@fcq.test','employee','active',false),(t,su,'gone@fcq.test','owner_admin','suspended',true),(t2,o,'owner@fco.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'SQL Owner',u),(ew,t,'SQL Employee',w),(eq,t2,'Other Person',o);
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date) values
  (p,t,'Fee project','active',d-200,d+400),(pu,t,'No fee yet','active',d-200,d+400);
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values(p,t,1000,100);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values
  (t,eo,p,y,4),(t,eo,p,d,2),(t,eo,pu,d,7),(t,eo,pu,d+1,3),(t,eo,p,d+2,2),(t,eo,p,d+3,1),(t,ew,p,d+1,5),(t,ew,p,y,2);
 -- approved leave d+3..d+4 and a shutdown on d+4 (the same day must not be deducted twice)
 insert into leave_periods(id,tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values(lp,t,eo,d-100,d+200,100);
 insert into leave_requests(tenant_id,employee_id,period_id,starts_on,ends_on,hours,day_hours,status) values(t,eo,lp,d+3,d+4,8,'[]','approved');
 insert into calendar_closures(tenant_id,kind,name,starts_on,ends_on) values(t,'shutdown','Test shutdown',d+4,d+4);
 select count(*) into audit_before from audit_log where tenant_id=t;

 -- ===== Owner: rates, approved time =====
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 perform set_employee_rate(t,eo,'2020-01-01',36500,0,0,0,1000,100);
 perform set_employee_rate(t,eo,d+2,73000,0,0,0,1000,150);
 s:=open_timesheet(t,date_trunc('week',y)::date,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',y,'kind','project_chargeable','project_id',p,'actual_hours',6,'client_narrative','Programme'),
  jsonb_build_object('work_date',y,'kind','project_non_chargeable','project_id',p,'actual_hours',1,'client_narrative','Travel')));
 ver:=submit_timesheet(s,ver);ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 execute 'reset role';
 -- employee submits (not approved) time
 perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=open_timesheet(t,date_trunc('week',y)::date,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',y,'kind','project_chargeable','project_id',p,'actual_hours',3,'client_narrative','Survey')));
 ver:=submit_timesheet(s,ver);
 execute 'reset role';

 -- ===== Utilisation (owner) =====
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 for m in select distinct date_trunc('month',g)::date from generate_series(y::timestamp,(d+4)::timestamp,interval '1 day') g loop
  j:=finance_utilisation(t,m+3); -- any day in the month is accepted
  if (j->>'month_start')::date=m and (j->>'time_enabled')::boolean and (j->>'planner_enabled')::boolean then passes:=passes+1;else fails:=fails||'utilisation header;';end if;
  select e into k from jsonb_array_elements(j->'people') e where e->>'employee_id'=eo::text;
  if (k->>'pattern_hours')::numeric=8*((m+interval '1 month')::date-m) and (k->>'unknown_days')::int=0 then passes:=passes+1;else fails:=fails||'pattern hours for the month;';end if;
  if (k->>'available')::numeric=(k->>'pattern_hours')::numeric-(k->>'closure_hours')::numeric-(k->>'leave_hours')::numeric then passes:=passes+1;else fails:=fails||'available = pattern - closure - leave;';end if;
  if (k->>'available')::numeric-((k->>'planned')::numeric-(k->>'planned_blocked')::numeric)=(k->>'free')::numeric-(k->>'overload')::numeric then passes:=passes+1;else fails:=fails||'free and overload identity;';end if;
  a_closure:=a_closure+(k->>'closure_hours')::numeric;a_leave:=a_leave+(k->>'leave_hours')::numeric;a_planned:=a_planned+(k->>'planned')::numeric;
  a_blocked:=a_blocked+(k->>'planned_blocked')::numeric;a_over:=a_over+(k->>'overload')::numeric;a_ch:=a_ch+(k->>'chargeable')::numeric;a_nch:=a_nch+(k->>'non_chargeable')::numeric;
  if k ? 'annual_cost' or k ? 'charge_out_rate' or j::text like '%36500%' then fails:=fails||'utilisation leaked pay figures;';else passes:=passes+1;end if;
 end loop;
 if a_closure=8 then passes:=passes+1;else fails:=fails||('closure hours '||a_closure||';');end if;
 if a_leave=8 then passes:=passes+1;else fails:=fails||('leave not deducted once only: '||a_leave||';');end if;
 if a_planned=19 then passes:=passes+1;else fails:=fails||('planned '||a_planned||';');end if;
 if a_blocked=1 then passes:=passes+1;else fails:=fails||('planned on blocked days '||a_blocked||';');end if;
 if a_over=1 then passes:=passes+1;else fails:=fails||('overload '||a_over||';');end if;
 if a_ch=6 and a_nch=1 then passes:=passes+1;else fails:=fails||('approved hours '||a_ch||'/'||a_nch||';');end if;
 j:=finance_utilisation(t,my);
 select e into k from jsonb_array_elements(j->'people') e where e->>'employee_id'=eo::text;
 if (j->>'elapsed_to')::date=y and (k->>'available_elapsed')::numeric=8*(y-my+1) then passes:=passes+1;else fails:=fails||'elapsed capacity runs to yesterday;';end if;
 if (k->>'weeks_approved')::int=1 and (k->>'weeks_missing')::int=(k->>'weeks_due')::int-1 and (k->>'submitted')::numeric=0 then passes:=passes+1;else fails:=fails||'owner approved weeks;';end if;
 select e into k from jsonb_array_elements(j->'people') e where e->>'employee_id'=ew::text;
 if (k->>'chargeable')::numeric=0 and (k->>'submitted')::numeric=3 and (k->>'weeks_submitted')::int=1 and (k->>'weeks_approved')::int=0 then passes:=passes+1;else fails:=fails||'submitted time is not counted as approved;';end if;
 j:=finance_utilisation(t,(my+interval '2 months')::date);
 if j->'elapsed_to'='null'::jsonb then select e into k from jsonb_array_elements(j->'people') e where e->>'employee_id'=eo::text;
  if (k->>'available_elapsed')::numeric=0 and (k->>'chargeable')::numeric=0 and (k->>'weeks_due')::int=0 then passes:=passes+1;else fails:=fails||'future month has no elapsed capacity;';end if;
 else fails:=fails||'future month elapsed_to;';end if;
 begin perform finance_utilisation(t,null);fails:=fails||'null month accepted;';exception when others then if sqlerrm like 'BAD_MONTH%' then passes:=passes+1;else fails:=fails||('null month: '||sqlerrm||';');end if;end;

 -- ===== Forecast (owner) =====
 j:=finance_forecast(t,y,3);
 if (j->>'from')::date=my and (j->>'today')::date=d and jsonb_array_length(j->'months')=3 then passes:=passes+1;else fails:=fails||'forecast header;';end if;
 select sum((e->>'approved_chargeable_hours')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=p::text;
 if x=6 then passes:=passes+1;else fails:=fails||('approved chargeable (submitted excluded) '||x||';');end if;
 select sum((e->>'approved_value')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=p::text;
 if x=600 then passes:=passes+1;else fails:=fails||('approved value '||x||';');end if;
 select sum((e->>'approved_non_chargeable_hours')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=p::text;
 if x=1 then passes:=passes+1;else fails:=fails||'approved non-chargeable;';end if;
 select sum((e->>'planned_hours')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=p::text;
 if x=9 then passes:=passes+1;else fails:=fails||('planned from today only, conflicts left out '||x||';');end if;
 select sum((e->>'planned_value')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=p::text;
 if x=500 then passes:=passes+1;else fails:=fails||('planned value at the rate in force each day '||x||';');end if;
 select sum((e->>'planned_unrated_hours')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=p::text;
 if x=5 then passes:=passes+1;else fails:=fails||('planned unrated '||x||';');end if;
 select sum((e->>'conflict_hours')::numeric) into x from jsonb_array_elements(j->'work') e;
 if x=1 then passes:=passes+1;else fails:=fails||('conflict hours '||x||';');end if;
 select sum((e->>'planned_hours')::numeric)*10000+sum((e->>'planned_value')::numeric) into x from jsonb_array_elements(j->'work') e where e->>'project_id'=pu::text;
 if x=101000 then passes:=passes+1;else fails:=fails||('uncertain project plan '||x||';');end if;
 select e into k from jsonb_array_elements(j->'projects') e where e->>'project_id'=p::text;
 if (k->>'agreed_fee')::numeric=1000 and (k->>'lifetime_value')::numeric=600 and (k->>'lifetime_unrated_hours')::numeric=0 then passes:=passes+1;else fails:=fails||'project fee and value to date;';end if;
 select e into k from jsonb_array_elements(j->'projects') e where e->>'project_id'=pu::text;
 if k->'agreed_fee'='null'::jsonb then passes:=passes+1;else fails:=fails||'missing fee must stay empty, not zero;';end if;
 select sum((e->>'submitted_hours')::numeric)*100+sum((e->>'unconfirmed_planned_hours')::numeric) into x from jsonb_array_elements(j->'months') e;
 if x=302 then passes:=passes+1;else fails:=fails||('pending and unconfirmed hours '||x||';');end if;
 if not exists (select 1 from jsonb_array_elements(j->'months') e where e->'overheads'<>'null'::jsonb or e->'other_expenses'<>'null'::jsonb) then passes:=passes+1;else fails:=fails||'overheads must be empty until entered;';end if;
 -- staff cost by calendar day
 j:=finance_forecast(t,mf,1);k:=j->'months'->0;
 if abs((k->>'staff_cost')::numeric-round(73000::numeric/ydays*mdays,2))<=0.01 and (k->>'active_people')::int=2 and (k->>'uncosted_people')::int=1 and (k->>'part_costed_people')::int=0 then passes:=passes+1;else fails:=fails||('staff cost '||(k->>'staff_cost')||';');end if;
 perform set_employee_rate(t,ew,mf+10,36500,0,0,0,1000,80);
 j:=finance_forecast(t,mf,1);k:=j->'months'->0;
 if abs((k->>'staff_cost')::numeric-round(73000::numeric/ydays*mdays+36500::numeric/ydays*(mdays-10),2))<=0.01 and (k->>'uncosted_people')::int=0 and (k->>'part_costed_people')::int=1 then passes:=passes+1;else fails:=fails||('part-month staff cost '||(k->>'staff_cost')||';');end if;
 begin perform finance_forecast(t,mf,13);fails:=fails||'13 months accepted;';exception when others then if sqlerrm like 'BAD_RANGE%' then passes:=passes+1;else fails:=fails||('range: '||sqlerrm||';');end if;end;

 -- ===== Monthly costs =====
 begin perform set_finance_month_costs(t,mf,-1,0);fails:=fails||'negative overheads accepted;';exception when others then if sqlerrm like 'COST_NEGATIVE%' then passes:=passes+1;else fails:=fails||('negative: '||sqlerrm||';');end if;end;
 begin perform set_finance_month_costs(t,mf,1,2000000000);fails:=fails||'huge amount accepted;';exception when others then if sqlerrm like 'COST_TOO_LARGE%' then passes:=passes+1;else fails:=fails||('large: '||sqlerrm||';');end if;end;
 begin perform set_finance_month_costs(t,mf,1,1,'',3);fails:=fails||'version for a missing month accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale new: '||sqlerrm||';');end if;end;
 ver:=set_finance_month_costs(t,mf+12,500,0,'Rent');
 if ver=1 then passes:=passes+1;else fails:=fails||'first save is version 1;';end if;
 j:=finance_forecast(t,mf,2);
 if (j->'months'->0->>'overheads')::numeric=500 and (j->'months'->0->>'other_expenses')::numeric=0 and (j->'months'->0->>'costs_version')::int=1 and j->'months'->1->'overheads'='null'::jsonb then passes:=passes+1;else fails:=fails||'explicit 0 differs from not entered;';end if;
 begin perform set_finance_month_costs(t,mf,600,0);fails:=fails||'overwrite without version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale: '||sqlerrm||';');end if;end;
 begin perform set_finance_month_costs(t,mf,600,0,'',7);fails:=fails||'wrong version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale 2: '||sqlerrm||';');end if;end;
 ver:=set_finance_month_costs(t,mf,600,null,'',1);
 select count(*) into n from finance_month_costs where tenant_id=t and month=mf and overheads=600 and other_expenses is null and version=2;
 if ver=2 and n=1 then passes:=passes+1;else fails:=fails||'change with the right version, other expenses cleared;';end if;
 select count(*) into n from finance_month_cost_changes where tenant_id=t and month=mf;
 if n=2 then passes:=passes+1;else fails:=fails||'history keeps both entries;';end if;
 select count(*) into n from finance_month_cost_changes where tenant_id=t and action='changed' and (old_values->>'overheads')::numeric=500 and changed_by=u;
 if n=1 then passes:=passes+1;else fails:=fails||'history keeps the earlier figure;';end if;
 begin insert into finance_month_costs(tenant_id,month,overheads) values(t,mf+interval '5 months',1);fails:=fails||'direct insert accepted;';exception when insufficient_privilege then passes:=passes+1;end;
 begin update finance_month_costs set overheads=1 where tenant_id=t;fails:=fails||'direct update accepted;';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from finance_month_costs where tenant_id=t;fails:=fails||'direct delete accepted;';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from finance_month_cost_changes where tenant_id=t;fails:=fails||'history delete accepted;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform finance_day_capacity(t,d,d);fails:=fails||'internal capacity helper callable;';exception when insufficient_privilege then passes:=passes+1;end;
 -- another business
 begin perform finance_utilisation(t2,d);fails:=fails||'owner read another business utilisation;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform finance_forecast(t2);fails:=fails||'owner read another business forecast;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform set_finance_month_costs(t2,mf,1,1);fails:=fails||'owner set another business costs;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 execute 'reset role';

 -- ===== Denials: commercial resource manager, employee, other owner, suspended owner =====
 foreach who in array array[rc,w,o,su] loop
  perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  begin perform finance_utilisation(t,d);fails:=fails||('utilisation readable by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  begin perform finance_forecast(t);fails:=fails||('forecast readable by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  begin perform set_finance_month_costs(t,mf,1,1,'',2);fails:=fails||('costs set by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  select (select count(*) from finance_month_costs)+(select count(*) from finance_month_cost_changes) into n;
  if n=0 then passes:=passes+1;else fails:=fails||('cost rows visible to '||who||';');end if;
  execute 'reset role';
 end loop;
 perform set_config('request.jwt.claims','',true);
 execute 'set local role anon';
 begin perform finance_utilisation(t,d);fails:=fails||'signed-out utilisation;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform finance_forecast(t);fails:=fails||'signed-out forecast;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform set_finance_month_costs(t,mf,1,1);fails:=fails||'signed-out costs;';exception when insufficient_privilege then passes:=passes+1;end;
 begin select count(*) into n from finance_month_costs;fails:=fails||'signed-out table read;';exception when insufficient_privilege then passes:=passes+1;end;
 execute 'reset role';

 -- ===== Module switches =====
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 j:=finance_utilisation(t,my);select e into k from jsonb_array_elements(j->'people') e where e->>'employee_id'=eo::text;
 if (j->>'time_enabled')::boolean is false and k->'chargeable'='null'::jsonb and k->'weeks_due'='null'::jsonb and (k->>'planned')::numeric>0 then passes:=passes+1;else fails:=fails||'Time off: actuals empty, plan kept;';end if;
 j:=finance_forecast(t,y,3);
 select coalesce(sum((e->>'approved_value')::numeric),0) into x from jsonb_array_elements(j->'work') e;
 if x=0 and j->'months'->0->'submitted_hours'='null'::jsonb and (select (e->'lifetime_value')='null'::jsonb from jsonb_array_elements(j->'projects') e where e->>'project_id'=p::text) then passes:=passes+1;else fails:=fails||'Time off: forecast actuals empty;';end if;
 execute 'reset role';
 update tenant_modules set enabled=true where tenant_id=t and module_id='timesheets';
 update tenant_modules set enabled=false where tenant_id=t and module_id='resource_planning';
 execute 'set local role authenticated';
 j:=finance_utilisation(t,my);select e into k from jsonb_array_elements(j->'people') e where e->>'employee_id'=eo::text;
 if (j->>'planner_enabled')::boolean is false and k->'planned'='null'::jsonb and k->'free'='null'::jsonb and (k->>'chargeable')::numeric=6 then passes:=passes+1;else fails:=fails||'Planner off: plan empty, actuals kept;';end if;
 j:=finance_forecast(t,y,3);
 select coalesce(sum((e->>'planned_hours')::numeric),0) into x from jsonb_array_elements(j->'work') e;
 if x=0 then passes:=passes+1;else fails:=fails||'Planner off: no planned work;';end if;
 execute 'reset role';
 update tenant_modules set enabled=true where tenant_id=t and module_id='resource_planning';
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 execute 'set local role authenticated';
 begin perform finance_utilisation(t,d);fails:=fails||'utilisation with Commercial off;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform finance_forecast(t);fails:=fails||'forecast with Commercial off;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform set_finance_month_costs(t,mf,1,1,'',2);fails:=fails||'costs with Commercial off;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select count(*) into n from finance_month_costs;
 if n=0 then passes:=passes+1;else fails:=fails||'cost rows visible with Commercial off;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);

 -- ===== Nothing about costs in the shared audit log; history kept =====
 select count(*) into n from audit_log where tenant_id=t and (record_table like 'finance%' or coalesce(new_values::text,'') like '%overheads%' or coalesce(new_values::text,'') like '%73000%');
 if n=0 then passes:=passes+1;else fails:=fails||'cost figures reached the shared audit log;';end if;
 select count(*) into n from finance_month_costs where tenant_id=t;
 if n=1 then passes:=passes+1;else fails:=fails||'monthly costs lost when Commercial was switched off;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
