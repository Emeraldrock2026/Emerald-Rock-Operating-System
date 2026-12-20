-- Fee ceiling after migration 0084 changed the draft guard: a capped fee still stops single, bulk and repeat drafts going above it, a draft that is not growing can still be
-- reviewed, and a void frees the room again. Capped fees have no agreed rate, so time is at the person's rate. Stand-in business only; the final RESULT exception rolls everything back.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000fa01'; u uuid:='10000000-0000-0000-0000-00000000fa01'; w uuid:='10000000-0000-0000-0000-00000000fa02';
 eo uuid:='20000000-0000-0000-0000-00000000fa01'; ew uuid:='20000000-0000-0000-0000-00000000fa02'; c uuid:='30000000-0000-0000-0000-00000000fa01'; p uuid:='40000000-0000-0000-0000-00000000fa01';
 w1 date:='2026-11-30'; td date:=(now() at time zone 'Europe/London')::date; s uuid; ver int; j jsonb; l1 uuid; l2 uuid; l3 uuid; d1 uuid; passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'ZZ Fee cap','ZZ Cap','ZFC',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id in('clients_projects','resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values(t,u,'owner@zfc.test','owner_admin','active',true),(t,w,'emp@zfc.test','employee','active',false);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'ZZ Owner',u),(ew,t,'ZZ Employee',w);
 insert into clients(id,tenant_id,name) values(c,t,'ZZ Acme Developments');
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date,client_id) values(p,t,'Capped job','active','2026-11-01','2027-06-01',c);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,p,w1,4);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',4,'client_narrative','Survey'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',p,'actual_hours',3,'client_narrative','Report'),jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',p,'actual_hours',2,'client_narrative','Workshop')));
 select id into l1 from timesheet_lines where timesheet_id=s and work_date=w1; select id into l2 from timesheet_lines where timesheet_id=s and work_date=w1+1; select id into l3 from timesheet_lines where timesheet_id=s and work_date=w1+2;
 ver:=submit_timesheet(s,ver);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 ver:=decide_timesheet(s,ver,'approve'); perform set_employee_rate(t,ew,'2026-01-01',40000,4000,2000,0,1600,90);
 ver:=set_fee_agreement(t,p,null,jsonb_build_object('basis','capped','original_fee',500,'original_hours',100));
 begin perform confirm_invoice_draft(t,p,w1,w1+6,td-2,td+12,'','',null,3,9,810,gen_random_uuid(),array[l1,l2,l3]);fails:=fails||'single draft above the capped fee accepted;';exception when others then if sqlerrm like 'FEE_CAP_EXCEEDED%' then passes:=passes+1;else fails:=fails||('single draft above the capped fee: '||sqlerrm||';');end if;end;
 begin perform create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l1,l2),'expense_ids','[]'::jsonb,'expected_value',630)));fails:=fails||'bulk draft above the capped fee accepted;';exception when others then if sqlerrm like 'FEE_CAP_EXCEEDED%' then passes:=passes+1;else fails:=fails||('bulk draft above the capped fee: '||sqlerrm||';');end if;end;
 if (coalesce(((select count(*) from invoice_drafts where project_id=p)=0),false)) then passes:=passes+1;else fails:=fails||'a refused draft leaves nothing behind;';end if;
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l1),'expense_ids','[]'::jsonb,'expected_value',360)));d1:=(j->'drafts'->>0)::uuid;
 if (coalesce(((select total_value=360 from invoice_drafts where id=d1) and (select rate=90 and rate_basis='employee' from invoice_draft_lines where draft_id=d1)),false)) then passes:=passes+1;else fails:=fails||'a draft within the cap is made at the person''s rate;';end if;
 begin perform create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l2),'expense_ids','[]'::jsonb,'expected_value',270)));fails:=fails||'second draft taking the total above the cap accepted;';exception when others then if sqlerrm like 'FEE_CAP_EXCEEDED%' then passes:=passes+1;else fails:=fails||('second draft taking the total above the cap: '||sqlerrm||';');end if;end;
 perform set_invoice_draft_status(t,d1,'review','',(select version from invoice_drafts where id=d1));
 if (coalesce(((select status='reviewed' from invoice_drafts where id=d1)),false)) then passes:=passes+1;else fails:=fails||'a draft within the cap can be reviewed;';end if;
 perform set_invoice_draft_status(t,d1,'unreview','',(select version from invoice_drafts where id=d1)); perform set_invoice_draft_status(t,d1,'void','Wrong PO',(select version from invoice_drafts where id=d1));
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l2,l3),'expense_ids','[]'::jsonb,'expected_value',450)));
 if (coalesce(((fee_position(t,p)->0->'billing'->>'time')::numeric=450),false)) then passes:=passes+1;else fails:=fails||'a void frees the room under the cap;';end if;
 begin perform confirm_invoice_draft(t,p,w1,w1+6,td-2,td+12,'','',null,1,4,360,gen_random_uuid(),array[l1]);fails:=fails||'draft above the cap after a void accepted;';exception when others then if sqlerrm like 'FEE_CAP_EXCEEDED%' then passes:=passes+1;else fails:=fails||('draft above the cap after a void: '||sqlerrm||';');end if;end;
 raise exception 'RESULT passes=% fails=[%]',passes,fails;
end $$;
