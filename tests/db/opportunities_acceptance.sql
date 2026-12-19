-- Business development: opportunities, stage history, client activity, follow-ups and conversion to a project.
-- Isolated fixtures only; the final RESULT exception rolls everything back. Run through the privileged database query tool.
-- Last run 19/12/2026: RESULT passes=124 fails= (empty).
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000b301'; t2 uuid:='00000000-0000-0000-0000-00000000b302';
 u uuid:='10000000-0000-0000-0000-00000000b301'; rc uuid:='10000000-0000-0000-0000-00000000b302'; rn uuid:='10000000-0000-0000-0000-00000000b303';
 w uuid:='10000000-0000-0000-0000-00000000b304'; su uuid:='10000000-0000-0000-0000-00000000b305'; o uuid:='10000000-0000-0000-0000-00000000b306';
 eo uuid:='20000000-0000-0000-0000-00000000b301'; ei uuid:='20000000-0000-0000-0000-00000000b302'; e2 uuid:='20000000-0000-0000-0000-00000000b303';
 c uuid:='30000000-0000-0000-0000-00000000b301'; ci uuid:='30000000-0000-0000-0000-00000000b302'; c3 uuid:='30000000-0000-0000-0000-00000000b303'; c2 uuid:='30000000-0000-0000-0000-00000000b304';
 k uuid:='50000000-0000-0000-0000-00000000b301'; k3 uuid:='50000000-0000-0000-0000-00000000b302'; k2 uuid:='50000000-0000-0000-0000-00000000b303';
 td date:=(now() at time zone 'Europe/London')::date;
 r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); r3 uuid:=gen_random_uuid(); ra uuid:=gen_random_uuid(); rw uuid:=gen_random_uuid();
 o1 uuid; o2 uuid; o3 uuid; a1 uuid; p1 uuid; ver int; n int; base jsonb; rec record; who uuid; q text;
 passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'BD SQL acceptance','BD SQL','BDQ',true),(t2,'BD SQL other','BD other','BDO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@bdq.test','owner_admin','active',true),(t,rc,'rmc@bdq.test','resource_manager','active',true),(t,rn,'rm@bdq.test','resource_manager','active',false),
  (t,w,'emp@bdq.test','employee','active',false),(t,su,'gone@bdq.test','owner_admin','suspended',true),(t2,o,'owner@bdo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id,active) values(eo,t,'BD Owner',u,true),(ei,t,'Left Person',null,false),(e2,t2,'Other Person',o,true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true),(ci,t,'Dormant Ltd',false),(c3,t,'Third Client',true),(c2,t2,'Other Client',true);
 insert into client_contacts(id,tenant_id,client_id,name) values(k,t,c,'Pat Contact'),(k3,t,c3,'Sam Third'),(k2,t2,c2,'Other Contact');
 base:=jsonb_build_object('client_id',c,'contact_id',k,'owner_employee_id',eo,'title','Station programme review','scope','Tender programme','submission_deadline',td+10,
  'decision_date',td+30,'delivery_start',td+40,'delivery_end',td+100,'fee',12000.50,'estimated_hours',150,'win_probability',40,'next_action','Send fee letter','next_action_date',td+2);
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 execute 'set local role authenticated';

 -- ===== Creating and validating =====
 o1:=save_opportunity(t,base,r1);
 if save_opportunity(t,base,r1)=o1 and (select count(*) from opportunities where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'repeat request made a second opportunity;';end if;
 if (select stage||'|'||fee||'|'||win_probability||'|'||version from opportunities where id=o1)='enquiry|12000.50|40|1' then passes:=passes+1;else fails:=fails||'saved values;';end if;
 if (select count(*) from opportunity_events where opportunity_id=o1 and action='created' and to_stage='enquiry' and changed_by=u)=1 then passes:=passes+1;else fails:=fails||'created event;';end if;
 for rec in select * from (values
   ('other business client',jsonb_build_object('client_id',c2,'contact_id',null),'OPP_CLIENT'),('inactive client',jsonb_build_object('client_id',ci,'contact_id',null),'OPP_CLIENT'),
   ('no client',jsonb_build_object('client_id',null),'OPP_CLIENT'),('contact of another client',jsonb_build_object('contact_id',k3),'OPP_CONTACT'),
   ('other business contact',jsonb_build_object('contact_id',k2),'OPP_CONTACT'),('inactive person',jsonb_build_object('owner_employee_id',ei),'OPP_OWNER'),
   ('other business person',jsonb_build_object('owner_employee_id',e2),'OPP_OWNER'),('empty title',jsonb_build_object('title','  '),'OPP_TEXT'),
   ('negative fee',jsonb_build_object('fee',-1),'OPP_AMOUNT'),('fee to 3 places',jsonb_build_object('fee',10.005),'OPP_AMOUNT'),('negative hours',jsonb_build_object('estimated_hours',-2),'OPP_HOURS'),
   ('probability 101',jsonb_build_object('win_probability',101),'OPP_PROBABILITY'),('probability 50.5',jsonb_build_object('win_probability',50.5),'OPP_PROBABILITY'),
   ('bad date',jsonb_build_object('decision_date','31/02/2027'),'OPP_INPUT'),('bad client id',jsonb_build_object('client_id','abc'),'OPP_INPUT'),
   ('delivery ends before start',jsonb_build_object('delivery_end',td+1),'OPP_DATES'),('starting as won',jsonb_build_object('stage','won'),'OPP_STAGE'),('starting as lost',jsonb_build_object('stage','lost'),'OPP_STAGE')
  ) v(label,patch,code) loop
  begin perform save_opportunity(t,base||rec.patch,gen_random_uuid());fails:=fails||rec.label||' accepted;';
  exception when others then if sqlerrm like rec.code||'%' then passes:=passes+1;else fails:=fails||rec.label||': '||sqlerrm||';';end if;end;
 end loop;
 begin perform save_opportunity(t,base,null);fails:=fails||'no request id accepted;';exception when others then if sqlerrm like 'OPP_REQUEST%' then passes:=passes+1;else fails:=fails||'no request id: '||sqlerrm||';';end if;end;
 if (select count(*) from opportunities where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'refused opportunities left rows;';end if;
 -- missing inputs stay empty, never zero
 o2:=save_opportunity(t,jsonb_build_object('client_id',c,'title','Unpriced enquiry','stage','qualified'),r2);
 if (select fee is null and estimated_hours is null and win_probability is null and stage='qualified' from opportunities where id=o2) then passes:=passes+1;else fails:=fails||'missing inputs not kept empty;';end if;

 -- ===== Editing with a version guard =====
 perform save_opportunity(t,base||jsonb_build_object('fee',15000,'stage','lost'),null,o1,1);
 if (select fee=15000 and version=2 and stage='enquiry' from opportunities where id=o1) then passes:=passes+1;else fails:=fails||'edit;';end if;
 begin perform save_opportunity(t,base,null,o1,1);fails:=fails||'stale edit accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale edit: '||sqlerrm||';';end if;end;
 begin perform save_opportunity(t,base,null,gen_random_uuid(),1);fails:=fails||'unknown edit accepted;';exception when others then if sqlerrm like 'OPP_NOT_FOUND%' then passes:=passes+1;else fails:=fails||'unknown edit: '||sqlerrm||';';end if;end;

 -- ===== Stages and history =====
 ver:=set_opportunity_stage(t,o1,'pricing','',2);
 if ver=3 and (select count(*) from opportunity_events where opportunity_id=o1 and action='stage' and from_stage='enquiry' and to_stage='pricing')=1 then passes:=passes+1;else fails:=fails||'stage change;';end if;
 for rec in select * from (values ('won without appointment','won','',3,'OPP_WON_NEEDS_APPOINTMENT'),('lost without reason','lost',' ',3,'OPP_REASON'),('no bid without reason','no_bid','',3,'OPP_REASON'),
   ('same stage','pricing','',3,'OPP_STAGE'),('unknown stage','maybe','',3,'OPP_STAGE'),('stale stage','submitted','',2,'STALE_RECORD')) v(label,stage,reason,ver,code) loop
  begin perform set_opportunity_stage(t,o1,rec.stage,rec.reason,rec.ver);fails:=fails||rec.label||' accepted;';
  exception when others then if sqlerrm like rec.code||'%' then passes:=passes+1;else fails:=fails||rec.label||': '||sqlerrm||';';end if;end;
 end loop;
 ver:=set_opportunity_stage(t,o2,'lost','Client chose another consultant',1);
 if (select stage='lost' and close_reason='Client chose another consultant' and closed_on=td from opportunities where id=o2) then passes:=passes+1;else fails:=fails||'loss reason;';end if;
 begin perform save_opportunity(t,jsonb_build_object('client_id',c,'title','x'),null,o2,ver);fails:=fails||'closed edit accepted;';exception when others then if sqlerrm like 'OPP_CLOSED%' then passes:=passes+1;else fails:=fails||'closed edit: '||sqlerrm||';';end if;end;
 begin perform confirm_opportunity_appointment(t,o2,ver,gen_random_uuid(),'P',td,td+5,100,10,true);fails:=fails||'lost converted;';exception when others then if sqlerrm like 'OPP_CLOSED%' then passes:=passes+1;else fails:=fails||'lost converted: '||sqlerrm||';';end if;end;
 ver:=set_opportunity_stage(t,o2,'negotiation','Client came back',ver);
 if (select stage='negotiation' and close_reason='' and closed_on is null from opportunities where id=o2) and (select count(*) from opportunity_events where opportunity_id=o2)=3 then passes:=passes+1;else fails:=fails||'reopen keeps history;';end if;

 -- ===== Client activity and follow-ups =====
 a1:=log_client_activity(t,c,'call',td-1,'Discussed tender dates',ra,o1,k,td+3,'Send programme',eo);
 if log_client_activity(t,c,'call',td-1,'Discussed tender dates',ra,o1,k,td+3,'Send programme',eo)=a1 and (select count(*) from client_activities where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'repeat activity doubled;';end if;
 for rec in select * from (values
   ('future activity',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid())',t,c,td+1),'ACT_DATE'),
   ('other business client',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid())',t,c2,td),'OPP_CLIENT'),
   ('unknown kind',format('select log_client_activity(%L,%L,''email'',%L,''x'',gen_random_uuid())',t,c,td),'ACT_KIND'),
   ('empty summary',format('select log_client_activity(%L,%L,''note'',%L,'' '',gen_random_uuid())',t,c,td),'ACT_TEXT'),
   ('opportunity of another client',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid(),%L)',t,c3,td,o1),'ACT_OPPORTUNITY'),
   ('contact of another client',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid(),null,%L)',t,c,td,k3),'OPP_CONTACT'),
   ('follow-up without date',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid(),null,null,null,''Ring back'')',t,c,td),'ACT_FOLLOW_UP'),
   ('follow-up without action',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid(),null,null,%L,'''')',t,c,td,td+1),'ACT_FOLLOW_UP'),
   ('follow-up for someone who left',format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid(),null,null,%L,''Ring'',%L)',t,c,td,td+1,ei),'OPP_OWNER'),
   ('direct insert opportunity',format('insert into opportunities(tenant_id,request_id,client_id,title) values(%L,gen_random_uuid(),%L,''x'')',t,c),'permission denied'),
   ('direct update opportunity',format('update opportunities set fee=1 where id=%L',o1),'permission denied'),
   ('direct delete opportunity',format('delete from opportunities where id=%L',o1),'permission denied'),
   ('direct insert history',format('insert into opportunity_events(tenant_id,opportunity_id,action,to_stage) values(%L,%L,''won'',''won'')',t,o1),'permission denied'),
   ('direct update activity',format('update client_activities set summary=''y'' where id=%L',a1),'permission denied'),
   ('direct delete activity',format('delete from client_activities where id=%L',a1),'permission denied')
  ) v(label,sql,code) loop
  begin execute rec.sql;fails:=fails||rec.label||' accepted;';
  exception when others then if sqlerrm like rec.code||'%' then passes:=passes+1;else fails:=fails||rec.label||': '||sqlerrm||';';end if;end;
 end loop;
 begin perform complete_client_follow_up(t,a1,9);fails:=fails||'stale follow-up accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale follow-up: '||sqlerrm||';';end if;end;
 ver:=complete_client_follow_up(t,a1,1);
 if ver=2 and (select follow_up_done_by=u from client_activities where id=a1) then passes:=passes+1;else fails:=fails||'complete follow-up;';end if;
 begin perform complete_client_follow_up(t,a1,2);fails:=fails||'follow-up completed twice;';exception when others then if sqlerrm like 'ACT_FOLLOW_UP_DONE%' then passes:=passes+1;else fails:=fails||'twice: '||sqlerrm||';';end if;end;

 -- ===== Confirmed appointment: Won plus one linked project, atomically =====
 for rec in select * from (values ('not confirmed',3,'Job',td,td+90,9000::numeric,120::numeric,false,'OPP_CONFIRM'),('fee 0',3,'Job',td,td+90,0,120,true,'OPP_AMOUNT'),('no fee',3,'Job',td,td+90,null,120,true,'OPP_AMOUNT'),
   ('no hours',3,'Job',td,td+90,9000,null,true,'OPP_HOURS'),('hours 0',3,'Job',td,td+90,9000,0,true,'OPP_HOURS'),('no name',3,' ',td,td+90,9000,120,true,'OPP_TEXT'),
   ('finish before start',3,'Job',td,td-1,9000,120,true,'OPP_DATES'),('stale appointment',2,'Job',td,td+90,9000,120,true,'STALE_RECORD')) v(label,ver,name,s,f,fee,hrs,ok,code) loop
  begin perform confirm_opportunity_appointment(t,o1,rec.ver,gen_random_uuid(),rec.name,rec.s,rec.f,rec.fee,rec.hrs,rec.ok);fails:=fails||rec.label||' accepted;';
  exception when others then if sqlerrm like rec.code||'%' then passes:=passes+1;else fails:=fails||rec.label||': '||sqlerrm||';';end if;end;
 end loop;
 if (select count(*) from projects where tenant_id=t)=0 and (select stage from opportunities where id=o1)='pricing' then passes:=passes+1;else fails:=fails||'refused appointment left a project;';end if;
 p1:=confirm_opportunity_appointment(t,o1,3,rw,'Station programme review',td+40,td+100,9000,120,true);
 if (select status::text||'|'||client_id||'|'||(reference like 'BDQ-%')||'|'||coalesce(project_manager_id::text,'')||'|'||scope from projects where id=p1)='draft|'||c||'|true|'||eo||'|Tender programme' then passes:=passes+1;else fails:=fails||'project values;';end if;
 if (select agreed_fee=9000 and budget_hours=120 from project_commercials where project_id=p1) then passes:=passes+1;else fails:=fails||'project fee and hours;';end if;
 if (select stage='won' and project_id=p1 and final_fee=9000 and final_budget_hours=120 and fee=15000 and estimated_hours=150 and closed_on=td and version=4 from opportunities where id=o1) then passes:=passes+1;else fails:=fails||'won opportunity keeps estimates and links back;';end if;
 if (select count(*) from opportunity_events where opportunity_id=o1 and action='won' and from_stage='pricing' and details->>'project_id'=p1::text)=1 and (select count(*) from opportunity_events where opportunity_id=o1)=3 then passes:=passes+1;else fails:=fails||'won history;';end if;
 n:=0; if confirm_opportunity_appointment(t,o1,3,rw,'Station programme review',td+40,td+100,9000,120,true)=p1 then n:=1; end if;
 if n=1 and (select count(*) from projects where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'retry made a second project;';end if;
 begin perform confirm_opportunity_appointment(t,o1,4,gen_random_uuid(),'Again',td,td+5,100,10,true);fails:=fails||'second conversion accepted;';exception when others then if sqlerrm like 'OPP_ALREADY_WON%' then passes:=passes+1;else fails:=fails||'second conversion: '||sqlerrm||';';end if;end;
 begin perform set_opportunity_stage(t,o1,'lost','Changed mind',4);fails:=fails||'won moved stage;';exception when others then if sqlerrm like 'OPP_WON_FINAL%' then passes:=passes+1;else fails:=fails||'won moved: '||sqlerrm||';';end if;end;
 begin perform save_opportunity(t,base,null,o1,4);fails:=fails||'won edited;';exception when others then if sqlerrm like 'OPP_CLOSED%' then passes:=passes+1;else fails:=fails||'won edited: '||sqlerrm||';';end if;end;
 if (select count(*) from projects where tenant_id=t)=1 and (select count(*) from project_commercials where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'exactly one project;';end if;
 if (select count(*) from audit_log where tenant_id=t and record_table='projects' and record_id=p1::text)=1 and (select count(*) from audit_log where tenant_id=t and record_table='opportunities' and record_id=o1::text)>=3 then passes:=passes+1;else fails:=fails||'audit trail;';end if;
 -- prospective work stays out of plans, finance and cash
 if (select count(*) from allocations where tenant_id=t)+(select count(*) from issued_invoices where tenant_id=t)+(select count(*) from invoice_drafts where tenant_id=t)+(select count(*) from cash_outflows where tenant_id=t)=0
  then passes:=passes+1;else fails:=fails||'opportunity reached plans or cash;';end if;

 -- ===== Commercially granted manager: allowed =====
 execute 'reset role';perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true);execute 'set local role authenticated';
 o3:=save_opportunity(t,jsonb_build_object('client_id',c3,'title','Manager enquiry','fee',500),r3);
 if (select count(*) from opportunities where tenant_id=t)=3 and (select count(*) from client_activities where tenant_id=t)=1 and (select count(*) from opportunity_events where tenant_id=t)>=7 then passes:=passes+1;else fails:=fails||'commercial manager cannot read;';end if;

 -- ===== Inactive client at appointment: existing project rule refuses, nothing half-done =====
 execute 'reset role';perform set_config('request.jwt.claims','',true);
 update clients set active=false where id=c3;
 begin update opportunity_events set reason='x' where opportunity_id=o1;fails:=fails||'history edited;';exception when others then if sqlerrm like 'OPP_HISTORY_LOCKED%' then passes:=passes+1;else fails:=fails||'history edit: '||sqlerrm||';';end if;end;
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);execute 'set local role authenticated';
 begin perform confirm_opportunity_appointment(t,o3,1,gen_random_uuid(),'Job',td,td+5,500,10,true);fails:=fails||'inactive client converted;';exception when others then if sqlerrm like 'CLIENT_INACTIVE%' then passes:=passes+1;else fails:=fails||'inactive client: '||sqlerrm||';';end if;end;
 if (select stage='enquiry' and project_id is null from opportunities where id=o3) and (select count(*) from projects where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'failed conversion left changes;';end if;
 -- wrong business named for a real record
 begin perform set_opportunity_stage(t2,o1,'lost','x y z',4);fails:=fails||'cross-business stage accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'cross-business stage: '||sqlerrm||';';end if;end;

 -- ===== Everyone else: nothing readable, every action refused =====
 foreach who in array array[rn,w,su,o] loop
  execute 'reset role';perform set_config('request.jwt.claims',json_build_object('sub',who,'role','authenticated')::text,true);execute 'set local role authenticated';
  if (select count(*) from opportunities where tenant_id=t)+(select count(*) from opportunity_events where tenant_id=t)+(select count(*) from client_activities where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'rows visible to '||who||';';end if;
  foreach q in array array[
    format('select save_opportunity(%L,%L::jsonb,gen_random_uuid())',t,base),format('select save_opportunity(%L,%L::jsonb,null,%L,1)',t,base,o3),
    format('select set_opportunity_stage(%L,%L,''qualified'','''',1)',t,o3),format('select confirm_opportunity_appointment(%L,%L,1,gen_random_uuid(),''J'',%L,%L,10,10,true)',t,o3,td,td+1),
    format('select confirm_opportunity_appointment(%L,%L,3,%L,''J'',%L,%L,10,10,true)',t,o1,rw,td,td+1),
    format('select log_client_activity(%L,%L,''note'',%L,''x'',gen_random_uuid())',t,c,td),format('select complete_client_follow_up(%L,%L,2)',t,a1)] loop
   begin execute q;fails:=fails||'allowed for '||who||': '||q||';';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||who||': '||sqlerrm||';';end if;end;
  end loop;
 end loop;
 -- the other business's owner, in their own business, cannot reach this business's records
 begin perform save_opportunity(t2,jsonb_build_object('client_id',c,'title','x'),gen_random_uuid());fails:=fails||'cross-business client accepted;';exception when others then if sqlerrm like 'OPP_CLIENT%' then passes:=passes+1;else fails:=fails||'cross client: '||sqlerrm||';';end if;end;
 begin perform set_opportunity_stage(t2,o3,'qualified','',1);fails:=fails||'cross-business record reached;';exception when others then if sqlerrm like 'OPP_NOT_FOUND%' then passes:=passes+1;else fails:=fails||'cross record: '||sqlerrm||';';end if;end;
 begin perform log_client_activity(t2,c2,'note',td,'x',gen_random_uuid(),o3);fails:=fails||'cross-business opportunity linked;';exception when others then if sqlerrm like 'ACT_OPPORTUNITY%' then passes:=passes+1;else fails:=fails||'cross link: '||sqlerrm||';';end if;end;
 -- signed out
 execute 'reset role';perform set_config('request.jwt.claims','',true);execute 'set local role anon';
 foreach q in array array['select count(*) from opportunities','select count(*) from client_activities','select count(*) from opportunity_events',format('select save_opportunity(%L,%L::jsonb,gen_random_uuid())',t,base),format('select bd_access(%L)',t)] loop
  begin execute q;fails:=fails||'signed-out allowed: '||q||';';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'signed out: '||sqlerrm||';';end if;end;
 end loop;

 -- ===== Module switches =====
 -- Commercial cannot stay on without Clients & Projects (module dependency guard), so one switch covers both.
 foreach q in array array['commercial'] loop
  execute 'reset role';perform set_config('request.jwt.claims','',true);
  update tenant_modules set enabled=false where tenant_id=t and module_id=q;
  perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);execute 'set local role authenticated';
  if (select count(*) from opportunities where tenant_id=t)+(select count(*) from client_activities where tenant_id=t)=0 and not bd_access(t) then passes:=passes+1;else fails:=fails||q||' off still readable;';end if;
  begin perform save_opportunity(t,base,gen_random_uuid());fails:=fails||q||' off still writable;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||q||' off: '||sqlerrm||';';end if;end;
  execute 'reset role';perform set_config('request.jwt.claims','',true);
  update tenant_modules set enabled=true where tenant_id=t and module_id=q;
 end loop;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
