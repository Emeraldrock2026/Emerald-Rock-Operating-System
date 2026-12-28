-- Finance: read-only Xero connection. Token and state tables are closed to every signed-in user; copies are readable
-- by finance_admin only, replaced only as a whole, and never counted in the manual cash position.
-- Isolated fixtures only; the final RESULT exception rolls everything back. No call to Xero is made.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f602'; t2 uuid:='00000000-0000-0000-0000-00000000f603';
 u uuid:='10000000-0000-0000-0000-00000000f602'; rc uuid:='10000000-0000-0000-0000-00000000f603';
 w uuid:='10000000-0000-0000-0000-00000000f605'; o uuid:='10000000-0000-0000-0000-00000000f607'; su uuid:='10000000-0000-0000-0000-00000000f608';
 c uuid:='30000000-0000-0000-0000-00000000f602';
 r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); r3 uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); td date:=(now() at time zone 'Europe/London')::date;
 n int; j jsonb; k jsonb; who uuid; b1 uuid; passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Xero SQL acceptance','Xero SQL','XSQ',true),(t2,'Xero SQL other','Xero other','XSO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='commercial';
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@xsq.test','owner_admin','active',true),(t,rc,'rmc@xsq.test','resource_manager','active',true),
  (t,w,'emp@xsq.test','employee','active',false),(t,su,'gone@xsq.test','owner_admin','suspended',true),(t2,o,'owner@xso.test','owner_admin','active',true);
 -- Since 0126/0127 only the verified owner of a business reads or manages anything from Xero.
 update tenants set owner_user_id=u where id=t; update tenants set owner_user_id=o where id=t2;
 insert into clients(id,tenant_id,name) values(c,t,'Acme Developments');
 -- What the server stores after a sign-in (service role in the app; no Xero call here).
 insert into xero_oauth_states(state_hash,tenant_id,user_id,redirect_uri,expires_at) values('hash-1',t,u,'https://os.example/xero/callback',now()+interval '10 minutes');
 insert into xero_connections(tenant_id,status,candidates,scopes,authorised_by,xero_user_id) values(t,'pending','[{"connection_id":"c-1","xero_tenant_id":"org-1","name":"Acme Org"}]','offline_access accounting.invoices.read accounting.payments.read',u,'xu-1');
 insert into xero_tokens(tenant_id,refresh_token_enc,access_token_enc,access_expires_at) values(t,'v1.sealed.refresh','v1.sealed.access',now()+interval '30 minutes');
 insert into xero_connections(tenant_id,status,xero_tenant_id,xero_tenant_name,xero_connection_id) values(t2,'connected','org-9','Other Org','c-9');
 begin insert into xero_connections(tenant_id,status,xero_tenant_id) values(gen_random_uuid(),'pending','org-x');fails:=fails||'pending with an organisation accepted;';exception when others then if sqlerrm like '%check%' then passes:=passes+1;else fails:=fails||('pending with an organisation: '||sqlerrm||';');end if;end;
 -- ===== A state works once =====
 update xero_oauth_states set used_at=now() where state_hash='hash-1' and used_at is null; get diagnostics n=row_count;
 if n=1 then passes:=passes+1;else fails:=fails||'state first use;';end if;
 update xero_oauth_states set used_at=now() where state_hash='hash-1' and used_at is null; get diagnostics n=row_count;
 if n=0 then passes:=passes+1;else fails:=fails||'state used twice;';end if;
 -- ===== Activation is all or nothing =====
 begin perform xero_activate_run(t,gen_random_uuid(),0,0,0);fails:=fails||'run activated while organisation not chosen accepted;';exception when others then if sqlerrm like 'XERO_SYNC_SUPERSEDED%' then passes:=passes+1;else fails:=fails||('run activated while organisation not chosen: '||sqlerrm||';');end if;end;
 update xero_connections set status='connected',xero_tenant_id='org-1',xero_tenant_name='Acme Org',xero_connection_id='c-1',candidates='[]' where tenant_id=t;
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id,started_by) values(r1,t,'org-1',u);
 insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,contact_name,status,issue_date,due_date,total,amount_paid,amount_credited,amount_due) values(t,r1,'x1','INV-100','Acme','AUTHORISED',td-40,td-10,1200,500,0,700),(t,r1,'x2','INV-200','Acme','PAID',td-40,td-10,300,300,0,0);
 insert into xero_payment_snapshots(tenant_id,run_id,xero_payment_id,xero_invoice_id,payment_date,amount) values(t,r1,'p1','x1',td-5,500);
 begin insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,status,total,amount_paid,amount_credited,amount_due) values(t,r1,'x1','AUTHORISED',1,0,0,1);fails:=fails||'same invoice twice in a run accepted;';exception when others then if sqlerrm like 'duplicate key%' then passes:=passes+1;else fails:=fails||('same invoice twice in a run: '||sqlerrm||';');end if;end;
 begin insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,status,total,amount_paid,amount_credited,amount_due,currency) values(t,r1,'x3','AUTHORISED',1,0,0,1,'USD');fails:=fails||'non-GBP invoice stored accepted;';exception when others then if sqlerrm like '%check%' then passes:=passes+1;else fails:=fails||('non-GBP invoice stored: '||sqlerrm||';');end if;end;
 begin insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,status,total,amount_paid,amount_credited,amount_due) values(t,r1,'x4','DRAFT',1,0,0,1);fails:=fails||'draft invoice stored accepted;';exception when others then if sqlerrm like '%check%' then passes:=passes+1;else fails:=fails||('draft invoice stored: '||sqlerrm||';');end if;end;
 begin insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,status,total,amount_paid,amount_credited,amount_due) values(t2,r1,'x5','PAID',1,1,0,0);fails:=fails||'copy stored under another business accepted;';exception when others then if sqlerrm like '%run_fk%' then passes:=passes+1;else fails:=fails||('copy stored under another business: '||sqlerrm||';');end if;end;
 begin perform xero_activate_run(t,r1,3,1,0);fails:=fails||'partial run activated accepted;';exception when others then if sqlerrm like 'XERO_SYNC_INCOMPLETE%' then passes:=passes+1;else fails:=fails||('partial run activated: '||sqlerrm||';');end if;end;
 if (select current_run_id is null and last_success_at is null from xero_connections where tenant_id=t) then passes:=passes+1;else fails:=fails||'refused activation changed the connection;';end if;
 perform xero_activate_run(t,r1,2,1,4);
 if (select current_run_id=r1 and last_success_at is not null from xero_connections where tenant_id=t) and (select status='complete' and invoice_count=2 and payment_count=1 and skipped_other_currency=4 from xero_sync_runs where id=r1) then passes:=passes+1;else fails:=fails||'run activated;';end if;
 begin perform xero_activate_run(t,r1,2,1,0);fails:=fails||'run activated twice accepted;';exception when others then if sqlerrm like 'XERO_SYNC_SUPERSEDED%' then passes:=passes+1;else fails:=fails||('run activated twice: '||sqlerrm||';');end if;end;
 -- A failed second refresh leaves the first copy in place; a complete one replaces it whole.
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id) values(r2,t,'org-1');
 insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,invoice_number,status,total,amount_paid,amount_credited,amount_due) values(t,r2,'x1','INV-100','AUTHORISED',1200,600,0,600);
 begin perform xero_activate_run(t,r2,5,0,0);fails:=fails||'short second run activated accepted;';exception when others then if sqlerrm like 'XERO_SYNC_INCOMPLETE%' then passes:=passes+1;else fails:=fails||('short second run activated: '||sqlerrm||';');end if;end;
 if (select current_run_id from xero_connections where tenant_id=t)=r1 and (select count(*) from xero_invoice_snapshots where run_id=r1)=2 then passes:=passes+1;else fails:=fails||'first copy lost to a failed refresh;';end if;
 perform xero_activate_run(t,r2,1,0,0);
 if (select current_run_id from xero_connections where tenant_id=t)=r2 and (select count(*) from xero_sync_runs where tenant_id=t)=1 and (select count(*) from xero_invoice_snapshots where tenant_id=t)=1 and (select count(*) from xero_payment_snapshots where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'old copy not fully replaced;';end if;
 -- A refresh that finishes after the business chose another organisation is refused.
 insert into xero_sync_runs(id,tenant_id,xero_tenant_id) values(r3,t,'org-OLD');
 begin perform xero_activate_run(t,r3,0,0,0);fails:=fails||'run for another organisation activated accepted;';exception when others then if sqlerrm like 'XERO_SYNC_SUPERSEDED%' then passes:=passes+1;else fails:=fails||('run for another organisation activated: '||sqlerrm||';');end if;end;
 begin perform xero_activate_run(t2,r2,1,0,0);fails:=fails||'run activated for another business accepted;';exception when others then if sqlerrm like 'XERO_SYNC_SUPERSEDED%' then passes:=passes+1;else fails:=fails||('run activated for another business: '||sqlerrm||';');end if;end;
 delete from xero_sync_runs where id=r3;
 -- ===== Owner/Admin: reads state and copies, never tokens or states, and writes nothing =====
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select status||'|'||xero_tenant_name from xero_connections where tenant_id=t)='connected|Acme Org' and (select count(*) from xero_invoice_snapshots where tenant_id=t)=1 and (select count(*) from xero_sync_runs where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'owner cannot read the connection and copy;';end if;
 if (select count(*) from xero_connections)=1 then passes:=passes+1;else fails:=fails||'owner sees the connection of another business;';end if;
 begin select count(*) into n from xero_tokens;fails:=fails||'owner read xero_tokens accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner read xero_tokens: '||sqlerrm||';');end if;end;
 begin delete from xero_tokens where tenant_id=t;fails:=fails||'owner delete xero_tokens accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner delete xero_tokens: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_oauth_states;fails:=fails||'owner read xero_oauth_states accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner read xero_oauth_states: '||sqlerrm||';');end if;end;
 begin delete from xero_oauth_states where tenant_id=t;fails:=fails||'owner delete xero_oauth_states accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner delete xero_oauth_states: '||sqlerrm||';');end if;end;
 begin insert into xero_tokens(tenant_id,refresh_token_enc,access_token_enc,access_expires_at) values(t,'a','b',now());fails:=fails||'owner wrote a token accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner wrote a token: '||sqlerrm||';');end if;end;
 begin insert into xero_oauth_states(state_hash,tenant_id,user_id,redirect_uri,expires_at) values('h2',t,u,'https://evil.example/xero/callback',now()+interval '1 hour');fails:=fails||'owner forged a state accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner forged a state: '||sqlerrm||';');end if;end;
 begin update xero_connections set xero_tenant_id='org-9',xero_tenant_name='Rebound' where tenant_id=t;fails:=fails||'owner rebound the organisation accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner rebound the organisation: '||sqlerrm||';');end if;end;
 begin insert into xero_connections(tenant_id,status) values(t2,'pending');fails:=fails||'owner created a connection accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner created a connection: '||sqlerrm||';');end if;end;
 begin delete from xero_connections where tenant_id=t;fails:=fails||'owner deleted the connection directly accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner deleted the connection directly: '||sqlerrm||';');end if;end;
 begin insert into xero_invoice_snapshots(tenant_id,run_id,xero_invoice_id,status,total,amount_paid,amount_credited,amount_due) values(t,r2,'fake','PAID',9,9,0,0);fails:=fails||'owner forged an invoice copy accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner forged an invoice copy: '||sqlerrm||';');end if;end;
 begin update xero_invoice_snapshots set amount_due=0 where tenant_id=t;fails:=fails||'owner edited an invoice copy accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner edited an invoice copy: '||sqlerrm||';');end if;end;
 begin insert into xero_payment_snapshots(tenant_id,run_id,xero_payment_id,xero_invoice_id,amount) values(t,r2,'fake','x1',9);fails:=fails||'owner forged a payment copy accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner forged a payment copy: '||sqlerrm||';');end if;end;
 begin insert into xero_sync_runs(tenant_id,xero_tenant_id) values(t,'org-1');fails:=fails||'owner created a run accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner created a run: '||sqlerrm||';');end if;end;
 begin perform xero_activate_run(t,r2,1,0,0);fails:=fails||'owner activated a run accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('owner activated a run: '||sqlerrm||';');end if;end;
 -- ===== Xero copies never reach the manual cash position =====
 j:=cash_position(t);
 if jsonb_array_length(j->'open_invoices')=0 and j->'opening'='null'::jsonb and jsonb_array_length(j->'actual_in')=0 then passes:=passes+1;else fails:=fails||'Xero copy counted in the cash position;';end if;
 if (select count(*) from issued_invoices where tenant_id=t)=0 and (select count(*) from invoice_receipts where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'Xero copy created manual records;';end if;
 b1:=set_cash_opening_balance(t,td-1,1000,'',q);
 if set_cash_opening_balance(t,td-1,1000,'',q)=b1 and (select count(*) from cash_balances where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'repeated balance save made two entries;';end if;
 begin perform set_cash_opening_balance(t,td-1,1000,'',null);fails:=fails||'balance without request id accepted;';exception when others then if sqlerrm like 'CASH_REQUEST%' then passes:=passes+1;else fails:=fails||('balance without request id: '||sqlerrm||';');end if;end;
 begin perform set_cash_opening_balance(t,td-1,1000,'');fails:=fails||'retired balance form still callable accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('retired balance form still callable: '||sqlerrm||';');end if;end;
 k:=cash_position(t);
 if (k->'opening'->>'amount')::numeric=1000 and jsonb_array_length(k->'actual_in')=0 and jsonb_array_length(k->'open_invoices')=0 then passes:=passes+1;else fails:=fails||'Xero payments counted as receipts;';end if;
 -- ===== Everyone else =====
 foreach who in array array[rc,w,o,su] loop
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);
 execute 'set local role authenticated';
  select (select count(*) from xero_connections where tenant_id=t)+(select count(*) from xero_sync_runs where tenant_id=t)+(select count(*) from xero_invoice_snapshots where tenant_id=t)+(select count(*) from xero_payment_snapshots where tenant_id=t) into n;
 if n=0 then passes:=passes+1;else fails:=fails||'Xero rows readable by another role;';end if;
 begin select count(*) into n from xero_tokens;fails:=fails||'token read by another role accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('token read by another role: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_oauth_states;fails:=fails||'state read by another role accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('state read by another role: '||sqlerrm||';');end if;end;
 begin perform xero_activate_run(t,r2,1,0,0);fails:=fails||'activation by another role accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('activation by another role: '||sqlerrm||';');end if;end;
 if not finance_admin(t) then passes:=passes+1;else fails:=fails||'server gate open to another role;';end if;
 end loop;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select count(*) from xero_connections)=1 and (select xero_tenant_name from xero_connections)='Other Org' and finance_admin(t2) then passes:=passes+1;else fails:=fails||'other owner cannot see own connection only;';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 execute 'set local role anon';
 begin select count(*) into n from xero_connections;fails:=fails||'signed-out read xero_connections accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read xero_connections: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_tokens;fails:=fails||'signed-out read xero_tokens accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read xero_tokens: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_oauth_states;fails:=fails||'signed-out read xero_oauth_states accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read xero_oauth_states: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_sync_runs;fails:=fails||'signed-out read xero_sync_runs accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read xero_sync_runs: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_invoice_snapshots;fails:=fails||'signed-out read xero_invoice_snapshots accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read xero_invoice_snapshots: '||sqlerrm||';');end if;end;
 begin select count(*) into n from xero_payment_snapshots;fails:=fails||'signed-out read xero_payment_snapshots accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out read xero_payment_snapshots: '||sqlerrm||';');end if;end;
 begin perform xero_activate_run(t,r2,1,0,0);fails:=fails||'signed-out activation accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||('signed-out activation: '||sqlerrm||';');end if;end;
 -- ===== Commercial off closes it =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 update tenant_modules set enabled=false where tenant_id=t and module_id='commercial';
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';
  select (select count(*) from xero_connections where tenant_id=t)+(select count(*) from xero_invoice_snapshots where tenant_id=t) into n;
 if n=0 and not finance_admin(t) then passes:=passes+1;else fails:=fails||'Xero rows readable with Commercial off;';end if;
 -- ===== Disconnect removes tokens with the connection; nothing in the shared audit log =====
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 delete from xero_sync_runs where tenant_id=t; delete from xero_connections where tenant_id=t;
 if (select count(*) from xero_tokens where tenant_id=t)=0 and (select count(*) from xero_invoice_snapshots where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'disconnect left tokens or copies;';end if;
 select count(*) into n from audit_log where tenant_id=t and (record_table like 'xero%' or coalesce(new_values::text,'') like '%sealed%');
 if n=0 then passes:=passes+1;else fails:=fails||'Xero records reached the shared audit log;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
