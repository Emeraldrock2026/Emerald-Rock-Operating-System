-- Proposal and quotation generator as it stands after migrations 0100 (Owner/Admin-only pipeline), 0103 (references) and 0109 (fee schedule required, VAT rate, stage gate):
-- drafts, version checks, permissions, totals, official reference, immutable revisions, stored PDFs, closed enquiries, and an earlier issued copy left alone.
-- Rewritten 23/12/2026; the earlier file exercised manual fee lines, the retired tender steps and a commercial manager's access, none of which exist now.
-- Scope (23/12/2026): every change and removal names an exact made-up record AND its made-up business (...d4xx ids), every count is limited to the two made-up businesses,
-- and the run stops before its first write if any of those ids is already in use. The three "direct removal is refused" checks are back as plain statements on exact ids.
-- One transaction: the final RESULT exception, or any earlier failure, rolls everything back, helpers included. tests/db/check_scoped.py checks the scoping. Expect fails empty.
create function pg_temp.act(_u uuid) returns void language plpgsql as $$
begin execute 'reset role'; if _u is null then perform set_config('request.jwt.claims','',true); else perform set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true); execute 'set local role authenticated'; end if; end $$;
create function pg_temp.refused(_what text, _sql text, _like text) returns text language plpgsql as $$
begin execute _sql; return _what||': was allowed;'; exception when others then if sqlerrm like _like then return ''; else return _what||': '||sqlerrm||';'; end if; end $$;
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d401'; t2 uuid:='00000000-0000-0000-0000-00000000d402';
 u uuid:='10000000-0000-0000-0000-00000000d401'; rc uuid:='10000000-0000-0000-0000-00000000d402'; w uuid:='10000000-0000-0000-0000-00000000d404'; o uuid:='10000000-0000-0000-0000-00000000d405';
 c uuid:='30000000-0000-0000-0000-00000000d401'; c2 uuid:='30000000-0000-0000-0000-00000000d402';
 o1 uuid:='60000000-0000-0000-0000-00000000d401'; ot uuid:='60000000-0000-0000-0000-00000000d402'; oc uuid:='60000000-0000-0000-0000-00000000d403'; ol uuid:='60000000-0000-0000-0000-00000000d404';
 r1 uuid:='40000000-0000-0000-0000-00000000d401'; r2 uuid:='40000000-0000-0000-0000-00000000d402'; r3 uuid:='40000000-0000-0000-0000-00000000d403'; rl uuid:='40000000-0000-0000-0000-00000000d404';
 tq text:=quote_literal('00000000-0000-0000-0000-00000000d401'); oq text:=quote_literal('60000000-0000-0000-0000-00000000d401');
 m jsonb; good jsonb; gq text; ex jsonb; pa text; pb text; pt text; pl text; x text; v int; rid uuid; code text; ref text:='PRQ-26-0560-EDU-TND'; old jsonb; passes int:=0; fails text:='';
begin
 perform pg_temp.act(null);
 -- Stop before any write if a made-up id is already in use.
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(u,rc,w,o)) or exists(select 1 from clients where id in(c,c2)) or exists(select 1 from opportunities where id in(o1,ot,oc,ol)) or exists(select 1 from opportunity_proposal_revisions where id=rl or request_id in(r1,r2,r3)) then raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Proposal SQL acceptance','Prop SQL','PRQ',true),(t2,'Proposal SQL other','Prop other','PRO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@prq.test','owner_admin','active',true),(t,rc,'rmc@prq.test','resource_manager','active',true),(t,w,'emp@prq.test','employee','active',false),(t2,o,'owner@pro.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true),(c2,t2,'Other Client',true);
 insert into project_numbering_settings(tenant_id,reserved_through) values(t,559);
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage,scope,win_probability) values(o1,t,gen_random_uuid(),c,'Station tender','pricing','INTERNAL do not share',60),(oc,t,gen_random_uuid(),c,'Closed tender','pricing','',null),(ol,t,gen_random_uuid(),c,'Earlier tender','submitted','',null),(ot,t2,gen_random_uuid(),c2,'Other tender','pricing','',null);
 insert into commissions(tenant_id,opportunity_id,stage) values(t,o1,'proposal'),(t,oc,'proposal'),(t,ol,'proposal'),(t2,ot,'proposal');
 pa:=t||'/'||o1||'/50000000-0000-0000-0000-00000000d401.pdf'; pb:=t||'/'||o1||'/50000000-0000-0000-0000-00000000d402.pdf'; pt:=t2||'/'||ot||'/50000000-0000-0000-0000-00000000d403.pdf'; pl:=t||'/'||ol||'/50000000-0000-0000-0000-00000000d404.pdf';
 -- A final copy issued before the fee schedule existed (manual fee lines). Nothing below may change it.
 old:='{"reference":"PRQ-26-0401-EDU-TND","revision":"A","client_name":"Acme Developments","consultancy":"Proposal SQL acceptance","content":{"kind":"quotation","title":"Earlier tender","scope":"Work","lines":[{"description":"Fee","kind":"fixed","amount":100000}],"vat":"add_20"},"totals":{"lines":[100000],"subtotal":100000,"vat":20000,"total":120000},"valid_until":"2026-11-15"}';
 insert into opportunity_proposal_revisions(id,tenant_id,opportunity_id,revision_no,revision_code,reference,snapshot,basis,storage_path,sha256,size_bytes,request_id) values(rl,t,ol,1,'A','PRQ-26-0401-EDU-TND',old,old-'revision',pl,repeat('c',64),10,gen_random_uuid());
 m:=jsonb_build_object('services','["TND"]'::jsonb,'mode','simple','total_qty',8800,'rate',7500,'rate_label','','stage0_scope','Set-up','stage0_deliverable','Appointment','stages','[{"label":"Stage 1","title":"Tender programme","scope":"Build the programme.","deliverable":"Programme.","qty":0,"rate":0}]'::jsonb,
   'dates','{"commencement":"2027-01-04","completion":"2027-02-12"}'::jsonb,'terms','{"invoice":"last_thursday","invoice_detail":"","payment_days":14,"day_qty":800,"lunch_minutes":60,"overtime":"","mileage_pence":55,"expenses":"At cost."}'::jsonb,'show_rate_card',false,'rate_card','[]'::jsonb,'client','{}'::jsonb,'contract','{}'::jsonb);
 good:=jsonb_build_object('kind','quotation','title','  Tender planning support ','attention','A Client','author_name','Dan Thorpe','issue_date','2026-12-19','valid_days',14,'vat','add_20','vat_rate',2000,'win_probability',60,'internal_note','undercut',
   'lines','[{"description":"Sneaked in","kind":"fixed","amount":999,"cost":1}]'::jsonb,'commission',m); gq:=quote_literal(good::text)||'::jsonb';

 -- ===== Rules =====
 if proposal_revision_code(1)='A' and proposal_revision_code(26)='Z' and proposal_revision_code(27)='AA' and proposal_revision_code(0) is null then passes:=passes+1;else fails:=fails||'revision letters;';end if;
 if proposal_totals(proposal_clean(good))='{"lines":[15000,645000],"subtotal":660000,"vat":132000,"total":792000}'::jsonb then passes:=passes+1;else fails:=fails||'totals: '||proposal_totals(proposal_clean(good))::text||';';end if;
 if proposal_totals('{"vat":"add_20","lines":[{"kind":"time","qty":333,"rate":9999},{"kind":"time","qty":1,"rate":50},{"kind":"time","qty":1,"rate":49}]}'::jsonb)='{"lines":[33297,1,0],"subtotal":33298,"vat":6660,"total":39958}'::jsonb then passes:=passes+1;else fails:=fails||'rounding to the penny;';end if;
 if proposal_totals(proposal_clean(good||'{"vat":"excluded"}'))->'vat'='null'::jsonb then passes:=passes+1;else fails:=fails||'no VAT amount unless it is added;';end if;

 -- ===== Who may draft or finalise: Owner/Admins with commercial access only =====
 perform pg_temp.act(rc);
 x:=pg_temp.refused('commercial manager saves','select save_proposal_draft('||tq||','||oq||','||gq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('commercial manager finalises','select finalise_proposal('||tq||','||oq||',1,''{}'',''x'',''x'',1,gen_random_uuid(),true)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(w);
 x:=pg_temp.refused('employee saves','select save_proposal_draft('||tq||','||oq||','||gq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(o);
 x:=pg_temp.refused('other business saves','select save_proposal_draft('||tq||','||oq||','||gq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('other business finalises','select finalise_proposal('||tq||','||oq||',1,''{}'',''x'',''x'',1,gen_random_uuid(),true)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 x:=pg_temp.refused('enquiry of another business','select save_proposal_draft('||tq||','||quote_literal(ot)||','||gq||')','OPP_NOT_FOUND%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- ===== Drafts: cleaning, versions, refusals =====
 v:=save_proposal_draft(t,o1,good);
 if v=1 and (select content->>'title'='Tender planning support' and not content ? 'win_probability' and not content ? 'internal_note' and content->>'terms'='' and (content->>'vat_rate')::int=2000
      and content->'lines'='[{"description":"Stage 0 – Contractual engagement and project set-up","kind":"time","qty":200,"rate":7500},{"description":"Delivery","kind":"time","qty":8600,"rate":7500}]'::jsonb
      and content#>>'{commission,dates,completion}'='2027-02-12' and (content#>>'{commission,terms,mileage_pence}')::int=55 from opportunity_proposals where opportunity_id=o1) then passes:=passes+1;else fails:=fails||'draft tidied, lines from the schedule only;';end if;
 x:=pg_temp.refused('second first-save','select save_proposal_draft('||tq||','||oq||','||gq||')','STALE_RECORD%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('stale version','select save_proposal_draft('||tq||','||oq||','||gq||',7)','STALE_RECORD%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 v:=save_proposal_draft(t,o1,good,1);
 if v=2 then passes:=passes+1;else fails:=fails||'save with the right version;';end if;
 x:=pg_temp.refused('unknown type','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"kind":"invoice"}'',2)','PROPOSAL_INPUT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('no title','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"title":"  "}'',2)','PROPOSAL_TEXT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('no VAT without a reason','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"vat":"none"}'',2)','PROPOSAL_VAT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('unknown VAT treatment','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"vat":"guess"}'',2)','PROPOSAL_VAT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('VAT rate over 100%','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"vat_rate":10001}'',2)','PROPOSAL_VAT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('validity 0 days','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"valid_days":0}'',2)','PROPOSAL_INPUT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('validity 400 days','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"valid_days":400}'',2)','PROPOSAL_INPUT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('impossible date','select save_proposal_draft('||tq||','||oq||','||gq||'||''{"issue_date":"2026-02-31"}'',2)','PROPOSAL_INPUT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('over-long title','select save_proposal_draft('||tq||','||oq||','||gq||'||jsonb_build_object(''title'',repeat(''x'',201)),2)','PROPOSAL_TEXT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('no fee schedule','select save_proposal_draft('||tq||','||oq||',('||gq||')-''commission'',2)','PROPOSAL_SCHEDULE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('total under the set-up hours','select save_proposal_draft('||tq||','||oq||',jsonb_set('||gq||',''{commission,total_qty}'',''100''),2)','COMMISSION_NUMBER%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('mileage out of range','select save_proposal_draft('||tq||','||oq||',jsonb_set('||gq||',''{commission,terms,mileage_pence}'',''1001''),2)','COMMISSION_NUMBER%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('second Stage 0','select save_proposal_draft('||tq||','||oq||',jsonb_set('||gq||',''{commission,stages}'',''[{"label":"Stage 0","title":"Again","qty":0,"rate":0}]''),2)','PROPOSAL_STAGE0%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select version from opportunity_proposals where opportunity_id=o1)=2 then passes:=passes+1;else fails:=fails||'refused saves changed something;';end if;
 x:=pg_temp.refused('direct draft insert','insert into opportunity_proposals(tenant_id,opportunity_id,content) values('||tq||','||quote_literal(oc)||',''{}'')','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('direct draft update','update opportunity_proposals set content=''{}'' where tenant_id='||tq||' and opportunity_id='||oq,'permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('direct revision insert','insert into opportunity_proposal_revisions(tenant_id,opportunity_id,revision_no,revision_code,snapshot,basis,storage_path,sha256,size_bytes,request_id) values('||tq||','||oq||',1,''A'',''{}'',''{}'',''x'',repeat(''a'',64),1,gen_random_uuid())','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select count(*) from opportunity_proposals where tenant_id=t)=1 and (select count(*) from opportunity_proposal_revisions where tenant_id=t)=1 then passes:=passes+1;else fails:=fails||'owner reads the draft and revision;';end if;
 perform pg_temp.act(rc); if (select count(*) from opportunity_proposals where tenant_id in(t,t2))=0 and (select count(*) from opportunity_proposal_revisions where tenant_id in(t,t2))=0 and not proposal_object_ok(pa) then passes:=passes+1;else fails:=fails||'commercial manager reads proposals;';end if;
 perform pg_temp.act(w);  if (select count(*) from opportunity_proposals where tenant_id in(t,t2))=0 and (select count(*) from opportunity_proposal_revisions where tenant_id in(t,t2))=0 and not proposal_object_ok(pa) then passes:=passes+1;else fails:=fails||'employee reads proposals;';end if;
 perform pg_temp.act(o);  if (select count(*) from opportunity_proposals where tenant_id in(t,t2))=0 and (select count(*) from opportunity_proposal_revisions where tenant_id in(t,t2))=0 and not proposal_object_ok(pa) then passes:=passes+1;else fails:=fails||'other business reads proposals;';end if;

 -- ===== Official reference: needed to finalise, never issued from here =====
 perform pg_temp.act(u);
 ex:=jsonb_build_object('reference',null,'revision','A','client_name','Acme Developments','consultancy','Proposal SQL acceptance','content',(select content from opportunity_proposals where opportunity_id=o1),'totals',proposal_totals(proposal_clean(good)),'valid_until','2027-01-02');
 x:=pg_temp.refused('no reference','select finalise_proposal('||tq||','||oq||',2,'||quote_literal(ex::text)||',''x'',repeat(''a'',64),1234,gen_random_uuid(),true)','PROPOSAL_NEEDS_REFERENCE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select count(*) from project_numbers where tenant_id=t)=0 and (select reference is null from opportunities where id=o1) then passes:=passes+1;else fails:=fails||'the generator issued a number;';end if;
 perform pg_temp.act(null); update opportunities set reference=ref where id=o1 and tenant_id=t; insert into storage.objects(bucket_id,name) values('proposals',pb),('proposals',pt); perform pg_temp.act(u);
 ex:=ex||jsonb_build_object('reference',ref);
 begin perform finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,true);fails:=fails||'finalised before the PDF was stored;';exception when others then if sqlerrm like 'PROPOSAL_FILE%' then passes:=passes+1;else fails:=fails||'before PDF: '||sqlerrm||';';end if;end;
 perform pg_temp.act(null); insert into storage.objects(bucket_id,name) values('proposals',pa); perform pg_temp.act(u);
 begin perform finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,false);fails:=fails||'finalised without confirming;';exception when others then if sqlerrm like 'PROPOSAL_CONFIRM%' then passes:=passes+1;else fails:=fails||'confirm: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,1,ex,pa,repeat('a',64),1234,r1,true);fails:=fails||'finalised a stale draft;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale draft: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,2,ex||'{"client_name":"Someone Else"}',pa,repeat('a',64),1234,r1,true);fails:=fails||'finalised a PDF built from something else;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'other snapshot: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,2,jsonb_set(ex,'{totals,total}','1'),pa,repeat('a',64),1234,r1,true);fails:=fails||'finalised with different totals;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'other totals: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,2,ex,pt,repeat('a',64),1234,r1,true);fails:=fails||'finalised with a path outside this enquiry;';exception when others then if sqlerrm like 'PROPOSAL_FILE%' then passes:=passes+1;else fails:=fails||'outside path: '||sqlerrm||';';end if;end;
 code:=finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,true);
 if code='A' and (select revision_code||'|'||reference||'|'||(snapshot->'totals'->>'total')||'|'||(snapshot->>'valid_until')||'|'||(finalised_by=u) from opportunity_proposal_revisions where id is not null and opportunity_id=o1 and revision_no=1)='A|'||ref||'|792000|2027-01-02|true' then passes:=passes+1;else fails:=fails||'first final copy is Rev A;';end if;
 if (select snapshot::text not like '%win_probability%' and snapshot::text not like '%INTERNAL%' and snapshot::text not like '%undercut%' and snapshot::text not like '%Sneaked%' and snapshot::text not like '%bi-weekly%' from opportunity_proposal_revisions where opportunity_id=o1 and revision_no=1) then passes:=passes+1;else fails:=fails||'final copy holds internal or stale text;';end if;
 if (select count(*) from opportunity_events where opportunity_id=o1 and action='proposal' and reason='Rev A')=1 and (select count(*) from project_numbers where tenant_id=t)=0 then passes:=passes+1;else fails:=fails||'history / numbering after finalising;';end if;
 code:=finalise_proposal(t,o1,2,ex,pb,repeat('a',64),1234,r1,true);
 if code='A' and (select count(*) from opportunity_proposal_revisions where opportunity_id=o1)=1 then passes:=passes+1;else fails:=fails||'repeat request made something new;';end if;
 begin perform finalise_proposal(t,o1,2,ex||'{"revision":"B"}',pb,repeat('a',64),1234,r2,true);fails:=fails||'finalised with nothing changed;';exception when others then if sqlerrm like 'PROPOSAL_UNCHANGED%' then passes:=passes+1;else fails:=fails||'unchanged: '||sqlerrm||';';end if;end;
 -- A revision: VAT at 12.5% on this document only.
 v:=save_proposal_draft(t,o1,good||'{"vat_rate":1250}',2);
 ex:=jsonb_build_object('reference',ref,'revision','B','client_name','Acme Developments','consultancy','Proposal SQL acceptance','content',(select content from opportunity_proposals where opportunity_id=o1),'totals','{"lines":[15000,645000],"subtotal":660000,"vat":82500,"total":742500}'::jsonb,'valid_until','2027-01-02');
 begin perform finalise_proposal(t,o1,3,ex,pa,repeat('a',64),1234,r2,true);fails:=fails||'finalised reusing a stored PDF;';exception when others then if sqlerrm like 'PROPOSAL_FILE%' then passes:=passes+1;else fails:=fails||'reused PDF: '||sqlerrm||';';end if;end;
 code:=finalise_proposal(t,o1,3,ex,pb,repeat('a',64),1234,r2,true);
 if code='B' and (select count(*) from opportunity_proposal_revisions where opportunity_id=o1)=2 and (select snapshot#>>'{totals,vat}' from opportunity_proposal_revisions where opportunity_id=o1 and revision_no=1)='132000' then passes:=passes+1;else fails:=fails||'Rev B / Rev A kept as issued;';end if;
 if proposal_object_ok(pa) and proposal_object_ok(t||'/'||o1||'/'||gen_random_uuid()||'.pdf') and not proposal_object_ok('x/y/z.pdf') and not proposal_object_ok(t||'/'||o1||'/notes.pdf') and not proposal_object_ok(t||'/'||ot||'/'||gen_random_uuid()||'.pdf') and not proposal_object_ok(null) then passes:=passes+1;else fails:=fails||'stored PDF paths;';end if;

 -- ===== Final copies never change, including the one issued before the fee schedule =====
 -- r1 and r2 are request ids; the first final copy's own id is read from the made-up enquiry.
 select r.id into rid from opportunity_proposal_revisions r where r.tenant_id=t and r.opportunity_id=o1 and r.revision_no=1;
 if rid is not null then passes:=passes+1; else fails:=fails||'no first final copy to test against;'; end if;
 x:=pg_temp.refused('revision update','update opportunity_proposal_revisions set sha256=repeat(''b'',64) where id='||quote_literal(rid)||' and tenant_id='||tq,'permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 begin delete from opportunity_proposals where tenant_id=t and opportunity_id=o1; fails:=fails||'a signed-in director removed a draft directly;'; exception when insufficient_privilege then passes:=passes+1; when others then fails:=fails||'draft removal: '||sqlerrm||';'; end;
 begin delete from opportunity_proposal_revisions where id=rid and tenant_id=t; fails:=fails||'a signed-in director removed a final copy directly;'; exception when insufficient_privilege then passes:=passes+1; when others then fails:=fails||'final copy removal: '||sqlerrm||';'; end;
 perform pg_temp.act(null);
 x:=pg_temp.refused('revision update as database owner','update opportunity_proposal_revisions set snapshot=''{}'' where id='||quote_literal(rid)||' and tenant_id='||tq,'IMMUTABLE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 begin delete from opportunity_proposal_revisions where id=rid and tenant_id=t; fails:=fails||'the database owner removed a final copy;'; exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1; else fails:=fails||'final copy removal as owner: '||sqlerrm||';'; end if; end;
 if (select count(*) from opportunity_proposal_revisions where tenant_id=t and opportunity_id=o1)=2 and (select count(*) from opportunity_proposals where tenant_id=t and opportunity_id=o1)=1 then passes:=passes+1; else fails:=fails||'a refused removal took something;'; end if;
 if (select snapshot=old and reference='PRQ-26-0401-EDU-TND' and sha256=repeat('c',64) from opportunity_proposal_revisions where id=rl) then passes:=passes+1;else fails:=fails||'the earlier issued copy changed;';end if;
 -- A new revision of that earlier enquiry must use the schedule too.
 perform pg_temp.act(u);
 x:=pg_temp.refused('revision of an earlier enquiry with manual lines','select save_proposal_draft('||tq||','||quote_literal(ol)||',''{"kind":"quotation","title":"Earlier tender","author_name":"D","scope":"Work","issue_date":"2026-12-19","valid_days":14,"vat":"add_20","lines":[{"description":"Fee","kind":"fixed","amount":120000}]}'')','PROPOSAL_SCHEDULE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if save_proposal_draft(t,ol,good)=1 then passes:=passes+1;else fails:=fails||'revision of an earlier enquiry with the schedule;';end if;

 -- ===== A closed enquiry =====
 perform pg_temp.act(null); update opportunities set stage='lost',closed_on=current_date,close_reason='Price' where id=oc and tenant_id=t; perform pg_temp.act(u);
 x:=pg_temp.refused('draft on a closed enquiry','select save_proposal_draft('||tq||','||quote_literal(oc)||','||gq||')','PROPOSAL_CLOSED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- ===== A business without the numbering standard: no reference needed, same schedule rules =====
 perform pg_temp.act(o);
 v:=save_proposal_draft(t2,ot,jsonb_set(good,'{commission,rate}','0'));
 ex:=jsonb_build_object('reference',null,'revision','A','client_name','Other Client','consultancy','Proposal SQL other','content',(select content from opportunity_proposals where opportunity_id=ot),'totals',proposal_totals((select content from opportunity_proposals where opportunity_id=ot)),'valid_until','2027-01-02');
 begin perform finalise_proposal(t2,ot,1,ex,pt,repeat('a',64),1234,r3,true);fails:=fails||'finalised with no agreed rate;';exception when others then if sqlerrm like 'PROPOSAL_INCOMPLETE%' then passes:=passes+1;else fails:=fails||'incomplete: '||sqlerrm||';';end if;end;
 v:=save_proposal_draft(t2,ot,good,1);
 ex:=jsonb_build_object('reference',null,'revision','A','client_name','Other Client','consultancy','Proposal SQL other','content',(select content from opportunity_proposals where opportunity_id=ot),'totals',proposal_totals(proposal_clean(good)),'valid_until','2027-01-02');
 code:=finalise_proposal(t2,ot,2,ex,pt,repeat('a',64),1234,r3,true);
 if code='A' and (select reference is null from opportunity_proposal_revisions where tenant_id=t2) then passes:=passes+1;else fails:=fails||'business without numbering finalises without a reference;';end if;
 perform pg_temp.act(null);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
