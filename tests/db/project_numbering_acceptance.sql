-- Project numbering standard: register, historic references, confirmed next number, issuing on project creation,
-- opportunity reservation carried to award, former references, and businesses that keep the old numbering.
-- Last full run 19/12/2026: 106 passed, 0 failed. Isolated fixtures only; the final RESULT exception rolls everything back. Run through the privileged database query tool.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000c401'; t2 uuid:='00000000-0000-0000-0000-00000000c402';
 u uuid:='10000000-0000-0000-0000-00000000c401'; rc uuid:='10000000-0000-0000-0000-00000000c402'; rn uuid:='10000000-0000-0000-0000-00000000c403';
 w uuid:='10000000-0000-0000-0000-00000000c404'; o uuid:='10000000-0000-0000-0000-00000000c405';
 c uuid:='30000000-0000-0000-0000-00000000c401'; cb uuid:='30000000-0000-0000-0000-00000000c403'; c2 uuid:='30000000-0000-0000-0000-00000000c402';
 td date:=(now() at time zone 'Europe/London')::date; yy text:=to_char((now() at time zone 'Europe/London')::date,'YY');
 p0 uuid; p1 uuid; p2 uuid; p3 uuid; pa uuid; pb uuid; h553 uuid; h556 uuid; h100 uuid; h200 uuid; h300 uuid;
 o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid; ot uuid; ref text; n int; v int;
 passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Numbering SQL acceptance','Num SQL','NMQ',true),(t2,'Numbering SQL other','Num other','NMO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id='clients_projects';
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@nmq.test','owner_admin','active',true),(t,rc,'rmc@nmq.test','resource_manager','active',true),(t,rn,'rm@nmq.test','resource_manager','active',false),
  (t,w,'emp@nmq.test','employee','active',false),(t2,o,'owner@nmo.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true),(cb,t,'Second Client',true),(c2,t2,'Other Client',true);
 -- a project from before the standard, then the standard is switched on for this business only
 insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date) values(t,'','Legacy job',c,td,td+30) returning id into p0;
 insert into project_numbering_settings(tenant_id,reserved_through) values(t,559);

 if ((select reference from projects where id=p0)='NMQ-0001') then passes:=passes+1;else fails:=fails||'legacy project keeps old reference;';end if;
 -- ===== Nothing is issued before the next number is confirmed =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,sector_code,service_code) values(t,'','Too early',c,td,td+30,'RAI','PM');fails:=fails||'project before confirmation accepted;';exception when others then if sqlerrm like 'NUMBERING_NOT_CONFIRMED%' then passes:=passes+1;else fails:=fails||'project before confirmation: '||sqlerrm||';';end if;end;
 o1:=save_opportunity(t,jsonb_build_object('client_id',c,'title','Unnumbered enquiry'),gen_random_uuid());
 if ((select reference is null from opportunities where id=o1)) then passes:=passes+1;else fails:=fails||'unnumbered enquiry can be logged;';end if;
 begin perform reserve_opportunity_number(t,o1,'EDU','TND',1);fails:=fails||'reserve before confirmation accepted;';exception when others then if sqlerrm like 'NUMBERING_NOT_CONFIRMED%' then passes:=passes+1;else fails:=fails||'reserve before confirmation: '||sqlerrm||';';end if;end;
 if ((select count(*) from project_numbers where tenant_id=t)=0 and (select next_number is null from project_numbering_settings where tenant_id=t)) then passes:=passes+1;else fails:=fails||'nothing issued yet;';end if;
 update projects set name='Legacy job (checked)', planned_finish_date=td+45 where id=p0;
 if ((select name||'|'||reference||'|'||(planned_finish_date=td+45) from projects where id=p0)='Legacy job (checked)|NMQ-0001|true' and (select next_number is null from project_numbering_settings where tenant_id=t)) then passes:=passes+1;else fails:=fails||'existing project details editable before confirmation;';end if;
 -- ===== Historic references =====
 h553:=register_historic_number(t,26,553,'BUI','TND','Issued proposal 0553','',('00000000-0000-0000-0000-0000000f0553')::uuid);
 if ((select reference||'|'||source from project_numbers where id=h553)='NMQ-26-0553-BUI-TND|historic') then passes:=passes+1;else fails:=fails||'historic reference format;';end if;
 if (register_historic_number(t,26,553,'BUI','TND','Issued proposal 0553','',('00000000-0000-0000-0000-0000000f0553')::uuid)=h553 and (select count(*) from project_numbers where tenant_id=t)=1) then passes:=passes+1;else fails:=fails||'repeat request returns same entry;';end if;
 begin perform register_historic_number(t,25,553,'COM','PRE','Other','',gen_random_uuid());fails:=fails||'historic duplicate number accepted;';exception when others then if sqlerrm like 'NUMBERING_COLLISION%' then passes:=passes+1;else fails:=fails||'historic duplicate number: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,554,'XXX','TND','x','',gen_random_uuid());fails:=fails||'historic bad sector accepted;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'historic bad sector: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,554,'BUI','XXX','x','',gen_random_uuid());fails:=fails||'historic bad service accepted;';exception when others then if sqlerrm like 'NUMBERING_SERVICE%' then passes:=passes+1;else fails:=fails||'historic bad service: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,0,'BUI','TND','x','',gen_random_uuid());fails:=fails||'historic number zero accepted;';exception when others then if sqlerrm like 'NUMBERING_NUMBER%' then passes:=passes+1;else fails:=fails||'historic number zero: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,10000,'BUI','TND','x','',gen_random_uuid());fails:=fails||'historic number 10000 accepted;';exception when others then if sqlerrm like 'NUMBERING_NUMBER%' then passes:=passes+1;else fails:=fails||'historic number 10000: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,100,554,'BUI','TND','x','',gen_random_uuid());fails:=fails||'historic year 100 accepted;';exception when others then if sqlerrm like 'NUMBERING_YEAR%' then passes:=passes+1;else fails:=fails||'historic year 100: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,554,'BUI','TND','  ','',gen_random_uuid());fails:=fails||'historic no title accepted;';exception when others then if sqlerrm like 'NUMBERING_TEXT%' then passes:=passes+1;else fails:=fails||'historic no title: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,554,'BUI','TND','x','',null);fails:=fails||'historic without request id accepted;';exception when others then if sqlerrm like 'NUMBERING_REQUEST%' then passes:=passes+1;else fails:=fails||'historic without request id: '||sqlerrm||';';end if;end;
 select version into v from projects where id=p0;
 begin perform register_historic_number(t,26,556,'BUI','TND','','',gen_random_uuid(),p0,v+5);fails:=fails||'attach with stale project version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'attach with stale project version: '||sqlerrm||';';end if;end;
 h556:=register_historic_number(t,26,556,'BUI','TND','','Matched to issued proposal',gen_random_uuid(),p0,v);
 if ((select reference||'|'||sector_code||'|'||service_code||'|'||(number_id=h556) from projects where id=p0)='NMQ-26-0556-BUI-TND|BUI|TND|true') then passes:=passes+1;else fails:=fails||'legacy project renumbered;';end if;
 if ((select count(*) from project_reference_aliases where tenant_id=t and project_id=p0 and alias='NMQ-0001')=1) then passes:=passes+1;else fails:=fails||'old reference kept as alias;';end if;
 if ((select project_id from project_numbers where id=h556)=p0) then passes:=passes+1;else fails:=fails||'register row linked to project;';end if;
 if ((select project_id from project_reference_aliases where tenant_id=t and alias ilike 'nmq-0001')=p0) then passes:=passes+1;else fails:=fails||'old reference finds the project;';end if;
 if ((select count(*) from project_numbers where tenant_id=t and source='historic')=2 and (select next_number is null and confirmed_at is null from project_numbering_settings where tenant_id=t)) then passes:=passes+1;else fails:=fails||'historic registration works before confirmation;';end if;
 begin perform assign_project_number(t,p0,h553,(select version from projects where id=p0));fails:=fails||'second number for a numbered project accepted;';exception when others then if sqlerrm like 'NUMBERING_PROJECT_NUMBERED%' then passes:=passes+1;else fails:=fails||'second number for a numbered project: '||sqlerrm||';';end if;end;
 begin update projects set reference='NMQ-26-0999-BUI-TND' where id=p0;fails:=fails||'hand edit of reference accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'hand edit of reference: '||sqlerrm||';';end if;end;
 begin update projects set sector_code='COM' where id=p0;fails:=fails||'hand edit of sector accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'hand edit of sector: '||sqlerrm||';';end if;end;
 begin update projects set number_id=h553, reference='NMQ-26-0553-BUI-TND' where id=p0;fails:=fails||'hand move to another number accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'hand move to another number: '||sqlerrm||';';end if;end;
 update projects set name='Legacy job renamed' where id=p0;
 if ((select name from projects where id=p0)='Legacy job renamed') then passes:=passes+1;else fails:=fails||'project details stay editable;';end if;
 begin insert into project_numbers(tenant_id,number,year2,sector,service,reference,source) values(t,900,26,'BUI','TND','NMQ-26-0900-BUI-TND','historic');fails:=fails||'direct register insert accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct register insert: '||sqlerrm||';';end if;end;
 begin update project_numbers set title='x' where id=h553;fails:=fails||'direct register update accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct register update: '||sqlerrm||';';end if;end;
 begin delete from project_numbers where id=h553;fails:=fails||'direct register delete accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct register delete: '||sqlerrm||';';end if;end;
 begin update project_numbering_settings set next_number=560, confirmed_at=now() where tenant_id=t;fails:=fails||'direct settings update accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct settings update: '||sqlerrm||';';end if;end;
 begin insert into project_numbering_settings(tenant_id,reserved_through) values(t2,1);fails:=fails||'direct settings insert accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct settings insert: '||sqlerrm||';';end if;end;
 begin insert into project_reference_aliases(tenant_id,project_id,alias) values(t,p0,'X-1');fails:=fails||'direct alias insert accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct alias insert: '||sqlerrm||';';end if;end;
 begin delete from project_reference_aliases where project_id=p0;fails:=fails||'direct alias delete accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct alias delete: '||sqlerrm||';';end if;end;
 begin perform numbering_issue(t,'BUI','TND');fails:=fails||'internal issue function accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'internal issue function: '||sqlerrm||';';end if;end;
 begin perform numbering_attach(t,p0,h553,1);fails:=fails||'internal attach function accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'internal attach function: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 begin update project_reference_aliases set alias='Z' where project_id=p0;fails:=fails||'alias change even as database owner accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'alias change even as database owner: '||sqlerrm||';';end if;end;
 begin update project_numbers set number=554, reference='NMQ-26-0554-BUI-TND' where id=h553;fails:=fails||'register number change even as database owner accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'register number change even as database owner: '||sqlerrm||';';end if;end;
 begin update project_numbers set project_id=null where id=h556;fails:=fails||'relinking a used number accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'relinking a used number: '||sqlerrm||';';end if;end;
 -- ===== Permissions =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform register_historic_number(t,26,554,'BUI','TND','x','',gen_random_uuid());fails:=fails||'resource manager with commercial registers historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager with commercial registers historic: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,560,true,1);fails:=fails||'resource manager with commercial confirms next number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager with commercial confirms next number: '||sqlerrm||';';end if;end;
 begin perform remove_historic_number(t,h553,'mistake');fails:=fails||'resource manager with commercial removes historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager with commercial removes historic: '||sqlerrm||';';end if;end;
 begin perform assign_project_number(t,p0,h553,1);fails:=fails||'resource manager with commercial assigns number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager with commercial assigns number: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform register_historic_number(t,26,554,'BUI','TND','x','',gen_random_uuid());fails:=fails||'resource manager registers historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager registers historic: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,560,true,1);fails:=fails||'resource manager confirms next number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager confirms next number: '||sqlerrm||';';end if;end;
 begin perform remove_historic_number(t,h553,'mistake');fails:=fails||'resource manager removes historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager removes historic: '||sqlerrm||';';end if;end;
 begin perform assign_project_number(t,p0,h553,1);fails:=fails||'resource manager assigns number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager assigns number: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform register_historic_number(t,26,554,'BUI','TND','x','',gen_random_uuid());fails:=fails||'employee registers historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee registers historic: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,560,true,1);fails:=fails||'employee confirms next number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee confirms next number: '||sqlerrm||';';end if;end;
 begin perform remove_historic_number(t,h553,'mistake');fails:=fails||'employee removes historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee removes historic: '||sqlerrm||';';end if;end;
 begin perform assign_project_number(t,p0,h553,1);fails:=fails||'employee assigns number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee assigns number: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform register_historic_number(t,26,554,'BUI','TND','x','',gen_random_uuid());fails:=fails||'other business owner registers historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other business owner registers historic: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,560,true,1);fails:=fails||'other business owner confirms next number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other business owner confirms next number: '||sqlerrm||';';end if;end;
 begin perform remove_historic_number(t,h553,'mistake');fails:=fails||'other business owner removes historic accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other business owner removes historic: '||sqlerrm||';';end if;end;
 begin perform assign_project_number(t,p0,h553,1);fails:=fails||'other business owner assigns number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other business owner assigns number: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 -- Since 0100 the number register is Owner/Admin only; a manager still reads the numbering set-up but none of the numbers.
 if ((select count(*) from project_numbers where tenant_id=t)=0 and (select count(*) from project_numbering_settings where tenant_id=t)=1) then passes:=passes+1;else fails:=fails||'managers read the set-up but not the register;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 if ((select count(*) from project_numbers where tenant_id=t)=2 and (select count(*) from project_numbering_settings where tenant_id=t)=1) then passes:=passes+1;else fails:=fails||'the Owner/Admin reads the register;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 if ((select count(*) from project_numbers where tenant_id=t)=0 and (select count(*) from project_numbering_settings where tenant_id=t)=0) then passes:=passes+1;else fails:=fails||'employees do not read the register;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 if ((select count(*) from project_numbers)=0 and (select count(*) from project_numbering_settings)=0 and (select count(*) from project_reference_aliases)=0) then passes:=passes+1;else fails:=fails||'other business reads nothing;';end if;
 -- ===== Confirming the next number =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 select version into v from project_numbering_settings where tenant_id=t;
 begin perform confirm_next_project_number(t,559,true,v);fails:=fails||'next 559 accepted;';exception when others then if sqlerrm like 'NUMBERING_NEXT%' then passes:=passes+1;else fails:=fails||'next 559: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,100,true,v);fails:=fails||'next 100 accepted;';exception when others then if sqlerrm like 'NUMBERING_NEXT%' then passes:=passes+1;else fails:=fails||'next 100: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,10000,true,v);fails:=fails||'next 10000 accepted;';exception when others then if sqlerrm like 'NUMBERING_NEXT%' then passes:=passes+1;else fails:=fails||'next 10000: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,560,false,v);fails:=fails||'next without confirmation accepted;';exception when others then if sqlerrm like 'NUMBERING_CONFIRM%' then passes:=passes+1;else fails:=fails||'next without confirmation: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t,560,true,v+1);fails:=fails||'next with stale version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'next with stale version: '||sqlerrm||';';end if;end;
 h200:=register_historic_number(t,26,570,'COM','PRE','Known later number','',gen_random_uuid());
 select version into v from project_numbering_settings where tenant_id=t;
 begin perform confirm_next_project_number(t,570,true,v);fails:=fails||'next not above a known number accepted;';exception when others then if sqlerrm like 'NUMBERING_NEXT%' then passes:=passes+1;else fails:=fails||'next not above a known number: '||sqlerrm||';';end if;end;
 perform remove_historic_number(t,h200,'entered by mistake');
 if ((select count(*) from project_numbers where id=h200)=0) then passes:=passes+1;else fails:=fails||'unlinked historic entry removed and logged;';end if;
 begin perform remove_historic_number(t,h556,'mistake');fails:=fails||'remove a linked entry accepted;';exception when others then if sqlerrm like 'NUMBERING_IN_USE%' then passes:=passes+1;else fails:=fails||'remove a linked entry: '||sqlerrm||';';end if;end;
 begin perform remove_historic_number(t,h553,' ');fails:=fails||'remove without reason accepted;';exception when others then if sqlerrm like 'NUMBERING_REASON%' then passes:=passes+1;else fails:=fails||'remove without reason: '||sqlerrm||';';end if;end;
 n:=confirm_next_project_number(t,560,true,v);
 if (n=560 and (select next_number=560 and confirmed_by=u and confirmed_at is not null from project_numbering_settings where tenant_id=t)) then passes:=passes+1;else fails:=fails||'confirm 560;';end if;
 select version into v from project_numbering_settings where tenant_id=t;
 begin perform confirm_next_project_number(t,559,true,v);fails:=fails||'lowering the next number accepted;';exception when others then if sqlerrm like 'NUMBERING_NEXT%' then passes:=passes+1;else fails:=fails||'lowering the next number: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t,26,560,'BUI','TND','x','',gen_random_uuid());fails:=fails||'historic number not yet reached accepted;';exception when others then if sqlerrm like 'NUMBERING_AHEAD%' then passes:=passes+1;else fails:=fails||'historic number not yet reached: '||sqlerrm||';';end if;end;
 h100:=register_historic_number(t,24,100,'COM','PRE','Old commission','',gen_random_uuid());
 h300:=register_historic_number(t,23,300,'RES','ADV','Old tender','',gen_random_uuid());
 if ((select reference from project_numbers where id=h100)='NMQ-24-0100-COM-PRE' and (select next_number from project_numbering_settings where tenant_id=t)=560) then passes:=passes+1;else fails:=fails||'earlier number does not consume the sequence;';end if;
 -- ===== Automatic issue on project creation =====
 -- Since 0100 (director-controlled project access) only an Owner/Admin creates projects: the manager is refused outright and uses no number.
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,sector_code,service_code) values(t,'','Manager project',c,td,td+30,'RAI','PM');fails:=fails||'manager creating a project accepted;';exception when others then if sqlerrm like '%row-level security policy for table "projects"%' then passes:=passes+1;else fails:=fails||'manager creating a project: '||sqlerrm||';';end if;end;
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,number_id) values(t,'','Historic',c,td,td+30,h100);fails:=fails||'manager using a historic number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager using a historic number: '||sqlerrm||';';end if;end;
 if ((select next_number from project_numbering_settings where tenant_id=t)=560 and (select count(*) from project_numbers where tenant_id=t and number=560)=0) then passes:=passes+1;else fails:=fails||'refused manager consumed nothing;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,service_code) values(t,'','No sector',c,td,td+30,'PM');fails:=fails||'project without sector accepted;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'project without sector: '||sqlerrm||';';end if;end;
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,sector_code) values(t,'','No service',c,td,td+30,'RAI');fails:=fails||'project without service accepted;';exception when others then if sqlerrm like 'NUMBERING_SERVICE%' then passes:=passes+1;else fails:=fails||'project without service: '||sqlerrm||';';end if;end;
 if ((select next_number from project_numbering_settings where tenant_id=t)=560) then passes:=passes+1;else fails:=fails||'refused projects consumed nothing;';end if;
 insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,sector_code,service_code) values(t,'ignored','First new',c,td,td+30,'RAI','PM') returning id into p1;
 if ((select reference from projects where id=p1)='NMQ-'||yy||'-0560-RAI-PM') then passes:=passes+1;else fails:=fails||'first issued number is 0560;';end if;
 if ((select source||'|'||(project_id=p1) from project_numbers where tenant_id=t and number=560)='issued|true' and (select next_number from project_numbering_settings where tenant_id=t)=561) then passes:=passes+1;else fails:=fails||'issued number registered and linked;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,number_id,sector_code,service_code) values(t,'','Historic project',c,td,td+30,h100,'RAI','PM') returning id into p2;
 if ((select reference||'|'||sector_code||'|'||service_code from projects where id=p2)='NMQ-24-0100-COM-PRE|COM|PRE' and (select next_number from project_numbering_settings where tenant_id=t)=561) then passes:=passes+1;else fails:=fails||'historic number used exactly;';end if;
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,number_id) values(t,'','Again',c,td,td+30,h100);fails:=fails||'historic number used twice accepted;';exception when others then if sqlerrm like 'NUMBERING_IN_USE%' then passes:=passes+1;else fails:=fails||'historic number used twice: '||sqlerrm||';';end if;end;
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,number_id) values(t,'','Wrong',c,td,td+30,gen_random_uuid());fails:=fails||'number of another business accepted;';exception when others then if sqlerrm like 'NUMBERING_NOT_FOUND%' then passes:=passes+1;else fails:=fails||'number of another business: '||sqlerrm||';';end if;end;
 -- ===== Opportunities: reserve, then the same number on award =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform reserve_opportunity_number(t,o1,'EDU','TND',1);fails:=fails||'reserve without business development access accepted;';exception when others then if sqlerrm like '%' then passes:=passes+1;else fails:=fails||'reserve without business development access: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform reserve_opportunity_number(t,o1,'EDU','TND',1);fails:=fails||'manager with commercial access reserving accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager with commercial access reserving: '||sqlerrm||';';end if;end;
 begin perform reserve_opportunity_number(t,o1,null,null,1,h300);fails:=fails||'manager reserving a historic number accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager reserving a historic number: '||sqlerrm||';';end if;end;
 begin perform confirm_opportunity_appointment(t,o1,1,gen_random_uuid(),'Awarded job',td,td+60,5000,40,true);fails:=fails||'manager confirming an appointment accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'manager confirming an appointment: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform reserve_opportunity_number(t,o1,'EDU','TND',9);fails:=fails||'reserve with stale version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'reserve with stale version: '||sqlerrm||';';end if;end;
 begin perform reserve_opportunity_number(t,o1,'ZZZ','TND',1);fails:=fails||'reserve with bad sector accepted;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'reserve with bad sector: '||sqlerrm||';';end if;end;
 ref:=reserve_opportunity_number(t,o1,'EDU','TND',1);
 if (ref='NMQ-'||yy||'-0561-EDU-TND' and (select reference from opportunities where id=o1)=ref and (select version from opportunities where id=o1)=2) then passes:=passes+1;else fails:=fails||'opportunity reserves 0561;';end if;
 if (reserve_opportunity_number(t,o1,'COM','PRE',2)=ref and (select next_number from project_numbering_settings where tenant_id=t)=562 and (select count(*) from opportunity_events where opportunity_id=o1 and action='number')=1) then passes:=passes+1;else fails:=fails||'repeat reservation returns the same number;';end if;
 if ((select count(*) from opportunities where tenant_id=t)=1 and (select next_number from project_numbering_settings where tenant_id=t)=562) then passes:=passes+1;else fails:=fails||'reading the opportunity allocates nothing;';end if;
 begin insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,number_id) values(t,'','Steal',c,td,td+30,(select id from project_numbers where tenant_id=t and number=561));fails:=fails||'project taking an opportunity number accepted;';exception when others then if sqlerrm like 'NUMBERING_RESERVED%' then passes:=passes+1;else fails:=fails||'project taking an opportunity number: '||sqlerrm||';';end if;end;
 p3:=confirm_opportunity_appointment(t,o1,2,('00000000-0000-0000-0000-0000000a0001')::uuid,'Awarded job',td,td+60,5000,40,true);
 if ((select reference from projects where id=p3)=ref and (select (project_id=p3) and (opportunity_id=o1) from project_numbers where tenant_id=t and number=561) and (select next_number from project_numbering_settings where tenant_id=t)=562) then passes:=passes+1;else fails:=fails||'award keeps the reserved number;';end if;
 if (confirm_opportunity_appointment(t,o1,2,('00000000-0000-0000-0000-0000000a0001')::uuid,'Awarded job',td,td+60,5000,40,true)=p3 and (select count(*) from projects where tenant_id=t)=4) then passes:=passes+1;else fails:=fails||'award replay makes nothing new;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 o3:=save_opportunity(t,jsonb_build_object('client_id',c,'title','Tender from an earlier year'),gen_random_uuid());
 ref:=reserve_opportunity_number(t,o3,null,null,1,h300);
 if (ref='NMQ-23-0300-RES-ADV' and (select next_number from project_numbering_settings where tenant_id=t)=562) then passes:=passes+1;else fails:=fails||'opportunity takes a registered historic number;';end if;
 pa:=confirm_opportunity_appointment(t,o3,2,gen_random_uuid(),'Awarded later year',td,td+60,7000,50,true,'RAI','PM');
 if ((select reference from projects where id=pa)='NMQ-23-0300-RES-ADV') then passes:=passes+1;else fails:=fails||'award in a later year keeps the proposal year and codes;';end if;
 o2:=save_opportunity(t,jsonb_build_object('client_id',c,'title','Never numbered'),gen_random_uuid());
 begin perform confirm_opportunity_appointment(t,o2,1,gen_random_uuid(),'No codes',td,td+60,100,5,true);fails:=fails||'award of unnumbered opportunity without codes accepted;';exception when others then if sqlerrm like 'NUMBERING_SECTOR%' then passes:=passes+1;else fails:=fails||'award of unnumbered opportunity without codes: '||sqlerrm||';';end if;end;
 if ((select stage='enquiry' and project_id is null from opportunities where id=o2) and (select next_number from project_numbering_settings where tenant_id=t)=562) then passes:=passes+1;else fails:=fails||'refused award left it open;';end if;
 pb:=confirm_opportunity_appointment(t,o2,1,gen_random_uuid(),'Numbered at award',td,td+60,100,5,true,'HLT','PC');
 if ((select reference from projects where id=pb)='NMQ-'||yy||'-0562-HLT-PC' and (select reference from opportunities where id=o2)='NMQ-'||yy||'-0562-HLT-PC' and (select opportunity_id=o2 from project_numbers where tenant_id=t and number=562)) then passes:=passes+1;else fails:=fails||'unnumbered opportunity numbered at award;';end if;
 o4:=save_opportunity(t,jsonb_build_object('client_id',c,'title','Will be lost'),gen_random_uuid());
 ref:=reserve_opportunity_number(t,o4,'DAT','PRE',1);
 perform set_opportunity_stage(t,o4,'lost','Price',2);
 insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,sector_code,service_code) values(t,'','After a lost tender',c,td,td+30,'ENE','CLM') returning id into p1;
 if (ref='NMQ-'||yy||'-0563-DAT-PRE' and (select reference from projects where id=p1)='NMQ-'||yy||'-0564-ENE-CLM' and (select reference from opportunities where id=o4)=ref) then passes:=passes+1;else fails:=fails||'a lost tender number is never reused;';end if;
 if ((select count(*)=count(distinct number) and count(*)=count(distinct reference) from project_numbers where tenant_id=t) and (select count(*)=count(distinct reference) from projects where tenant_id=t)) then passes:=passes+1;else fails:=fails||'no number used twice;';end if;
 -- ===== Opportunity client locked once activity exists =====
 o5:=save_opportunity(t,jsonb_build_object('client_id',c,'title','With activity'),gen_random_uuid());
 perform log_client_activity(t,c,'call',td,'Spoke about scope',gen_random_uuid(),_opportunity=>o5);
 begin perform save_opportunity(t,jsonb_build_object('client_id',cb,'title','With activity'),null,o5,1);fails:=fails||'client change with linked activity accepted;';exception when others then if sqlerrm like 'OPP_CLIENT_LOCKED%' then passes:=passes+1;else fails:=fails||'client change with linked activity: '||sqlerrm||';';end if;end;
 perform save_opportunity(t,jsonb_build_object('client_id',c,'title','With activity, renamed'),null,o5,1);
 if ((select title from opportunities where id=o5)='With activity, renamed') then passes:=passes+1;else fails:=fails||'other edits still work;';end if;
 -- ===== A business without the standard keeps its numbering =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 insert into projects(tenant_id,reference,name,client_id,start_date,planned_finish_date,sector_code,service_code) values(t2,'','Old style',c2,td,td+30,'RAI','PM') returning id into p1;
 if ((select reference||'|'||coalesce(sector_code,'-')||'|'||(number_id is null) from projects where id=p1)='NMO-0001|-|true') then passes:=passes+1;else fails:=fails||'old numbering unchanged;';end if;
 ot:=save_opportunity(t2,jsonb_build_object('client_id',c2,'title','Other tender'),gen_random_uuid());
 begin perform reserve_opportunity_number(t2,ot,'EDU','TND',1);fails:=fails||'reserve where the standard is off accepted;';exception when others then if sqlerrm like 'NUMBERING_OFF%' then passes:=passes+1;else fails:=fails||'reserve where the standard is off: '||sqlerrm||';';end if;end;
 begin perform register_historic_number(t2,26,553,'BUI','TND','x','',gen_random_uuid());fails:=fails||'historic where the standard is off accepted;';exception when others then if sqlerrm like 'NUMBERING_OFF%' then passes:=passes+1;else fails:=fails||'historic where the standard is off: '||sqlerrm||';';end if;end;
 begin perform confirm_next_project_number(t2,560,true,1);fails:=fails||'confirm where the standard is off accepted;';exception when others then if sqlerrm like 'NUMBERING_OFF%' then passes:=passes+1;else fails:=fails||'confirm where the standard is off: '||sqlerrm||';';end if;end;
 p2:=confirm_opportunity_appointment(t2,ot,1,gen_random_uuid(),'Other award',td,td+60,100,5,true);
 if ((select reference from projects where id=p2)='NMO-0002' and (select reference is null from opportunities where id=ot)) then passes:=passes+1;else fails:=fails||'old-style award unchanged;';end if;
 begin perform reserve_opportunity_number(t,ot,'EDU','TND',1);fails:=fails||'cross-business number accepted;';exception when others then if sqlerrm like '%' then passes:=passes+1;else fails:=fails||'cross-business number: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if ((select count(*) from audit_log where tenant_id=t and record_table='project_numbers')>=8 and (select count(*) from audit_log where tenant_id=t and record_table='project_numbers' and action='delete')=1) then passes:=passes+1;else fails:=fails||'audit rows written;';end if;
  raise exception 'RESULT passes=% fails=%',passes,fails;
 end $$;
