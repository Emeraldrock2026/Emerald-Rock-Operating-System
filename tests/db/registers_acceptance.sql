-- RFIs, early warnings and programmes (untyped, as before the programme types): who may raise, respond, close and reopen; file needed to make a programme current;
-- same-module supersede; references; comments; another business; a module switched off for the project.
-- Rewritten 23/12/2026 to use made-up fixtures only (exact ...d9xx ids); the earlier file borrowed a demo project and added a login to a real business.
-- Scope (23/12/2026): every change and removal names an exact made-up record and its made-up business; the run stops before its first write if a made-up id is already in use.
-- One transaction: the final RESULT exception, or any earlier failure, rolls everything back, helpers included. Expect fails empty.
create function pg_temp.act(_u uuid) returns void language plpgsql as $$
begin execute 'reset role'; if _u is null then perform set_config('request.jwt.claims','',true); else perform set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true); execute 'set local role authenticated'; end if; end $$;
create function pg_temp.refused(_what text, _sql text, _like text) returns text language plpgsql as $$
begin execute _sql; return _what||': was allowed;'; exception when others then if sqlerrm like _like then return ''; else return _what||': '||sqlerrm||';'; end if; end $$;
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d901'; t2 uuid:='00000000-0000-0000-0000-00000000d902';
 u uuid:='10000000-0000-0000-0000-00000000d901'; mem uuid:='10000000-0000-0000-0000-00000000d902'; vw uuid:='10000000-0000-0000-0000-00000000d903'; o uuid:='10000000-0000-0000-0000-00000000d904';
 em uuid:='20000000-0000-0000-0000-00000000d902'; ev uuid:='20000000-0000-0000-0000-00000000d903';
 c uuid:='30000000-0000-0000-0000-00000000d901'; pj uuid:='60000000-0000-0000-0000-00000000d901'; f uuid:='80000000-0000-0000-0000-00000000d901';
 tq text:=quote_literal('00000000-0000-0000-0000-00000000d901'); pq text:=quote_literal('60000000-0000-0000-0000-00000000d901');
 rfi uuid; ew uuid; pa uuid; pb uuid; n int; x text; passes int:=0; fails text:='';
begin
 perform pg_temp.act(null);
 -- Stop before any write if a made-up id is already in use.
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(u,mem,vw,o)) or exists(select 1 from employees where id in(em,ev)) or exists(select 1 from clients where id in(c)) or exists(select 1 from projects where id in(pj)) or exists(select 1 from project_files where id in(f)) then raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Register SQL acceptance','Reg SQL','RGA',true),(t2,'Register SQL other','Reg other','RGO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','rfis','early_warnings','programmes','documents');
 insert into tenant_memberships(tenant_id,user_id,email,role,status) values(t,u,'owner@rga.test','owner_admin','active'),(t,mem,'mem@rga.test','employee','active'),(t,vw,'vw@rga.test','employee','active'),(t2,o,'owner@rgo.test','owner_admin','active');
 insert into employees(id,tenant_id,full_name,user_id) values(em,t,'Mem Planner',mem),(ev,t,'Vi Viewer',vw);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true);
 insert into projects(id,tenant_id,reference,name,client_id,status,start_date,planned_finish_date) values(pj,t,'RGA-0001','Register test project',c,'active',current_date,current_date+30);
 insert into project_modules(tenant_id,project_id,module_id) values(t,pj,'rfis'),(t,pj,'early_warnings'),(t,pj,'programmes');
 insert into project_team(tenant_id,project_id,employee_id,project_role) values(t,pj,em,'member'),(t,pj,ev,'viewer');
 insert into project_files(id,tenant_id,project_id,module_id,title,current_version) values(f,t,pj,'programmes','prog.pdf',1);

 -- A member raises an RFI and can respond, but not without a response, not to an unknown status, and cannot close.
 perform pg_temp.act(mem);
 insert into project_records(tenant_id,project_id,module_id,title,status) values(t,pj,'rfis','RFI test','open') returning id into rfi;
 if rfi is not null and (select reference from project_records where id=rfi) like 'RGA-0001-RFI-%' then passes:=passes+1; else fails:=fails||'member raises an RFI with a reference;'; end if;
 x:=pg_temp.refused('responded without a response','update project_records set status=''responded'' where id='||quote_literal(rfi)||' and tenant_id='||tq,'RESPONSE_REQUIRED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('unknown status','update project_records set status=''waiting'' where id='||quote_literal(rfi)||' and tenant_id='||tq,'BAD_STATUS%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 update project_records set status='responded', fields='{"response":"Use detail 4"}' where id=rfi and tenant_id=t;
 if (select status from project_records where id=rfi)='responded' then passes:=passes+1; else fails:=fails||'member responds;'; end if;
 insert into record_comments(tenant_id,record_id,body,author_id) values(t,rfi,'Noted',auth.uid());
 if (select count(*) from record_comments where record_id=rfi)=1 then passes:=passes+1; else fails:=fails||'member comments;'; end if;
 insert into project_records(tenant_id,project_id,module_id,title,status) values(t,pj,'early_warnings','EW test','draft') returning id into ew;
 if (select status from project_records where id=ew)='open' then passes:=passes+1; else fails:=fails||'early warning starts open: '||(select status from project_records where id=ew)||';'; end if;
 x:=pg_temp.refused('member closes an early warning','update project_records set status=''closed'' where id='||quote_literal(ew)||' and tenant_id='||tq,'ADMIN_ONLY_STATUS%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 insert into project_records(tenant_id,project_id,module_id,title,status,fields) values(t,pj,'programmes','Prog A','submitted',jsonb_build_object('file_id',f)) returning id into pa;
 x:=pg_temp.refused('member makes a programme current','update project_records set status=''current'' where id='||quote_literal(pa)||' and tenant_id='||tq,'ADMIN_ONLY_STATUS%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- A viewer cannot raise or comment.
 perform pg_temp.act(vw);
 x:=pg_temp.refused('viewer raises an RFI','insert into project_records(tenant_id,project_id,module_id,title) values('||tq||','||pq||',''rfis'',''V'')','%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('viewer comments','insert into record_comments(tenant_id,record_id,body,author_id) values('||tq||','||quote_literal(rfi)||',''x'',auth.uid())','%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select count(*) from project_records where project_id=pj)=3 then passes:=passes+1; else fails:=fails||'viewer reads the registers;'; end if;

 -- The project's admin (here the Owner/Admin) closes, reopens and makes programmes current; the earlier current programme is superseded.
 perform pg_temp.act(u);
 update project_records set status='closed' where id=rfi and tenant_id=t;
 if (select status='closed' and is_closed and completed_on is not null from project_records where id=rfi) then passes:=passes+1; else fails:=fails||'admin closes the RFI;'; end if;
 update project_records set status='closed' where id=ew and tenant_id=t;
 if (select completed_on is not null from project_records where id=ew) then passes:=passes+1; else fails:=fails||'early warning closed date;'; end if;
 update project_records set status='open' where id=ew and tenant_id=t;
 if (select completed_on is null and not is_closed from project_records where id=ew) then passes:=passes+1; else fails:=fails||'reopening clears the closed date;'; end if;
 x:=pg_temp.refused('current programme without a file','insert into project_records(tenant_id,project_id,module_id,title,status) values('||tq||','||pq||',''programmes'',''Prog none'',''current'')','PROGRAMME_FILE_REQUIRED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 update project_records set status='current' where id=pa and tenant_id=t;
 insert into project_records(tenant_id,project_id,module_id,title,status,fields) values(t,pj,'programmes','Prog B','current',jsonb_build_object('file_id',f)) returning id into pb;
 if (select status from project_records where id=pa)='superseded' and (select status from project_records where id=pb)='current' and (select reference from project_records where id=pb) like 'RGA-0001-PRG-000_' then passes:=passes+1; else fails:=fails||'programme supersede and reference;'; end if;
 if (select status from project_records where id=rfi)='closed' and (select status from project_records where id=ew)='open' then passes:=passes+1; else fails:=fails||'a programme change touched another register;'; end if;

 -- A member cannot reopen a closed RFI.
 perform pg_temp.act(mem);
 x:=pg_temp.refused('member reopens a closed RFI','update project_records set status=''open'' where id='||quote_literal(rfi)||' and tenant_id='||tq,'ADMIN_ONLY_STATUS%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- Another business sees nothing.
 perform pg_temp.act(o);
 if (select count(*) from project_records where project_id=pj)=0 and (select count(*) from record_comments where record_id=rfi)=0 then passes:=passes+1; else fails:=fails||'other business reads records;'; end if;

 -- RFIs switched off for this project: members see nothing, the admin keeps read-only history.
 perform pg_temp.act(null);
 delete from project_modules where tenant_id=t and project_id=pj and module_id='rfis';
 perform pg_temp.act(mem);
 if (select count(*) from project_records where id=rfi)=0 and (select count(*) from project_records where project_id=pj)=3 then passes:=passes+1; else fails:=fails||'member still reads RFIs after switch-off;'; end if;
 perform pg_temp.act(u);
 if (select count(*) from project_records where id=rfi)=1 then passes:=passes+1; else fails:=fails||'admin lost the RFI history;'; end if;
 begin update project_records set title='changed' where id=rfi and tenant_id=t; get diagnostics n=row_count; if n=0 then passes:=passes+1; else fails:=fails||'admin edited a switched-off RFI;'; end if;
 exception when others then passes:=passes+1; end;
 perform pg_temp.act(null);
 if (select title from project_records where id=rfi)='RFI test' then passes:=passes+1; else fails:=fails||'switched-off RFI changed;'; end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
