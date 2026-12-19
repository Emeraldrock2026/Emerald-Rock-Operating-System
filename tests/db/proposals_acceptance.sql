-- Proposal and quotation generator: drafts, version checks, permissions, totals, official reference, immutable revisions, stored PDFs.
-- Last full run 19/12/2026: 68 passed, 0 failed. Isolated fixtures only; the final RESULT exception rolls everything back. Run through the privileged database query tool.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d401'; t2 uuid:='00000000-0000-0000-0000-00000000d402';
 u uuid:='10000000-0000-0000-0000-00000000d401'; rc uuid:='10000000-0000-0000-0000-00000000d402'; rn uuid:='10000000-0000-0000-0000-00000000d403';
 w uuid:='10000000-0000-0000-0000-00000000d404'; o uuid:='10000000-0000-0000-0000-00000000d405';
 c uuid:='30000000-0000-0000-0000-00000000d401'; c2 uuid:='30000000-0000-0000-0000-00000000d402';
 r1 uuid:='40000000-0000-0000-0000-00000000d401'; r2 uuid:='40000000-0000-0000-0000-00000000d402'; r3 uuid:='40000000-0000-0000-0000-00000000d403'; r4 uuid:='40000000-0000-0000-0000-00000000d404';
 good jsonb:='{"kind":"quotation","title":"  Tender planning support ","attention":"A Client","author_name":"Dan Thorpe","scope":"Planning support.","issue_date":"2026-12-19","valid_days":14,"vat":"add_20","win_probability":60,"internal_note":"undercut","lines":[{"description":"Planner","kind":"time","qty":3750,"rate":9500,"cost":4000},{"description":"Workshop","kind":"fixed","amount":125000}]}';
 o1 uuid; ot uuid; ref text; v int; n int; code text; ex jsonb; pa text; pb text; pc text; pt text; yy text:=to_char((now() at time zone 'Europe/London')::date,'YY');
 passes int:=0; fails text:='';
begin
 perform set_config('request.jwt.claims','',true);
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Proposal SQL acceptance','Prop SQL','PRQ',true),(t2,'Proposal SQL other','Prop other','PRO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@prq.test','owner_admin','active',true),(t,rc,'rmc@prq.test','resource_manager','active',true),(t,rn,'rm@prq.test','resource_manager','active',false),
  (t,w,'emp@prq.test','employee','active',false),(t2,o,'owner@pro.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true),(c2,t2,'Other Client',true);
 insert into project_numbering_settings(tenant_id,reserved_through) values(t,559);
 pa:=t||'/'; pb:=t||'/'; pc:=t||'/';

 -- ===== Rules: revision letters and money in pence =====
 if (proposal_revision_code(1)='A' and proposal_revision_code(26)='Z' and proposal_revision_code(27)='AA' and proposal_revision_code(0) is null) then passes:=passes+1;else fails:=fails||'revision letters;';end if;
 if (proposal_totals(good)='{"lines":[356250,125000],"subtotal":481250,"vat":96250,"total":577500}'::jsonb) then passes:=passes+1;else fails:=fails||'totals: hours x rate, fixed, VAT 20% on subtotal;';end if;
 if (proposal_totals('{"vat":"add_20","lines":[{"kind":"time","qty":333,"rate":9999},{"kind":"time","qty":1,"rate":50},{"kind":"time","qty":1,"rate":49}]}'::jsonb)='{"lines":[33297,1,0],"subtotal":33298,"vat":6660,"total":39958}'::jsonb) then passes:=passes+1;else fails:=fails||'totals: rounds to the nearest penny;';end if;
 if (proposal_totals(good||'{"vat":"excluded"}')->'vat'='null'::jsonb and (proposal_totals(good||'{"vat":"excluded"}')->>'total')::int=481250) then passes:=passes+1;else fails:=fails||'totals: no VAT amount unless it is added;';end if;
 -- ===== Drafts: permissions, cleaning, versions =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); execute 'set local role authenticated';
 o1:=save_opportunity(t,jsonb_build_object('client_id',c,'title','Station tender','win_probability',60,'scope','INTERNAL do not share'),gen_random_uuid());
 perform confirm_next_project_number(t,560,true,(select version from project_numbering_settings where tenant_id=t));
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 ot:=save_opportunity(t2,jsonb_build_object('client_id',c2,'title','Other tender'),gen_random_uuid());
 pa:=t||'/'||o1||'/50000000-0000-0000-0000-00000000d401.pdf'; pb:=t||'/'||o1||'/50000000-0000-0000-0000-00000000d402.pdf'; pt:=t2||'/'||ot||'/50000000-0000-0000-0000-00000000d403.pdf';
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform save_proposal_draft(t,o1,good);fails:=fails||'resource manager without commercial access saves a draft accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager without commercial access saves a draft: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,1,'{}'::jsonb,pa,repeat('a',64),1234,r1,true);fails:=fails||'resource manager without commercial access finalises accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'resource manager without commercial access finalises: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform save_proposal_draft(t,o1,good);fails:=fails||'employee saves a draft accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee saves a draft: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,1,'{}'::jsonb,pa,repeat('a',64),1234,r1,true);fails:=fails||'employee finalises accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'employee finalises: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform save_proposal_draft(t,o1,good);fails:=fails||'owner of another business saves a draft accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'owner of another business saves a draft: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,1,'{}'::jsonb,pa,repeat('a',64),1234,r1,true);fails:=fails||'owner of another business finalises accepted;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'owner of another business finalises: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform save_proposal_draft(t,ot,good);fails:=fails||'draft for an opportunity of another business accepted;';exception when others then if sqlerrm like 'OPP_NOT_FOUND%' then passes:=passes+1;else fails:=fails||'draft for an opportunity of another business: '||sqlerrm||';';end if;end;
 v:=save_proposal_draft(t,o1,good);
 if (v=1 and (select version from opportunity_proposals where tenant_id=t and opportunity_id=o1)=1) then passes:=passes+1;else fails:=fails||'first save is version 1;';end if;
 if ((select content->>'title'='Tender planning support' and not content ? 'win_probability' and not content ? 'internal_note' and not (content->'lines'->0) ? 'cost' and content->>'terms'='' from opportunity_proposals where opportunity_id=o1)) then passes:=passes+1;else fails:=fails||'draft is tidied and unknown fields are dropped;';end if;
 begin perform save_proposal_draft(t,o1,good);fails:=fails||'second first-save accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'second first-save: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good,7);fails:=fails||'save with a stale version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'save with a stale version: '||sqlerrm||';';end if;end;
 v:=save_proposal_draft(t,o1,good,1);
 if (v=2) then passes:=passes+1;else fails:=fails||'save with the right version;';end if;
 begin perform save_proposal_draft(t,o1,good||'{"kind":"invoice"}',2);fails:=fails||'draft with unknown type accepted;';exception when others then if sqlerrm like 'PROPOSAL_INPUT%' then passes:=passes+1;else fails:=fails||'draft with unknown type: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"title":"  "}',2);fails:=fails||'draft with no title accepted;';exception when others then if sqlerrm like 'PROPOSAL_TEXT%' then passes:=passes+1;else fails:=fails||'draft with no title: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"vat":"none"}',2);fails:=fails||'draft with no VAT without a reason accepted;';exception when others then if sqlerrm like 'PROPOSAL_VAT%' then passes:=passes+1;else fails:=fails||'draft with no VAT without a reason: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"vat":"guess"}',2);fails:=fails||'draft with unknown VAT treatment accepted;';exception when others then if sqlerrm like 'PROPOSAL_VAT%' then passes:=passes+1;else fails:=fails||'draft with unknown VAT treatment: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"valid_days":0}',2);fails:=fails||'draft with validity of 0 days accepted;';exception when others then if sqlerrm like 'PROPOSAL_INPUT%' then passes:=passes+1;else fails:=fails||'draft with validity of 0 days: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"valid_days":400}',2);fails:=fails||'draft with validity of 400 days accepted;';exception when others then if sqlerrm like 'PROPOSAL_INPUT%' then passes:=passes+1;else fails:=fails||'draft with validity of 400 days: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"issue_date":"2026-02-31"}',2);fails:=fails||'draft with impossible date accepted;';exception when others then if sqlerrm like 'PROPOSAL_INPUT%' then passes:=passes+1;else fails:=fails||'draft with impossible date: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"lines":[{"description":"x","kind":"fixed","amount":10.5}]}',2);fails:=fails||'draft with fractional pence accepted;';exception when others then if sqlerrm like 'PROPOSAL_LINES%' then passes:=passes+1;else fails:=fails||'draft with fractional pence: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"lines":[{"description":"x","kind":"fixed","amount":-1}]}',2);fails:=fails||'draft with negative amount accepted;';exception when others then if sqlerrm like 'PROPOSAL_LINES%' then passes:=passes+1;else fails:=fails||'draft with negative amount: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"lines":[{"description":"x","kind":"time","qty":"8","rate":9500}]}',2);fails:=fails||'draft with text amount accepted;';exception when others then if sqlerrm like 'PROPOSAL_LINES%' then passes:=passes+1;else fails:=fails||'draft with text amount: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||'{"lines":[{"description":"x","kind":"cost","amount":1}]}',2);fails:=fails||'draft with unknown line type accepted;';exception when others then if sqlerrm like 'PROPOSAL_LINES%' then passes:=passes+1;else fails:=fails||'draft with unknown line type: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||jsonb_build_object('title',repeat('x',201)),2);fails:=fails||'draft with an over-long title accepted;';exception when others then if sqlerrm like 'PROPOSAL_TEXT%' then passes:=passes+1;else fails:=fails||'draft with an over-long title: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,o1,good||jsonb_build_object('lines',(select jsonb_agg(jsonb_build_object('description','x','kind','fixed','amount',1)) from generate_series(1,41))),2);fails:=fails||'draft with 41 fee lines accepted;';exception when others then if sqlerrm like 'PROPOSAL_LINES%' then passes:=passes+1;else fails:=fails||'draft with 41 fee lines: '||sqlerrm||';';end if;end;
 if ((select version from opportunity_proposals where opportunity_id=o1)=2) then passes:=passes+1;else fails:=fails||'refused saves changed nothing;';end if;
 begin insert into opportunity_proposals(tenant_id,opportunity_id,content) values(t,o1,good);fails:=fails||'direct draft insert accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct draft insert: '||sqlerrm||';';end if;end;
 begin update opportunity_proposals set content=good where opportunity_id=o1;fails:=fails||'direct draft update accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct draft update: '||sqlerrm||';';end if;end;
 begin delete from opportunity_proposals where opportunity_id=o1;fails:=fails||'direct draft delete accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct draft delete: '||sqlerrm||';';end if;end;
 begin insert into opportunity_proposal_revisions(tenant_id,opportunity_id,revision_no,revision_code,snapshot,basis,storage_path,sha256,size_bytes,request_id) values(t,o1,1,'A','{}','{}',pa,repeat('a',64),1,r1);fails:=fails||'direct revision insert accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct revision insert: '||sqlerrm||';';end if;end;
 if ((select count(*) from opportunity_proposals where tenant_id=t)=1) then passes:=passes+1;else fails:=fails||'commercial manager reads the draft;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 if ((select count(*) from opportunity_proposals where tenant_id=t)=0 and (select count(*) from opportunity_proposal_revisions where tenant_id=t)=0) then passes:=passes+1;else fails:=fails||'resource manager without commercial access reads no draft or revision;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 if ((select count(*) from opportunity_proposals where tenant_id=t)=0 and (select count(*) from opportunity_proposal_revisions where tenant_id=t)=0) then passes:=passes+1;else fails:=fails||'employee reads no draft or revision;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 if ((select count(*) from opportunity_proposals where tenant_id=t)=0 and (select count(*) from opportunity_proposal_revisions where tenant_id=t)=0) then passes:=passes+1;else fails:=fails||'another business reads no draft or revision;';end if;
 -- ===== Official reference: needed to finalise, never issued here =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 ex:=jsonb_build_object('reference',null,'revision','A','client_name','Acme Developments','consultancy','Proposal SQL acceptance','content',(select content from opportunity_proposals where opportunity_id=o1),'totals',proposal_totals(good),'valid_until','2027-01-02');
 begin perform finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,true);fails:=fails||'finalise without a reserved reference accepted;';exception when others then if sqlerrm like 'PROPOSAL_NEEDS_REFERENCE%' then passes:=passes+1;else fails:=fails||'finalise without a reserved reference: '||sqlerrm||';';end if;end;
 if ((select next_number from project_numbering_settings where tenant_id=t)=560 and (select count(*) from project_numbers where tenant_id=t)=0 and (select reference is null and version=1 from opportunities where id=o1)) then passes:=passes+1;else fails:=fails||'the generator issued no number;';end if;
 ref:=reserve_opportunity_number(t,o1,'EDU','TND',1);
 ex:=ex||jsonb_build_object('reference',ref);
 begin perform finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,true);fails:=fails||'finalise before the PDF is stored accepted;';exception when others then if sqlerrm like 'PROPOSAL_FILE%' then passes:=passes+1;else fails:=fails||'finalise before the PDF is stored: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 insert into storage.objects(bucket_id,name) values('proposals',pa),('proposals',pb),('proposals',pt);
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,false);fails:=fails||'finalise without confirming accepted;';exception when others then if sqlerrm like 'PROPOSAL_CONFIRM%' then passes:=passes+1;else fails:=fails||'finalise without confirming: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,1,ex,pa,repeat('a',64),1234,r1,true);fails:=fails||'finalise with a stale draft version accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'finalise with a stale draft version: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,2,ex||'{"client_name":"Someone Else"}',pa,repeat('a',64),1234,r1,true);fails:=fails||'finalise a PDF built from something else accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'finalise a PDF built from something else: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,2,ex||'{"revision":"B"}',pa,repeat('a',64),1234,r1,true);fails:=fails||'finalise with the wrong revision letter accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'finalise with the wrong revision letter: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,2,ex,pt,repeat('a',64),1234,r1,true);fails:=fails||'finalise with a path outside this opportunity accepted;';exception when others then if sqlerrm like 'PROPOSAL_FILE%' then passes:=passes+1;else fails:=fails||'finalise with a path outside this opportunity: '||sqlerrm||';';end if;end;
 code:=finalise_proposal(t,o1,2,ex,pa,repeat('a',64),1234,r1,true);
 if (code='A' and ref='PRQ-'||yy||'-0560-EDU-TND' and (select revision_code||'|'||reference||'|'||(snapshot->'totals'->>'total')||'|'||(snapshot->>'valid_until')||'|'||(finalised_by=rc) from opportunity_proposal_revisions where tenant_id=t and revision_no=1)='A|'||ref||'|577500|2027-01-02|true') then passes:=passes+1;else fails:=fails||'first final copy is Rev A with the reserved reference;';end if;
 if ((select snapshot::text not like '%win_probability%' and snapshot::text not like '%INTERNAL%' and snapshot::text not like '%undercut%' and snapshot::text not like '%cost%' from opportunity_proposal_revisions where tenant_id=t and revision_no=1)) then passes:=passes+1;else fails:=fails||'final copy holds no internal fields;';end if;
 if ((select count(*) from opportunity_events where opportunity_id=o1 and action='proposal' and reason='Rev A')=1 and (select version from opportunities where id=o1)=2 and (select next_number from project_numbering_settings where tenant_id=t)=561) then passes:=passes+1;else fails:=fails||'finalising is in the history and leaves the opportunity and sequence alone;';end if;
 if (finalise_proposal(t,o1,2,ex,pb,repeat('a',64),1234,r1,true)='A' and (select count(*) from opportunity_proposal_revisions where tenant_id=t)=1) then passes:=passes+1;else fails:=fails||'repeat request makes nothing new;';end if;
 begin perform finalise_proposal(t,o1,2,ex||'{"revision":"B"}',pb,repeat('a',64),1234,r2,true);fails:=fails||'finalise with nothing changed accepted;';exception when others then if sqlerrm like 'PROPOSAL_UNCHANGED%' then passes:=passes+1;else fails:=fails||'finalise with nothing changed: '||sqlerrm||';';end if;end;
 v:=save_proposal_draft(t,o1,good||'{"terms":"Payment within 30 days.","vat":"excluded"}',2);
 ex:=jsonb_build_object('reference',ref,'revision','B','client_name','Acme Developments','consultancy','Proposal SQL acceptance','content',(select content from opportunity_proposals where opportunity_id=o1),'totals','{"lines":[356250,125000],"subtotal":481250,"vat":null,"total":481250}'::jsonb,'valid_until','2027-01-02');
 begin perform finalise_proposal(t,o1,3,ex,pa,repeat('a',64),1234,r2,true);fails:=fails||'finalise reusing a stored PDF accepted;';exception when others then if sqlerrm like 'PROPOSAL_FILE%' then passes:=passes+1;else fails:=fails||'finalise reusing a stored PDF: '||sqlerrm||';';end if;end;
 code:=finalise_proposal(t,o1,3,ex,pb,repeat('a',64),1234,r2,true);
 if (code='B' and (select count(*) from opportunity_proposal_revisions where tenant_id=t)=2 and (select snapshot->'content'->>'terms' from opportunity_proposal_revisions where tenant_id=t and revision_no=1)='') then passes:=passes+1;else fails:=fails||'changed draft becomes Rev B;';end if;
 -- ===== Final copies never change =====
 begin update opportunity_proposal_revisions set sha256=repeat('b',64) where tenant_id=t;fails:=fails||'direct revision update accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct revision update: '||sqlerrm||';';end if;end;
 begin delete from opportunity_proposal_revisions where tenant_id=t;fails:=fails||'direct revision delete accepted;';exception when others then if sqlerrm like 'permission denied%' then passes:=passes+1;else fails:=fails||'direct revision delete: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 begin update opportunity_proposal_revisions set snapshot='{}' where tenant_id=t and revision_no=1;fails:=fails||'revision update even as database owner accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'revision update even as database owner: '||sqlerrm||';';end if;end;
 begin delete from opportunity_proposal_revisions where tenant_id=t and revision_no=1;fails:=fails||'revision delete even as database owner accepted;';exception when others then if sqlerrm like 'IMMUTABLE%' then passes:=passes+1;else fails:=fails||'revision delete even as database owner: '||sqlerrm||';';end if;end;
 -- ===== Stored PDFs follow the same permission =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 if (proposal_object_ok(pa) and proposal_object_ok(t||'/'||o1||'/'||gen_random_uuid()||'.pdf')) then passes:=passes+1;else fails:=fails||'commercial manager may read and store this opportunitys PDFs;';end if;
 if (not proposal_object_ok('x/y/z.pdf') and not proposal_object_ok(t||'/'||o1||'/notes.pdf') and not proposal_object_ok(t||'/'||ot||'/'||gen_random_uuid()||'.pdf') and not proposal_object_ok(pa||'/x') and not proposal_object_ok(null)) then passes:=passes+1;else fails:=fails||'odd paths are refused;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rn,'role','authenticated')::text,true); execute 'set local role authenticated';
 if (not proposal_object_ok(pa)) then passes:=passes+1;else fails:=fails||'resource manager without commercial access cannot reach the PDFs;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',w,'role','authenticated')::text,true); execute 'set local role authenticated';
 if (not proposal_object_ok(pa)) then passes:=passes+1;else fails:=fails||'employee cannot reach the PDFs;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 if (not proposal_object_ok(pa)) then passes:=passes+1;else fails:=fails||'another business cannot reach the PDFs;';end if;
 -- ===== A business without the numbering standard keeps its own way =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true); execute 'set local role authenticated';
 v:=save_proposal_draft(t2,ot,(good - 'scope') || '{"lines":[]}');
 ex:=jsonb_build_object('reference',null,'revision','A','client_name','Other Client','consultancy','Proposal SQL other','content',(select content from opportunity_proposals where opportunity_id=ot),'totals',proposal_totals('{"vat":"add_20","lines":[]}'),'valid_until','2027-01-02');
 begin perform finalise_proposal(t2,ot,1,ex,pt,repeat('a',64),1234,r3,true);fails:=fails||'finalise an incomplete draft accepted;';exception when others then if sqlerrm like 'PROPOSAL_INCOMPLETE%' then passes:=passes+1;else fails:=fails||'finalise an incomplete draft: '||sqlerrm||';';end if;end;
 v:=save_proposal_draft(t2,ot,good,1);
 ex:=jsonb_build_object('reference',null,'revision','A','client_name','Other Client','consultancy','Proposal SQL other','content',(select content from opportunity_proposals where opportunity_id=ot),'totals',proposal_totals(good),'valid_until','2027-01-02');
 code:=finalise_proposal(t2,ot,2,ex,pt,repeat('a',64),1234,r3,true);
 if (code='A' and (select reference is null from opportunity_proposal_revisions where tenant_id=t2) and (select reference is null from opportunities where id=ot) and (select count(*) from project_numbers where tenant_id=t2)=0 and (select count(*) from project_numbering_settings where tenant_id=t2)=0) then passes:=passes+1;else fails:=fails||'other business finalises without a project number and gets none;';end if;
 -- ===== Closed opportunities =====
 execute 'reset role'; perform set_config('request.jwt.claims',json_build_object('sub',rc,'role','authenticated')::text,true); execute 'set local role authenticated';
 perform set_opportunity_stage(t,o1,'lost','Price',2);
 begin perform save_proposal_draft(t,o1,good,3);fails:=fails||'draft change on a closed opportunity accepted;';exception when others then if sqlerrm like 'PROPOSAL_CLOSED%' then passes:=passes+1;else fails:=fails||'draft change on a closed opportunity: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,o1,3,ex,pb,repeat('a',64),1234,r4,true);fails:=fails||'finalise on a closed opportunity accepted;';exception when others then if sqlerrm like 'PROPOSAL_CLOSED%' then passes:=passes+1;else fails:=fails||'finalise on a closed opportunity: '||sqlerrm||';';end if;end;
 if ((select count(*) from opportunity_proposal_revisions where tenant_id=t)=2) then passes:=passes+1;else fails:=fails||'final copies stay readable after closing;';end if;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 if ((select count(*) from audit_log where tenant_id=t and record_table='opportunity_proposals')>=3 and (select count(*) from audit_log where tenant_id=t and record_table='opportunity_proposal_revisions')=2) then passes:=passes+1;else fails:=fails||'changes are in the audit trail;';end if;
  raise exception 'RESULT passes=% fails=%',passes,fails;
 end $$;
