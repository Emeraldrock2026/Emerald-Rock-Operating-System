-- Finance: chosen Xero balances in the cash forecast. Only an Owner/Admin with Commercial on may choose, and only
-- from the latest copy under 24 hours old; a balance is counted once, follows Xero's InvoiceID across refreshes and
-- renumbering, never doubles a hand-recorded invoice in either direction, and Xero payments never reach the bank balance.
-- Isolated fixtures only; the final RESULT exception rolls everything back. No call to Xero is made.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f702'; t2 uuid:='00000000-0000-0000-0000-00000000f703';
 u uuid:='10000000-0000-0000-0000-00000000f702'; rc uuid:='10000000-0000-0000-0000-00000000f703';
 w uuid:='10000000-0000-0000-0000-00000000f705'; o uuid:='10000000-0000-0000-0000-00000000f707';
 c uuid:='30000000-0000-0000-0000-00000000f702';
 r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); r3 uuid:=gen_random_uuid(); r4 uuid:=gen_random_uuid();
 q uuid:=gen_random_uuid(); td date:=(now() at time zone 'Europe/London')::date;
 n int; j jsonb; who uuid; m uuid; s1 uuid; s3 uuid; s6 uuid; v int; passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Xero cash acceptance','Xero cash','XCA',true),(t2,'Xero cash other','Xero cash other','XCO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@xca.test','owner_admin','active',true),(t,rc,'rmc@xca.test','resource_manager','active',true),
  (t,w,'emp@xca.test','employee','active',false),(t2,o,'owner@xco.test','owner_admin','active',true);
 -- Since 0126/0127 only the verified owner of a business reads or manages anything from Xero.
 update tenants set owner_user_id=u where id=t; update tenants set owner_user_id=o where id=t2;
 insert into clients(id,tenant_id,name) values(c,t,'Acme Developments');
 insert into xero_connections(tenant_id,status,xero_tenant_id,xero_tenant_name,xero_connection_id) values(t,'connected','org-1','Acme Org','c-1');
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id) values(r1,t,'org-1');
 insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values (t,r1,'x1','INV-100','Acme','AUTHORISED',td+10,1000,600,0,400),(t,r1,'x2','INV-200','Acme','PAID',td-10,300,300,0,0),(t,r1,'x3','INV-300','Beta','AUTHORISED',td+20,500,0,100,400),(t,r1,'x4','INV-400','Acme','AUTHORISED',td+5,250,0,0,250);
 insert into xero_payment_snapshots(tenant_id,run_id,xero_payment_id,xero_invoice_id,payment_date,amount) values (t,r1,'p1','x1',td-2,600);
 perform xero_activate_run(t,r1,4,1,0);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 m:=record_issued_invoice(t,c,'INV-400',td-20,td+5,250,null,'',gen_random_uuid());
 perform set_cash_opening_balance(t,td-5,10000,'',gen_random_uuid());
 perform record_invoice_receipt(t,m,td-6,50,'inside the balance',1,gen_random_uuid());
 perform record_invoice_receipt(t,m,td-1,60,'after the balance',2,gen_random_uuid());
 -- ===== Nothing from Xero is counted until chosen =====
 j:=cash_position(t);
 if jsonb_array_length(j->'xero'->'items')=0 and jsonb_array_length(j->'open_invoices')=1 and (j->'xero'->>'paid_after_balance') is null then passes:=passes+1;else fails:=fails||'unchosen Xero invoices counted;';end if;
 if (select sum((x->>'amount')::numeric) from jsonb_array_elements(j->'actual_in') x)=60 then passes:=passes+1;else fails:=fails||'cash cutoff: receipts after the balance date not counted exactly once;';end if;
 -- ===== Choosing: refusals =====
 begin perform select_xero_invoices_for_cash(t,gen_random_uuid(),array['x1'],gen_random_uuid());fails:=fails||'choice from another copy accepted;';exception when others then if sqlerrm like 'XERO_CASH_COPY_CHANGED%' then passes:=passes+1;else fails:=fails||('choice from another copy: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array['x2'],gen_random_uuid());fails:=fails||'paid invoice chosen accepted;';exception when others then if sqlerrm like 'XERO_CASH_NOT_OWED%' then passes:=passes+1;else fails:=fails||('paid invoice chosen: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array['x4'],gen_random_uuid());fails:=fails||'hand-recorded invoice chosen accepted;';exception when others then if sqlerrm like 'XERO_CASH_RECORDED_BY_HAND%' then passes:=passes+1;else fails:=fails||('hand-recorded invoice chosen: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array['nope'],gen_random_uuid());fails:=fails||'unknown invoice chosen accepted;';exception when others then if sqlerrm like 'XERO_CASH_NOT_FOUND%' then passes:=passes+1;else fails:=fails||('unknown invoice chosen: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array['x1','x1'],gen_random_uuid());fails:=fails||'same invoice twice in one choice accepted;';exception when others then if sqlerrm like 'XERO_CASH_CHOICE%' then passes:=passes+1;else fails:=fails||('same invoice twice in one choice: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array[]::text[],gen_random_uuid());fails:=fails||'empty choice accepted;';exception when others then if sqlerrm like 'XERO_CASH_CHOICE%' then passes:=passes+1;else fails:=fails||('empty choice: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array['x1'],null);fails:=fails||'choice without request id accepted;';exception when others then if sqlerrm like 'CASH_REQUEST%' then passes:=passes+1;else fails:=fails||('choice without request id: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r1,array['x1','x2'],gen_random_uuid());fails:=fails||'mixed choice accepted;';exception when others then if sqlerrm like 'XERO_CASH_NOT_OWED%' then passes:=passes+1;else fails:=fails||('mixed choice: '||sqlerrm||';');end if;end;
 if (select count(*) from xero_cash_selections where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'a refused choice left rows behind;';end if;
 -- ===== Choosing: once, repeat-safe =====
 if select_xero_invoices_for_cash(t,r1,array['x1','x3'],q)=2 then passes:=passes+1;else fails:=fails||'choice of two;';end if;
 if select_xero_invoices_for_cash(t,r1,array['x1','x3'],q)=2 and (select count(*) from xero_cash_selections where tenant_id=t)=2 then passes:=passes+1;else fails:=fails||'repeated confirm made more rows;';end if;
 begin perform select_xero_invoices_for_cash(t,r1,array['x1'],gen_random_uuid());fails:=fails||'invoice chosen twice accepted;';exception when others then if sqlerrm like 'XERO_CASH_SELECTED%' then passes:=passes+1;else fails:=fails||('invoice chosen twice: '||sqlerrm||';');end if;end;
 select id into s1 from xero_cash_selections where tenant_id=t and xero_invoice_id='x1'; select id into s3 from xero_cash_selections where tenant_id=t and xero_invoice_id='x3';
 j:=cash_position(t);
 if (select count(*) from jsonb_array_elements(j->'xero'->'items') x where x->>'state'='counted')=2 and (select sum((x->>'amount_due')::numeric) from jsonb_array_elements(j->'xero'->'items') x)=800 then passes:=passes+1;else fails:=fails||'chosen balances not counted at Xero outstanding;';end if;
 if (select (x->>'total')::numeric=1000 and (x->>'amount_paid')::numeric=600 and (x->>'amount_due')::numeric=400 from jsonb_array_elements(j->'xero'->'items') x where x->>'xero_invoice_id'='x1') then passes:=passes+1;else fails:=fails||'part-paid invoice (gross 1000, due 400) not counted at 400 only;';end if;
 if (select (x->>'amount_credited')::numeric=100 and (x->>'amount_due')::numeric=400 from jsonb_array_elements(j->'xero'->'items') x where x->>'xero_invoice_id'='x3') then passes:=passes+1;else fails:=fails||'credit turned into cash;';end if;
 if (j->'xero'->>'paid_after_balance')::numeric=600 and (select sum((x->>'amount')::numeric) from jsonb_array_elements(j->'actual_in') x)=60 and (j->'opening'->>'amount')::numeric=10000 then passes:=passes+1;else fails:=fails||'Xero payment added to the bank balance;';end if;
 if jsonb_array_length(j->'open_invoices')=1 and (select count(*) from issued_invoices where tenant_id=t)=1 and (select count(*) from invoice_receipts where tenant_id=t)=2 then passes:=passes+1;else fails:=fails||'choice created manual records;';end if;
 -- ===== The other direction: no hand record of a counted number =====
 begin perform record_issued_invoice(t,c,'inv-100',td-20,td+5,1000,null,'',gen_random_uuid());fails:=fails||'hand record of a counted Xero number accepted;';exception when others then if sqlerrm like 'CASH_NUMBER_IN_XERO%' then passes:=passes+1;else fails:=fails||('hand record of a counted Xero number: '||sqlerrm||';');end if;end;
 if (select count(*) from issued_invoices where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'refused hand record left a row;';end if;
 -- ===== Direct writes closed =====
 begin insert into xero_cash_selections(tenant_id,request_id,xero_tenant_id,xero_invoice_id,total,amount_due) values(t,gen_random_uuid(),'org-1','x4',1,1);fails:=fails||'direct insert of a choice accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('direct insert of a choice: '||sqlerrm||';');end if;end;
 begin update xero_cash_selections set amount_due=1 where tenant_id=t;fails:=fails||'direct edit of a choice accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('direct edit of a choice: '||sqlerrm||';');end if;end;
 begin delete from xero_cash_selections where tenant_id=t;fails:=fails||'direct delete of a choice accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('direct delete of a choice: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_cash_items(t);fails:=fails||'internal list called directly accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('internal list called directly: '||sqlerrm||';');end if;end;
 -- ===== Expected date =====
 begin perform set_xero_cash_expected_date(t,s1,td-1,1);fails:=fails||'past expected date accepted;';exception when others then if sqlerrm like 'CASH_DATE%' then passes:=passes+1;else fails:=fails||('past expected date: '||sqlerrm||';');end if;end;
 begin perform set_xero_cash_expected_date(t,s1,td+30,9);fails:=fails||'stale expected date accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale expected date: '||sqlerrm||';');end if;end;
 v:=set_xero_cash_expected_date(t,s1,td+30,1);
 if v=2 and (select (x->>'expected_date')::date=td+30 from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x1') then passes:=passes+1;else fails:=fails||'expected date saved;';end if;
 -- ===== Next refresh: follows InvoiceID through renumbering and part payment; paid leaves =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id) values(r2,t,'org-1');
 insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values (t,r2,'x1','INV-100A','Acme','AUTHORISED',td+10,1000,900,0,100),(t,r2,'x3','INV-300','Beta','PAID',td+20,500,400,100,0),(t,r2,'x4','INV-400','Acme','AUTHORISED',td+5,250,0,0,250);
 perform xero_activate_run(t,r2,3,0,0);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 j:=cash_position(t);
 if (select x->>'state'='counted' and (x->>'amount_due')::numeric=100 and x->>'invoice_number'='INV-100A' and (x->>'expected_date')::date=td+30 from jsonb_array_elements(j->'xero'->'items') x where x->>'xero_invoice_id'='x1') then passes:=passes+1;else fails:=fails||'renumbered invoice not followed at its new balance;';end if;
 if (select x->>'state'='paid' from jsonb_array_elements(j->'xero'->'items') x where x->>'xero_invoice_id'='x3') then passes:=passes+1;else fails:=fails||'paid invoice still counted;';end if;
 begin perform record_issued_invoice(t,c,'INV-100A',td-20,td+5,1200,null,'',gen_random_uuid());fails:=fails||'hand record of the new Xero number accepted;';exception when others then if sqlerrm like 'CASH_NUMBER_IN_XERO%' then passes:=passes+1;else fails:=fails||('hand record of the new Xero number: '||sqlerrm||';');end if;end;
 -- ===== Renumbered onto a hand-recorded number: not counted twice; then missing =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id) values(r3,t,'org-1');
 insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values (t,r3,'x1','inv-400','Acme','AUTHORISED',td+10,1000,900,0,100),(t,r3,'x6','INV-600','Gamma','AUTHORISED',null,80,0,0,80);
 perform xero_activate_run(t,r3,2,0,0);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select x->>'state'='recorded_by_hand' from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x1') then passes:=passes+1;else fails:=fails||'conflicting number counted twice;';end if;
 if (select x->>'state'='missing' and (x->>'amount_paid') is null from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x3') then passes:=passes+1;else fails:=fails||'invoice missing from the copy still counted;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id) values(r4,t,'org-1');
 insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,due_date,total,amount_paid,amount_credited,amount_due) values (t,r4,'x6','INV-600','Gamma','AUTHORISED',null,80,0,0,80),(t,r4,'x7','INV-700','Gamma','AUTHORISED',td+3,90,0,0,90);
 perform xero_activate_run(t,r4,2,0,0);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select x->>'state'='missing' and (x->>'amount_due')::numeric=400 from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x1') then passes:=passes+1;else fails:=fails||'voided invoice still counted;';end if;
 -- ===== Stale and broken connections =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update xero_connections set last_success_at=now()-interval '25 hours' where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform select_xero_invoices_for_cash(t,r4,array['x6'],gen_random_uuid());fails:=fails||'choice from a stale copy accepted;';exception when others then if sqlerrm like 'XERO_CASH_STALE%' then passes:=passes+1;else fails:=fails||('choice from a stale copy: '||sqlerrm||';');end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update xero_connections set last_success_at=now(),status='reauthorise' where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 begin perform select_xero_invoices_for_cash(t,r4,array['x6'],gen_random_uuid());fails:=fails||'choice on a broken connection accepted;';exception when others then if sqlerrm like 'XERO_CASH_COPY_CHANGED%' then passes:=passes+1;else fails:=fails||('choice on a broken connection: '||sqlerrm||';');end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update xero_connections set status='connected' where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if select_xero_invoices_for_cash(t,r4,array['x6'],gen_random_uuid())=1 then passes:=passes+1;else fails:=fails||'choice with no due date;';end if;
 select id into s6 from xero_cash_selections where tenant_id=t and xero_invoice_id='x6' and removed_at is null;
 if (select x->>'state'='counted' and (x->>'due_date') is null from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x6') then passes:=passes+1;else fails:=fails||'no-due-date balance;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update xero_connections set last_success_at=now()-interval '8 days' where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select x->>'state'='too_old' from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x6') then passes:=passes+1;else fails:=fails||'week-old copy still counted;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update xero_connections set last_success_at=now() where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 -- ===== Remove, keep history, choose again =====
 begin perform remove_xero_cash_selection(t,s6,7);fails:=fails||'stale removal accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||('stale removal: '||sqlerrm||';');end if;end;
 perform remove_xero_cash_selection(t,s6,1);
 begin perform remove_xero_cash_selection(t,s6,2);fails:=fails||'second removal accepted;';exception when others then if sqlerrm like 'CASH_NOT_FOUND%' then passes:=passes+1;else fails:=fails||('second removal: '||sqlerrm||';');end if;end;
 begin perform set_xero_cash_expected_date(t,s6,td+3,2);fails:=fails||'date on a removed choice accepted;';exception when others then if sqlerrm like 'CASH_NOT_FOUND%' then passes:=passes+1;else fails:=fails||('date on a removed choice: '||sqlerrm||';');end if;end;
 if (select count(*) from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'xero_invoice_id'='x6')=0 and (select removed_at is not null and removed_by=u from xero_cash_selections where id=s6) then passes:=passes+1;else fails:=fails||'removal not kept as history;';end if;
 n:=select_xero_invoices_for_cash(t,r4,array['x6'],gen_random_uuid());
 if n=1 and (select count(*) from xero_cash_selections where tenant_id=t and xero_invoice_id='x6')=2 then passes:=passes+1;else fails:=fails||'re-choosing after removal;';end if;
 -- ===== Everyone else =====
 foreach who in array array[rc,w,o] loop
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select count(*) from xero_cash_selections where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'choices readable by another role;';end if;
 begin perform select_xero_invoices_for_cash(t,r4,array['x7'],gen_random_uuid());fails:=fails||'choice by another role accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('choice by another role: '||sqlerrm||';');end if;end;
 begin perform set_xero_cash_expected_date(t,s1,td+9,2);fails:=fails||'date by another role accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('date by another role: '||sqlerrm||';');end if;end;
 begin perform remove_xero_cash_selection(t,s1,2);fails:=fails||'removal by another role accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('removal by another role: '||sqlerrm||';');end if;end;
 begin perform cash_position(t);fails:=fails||'cash position by another role accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cash position by another role: '||sqlerrm||';');end if;end;
 end loop;
 execute 'reset role'; perform set_config('request.jwt.claims','',true); execute 'set local role anon';
 begin select count(*) into n from xero_cash_selections;fails:=fails||'signed-out read of choices accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read of choices: '||sqlerrm||';');end if;end;
 begin perform select_xero_invoices_for_cash(t,r4,array['x7'],gen_random_uuid());fails:=fails||'signed-out choice accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out choice: '||sqlerrm||';');end if;end;
 begin perform remove_xero_cash_selection(t,s1,2);fails:=fails||'signed-out removal accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out removal: '||sqlerrm||';');end if;end;
 -- ===== Another organisation, then disconnected: kept, never counted =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update xero_connections set xero_tenant_id='org-2' where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select count(*) from jsonb_array_elements(cash_position(t)->'xero'->'items') x where x->>'state'<>'other_organisation')=0 then passes:=passes+1;else fails:=fails||'balance from another organisation counted;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 delete from xero_sync_runs where tenant_id=t; delete from xero_connections where tenant_id=t;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 j:=cash_position(t);
 if (select count(*) from jsonb_array_elements(j->'xero'->'items') x where x->>'state'<>'disconnected')=0 and jsonb_array_length(j->'xero'->'items')=3 and (j->'xero'->>'status') is null and (j->'xero'->>'paid_after_balance') is null then passes:=passes+1;else fails:=fails||'disconnected balances counted;';end if;
 if jsonb_array_length(j->'open_invoices')=1 and (j->'opening'->>'amount')::numeric=10000 and (select sum((x->>'amount')::numeric) from jsonb_array_elements(j->'actual_in') x)=60 then passes:=passes+1;else fails:=fails||'manual cash position changed by Xero;';end if;
 perform record_issued_invoice(t,c,'INV-100A',td-20,td+5,1200,null,'',gen_random_uuid());
 if (select count(*) from issued_invoices where tenant_id=t)=2 then passes:=passes+1;else fails:=fails||'hand record blocked by a balance that is not counted;';end if;
 -- ===== Commercial off closes it; nothing in the shared audit log =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select count(*) from xero_cash_selections where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'choices readable with Commercial off;';end if;
 begin perform cash_position(t);fails:=fails||'cash position with Commercial off accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||('cash position with Commercial off: '||sqlerrm||';');end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 select count(*) into n from audit_log where tenant_id=t and record_table like 'xero%';
 if n=0 then passes:=passes+1;else fails:=fails||'Xero choices reached the shared audit log;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
