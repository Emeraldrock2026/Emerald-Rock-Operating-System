-- Invoice money, the manual CSV block and final invoices (migrations 0080, 0081): mixed and expense-only drafts, zero vs unset VAT,
-- permissions, repeats, the single link to an issued invoice, receipt reversal, cancel, void and retry.
-- Last full run 20/12/2026: 54 passed, 0 failed. Stand-in businesses only; the final RESULT exception rolls everything back. Run with a privileged database connection.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f701'; t2 uuid:='00000000-0000-0000-0000-00000000f702';
 u uuid:='10000000-0000-0000-0000-00000000f701'; w uuid:='10000000-0000-0000-0000-00000000f702'; rc uuid:='10000000-0000-0000-0000-00000000f703'; o uuid:='10000000-0000-0000-0000-00000000f704';
 eo uuid:='20000000-0000-0000-0000-00000000f701'; ew uuid:='20000000-0000-0000-0000-00000000f702';
 c uuid:='30000000-0000-0000-0000-00000000f701'; p uuid:='40000000-0000-0000-0000-00000000f701';
 w1 date:='2026-11-30'; td date:=(now() at time zone 'Europe/London')::date;
 s uuid; ver int; j jsonb; k jsonb; l1 uuid; l2 uuid; l3 uuid; e1 uuid; e2 uuid; e3 uuid; d1 uuid; d2 uuid; d3 uuid; d4 uuid; f1 uuid; f2 uuid; i1 uuid; i2 uuid; rr uuid;
 q1 uuid:=gen_random_uuid(); q2 uuid:=gen_random_uuid(); q3 uuid:=gen_random_uuid(); passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'ZZ Final invoice acceptance','ZZ Final','ZFI',true),(t2,'ZZ Final other','ZZ Other','ZFO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial','timesheets');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@zfi.test','owner_admin','active',true),(t,rc,'rm@zfi.test','resource_manager','active',true),(t,w,'emp@zfi.test','employee','active',false),(t2,o,'owner@zfo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eo,t,'ZZ Owner',u),(ew,t,'ZZ Employee',w);
 insert into clients(id,tenant_id,name) values(c,t,'ZZ Acme Developments');
 insert into projects(id,tenant_id,name,status,start_date,planned_finish_date,client_id) values(p,t,'Hourly job','active','2026-11-01','2027-06-01',c);
 insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values(p,t,5000,100);
 insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values(t,ew,p,w1,4);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 s:=open_timesheet(t,w1,false);select version into ver from timesheets where id=s;
 ver:=save_timesheet(s,ver,jsonb_build_array(jsonb_build_object('work_date',w1,'kind','project_chargeable','project_id',p,'actual_hours',4,'client_narrative','Survey','private_note','SECRET-TIME'),
  jsonb_build_object('work_date',w1+1,'kind','project_chargeable','project_id',p,'actual_hours',3,'client_narrative','Report'),jsonb_build_object('work_date',w1+2,'kind','project_chargeable','project_id',p,'actual_hours',2,'client_narrative','Workshop')));
 select id into l1 from timesheet_lines where timesheet_id=s and work_date=w1; select id into l2 from timesheet_lines where timesheet_id=s and work_date=w1+1; select id into l3 from timesheet_lines where timesheet_id=s and work_date=w1+2;
 ver:=submit_timesheet(s,ver);
 e1:=save_expense(t,null,null,jsonb_build_object('expense_date',w1+0,'project_id',p,'category','travel','details','Site visit taxi','paid_by','company','cost_amount',50,'rechargeable',true,'recharge_amount',55,'private_note','SECRET-EXP')); e2:=save_expense(t,null,null,jsonb_build_object('expense_date',w1+1,'project_id',p,'category','travel','details','Rail ticket','paid_by','company','cost_amount',105,'rechargeable',true,'recharge_amount',110,'private_note','SECRET-EXP')); e3:=save_expense(t,null,null,jsonb_build_object('expense_date',w1+2,'project_id',p,'category','travel','details','Printing','paid_by','company','cost_amount',35,'rechargeable',true,'recharge_amount',40,'private_note','SECRET-EXP'));
 perform move_expense(t,e1,(select version from expenses where id=e1),'submit'); perform move_expense(t,e2,(select version from expenses where id=e2),'submit'); perform move_expense(t,e3,(select version from expenses where id=e3),'submit');
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 ver:=decide_timesheet(s,ver,'approve'); perform set_employee_rate(t,ew,'2026-01-01',40000,4000,2000,0,1600,90);
 perform decide_expense(t,e1,(select version from expenses where id=e1),'approve'); perform decide_expense(t,e2,(select version from expenses where id=e2),'approve'); perform decide_expense(t,e3,(select version from expenses where id=e3),'approve');

 -- ===== One money calculation: mixed, expense-only, zero vs unset VAT =====
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l1,l2),'expense_ids',jsonb_build_array(e1,e2),'expected_value',795)));d1:=(j->'drafts'->>0)::uuid;
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,null,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids','[]'::jsonb,'expense_ids',jsonb_build_array(e3),'expected_value',40)));d2:=(j->'drafts'->>0)::uuid;
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,0,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l3),'expense_ids','[]'::jsonb,'expected_value',180)));d3:=(j->'drafts'->>0)::uuid;
 if ((select total_value=630 and expense_total=165 and vat_rate=20 from invoice_drafts where id=d1)) then passes:=passes+1;else fails:=fails||'mixed draft stores labour, expenses and VAT rate apart;';end if;
 begin perform invoice_draft_money(t,d1);fails:=fails||'user calls the money function directly accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('user calls the money function directly: '||sqlerrm||';');end if;end;
 execute 'reset role';
 j:=invoice_draft_money(t,d1);
 if ((j->>'labour')::numeric=630 and (j->>'expenses')::numeric=165 and (j->>'net')::numeric=795 and (j->>'vat')::numeric=159 and (j->>'gross')::numeric=954 and (j->>'consistent')::boolean) then passes:=passes+1;else fails:=fails||'mixed: 630 + 165 = 795 net, 159 VAT, 954 gross;';end if;
 j:=invoice_draft_money(t,d2);
 if ((j->>'labour')::numeric=0 and (j->>'net')::numeric=40 and j->>'vat' is null and j->>'gross' is null and j->>'vat_rate' is null and (j->>'consistent')::boolean) then passes:=passes+1;else fails:=fails||'expense-only with no rate: net 40, VAT and gross not stated;';end if;
 if ((invoice_draft_money(t,d2,20)->>'vat')::numeric=8 and (invoice_draft_money(t,d2,20)->>'gross')::numeric=48) then passes:=passes+1;else fails:=fails||'expense-only at a typed 20 percent: 8 VAT, 48 gross;';end if;
 if ((invoice_draft_money(t,d3,20)->>'vat')::numeric=0 and (invoice_draft_money(t,d3,20)->>'gross')::numeric=180) then passes:=passes+1;else fails:=fails||'0 percent is a stated rate and a typed rate never overrides it;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 perform set_invoice_draft_status(t,d1,'review','',1); perform set_invoice_draft_status(t,d2,'review','',1); perform set_invoice_draft_status(t,d3,'review','',1);

 -- ===== Manual CSV: refused for recharges and for amounts that do not add up =====
 begin perform record_invoice_export(t,d1,2,'XER-1','ZZ Acme','0200','20% (VAT on Income)','',2,630,false);fails:=fails||'CSV for a mixed draft accepted;';exception when others then if sqlerrm like 'EXPORT_HAS_EXPENSES%' then passes:=passes+1;else fails:=fails||('CSV for a mixed draft: '||sqlerrm||';');end if;end;
 begin perform record_invoice_export(t,d2,2,'XER-2','ZZ Acme','0200','20% (VAT on Income)','',1,0,false);fails:=fails||'CSV for an expense-only draft accepted;';exception when others then if sqlerrm like 'EXPORT_HAS_EXPENSES%' then passes:=passes+1;else fails:=fails||('CSV for an expense-only draft: '||sqlerrm||';');end if;end;
 execute 'reset role'; update invoice_drafts set total_value=175 where id=d3; execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform record_invoice_export(t,d3,2,'XER-3','ZZ Acme','0200','Zero','',1,175,false);fails:=fails||'CSV for a draft whose total differs from its lines accepted;';exception when others then if sqlerrm like 'EXPORT_INCONSISTENT%' then passes:=passes+1;else fails:=fails||('CSV for a draft whose total differs from its lines: '||sqlerrm||';');end if;end;
 execute 'reset role'; update invoice_drafts set total_value=180 where id=d3; execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 j:=record_invoice_export(t,d3,2,'XER-3','ZZ Acme','0200','Zero','',1,180,false);
 if ((select count(*) from invoice_draft_exports where draft_id=d3)=1 and jsonb_array_length(j->'lines')=1) then passes:=passes+1;else fails:=fails||'a time-only draft still exports, once;';end if;

 -- ===== Final invoice: who, what must be set first, explicit confirmation =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'employee creates an invoice accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee creates an invoice: '||sqlerrm||';');end if;end;
 if ((select count(*) from final_invoices)=0 and (select count(*) from invoice_settings)=0) then passes:=passes+1;else fails:=fails||'employee reads no final invoices or settings;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'resource manager with commercial access creates an invoice accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('resource manager with commercial access creates an invoice: '||sqlerrm||';');end if;end;
 begin perform set_invoice_settings(t,null,'ZZ Consulting Ltd','1 High Street, York','','','','');fails:=fails||'resource manager sets invoice details accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('resource manager sets invoice details: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'another business creates an invoice accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('another business creates an invoice: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'no business details accepted;';exception when others then if sqlerrm like 'FINAL_SETTINGS%' then passes:=passes+1;else fails:=fails||('no business details: '||sqlerrm||';');end if;end;
 begin perform confirm_invoice_numbering(t,null,'ZZT',41);fails:=fails||'numbering before details accepted;';exception when others then if sqlerrm like 'FINAL_SETTINGS%' then passes:=passes+1;else fails:=fails||('numbering before details: '||sqlerrm||';');end if;end;
 ver:=set_invoice_settings(t,null,'ZZ Consulting Ltd','1 High Street, York YO1 1AA','01234567','','Sort code 00-00-00, account 00000000','Payment within 14 days');
 begin perform set_invoice_settings(t,7,'ZZ Consulting Ltd','1 High Street, York','','','','');fails:=fails||'stale invoice details accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale invoice details: '||sqlerrm||';');end if;end;
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'numbering not confirmed accepted;';exception when others then if sqlerrm like 'FINAL_NUMBERING%' then passes:=passes+1;else fails:=fails||('numbering not confirmed: '||sqlerrm||';');end if;end;
 begin perform confirm_invoice_numbering(t,ver,'zz t',41);fails:=fails||'bad prefix accepted;';exception when others then if sqlerrm like 'FINAL_NUMBERING_BAD%' then passes:=passes+1;else fails:=fails||('bad prefix: '||sqlerrm||';');end if;end;
 ver:=confirm_invoice_numbering(t,ver,'ZZT',41);
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,false);fails:=fails||'no confirmation accepted;';exception when others then if sqlerrm like 'FINAL_CONFIRM%' then passes:=passes+1;else fails:=fails||('no confirmation: '||sqlerrm||';');end if;end;
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),' ',null,954,true);fails:=fails||'no billing address accepted;';exception when others then if sqlerrm like 'FINAL_BILL_TO%' then passes:=passes+1;else fails:=fails||('no billing address: '||sqlerrm||';');end if;end;
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',0,795,true);fails:=fails||'a changed VAT rate accepted;';exception when others then if sqlerrm like 'FINAL_VAT_CHANGED%' then passes:=passes+1;else fails:=fails||('a changed VAT rate: '||sqlerrm||';');end if;end;
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'VAT charged with no VAT number accepted;';exception when others then if sqlerrm like 'FINAL_VAT_NUMBER%' then passes:=passes+1;else fails:=fails||('VAT charged with no VAT number: '||sqlerrm||';');end if;end;
 begin perform generate_final_invoice(t,d1,1,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street',null,954,true);fails:=fails||'stale draft accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale draft: '||sqlerrm||';');end if;end;
 if ((select next_number from invoice_settings where tenant_id=t)=41 and (select count(*) from final_invoices where tenant_id=t)=0) then passes:=passes+1;else fails:=fails||'refusals used no number and made no record;';end if;
 ver:=set_invoice_settings(t,ver,'ZZ Consulting Ltd','1 High Street, York YO1 1AA','01234567','GB 000 0000 00','Sort code 00-00-00, account 00000000','Payment within 14 days');
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,795,true);fails:=fails||'a different total accepted;';exception when others then if sqlerrm like 'FINAL_MISMATCH%' then passes:=passes+1;else fails:=fails||('a different total: '||sqlerrm||';');end if;end;
 j:=generate_final_invoice(t,d1,2,q1,'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true); f1:=(j->>'id')::uuid; k:=generate_final_invoice(t,d1,2,q1,'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);
 if (j->>'invoice_number'='ZZT-00041' and not (j->>'repeat')::boolean and (k->>'repeat')::boolean and (k->>'id')::uuid=f1 and (select count(*) from final_invoices where draft_id=d1)=1 and (select next_number from invoice_settings where tenant_id=t)=42) then passes:=passes+1;else fails:=fails||'created once with its own number; a repeat returns the same invoice;';end if;
 begin perform generate_final_invoice(t,d1,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,954,true);fails:=fails||'a second invoice from the same draft accepted;';exception when others then if sqlerrm like 'FINAL_EXISTS%' then passes:=passes+1;else fails:=fails||('a second invoice from the same draft: '||sqlerrm||';');end if;end;
 if ((select count(*) from issued_invoices where tenant_id=t)=0 and (select issued_invoice_id is null from final_invoices where id=f1)) then passes:=passes+1;else fails:=fails||'no issued invoice appears by itself;';end if;
 select snapshot into j from final_invoices where id=f1;
 if (j->'money'->>'net'='795.00' and j->'money'->>'vat'='159.00' and j->'money'->>'gross'='954.00' and jsonb_array_length(j->'lines')=2 and jsonb_array_length(j->'expenses')=2 and j->'business'->>'vat_number'='GB 000 0000 00' and j->'bill_to'->>'client_name'='ZZ Acme Developments' and j::text not like '%SECRET%' and j::text not like '%cost%' and (select length(snapshot_sha256)=64 and net=795 and vat=159 and gross=954 from final_invoices where id=f1)) then passes:=passes+1;else fails:=fails||'frozen copy holds the details, lines and VAT breakdown and no private text;';end if;
 begin update final_invoices set gross=1 where id=f1;fails:=fails||'direct edit by user allowed;';exception when insufficient_privilege then passes:=passes+1;end;
 begin insert into final_invoices(tenant_id,draft_id,request_id,invoice_number,number_prefix,number_seq,client_id,issue_date,due_date,net,vat_rate,vat,gross,snapshot,snapshot_sha256) values(t,d2,gen_random_uuid(),'X-1','X',1,c,td,td,1,0,0,1,'{}','x');fails:=fails||'direct insert by user allowed;';exception when insufficient_privilege then passes:=passes+1;end;
 execute 'reset role';
 begin update final_invoices set snapshot='{}' where id=f1;fails:=fails||'frozen copy changed;';exception when others then if sqlerrm like 'FINAL_LOCKED%' then passes:=passes+1;else fails:=fails||('frozen copy: '||sqlerrm||';');end if;end;
 begin delete from final_invoices where id=f1;fails:=fails||'invoice deleted;';exception when others then if sqlerrm like 'FINAL_LOCKED%' then passes:=passes+1;else fails:=fails||('delete: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform set_invoice_draft_status(t,d1,'void','Wrong PO',2);fails:=fails||'voiding a draft that has an invoice accepted;';exception when others then if sqlerrm like 'DRAFT_HAS_FINAL%' then passes:=passes+1;else fails:=fails||('voiding a draft that has an invoice: '||sqlerrm||';');end if;end;
 begin perform set_invoice_draft_status(t,d1,'unreview','',2);fails:=fails||'withdrawing review of a draft that has an invoice accepted;';exception when others then if sqlerrm like 'DRAFT_HAS_FINAL%' then passes:=passes+1;else fails:=fails||('withdrawing review of a draft that has an invoice: '||sqlerrm||';');end if;end;

 -- ===== Expense-only and zero vs unset VAT =====
 begin perform generate_final_invoice(t,d2,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,40,true);fails:=fails||'expense-only draft with no VAT rate chosen accepted;';exception when others then if sqlerrm like 'FINAL_VAT_UNSET%' then passes:=passes+1;else fails:=fails||('expense-only draft with no VAT rate chosen: '||sqlerrm||';');end if;end;
 j:=generate_final_invoice(t,d2,2,q2,'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',0,40,true); f2:=(j->>'id')::uuid;
 if (j->>'invoice_number'='ZZT-00042' and (select vat=0 and gross=40 and net=40 and jsonb_array_length(snapshot->'lines')=0 and snapshot->'money'->>'labour'='0.00' from final_invoices where id=f2) and (select vat_rate is null from invoice_drafts where id=d2)) then passes:=passes+1;else fails:=fails||'expense-only invoice at a stated 0 percent takes the next number;';end if;

 -- ===== Issued exactly once, by an explicit action; manual entry kept =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform issue_final_invoice(t,f1,gen_random_uuid());fails:=fails||'employee records it as issued accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('employee records it as issued: '||sqlerrm||';');end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 i1:=issue_final_invoice(t,f1,q3);
 if (issue_final_invoice(t,f1,gen_random_uuid())=i1 and (select count(*) from issued_invoices where tenant_id=t)=1 and (select gross_total=954 and invoice_number='ZZT-00041' and draft_id=d1 and issue_date=td-2 from issued_invoices where id=i1) and (select issued_invoice_id=i1 from final_invoices where id=f1)) then passes:=passes+1;else fails:=fails||'recorded once in Cash at the gross total and linked; a repeat changes nothing;';end if;
 begin perform record_issued_invoice(t,c,'MAN-9',td-1,td+5,954,d1,'',gen_random_uuid());fails:=fails||'manual entry for the same draft accepted;';exception when others then if sqlerrm like 'CASH_DRAFT_LINKED%' then passes:=passes+1;else fails:=fails||('manual entry for the same draft: '||sqlerrm||';');end if;end;
 begin perform record_issued_invoice(t,c,'zzt-00041',td-1,td+5,10,null,'',gen_random_uuid());fails:=fails||'manual entry reusing the number accepted;';exception when others then if sqlerrm like 'CASH_NUMBER_USED%' then passes:=passes+1;else fails:=fails||('manual entry reusing the number: '||sqlerrm||';');end if;end;
 i2:=record_issued_invoice(t,c,'MAN-1',td-1,td+5,216,d3,'',gen_random_uuid());
 if ((select count(*) from issued_invoices where tenant_id=t)=2 and (select count(*) from final_invoices where issued_invoice_id=i2)=0) then passes:=passes+1;else fails:=fails||'manual entry still works and stays unlinked to any created invoice;';end if;
 begin perform generate_final_invoice(t,d3,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',null,180,true);fails:=fails||'creating an invoice for a draft already issued by hand accepted;';exception when others then if sqlerrm like 'FINAL_ALREADY_ISSUED%' then passes:=passes+1;else fails:=fails||('creating an invoice for a draft already issued by hand: '||sqlerrm||';');end if;end;
 begin perform confirm_invoice_numbering(t,(select version from invoice_settings where tenant_id=t),'ZZT',42);fails:=fails||'next number moved back onto a used one accepted;';exception when others then if sqlerrm like 'FINAL_NUMBER_USED%' then passes:=passes+1;else fails:=fails||('next number moved back onto a used one: '||sqlerrm||';');end if;end;

 -- ===== Receipt, reversal, cancel, void and retry =====
 perform record_invoice_receipt(t,i1,td,500,'',(select version from issued_invoices where id=i1),gen_random_uuid()); select id into rr from invoice_receipts where invoice_id=i1;
 begin perform cancel_issued_invoice(t,i1,'Wrong client',(select version from issued_invoices where id=i1));fails:=fails||'cancelling an invoice that has money against it accepted;';exception when others then if sqlerrm like 'CASH_HAS_RECEIPTS%' then passes:=passes+1;else fails:=fails||('cancelling an invoice that has money against it: '||sqlerrm||';');end if;end;
 perform reverse_invoice_receipt(t,rr,td,'Paid to the wrong invoice',(select version from issued_invoices where id=i1),gen_random_uuid());
 if ((select coalesce(sum(amount),0) from invoice_receipts where invoice_id=i1)=0 and (select count(*) from invoice_receipts where invoice_id=i1)=2 and (select issued_invoice_id=i1 and gross=954 and cancelled_at is null from final_invoices where id=f1)) then passes:=passes+1;else fails:=fails||'a reversed receipt nets to nothing and leaves the link and the frozen copy alone;';end if;
 begin perform cancel_final_invoice(t,f1,'Wrong PO');fails:=fails||'cancelling a created invoice that is recorded as issued accepted;';exception when others then if sqlerrm like 'FINAL_ISSUED%' then passes:=passes+1;else fails:=fails||('cancelling a created invoice that is recorded as issued: '||sqlerrm||';');end if;end;
 begin perform cancel_final_invoice(t,f2,' ');fails:=fails||'cancelling without a reason accepted;';exception when others then if sqlerrm like 'INVOICE_REASON%' then passes:=passes+1;else fails:=fails||('cancelling without a reason: '||sqlerrm||';');end if;end;
 perform cancel_issued_invoice(t,i1,'Wrong PO on the invoice',(select version from issued_invoices where id=i1)); perform cancel_final_invoice(t,f1,'Wrong PO on the invoice');
 if ((select cancelled_at is not null and cancel_reason='Wrong PO on the invoice' and invoice_number='ZZT-00041' and issued_invoice_id=i1 from final_invoices where id=f1)) then passes:=passes+1;else fails:=fails||'cancelled invoice is kept with its number and reason;';end if;
 perform set_invoice_draft_status(t,d1,'void','Wrong PO',2);
 j:=create_invoice_batch(t,gen_random_uuid(),td-2,td+12,20,jsonb_build_array(jsonb_build_object('project_id',p,'line_ids',jsonb_build_array(l1,l2),'expense_ids',jsonb_build_array(e1,e2),'expected_value',795)));d4:=(j->'drafts'->>0)::uuid;
 if ((select count(*) from invoice_draft_lines where timesheet_line_id in(l1,l2) and active)=2 and (select count(*) from invoice_draft_expenses where expense_id in(e1,e2) and active)=2 and (select total_value=630 and expense_total=165 from invoice_drafts where id=d4)) then passes:=passes+1;else fails:=fails||'after void the same work is drafted again once, never counted twice;';end if;
 perform set_invoice_draft_status(t,d4,'review','',1);
 j:=generate_final_invoice(t,d4,2,gen_random_uuid(),'ZZ Acme Developments Ltd, 2 Low Street, Leeds LS1 1AA',20,954,true);
 if (j->>'invoice_number'='ZZT-00043' and (select count(distinct invoice_number) from final_invoices where tenant_id=t)=3) then passes:=passes+1;else fails:=fails||'the retry gets a new number; the cancelled number is not reused;';end if;
 execute 'reset role';
 if ((select count(*) from final_invoices where tenant_id=t2)=0 and (select count(*) from invoice_settings where tenant_id=t2)=0) then passes:=passes+1;else fails:=fails||'other business has no invoice records;';end if;
 raise exception 'RESULT passes=% fails=[%]',passes,fails;
end $$;
