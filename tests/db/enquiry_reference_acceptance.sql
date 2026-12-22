-- Reference on receipt (migrations 0102 and 0103): a new enquiry takes its official number in the same step, keeps it when lost
-- and through conversion, retries never duplicate, and only Owner/Admins with pipeline access may use it.
-- Last full run 22/12/2026: 42 passed, 0 failed.
-- Isolated fixtures only (two made-up businesses, exact ...d601 ids); the final RESULT exception rolls everything back.
-- Run through the privileged database query tool. Expect fails empty.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d601'; t2 uuid:='00000000-0000-0000-0000-00000000d602';
 u uuid:='10000000-0000-0000-0000-00000000d601'; rc uuid:='10000000-0000-0000-0000-00000000d602'; w uuid:='10000000-0000-0000-0000-00000000d603'; o uuid:='10000000-0000-0000-0000-00000000d604';
 c uuid:='30000000-0000-0000-0000-00000000d601'; c2 uuid:='30000000-0000-0000-0000-00000000d602';
 q1 uuid:='40000000-0000-0000-0000-00000000d601'; q2 uuid:='40000000-0000-0000-0000-00000000d602'; q3 uuid:='40000000-0000-0000-0000-00000000d603'; q4 uuid:='40000000-0000-0000-0000-00000000d604'; q5 uuid:='40000000-0000-0000-0000-00000000d605';
 q6 uuid:='40000000-0000-0000-0000-00000000d606'; h1 uuid:='50000000-0000-0000-0000-00000000d601'; h2 uuid:='50000000-0000-0000-0000-00000000d602'; h3 uuid:='50000000-0000-0000-0000-00000000d603'; pj uuid:='60000000-0000-0000-0000-00000000d601';
 good jsonb:='{"entity":{"invoiced_name":"Acme Developments","trading_name":"","company_number":"87654321","registered_address":"1 High St","trading_same":true,"vat_number":"","website":""},"contacts":[{"roles":["primary","signer"],"name":"Pat Lee","role":"Director","email":"pat@acme.test","phone":"01"}],"project":{"name":"Station tender","scope_request":"Tender planning","description":"New station","deliverables":"Programme","location":"York","postcode":"YO1","start_date":"2027-02-01","finish_date":"2027-03-01","tender_deadline":"2027-01-15"},"commercial":{"po_required":"pending","payment_terms_days":14},"declaration":{"name":"Pat Lee","role":"Director","accurate":true,"authorised":true,"privacy":true}}';
 j jsonb; tok text; a uuid; b uuid; v int; n int; ref text;
 r jsonb; r2 jsonb; r3 jsonb; p uuid; yy text:=to_char((now() at time zone 'Europe/London')::date,'YY'); td date:=(now() at time zone 'Europe/London')::date;
 passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Enquiry ref SQL acceptance','Enq SQL','EQR',true),(t2,'Enquiry ref SQL other','Enq other','EQO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@eqr.test','owner_admin','active',true),(t,rc,'rmc@eqr.test','resource_manager','active',true),(t,w,'emp@eqr.test','employee','active',false),(t2,o,'owner@eqo.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true),(c2,t2,'Other Client',true);
 -- Historic records from before the standard: two closed enquiries and one won enquiry with its project, all without an official reference.
 insert into projects(id,tenant_id,reference,name,client_id,status,start_date,planned_finish_date) values(pj,t,'','Legacy job',c,'draft',td,td+5);
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage,closed_on,close_reason) values(h1,t,gen_random_uuid(),c,'Old lost tender','lost',td-30,'Price'),(h2,t,gen_random_uuid(),c,'Old no bid','no_bid',td-20,'Capacity');
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage,closed_on,project_id,final_fee,final_budget_hours) values(h3,t,gen_random_uuid(),c,'Old won tender','won',td-10,pj,1000,10);
 set constraints all immediate; set constraints all deferred;
 insert into project_numbering_settings(tenant_id,reserved_through) values(t,559);

 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'RES','TND');fails:=fails||'enquiry saved before the next number was confirmed;';exception when others then if sqlerrm like 'NUMBERING_NOT_CONFIRMED%' then passes:=passes+1;else fails:=fails||'unconfirmed: '||sqlerrm||';';end if;end;
 if (select count(*) from opportunities where tenant_id=t)=3 and (select count(*) from project_numbers where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'a refused enquiry left a record or a number behind;';end if;
 -- Onboarding approval before the next number is confirmed: no enquiry, nothing half-saved; approving without an enquiry still works.
 j:=create_client_onboarding(t,'commission',c,'Pat Lee','','pat@acme.test',14); a:=(j->>'id')::uuid; tok:=j->>'token';
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 perform client_onboarding_submit(tok,good);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 select version into v from client_onboardings where id=a;
 begin perform approve_client_onboarding(t,a,v,jsonb_build_object('client_id',c,'create_opportunity',true,'sector','EDU','service','TND'),true);fails:=fails||'approval made an enquiry before the next number was confirmed;';exception when others then if sqlerrm like 'NUMBERING_NOT_CONFIRMED%' then passes:=passes+1;else fails:=fails||'approval unconfirmed: '||sqlerrm||';';end if;end;
 if (select status='submitted' and result_opportunity_id is null from client_onboardings where id=a) and (select count(*) from opportunities where tenant_id=t)=3 and (select count(*) from client_contacts where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'refused approval left something behind;';end if;
 j:=approve_client_onboarding(t,a,v,jsonb_build_object('client_id',c,'create_opportunity',false),true);
 if j->'opportunity_id'='null'::jsonb and j->'reference'='null'::jsonb and (select status='approved' from client_onboardings where id=a) and (select count(*) from opportunities where tenant_id=t)=3 and (select count(*) from project_numbers where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'approval without an enquiry: '||j::text||';';end if;
 perform confirm_next_project_number(t,560,true,(select version from project_numbering_settings where tenant_id=t));
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,null,'TND');fails:=fails||'enquiry saved without a sector;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'no sector: '||sqlerrm||';';end if;end;
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'RES','ZZZ');fails:=fails||'enquiry saved with an unknown service;';exception when others then if sqlerrm like 'NUMBERING_SERVICE%' then passes:=passes+1;else fails:=fails||'bad service: '||sqlerrm||';';end if;end;
 if (select count(*) from opportunities where tenant_id=t)=3 and (select next_number from project_numbering_settings where tenant_id=t)=560 then passes:=passes+1;else fails:=fails||'a refused enquiry used a number;';end if;
 r:=receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'RES','TND');
 if r->>'reference'='EQR-'||yy||'-0560-RES-TND' and (select reference from opportunities where id=(r->>'id')::uuid)=r->>'reference' then passes:=passes+1;else fails:=fails||'reference on receipt: '||r::text||';';end if;
 if (select count(*) from project_numbers where tenant_id=t and opportunity_id=(r->>'id')::uuid and number=560 and source='issued')=1 and (select next_number from project_numbering_settings where tenant_id=t)=561 then passes:=passes+1;else fails:=fails||'number not registered against the enquiry;';end if;
 if (select count(*) from opportunity_events where opportunity_id=(r->>'id')::uuid and action in('created','number'))=2 then passes:=passes+1;else fails:=fails||'history lacks receipt and number;';end if;
 r2:=receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'COM','PM');
 if r2=r and (select count(*) from opportunities where tenant_id=t)=4 and (select count(*) from project_numbers where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'retry duplicated the enquiry or the number;';end if;
 r2:=receive_enquiry(t,jsonb_build_object('client_id',c,'title','Wharf review'),q2,'COM','PM');
 if r2->>'reference'='EQR-'||yy||'-0561-COM-PM' and r2->>'id'<>r->>'id' then passes:=passes+1;else fails:=fails||'second enquiry: '||r2::text||';';end if;
 -- Unsuccessful work keeps its number and the number is never reused.
 perform set_opportunity_stage(t,(r2->>'id')::uuid,'lost','Price',(select version from opportunities where id=(r2->>'id')::uuid));
 r3:=receive_enquiry(t,jsonb_build_object('client_id',c,'title','Canal audit'),q3,'INF','AUD');
 if (select reference from opportunities where id=(r2->>'id')::uuid)='EQR-'||yy||'-0561-COM-PM' and r3->>'reference'='EQR-'||yy||'-0562-INF-AUD' then passes:=passes+1;else fails:=fails||'lost enquiry lost its number or the number was reused;';end if;
 perform set_opportunity_stage(t,(r3->>'id')::uuid,'no_bid','Capacity',(select version from opportunities where id=(r3->>'id')::uuid));
 if (select reference from opportunities where id=(r3->>'id')::uuid)='EQR-'||yy||'-0562-INF-AUD' then passes:=passes+1;else fails:=fails||'no-bid enquiry lost its number;';end if;
 -- Conversion: the project takes exactly the enquiry's reference; no new number.
 p:=confirm_opportunity_appointment(t,(r->>'id')::uuid,(select version from opportunities where id=(r->>'id')::uuid),q4,'Dock programme',td+10,td+60,9000,120,true);
 if (select reference from projects where id=p)=r->>'reference' and (select reference from opportunities where id=(r->>'id')::uuid)=r->>'reference' and (select count(*) from project_numbers where tenant_id=t)=3 and (select next_number from project_numbering_settings where tenant_id=t)=563 then passes:=passes+1;else fails:=fails||'conversion changed the reference or used a number;';end if;
 -- ===== 0103: no unnumbered bypass, even for an Owner/Admin saving directly =====
 begin perform save_opportunity(t,jsonb_build_object('client_id',c,'title','Direct save'),q6); set constraints all immediate; fails:=fails||'direct save kept an unnumbered enquiry;';exception when others then if sqlerrm like 'OPP_REFERENCE%' then passes:=passes+1;else fails:=fails||'direct save: '||sqlerrm||';';end if;end;
 if (select count(*) from opportunities where tenant_id=t and request_id=q6)=0 and (select next_number from project_numbering_settings where tenant_id=t)=563 then passes:=passes+1;else fails:=fails||'refused direct save left a record or used a number;';end if;
 begin set constraints all immediate; set constraints all deferred; passes:=passes+1; exception when others then fails:=fails||'numbered enquiries fail the end-of-step check: '||sqlerrm||';';end;
 -- ===== Onboarding approval creates a numbered enquiry in the same step =====
 j:=create_client_onboarding(t,'commission',c,'Pat Lee','','pat@acme.test',14); b:=(j->>'id')::uuid; tok:=j->>'token';
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 perform client_onboarding_submit(tok,good);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 select version into v from client_onboardings where id=b;
 begin perform approve_client_onboarding(t,b,v,jsonb_build_object('client_id',c,'create_opportunity',true),true);fails:=fails||'approval made an enquiry without a sector and service;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'approval no codes: '||sqlerrm||';';end if;end;
 begin perform approve_client_onboarding(t,b,v,jsonb_build_object('client_id',c,'create_opportunity',true,'sector','EDU','service','ZZZ'),true);fails:=fails||'approval made an enquiry with an unknown service;';exception when others then if sqlerrm like 'NUMBERING_SERVICE%' then passes:=passes+1;else fails:=fails||'approval bad service: '||sqlerrm||';';end if;end;
 if (select status='submitted' from client_onboardings where id=b) and (select next_number from project_numbering_settings where tenant_id=t)=563 and (select count(*) from opportunities where tenant_id=t and request_id=b)=0 then passes:=passes+1;else fails:=fails||'refused approval used a number or left an enquiry;';end if;
 j:=approve_client_onboarding(t,b,v,jsonb_build_object('client_id',c,'create_opportunity',true,'sector','EDU','service','TND'),true);
 if j->>'reference'='EQR-'||yy||'-0563-EDU-TND' and (select reference from opportunities where id=(j->>'opportunity_id')::uuid)=j->>'reference' and (select count(*) from project_numbers where tenant_id=t and opportunity_id=(j->>'opportunity_id')::uuid and number=563)=1
   and (select next_number from project_numbering_settings where tenant_id=t)=564 and (select result_opportunity_id from client_onboardings where id=b)=(j->>'opportunity_id')::uuid then passes:=passes+1;else fails:=fails||'approval enquiry reference: '||j::text||';';end if;
 begin set constraints all immediate; set constraints all deferred; passes:=passes+1; exception when others then fails:=fails||'approved enquiry fails the end-of-step check: '||sqlerrm||';';end;
 select version into v from client_onboardings where id=b;
 begin perform approve_client_onboarding(t,b,v,jsonb_build_object('client_id',c,'create_opportunity',true,'sector','COM','service','PM'),true);fails:=fails||'second approval accepted;';exception when others then if sqlerrm like 'ONBOARD_DONE%' then passes:=passes+1;else fails:=fails||'second approval: '||sqlerrm||';';end if;end;
 if (select next_number from project_numbering_settings where tenant_id=t)=564 and (select count(*) from opportunities where tenant_id=t and request_id=b)=1 then passes:=passes+1;else fails:=fails||'repeat approval used a number or duplicated the enquiry;';end if;
 -- ===== Historic closed enquiries take a missing reference without being reopened =====
 begin perform reserve_opportunity_number(t,h2,'ZZZ','TND',1);fails:=fails||'closed enquiry numbered with an unknown sector;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'closed bad sector: '||sqlerrm||';';end if;end;
 ref:=reserve_opportunity_number(t,h1,'COM','ADV',1);
 if ref='EQR-'||yy||'-0564-COM-ADV' and (select stage='lost' and closed_on=td-30 and close_reason='Price' and reference=ref and project_id is null from opportunities where id=h1)
   and (select count(*) from opportunity_events where opportunity_id=h1 and action='number' and from_stage='lost' and to_stage='lost')=1 and (select count(*) from opportunity_events where opportunity_id=h1)=1 then passes:=passes+1;else fails:=fails||'lost enquiry reference: '||coalesce(ref,'none')||';';end if;
 if reserve_opportunity_number(t,h1,'RES','TND',1)=ref and (select next_number from project_numbering_settings where tenant_id=t)=565 then passes:=passes+1;else fails:=fails||'repeat on a numbered closed enquiry issued again;';end if;
 begin perform reserve_opportunity_number(t,h3,'COM','ADV',1);fails:=fails||'won enquiry took a number its project does not hold;';exception when others then if sqlerrm like 'NUMBERING_PROJECT_FIRST%' then passes:=passes+1;else fails:=fails||'won before project: '||sqlerrm||';';end if;end;
 perform register_historic_number(t,24,301,'RES','ADV','Legacy job','',gen_random_uuid(),pj,(select version from projects where id=pj));
 ref:=reserve_opportunity_number(t,h3,'COM','PM',1);
 if ref='EQR-24-0301-RES-ADV' and (select reference from projects where id=pj)=ref and (select stage='won' and project_id=pj and closed_on=td-10 and reference=ref from opportunities where id=h3)
   and (select count(*) from project_numbers where tenant_id=t and project_id=pj and opportunity_id=h3)=1 and (select next_number from project_numbering_settings where tenant_id=t)=565 then passes:=passes+1;else fails:=fails||'won enquiry did not take its project''s reference: '||coalesce(ref,'none')||';';end if;
 execute 'reset role';
 begin update opportunities set reference='EQR-99-9999-COM-PM' where id=h1;fails:=fails||'reference changed;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'reference change: '||sqlerrm||';';end if;end;
 begin update opportunities set reference=null where id=h1;fails:=fails||'reference removed;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'reference removal: '||sqlerrm||';';end if;end;
 perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform reserve_opportunity_number(t,h2,'COM','ADV',1);fails:=fails||'manager numbered a closed enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager closed: '||sqlerrm||';';end if;end;
 begin perform save_opportunity(t,jsonb_build_object('client_id',c,'title','Manager direct'),q6);fails:=fails||'manager saved an enquiry directly;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager direct: '||sqlerrm||';';end if;end;
 -- Who may log an enquiry.
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Manager try'),q5,'RES','TND');fails:=fails||'manager with commercial access logged an enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Employee try'),q5,'RES','TND');fails:=fails||'employee logged an enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Other owner try'),q5,'RES','TND');fails:=fails||'owner of another business logged an enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other owner: '||sqlerrm||';';end if;end;
 -- A business without the numbering standard keeps unnumbered enquiries.
 r3:=receive_enquiry(t2,jsonb_build_object('client_id',c2,'title','Plain enquiry'),q5);
 begin set constraints all immediate; set constraints all deferred; passes:=passes+1; exception when others then fails:=fails||'business without the standard refused an unnumbered enquiry: '||sqlerrm||';';end;
 if r3->>'reference' is null and (select count(*) from opportunities where tenant_id=t2)=1 and (select count(*) from project_numbers where tenant_id=t2)=0 then passes:=passes+1;else fails:=fails||'business without the standard: '||r3::text||';';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if (select reference is null and stage='no_bid' from opportunities where id=h2) then passes:=passes+1;else fails:=fails||'untouched closed enquiry changed;';end if;
 if (select count(*) from opportunities where tenant_id=t)=7 and (select count(*) from opportunities where tenant_id=t and request_id in(q5,q6))=0 then passes:=passes+1;else fails:=fails||'refused callers left records;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
