-- Project financial dashboard and WIP (migration 0086): finance-only reads, mixed fee bases, missing rates, under and overbilling inputs, approved variations once and pending apart,
-- planner cost to come, estimates kept as history and ordered by a per-project revision (migration 0087: same timestamp, same date, replay, backdated entry), issued invoices net and gross, receipts with a reversal, a cancelled invoice, and a hand-recorded invoice with no project.
-- Stand-in businesses only; the final RESULT exception rolls everything back. Run with a privileged database connection.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000fb01'; t2 uuid:='00000000-0000-0000-0000-00000000fb02';
 u uuid:='10000000-0000-0000-0000-00000000fb01'; w uuid:='10000000-0000-0000-0000-00000000fb02'; rc uuid:='10000000-0000-0000-0000-00000000fb03'; o uuid:='10000000-0000-0000-0000-00000000fb04'; x uuid:='10000000-0000-0000-0000-00000000fb05';
 eo uuid:='20000000-0000-0000-0000-00000000fb01'; ew uuid:='20000000-0000-0000-0000-00000000fb02'; ex uuid:='20000000-0000-0000-0000-00000000fb03';
 c uuid:='30000000-0000-0000-0000-00000000fb01';
 pd uuid:='40000000-0000-0000-0000-00000000fb01'; pf uuid:='40000000-0000-0000-0000-00000000fb02'; pm uuid:='40000000-0000-0000-0000-00000000fb03'; pt uuid:='40000000-0000-0000-0000-00000000fb04';
 pl uuid:='40000000-0000-0000-0000-00000000fb05'; pu uuid:='40000000-0000-0000-0000-00000000fb06';
 w1 date:='2026-11-30'; td date:=(now() at time zone 'Europe/London')::date; m0 date;
 s uuid; s2 uuid; ver int; j jsonb; k jsonb; r jsonb; ld uuid; d1 uuid; d2 uuid; d3 uuid; i1 uuid; i2 uuid; i3 uuid; rc1 uuid; rc2 uuid; v1 uuid; c1 uuid; c2 uuid; c3 uuid; e1 uuid; q1 uuid:=gen_random_uuid(); passes int:=0; fails text:='';
begin
 m0 := date_trunc('month', td)::date;
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'ZZ Project financials','ZZ Fin','ZPF',true),(t2,'ZZ Financials other','ZZ Other','ZPO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@zpf.test','owner_admin','active',true),(t,rc,'rm@zpf.test','resource_manager','active',true),(t,w,'emp@zpf.test','employee','active',false),(t,x,'emp2@zpf.test','employee','active',false),(t2,o,'owner@zpo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'ZZ Owner',u),(ew,t,'ZZ Employee',w),(ex,t,'ZZ Unrated',x);
 insert into clients(id,tenant_id,name) values(c,t,'ZZ Acme Developments');
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date,client_id) values(pd,t,'Day rate job','active','2026-11-01','2027-06-01',c),(pf,t,'Fixed job','active','2026-11-01','2027-06-01',c),
  (pm,t,'Milestone job','active','2026-11-01','2027-06-01',c),(pt,t,'Retainer job','active','2026-11-01','2027-06-01',c),(pl,t,'Legacy job','active','2026-11-01','2027-06-01',c),(pu,t,'Unrated job','active','2026-11-01','2027-06-01',c);
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours,budget_basis,original_budget) values(pl,t,1000,20,'revenue',1000);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,pd,w1,1),(t,ew,pf,w1,1),(t,ew,pl,w1,1),(t,ex,pu,w1,1),(t,ew,pd,td+3,4),(t,ex,pu,td+3,2);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',pd,'actual_hours',4,'client_narrative','Half day'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',pd,'actual_hours',8,'client_narrative','Full day'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',pf,'actual_hours',5,'client_narrative','Fixed work'),
  jsonb_build_object('work_date',w1+3,'kind','project_chargeable','project_id',pl,'actual_hours',2,'client_narrative','Legacy work'),
  jsonb_build_object('work_date',w1+4,'kind','project_non_chargeable','project_id',pl,'actual_hours',1,'client_narrative','')));
 select id into ld from timesheet_lines where timesheet_id=s and project_id=pd and work_date=w1;
 ver:=submit_timesheet(s,ver);
 e1:=save_expense(t,null,null,jsonb_build_object('expense_date',w1,'project_id',pd,'category','travel','details','Rail ticket','paid_by','company','cost_amount',120,'vat_amount',20,'rechargeable',true,'recharge_amount',110,'reimburse_amount',0));
 perform move_expense(t,e1,(select version from expenses where id=e1),'submit');
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',x,'role','authenticated')::text,true); execute 'set local role authenticated';
 s2:=open_timesheet(t,w1,false);
 perform submit_timesheet(s2,save_timesheet(s2,(select version from timesheets where id=s2),jsonb_build_array(jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',pu,'actual_hours',3,'client_narrative','No rate yet'))));
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 perform decide_timesheet(s,ver,'approve'); perform decide_timesheet(s2,(select version from timesheets where id=s2),'approve');
 perform set_employee_rate(t,ew,'2026-01-01',40000,4000,2000,0,1600,90);
 perform decide_expense(t,e1,(select version from expenses where id=e1),'approve',null,110);
 ver:=set_fee_agreement(t,pd,null,jsonb_build_object('basis','day','hours_per_day',8,'unit_rate',600,'original_fee',6000,'original_hours',80,'agreement_reference','PO-1'));
 ver:=set_fee_agreement(t,pf,null,jsonb_build_object('basis','fixed','original_fee',1000,'original_hours',40));
 ver:=set_fee_agreement(t,pm,null,jsonb_build_object('basis','milestone','original_fee',2000));
 ver:=set_fee_agreement(t,pt,null,jsonb_build_object('basis','retainer','monthly_amount',800));
 update project_commercials set budget_basis='cost', original_budget=500 where project_id=pd;
 insert into budget_adjustments(tenant_id,project_id,amount,reason,effective_on) values(t,pd,100,'More travel',td);

 -- ===== Permissions =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform project_financials(t);fails:=fails||'employee reads project financials accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee reads project financials: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform project_financials(t,pd);fails:=fails||'resource manager with commercial access reads project financials accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('resource manager reads project financials: '||sqlerrm||';');end if;end;
 begin perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',50,'as_at',td),gen_random_uuid());fails:=fails||'resource manager records an estimate accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('resource manager records an estimate: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform project_financials(t);fails:=fails||'another business reads project financials accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('another business reads project financials: '||sqlerrm||';');end if;end;
 begin perform project_financials(t2,pd);fails:=fails||'a project of another business accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('a project of another business: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';

 -- ===== Variations: approved once, pending apart =====
 j:=save_fee_variation(t,pf,null,null,jsonb_build_object('title','Extra survey','price',200,'extra_hours',5),gen_random_uuid());v1:=(j->>'id')::uuid;
 perform move_fee_variation(t,v1,1,'submit',jsonb_build_object('on',td,'submitted_to','J Client'),null);
 perform move_fee_variation(t,v1,2,'approve',jsonb_build_object('authoriser','J Client','on',td,'evidence_reference','EMAIL-1'),q1);
 begin perform move_fee_variation(t,v1,2,'approve',jsonb_build_object('authoriser','J Client','on',td,'evidence_reference','EMAIL-1'),q1); exception when others then null; end;
 perform save_fee_variation(t,pf,null,null,jsonb_build_object('title','Second request','price',300,'extra_hours',8),gen_random_uuid());
 perform save_fee_variation(t,pf,null,null,jsonb_build_object('title','Unpriced request','extra_hours',2),gen_random_uuid());

 -- ===== Charges, drafts, invoices, receipts =====
 c1:=save_fee_charge(t,pf,jsonb_build_object('kind','instalment','label','Stage 1','amount',600),gen_random_uuid());
 j:=create_fee_charge_draft(t,pf,array[c1],td-5,td+9,'','',20,600,gen_random_uuid());d2:=(j->>'id')::uuid; perform set_invoice_draft_status(t,d2,'review','',(select version from invoice_drafts where id=d2));
 i2:=record_issued_invoice(t,c,'ZZ-INV-2',td-5,td+9,720,d2,'',gen_random_uuid());
 j:=create_invoice_batch(t,gen_random_uuid(),td-20,td-6,20,jsonb_build_array(jsonb_build_object('project_id',pd,'line_ids',jsonb_build_array(ld),'expense_ids',jsonb_build_array(e1),'expected_value',410)));d1:=(j->'drafts'->>0)::uuid;
 perform set_invoice_draft_status(t,d1,'review','',(select version from invoice_drafts where id=d1));
 i1:=record_issued_invoice(t,c,'ZZ-INV-1',td-20,td-6,492,d1,'',gen_random_uuid());
 rc1:=record_invoice_receipt(t,i1,td-3,200,'',(select version from issued_invoices where id=i1),gen_random_uuid());
 rc2:=record_invoice_receipt(t,i1,td-2,100,'',(select version from issued_invoices where id=i1),gen_random_uuid());
 perform reverse_invoice_receipt(t,rc2,td-1,'Bounced',(select version from issued_invoices where id=i1),gen_random_uuid());
 c2:=save_fee_charge(t,pm,jsonb_build_object('kind','milestone','label','Baseline accepted','amount',1000),gen_random_uuid()); perform update_fee_charge(t,c2,1,'achieved',jsonb_build_object('on',td-1));
 c3:=save_fee_charge(t,pm,jsonb_build_object('kind','milestone','label','Final report','amount',500),gen_random_uuid());
 j:=create_fee_charge_draft(t,pm,array[c2],td-1,td+13,'','',20,1000,gen_random_uuid());d3:=(j->>'id')::uuid; perform set_invoice_draft_status(t,d3,'review','',(select version from invoice_drafts where id=d3));
 i3:=record_issued_invoice(t,c,'ZZ-INV-3',td-1,td+13,1200,d3,'',gen_random_uuid()); perform cancel_issued_invoice(t,i3,'Wrong PO',(select version from issued_invoices where id=i3));
 perform save_fee_charge(t,pt,jsonb_build_object('kind','retainer','label','Retainer two months ago','amount',800,'period_month',(m0 - interval '2 months')::date),gen_random_uuid());
 perform save_fee_charge(t,pt,jsonb_build_object('kind','retainer','label','Retainer this month','amount',800,'period_month',m0),gen_random_uuid());
 perform record_issued_invoice(t,c,'ZZ-MAN-1',td-8,td+6,500,null,'',gen_random_uuid());

 -- ===== Estimates: kept as history, newest wins, repeat makes one =====
 begin perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',101,'as_at',td),gen_random_uuid());fails:=fails||'progress above 100 accepted;';exception when others then if sqlerrm like 'ESTIMATE_INVALID%' then passes:=passes+1;else fails:=fails||('progress above 100: '||sqlerrm||';');end if;end;
 begin perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',10,'as_at',td+1),gen_random_uuid());fails:=fails||'estimate dated in the future accepted;';exception when others then if sqlerrm like 'ESTIMATE_INVALID%' then passes:=passes+1;else fails:=fails||('estimate dated in the future: '||sqlerrm||';');end if;end;
 perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',25,'as_at',td-1),gen_random_uuid());
 q1:=gen_random_uuid(); perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',40,'cost_to_complete',300,'as_at',td,'note','After the workshop'),q1); perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',40,'cost_to_complete',300,'as_at',td),q1);
 if (coalesce(((select count(*) from project_financial_estimates where project_id=pf)=2),false)) then passes:=passes+1;else fails:=fails||'a repeated estimate is recorded once and the earlier one is kept;';end if;
 begin insert into project_financial_estimates(tenant_id,project_id,request_id,as_at,progress_percent) values(t,pf,gen_random_uuid(),td,99);fails:=fails||'estimate written directly accepted;';exception when insufficient_privilege then passes:=passes+1;end;

 -- ===== Facts =====
 k:=project_financials(t);
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pd::text;
 if (coalesce(((r->'time'->>'value_agreed')::numeric=900 and (r->'time'->>'value_standard')::numeric=1080 and (r->'time'->>'labour_cost')::numeric=345 and (r->'time'->>'approved_hours')::numeric=12),false)) then passes:=passes+1;else fails:=fails||('day rate: 12 h earn 900 at 600 a day, cost 345 at the cost rate: '||coalesce(r->>'time','null')||';');end if;
 if (coalesce(((r->'issued'->>'count')::int=1 and (r->'issued'->>'gross')::numeric=492 and (r->'issued'->>'net_time')::numeric=300 and (r->'issued'->>'net_expenses')::numeric=110 and (r->'issued'->>'mismatch')::int=0),false)) then passes:=passes+1;else fails:=fails||('issued: 300 time and 110 recharges net, 492 gross: '||coalesce(r->>'issued','null')||';');end if;
 if (coalesce(((r->'issued'->>'received')::numeric=200 and (r->'issued'->>'outstanding')::numeric=292 and (r->'issued'->>'overdue')::numeric=292 and (r->'issued'->>'reversed_count')::int=1 and (r->'issued'->>'reversed')::numeric=100),false)) then passes:=passes+1;else fails:=fails||('receipts: 200 after one reversal of 100, 292 outstanding and overdue: '||coalesce(r->>'issued','null')||';');end if;
 if (coalesce(((r->'expenses'->>'cost')::numeric=100 and (r->'expenses'->>'recharge')::numeric=110 and (r->'budget'->>'basis')='cost' and (r->'budget'->>'current')::numeric=600 and (r->'planned'->>'hours')::numeric=4 and (r->'planned'->>'cost')::numeric=115 and (r->'drafts'->>'count')::int=0),false)) then passes:=passes+1;else fails:=fails||('expense cost net of VAT, cost budget with its adjustment, bookings from today costed: '||coalesce(r::text,'null')||';');end if;
 if (coalesce(((r->'fee'->>'original_fee')::numeric=6000 and (r->'fee'->>'agreed_fee')::numeric=6000 and r->'fee'->>'basis'='day' and (r->'fee'->'approved'->>'count')::int=0),false)) then passes:=passes+1;else fails:=fails||'day rate fee: original and revised 6000;';end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pf::text;
 if (coalesce(((r->'fee'->>'original_fee')::numeric=1000 and (r->'fee'->>'agreed_fee')::numeric=1200 and (r->'fee'->'approved'->>'fee')::numeric=200 and (r->'fee'->'approved'->>'count')::int=1 and (r->'fee'->>'budget_hours')::numeric=45
   and (r->'fee'->'pending'->>'count')::int=2 and (r->'fee'->'pending'->>'fee')::numeric=300 and (r->'fee'->'pending'->>'unpriced')::int=1),false)) then passes:=passes+1;else fails:=fails||('fixed fee: approved variation counted once (1000 + 200), pending 300 apart: '||coalesce(r->>'fee','null')||';');end if;
 if (coalesce((r->'time'->'value_agreed'='null'::jsonb and (r->'time'->>'approved_hours')::numeric=5 and (r->'estimate'->>'progress_percent')::numeric=40 and (r->'estimate'->>'cost_to_complete')::numeric=300
   and (r->'issued'->>'net_fees')::numeric=600 and (r->'issued'->>'net_time')::numeric=0 and (r->'issued'->>'gross')::numeric=720 and (r->'issued'->>'overdue')::numeric=0),false)) then passes:=passes+1;else fails:=fails||('fixed fee: hours give no earned value, newest estimate 40 percent, 600 net issued as agreed charges: '||coalesce(r::text,'null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pm::text;
 if (coalesce(((r->'charges'->>'milestone_reached')::numeric=1000 and (r->'charges'->>'milestone_total')::numeric=1500 and (r->'charges'->>'milestone_open')::int=1),false)) then passes:=passes+1;else fails:=fails||'milestones: 1000 reached of 1500, one open;';end if;
 if (coalesce(((r->'issued'->>'count')::int=0 and (r->'issued'->>'gross')::numeric=0 and (r->'issued'->>'net_fees')::numeric=0 and (r->'issued'->>'cancelled_count')::int=1 and (r->'issued'->>'cancelled_gross')::numeric=1200
   and (r->'drafts'->>'count')::int=1 and (r->'drafts'->>'fees')::numeric=1000 and (r->'drafts'->>'vat')::numeric=200),false)) then passes:=passes+1;else fails:=fails||('a cancelled invoice is shown apart, not as issued, and its draft is back among the drafts: '||coalesce(r::text,'null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pt::text;
 if (coalesce(((r->'charges'->>'retainer_ended')::numeric=800 and (r->'charges'->>'retainer_total')::numeric=1600),false)) then passes:=passes+1;else fails:=fails||'retainer: only the month that has ended is earned;';end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pl::text;
 if (coalesce((r->'fee'->'basis'='null'::jsonb and (r->'time'->>'value_standard')::numeric=180 and r->'time'->'value_agreed'='null'::jsonb and (r->'time'->>'approved_hours')::numeric=3 and (r->'time'->>'chargeable_hours')::numeric=2 and (r->'time'->>'labour_cost')::numeric=86.25
   and (r->'budget'->>'basis')='revenue'),false)) then passes:=passes+1;else fails:=fails||('no fee agreement: chargeable time at the person''s rate, cost over all approved hours: '||coalesce(r::text,'null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pu::text;
 if (coalesce((r->'time'->'labour_cost'='null'::jsonb and r->'time'->'value_standard'='null'::jsonb and (r->'time'->>'unrated_hours')::numeric=3 and (r->'time'->>'unrated_chargeable_hours')::numeric=3
   and r->'planned'->'cost'='null'::jsonb and (r->'planned'->>'unrated_hours')::numeric=2),false)) then passes:=passes+1;else fails:=fails||('missing rates: cost and value withheld, never zero: '||coalesce(r::text,'null')||';');end if;
 if (coalesce(((k->'unlinked'->>'count')::int=1 and (k->'unlinked'->>'gross')::numeric=500 and (k->'unlinked'->>'outstanding')::numeric=500 and k->'unlinked'->'items'->0->>'invoice_number'='ZZ-MAN-1'
   and (select sum((e->'issued'->>'gross')::numeric) from jsonb_array_elements(k->'projects') e)=1212),false)) then passes:=passes+1;else fails:=fails||('a hand-recorded invoice with no draft is flagged and in no project: '||coalesce(k->>'unlinked','null')||';');end if;
 -- ===== Estimate order: revision decides, never the clock or a random id =====
 if (coalesce(((select count(distinct created_at)=1 and array_agg(revision order by revision)=array[1,2] and array_agg(progress_percent order by revision)=array[25,40]::numeric[] from project_financial_estimates where project_id=pf)),false)) then passes:=passes+1;else fails:=fails||'two estimates with the same timestamp are numbered 1 and 2 in the order recorded;';end if;
 perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',55,'as_at',td),gen_random_uuid());
 k:=project_financials(t,pf);
 if (coalesce(((k->'projects'->0->'estimate'->>'progress_percent')::numeric=55 and (k->'projects'->0->'estimate'->>'revision')::int=3 and k->'projects'->0->'estimate'->'cost_to_complete'='null'::jsonb),false)) then passes:=passes+1;else fails:=fails||('same date as the last estimate: the later one recorded is current: '||coalesce(k->'projects'->0->>'estimate','null')||';');end if;
 if (coalesce((set_project_estimate(t,pf,jsonb_build_object('progress_percent',40,'cost_to_complete',300,'as_at',td),q1)=(select id from project_financial_estimates where project_id=pf and revision=2) and (select count(*) from project_financial_estimates where project_id=pf)=3
   and (project_financials(t,pf)->'projects'->0->'estimate'->>'revision')::int=3),false)) then passes:=passes+1;else fails:=fails||'replaying an earlier save returns it, adds nothing and does not make it current again;';end if;
 perform set_project_estimate(t,pf,jsonb_build_object('progress_percent',10,'as_at',td-30,'note','Backdated correction'),gen_random_uuid());
 k:=project_financials(t,pf);
 if (coalesce(((k->'projects'->0->'estimate'->>'progress_percent')::numeric=10 and (k->'projects'->0->'estimate'->>'revision')::int=4 and (k->'projects'->0->'estimate'->>'as_at')::date=td-30),false)) then passes:=passes+1;else fails:=fails||('an estimate dated in the past but recorded last is current, shown with its own date: '||coalesce(k->'projects'->0->>'estimate','null')||';');end if;
 if (coalesce(((select array_agg((h->>'revision')::int order by ord)=array[4,3,2,1] and array_agg((h->>'progress_percent')::numeric order by ord)=array[10,55,40,25]::numeric[] from jsonb_array_elements(k->'projects'->0->'estimate_history') with ordinality x(h,ord))
   and project_financials(t)->'projects'->0->'estimate_history'='null'::jsonb),false)) then passes:=passes+1;else fails:=fails||('history lists every estimate newest first, for one project only: '||coalesce(k->'projects'->0->>'estimate_history','null')||';');end if;
 if (coalesce(((select e->'estimate'->>'revision' from jsonb_array_elements(project_financials(t)->'projects') e where e->>'project_id'=pf::text)='4'),false)) then passes:=passes+1;else fails:=fails||'the all-projects view agrees on the current estimate;';end if;
 k:=project_financials(t,pm);
 if (coalesce((jsonb_array_length(k->'projects')=1 and (k->'unlinked'->>'count')::int=1 and (k->>'time_enabled')::boolean),false)) then passes:=passes+1;else fails:=fails||'one project is returned on its own with its client''s unlinked invoices;';end if;
 execute 'reset role';
 insert into project_financial_estimates(tenant_id,project_id,request_id,as_at,progress_percent,revision,created_at) values(t,pf,gen_random_uuid(),td,70,1,now()-interval '1 year');
 if (coalesce(((select revision=5 from project_financial_estimates where project_id=pf and progress_percent=70) and (select count(*) from project_financial_estimates where project_id=pm)=0),false)) then passes:=passes+1;else fails:=fails||'a row written by a privileged connection still gets the next revision, whatever number or time it supplies;';end if;
 begin update project_financial_estimates set revision=9 where project_id=pf and revision=1;fails:=fails||'estimate revision edited;';exception when others then if sqlerrm like 'ESTIMATE_LOCKED%' then passes:=passes+1;else fails:=fails||('estimate revision edited: '||sqlerrm||';');end if;end;
 begin update project_financial_estimates set progress_percent=99 where project_id=pf;fails:=fails||'estimate history edited;';exception when others then if sqlerrm like 'ESTIMATE_LOCKED%' then passes:=passes+1;else fails:=fails||('estimate history edited: '||sqlerrm||';');end if;end;
 if (coalesce(((select count(*) from project_financial_estimates where tenant_id=t2)=0),false)) then passes:=passes+1;else fails:=fails||'the other business has no estimates;';end if;
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 k:=project_financials(t,pd);
 if (coalesce((k->'projects'->0->'time'='null'::jsonb and not (k->>'time_enabled')::boolean and (k->'projects'->0->'issued'->>'gross')::numeric=492),false)) then passes:=passes+1;else fails:=fails||'with Timesheets off, time figures are absent and invoices remain;';end if;
 execute 'reset role';
 -- ===== Migration 0088: bookings on a closure day or on approved leave are reported apart, and stay inside booked hours and cost =====
 update tenant_modules set enabled=true where tenant_id=t and module_id='timesheets'; -- a project is listed for its fee, time, expenses or invoices, so the unrated job needs its approved time back
 ld:=gen_random_uuid();
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,pd,td+5,2),(t,ex,pu,td+5,1),(t,ew,pd,td+9,5);
 insert into calendar_closures(tenant_id,kind,name,starts_on,ends_on) values(t,'shutdown','ZZ shutdown',td+5,td+5),(t2,'shutdown','ZZ other shutdown',td+9,td+9);
 insert into leave_periods(id,tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values(ld,t,ew,td-100,td+200,100);
 insert into leave_requests(tenant_id,employee_id,period_id,starts_on,ends_on,hours,day_hours,status) values(t,ew,ld,td+3,td+3,8,'[]','approved'),(t,ew,ld,td+9,td+9,8,'[]','pending');
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 k:=project_financials(t);
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pd::text;
 if (coalesce(((r->'planned'->>'hours')::numeric=11 and (r->'planned'->>'cost')::numeric=316.25 and (r->'planned'->>'blocked_hours')::numeric=6 and (r->'planned'->>'blocked_cost')::numeric=172.5),false)) then passes:=passes+1;else fails:=fails||('4 h on approved leave and 2 h on a closure day are 6 h blocked (172.50), still inside 11 h (316.25); pending leave and another business''s closure block nothing: '||coalesce(r->>'planned','null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pu::text;
 if (coalesce(((r->'planned'->>'hours')::numeric=3 and (r->'planned'->>'blocked_hours')::numeric=1 and r->'planned'->'blocked_cost'='null'::jsonb and r->'planned'->'cost'='null'::jsonb),false)) then passes:=passes+1;else fails:=fails||('blocked hours with no cost rate: hours shown, cost withheld, never zero: '||coalesce(r->>'planned','null')||';');end if;
 select e into r from jsonb_array_elements(k->'projects') e where e->>'project_id'=pf::text;
 if (coalesce(((r->'planned'->>'blocked_hours')::numeric=0 and (r->'planned'->>'blocked_cost')::numeric=0),false)) then passes:=passes+1;else fails:=fails||('a project with no blocked booking reports none: '||coalesce(r->>'planned','null')||';');end if;
 k:=project_financials(t,pd);
 if (coalesce(((k->'projects'->0->'planned'->>'blocked_hours')::numeric=6),false)) then passes:=passes+1;else fails:=fails||'one project and all projects agree on blocked hours;';end if;
 execute 'reset role';
 raise exception 'RESULT passes=% fails=[%]',passes,fails;
end $$;
