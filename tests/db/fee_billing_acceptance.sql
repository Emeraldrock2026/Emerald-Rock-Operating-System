-- Fee billing (migration 0084): agreed hourly and pro-rated day rates on single, bulk and preview; a person's rate only when no rate is agreed;
-- no time on new drafts for fixed, retainer and milestone projects by any route (expenses still recharge); earlier drafts kept when a project opts in;
-- projects without a fee agreement unchanged; costs of hours unchanged; repeat and void.
-- Stand-in business only; the final RESULT exception rolls everything back. Run with a privileged database connection.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f901';
 u uuid:='10000000-0000-0000-0000-00000000f901'; w uuid:='10000000-0000-0000-0000-00000000f902'; rc uuid:='10000000-0000-0000-0000-00000000f903';
 eo uuid:='20000000-0000-0000-0000-00000000f901'; ew uuid:='20000000-0000-0000-0000-00000000f902';
 c uuid:='30000000-0000-0000-0000-00000000f901';
 pd uuid:='40000000-0000-0000-0000-00000000f901'; ph uuid:='40000000-0000-0000-0000-00000000f902'; pn uuid:='40000000-0000-0000-0000-00000000f903'; pf uuid:='40000000-0000-0000-0000-00000000f904';
 pl uuid:='40000000-0000-0000-0000-00000000f905'; pr uuid:='40000000-0000-0000-0000-00000000f906'; pd2 uuid:='40000000-0000-0000-0000-00000000f907'; pm uuid:='40000000-0000-0000-0000-00000000f908'; pt uuid:='40000000-0000-0000-0000-00000000f909';
 w1 date:='2026-11-30'; td date:=(now() at time zone 'Europe/London')::date;
 s uuid; ver int; j jsonb; k jsonb; ld uuid; lh uuid; ln uuid; lf uuid; ll uuid; lr uuid; lr2 uuid; ld2 uuid; ld3 uuid; d1 uuid; d2 uuid; dr uuid; dc uuid; e1 uuid; ch uuid; q1 uuid:=gen_random_uuid(); passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'ZZ Fee billing','ZZ Billing','ZFB',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id in('clients_projects','resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@zfb.test','owner_admin','active',true),(t,rc,'rm@zfb.test','resource_manager','active',true),(t,w,'emp@zfb.test','employee','active',false);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'ZZ Owner',u),(ew,t,'ZZ Employee',w);
 insert into clients(id,tenant_id,name) values(c,t,'ZZ Acme Developments');
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date,client_id) values(pd,t,'Day rate job','active','2026-11-01','2027-06-01',c),(ph,t,'Hourly job','active','2026-11-01','2027-06-01',c),
  (pn,t,'Hourly no rate job','active','2026-11-01','2027-06-01',c),(pf,t,'Fixed job','active','2026-11-01','2027-06-01',c),(pl,t,'Legacy job','active','2026-11-01','2027-06-01',c),
  (pr,t,'Prior drafts job','active','2026-11-01','2027-06-01',c),(pd2,t,'Odd day job','active','2026-11-01','2027-06-01',c),(pm,t,'Milestone job','active','2026-11-01','2027-06-01',c),(pt,t,'Retainer job','active','2026-11-01','2027-06-01',c);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,pd,w1,1),(t,ew,ph,w1,1),(t,ew,pn,w1,1),(t,ew,pf,w1,1),(t,ew,pl,w1,1),(t,ew,pr,w1,1),(t,ew,pd2,w1,1);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',pd,'actual_hours',4,'client_narrative','Half day on site'),
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',pr,'actual_hours',2,'client_narrative','Before the agreement'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',ph,'actual_hours',3,'client_narrative','Report'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',pd2,'actual_hours',7.5,'client_narrative','Full day'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',pn,'actual_hours',2,'client_narrative','Workshop'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',pd2,'actual_hours',1,'client_narrative','One hour'),
  jsonb_build_object('work_date',w1+3,'kind','project_chargeable','project_id',pf,'actual_hours',5,'client_narrative','Fixed work'),
  jsonb_build_object('work_date',w1+3,'kind','project_chargeable','project_id',pr,'actual_hours',1,'client_narrative','After the agreement'),
  jsonb_build_object('work_date',w1+4,'kind','project_chargeable','project_id',pl,'actual_hours',2,'client_narrative','Legacy work')));
 select id into ld from timesheet_lines where timesheet_id=s and project_id=pd; select id into lh from timesheet_lines where timesheet_id=s and project_id=ph; select id into ln from timesheet_lines where timesheet_id=s and project_id=pn;
 select id into lf from timesheet_lines where timesheet_id=s and project_id=pf; select id into ll from timesheet_lines where timesheet_id=s and project_id=pl;
 select id into lr from timesheet_lines where timesheet_id=s and project_id=pr and work_date=w1; select id into lr2 from timesheet_lines where timesheet_id=s and project_id=pr and work_date=w1+3;
 select id into ld2 from timesheet_lines where timesheet_id=s and project_id=pd2 and work_date=w1+1; select id into ld3 from timesheet_lines where timesheet_id=s and project_id=pd2 and work_date=w1+2;
 ver:=submit_timesheet(s,ver);
 e1:=save_expense(t,null,null,jsonb_build_object('expense_date',w1,'project_id',pf,'category','travel','details','Rail ticket','paid_by','company','cost_amount',120,'vat_amount',20,'rechargeable',true,'recharge_amount',100,'reimburse_amount',0));
 perform move_expense(t,e1,(select version from expenses where id=e1),'submit');
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 ver:=decide_timesheet(s,ver,'approve'); perform set_employee_rate(t,ew,'2026-01-01',40000,4000,2000,0,1600,90);
 perform decide_expense(t,e1,(select version from expenses where id=e1),'approve',null,100);

 -- A draft made before the project came under fee management.
 dr:=confirm_invoice_draft(t,pr,w1,w1,td-2,td+12,'','',null,1,2,180,gen_random_uuid(),array[lr]);
 ver:=set_fee_agreement(t,pd,null,jsonb_build_object('basis','day','hours_per_day',8,'unit_rate',600,'original_hours',80));
 ver:=set_fee_agreement(t,pd2,null,jsonb_build_object('basis','day','hours_per_day',7.5,'unit_rate',650));
 ver:=set_fee_agreement(t,ph,null,jsonb_build_object('basis','hourly','unit_rate',120));
 ver:=set_fee_agreement(t,pn,null,jsonb_build_object('basis','hourly'));
 ver:=set_fee_agreement(t,pf,null,jsonb_build_object('basis','fixed','original_fee',1000));
 ver:=set_fee_agreement(t,pr,null,jsonb_build_object('basis','fixed','original_fee',1000));
 ver:=set_fee_agreement(t,pm,null,jsonb_build_object('basis','milestone','original_fee',2000));
 ver:=set_fee_agreement(t,pt,null,jsonb_build_object('basis','retainer','monthly_amount',800));

 -- ===== Previews: single and bulk agree =====
 j:=invoice_eligible(t,w1,w1+6); k:=billing_candidates(t,w1,w1+6);
 if (coalesce((select (x->'lines'->0->>'value')::numeric=300 and (x->'lines'->0->>'rate')::numeric=75 and x->'lines'->0->>'rate_basis'='agreed_day' and x->'time_rule'->>'mode'='agreed_day' from jsonb_array_elements(j->'projects') x where x->>'project_id'=pd::text),false)) then passes:=passes+1;else fails:=fails||'single preview: 4 hours at 600 a day of 8 hours is 300;';end if;
 if (coalesce((select (x->'time'->0->>'value')::numeric=300 and (x->'time'->0->>'rate')::numeric=75 and x->'time'->0->>'rate_basis'='agreed_day' from jsonb_array_elements(k->'projects') x where x->>'project_id'=pd::text),false)) then passes:=passes+1;else fails:=fails||'bulk preview: 4 hours at 600 a day of 8 hours is 300;';end if;
 if (coalesce((select (x->'lines'->0->>'value')::numeric=360 and (x->'lines'->0->>'rate')::numeric=120 and x->'lines'->0->>'rate_basis'='agreed_hourly' from jsonb_array_elements(j->'projects') x where x->>'project_id'=ph::text),false)
     and coalesce((select (x->'time'->0->>'value')::numeric=360 and (x->'time'->0->>'rate')::numeric=120 from jsonb_array_elements(k->'projects') x where x->>'project_id'=ph::text),false)) then passes:=passes+1;else fails:=fails||'agreed hourly rate replaces the person''s rate in both previews;';end if;
 if (coalesce((select (x->'lines'->0->>'value')::numeric=180 and x->'lines'->0->>'rate_basis'='employee' and x->'time_rule'->>'mode'='employee' from jsonb_array_elements(j->'projects') x where x->>'project_id'=pn::text),false)
     and coalesce((select (x->'time'->0->>'value')::numeric=180 from jsonb_array_elements(k->'projects') x where x->>'project_id'=pn::text),false)) then passes:=passes+1;else fails:=fails||'hourly agreement with no rate falls back to the person''s rate;';end if;
 if (coalesce((select (x->'lines'->0->>'value')::numeric=180 and coalesce(jsonb_typeof(x->'time_rule'),'null')='null' from jsonb_array_elements(j->'projects') x where x->>'project_id'=pl::text),false)) then passes:=passes+1;else fails:=fails||'a project without a fee agreement is priced as before;';end if;
 if (coalesce((select x->'time_rule'->>'mode'='blocked' from jsonb_array_elements(j->'projects') x where x->>'project_id'=pf::text),false)
     and coalesce((select x->'time_rule'->>'mode'='blocked' and jsonb_array_length(x->'expenses')=1 and (x->'expenses'->0->>'amount')::numeric=100 from jsonb_array_elements(k->'projects') x where x->>'project_id'=pf::text),false)) then passes:=passes+1;else fails:=fails||'fixed fee time is shown as covered in both previews, with its expense still listed;';end if;
 if (coalesce((select (select sum((l->>'value')::numeric) from jsonb_array_elements(x->'lines') l)=736.67 from jsonb_array_elements(j->'projects') x where x->>'project_id'=pd2::text),false)) then passes:=passes+1;else fails:=fails||'650 a day of 7.5 hours: 7.5 h is 650.00 and 1 h is 86.67;';end if;

 -- ===== Single draft at the agreed day rate =====
 begin perform confirm_invoice_draft(t,pd,w1,w1+6,td-2,td+12,'','',null,1,4,360,gen_random_uuid(),array[ld]);fails:=fails||'day-rate draft at the person''s rate accepted;';exception when others then if sqlerrm like 'STALE_PREVIEW%' then passes:=passes+1;else fails:=fails||('day-rate draft at the person''s rate: '||sqlerrm||';');end if;end;
 begin perform confirm_invoice_draft(t,pd,w1,w1+6,td-2,td+12,'','',jsonb_build_array(jsonb_build_object('employee_id',ew,'standard_rate',75,'rate',95)),1,4,380,gen_random_uuid(),array[ld]);fails:=fails||'typed rate on an agreed-rate project accepted;';exception when others then if sqlerrm like 'FEE_RATE_AGREED%' then passes:=passes+1;else fails:=fails||('typed rate on an agreed-rate project: '||sqlerrm||';');end if;end;
 d1:=confirm_invoice_draft(t,pd,w1,w1+6,td-2,td+12,'PO-9','',null,1,4,300,q1,array[ld]);
 if (coalesce(((select total_value=300 and total_hours=4 and fee_total=0 from invoice_drafts where id=d1) and (select value=300 and rate=75 and standard_rate=75 and not rate_overridden and rate_basis='agreed_day' and day_rate=600 and hours_per_day=8 from invoice_draft_lines where draft_id=d1)
   and (select sum(value)=300 from invoice_draft_lines where draft_id=d1)),false)) then passes:=passes+1;else fails:=fails||'single draft: 300 for 4 hours, with the day rate and hours per day frozen on the line;';end if;
 if (coalesce((confirm_invoice_draft(t,pd,w1,w1+6,td-2,td+12,'PO-9','',null,1,4,300,q1,array[ld])=d1 and (select count(*) from invoice_drafts where project_id=pd)=1),false)) then passes:=passes+1;else fails:=fails||'a repeated confirm makes one draft;';end if;
 perform set_invoice_draft_status(t,d1,'void','Wrong PO',(select version from invoice_drafts where id=d1));
 d1:=confirm_invoice_draft(t,pd,w1,w1+6,td-2,td+12,'PO-10','',null,1,4,300,gen_random_uuid(),array[ld]);
 if (coalesce(((select total_value=300 from invoice_drafts where id=d1) and (select count(*) from invoice_draft_lines where timesheet_line_id=ld and active)=1),false)) then passes:=passes+1;else fails:=fails||'after a void the hours are drafted again at the agreed rate, once;';end if;

 -- ===== Bulk creation =====
 begin perform create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',ph,'line_ids',jsonb_build_array(lh),'expense_ids','[]'::jsonb,'expected_value',270)));fails:=fails||'bulk draft at the person''s rate on an agreed-rate project accepted;';exception when others then if sqlerrm like 'STALE_PREVIEW%' then passes:=passes+1;else fails:=fails||('bulk draft at the person''s rate on an agreed-rate project: '||sqlerrm||';');end if;end;
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(
   jsonb_build_object('project_id',ph,'line_ids',jsonb_build_array(lh),'expense_ids','[]'::jsonb,'expected_value',360),
   jsonb_build_object('project_id',pn,'line_ids',jsonb_build_array(ln),'expense_ids','[]'::jsonb,'expected_value',180),
   jsonb_build_object('project_id',pd2,'line_ids',jsonb_build_array(ld2,ld3),'expense_ids','[]'::jsonb,'expected_value',736.67),
   jsonb_build_object('project_id',pl,'line_ids',jsonb_build_array(ll),'expense_ids','[]'::jsonb,'expected_value',180)));
 if (coalesce(((select total_value=360 from invoice_drafts where project_id=ph and status<>'void') and (select rate=120 and rate_basis='agreed_hourly' and day_rate is null from invoice_draft_lines where timesheet_line_id=lh and active)
   and (select total_value=180 from invoice_drafts where project_id=pn and status<>'void') and (select rate=90 and rate_basis='employee' from invoice_draft_lines where timesheet_line_id=ln and active)
   and (select total_value=180 from invoice_drafts where project_id=pl and status<>'void') and (select rate=90 and rate_basis='employee' from invoice_draft_lines where timesheet_line_id=ll and active)),false)) then passes:=passes+1;else fails:=fails||'bulk drafts: agreed hourly 360, fallback 180, unmanaged 180;';end if;
 if (coalesce(((select total_value=736.67 from invoice_drafts where project_id=pd2 and status<>'void') and (select value=650 and rate=86.67 and day_rate=650 and hours_per_day=7.5 from invoice_draft_lines where timesheet_line_id=ld2 and active)
   and (select value=86.67 from invoice_draft_lines where timesheet_line_id=ld3 and active)),false)) then passes:=passes+1;else fails:=fails||'bulk draft pro-rates an odd day rate from the day rate, not the rounded hourly figure;';end if;

 -- ===== No time on new drafts where agreed charges recover the fee =====
 begin perform confirm_invoice_draft(t,pf,w1,w1+6,td-2,td+12,'','',null,1,5,450,gen_random_uuid(),array[lf]);fails:=fails||'single time draft on a fixed fee project accepted;';exception when others then if sqlerrm like 'FEE_TIME_COVERED%' then passes:=passes+1;else fails:=fails||('single time draft on a fixed fee project: '||sqlerrm||';');end if;end;
 begin perform create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',pf,'line_ids',jsonb_build_array(lf),'expense_ids','[]'::jsonb,'expected_value',450)));fails:=fails||'bulk time draft on a fixed fee project accepted;';exception when others then if sqlerrm like 'FEE_TIME_COVERED%' then passes:=passes+1;else fails:=fails||('bulk time draft on a fixed fee project: '||sqlerrm||';');end if;end;
 begin perform create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',pf,'line_ids',jsonb_build_array(lf),'expense_ids',jsonb_build_array(e1),'expected_value',550)));fails:=fails||'bulk time with expenses on a fixed fee project accepted;';exception when others then if sqlerrm like 'FEE_TIME_COVERED%' then passes:=passes+1;else fails:=fails||('bulk time with expenses on a fixed fee project: '||sqlerrm||';');end if;end;
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',pf,'line_ids','[]'::jsonb,'expense_ids',jsonb_build_array(e1),'expected_value',100)));
 if (coalesce(((select total_value=0 and expense_total=100 and line_count=0 from invoice_drafts where id=(j->'drafts'->>0)::uuid) and (select count(*) from invoice_draft_lines l join invoice_drafts d on d.id=l.draft_id where d.project_id=pf)=0),false)) then passes:=passes+1;else fails:=fails||'an expense-only recharge is still drafted on a fixed fee project;';end if;
 ch:=save_fee_charge(t,pf,jsonb_build_object('kind','instalment','label','Stage 1 on appointment','amount',600),gen_random_uuid());
 j:=create_fee_charge_draft(t,pf,array[ch],td,td+14,'','',20,600,gen_random_uuid()); dc:=(j->>'id')::uuid;
 if (coalesce(((select fee_total=600 and total_value=0 from invoice_drafts where id=dc) and (fee_position(t,pf)->0->'billing'->>'charges')::numeric=600 and (fee_position(t,pf)->0->'billing'->>'time')::numeric=0),false)) then passes:=passes+1;else fails:=fails||'the agreed charge is drafted while time stays off the invoice;';end if;
 if (coalesce(((select approved_chargeable=5 from jsonb_to_recordset(project_profitability(t)) as r(project_id uuid, approved_chargeable numeric) where r.project_id=pf)),false)) then passes:=passes+1;else fails:=fails||'the hours worked on the fixed fee project are still counted;';end if;

 -- ===== Earlier drafts kept when a project opts in =====
 if (coalesce(((select status='draft' and total_value=180 from invoice_drafts where id=dr) and (select active and rate=90 and rate_basis='employee' from invoice_draft_lines where draft_id=dr)),false)) then passes:=passes+1;else fails:=fails||'a draft made before the agreement keeps its lines and rate;';end if;
 perform set_invoice_draft_status(t,dr,'review','',(select version from invoice_drafts where id=dr));
 if (coalesce(((select status='reviewed' from invoice_drafts where id=dr) and (fee_position(t,pr)->0->'billing'->>'time')::numeric=180),false)) then passes:=passes+1;else fails:=fails||'the earlier draft can still be reviewed and counts against the fee;';end if;
 begin perform confirm_invoice_draft(t,pr,w1,w1+6,td-2,td+12,'','',null,1,1,90,gen_random_uuid(),array[lr2]);fails:=fails||'new time draft after opting in accepted;';exception when others then if sqlerrm like 'FEE_TIME_COVERED%' then passes:=passes+1;else fails:=fails||('new time draft after opting in: '||sqlerrm||';');end if;end;

 -- ===== Costs of hours are not repriced; permissions =====
 if (coalesce(((select a.labour_cost>0 and a.labour_cost=2*b.labour_cost and a.chargeable_value=360 from jsonb_to_recordset(project_profitability(t)) as a(project_id uuid, labour_cost numeric, chargeable_value numeric),
   jsonb_to_recordset(project_profitability(t)) as b(project_id uuid, labour_cost numeric) where a.project_id=pd and b.project_id=pl)),false)) then passes:=passes+1;else fails:=fails||'labour cost and standard value of the hours are unchanged by the agreed rate;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform billing_candidates(t,w1,w1+6);fails:=fails||'resource manager reads billing accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('resource manager reads billing: '||sqlerrm||';');end if;end;
 begin perform fee_time_rule(t,pd);fails:=fails||'direct call of the internal rate rule accepted;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform invoice_priced_lines(t,null,w1,w1+6);fails:=fails||'direct call of the internal priced lines accepted;';exception when insufficient_privilege then passes:=passes+1;end;
 execute 'reset role';
 -- ===== Backstop on the table itself, and the other charge-based bases =====
 begin insert into invoice_draft_lines(tenant_id,draft_id,timesheet_line_id,employee_id,employee_name,work_date,hours,standard_rate,rate,value) values(t,dc,lf,ew,'ZZ Employee',w1+3,5,90,90,450);fails:=fails||'time line written straight onto a fixed fee draft accepted;';exception when others then if sqlerrm like 'FEE_TIME_COVERED%' then passes:=passes+1;else fails:=fails||('time line written straight onto a fixed fee draft: '||sqlerrm||';');end if;end;
 if (coalesce(((select mode='blocked' from fee_time_rule(t,pm)) and (select mode='blocked' from fee_time_rule(t,pt)) and (select count(*) from fee_time_rule(t,pl))=0),false)) then passes:=passes+1;else fails:=fails||'milestone and retainer projects are covered too; an unmanaged project has no rule;';end if;
 raise exception 'RESULT passes=% fails=[%]',passes,fails;
end $$;
