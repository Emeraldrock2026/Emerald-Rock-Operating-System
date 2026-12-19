-- Finance: Xero CSV export records for reviewed invoice drafts, and exact-entry draft confirmation.
-- Isolated fixtures only; the final RESULT exception rolls everything back.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f402'; t2 uuid:='00000000-0000-0000-0000-00000000f403';
 u uuid:='10000000-0000-0000-0000-00000000f402'; rc uuid:='10000000-0000-0000-0000-00000000f403';
 w uuid:='10000000-0000-0000-0000-00000000f405'; o uuid:='10000000-0000-0000-0000-00000000f407'; su uuid:='10000000-0000-0000-0000-00000000f408';
 eo uuid:='20000000-0000-0000-0000-00000000f402'; ew uuid:='20000000-0000-0000-0000-00000000f405'; eq uuid:='20000000-0000-0000-0000-00000000f407';
 c uuid:='30000000-0000-0000-0000-00000000f402'; c2 uuid:='30000000-0000-0000-0000-00000000f403';
 p uuid:='40000000-0000-0000-0000-00000000f402'; pn uuid:='40000000-0000-0000-0000-00000000f403'; q uuid:='40000000-0000-0000-0000-00000000f409';
 w1 date:='2026-11-30'; w2 date:='2026-12-07';
 q1 uuid:='60000000-0000-0000-0000-00000000f401'; q2 uuid:='60000000-0000-0000-0000-00000000f402'; q3 uuid:='60000000-0000-0000-0000-00000000f403'; q4 uuid:='60000000-0000-0000-0000-00000000f404';
 s uuid; ver int; n int; x numeric; j jsonb; k jsonb; d1 uuid; d2 uuid; d3 uuid; d4 uuid; who uuid; rec record; ov jsonb;
 ids uuid[]; v2 int; msg text; passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Export SQL acceptance','Export SQL','EXQ',true),(t2,'Export SQL other','Export other','EXO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@exq.test','owner_admin','active',true),(t,rc,'rmc@exq.test','resource_manager','active',true),
  (t,w,'emp@exq.test','employee','active',false),(t,su,'gone@exq.test','owner_admin','suspended',true),(t2,o,'owner@exo.test','owner_admin','active',true);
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

 -- ===== Draft confirmation checks the exact time entries =====
 ov:=jsonb_build_array(jsonb_build_object('employee_id',ew,'standard_rate',null,'rate',90));
 j:=invoice_eligible(t,w1,w1+6);
 select array_agg((l->>'line_id')::uuid) into ids from jsonb_array_elements(j->'projects') e, jsonb_array_elements(e->'lines') l where e->>'project_id'=p::text;
 if array_length(ids,1)=3 and j::text not like '%"exported_before": true%' then passes:=passes+1;else fails:=fails||'eligible ids / nothing exported yet;';end if;
 begin perform confirm_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO 00077','',ov,3,15,1460,q1,array[ids[1],ids[2],gen_random_uuid()]);fails:=fails||'different entries accepted;';exception when others then if sqlerrm like 'STALE_PREVIEW%' then passes:=passes+1;else fails:=fails||('ids: '||sqlerrm||';');end if;end;
 begin perform confirm_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO 00077','',ov,3,15,1460,q1,ids[1:2]);fails:=fails||'fewer entries accepted;';exception when others then if sqlerrm like 'STALE_PREVIEW%' then passes:=passes+1;else fails:=fails||('ids2: '||sqlerrm||';');end if;end;
 begin perform confirm_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO 00077','',ov,3,15,1460,q1,null);fails:=fails||'no entries list accepted;';exception when others then if sqlerrm like 'STALE_PREVIEW%' then passes:=passes+1;else fails:=fails||('ids3: '||sqlerrm||';');end if;end;
 select count(*) into n from invoice_drafts where tenant_id=t;
 if n=0 then passes:=passes+1;else fails:=fails||'refused confirm left a draft;';end if;
 d1:=confirm_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO 00077','',ov,3,15,1460,q1,ids);
 if (select total_value from invoice_drafts where id=d1)=1460 and confirm_invoice_draft(t,p,w1,w1+6,w1+10,w1+24,'PO 00077','',ov,3,15,1460,q1,null)=d1 then passes:=passes+1;else fails:=fails||'confirm / repeat confirm;';end if;

 -- ===== Export needs a reviewed, unchanged draft =====
 begin perform record_invoice_export(t,d1,1,'INV-0042','Acme Developments Ltd','0200','20% (VAT on Income)','PO 00077',2,1460,false);fails:=fails||'unreviewed draft exported;';exception when others then if sqlerrm like 'EXPORT_NOT_REVIEWED%' then passes:=passes+1;else fails:=fails||('unreviewed: '||sqlerrm||';');end if;end;
 ver:=set_invoice_draft_status(t,d1,'review','',1);
 begin perform record_invoice_export(t,d1,1,'INV-0042','Acme Developments Ltd','0200','20% (VAT on Income)','PO 00077',2,1460,false);fails:=fails||'stale version exported;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale: '||sqlerrm||';');end if;end;
 foreach msg in array array['=cmd|x','+44','-1','@SUM(A1)','',E'a\nb',' Acme',E'a\tb'] loop
  begin perform record_invoice_export(t,d1,ver,'INV-0042',msg,'0200','20% (VAT on Income)','',2,1460,false);fails:=fails||('contact "'||msg||'" accepted;');exception when others then if sqlerrm like 'EXPORT_TEXT%' then passes:=passes+1;else fails:=fails||('text: '||sqlerrm||';');end if;end;
 end loop;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','','',2,1460,false);fails:=fails||'missing tax type accepted;';exception when others then if sqlerrm like 'EXPORT_TEXT%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','','20%','',2,1460,false);fails:=fails||'missing account code accepted;';exception when others then if sqlerrm like 'EXPORT_TEXT%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','=HYPERLINK(1)',2,1460,false);fails:=fails||'formula reference accepted;';exception when others then if sqlerrm like 'EXPORT_TEXT%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'draft-0001','Acme','0200','20%','',2,1460,false);fails:=fails||'internal number accepted;';exception when others then if sqlerrm like 'EXPORT_NUMBER_INTERNAL%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',2,1460.01,false);fails:=fails||'wrong total accepted;';exception when others then if sqlerrm like 'EXPORT_MISMATCH%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',0,1460,false);fails:=fails||'no rows accepted;';exception when others then if sqlerrm like 'EXPORT_MISMATCH%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',4,1460,false);fails:=fails||'more rows than entries accepted;';exception when others then if sqlerrm like 'EXPORT_MISMATCH%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select count(*) into n from invoice_draft_exports;
 if n=0 then passes:=passes+1;else fails:=fails||'refused exports left records;';end if;

 -- ===== Export =====
 j:=record_invoice_export(t,d1,ver,'INV-0042','Acme, "Developments" Ltd','0200','20% (VAT on Income)','PO 00077',2,1460,false);
 if (j->>'repeat')::boolean=false and jsonb_array_length(j->'lines')=3 and (j->'draft'->>'total_value')::numeric=1460 and (j->'draft'->>'total_hours')::numeric=15 and j->'draft'->>'invoice_date'=(w1+10)::text then passes:=passes+1;else fails:=fails||'export result;';end if;
 select sum((l->>'value')::numeric) into x from jsonb_array_elements(j->'lines') l;
 if x=1460 then passes:=passes+1;else fails:=fails||'export lines do not add up;';end if;
 if j::text not like '%SECRET%' and j::text not like '%70000%' and j::text not like '%narrative%' and j::text not like '%standard_rate%' and j::text not like '%loaded%' then passes:=passes+1;else fails:=fails||'export leaked notes or pay;';end if;
 select * into rec from invoice_draft_exports where draft_id=d1;
 if rec.xero_invoice_number='INV-0042' and rec.xero_contact_name='Acme, "Developments" Ltd' and rec.account_code='0200' and rec.reference='PO 00077' and rec.total_value=1460 and rec.row_count=2 and not rec.repeat and rec.exported_by=u and rec.draft_version=ver then passes:=passes+1;else fails:=fails||'export record (leading zeros, commas, quotes kept);';end if;
 if (select status from invoice_drafts where id=d1)='reviewed' and (select version from invoice_drafts where id=d1)=ver then passes:=passes+1;else fails:=fails||'export changed the draft;';end if;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',2,1460,false);fails:=fails||'repeat without confirmation;';exception when others then if sqlerrm like 'EXPORT_REPEAT%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',2,1460,null);fails:=fails||'repeat with empty confirmation;';exception when others then if sqlerrm like 'EXPORT_REPEAT%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 j:=record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',2,1460,true);
 if (j->>'repeat')::boolean and (select count(*) from invoice_draft_exports where draft_id=d1 and repeat)=1 and (select count(*) from invoice_draft_exports where draft_id=d1)=2 then passes:=passes+1;else fails:=fails||'confirmed repeat;';end if;
 begin insert into invoice_draft_exports(tenant_id,draft_id,xero_invoice_number,xero_contact_name,account_code,tax_type,row_count,total_value,draft_version) values(t,d1,'X','X','1','T',1,1,1);fails:=fails||'direct export insert;';exception when insufficient_privilege then passes:=passes+1;end;
 begin update invoice_draft_exports set xero_invoice_number='X';fails:=fails||'direct export update;';exception when insufficient_privilege then passes:=passes+1;end;
 begin delete from invoice_draft_exports where draft_id=d1;fails:=fails||'direct export delete;';exception when insufficient_privilege then passes:=passes+1;end;

 -- ===== Invoice number is unique across drafts =====
 j:=invoice_eligible(t,w2,w2+6);
 select array_agg((l->>'line_id')::uuid) into ids from jsonb_array_elements(j->'projects') e, jsonb_array_elements(e->'lines') l where e->>'project_id'=p::text;
 d2:=confirm_invoice_draft(t,p,w2,w2+6,w2+10,w2+24,'','',null,1,2,300,q2,ids);
 v2:=set_invoice_draft_status(t,d2,'review','',1);
 begin perform record_invoice_export(t,d2,v2,'inv-0042','Acme','0200','20%','',1,300,false);fails:=fails||'number reused on another draft;';exception when others then if sqlerrm like 'EXPORT_NUMBER_USED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 j:=record_invoice_export(t,d2,v2,'INV-0043','Acme','0200','20%','',1,300,false);
 if jsonb_array_length(j->'lines')=1 and (j->'draft'->>'total_value')::numeric=300 then passes:=passes+1;else fails:=fails||'second draft export;';end if;
 v2:=set_invoice_draft_status(t,d2,'unreview','',v2);
 begin perform record_invoice_export(t,d2,v2,'INV-0043','Acme','0200','20%','',1,300,true);fails:=fails||'export after review withdrawn;';exception when others then if sqlerrm like 'EXPORT_NOT_REVIEWED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;

 -- ===== Void after export: record kept, hours flagged when they come back =====
 ver:=set_invoice_draft_status(t,d1,'void','Raised against the wrong order',ver);
 begin perform record_invoice_export(t,d1,ver,'INV-0042','Acme','0200','20%','',2,1460,true);fails:=fails||'void draft exported;';exception when others then if sqlerrm like 'EXPORT_NOT_REVIEWED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 if (select count(*) from invoice_draft_exports where draft_id=d1)=2 then passes:=passes+1;else fails:=fails||'export records lost on void;';end if;
 j:=invoice_eligible(t,w1,w2+6);
 select count(*) filter (where (l->>'exported_before')::boolean), count(*) into n, x from jsonb_array_elements(j->'projects') e, jsonb_array_elements(e->'lines') l where e->>'project_id'=p::text;
 if n=3 and x=3 then passes:=passes+1;else fails:=fails||('released hours not flagged as exported before: '||n||'/'||x||';');end if;
 select count(*) filter (where (l->>'exported_before')::boolean) into n from jsonb_array_elements(j->'projects') e, jsonb_array_elements(e->'lines') l where e->>'project_id'=pn::text;
 if n=0 then passes:=passes+1;else fails:=fails||'never-exported hours flagged;';end if;
 v2:=set_invoice_draft_status(t,d2,'review','',v2);
 begin perform record_invoice_export(t2,d2,1,'INV-1','Acme','0200','20%','',1,300,false);fails:=fails||'export in another business;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 execute 'reset role';
 begin update invoice_draft_exports set total_value=1 where draft_id=d1;fails:=fails||'export record changed;';exception when others then if sqlerrm like 'EXPORT_HISTORY_LOCKED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select version into ver from invoice_drafts where id=d2;

 -- ===== Denials =====
 foreach who in array array[rc,w,o,su] loop
  perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  begin perform record_invoice_export(t,d2,ver,'INV-0099','Acme','0200','20%','',1,300,true);fails:=fails||('export by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  begin perform confirm_invoice_draft(t,p,w2+7,w2+13,w2+14,w2+28,'','',null,1,1,1,q4,ids);fails:=fails||('confirm by '||who||';');exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  select count(*) into n from invoice_draft_exports;
  if n=0 then passes:=passes+1;else fails:=fails||('export records visible to '||who||';');end if;
  execute 'reset role';
 end loop;
 perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform record_invoice_export(t2,d2,ver,'INV-0099','Acme','0200','20%','',1,300,true);fails:=fails||'other business exported this draft;';exception when others then if sqlerrm like 'INVOICE_NOT_FOUND%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 execute 'set local role anon';
 begin perform record_invoice_export(t,d2,ver,'INV-0099','Acme','0200','20%','',1,300,true);fails:=fails||'signed-out export;';exception when insufficient_privilege then passes:=passes+1;end;
 begin perform confirm_invoice_draft(t,p,w1,w2,w2,w2,'','',null,1,1,1,q4,ids);fails:=fails||'signed-out confirm;';exception when insufficient_privilege then passes:=passes+1;end;
 begin select count(*) into n from invoice_draft_exports;fails:=fails||'signed-out read;';exception when insufficient_privilege then passes:=passes+1;end;
 execute 'reset role';

 -- ===== Commercial off =====
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform record_invoice_export(t,d2,ver,'INV-0099','Acme','0200','20%','',1,300,true);fails:=fails||'export with Commercial off;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
 select count(*) into n from invoice_draft_exports;
 if n=0 then passes:=passes+1;else fails:=fails||'export records readable with Commercial off;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 select count(*) into n from audit_log where tenant_id=t and (record_table like 'invoice%' or coalesce(new_values::text,'') like '%INV-004%');
 if n=0 then passes:=passes+1;else fails:=fails||'exports reached the shared audit log;';end if;
 if (select count(*) from invoice_draft_exports where tenant_id=t)=3 then passes:=passes+1;else fails:=fails||'export history count;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
