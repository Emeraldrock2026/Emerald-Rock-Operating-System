-- Proposal approval and signing (migrations 0078, 0079): who may start, newest copy only, no duplicates, the appointment gate, manual archive, DocuSign demo never unlocking an appointment.
-- Last full run 20/12/2026: 21 passed, 0 failed. Stand-in business only, exact ...f6xx ids; every change names an exact made-up record and business; the run stops before its first write if a made-up id is already in use. The final RESULT exception, or any earlier failure, rolls everything back. Run with a privileged database connection.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000f601'; u uuid:='10000000-0000-0000-0000-00000000f601'; w uuid:='10000000-0000-0000-0000-00000000f602';
 c uuid:='30000000-0000-0000-0000-00000000f601'; o1 uuid:='60000000-0000-0000-0000-00000000f601'; o2 uuid:='60000000-0000-0000-0000-00000000f602'; ra uuid:='40000000-0000-0000-0000-00000000f601'; rb uuid:='40000000-0000-0000-0000-00000000f602'; rd uuid:='40000000-0000-0000-0000-00000000f603';
 rq uuid:='70000000-0000-0000-0000-00000000f601'; a uuid; b uuid; d uuid; v int; s text; j jsonb; p1 text; p2 text; p3 text; p4 text; td date:=(now() at time zone 'Europe/London')::date; passes int:=0; fails text:='';
 as_u text; as_w text;
begin
 as_u:=json_build_object('sub',u,'role','authenticated')::text; as_w:=json_build_object('sub',w,'role','authenticated')::text;
 perform set_config('request.jwt.claims','',true);
 -- Stop before any write if a made-up id is already in use.
 if exists(select 1 from tenants where id in(t)) or exists(select 1 from tenant_memberships where user_id in(u,w)) or exists(select 1 from clients where id in(c)) or exists(select 1 from opportunities where id in(o1,o2)) or exists(select 1 from opportunity_proposal_revisions where id in(ra,rb,rd)) then raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Signing SQL acceptance','Sign SQL','SGQ',true);
 update tenant_modules set enabled=true where tenant_id=t and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values(t,u,'owner@sgq.test','owner_admin','active',true),(t,w,'emp@sgq.test','employee','active',false);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true);
 insert into opportunities(id,tenant_id,request_id,client_id,title) values(o1,t,gen_random_uuid(),c,'Station tender'),(o2,t,gen_random_uuid(),c,'Depot tender');
 insert into opportunity_proposal_revisions(id,tenant_id,opportunity_id,revision_no,revision_code,snapshot,basis,storage_path,sha256,size_bytes,request_id) values
  (ra,t,o1,1,'A','{}','{}',t||'/'||o1||'/a.pdf',repeat('a',64),1,gen_random_uuid()),(rb,t,o1,2,'B','{}','{}',t||'/'||o1||'/b.pdf',repeat('b',64),1,gen_random_uuid()),
  (rd,t,o2,1,'A','{}','{}',t||'/'||o2||'/a.pdf',repeat('c',64),1,gen_random_uuid());

 -- ===== Who may start, newest copy only, no duplicate =====
 perform set_config('request.jwt.claims',as_w,true); execute 'set local role authenticated';
 begin perform start_proposal_signing(t,rb,'Pat Lee','pat@acme.test',gen_random_uuid());fails:=fails||'employee starts accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee starts: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',as_u,true); execute 'set local role authenticated';
 begin perform start_proposal_signing(t,ra,'Pat Lee','pat@acme.test',gen_random_uuid());fails:=fails||'older copy accepted;';exception when others then if sqlerrm like 'SIGNING_SUPERSEDED%' then passes:=passes+1;else fails:=fails||'older copy: '||sqlerrm||';';end if;end;
 a:=start_proposal_signing(t,rb,'Pat Lee','pat@acme.test',rq);
 if start_proposal_signing(t,rb,'Pat Lee','pat@acme.test',rq)=a then passes:=passes+1;else fails:=fails||'repeat request made a second record;';end if;
 begin perform start_proposal_signing(t,rb,'Pat Lee','pat@acme.test',gen_random_uuid());fails:=fails||'second record for one copy accepted;';exception when others then passes:=passes+1;end;
 execute 'reset role';
 if (select count(*) from proposal_signings where revision_id=rb)=1 and (select status||'|'||demo from proposal_signings where id=a)='review|false' then passes:=passes+1;else fails:=fails||'one review record;';end if;

 -- ===== Gate: tracked but unsigned holds the appointment =====
 begin update opportunities set stage='won' where id=o1 and tenant_id=t; raise exception 'UNDO'; exception when others then if sqlerrm like 'SIGNING_REQUIRED%' then passes:=passes+1;else fails:=fails||'unsigned gate: '||sqlerrm||';';end if;end;

 -- ===== Manual route: approve, issue, archive; labelled unverified; gate opens; no auto-win =====
 perform set_config('request.jwt.claims',as_u,true); execute 'set local role authenticated';
 begin perform record_signing_issue(t,a,1,td,null,'');fails:=fails||'issue before approval accepted;';exception when others then if sqlerrm like 'SIGNING_%' then passes:=passes+1;else fails:=fails||'issue before approval: '||sqlerrm||';';end if;end;
 perform decide_proposal_signing(t,a,1,true,'');
 begin perform decide_proposal_signing(t,a,1,true,'');fails:=fails||'stale version accepted;';exception when others then passes:=passes+1;end;
 select version into v from proposal_signings where id=a; perform record_signing_issue(t,a,v,td,td+7,'emailed by hand');
 p1:=t||'/'||o1||'/'||a||'/'||gen_random_uuid()||'.pdf'; p2:=t||'/'||o1||'/'||a||'/'||gen_random_uuid()||'.pdf';
 select version into v from proposal_signings where id=a;
 begin perform record_signed_copy(t,a,v,td,'Pat Lee',p1,repeat('1',64),null,null);fails:=fails||'archive without a stored file accepted;';exception when others then if sqlerrm like 'SIGNING_FILE%' then passes:=passes+1;else fails:=fails||'archive without file: '||sqlerrm||';';end if;end;
 execute 'reset role';
 insert into storage.objects(bucket_id,name) values('signed-proposals',p1),('signed-proposals',p2);
 perform set_config('request.jwt.claims',as_u,true); execute 'set local role authenticated';
 perform record_signed_copy(t,a,v,td,'Pat Lee',p1,repeat('1',64),p2,repeat('2',64));
 select version into v from proposal_signings where id=a;
 begin perform close_proposal_signing(t,a,v,'withdrawn','changed mind');fails:=fails||'withdrawing a real signed copy accepted;';exception when others then if sqlerrm like 'SIGNING_STATE%' then passes:=passes+1;else fails:=fails||'withdraw signed: '||sqlerrm||';';end if;end;
 perform set_signing_po(t,a,v,'pending','');
 execute 'reset role';
 if (select status||'|'||method||'|'||verified||'|'||demo||'|'||po_state from proposal_signings where id=a)='signed|manual|false|false|pending' then passes:=passes+1;else fails:=fails||'manual archive is signed, unverified, not demo, PO pending;';end if;
 if (select stage from opportunities where id=o1)<>'won' then passes:=passes+1;else fails:=fails||'signing won the opportunity by itself;';end if;
 begin update opportunities set stage='won' where id=o1 and tenant_id=t; raise exception 'UNDO'; exception when others then if sqlerrm not like 'SIGNING_%' then passes:=passes+1;else fails:=fails||'manual signed copy with pending PO still held: '||sqlerrm||';';end if;end;
 if (select count(*) from proposal_signing_events where signing_id=a)>=5 then passes:=passes+1;else fails:=fails||'history recorded;';end if;

 -- ===== DocuSign demo: marked demo, never opens the gate, can be withdrawn and replaced by a hand-archived copy =====
 perform set_config('request.jwt.claims',as_u,true); execute 'set local role authenticated';
 b:=start_proposal_signing(t,rd,'Sam Roe','sam@acme.test',gen_random_uuid()); perform decide_proposal_signing(t,b,1,true,''); perform set_docusign_enabled(t,true);
 begin perform signing_docusign_begin(t,b,gen_random_uuid(),u);fails:=fails||'a signed-in user called the server-only send;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'user send: '||sqlerrm||';';end if;end;
 execute 'reset role';
 j:=signing_docusign_begin(t,b,gen_random_uuid(),u); if j->>'state'='send' then passes:=passes+1;else fails:=fails||'begin state '||coalesce(j->>'state','?')||';';end if;
 perform signing_docusign_sent(t,b,gen_random_uuid()::text,u);
 if (select status||'|'||method||'|'||demo from proposal_signings where id=b)='issued|docusign|true' then passes:=passes+1;else fails:=fails||'sent envelope marked demo;';end if;
 p3:=t||'/'||o2||'/'||b||'/'||gen_random_uuid()||'.pdf'; p4:=t||'/'||o2||'/'||b||'/'||gen_random_uuid()||'.pdf';
 insert into storage.objects(bucket_id,name) values('signed-proposals',p3),('signed-proposals',p4);
 s:=signing_docusign_apply(t,b,'completed',td,p3,repeat('3',64),p4,repeat('4',64),null,u);
 if s='signed' and (select status||'|'||verified||'|'||demo from proposal_signings where id=b)='signed|true|true' then passes:=passes+1;else fails:=fails||'demo completion stored as demo;';end if;
 begin update opportunities set stage='won' where id=o2 and tenant_id=t; raise exception 'UNDO'; exception when others then if sqlerrm like 'SIGNING_DEMO%' then passes:=passes+1;else fails:=fails||'demo signature gate: '||sqlerrm||';';end if;end;
 perform set_config('request.jwt.claims',as_u,true); execute 'set local role authenticated';
 select version into v from proposal_signings where id=b; perform close_proposal_signing(t,b,v,'withdrawn','demo test only');
 d:=start_proposal_signing(t,rd,'Sam Roe','sam@acme.test',gen_random_uuid());
 execute 'reset role';
 if d<>b and (select status||'|'||demo from proposal_signings where id=d)='review|false' and (select status from proposal_signings where id=b)='withdrawn' then passes:=passes+1;else fails:=fails||'demo record withdrawn and copy put forward again;';end if;
 begin update opportunities set stage='won' where id=o2 and tenant_id=t; raise exception 'UNDO'; exception when others then if sqlerrm like 'SIGNING_REQUIRED%' then passes:=passes+1;else fails:=fails||'re-tracked gate: '||sqlerrm||';';end if;end;

 raise exception 'RESULT passes=% fails=[%]',passes,fails;
end $$;
