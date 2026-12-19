-- Workload forecast (My Business > Opportunities): six month periods of working capacity, booked hours and secured work not yet booked.
-- Isolated fixtures only, dated relative to today (Europe/London); the final RESULT exception rolls everything back. Run through the privileged database query tool.
-- Last full run 19/12/2026: 23 passed, 0 failed.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000e501'; t2 uuid:='00000000-0000-0000-0000-00000000e502';
 u uuid:='10000000-0000-0000-0000-00000000e501'; rc uuid:='10000000-0000-0000-0000-00000000e502'; rn uuid:='10000000-0000-0000-0000-00000000e503';
 w uuid:='10000000-0000-0000-0000-00000000e504'; o uuid:='10000000-0000-0000-0000-00000000e505';
 e1 uuid:='20000000-0000-0000-0000-00000000e501'; e2 uuid:='20000000-0000-0000-0000-00000000e502'; e3 uuid:='20000000-0000-0000-0000-00000000e503'; e4 uuid:='20000000-0000-0000-0000-00000000e504';
 p uuid:='40000000-0000-0000-0000-00000000e501'; p2 uuid:='40000000-0000-0000-0000-00000000e502'; p3 uuid:='40000000-0000-0000-0000-00000000e503'; p4 uuid:='40000000-0000-0000-0000-00000000e504';
 lp uuid:='50000000-0000-0000-0000-00000000e501';
 d date:=(now() at time zone 'Europe/London')::date; y date; v_end date; far date;
 j jsonb; k jsonb; m jsonb; s uuid; ver int; cap numeric; bk numeric; bad text:=''; e4_pattern boolean; audit_before bigint; alloc_before bigint;
 passes int:=0; fails text:='';
begin
 y:=d-1; v_end:=(date_trunc('month',d)+interval '6 months'-interval '1 day')::date; far:=v_end+30;
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo,default_weekly_hours) values
  (t,'Workload SQL acceptance','Workload SQL','WLQ',true,'{8,8,8,8,8,8,8}'),(t2,'Workload SQL other','Workload other','WLO',true,'{8,8,8,8,8,8,8}');
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@wlq.test','owner_admin','active',true),(t,rc,'rmc@wlq.test','resource_manager','active',true),(t,rn,'rm@wlq.test','resource_manager','active',false),
  (t,w,'emp@wlq.test','employee','active',false),(t2,o,'owner@wlo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(e1,t,'SECRETNAME Owner',u),(e2,t,'SECRETNAME Employee',w),(e3,t,'SECRETNAME Leaver',null),(e4,t,'SECRETNAME Unpatterned',null);
 -- e2 stops working Fridays from d+40 (a dated working pattern); e4 has no pattern if the guard allows removing it
 insert into working_patterns(tenant_id,employee_id,effective_from,mon_hours,tue_hours,wed_hours,thu_hours,fri_hours,sat_hours,sun_hours) values(t,e2,d+40,8,8,8,8,0,8,8);
 begin delete from working_patterns where tenant_id=t and employee_id=e4; exception when others then null; end;
 e4_pattern:=exists(select 1 from working_patterns where tenant_id=t and employee_id=e4);
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date) values
  (p,t,'Booked project','active',d-200,d+400),(p2,t,'No budget yet','draft',d-200,d+400),(p3,t,'Finished project','active',d-200,d+400),(p4,t,'Held project','active',d-200,d+400);
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values(p,t,1000,100),(p3,t,1000,500),(p4,t,1000,10);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values
  (t,e1,p,d,3),(t,e1,p,d+12,4),(t,e1,p,d+35,5),(t,e2,p,d+1,2),(t,e2,p,y,6),(t,e1,p,far,9),(t,e3,p,d+2,1);
 update projects set status='completed' where id=p3;
 update projects set status='on_hold' where id=p4;
 update employees set active=false where id=e3;
 -- closure d+10..d+11; approved leave for e1 d+11..d+13 (d+11 must not be deducted twice; the 4 h booked on d+12 becomes a clash)
 insert into calendar_closures(tenant_id,kind,name,starts_on,ends_on) values(t,'shutdown','SECRETNAME shutdown',d+10,d+11);
 insert into leave_periods(id,tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values(lp,t,e1,d-100,d+200,100);
 insert into leave_requests(tenant_id,employee_id,period_id,starts_on,ends_on,hours,day_hours,status) values(t,e1,lp,d+11,d+13,16,'[]','approved');

 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 s:=open_timesheet(t,date_trunc('week',y)::date,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',y,'kind','project_chargeable','project_id',p,'actual_hours',6,'client_narrative','Programme'),jsonb_build_object('work_date',y,'kind','project_non_chargeable','project_id',p,'actual_hours',1,'client_narrative','Travel')));
 ver:=submit_timesheet(s,ver);ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 select count(*) into audit_before from audit_log where tenant_id=t; select count(*) into alloc_before from allocations where tenant_id=t;
 -- ===== Permissions: the existing Opportunities gate, nothing new =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform workload_forecast(t);fails:=fails||'resource manager without commercial access reads the forecast accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager without commercial access reads the forecast: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform workload_forecast(t);fails:=fails||'employee reads the forecast accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee reads the forecast: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform workload_forecast(t);fails:=fails||'owner of another business reads the forecast accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'owner of another business reads the forecast: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 perform set_config('request.jwt.claims','{"role":"anon"}',true); execute 'set local role anon';
 begin perform workload_forecast(t);fails:=fails||'signed-out visitor reads the forecast accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'signed-out visitor reads the forecast: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 j:=workload_forecast(t);
 if (j->>'today'=d::text) then passes:=passes+1;else fails:=fails||'resource manager with commercial access reads it;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 k:=workload_forecast(t);
 if (k=j) then passes:=passes+1;else fails:=fails||'owner reads the same figures;';end if;
 -- ===== Periods =====
 if (jsonb_array_length(j->'months')=6 and j->>'to'=v_end::text and j->'months'->0->>'from'=d::text and j->'months'->5->>'to'=v_end::text and j->'months'->0->>'month'=to_char(d,'YYYY-MM') and j->'months'->5->>'month'=to_char(v_end,'YYYY-MM')) then passes:=passes+1;else fails:=fails||'six periods from today to the end of the fifth month after this one;';end if;
 if ((select bool_and((x.v->>'from')::date=date_trunc('month',(x.v->>'from')::date)::date and (x.v->>'to')::date=(date_trunc('month',(x.v->>'from')::date)+interval '1 month'-interval '1 day')::date) from jsonb_array_elements(j->'months') with ordinality x(v,i) where x.i>1) and (select bool_and((x.v->>'from')::date=(lag_to+1)) from (select v, lag((v->>'to')::date) over (order by i) lag_to, i from jsonb_array_elements(j->'months') with ordinality q(v,i)) x where x.i>1)) then passes:=passes+1;else fails:=fails||'each later period is a whole calendar month and periods do not overlap;';end if;
 -- ===== Capacity: dated patterns, closures and approved leave, each month checked against a day-by-day count =====
 for m in select value from jsonb_array_elements(j->'months') loop
  select coalesce(sum(
     case when g::date in (d+10,d+11) or g::date between d+11 and d+13 then 0 else 8 end
   + case when g::date in (d+10,d+11) or (g::date>=d+40 and extract(isodow from g)=5) then 0 else 8 end
   + case when not e4_pattern or g::date in (d+10,d+11) then 0 else 8 end),0) into cap
  from generate_series((m->>'from')::timestamp,(m->>'to')::timestamp,interval '1 day') g;
  select coalesce(sum(h),0) into bk from (values (d,3),(d+35,5),(d+1,2)) a(day,h) where a.day between (m->>'from')::date and (m->>'to')::date;
  if (m->>'capacity_hours')::numeric<>cap then bad:=bad||(m->>'month')||' capacity '||(m->>'capacity_hours')||' not '||cap||';'; end if;
  if (m->>'booked_hours')::numeric<>bk then bad:=bad||(m->>'month')||' booked '||(m->>'booked_hours')||' not '||bk||';'; end if;
  if (m->>'people_without_pattern')::int<>(case when e4_pattern then 0 else 1 end) then bad:=bad||(m->>'month')||' unpatterned '||(m->>'people_without_pattern')||';'; end if;
 end loop;
 if (bad='') then passes:=passes+1;else fails:=fails||'capacity, booked hours and people without a pattern match in every month'||bad||';';end if;
 if ((select sum((v->>'closure_hours')::numeric) from jsonb_array_elements(j->'months') v)=(case when e4_pattern then 48 else 32 end) and (select sum((v->>'leave_hours')::numeric) from jsonb_array_elements(j->'months') v)=16) then passes:=passes+1;else fails:=fails||'a closure day inside leave is deducted once, as a closure;';end if;
 if ((select bool_and((v->>'pattern_hours')::numeric-(v->>'closure_hours')::numeric-(v->>'leave_hours')::numeric=(v->>'capacity_hours')::numeric) from jsonb_array_elements(j->'months') v)) then passes:=passes+1;else fails:=fails||'pattern hours less closures and leave is the capacity;';end if;
 -- ===== Booked hours =====
 if ((select sum((v->>'booked_hours')::numeric) from jsonb_array_elements(j->'months') v)=10) then passes:=passes+1;else fails:=fails||'booked is 10 h from today; yesterday and work beyond the six months are not counted;';end if;
 if ((select sum((v->>'clash_hours')::numeric) from jsonb_array_elements(j->'months') v)=4) then passes:=passes+1;else fails:=fails||'work booked on a leave day is a clash, not booked;';end if;
 if ((select sum((v->>'inactive_hours')::numeric) from jsonb_array_elements(j->'months') v)=1 and (j->>'people')::int=3) then passes:=passes+1;else fails:=fails||'work booked to someone no longer active is reported separately;';end if;
 -- ===== Secured work not yet booked =====
 if ((select (v->>'unallocated_hours')::numeric=69 and (v->>'worked_hours')::numeric=7 and (v->>'booked_hours')::numeric=24 from jsonb_array_elements(j->'secured'->'list') v where v->>'id'=p::text)) then passes:=passes+1;else fails:=fails||'budget less approved hours worked less hours booked from today;';end if;
 if ((j->'secured'->>'unallocated_hours')::numeric=79 and (j->'secured'->>'projects')::int=3 and (j->'secured'->>'without_budget')::int=1 and (select v->'unallocated_hours'='null'::jsonb and v->'budget_hours'='null'::jsonb from jsonb_array_elements(j->'secured'->'list') v where v->>'id'=p2::text) and not exists(select 1 from jsonb_array_elements(j->'secured'->'list') v where v->>'id'=p3::text)) then passes:=passes+1;else fails:=fails||'a held project counts, a finished one does not, and a project without budget hours is unknown;';end if;
 -- ===== Totals only: no names, people or reasons =====
 if (j::text not like '%SECRETNAME%' and j::text not like '%'||e1::text||'%' and j::text not like '%'||e2::text||'%' and j::text not like '%shutdown%') then passes:=passes+1;else fails:=fails||'no person, leave or closure detail is returned;';end if;
 -- ===== Tenant isolation =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 k:=workload_forecast(t2);
 if ((k->>'people')::int=0 and (select sum((v->>'booked_hours')::numeric) from jsonb_array_elements(k->'months') v)=0 and (k->'secured'->>'projects')::int=0 and k::text not like '%Booked project%') then passes:=passes+1;else fails:=fails||'another business sees only its own (empty) figures;';end if;
 -- ===== Read-only =====
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if ((select count(*) from allocations where tenant_id=t)=alloc_before and (select count(*) from audit_log where tenant_id=t)=audit_before) then passes:=passes+1;else fails:=fails||'reading the forecast wrote nothing;';end if;
 -- ===== Switches =====
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 k:=workload_forecast(t);
 if (k->>'timesheets_on'='false' and (select v->'worked_hours'='null'::jsonb and (v->>'unallocated_hours')::numeric=76 from jsonb_array_elements(k->'secured'->'list') v where v->>'id'=p::text)) then passes:=passes+1;else fails:=fails||'with Timesheets off, hours worked are unknown rather than zero;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id='timesheets'; update tenant_modules set enabled=false where tenant_id=t and module_id='resource_planning';
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 k:=workload_forecast(t);
 if (k->>'planning_on'='false' and (select bool_and(v->'capacity_hours'='null'::jsonb and v->'booked_hours'='null'::jsonb and v->'clash_hours'='null'::jsonb) from jsonb_array_elements(k->'months') v) and jsonb_array_length(k->'months')=6) then passes:=passes+1;else fails:=fails||'with Resource Planning off, capacity and bookings are unknown rather than zero;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id='resource_planning'; update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform workload_forecast(t);fails:=fails||'owner with Commercial switched off reads the forecast accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'owner with Commercial switched off reads the forecast: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id='commercial';
 -- ===== Tender planning: a placeholder only blocks when it is in printed text (migration 0072) =====
 k:='{"kind":"proposal","title":"T","author_name":"D","scope":"Start on [Date]","terms":"Sign by [Time]","issue_date":"2026-12-19","valid_days":14,"vat":"excluded","tender":{"payment_terms":"14 days","project_summary":"S","commencement":"2027-01-04","completion":"2027-02-12","return_date":"2027-02-05","return_time":"12:00","fee_basis":"estimate","stages":[{"included":true,"label":"Stage 0","title":"A","qty":400,"rate":7500}],"extras":[],"client_info":[],"exclusions":[]}}'::jsonb;
 if (proposal_problems(proposal_clean(k))='{}' and proposal_problems(proposal_clean(k||'{"title":"Tender [date]"}'))=array['placeholder'] and proposal_problems(proposal_clean(jsonb_set(k,'{tender,timeline}','"at [ TIME ]"')))=array['placeholder'] and proposal_problems(proposal_clean(k||'{"attention":"[Time]"}'))=array['placeholder']) then passes:=passes+1;else fails:=fails||'[Date] in hidden general text does not block; in the title or the template it does;';end if;
  raise exception 'RESULT passes=% fails=% (e4 pattern kept: %)',passes,fails,e4_pattern;
 end $$;
