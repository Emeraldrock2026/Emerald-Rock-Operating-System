-- Commission workflow, gates, exceptions, launch pack, programme review and close-out (migrations 0105, 0106, 0109 and 0110: review fixes, document links, delivery changes, benchmark list).
-- Made-up fixtures only (exact ...d8xx ids); the final RESULT exception, or any earlier failure, rolls everything back, helpers included.
-- Every change names an exact made-up record and business; counts are limited to the two made-up businesses; the run stops before its first write if a made-up id is already in use. Expect fails empty.
create function pg_temp.act(_u uuid) returns void language plpgsql as $$
begin execute 'reset role'; if _u is null then perform set_config('request.jwt.claims','',true); else perform set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true); execute 'set local role authenticated'; end if; end $$;
-- '' when the statement fails with the expected message, otherwise what went wrong.
create function pg_temp.refused(_what text, _sql text, _like text) returns text language plpgsql as $$
begin execute _sql; return _what||': was allowed;'; exception when others then if sqlerrm like _like then return ''; else return _what||': '||sqlerrm||';'; end if; end $$;
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d801'; t2 uuid:='00000000-0000-0000-0000-00000000d802';
 u uuid:='10000000-0000-0000-0000-00000000d801'; rc uuid:='10000000-0000-0000-0000-00000000d802'; w uuid:='10000000-0000-0000-0000-00000000d803'; o uuid:='10000000-0000-0000-0000-00000000d804';
 eu uuid:='20000000-0000-0000-0000-00000000d801'; er uuid:='20000000-0000-0000-0000-00000000d802'; ew uuid:='20000000-0000-0000-0000-00000000d803';
 c uuid:='30000000-0000-0000-0000-00000000d801'; q uuid:='50000000-0000-0000-0000-00000000d801'; q2 uuid:='50000000-0000-0000-0000-00000000d802'; pj uuid:='60000000-0000-0000-0000-00000000d801';
 rv uuid:='70000000-0000-0000-0000-00000000d801'; sg uuid:='70000000-0000-0000-0000-00000000d802'; f1 uuid:='80000000-0000-0000-0000-00000000d801'; f2 uuid:='80000000-0000-0000-0000-00000000d802';
 ts uuid:='90000000-0000-0000-0000-00000000d801'; fv uuid:='a0000000-0000-0000-0000-00000000d801'; r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; pk uuid; ac uuid;
 j jsonb; j2 jsonb; tok text; tok2 text; v int; n int; x text; passes int:=0; fails text:=''; k text;
 tq text:=quote_literal('00000000-0000-0000-0000-00000000d801'); qq text:=quote_literal('50000000-0000-0000-0000-00000000d801'); pq text:=quote_literal('60000000-0000-0000-0000-00000000d801');
 allok text:='{"logic_complete":true,"constraints_justified":true,"calendars_checked":true,"critical_path":true,"progress_to_data_date":true,"key_dates_match":true,"narrative_agrees":true,"files_match":true}';
begin
 perform pg_temp.act(null);
 -- Stop before any write if a made-up id is already in use.
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(u,rc,w,o)) or exists(select 1 from employees where id in(eu,er,ew)) or exists(select 1 from clients where id in(c)) or exists(select 1 from opportunities where id in(q,q2)) or exists(select 1 from projects where id in(pj)) or exists(select 1 from opportunity_proposal_revisions where id in(rv)) or exists(select 1 from proposal_signings where id in(sg)) or exists(select 1 from project_files where id in(f1,f2)) or exists(select 1 from timesheets where id in(ts)) or exists(select 1 from fee_variations where id in(fv)) then raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Workflow SQL acceptance','Wf SQL','WFA',true),(t2,'Workflow SQL other','Wf other','WFO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial','programmes','documents');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@wfa.test','owner_admin','active',true),(t,rc,'rmc@wfa.test','resource_manager','active',true),(t,w,'emp@wfa.test','employee','active',false),(t2,o,'owner@wfo.test','owner_admin','active',true);
 insert into employees(id,tenant_id,full_name,user_id) values(eu,t,'Olive Owner',u),(er,t,'Rae Manager',rc),(ew,t,'Wes Planner',w);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true);
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage) values(q,t,gen_random_uuid(),c,'Station tender','pricing');
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage,closed_on,close_reason) values(q2,t,gen_random_uuid(),c,'Lost tender','lost',current_date,'Price');

 -- Who may see an enquiry's workflow: directors only.
 perform pg_temp.act(w);  x:=pg_temp.refused('employee state','select commission_state('||tq||','||qq||',null)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(rc); x:=pg_temp.refused('manager state','select commission_state('||tq||','||qq||',null)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(o);  x:=pg_temp.refused('other business state','select commission_state('||tq||','||qq||',null)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 j:=commission_state(t,q,null);
 if j->>'stage'='enquiry' and j->'id'='null'::jsonb and j->'missing'='[]'::jsonb and j->'checks_missing' @> '["check:lead_named","check:need_understood"]'::jsonb and not j->'checks_missing' @> '["check:conflict_checked"]'::jsonb and (select count(*) from commissions where tenant_id=t)=0 then passes:=passes+1; else fails:=fails||'first read: '||j::text||';'; end if;
 -- Stages go in order and mandatory checks are enforced.
 x:=pg_temp.refused('skip a stage','select commission_advance('||tq||','||qq||',null,''proposal'',0,'''','''')','COMMISSION_LOCKED: stages are completed in order%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('advance without checks','select commission_advance('||tq||','||qq||',null,''onboarding'',1,'''','''')','COMMISSION_LOCKED: check:lead_named%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('unknown check','select commission_tick('||tq||','||qq||',null,''made_up'',true)','COMMISSION_CHECK%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform commission_tick(t,q,null,'lead_named',true); perform commission_tick(t,q,null,'need_understood',true);
 select version into v from commissions where opportunity_id=q;
 x:=pg_temp.refused('action without owner','select commission_update('||tq||','||qq||',null,'||v||',''Call the client'',null,null,'''')','COMMISSION_ACTION%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 v:=commission_update(t,q,null,v,'Call the client',eu,current_date+2,'Email of 23/12');
 j:=commission_state(t,q,null);
 if j->>'action'='Call the client' and j->>'action_owner_id'=eu::text and j->>'evidence'='Email of 23/12' and (j->>'version')::int=v then passes:=passes+1; else fails:=fails||'action: '||j::text||';'; end if;
 x:=pg_temp.refused('stale advance','select commission_advance('||tq||','||qq||',null,''onboarding'','||(v-1)||','''','''')','STALE_RECORD%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 j:=commission_advance(t,q,null,'onboarding',v,'',''); v:=(j->>'version')::int;
 if j->>'stage'='onboarding' and (select count(*) from commission_events e join commissions k on k.id=e.commission_id where k.opportunity_id=q and e.action='advance' and e.from_stage='enquiry' and e.to_stage='onboarding' and e.actor_id=u)=1 then passes:=passes+1; else fails:=fails||'advance audited;'; end if;
 -- PWR01 (migration 0112): moving on replaces the leftover action with the new stage's default, keeps the owner, sets a due date, and records what it replaced.
 j:=commission_state(t,q,null);
 if j->>'action'=commission_default_action('onboarding') and j->>'action_owner_id'=eu::text and j->>'action_due'=(tenant_today(t)+7)::text and j->>'evidence'=''
    and exists (select 1 from jsonb_array_elements(j->'events') e where e.value->>'action'='advance' and e.value#>>'{detail,replaced_action}'='Call the client') then passes:=passes+1; else fails:=fails||'default action after a move: '||j::text||';'; end if;
 j:=commission_overview(t);
 if jsonb_array_length(j)=1 and j#>>'{0,stage}'='onboarding' and j#>>'{0,opportunity_id}'=q::text and j#>>'{0,action}'=commission_default_action('onboarding') and j#>>'{0,owner_id}'=eu::text then passes:=passes+1; else fails:=fails||'overview for a director: '||j::text||';'; end if;
 perform pg_temp.act(w); if commission_overview(t)='[]'::jsonb then passes:=passes+1; else fails:=fails||'overview shown to an employee with no project;'; end if;
 perform pg_temp.act(o); if commission_overview(t)='[]'::jsonb then passes:=passes+1; else fails:=fails||'overview shown to another business;'; end if;
 perform pg_temp.act(u);
 -- Onboarding: no linked form. Only a director's written exception gets past, and it is kept with what it stood in for.
 perform commission_tick(t,q,null,'entity_checked',true); perform commission_tick(t,q,null,'contacts_named',true);
 x:=pg_temp.refused('no registration','select commission_advance('||tq||','||qq||',null,''proposal'','||v||','''','''')','COMMISSION_LOCKED: registration%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('short exception','select commission_advance('||tq||','||qq||',null,''proposal'','||v||','''',''ok'')','COMMISSION_REASON%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- An exception stands in for the missing form only: a mandatory check still has to be ticked.
 x:=pg_temp.refused('exception with an unticked mandatory check','select commission_advance('||tq||','||qq||',null,''proposal'','||v||','''',''Existing client; details held from the last commission and checked by phone.'')','COMMISSION_LOCKED: check:po_route%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform commission_tick(t,q,null,'po_route',true);
 j:=commission_advance(t,q,null,'proposal',v,'','Existing client; details held from the last commission and checked by phone.'); v:=(j->>'version')::int;
 if (select e.detail->'waived' = '["registration"]'::jsonb and e.reason like 'Existing client%' from commission_events e join commissions k on k.id=e.commission_id where k.opportunity_id=q and e.action='exception') then passes:=passes+1; else fails:=fails||'exception not recorded with what it waived;'; end if;
 -- Proposal: a final copy and internal approval are hard requirements; an exception cannot stand in for them.
 x:=pg_temp.refused('no final copy','select commission_advance('||tq||','||qq||',null,''appointment'','||v||','''',''A long enough reason to be an exception.'')','COMMISSION_LOCKED: final_copy, internal_approval%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null);
 insert into opportunity_proposal_revisions(id,tenant_id,opportunity_id,revision_no,revision_code,snapshot,basis,storage_path,sha256,size_bytes,request_id) values(rv,t,q,1,'A','{"revision":"A","content":{"scope":"Tender planning support","commission":{"total_qty":8800,"rate":7500,"dates":{"commencement":"2027-01-04","completion":"2027-02-01"},"stages":[{"label":"Stage 1","title":"Tender programme","scope":"Build the tender programme","deliverable":"Programme and narrative","qty":0,"rate":7500}]}}}','{}',t||'/'||q||'/'||rv||'.pdf',repeat('a',64),10,gen_random_uuid());
 insert into proposal_signings(id,tenant_id,opportunity_id,revision_id,request_id,status,revision_code,signer_name,signer_email) values(sg,t,q,rv,gen_random_uuid(),'review','A','Pat Lee','pat@acme.test');
 perform pg_temp.act(u);
 if commission_state(t,q,null)->'missing'='["internal_approval"]'::jsonb then passes:=passes+1; else fails:=fails||'awaiting approval: '||(commission_state(t,q,null)->'missing')::text||';'; end if;
 perform pg_temp.act(null); update proposal_signings set status='approved' where id=sg and tenant_id=t; perform pg_temp.act(u);
 foreach k in array array['scope_checked','fee_checked','terms_checked','internal_approval'] loop perform commission_tick(t,q,null,k,true); end loop;
 j:=commission_advance(t,q,null,'appointment',v,'',''); v:=(j->>'version')::int;
 -- Rejected and revised: going back needs a reason and clears the checks so they are done again.
 x:=pg_temp.refused('back without reason','select commission_advance('||tq||','||qq||',null,''proposal'','||v||','''','''')','COMMISSION_REASON%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 j:=commission_advance(t,q,null,'proposal',v,'Client rejected Rev A and asked for a revised scope',''); v:=(j->>'version')::int;
 if j->>'stage'='proposal' and jsonb_array_length(commission_state(t,q,null)->'checks_missing')=4 and (select count(*) from commission_events e join commissions k on k.id=e.commission_id where k.opportunity_id=q and e.action='back')=1 then passes:=passes+1; else fails:=fails||'back to proposal;'; end if;
 foreach k in array array['scope_checked','fee_checked','terms_checked','internal_approval'] loop perform commission_tick(t,q,null,k,true); end loop;
 j:=commission_advance(t,q,null,'appointment',v,'',''); v:=(j->>'version')::int;
 -- Appointment: signed copy, received purchase order and the project. The project cannot be waived; a demo signature never counts.
 x:=pg_temp.refused('no project even with exception','select commission_advance('||tq||','||qq||',null,''mobilisation'','||v||','''',''A long enough reason to be an exception.'')','COMMISSION_LOCKED: project%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null);
 insert into projects(id,tenant_id,reference,name,client_id,status,start_date,planned_finish_date) values(pj,t,'WFA-0001','Station tender',c,'draft',current_date,current_date+30);
 update proposal_signings set status='signed',signed_on=current_date,signed_pdf_path='x/'||sg,demo=true,method='docusign' where id=sg and tenant_id=t;
 perform pg_temp.act(u);
 j:=commission_state(t,q,null);
 if j->'missing'='["signed","purchase_order","project"]'::jsonb and (j#>>'{facts,signed_demo}')::boolean then passes:=passes+1; else fails:=fails||'demo signature counted: '||(j->'missing')::text||';'; end if;
 -- On hold: reason needed, nothing advances, audited.
 x:=pg_temp.refused('hold without reason','select commission_hold('||tq||','||qq||',null,'||v||',true,'''')','COMMISSION_REASON%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 v:=commission_hold(t,q,null,v,true,'Client funding decision awaited');
 x:=pg_temp.refused('advance on hold','select commission_advance('||tq||','||qq||',null,''mobilisation'','||v||','''',''A long enough reason to be an exception.'')','COMMISSION_ON_HOLD%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- Recording the issue of the proposal follows the workflow too: refused while the commission is on hold (migration 0110).
 x:=pg_temp.refused('issue recorded while on hold','select record_signing_issue('||tq||','||quote_literal(sg)||','||(select version from proposal_signings where id=sg)||',current_date,null,'''')','PROPOSAL_HOLD%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 v:=commission_hold(t,q,null,v,false,'');
 perform pg_temp.act(null); update proposal_signings set demo=false,method='manual',po_state='received',po_number='PO-771' where id=sg and tenant_id=t;
 update opportunities set stage='won',closed_on=current_date,project_id=pj,final_fee=6600,final_budget_hours=88 where id=q and tenant_id=t; perform pg_temp.act(u);
 foreach k in array array['signed_matches','po_reconciled','appointment_confirmed'] loop perform commission_tick(t,q,null,k,true); end loop;
 if commission_state(t,q,null)->'missing'='[]'::jsonb then passes:=passes+1; else fails:=fails||'signed and PO not recognised;'; end if;
 j:=commission_advance(t,q,null,'mobilisation',v,'',''); v:=(j->>'version')::int;
 if j->>'stage'='mobilisation' and (select project_id=pj and opportunity_id=q from commissions where opportunity_id=q) and (select count(*) from commissions where tenant_id=t)=1 then passes:=passes+1; else fails:=fails||'mobilisation / one record;'; end if;

 -- Mobilisation: allocated team only.
 perform pg_temp.act(w); x:=pg_temp.refused('unassigned employee','select commission_state('||tq||',null,'||pq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select count(*) from commissions where tenant_id in(t,t2))=0 and (select count(*) from commission_events where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'unassigned employee read rows;'; end if;
 perform pg_temp.act(null); insert into project_team(tenant_id,project_id,employee_id,project_role) values(t,pj,ew,'viewer'),(t,pj,er,'project_admin');
 perform pg_temp.act(w);
 j:=commission_state(t,null,pj);
 if j->>'stage'='mobilisation' and j->'opportunity_id'='null'::jsonb and not (j->'facts' ? 'po_number') and not (j->'facts' ? 'signed') and not (j->>'can_act')::boolean and not (j->>'pipeline')::boolean
    and not exists (select 1 from jsonb_array_elements(j->'events') e where e.value->>'to' in ('enquiry','onboarding','proposal','appointment') or e.value->>'from' in ('enquiry','onboarding','proposal','appointment'))
    and (select count(*) from commission_events where tenant_id in(t,t2))=0 and (select count(*) from commissions where tenant_id in(t,t2))=0 and (select count(*) from commission_checks where tenant_id in(t,t2))=0
    and j->>'action'=commission_default_action('mobilisation') and j->>'evidence'='' and j->>'action_owner_id'=eu::text and commission_overview(t)#>>'{0,stage}'='mobilisation' and commission_overview(t)#>'{0,opportunity_id}'='null'::jsonb and j::text not like '%Obtain the signed copy%' and j::text not like '%Call the client%' and j::text not like '%Email of 23/12%' and j::text not like '%funding decision%' and j::text not like '%Existing client%' then passes:=passes+1; else fails:=fails||'assigned viewer sees too much or too little: '||j::text||';'; end if;
 -- The action and evidence recorded before the project were cleared on moving to mobilisation; the director still has the full history.
 perform pg_temp.act(u); j:=commission_state(t,q,null);
 if j->>'action'=commission_default_action('mobilisation') and j->>'evidence'='' and exists (select 1 from jsonb_array_elements(j->'events') e where e.value->>'action'='exception') and (select count(*) from commission_events where tenant_id in(t,t2))>=6 then passes:=passes+1; else fails:=fails||'director history after mobilisation: '||j::text||';'; end if;
 perform pg_temp.act(w);
 x:=pg_temp.refused('viewer issues pack','select issue_launch_pack('||tq||','||pq||',''{"scope":"s","deliverables":"d"}'',0)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('viewer advances','select commission_advance('||tq||',null,'||pq||',''delivery'','||v||','''','''')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(rc);
 x:=pg_temp.refused('pack without scope','select issue_launch_pack('||tq||','||pq||',''{"scope":"","deliverables":"d"}'',0)','COMMISSION_TEXT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 n:=issue_launch_pack(t,pj,'{"scope":"Tender programme","deliverables":"Programme, narrative","risks":"Late information","standards":"ERC planning standard","budget_qty":8800,"start":"2027-01-04","finish":"2027-02-01"}',0);
 select id into pk from commission_launch_packs where project_id=pj and version_no=1;
 if n=1 and (select content->>'budget_qty'='8800' and not content ? 'fee' from commission_launch_packs where id=pk) then passes:=passes+1; else fails:=fails||'launch pack;'; end if;
 perform commission_tick(t,null,pj,'team_allocated',true); perform commission_tick(t,null,pj,'pack_issued',true); perform commission_tick(t,null,pj,'pack_acknowledged',true);
 x:=pg_temp.refused('unacknowledged','select commission_advance('||tq||',null,'||pq||',''delivery'','||(commission_state(t,null,pj)->>'version')::int||','''','''')','COMMISSION_LOCKED: project_active%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform acknowledge_launch_pack(t,pk);
 perform pg_temp.act(u); x:=pg_temp.refused('owner not on team acknowledges','select acknowledge_launch_pack('||tq||','||quote_literal(pk)||')','LAUNCH_PACK_TEAM%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null); update projects set status='active' where id=pj and tenant_id=t;
 perform pg_temp.act(rc);
 if commission_state(t,null,pj)->'missing'='["acknowledgements"]'::jsonb then passes:=passes+1; else fails:=fails||'acknowledgements gate: '||(commission_state(t,null,pj)->'missing')::text||';'; end if;
 perform pg_temp.act(w); perform acknowledge_launch_pack(t,pk); perform acknowledge_launch_pack(t,pk);
 if (select count(*) from commission_launch_acks where pack_id=pk)=2 then passes:=passes+1; else fails:=fails||'acknowledgements;'; end if;
 perform pg_temp.act(rc);
 j:=commission_advance(t,null,pj,'delivery',(commission_state(t,null,pj)->>'version')::int,'','');
 if j->>'stage'='delivery' then passes:=passes+1; else fails:=fails||'manager could not start delivery;'; end if;
 x:=pg_temp.refused('manager goes back before the project','select commission_advance('||tq||',null,'||pq||',''proposal'','||(j->>'version')||',''Going back to pricing'','''')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- Programme register: typed programmes need an approved integrity review, keep their identity and never replace another type.
 perform pg_temp.act(null); insert into project_modules(tenant_id,project_id,module_id) values(t,pj,'programmes'),(t,pj,'documents');
 insert into project_files(id,tenant_id,project_id,module_id,title) values(f1,t,pj,'programmes','Accepted'),(f2,t,pj,'programmes','Target');
 insert into project_file_versions(tenant_id,file_id,version_no,storage_path,file_name) values(t,f1,1,t||'/'||pj||'/programmes/'||f1||'/a.xer','a.xer');
 perform pg_temp.act(rc);
 insert into project_records(tenant_id,project_id,module_id,status,title,fields) values(t,pj,'programmes','draft','Accepted programme',jsonb_build_object('kind','accepted','programme_id','PRG-1','revision','A','file_id',f1,'file_version',1)) returning id into r1;
 x:=pg_temp.refused('inserted as issued','insert into project_records(tenant_id,project_id,module_id,title,status,fields) values('||tq||','||pq||',''programmes'',''Sneak'',''submitted'',''{"kind":"accepted"}'')','PROGRAMME_REVIEW%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('bad type','insert into project_records(tenant_id,project_id,module_id,status,title,fields) values('||tq||','||pq||',''programmes'',''draft'',''Bad'',''{"kind":"guess"}'')','PROGRAMME_KIND%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('issued unreviewed','update project_records set status=''submitted'' where id='||quote_literal(r1)||' and tenant_id='||tq,'PROGRAMME_REVIEW%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('author reviews own','select review_programme('||tq||','||quote_literal(r1)||',1,'||quote_literal(allok)||',true,'''')','PROGRAMME_REVIEW: a programme is reviewed by someone other%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(w); x:=pg_temp.refused('viewer reviews','select review_programme('||tq||','||quote_literal(r1)||',1,'||quote_literal(allok)||',true,'''')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(u);
 x:=pg_temp.refused('approved with a failed item','select review_programme('||tq||','||quote_literal(r1)||',1,'||quote_literal(replace(allok,'"critical_path":true','"critical_path":false'))||',true,'''')','PROGRAMME_REVIEW: every item%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform review_programme(t,r1,1,replace(allok,'"critical_path":true','"critical_path":false')::jsonb,false,'Critical path is broken at handover');
 x:=pg_temp.refused('issued after a returned review','update project_records set status=''submitted'' where id='||quote_literal(r1)||' and tenant_id='||tq,'PROGRAMME_REVIEW%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform review_programme(t,r1,1,allok::jsonb,true,'');
 update project_records set status='current' where id=r1 and tenant_id=t and version=1;
 if (select status='current' from project_records where id=r1) and (select count(*) from programme_reviews where record_id=r1)=2 then passes:=passes+1; else fails:=fails||'reviewed programme not issued;'; end if;
 x:=pg_temp.refused('identity changed','update project_records set fields=fields||''{"kind":"target"}'' where id='||quote_literal(r1)||' and tenant_id='||tq,'PROGRAMME_IDENTITY%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 insert into project_records(tenant_id,project_id,module_id,status,title,fields) values(t,pj,'programmes','draft','Target programme',jsonb_build_object('kind','target','programme_id','PRG-1','revision','T1','file_id',f2,'file_version',1)) returning id into r2;
 perform review_programme(t,r2,1,allok::jsonb,true,'');
 if (select self_review from programme_reviews where record_id=r2) then passes:=passes+1; else fails:=fails||'own review by an Owner/Admin not marked;'; end if;
 update project_records set status='current' where id=r2 and tenant_id=t;
 if (select status from project_records where id=r1)='current' and (select status from project_records where id=r2)='current' then passes:=passes+1; else fails:=fails||'target programme superseded the accepted one;'; end if;
 insert into project_records(tenant_id,project_id,module_id,status,title,fields) values(t,pj,'programmes','draft','Accepted programme B',jsonb_build_object('kind','accepted','programme_id','PRG-1','revision','B','file_id',f1,'file_version',1)) returning id into r3;
 perform review_programme(t,r3,1,allok::jsonb,true,''); update project_records set status='current' where id=r3 and tenant_id=t;
 if (select status from project_records where id=r1)='superseded' and (select status from project_records where id=r2)='current' and (select fields->>'revision' from project_records where id=r1)='A' then passes:=passes+1; else fails:=fails||'same-type supersede;'; end if;
 -- PWR08 (migration 0112): the same programme, type and revision is registered once; another type with the same letter is its own chain.
 x:=pg_temp.refused('same programme, type and revision twice','insert into project_records(tenant_id,project_id,module_id,status,title,fields) values('||tq||','||pq||',''programmes'',''draft'',''Again'',''{"kind":"accepted","programme_id":"prg-1 ","revision":"b"}'')','PROGRAMME_DUPLICATE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- Review fixes: a type cannot be added after issue, and an approved review covers exactly what was reviewed.
 insert into project_records(tenant_id,project_id,module_id,status,title,fields) values(t,pj,'programmes','draft','Untyped note','{}'::jsonb) returning id into r4;
 update project_records set status='submitted' where id=r4 and tenant_id=t;
 if (select status from project_records where id=r4)='submitted' then passes:=passes+1; else fails:=fails||'untyped record could not be issued as before;'; end if;
 x:=pg_temp.refused('type added after issue','update project_records set fields=fields||''{"kind":"accepted"}'' where id='||quote_literal(r4)||' and tenant_id='||tq,'PROGRAMME_REVIEW%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 insert into project_records(tenant_id,project_id,module_id,status,title,fields) values(t,pj,'programmes','draft','Impact programme',jsonb_build_object('kind','impact','programme_id','PRG-1','revision','I1','file_id',f2,'file_version',1)) returning id into r5;
 -- Document links: only a stored version of a file on this project.
 update project_records set fields=fields||jsonb_build_object('pdf_doc',f1::text||':1','narrative_doc',f1::text||':1') where id=r5 and tenant_id=t;
 if (select fields->>'pdf_doc' from project_records where id=r5)=f1::text||':1' then passes:=passes+1; else fails:=fails||'document link not saved;'; end if;
 x:=pg_temp.refused('link to a version that does not exist','update project_records set fields=fields||'||quote_literal(jsonb_build_object('correspondence_doc',f1::text||':9')::text)||'::jsonb where id='||quote_literal(r5)||' and tenant_id='||tq,'PROGRAMME_DOCUMENT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('link to a file on another project','update project_records set fields=fields||''{"pdf_doc":"80000000-0000-0000-0000-00000000d8ff:1"}''::jsonb where id='||quote_literal(r5)||' and tenant_id='||tq,'PROGRAMME_DOCUMENT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('typed text as a link','update project_records set fields=fields||''{"pdf_doc":"see email"}''::jsonb where id='||quote_literal(r5)||' and tenant_id='||tq,'PROGRAMME_DOCUMENT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform review_programme(t,r5,(select version from project_records where id=r5),allok::jsonb,true,'');
 x:=pg_temp.refused('issued with changes made in the same step','update project_records set status=''submitted'', title=''Impact programme, changed'' where id='||quote_literal(r5)||' and tenant_id='||tq,'PROGRAMME_REVIEW%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('issued with fields changed in the same step','update project_records set status=''submitted'', fields=fields||''{"planned_completion":"2027-09-01"}''::jsonb where id='||quote_literal(r5)||' and tenant_id='||tq,'PROGRAMME_REVIEW%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 update project_records set status='submitted' where id=r5 and tenant_id=t;
 if (select status from project_records where id=r5)='submitted' then passes:=passes+1; else fails:=fails||'reviewed programme could not be issued by a status-only change;'; end if;
 x:=pg_temp.refused('review edited','update programme_reviews set outcome=''approved'' where tenant_id='||tq||' and record_id='||quote_literal(r1),'permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;

 -- Delivery to close-out.
 perform pg_temp.act(rc);
 foreach k in array array['programmes_registered','integrity_reviewed','changes_recorded'] loop perform commission_tick(t,null,pj,k,true); end loop;
 j:=commission_advance(t,null,pj,'closeout',(commission_state(t,null,pj)->>'version')::int,'','');
 perform pg_temp.act(w); x:=pg_temp.refused('viewer saves close-out','select save_closeout('||tq||','||pq||',1,''{}'')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(rc);
 x:=pg_temp.refused('handover file from elsewhere','select save_closeout('||tq||','||pq||',1,''{"handover":[{"file_id":"80000000-0000-0000-0000-00000000d8ff","version_no":1}]}'')','CLOSEOUT_FILE%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('debrief date without findings','select save_closeout('||tq||','||pq||',1,''{"debrief":{"held_on":"2027-02-02"}}'')','CLOSEOUT_DEBRIEF%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 n:=save_closeout(t,pj,(select version from commission_closeouts where project_id=pj),jsonb_build_object('handover',jsonb_build_array(jsonb_build_object('file_id',f1,'version_no',1)),'feedback_requested_on','2027-02-03','testimonial','consented','testimonial_note','Pat Lee agreed by email',
   'debrief',jsonb_build_object('held_on','2027-02-02','went_well','Early strategy workshop','improve','Information arrived late','lessons','Agree an information schedule at the start')));
 if (select handover->0->>'file_id'=f1::text and testimonial='consented' and debrief->>'held_on'='2027-02-02' from commission_closeouts where project_id=pj) then passes:=passes+1; else fails:=fails||'close-out saved;'; end if;
 -- PWR06 (migration 0112): the launch pack can be filled from the accepted proposal copy, without any fee or rate.
 j:=commission_launch_prefill(t,pj);
 if j->>'scope' like '%Tender planning support%' and j->>'scope' like '%Stage 1 – Tender programme: Build the tender programme%' and j->>'deliverables'='Stage 1: Programme and narrative' and (j->>'budget_qty')::int=8800 and j->>'start'='2027-01-04'
    and not j ? 'rate' and j::text not like '%7500%' then passes:=passes+1; else fails:=fails||'launch prefill: '||j::text||';'; end if;
 perform pg_temp.act(w); x:=pg_temp.refused('viewer reads the launch prefill','select commission_launch_prefill('||tq||','||pq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- PWR09 (migration 0112): a handover link is made by a person, lists only the ticked file versions, takes feedback once, expires and can be withdrawn.
 x:=pg_temp.refused('viewer makes a handover link','select create_commission_handover('||tq||','||pq||',''Pat Lee'',14,true,true)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(rc);
 x:=pg_temp.refused('handover link without confirmation','select create_commission_handover('||tq||','||pq||',''Pat Lee'',14,true,false)','HANDOVER_CONFIRM%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('handover link for too long','select create_commission_handover('||tq||','||pq||',''Pat Lee'',90,true,true)','HANDOVER_DAYS%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 j:=create_commission_handover(t,pj,'Pat Lee',14,true,true); tok:=j->>'token';
 if tok ~ '^[0-9a-f]{64}$' and (select count(*) from commission_handovers where tenant_id in(t,t2))=1 and (select files->0->>'file_name'='a.xer' and jsonb_array_length(files)=1 and feedback is null from commission_handovers where tenant_id=t and id=(j->>'id')::uuid) then passes:=passes+1; else fails:=fails||'handover link made;'; end if;
 x:=pg_temp.refused('signed-in person uses the client side','select commission_handover_open('||quote_literal(tok)||')','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('link fingerprint read','select token_hash from commission_handovers where tenant_id='||tq,'permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('handover link written directly','update commission_handovers set recipient_name=''x'' where tenant_id='||tq||' and id='||quote_literal(j->>'id'),'permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null);
 j2:=commission_handover_open(tok);
 if j2->>'state'='open' and jsonb_array_length(j2->'files')=1 and j2#>>'{files,0,file_name}'='a.xer' and j2::text not like '%'||f1::text||'%' and j2::text not like '%'||t::text||'%' and (j2->>'answered')::boolean=false then passes:=passes+1; else fails:=fails||'handover open: '||j2::text||';'; end if;
 if commission_handover_file(tok,0)->>'path'=t||'/'||pj||'/programmes/'||f1||'/a.xer' and commission_handover_file(tok,1) is null and commission_handover_file(repeat('0',64),0) is null and commission_handover_open(repeat('0',64))->>'state'='unavailable' then passes:=passes+1; else fails:=fails||'handover file: only the ticked version;'; end if;
 x:=commission_handover_answer(tok,'{"name":"P"}')||','||commission_handover_answer(tok,'{"name":"Pat Lee","rating":"5","comments":"Clear programme","testimonial":"yes","testimonial_text":"Happy to be quoted"}');
 x:=x||','||commission_handover_answer(tok,'{"name":"Pat Lee","rating":"1"}');
 if x='check,submitted,answered' and (select feedback->>'rating'='5' and feedback->>'testimonial'='yes' and downloads=1 from commission_handovers where tenant_id=t and id=(j->>'id')::uuid)
    and (select testimonial='consented' and testimonial_note='Pat Lee agreed by email' from commission_closeouts where project_id=pj) then passes:=passes+1; else fails:=fails||'handover feedback once, close-out untouched;'; end if;
 perform pg_temp.act(rc);
 j2:=create_commission_handover(t,pj,'Pat Lee',7,false,true); tok2:=j2->>'token';
 perform pg_temp.act(null);
 if commission_handover_open(tok)->>'state'='unavailable' and commission_handover_file(tok,0) is null and commission_handover_open(tok2)->>'state'='open' and commission_handover_answer(tok2,'{"name":"Pat Lee","rating":"4"}')='unavailable' then passes:=passes+1; else fails:=fails||'a newer link did not cancel the earlier one;'; end if;
 perform pg_temp.act(rc);
 x:=pg_temp.refused('withdraw without a reason','select revoke_commission_handover('||tq||','||quote_literal(j2->>'id')||','''')','HANDOVER_REASON%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform revoke_commission_handover(t,(j2->>'id')::uuid,'Sent to the wrong person');
 perform pg_temp.act(null);
 if commission_handover_open(tok2)->>'state'='unavailable' and commission_handover_file(tok2,0) is null then passes:=passes+1; else fails:=fails||'withdrawn link still works;'; end if;
 perform pg_temp.act(o); if (select count(*) from commission_handovers where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'other business read handover links;'; end if;
 perform pg_temp.act(rc);
 x:=pg_temp.refused('action without owner','select save_closeout_action('||tq||','||pq||',''Agree schedule'',null,null)','COMMISSION_INPUT%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 ac:=save_closeout_action(t,pj,'Agree an information schedule at kick-off',ew,current_date+14);
 x:=pg_temp.refused('manager closes commercial','select close_commercial('||tq||','||pq||','||n||',''All invoiced'',true)','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager reads the closing commercial note','select commercial_note from commission_closeouts','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager reads delivery changes','select commission_delivery('||tq||','||pq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager reads the benchmark list','select commission_benchmarks('||tq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('benchmark column','select benchmark from commission_closeouts','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('manager reads benchmark','select commission_benchmark_read('||tq||','||pq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(w); perform set_closeout_action_done(t,ac,true);
 if (select done_at is not null and done_by=w from commission_actions where id=ac) and (select count(*) from commission_closeouts where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'owner closes own action / viewer reads close-out;'; end if;
 perform pg_temp.act(u);
 if commission_state(t,null,pj)->'missing'='["commercial_close"]'::jsonb then passes:=passes+1; else fails:=fails||'close-out gate: '||(commission_state(t,null,pj)->'missing')::text||';'; end if;
 x:=pg_temp.refused('commercial close unconfirmed','select close_commercial('||tq||','||pq||','||n||',''All invoiced'',false)','COMMISSION_CONFIRM%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 n:=close_commercial(t,pj,n,'All hours invoiced; no retention; nothing outstanding',true);
 perform pg_temp.act(null);
 begin insert into timesheets(id,tenant_id,employee_id,week_start,status) values(ts,t,ew,date_trunc('week',current_date)::date,'draft');
   insert into timesheet_lines(tenant_id,timesheet_id,work_date,kind,project_id,actual_hours) values(t,ts,date_trunc('week',current_date)::date,'project_chargeable',pj,24),(t,ts,date_trunc('week',current_date)::date+1,'project_chargeable',pj,23),(t,ts,date_trunc('week',current_date)::date+2,'project_chargeable',pj,24),(t,ts,date_trunc('week',current_date)::date+3,'project_chargeable',pj,23);
   update timesheets set status='submitted',submitted_at=now(),submitted_by=w where id=ts and tenant_id=t; update timesheets set status='approved',decided_at=now(),decided_by=u where id=ts and tenant_id=t;
 exception when others then fails:=fails||'timesheet fixture: '||sqlerrm||';'; end;
 begin insert into project_fee_agreements(tenant_id,project_id,basis,original_fee,original_hours) values(t,pj,'hourly',6600,88);
   insert into fee_variations(id,tenant_id,project_id,reference,request_id,title,request_details,requested_by,requested_on,price,extra_hours,status,approved_price,approved_hours,decided_on)
     values(fv,t,pj,'WFA-0001-FV-001',gen_random_uuid(),'Second tender option','Client asked for a second phasing option after the workshop.','Pat Lee',current_date,600,8,'approved',600,8,current_date);
 exception when others then fails:=fails||'variation fixture: '||sqlerrm||';'; end;
 perform pg_temp.act(u);
 -- Delivery changes: the reason for each variation, and approved hours and fee against hours worked, for directors only.
 j:=commission_delivery(t,pj);
 if (j->>'original_hours')::numeric=88 and (j->>'original_fee')::numeric=6600 and (j->>'actual_hours')::numeric=94 and jsonb_array_length(j->'changes')=1 and j#>>'{changes,0,reason}' like 'Client asked for a second phasing option%'
    and (j#>>'{changes,0,approved_hours}')::numeric=8 and j#>>'{changes,0,status}'='approved' then passes:=passes+1; else fails:=fails||'delivery changes: '||j::text||';'; end if;
 if commission_benchmarks(t)='[]'::jsonb and commission_benchmark_read(t,pj)->>'commercial_note' like 'All hours invoiced%' then passes:=passes+1; else fails:=fails||'benchmark list before archive / closing note;'; end if;
 foreach k in array array['handover_selected','debrief_held','commercial_closed'] loop perform commission_tick(t,null,pj,k,true); end loop;
 j:=commission_advance(t,null,pj,'archive',(commission_state(t,null,pj)->>'version')::int,'','');
 j:=commission_benchmark_read(t,pj);
 if (j#>>'{frozen,estimated_hours}')::numeric=88 and (j#>>'{frozen,actual_hours}')::numeric=94 and (j#>>'{frozen,estimated_fee}')::numeric=6600 and j#>>'{frozen,outcome}'='won' and (select archived_at is not null from commission_closeouts where project_id=pj) then passes:=passes+1; else fails:=fails||'benchmark: '||j::text||';'; end if;
 j:=commission_benchmarks(t);
 if jsonb_array_length(j)=1 and j#>>'{0,reference}'='WFA-0001' and j#>>'{0,client}'='Acme Developments' and (j#>>'{0,benchmark,estimated_hours}')::numeric=88 and (j#>>'{0,benchmark,approved_variation_hours}')::numeric=8 then passes:=passes+1; else fails:=fails||'benchmark list: '||j::text||';'; end if;
 perform pg_temp.act(o);
 x:=pg_temp.refused('other business reads the benchmark list','select commission_benchmarks('||tq||')','NOT_AUTHORISED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if commission_benchmarks(t2)='[]'::jsonb then passes:=passes+1; else fails:=fails||'other business benchmark list not empty;'; end if;
 perform pg_temp.act(u);
 -- Archive is read-only.
 x:=pg_temp.refused('archived update','select commission_update('||tq||',null,'||pq||','||(commission_state(t,null,pj)->>'version')::int||',''x'',null,null,'''')','COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('archived back','select commission_advance('||tq||',null,'||pq||',''delivery'','||(commission_state(t,null,pj)->>'version')::int||',''Reopen for more work'','''')','COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('archived close-out','select save_closeout('||tq||','||pq||','||(select version from commission_closeouts where project_id=pj)||',''{}'')','COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('archived pack','select issue_launch_pack('||tq||','||pq||',''{"scope":"s","deliverables":"d"}'',1)','COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- PWR05 (migration 0112): the archive shows on the project itself and the project is read-only on direct paths; reading still works.
 if (select status from projects where id=pj)='archived' and commission_overview(t)#>>'{0,stage}'='archive' and commission_overview(t)#>>'{0,action}'='' and commission_overview(t)#>'{0,due}'='null'::jsonb then passes:=passes+1; else fails:=fails||'archive not shown on the project: '||commission_overview(t)::text||';'; end if;
 x:=pg_temp.refused('archived project edited directly','update projects set name=''Changed'' where id='||pq||' and tenant_id='||tq,'COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('archived project reopened directly','update projects set status=''draft'' where id='||pq||' and tenant_id='||tq,'COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('archived team changed directly','delete from project_team where project_id='||pq||' and tenant_id='||tq,'COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('archived record changed directly','update project_records set title=''Changed'' where id='||quote_literal(r5)||' and tenant_id='||tq,'COMMISSION_ARCHIVED%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('handover link after archive without files check','select create_commission_handover('||tq||','||pq||',''Pat Lee'',14,true,false)','HANDOVER_CONFIRM%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select count(*) from project_records where tenant_id=t and project_id=pj)>=5 and (select count(*) from project_team where tenant_id=t and project_id=pj)=2 and jsonb_array_length(commission_state(t,null,pj)->'events')>0 then passes:=passes+1; else fails:=fails||'archived history not readable;'; end if;
 -- Lost: the reason stays with the enquiry and the workflow cannot move on.
 j:=commission_state(t,q2,null);
 if j->'missing' @> '["closed"]'::jsonb and j#>>'{facts,close_reason}'='Price' and j#>>'{facts,opp_stage}'='lost' then passes:=passes+1; else fails:=fails||'lost enquiry: '||j::text||';'; end if;
 perform commission_tick(t,q2,null,'lead_named',true); perform commission_tick(t,q2,null,'need_understood',true);
 x:=pg_temp.refused('lost advances','select commission_advance('||tq||','||quote_literal(q2)||',null,''onboarding'',1,'''','''')','COMMISSION_LOCKED: closed%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 -- History is kept as written; nothing is writable directly; another business sees nothing.
 x:=pg_temp.refused('direct stage write','update commissions set stage=''archive'' where tenant_id='||tq||' and project_id='||pq,'permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('direct check write','insert into commission_checks(tenant_id,commission_id,stage,item_key) select tenant_id,id,''archive'',''x'' from commissions where tenant_id='||tq||' and project_id='||pq||' limit 1','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 perform pg_temp.act(null);
 x:=pg_temp.refused('history edit','update commission_events set reason=''changed'' where tenant_id='||tq||' and id='||quote_literal((select e.id from commission_events e where e.tenant_id=t order by e.occurred_at,e.id limit 1)),'APPEND_ONLY%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 if (select stage from opportunities where id=q)='won' and (select status from projects where id=pj)='archived' then passes:=passes+1; else fails:=fails||'workflow changed the enquiry or did not archive the project;'; end if;
 perform pg_temp.act(o);
 if (select count(*) from commissions where tenant_id in(t,t2))+(select count(*) from commission_events where tenant_id in(t,t2))+(select count(*) from commission_launch_packs where tenant_id in(t,t2))+(select count(*) from programme_reviews where tenant_id in(t,t2))+(select count(*) from commission_actions where tenant_id in(t,t2))+(select count(*) from commission_closeouts where tenant_id in(t,t2))+(select count(*) from commission_handovers where tenant_id in(t,t2))=0 then passes:=passes+1; else fails:=fails||'other business read rows;'; end if;
 perform pg_temp.act(null);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
