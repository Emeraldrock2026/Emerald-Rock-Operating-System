-- Onboarding started from an enquiry, and enquiries from standalone forms (migration 0112, PWR03).
-- Made-up fixtures only (exact ...da0x ids); the final RESULT exception, or any earlier failure, rolls everything back, helpers included.
-- Every change names an exact made-up record and business; counts are limited to the two made-up businesses; the run stops before its first write if a made-up id is already in use. Expect fails empty.
create function pg_temp.act(_u uuid) returns void language plpgsql as $$
begin execute 'reset role'; if _u is null then perform set_config('request.jwt.claims','',true); else perform set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true); execute 'set local role authenticated'; end if; end $$;
create function pg_temp.refused(_what text, _sql text, _like text) returns text language plpgsql as $$
begin execute _sql; return _what||': was allowed;'; exception when others then if sqlerrm like _like then return ''; else return _what||': '||sqlerrm||';'; end if; end $$;
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000da01'; t2 uuid:='00000000-0000-0000-0000-00000000da02';
 u uuid:='10000000-0000-0000-0000-00000000da01'; rc uuid:='10000000-0000-0000-0000-00000000da02'; o uuid:='10000000-0000-0000-0000-00000000da04';
 eu uuid:='20000000-0000-0000-0000-00000000da01'; c uuid:='30000000-0000-0000-0000-00000000da01'; c3 uuid:='30000000-0000-0000-0000-00000000da03'; q uuid:='50000000-0000-0000-0000-00000000da01';
 good jsonb:='{"entity":{"invoiced_name":"Example Structures Ltd","trading_name":"","company_number":"87654321","registered_address":"1 High St","trading_same":true,"vat_number":"GB 123456789","website":"https://example-structures.test"},"contacts":[{"roles":["primary","signer"],"name":"Pat Lee","role":"Director","email":"pat@example-structures.test","phone":"01"},{"roles":["accounts","invoice_approver"],"name":"Sam Roe","role":"AP","email":"ap@example-structures.test","phone":""}],"project":{"name":"Hawthorn Quay MSCP","scope_request":"Tender planning","description":"Car park","deliverables":"Programme","location":"York","postcode":"YO1","start_date":"2027-02-01","finish_date":"2027-03-01","tender_deadline":"2027-01-15"},"commercial":{"po_required":"pending","payment_terms_days":14},"declaration":{"name":"Pat Lee","role":"Director","accurate":true,"authorised":true,"privacy":true}}';
 j jsonb; res jsonb; tok text; a uuid; b uuid; d uuid; x text; passes int:=0; fails text:='';
 tq text:=quote_literal('00000000-0000-0000-0000-00000000da01'); qq text:=quote_literal('50000000-0000-0000-0000-00000000da01');
begin
 perform pg_temp.act(null);
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(u,rc,o)) or exists(select 1 from employees where id in(eu)) or exists(select 1 from clients where id in(c,c3)) or exists(select 1 from opportunities where id in(q)) then raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Walkthrough SQL acceptance','Wt SQL','WTA',true),(t2,'Walkthrough SQL other','Wt other','WTO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values(t,u,'owner@wta.test','owner_admin','active',true),(t,rc,'rmc@wta.test','resource_manager','active',true),(t2,o,'owner@wto.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eu,t,'Olive Owner',u);
 insert into clients(id,tenant_id,name,active) values(c,t,'Example Structures',true),(c3,t,'Another Client',true);
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage,owner_employee_id) values(q,t,gen_random_uuid(),c,'Hawthorn Quay MSCP','enquiry',eu);

 -- Who may start onboarding from an enquiry: directors of that business only.
 perform pg_temp.act(rc); x:=pg_temp.refused('manager starts','select create_enquiry_onboarding('||tq||','||qq||',''Pat Lee'','''',''pat@example-structures.test'',14)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(o);  x:=pg_temp.refused('other business starts','select create_enquiry_onboarding('||tq||','||qq||',''Pat Lee'','''',''pat@example-structures.test'',14)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 j:=create_enquiry_onboarding(t,q,'Pat Lee','','pat@example-structures.test',14); a:=(j->>'id')::uuid; tok:=j->>'token';
 if (select for_opportunity_id=q and client_id=c and kind='commission' and invitee_company='Example Structures' and status='invited' from client_onboardings where tenant_id=t and id=a) then passes:=passes+1; else fails:=fails||'form not tied to the enquiry and its client;'; end if;
 x:=pg_temp.refused('second live form for one enquiry','select create_enquiry_onboarding('||tq||','||qq||',''Pat Lee'','''',''pat@example-structures.test'',14)','ONBOARD_ENQUIRY_OPEN%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null); x:=client_onboarding_submit(tok,good); if x='submitted' then passes:=passes+1; else fails:=fails||'client submit: '||x||';'; end if;
 perform pg_temp.act(u);
 -- Approving links the form to the enquiry it was sent from. Asking for a new enquiry is ignored: none is created.
 res:=approve_client_onboarding(t,a,(select version from client_onboardings where tenant_id=t and id=a),'{"create_opportunity":true,"opportunity_title":"A second enquiry"}',true);
 if (res->>'linked')::boolean and res->>'opportunity_id'=q::text and (select count(*) from opportunities where tenant_id in(t,t2))=1 and (select onboarding_id=a from commissions where tenant_id=t and opportunity_id=q)
    and (select result_opportunity_id=q from client_onboardings where tenant_id=t and id=a) and (select count(*) from commission_events e where e.tenant_id=t and e.action='registration')=1 then passes:=passes+1; else fails:=fails||'approval did not link to the original enquiry: '||res::text||';'; end if;
 if (commission_state(t,q,null)->>'onboarding_id')=a::text then passes:=passes+1; else fails:=fails||'workflow does not show the linked form;'; end if;
 -- A retry cannot approve twice, and a new form cannot be started for an enquiry that has its approved form.
 x:=pg_temp.refused('approve again','select approve_client_onboarding('||tq||','||quote_literal(a)||',2,''{"create_opportunity":true}'',true)','ONBOARD_DONE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('another form for the same enquiry','select create_enquiry_onboarding('||tq||','||qq||',''Pat Lee'','''',''pat@example-structures.test'',14)','ONBOARD_ENQUIRY: this enquiry already has%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select count(*) from opportunities where tenant_id in(t,t2))=1 and (select count(*) from commissions where tenant_id in(t,t2))=1 then passes:=passes+1; else fails:=fails||'a retry created a second enquiry or workflow;'; end if;
 -- A standalone form for a client that already has an open enquiry: no second enquiry unless the reviewer says it is new work.
 j:=create_client_onboarding(t,'commission',c,'Pat Lee','','pat@example-structures.test',14); b:=(j->>'id')::uuid;
 perform pg_temp.act(null); x:=client_onboarding_submit(j->>'token',good); perform pg_temp.act(u);
 x:=pg_temp.refused('second enquiry by default','select approve_client_onboarding('||tq||','||quote_literal(b)||','||(select version from client_onboardings where tenant_id=t and id=b)||',''{"create_opportunity":true,"opportunity_title":"Hawthorn Quay MSCP"}'',true)','ONBOARD_ENQUIRY_EXISTS%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('link to an enquiry that has its form','select approve_client_onboarding('||tq||','||quote_literal(b)||','||(select version from client_onboardings where tenant_id=t and id=b)||','||quote_literal(jsonb_build_object('link_opportunity_id',q)::text)||',true)','ONBOARD_ENQUIRY: that enquiry already has%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 res:=approve_client_onboarding(t,b,(select version from client_onboardings where tenant_id=t and id=b),'{"create_opportunity":true,"opportunity_title":"Hawthorn Quay phase 2","accept_duplicate_enquiry":true}',true);
 if not (res->>'linked')::boolean and res->>'opportunity_id' is not null and res->>'opportunity_id'<>q::text and (select count(*) from opportunities where tenant_id in(t,t2))=2 then passes:=passes+1; else fails:=fails||'valid new work was blocked: '||res::text||';'; end if;
 -- A form for another client cannot be linked to this client's enquiry.
 j:=create_client_onboarding(t,'commission',c3,'Lee Park','','lee@another.test',14); d:=(j->>'id')::uuid;
 perform pg_temp.act(null); x:=client_onboarding_submit(j->>'token',good); perform pg_temp.act(u);
 x:=pg_temp.refused('link across clients','select approve_client_onboarding('||tq||','||quote_literal(d)||','||(select version from client_onboardings where tenant_id=t and id=d)||','||quote_literal(jsonb_build_object('link_opportunity_id',res->>'opportunity_id')::text)||',true)','ONBOARD_ENQUIRY: that enquiry belongs%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(o);
 if (select count(*) from client_onboardings where tenant_id in(t,t2))+(select count(*) from opportunities where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'other business read rows;'; end if;
 perform pg_temp.act(null);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
