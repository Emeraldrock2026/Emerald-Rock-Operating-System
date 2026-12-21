-- Project financials (migration 0089): earned value follows per-line invoice rounding for a person's rate and a day rate, and budget-only and
-- resource-only projects are listed. Stand-in businesses only; the final RESULT exception rolls everything back. Run with a privileged database connection.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000fc01'; t2 uuid:='00000000-0000-0000-0000-00000000fc02';
 u uuid:='10000000-0000-0000-0000-00000000fc01'; w uuid:='10000000-0000-0000-0000-00000000fc02'; rc uuid:='10000000-0000-0000-0000-00000000fc03'; o uuid:='10000000-0000-0000-0000-00000000fc04';
 eo uuid:='20000000-0000-0000-0000-00000000fc01'; ew uuid:='20000000-0000-0000-0000-00000000fc02'; c uuid:='30000000-0000-0000-0000-00000000fc01';
 pa uuid:='40000000-0000-0000-0000-00000000fc01'; pdy uuid:='40000000-0000-0000-0000-00000000fc02'; pb uuid:='40000000-0000-0000-0000-00000000fc03'; pr uuid:='40000000-0000-0000-0000-00000000fc04';
 pe uuid:='40000000-0000-0000-0000-00000000fc05'; p2 uuid:='40000000-0000-0000-0000-00000000fc06'; pj uuid:='40000000-0000-0000-0000-00000000fc07';
 w1 date:='2026-11-30'; td date:=(now() at time zone 'Europe/London')::date;
 s uuid; ver int; j jsonb; k jsonb; r jsonb; la uuid[]; ld uuid[]; da uuid; dd uuid; passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'ZZ Financial fixes','ZZ Fix','ZFX',true),(t2,'ZZ Fixes other','ZZ FixO','ZFO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@zfx.test','owner_admin','active',true),(t,rc,'rm@zfx.test','resource_manager','active',true),(t,w,'emp@zfx.test','employee','active',false),(t2,o,'owner@zfo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'ZZ Owner',u),(ew,t,'ZZ Employee',w);
 insert into clients(id,tenant_id,name) values(c,t,'ZZ Acme Developments');
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date,client_id) values(pa,t,'Person rate job','active','2026-11-01','2027-06-01',c),(pdy,t,'Day rate job','active','2026-11-01','2027-06-01',c),
  (pb,t,'Budget only job','active','2026-11-01','2027-06-01',c),(pr,t,'Resource only job','active','2026-11-01','2027-06-01',c),(pe,t,'Empty job','active','2026-11-01','2027-06-01',c),(pj,t,'Adjustment only job','active','2026-11-01','2027-06-01',c);
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date) values(p2,t2,'Other business budget job','active','2026-11-01','2027-06-01');
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours,budget_basis,original_budget) values(pa,t,1000,20,'revenue',null),(pb,t,null,null,'cost',5000),(pj,t,null,null,'cost',null),(p2,t2,null,null,'cost',700);
 insert into budget_adjustments(tenant_id,project_id,amount,reason,effective_on) values(t,pj,250,'First allowance',td);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,pr,w1,6),(t,ew,pa,w1,1),(t,ew,pdy,w1,1);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',pa,'actual_hours',0.5,'client_narrative','A1'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',pa,'actual_hours',0.5,'client_narrative','A2'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',pa,'actual_hours',0.5,'client_narrative','A3'),
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',pdy,'actual_hours',1,'client_narrative','D1'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',pdy,'actual_hours',1,'client_narrative','D2'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',pdy,'actual_hours',1,'client_narrative','D3')));
 ver:=submit_timesheet(s,ver);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 perform decide_timesheet(s,ver,'approve');
 perform set_employee_rate(t,ew,'2026-01-01',40000,4000,2000,0,1600,90.01);
 ver:=set_fee_agreement(t,pdy,null,jsonb_build_object('basis','day','hours_per_day',7.5,'unit_rate',650,'original_fee',6500,'original_hours',75));
 select array_agg(id) into la from timesheet_lines where timesheet_id=s and project_id=pa; select array_agg(id) into ld from timesheet_lines where timesheet_id=s and project_id=pdy;

 -- ===== Per-line rounding: 3 x 0.5 h at 90.01 = 3 x 45.01 = 135.03 (not 135.02); 3 x 1 h at 650 / 7.5 = 3 x 86.67 = 260.01 (not 260.00) =====
 k:=project_financials(t);
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pa::text;
 if (coalesce(((r->'time'->>'value_standard')::numeric=135.03 and r->'time'->'value_agreed'='null'::jsonb),false)) then passes:=passes+1;else fails:=fails||('person rate: each line rounded to the penny, 135.03: '||coalesce(r->>'time','null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pdy::text;
 if (coalesce(((r->'time'->>'value_agreed')::numeric=260.01 and (r->'time'->>'value_standard')::numeric=270.03),false)) then passes:=passes+1;else fails:=fails||('day rate: each line rounded to the penny, 260.01: '||coalesce(r->>'time','null')||';');end if;
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(
   jsonb_build_object('project_id',pa,'line_ids',to_jsonb(la),'expense_ids','[]'::jsonb,'expected_value',135.03),
   jsonb_build_object('project_id',pdy,'line_ids',to_jsonb(ld),'expense_ids','[]'::jsonb,'expected_value',260.01)));
 select id into da from invoice_drafts where tenant_id=t and project_id=pa; select id into dd from invoice_drafts where tenant_id=t and project_id=pdy;
 if (coalesce(((select total_value from invoice_drafts where id=da)=135.03 and (select total_value from invoice_drafts where id=dd)=260.01),false)) then passes:=passes+1;else fails:=fails||'the drafts of the same lines come to the same pennies as earned value;';end if;
 begin perform create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',pa,'line_ids',to_jsonb(la),'expense_ids','[]'::jsonb,'expected_value',135.02)));fails:=fails||'a draft at the total-then-round figure accepted;';exception when others then passes:=passes+1;end;
 perform set_invoice_draft_status(t,dd,'review','',(select version from invoice_drafts where id=dd));
 perform record_issued_invoice(t,c,'ZZ-FIX-1',td-2,td+12,312.01,dd,'',gen_random_uuid());
 perform set_invoice_draft_status(t,da,'review','',(select version from invoice_drafts where id=da));
 perform record_issued_invoice(t,c,'ZZ-FIX-2',td-2,td+12,162.05,da,'',gen_random_uuid());
 k:=project_financials(t);
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pdy::text;
 if (coalesce(((r->'issued'->>'net_time')::numeric=(r->'time'->>'value_agreed')::numeric and (r->'issued'->>'mismatch')::int=0 and (r->'issued'->>'gross')::numeric=312.01),false)) then passes:=passes+1;else fails:=fails||('day rate fully invoiced: net issued equals earned to the penny, so no phantom WIP: '||coalesce(r->>'issued','null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pa::text;
 if (coalesce(((r->'issued'->>'net_time')::numeric=(r->'time'->>'value_standard')::numeric and (r->'issued'->>'mismatch')::int=1 and (r->'issued'->>'gross')::numeric=162.05),false)) then passes:=passes+1;else fails:=fails||('person rate fully invoiced: net equals earned; an invoice a penny away from its draft (162.05 against 162.04) is still reported as a mismatch: '||coalesce(r->>'issued','null')||';');end if;

 -- ===== Listing: budget only, adjustment only and bookings only are listed; an empty project and another business's are not =====
 if (coalesce(((select array_agg(e->>'project_id' order by e->>'project_id') from jsonb_array_elements(k->'projects') e)=array[pa,pdy,pb,pr,pj]::text[]),false)) then passes:=passes+1;else fails:=fails||('listed projects: '||(select string_agg(e->>'name',',') from jsonb_array_elements(k->'projects') e)||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pb::text;
 if (coalesce((r->'fee'->'agreed_fee'='null'::jsonb and r->'fee'->'basis'='null'::jsonb and (r->'budget'->>'current')::numeric=5000 and r->'budget'->>'basis'='cost' and (r->'time'->>'approved_hours')::numeric=0 and (r->'time'->>'labour_cost')::numeric=0 and (r->'issued'->>'count')::int=0),false)) then passes:=passes+1;else fails:=fails||('budget only: budget 5000, no fee (null, not 0), true zero time: '||coalesce(r::text,'null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pj::text;
 if (coalesce((r->'budget'->'current'='null'::jsonb or (r->'budget'->>'current')::numeric=250),false) and r is not null) then passes:=passes+1;else fails:=fails||('adjustment only project listed: '||coalesce(r->>'budget','null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pr::text;
 if (coalesce((r->'fee'->'agreed_fee'='null'::jsonb and (r->'planned'->>'hours')::numeric=0 and (r->'time'->>'approved_hours')::numeric=0 and r->'budget'->'current'='null'::jsonb),false)) then passes:=passes+1;else fails:=fails||('bookings only (all in the past): listed with no fee or budget, nothing invented: '||coalesce(r::text,'null')||';');end if;
 if (coalesce((jsonb_array_length(project_financials(t,pe)->'projects')=1),false)) then passes:=passes+1;else fails:=fails||'an empty project is still returned when asked for by itself;';end if;

 -- ===== Permissions and business boundary unchanged =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform project_financials(t);fails:=fails||'resource manager with commercial access reads the portfolio accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('resource manager: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform project_financials(t,pr);fails:=fails||'employee booked on the resource-only project reads its financials accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform project_financials(t);fails:=fails||'another business reads the portfolio accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('another business: '||sqlerrm||';');end if;end;
 k:=project_financials(t2);
 if (coalesce((jsonb_array_length(k->'projects')=1 and k->'projects'->0->>'project_id'=p2::text and (k->'projects'->0->'budget'->>'current')::numeric=700),false)) then passes:=passes+1;else fails:=fails||('the other business sees only its own budget-only project: '||coalesce(k->>'projects','null')||';');end if;
 execute 'reset role';
 raise exception 'RESULT passes=% fails=[%]',passes,fails;
end $$;
