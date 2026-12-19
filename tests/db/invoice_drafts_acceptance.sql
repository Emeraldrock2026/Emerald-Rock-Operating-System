-- Finance: invoice drafts for hourly billing. Isolated fixtures only; the final RESULT exception rolls everything back.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f302'; t2 uuid:='00000000-0000-0000-0000-00000000f303';
 u uuid:='10000000-0000-0000-0000-00000000f302'; rc uuid:='10000000-0000-0000-0000-00000000f303';
 w uuid:='10000000-0000-0000-0000-00000000f305'; o uuid:='10000000-0000-0000-0000-00000000f307'; su uuid:='10000000-0000-0000-0000-00000000f308';
 eo uuid:='20000000-0000-0000-0000-00000000f302'; ew uuid:='20000000-0000-0000-0000-00000000f305'; eq uuid:='20000000-0000-0000-0000-00000000f307';
 c uuid:='30000000-0000-0000-0000-00000000f302'; c2 uuid:='30000000-0000-0000-0000-00000000f303';
 p uuid:='40000000-0000-0000-0000-00000000f302'; pn uuid:='40000000-0000-0000-0000-00000000f303'; q uuid:='40000000-0000-0000-0000-00000000f309';
 w1 date:='2026-11-30'; w2 date:='2026-12-07';
 q1 uuid:='60000000-0000-0000-0000-00000000f301'; q2 uuid:='60000000-0000-0000-0000-00000000f302'; q3 uuid:='60000000-0000-0000-0000-00000000f303'; q4 uuid:='60000000-0000-0000-0000-00000000f304';
 s uuid; ver int; n int; x numeric; j jsonb; k jsonb; d1 uuid; d2 uuid; d3 uuid; d4 uuid; who uuid; rec record; ov jsonb;
 passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Invoice SQL acceptance','Invoice SQL','IVQ',true),(t2,'Invoice SQL other','Invoice other','IVO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@ivq.test','owner_admin','active',true),(t,rc,'rmc@ivq.test','resource_manager','active',true),
  (t,w,'emp@ivq.test','employee','active',false),(t,su,'gone@ivq.test','owner_admin','suspended',true),(t2,o,'owner@ivo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'SQL Owner',u),(ew,t,'SQL Employee',w),(eq,t2,'Other Person',o);
 insert into clients(id,tenant_id,name) values(c,t,'Acme Developments'),(c2,t2,'Other Client');
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date,client_id) values
  (p,t,'Hourly job','active','2026-11-01','2027-06-01',c),(pn,t,'No client job','active','2026-11-01','2027-06-01',null),(q,t2,'Other job','active','2026-11-01','2027-06-01',c2);
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values(p,t,1000,100);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,p,w1,4),(t,eo,pn,w1,1);

 perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',4,'client_narrative','Survey','private_note','SECRET-EMP')));
 ver:=submit_timesheet(s,ver);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 ver:=decide_timesheet(s,ver,'approve');
 perform set_employee_rate(t,eo,'2026-01-01',60000,6000,3000,1000,1400,100);
 perform set_employee_rate(t,eo,w2,70000,7000,3500,3500,1400,150);
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(
  jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',8,'client_narrative','Programme','private_note','SECRET-NOTE'),
  jsonb_build_object('work_date',w1+1,'kind','project_non_chargeable','project_id',p,'actual_hours',2,'client_narrative','Travel'),
  jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',p,'actual_hours',3,'client_narrative','Review'),
  jsonb_build_object('work_date',w1+3,'kind','project_chargeable','project_id',pn,'actual_hours',1,'client_narrative','Call')));
 ver:=submit_timesheet(s,ver);ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 s:=open_timesheet(t,w2,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w2,'kind','project_chargeable','project_id',p,'actual_hours',2,'client_narrative','Update')));
 ver:=submit_timesheet(s,ver);ver:=decide_timesheet(s,ver,'approve','Solo founder',true);
 s:=open_timesheet(t,w2+7,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w2+7,'kind','project_chargeable','project_id',p,'actual_hours',5,'client_narrative','Draft only')));

 -- ===== Preview =====
 j:=invoice_eligible(t,w1,w2+13);
 select e into k from jsonb_array_elements(j->'projects') e where e->>'project_id'=p::text;
 if jsonb_array_length(k->'lines')=4 and (k->>'agreed_fee')::numeric=1000 and (k->>'drafted_value')::numeric=0 and k->>'client_name'='Acme Developments' then passes:=passes+1;else fails:=fails||'approved chargeable lines only (no non-chargeable, no draft time);';end if;
 select sum((e->>'hours')::numeric) into x from jsonb_array_elements(k->'lines') e;
 if x=17 then passes:=passes+1;else fails:=fails||('eligible hours '||x||';');end if;
 if (select (e->>'rate')::numeric from jsonb_array_elements(k->'lines') e where (e->>'work_date')::date=w2)=150 and (select (e->>'rate')::numeric from jsonb_array_elements(k->'lines') e where (e->>'work_date')::date=w1 and e->>'employee_id'=eo::text)=100 then passes:=passes+1;else fails:=fails||'rate by work date;';end if;
 if (select e->'rate' from jsonb_array_elements(k->'lines') e where e->>'employee_id'=ew::text)='null'::jsonb then passes:=passes+1;else fails:=fails||'missing rate must stay empty;';end if;
 if j::text not like '%SECRET%' and j::text not like '%70000%' and j::text not like '%loaded%' then passes:=passes+1;else fails:=fails||'preview leaked private note or pay;';end if;
 begin perform invoice_eligible(t,w1,w1+400);fails:=fails||'range over a year accepted;';exception when others then if sqlerrm like 'BAD_RANGE%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;

 -- ===== Confirm =====
 begin perform create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO-77','',null,3,15,1100,q1);fails:=fails||'missing rate drafted silently;';exception when others then if sqlerrm like 'INVOICE_RATE_MISSING%' then passes:=passes+1;else fails:=fails||('missing rate: '||sqlerrm||';');end if;end;
 ov:=jsonb_build_array(jsonb_build_object('employee_id',ew,'standard_rate',null,'rate',90));
 begin perform create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO-77','',ov,3,15,9999,q1);fails:=fails||'stale preview accepted;';exception when others then if sqlerrm like 'STALE_PREVIEW%' then passes:=passes+1;else fails:=fails||('stale: '||sqlerrm||';');end if;end;
 begin perform create_invoice_draft(t,p,w1,w1+6,w1+10,w1+9,'','',ov,3,15,1460,q1);fails:=fails||'due before invoice date accepted;';exception when others then if sqlerrm like 'INVOICE_DATES%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'','',jsonb_build_array(jsonb_build_object('employee_id',ew,'standard_rate',null,'rate',-1)),3,15,1460,q1);fails:=fails||'negative override accepted;';exception when others then if sqlerrm like 'INVOICE_OVERRIDE%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select count(*) into n from invoice_drafts where tenant_id=t;
 if n=0 then passes:=passes+1;else fails:=fails||'refused drafts left rows behind;';end if;
 d1:=create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,' PO-77 ','First',ov,3,15,1460,q1);
 select * into rec from invoice_drafts where id=d1;
 if rec.reference='DRAFT-0001' and rec.status='draft' and rec.line_count=3 and rec.total_hours=15 and rec.total_value=1460 and rec.po_reference='PO-77' and rec.client_name='Acme Developments' and rec.due_date=w1+24 and rec.created_by=u then passes:=passes+1;else fails:=fails||'draft header snapshot;';end if;
 select count(*) into n from invoice_draft_lines where draft_id=d1 and ((employee_id=eo and rate=100 and not rate_overridden) or (employee_id=ew and rate=90 and standard_rate is null and rate_overridden and value=360));
 if n=3 then passes:=passes+1;else fails:=fails||'line snapshot and explicit rate;';end if;
 if (select string_agg(to_jsonb(l)::text,'') from invoice_draft_lines l where draft_id=d1) not like '%SECRET%' then passes:=passes+1;else fails:=fails||'private note copied to a draft;';end if;
 if create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO-77','First',ov,3,15,1460,q1)=d1 and (select count(*) from invoice_drafts where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'repeat confirm made a second draft;';end if;
 begin perform create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'','',ov,3,15,1460,q2);fails:=fails||'same hours drafted twice;';exception when others then if sqlerrm like 'INVOICE_NOTHING%' then passes:=passes+1;else fails:=fails||('duplicate: '||sqlerrm||';');end if;end;
 j:=invoice_eligible(t,w1,w2+13);select e into k from jsonb_array_elements(j->'projects') e where e->>'project_id'=p::text;
 if jsonb_array_length(k->'lines')=1 and (k->>'drafted_value')::numeric=1460 then passes:=passes+1;else fails:=fails||'drafted hours still offered, or drafted value missing for fee warning;';end if;
 d2:=create_invoice_draft(t,p,w2,w2+6,w2+10,w2+24,'','',jsonb_build_array(jsonb_build_object('employee_id',eo,'standard_rate',150,'rate',120)),1,2,240,q2);
 select * into rec from invoice_drafts where id=d2;
 if rec.reference='DRAFT-0002' and rec.total_value=240 and (select rate_overridden and standard_rate=150 and rate=120 from invoice_draft_lines where draft_id=d2) then passes:=passes+1;else fails:=fails||'second draft with changed rate;';end if;
 begin perform create_invoice_draft(t,pn,w1,w1+6,w1+10,w1+24,'','',null,1,1,100,q3);fails:=fails||'draft with no client;';exception when others then if sqlerrm like 'INVOICE_NO_CLIENT%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform create_invoice_draft(t,q,w1,w1+6,w1+10,w1+24,'','',null,1,1,100,q3);fails:=fails||'other business project drafted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform create_invoice_draft(t2,q,w1,w1+6,w1+10,w1+24,'','',null,1,1,100,q3);fails:=fails||'drafted in another business;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 -- direct writes
 begin insert into invoice_draft_lines(tenant_id,draft_id,timesheet_line_id,employee_id,employee_name,work_date,hours,rate,value) select tenant_id,d2,timesheet_line_id,employee_id,employee_name,work_date,hours,rate,value from invoice_draft_lines where draft_id=d1;fails:=fails||'direct line insert;';exception when insufficient_privilege then passes:=passes+1;end;
 begin update invoice_drafts set total_value=1 where id=d1;fails:=fails||'direct draft update;';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from invoice_drafts where id=d1;fails:=fails||'direct draft delete;';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from invoice_draft_events where draft_id=d1;fails:=fails||'direct history delete;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform invoice_eligible_lines(t,null,w1,w2);fails:=fails||'internal helper callable;';exception when insufficient_privilege then passes:=passes+1;end;

 -- ===== Review, void, release =====
 begin perform set_invoice_draft_status(t,d1,'review','',9);fails:=fails||'stale review accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 ver:=set_invoice_draft_status(t,d1,'review','',1);
 if ver=2 and (select status='reviewed' and reviewed_by=u from invoice_drafts where id=d1) then passes:=passes+1;else fails:=fails||'review;';end if;
 begin perform set_invoice_draft_status(t,d1,'void','  ',2);fails:=fails||'void without a reason;';exception when others then if sqlerrm like 'INVOICE_REASON%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 ver:=set_invoice_draft_status(t,d1,'unreview','',2);ver:=set_invoice_draft_status(t,d1,'review','',ver);
 ver:=set_invoice_draft_status(t,d1,'void','Wrong PO number',ver);
 if (select status='void' and void_reason='Wrong PO number' and voided_by=u and total_value=1460 from invoice_drafts where id=d1) and (select count(*) from invoice_draft_lines where draft_id=d1 and not active)=3 then passes:=passes+1;else fails:=fails||'void keeps the record and releases lines;';end if;
 begin perform set_invoice_draft_status(t,d1,'review','',ver);fails:=fails||'void draft revived;';exception when others then if sqlerrm like 'BAD_TRANSITION%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select count(*) into n from invoice_draft_events where draft_id=d1;
 if n=5 then passes:=passes+1;else fails:=fails||('history entries '||n||';');end if;
 j:=invoice_eligible(t,w1,w1+6);select e into k from jsonb_array_elements(j->'projects') e where e->>'project_id'=p::text;
 if jsonb_array_length(k->'lines')=3 and (k->>'drafted_value')::numeric=240 then passes:=passes+1;else fails:=fails||'voided hours not released;';end if;
 d3:=create_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO-78','',ov,3,15,1460,q3);
 if (select reference from invoice_drafts where id=d3)='DRAFT-0003' and (select count(*) from invoice_draft_lines l where l.active and l.tenant_id=t group by timesheet_line_id having count(*)>1) is null then passes:=passes+1;else fails:=fails||'re-draft after void, reference never reused;';end if;
 execute 'reset role';
 begin update invoice_draft_lines set active=true where draft_id=d1;fails:=fails||'released lines re-activated behind a live draft;';exception when others then passes:=passes+1;end;
 begin update invoice_draft_lines set value=1 where draft_id=d3;fails:=fails||'frozen line changed;';exception when others then if sqlerrm like 'INVOICE_LINES_LOCKED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;

 -- ===== Denials =====
 foreach who in array array[rc,w,o,su] loop
  perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  begin perform invoice_eligible(t,w1,w2);fails:=fails||('preview by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  begin perform create_invoice_draft(t,p,w2+7,w2+13,w2+14,w2+28,'','',null,1,1,1,q4);fails:=fails||('draft by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  begin perform set_invoice_draft_status(t,d2,'void','No',1);fails:=fails||('void by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  select (select count(*) from invoice_drafts)+(select count(*) from invoice_draft_lines)+(select count(*) from invoice_draft_events) into n;
  if n=0 then passes:=passes+1;else fails:=fails||('draft rows visible to '||who||';');end if;
  execute 'reset role';
 end loop;
 perform set_config('request.jwt.claims','',true);
 execute 'set local role anon';
 begin perform invoice_eligible(t,w1,w2);fails:=fails||'signed-out preview;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform create_invoice_draft(t,p,w1,w2,w2,w2,'','',null,1,1,1,q4);fails:=fails||'signed-out draft;';exception when insufficient_privilege then passes:=passes+1;end;
 begin select count(*) into n from invoice_drafts;fails:=fails||'signed-out read;';exception when insufficient_privilege then passes:=passes+1;end;
 execute 'reset role';

 -- ===== Module switches =====
 update tenant_modules set enabled=false where tenant_id=t and module_id='timesheets';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 j:=invoice_eligible(t,w1,w2+13);
 if (j->>'time_enabled')::boolean is false and jsonb_array_length(j->'projects')=0 and (select count(*) from invoice_drafts)=3 then passes:=passes+1;else fails:=fails||'Time off: nothing to draft, drafts still listed;';end if;
 begin perform create_invoice_draft(t,p,w2+7,w2+13,w2+14,w2+28,'','',null,1,1,1,q4);fails:=fails||'draft with Time off;';exception when others then if sqlerrm like 'INVOICE_TIME_OFF%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 execute 'reset role';
 update tenant_modules set enabled=true where tenant_id=t and module_id='timesheets';
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 execute 'set local role authenticated';
 begin perform invoice_eligible(t,w1,w2);fails:=fails||'preview with Commercial off;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select count(*) into n from invoice_drafts;
 if n=0 then passes:=passes+1;else fails:=fails||'drafts visible with Commercial off;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 select count(*) into n from audit_log where tenant_id=t and (record_table like 'invoice%' or coalesce(new_values::text,'') like '%DRAFT-000%');
 if n=0 then passes:=passes+1;else fails:=fails||'drafts reached the shared audit log;';end if;
 select count(*) into n from invoice_drafts where tenant_id=t;
 if n=3 then passes:=passes+1;else fails:=fails||'history lost;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
