-- Reference on receipt (migration 0102): a new enquiry takes its official number in the same step, keeps it when lost
-- and through conversion, retries never duplicate, and only Owner/Admins with pipeline access may use it.
-- Isolated fixtures only (two made-up businesses, exact ...d601 ids); the final RESULT exception rolls everything back.
-- Run through the privileged database query tool. Expect fails empty.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d601'; t2 uuid:='00000000-0000-0000-0000-00000000d602';
 u uuid:='10000000-0000-0000-0000-00000000d601'; rc uuid:='10000000-0000-0000-0000-00000000d602'; w uuid:='10000000-0000-0000-0000-00000000d603'; o uuid:='10000000-0000-0000-0000-00000000d604';
 c uuid:='30000000-0000-0000-0000-00000000d601'; c2 uuid:='30000000-0000-0000-0000-00000000d602';
 q1 uuid:='40000000-0000-0000-0000-00000000d601'; q2 uuid:='40000000-0000-0000-0000-00000000d602'; q3 uuid:='40000000-0000-0000-0000-00000000d603'; q4 uuid:='40000000-0000-0000-0000-00000000d604'; q5 uuid:='40000000-0000-0000-0000-00000000d605';
 r jsonb; r2 jsonb; r3 jsonb; p uuid; yy text:=to_char((now() at time zone 'Europe/London')::date,'YY'); td date:=(now() at time zone 'Europe/London')::date;
 passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Enquiry ref SQL acceptance','Enq SQL','EQR',true),(t2,'Enquiry ref SQL other','Enq other','EQO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@eqr.test','owner_admin','active',true),(t,rc,'rmc@eqr.test','resource_manager','active',true),(t,w,'emp@eqr.test','employee','active',false),(t2,o,'owner@eqo.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true),(c2,t2,'Other Client',true);
 insert into project_numbering_settings(tenant_id,reserved_through) values(t,559);

 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'RES','TND');fails:=fails||'enquiry saved before the next number was confirmed;';exception when others then if sqlerrm like 'NUMBERING_NOT_CONFIRMED%' then passes:=passes+1;else fails:=fails||'unconfirmed: '||sqlerrm||';';end if;end;
 if (select count(*) from opportunities where tenant_id=t)=0 and (select count(*) from project_numbers where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'a refused enquiry left a record or a number behind;';end if;
 perform confirm_next_project_number(t,560,true,(select version from project_numbering_settings where tenant_id=t));
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,null,'TND');fails:=fails||'enquiry saved without a sector;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'no sector: '||sqlerrm||';';end if;end;
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'RES','ZZZ');fails:=fails||'enquiry saved with an unknown service;';exception when others then if sqlerrm like 'NUMBERING_SERVICE%' then passes:=passes+1;else fails:=fails||'bad service: '||sqlerrm||';';end if;end;
 if (select count(*) from opportunities where tenant_id=t)=0 and (select next_number from project_numbering_settings where tenant_id=t)=560 then passes:=passes+1;else fails:=fails||'a refused enquiry used a number;';end if;
 r:=receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'RES','TND');
 if r->>'reference'='EQR-'||yy||'-0560-RES-TND' and (select reference from opportunities where id=(r->>'id')::uuid)=r->>'reference' then passes:=passes+1;else fails:=fails||'reference on receipt: '||r::text||';';end if;
 if (select count(*) from project_numbers where tenant_id=t and opportunity_id=(r->>'id')::uuid and number=560 and source='issued')=1 and (select next_number from project_numbering_settings where tenant_id=t)=561 then passes:=passes+1;else fails:=fails||'number not registered against the enquiry;';end if;
 if (select count(*) from opportunity_events where opportunity_id=(r->>'id')::uuid and action in('created','number'))=2 then passes:=passes+1;else fails:=fails||'history lacks receipt and number;';end if;
 r2:=receive_enquiry(t,jsonb_build_object('client_id',c,'title','Dock tender'),q1,'COM','PM');
 if r2=r and (select count(*) from opportunities where tenant_id=t)=1 and (select count(*) from project_numbers where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'retry duplicated the enquiry or the number;';end if;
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
 -- Who may log an enquiry.
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Manager try'),q5,'RES','TND');fails:=fails||'manager with commercial access logged an enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Employee try'),q5,'RES','TND');fails:=fails||'employee logged an enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform receive_enquiry(t,jsonb_build_object('client_id',c,'title','Other owner try'),q5,'RES','TND');fails:=fails||'owner of another business logged an enquiry;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other owner: '||sqlerrm||';';end if;end;
 -- A business without the numbering standard keeps unnumbered enquiries.
 r3:=receive_enquiry(t2,jsonb_build_object('client_id',c2,'title','Plain enquiry'),q5);
 if r3->>'reference' is null and (select count(*) from opportunities where tenant_id=t2)=1 and (select count(*) from project_numbers where tenant_id=t2)=0 then passes:=passes+1;else fails:=fails||'business without the standard: '||r3::text||';';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if (select count(*) from opportunities where tenant_id=t)=3 and (select count(*) from opportunities where tenant_id=t and request_id=q5)=0 then passes:=passes+1;else fails:=fails||'refused callers left records;';end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
