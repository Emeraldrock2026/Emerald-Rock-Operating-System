-- Client onboarding (migration 0077): who may start, the link's secret, the client's side, staging, corrections, duplicates, approval once, withdrawal and expiry.
-- Last full run 20/12/2026: 64 passed, 0 failed. Stand-in businesses only; the final RESULT exception rolls everything back. Run through the privileged database query tool.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000e501'; t2 uuid:='00000000-0000-0000-0000-00000000e502';
 u uuid:='10000000-0000-0000-0000-00000000e501'; rn uuid:='10000000-0000-0000-0000-00000000e502'; w uuid:='10000000-0000-0000-0000-00000000e503'; o uuid:='10000000-0000-0000-0000-00000000e504';
 c uuid:='30000000-0000-0000-0000-00000000e501'; c2 uuid:='30000000-0000-0000-0000-00000000e502'; c3 uuid:='30000000-0000-0000-0000-00000000e503';
 good jsonb:='{"entity":{"invoiced_name":"Northgate Build Ltd","trading_name":"","company_number":"87654321","registered_address":"1 High St","trading_same":true,"vat_number":"GB 123456789","website":"https://northgate.test"},"contacts":[{"roles":["primary","signer"],"name":"Pat Lee","role":"Director","email":"Pat@northgate.test","phone":"01"},{"roles":["accounts","invoice_approver"],"name":"Sam Roe","role":"AP","email":"ap@northgate.test","phone":""}],"project":{"name":"Station tender","scope_request":"Tender planning","description":"New station","deliverables":"Programme","location":"York","postcode":"YO1","start_date":"2027-02-01","finish_date":"2027-03-01","tender_deadline":"2027-01-15"},"commercial":{"po_required":"pending","payment_terms_days":14},"declaration":{"name":"Pat Lee","role":"Director","accurate":true,"authorised":true,"privacy":true}}';
 j jsonb; tok text; tok2 text; a uuid; b uuid; d uuid; e uuid; f uuid; g uuid; v int; n int; s text; res jsonb; passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Onboarding SQL acceptance','Onb SQL','ONQ',true),(t2,'Onboarding SQL other','Onb other','ONO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values (t,u,'owner@onq.test','owner_admin','active',true),(t,rn,'rm@onq.test','resource_manager','active',false),(t,w,'emp@onq.test','employee','active',false),(t2,o,'owner@ono.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active,profile) values(c,t,'Acme Developments',true,'{"registration_number":"87654321","website":"https://old.test"}'),(c2,t2,'Other Client',true,'{}'),(c3,t,'Verified Co',true,'{"website":"https://v.test"}');
 insert into client_contacts(tenant_id,client_id,name,position,email,telephone,division,roles,active) values(t,c,'Pat Existing','PM','pat@northgate.test','','','{project}',true);
 perform set_config('app.client_review',c3::text,true); update clients set verified_at=now(),verification_source='test' where id=c3; perform set_config('app.client_review','',true);

 -- ===== Who may start an onboarding =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform create_client_onboarding(t,'prospect',null,'Pat Lee','Northgate','pat@northgate.test',14);fails:=fails||'manager without commercial access starts accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'rm start: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform create_client_onboarding(t,'prospect',null,'Pat Lee','Northgate','pat@northgate.test',14);fails:=fails||'employee starts accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'emp start: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform create_client_onboarding(t,'prospect',null,'Pat Lee','Northgate','pat@northgate.test',14);fails:=fails||'other business owner starts accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other start: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform create_client_onboarding(t,'prospect',c,'Pat Lee','Northgate','pat@northgate.test',14);fails:=fails||'prospect with a client accepted;';exception when others then if sqlerrm like 'ONBOARD_INPUT%' then passes:=passes+1;else fails:=fails||'prospect+client: '||sqlerrm||';';end if;end;
 begin perform create_client_onboarding(t,'commission',c2,'Pat Lee','','pat@northgate.test',14);fails:=fails||'client of another business accepted;';exception when others then if sqlerrm like 'ONBOARD_CLIENT%' then passes:=passes+1;else fails:=fails||'foreign client: '||sqlerrm||';';end if;end;
 begin perform create_client_onboarding(t,'prospect',null,'Pat Lee','Northgate','pat@',14);fails:=fails||'bad email accepted;';exception when others then if sqlerrm like 'ONBOARD_INVITEE%' then passes:=passes+1;else fails:=fails||'bad email: '||sqlerrm||';';end if;end;
 begin perform create_client_onboarding(t,'prospect',null,'Pat Lee','Northgate','pat@northgate.test',31);fails:=fails||'31 day link accepted;';exception when others then if sqlerrm like 'ONBOARD_DAYS%' then passes:=passes+1;else fails:=fails||'31 days: '||sqlerrm||';';end if;end;
 j:=create_client_onboarding(t,'prospect',null,' Pat Lee ','Northgate Build',' Pat@Northgate.test ',14); a:=(j->>'id')::uuid; tok:=j->>'token';
 if (tok ~ '^[0-9a-f]{64}$') then passes:=passes+1;else fails:=fails||'link secret format;';end if;
 select count(*) into n from client_onboardings where tenant_id=t; if (n=1) then passes:=passes+1;else fails:=fails||'owner reads own onboarding;';end if;
 if ((select invitee_email='pat@northgate.test' and invitee_name='Pat Lee' and status='invited' from client_onboardings where id=a)) then passes:=passes+1;else fails:=fails||'invitee tidied;';end if;
 begin execute 'select token_hash from client_onboardings limit 1';fails:=fails||'link fingerprint readable;';exception when others then if sqlstate='42501' then passes:=passes+1;else fails:=fails||'fingerprint read: '||sqlerrm||';';end if;end;
 begin update client_onboardings set status='approved' where id=a;fails:=fails||'direct update accepted;';exception when others then if sqlstate='42501' then passes:=passes+1;else fails:=fails||'direct update: '||sqlerrm||';';end if;end;
 begin insert into client_onboarding_submissions(tenant_id,onboarding_id,submission_no,snapshot,sha256,declared_name) values(t,a,1,good,'x','x');fails:=fails||'direct submission insert accepted;';exception when others then if sqlstate='42501' then passes:=passes+1;else fails:=fails||'direct insert: '||sqlerrm||';';end if;end;
 begin perform client_onboarding_open(tok);fails:=fails||'signed-in user calls the client side accepted;';exception when others then if sqlstate='42501' then passes:=passes+1;else fails:=fails||'client side as user: '||sqlerrm||';';end if;end;
 begin perform client_onboarding_submit(tok,good);fails:=fails||'signed-in user submits accepted;';exception when others then if sqlstate='42501' then passes:=passes+1;else fails:=fails||'submit as user: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 select count(*) into n from client_onboardings; if (n=0) then passes:=passes+1;else fails:=fails||'other business sees onboarding;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 select count(*) into n from client_onboardings; if (n=0) then passes:=passes+1;else fails:=fails||'manager without commercial access sees onboarding;';end if;

 -- ===== The client's side (server only) =====
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if ((select token_hash<>tok and token_hash=encode(sha256(convert_to(tok,'UTF8')),'hex') from client_onboardings where id=a)) then passes:=passes+1;else fails:=fails||'only the fingerprint is stored;';end if;
 res:=client_onboarding_open(tok);
 if (res->>'state'='open' and res->>'business'='Onb SQL' and res->>'company'='Northgate Build' and res->'previous'='null'::jsonb and not res ? 'tenant_id' and not res ? 'id') then passes:=passes+1;else fails:=fails||'open shows only the invitation;';end if;
 if (client_onboarding_open('nope')->>'state'='unavailable' and client_onboarding_open(repeat('a',64))->>'state'='unavailable') then passes:=passes+1;else fails:=fails||'wrong links unavailable;';end if;
 s:=client_onboarding_submit(tok,good #- '{declaration,privacy}'); if (s='check') then passes:=passes+1;else fails:=fails||'missing privacy consent: '||s||';';end if;
 s:=client_onboarding_submit(tok,good #- '{project,name}'); if (s='check') then passes:=passes+1;else fails:=fails||'missing project name: '||s||';';end if;
 s:=client_onboarding_submit(tok,jsonb_set(good,'{contacts,0,roles}','["commercial"]')); if (s='check') then passes:=passes+1;else fails:=fails||'no primary contact: '||s||';';end if;
 s:=client_onboarding_submit(tok,good||'{"internal":"x"}'); if (s='check') then passes:=passes+1;else fails:=fails||'unknown section: '||s||';';end if;
 if ((select status='invited' and submission is null from client_onboardings where id=a)) then passes:=passes+1;else fails:=fails||'refused form left nothing;';end if;
 s:=client_onboarding_submit(tok,good); if (s='submitted') then passes:=passes+1;else fails:=fails||'good form: '||s||';';end if;
 if ((select status='submitted' and submission_no=1 from client_onboardings where id=a) and (select count(*)=1 from client_onboarding_submissions where onboarding_id=a)) then passes:=passes+1;else fails:=fails||'submission staged with a snapshot;';end if;
 if ((select count(*) from clients where tenant_id=t)=2 and (select count(*) from opportunities where tenant_id=t)=0) then passes:=passes+1;else fails:=fails||'submission created real records;';end if;
 s:=client_onboarding_submit(tok,good); if (s='answered' and client_onboarding_open(tok)->>'state'='answered') then passes:=passes+1;else fails:=fails||'link works once: '||s||';';end if;
 begin update client_onboarding_submissions set snapshot='{}' where onboarding_id=a;fails:=fails||'snapshot edit accepted;';exception when others then if sqlerrm like 'ONBOARD_HISTORY_LOCKED%' then passes:=passes+1;else fails:=fails||'snapshot edit: '||sqlerrm||';';end if;end;

 -- ===== Review: corrections =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform return_client_onboarding(t,a,2,'Fix the address',14);fails:=fails||'manager without access sends back accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'rm return: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,a,2,'{}',true);fails:=fails||'manager without access approves accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'rm approve: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform approve_client_onboarding(t,a,2,'{}',true);fails:=fails||'other business approves accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other approve: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 select version into v from client_onboardings where id=a;
 begin perform return_client_onboarding(t,a,v,'x',14);fails:=fails||'send back without a note accepted;';exception when others then if sqlerrm like 'ONBOARD_NOTE%' then passes:=passes+1;else fails:=fails||'no note: '||sqlerrm||';';end if;end;
 begin perform return_client_onboarding(t,a,v-1,'Fix the address',14);fails:=fails||'stale send back accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale return: '||sqlerrm||';';end if;end;
 j:=return_client_onboarding(t,a,v,'Fix the address',14); tok2:=j->>'token';
 if (tok2<>tok and tok2 ~ '^[0-9a-f]{64}$') then passes:=passes+1;else fails:=fails||'corrections give a new link;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if (client_onboarding_open(tok)->>'state'='unavailable') then passes:=passes+1;else fails:=fails||'old link still works;';end if;
 res:=client_onboarding_open(tok2);
 if (res->>'state'='open' and res->>'correction_note'='Fix the address' and res->'previous'->'entity'->>'invoiced_name'='Northgate Build Ltd') then passes:=passes+1;else fails:=fails||'corrections reopen with the earlier answers;';end if;
 s:=client_onboarding_submit(tok2,jsonb_set(good,'{entity,registered_address}','"2 High St"'));
 if (s='submitted' and (select count(*)=2 from client_onboarding_submissions where onboarding_id=a) and (select snapshot->'entity'->>'registered_address' from client_onboarding_submissions where onboarding_id=a and submission_no=1)='1 High St') then passes:=passes+1;else fails:=fails||'second submission kept beside the first;';end if;

 -- ===== Review: duplicates and approval =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 res:=client_onboarding_matches(t,a);
 if (jsonb_array_length(res)=1 and res->0->>'id'=c::text and res->0->'reasons' ? 'company_number' and res->0->'reasons' ? 'email') then passes:=passes+1;else fails:=fails||'duplicate check: '||res::text||';';end if;
 select version into v from client_onboardings where id=a;
 begin perform approve_client_onboarding(t,a,v,'{}',false);fails:=fails||'approval without confirmation accepted;';exception when others then if sqlerrm like 'ONBOARD_CONFIRM%' then passes:=passes+1;else fails:=fails||'no confirm: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,a,v-1,'{}',true);fails:=fails||'stale approval accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale approve: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,a,v,'{}',true);fails:=fails||'new client despite a likely duplicate accepted;';exception when others then if sqlerrm like 'ONBOARD_DUPLICATE:%' then passes:=passes+1;else fails:=fails||'duplicate: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,a,v,'{"client_name":"acme developments","accept_duplicates":true}',true);fails:=fails||'same client name accepted;';exception when others then if sqlerrm like 'ONBOARD_DUPLICATE_NAME%' then passes:=passes+1;else fails:=fails||'duplicate name: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,a,v,jsonb_build_object('client_id',c2),true);fails:=fails||'link to another business''s client accepted;';exception when others then if sqlerrm like 'ONBOARD_CLIENT%' then passes:=passes+1;else fails:=fails||'foreign link: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,a,v,jsonb_build_object('client_id',c3,'apply_fields',array['website']),true);fails:=fails||'verified client details changed;';exception when others then if sqlerrm like 'ONBOARD_VERIFIED%' then passes:=passes+1;else fails:=fails||'verified: '||sqlerrm||';';end if;end;
 res:=approve_client_onboarding(t,a,v,jsonb_build_object('client_id',c,'apply_fields',array['website'],'create_opportunity',true),true);
 if ((res->>'client_id')=c::text and (res->'client_created')='false'::jsonb and (res->>'contacts_added')='1' and (res->>'contacts_existing')='1') then passes:=passes+1;else fails:=fails||'linked approval result: '||res::text||';';end if;
 if ((select profile->>'website'='https://northgate.test' and profile->>'registration_number'='87654321' and not profile ? 'registered_address' and name='Acme Developments' from clients where id=c)) then passes:=passes+1;else fails:=fails||'only ticked details applied;';end if;
 if ((select name='Pat Existing' and roles='{project}' from client_contacts where client_id=c and lower(email)='pat@northgate.test') and (select roles @> '{accounts_payable,invoice_approver}' from client_contacts where client_id=c and email='ap@northgate.test')) then passes:=passes+1;else fails:=fails||'existing contact untouched, new contact added;';end if;
 d:=(res->>'opportunity_id')::uuid;
 if ((select title='Station tender' and client_id=c and stage='enquiry' and scope like 'Tender planning%' and submission_deadline='2027-01-15' and delivery_start='2027-02-01' and contact_id is not null from opportunities where id=d)) then passes:=passes+1;else fails:=fails||'opportunity prefilled;';end if;
 if ((select status='approved' and result_client_id=c and result_opportunity_id=d and submission->'entity'->>'registered_address'='2 High St' from client_onboardings where id=a)) then passes:=passes+1;else fails:=fails||'approved record keeps the form and links;';end if;
 select version into v from client_onboardings where id=a;
 begin perform approve_client_onboarding(t,a,v,jsonb_build_object('client_id',c,'create_opportunity',true),true);fails:=fails||'second approval accepted;';exception when others then if sqlerrm like 'ONBOARD_DONE%' then passes:=passes+1;else fails:=fails||'second approve: '||sqlerrm||';';end if;end;
 if ((select count(*) from opportunities where tenant_id=t)=1) then passes:=passes+1;else fails:=fails||'one opportunity only;';end if;
 begin perform issue_onboarding_link(t,a,14);fails:=fails||'new link after approval accepted;';exception when others then if sqlerrm like 'ONBOARD_STATE%' then passes:=passes+1;else fails:=fails||'link after approval: '||sqlerrm||';';end if;end;

 -- New client from a prospect, with the duplicate acknowledged
 j:=create_client_onboarding(t,'prospect',null,'Pat Lee','Northgate Build','pat@northgate.test',14); b:=(j->>'id')::uuid; tok:=j->>'token';
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 s:=client_onboarding_submit(tok,good);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 select version into v from client_onboardings where id=b;
 res:=approve_client_onboarding(t,b,v,'{"accept_duplicates":true,"create_opportunity":false}',true); e:=(res->>'client_id')::uuid;
 if ((res->'client_created')='true'::jsonb and (res->>'contacts_added')='2' and res->'opportunity_id'='null'::jsonb
   and (select name='Northgate Build Ltd' and profile->>'legal_name'='Northgate Build Ltd' and profile->>'correspondence_address'='1 High St' and profile->>'relationship_status'='prospect' and contact_email='pat@northgate.test' and verified_at is null from clients where id=e)
   and (select position='Director (authorised signatory)' and roles='{project}' from client_contacts where client_id=e and email='pat@northgate.test')) then passes:=passes+1;else fails:=fails||'new client created from the form: '||res::text||';';end if;

 -- Details update: no project needed, never an opportunity; verified client left alone when nothing is ticked
 j:=create_client_onboarding(t,'update',c3,'Vee Dee','','vee@verified.test',7); f:=(j->>'id')::uuid; tok:=j->>'token';
 if ((select invitee_company='Verified Co' from client_onboardings where id=f)) then passes:=passes+1;else fails:=fails||'company defaults to the client name;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 s:=client_onboarding_submit(tok,(good - 'project')||'{"contacts":[{"roles":["primary"],"name":"Vee Dee","role":"","email":"vee@verified.test","phone":""}]}');
 if (s='submitted') then passes:=passes+1;else fails:=fails||'update without a project: '||s||';';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 select version into v from client_onboardings where id=f;
 res:=approve_client_onboarding(t,f,v,'{"create_opportunity":true}',true);
 if (res->'opportunity_id'='null'::jsonb and (res->>'contacts_added')='1' and (select profile='{"website":"https://v.test"}'::jsonb and verified_at is not null from clients where id=c3)) then passes:=passes+1;else fails:=fails||'update approval: '||res::text||';';end if;

 -- ===== Withdrawing, expiry, new links =====
 j:=create_client_onboarding(t,'commission',c,'Pat Lee','','pat@northgate.test',14); g:=(j->>'id')::uuid; tok:=j->>'token';
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 update client_onboardings set expires_at=now()-interval '1 minute' where id=g;
 s:=client_onboarding_submit(tok,good);
 if (client_onboarding_open(tok)->>'state'='unavailable' and s='unavailable') then passes:=passes+1;else fails:=fails||'expired link refused;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 j:=issue_onboarding_link(t,g,14); tok2:=j->>'token';
 begin perform revoke_client_onboarding(t,g,' ');fails:=fails||'withdrawal without a reason accepted;';exception when others then if sqlerrm like 'ONBOARD_REASON%' then passes:=passes+1;else fails:=fails||'no reason: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if (client_onboarding_open(tok2)->>'state'='open' and client_onboarding_open(tok)->>'state'='unavailable') then passes:=passes+1;else fails:=fails||'new link replaces the expired one;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 perform revoke_client_onboarding(t,g,'Sent to the wrong person');
 begin perform issue_onboarding_link(t,g,14);fails:=fails||'new link after withdrawal accepted;';exception when others then if sqlerrm like 'ONBOARD_STATE%' then passes:=passes+1;else fails:=fails||'link after revoke: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 s:=client_onboarding_submit(tok2,good);
 if (client_onboarding_open(tok2)->>'state'='unavailable' and s='unavailable' and (select status='revoked' from client_onboardings where id=g)) then passes:=passes+1;else fails:=fails||'withdrawn link refused;';end if;
 if (not exists (select 1 from client_onboarding_events x where x.detail::text like '%'||tok||'%' or x.detail::text like '%'||tok2||'%')
   and not exists (select 1 from audit_log x where x.tenant_id=t and (coalesce(x.new_values::text,'') like '%'||tok||'%' or coalesce(x.new_values::text,'') like '%'||tok2||'%'))
   and (select count(*) from client_onboarding_events where onboarding_id=a)=5) then passes:=passes+1;else fails:=fails||'history kept without link secrets;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
