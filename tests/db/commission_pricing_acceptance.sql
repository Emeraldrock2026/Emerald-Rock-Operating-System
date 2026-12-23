-- Commission pricing, master settings, agreement text and stage guidance (migrations 0104 and 0109: schedule required, VAT rate, Schedule 1 dates, proposal stage gate).
-- Made-up fixtures only (two businesses, exact ...d7xx ids); the final RESULT exception, or any earlier failure, rolls everything back. Every change names an exact made-up record and business; counts are limited to the two made-up businesses; the run stops before its first write if a made-up id is already in use. Run through the privileged database query tool. Expect fails empty.
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000d701'; t2 uuid:='00000000-0000-0000-0000-00000000d702';
 u uuid:='10000000-0000-0000-0000-00000000d701'; rc uuid:='10000000-0000-0000-0000-00000000d702'; w uuid:='10000000-0000-0000-0000-00000000d703'; o uuid:='10000000-0000-0000-0000-00000000d704';
 c uuid:='30000000-0000-0000-0000-00000000d701'; q uuid:='50000000-0000-0000-0000-00000000d701'; q2 uuid:='50000000-0000-0000-0000-00000000d702'; q3 uuid:='50000000-0000-0000-0000-00000000d703';
 terms jsonb:='{"invoice":"last_thursday","invoice_detail":"","payment_days":14,"day_qty":800,"lunch_minutes":60,"overtime":"","mileage_pence":55,"expenses":"At cost."}';
 m jsonb; base jsonb; j jsonb; v int; n int; clauses jsonb:='[{"ref":"11.1","level":1,"text":"Invoices will be submitted {{invoice_frequency}}."}]';
 passes int:=0; fails text:='';
 owner text; emp text; rmc text; other text;
begin
 owner:=json_build_object('sub',u,'role','authenticated')::text; emp:=json_build_object('sub',w,'role','authenticated')::text; rmc:=json_build_object('sub',rc,'role','authenticated')::text; other:=json_build_object('sub',o,'role','authenticated')::text;
 perform set_config('request.jwt.claims','',true);
 -- Stop before any write if a made-up id is already in use.
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(u,rc,w,o)) or exists(select 1 from clients where id in(c)) or exists(select 1 from opportunities where id in(q,q2,q3)) then raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 insert into tenants(id,business_name,display_name,project_prefix,is_demo) values(t,'Commission SQL acceptance','Com SQL','CMA',true),(t2,'Commission SQL other','Com other','CMO',true);
 update tenant_modules set enabled=true where tenant_id in(t,t2) and module_id in('clients_projects','resource_planning','commercial');
 insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
  (t,u,'owner@cma.test','owner_admin','active',true),(t,rc,'rmc@cma.test','resource_manager','active',true),(t,w,'emp@cma.test','employee','active',false),(t2,o,'owner@cmo.test','owner_admin','active',true);
 insert into clients(id,tenant_id,name,active) values(c,t,'Acme Developments',true);
 insert into opportunities(id,tenant_id,request_id,client_id,title,stage) values(q,t,gen_random_uuid(),c,'Station tender','pricing'),(q2,t,gen_random_uuid(),c,'Not yet at proposal','enquiry'),(q3,t,gen_random_uuid(),c,'Earlier manual draft','pricing');
 -- q and q3 have reached the Proposal stage; q2 is still an enquiry. q3 holds a draft stored before the fee schedule (written directly, as history would have it).
 insert into commissions(tenant_id,opportunity_id,stage) values(t,q,'proposal'),(t,q3,'proposal');
 insert into opportunity_proposals(tenant_id,opportunity_id,content) values(t,q3,'{"kind":"proposal","title":"Earlier manual draft","author_name":"A Director","scope":"Work","issue_date":"2026-12-01","valid_days":14,"vat":"add_20","vat_note":"","lines":[{"description":"Fee","kind":"fixed","amount":100000}]}'::jsonb);
 m:=jsonb_build_object('services','["TND"]'::jsonb,'mode','simple','total_qty',8800,'rate',7500,'rate_label','Negotiated','stage0_scope','Set-up','stage0_deliverable','Appointment','stages','[{"label":"Stage 1","title":"Tender programme","scope":"Build the programme.","deliverable":"Programme.","qty":0,"rate":0}]'::jsonb,
   'dates','{"commencement":"2027-01-04","completion":"2027-02-12"}'::jsonb,'terms',terms,'show_rate_card',false,'rate_card','[]'::jsonb,
   'client','{}'::jsonb,'contract','{}'::jsonb);
 base:=jsonb_build_object('kind','proposal','title','Station tender','author_name','A Director','issue_date','2026-12-23','valid_days',14,'vat','add_20','lines','[]'::jsonb);
 -- 88 hours inclusive at £75: two set-up hours once and 86 of delivery, £6,600 excluding VAT.
 j:=proposal_clean(base||jsonb_build_object('commission',m));
 if j->'lines'='[{"description":"Stage 0 – Contractual engagement and project set-up","kind":"time","qty":200,"rate":7500},{"description":"Delivery","kind":"time","qty":8600,"rate":7500}]'::jsonb then passes:=passes+1;else fails:=fails||'88h lines: '||(j->'lines')::text||';';end if;
 if (proposal_totals(j)->>'subtotal')::bigint=660000 and (proposal_totals(j)->>'total')::bigint=792000 then passes:=passes+1;else fails:=fails||'88h total: '||proposal_totals(j)::text||';';end if;
 if proposal_problems(j)='{}' then passes:=passes+1;else fails:=fails||'88h problems: '||proposal_problems(j)::text||';';end if;
 -- Lines sent by the browser are ignored: the schedule is the only source.
 if proposal_clean(base||jsonb_build_object('commission',m,'lines','[{"description":"Extra","kind":"fixed","amount":999}]'::jsonb))->'lines'=j->'lines' then passes:=passes+1;else fails:=fails||'sent lines were used;';end if;
 -- A second Stage 0 is refused, however it is typed; the total can never be under the two set-up hours.
 begin perform proposal_clean(base||jsonb_build_object('commission',m||jsonb_build_object('stages','[{"label":"stage  0","title":"Set-up again","qty":200,"rate":7500}]'::jsonb)));fails:=fails||'second Stage 0 accepted;';exception when others then if sqlerrm like 'PROPOSAL_STAGE0%' then passes:=passes+1;else fails:=fails||'second stage 0: '||sqlerrm||';';end if;end;
 begin perform proposal_clean(base||jsonb_build_object('commission',m||'{"total_qty":199}'::jsonb));fails:=fails||'total under two hours accepted;';exception when others then if sqlerrm like 'COMMISSION_NUMBER%' then passes:=passes+1;else fails:=fails||'min total: '||sqlerrm||';';end if;end;
 -- Simple basis drops stage hours; several services still give one Stage 0.
 j:=proposal_clean(base||jsonb_build_object('commission',m||jsonb_build_object('services','["TND","PRE","BAS"]'::jsonb,'stages','[{"label":"Stage 1","title":"Programme","scope":"Build it.","qty":4000,"rate":9900},{"label":"Stage 2","title":"Review","qty":100,"rate":9900}]'::jsonb)));
 if jsonb_array_length(j->'lines')=2 and (select count(*) from jsonb_array_elements(j->'lines') e where e.value->>'description' like 'Stage 0%')=1 and (proposal_totals(j)->>'subtotal')::bigint=660000 then passes:=passes+1;else fails:=fails||'simple basis: '||(j->'lines')::text||';';end if;
 -- Detailed split with two grades: must reconcile before issue, never double counts.
 j:=proposal_clean(base||jsonb_build_object('commission',m||jsonb_build_object('mode','detailed','stages','[{"label":"Stage 1","title":"Programme","scope":"Build it.","grade":"Senior","qty":4000,"rate":9900},{"label":"Stage 2","title":"Review","qty":2000,"rate":7700}]'::jsonb)));
 if proposal_problems(j)='{commission_reconcile}' and (select sum((e.value->>'qty')::bigint) from jsonb_array_elements(j->'lines') e)=8800 and j->'lines'->3->>'description'='Delivery – not yet allocated to a stage' and j->'lines'->1->>'description'='Stage 1 – Programme (Senior)' then passes:=passes+1;else fails:=fails||'detailed part: '||proposal_problems(j)::text||(j->'lines')::text||';';end if;
 j:=proposal_clean(base||jsonb_build_object('commission',m||jsonb_build_object('mode','detailed','stages','[{"label":"Stage 1","title":"Programme","scope":"Build it.","qty":4000,"rate":9900},{"label":"Stage 2","title":"Review","qty":4600,"rate":7700}]'::jsonb)));
 if proposal_problems(j)='{}' and (proposal_totals(j)->>'subtotal')::bigint=15000+396000+354200 then passes:=passes+1;else fails:=fails||'detailed full: '||proposal_problems(j)::text||proposal_totals(j)::text||';';end if;
 j:=proposal_clean(base||jsonb_build_object('commission',m||jsonb_build_object('mode','detailed','stages','[{"label":"Stage 1","title":"","qty":9000,"rate":0}]'::jsonb)));
 if proposal_problems(j) @> array['commission_over','commission_stage_price','commission_stage_title'] then passes:=passes+1;else fails:=fails||'detailed over: '||proposal_problems(j)::text||';';end if;
 if proposal_problems(proposal_clean(base||jsonb_build_object('commission',m||jsonb_build_object('rate',0,'terms',terms||'{"invoice":"custom"}'::jsonb)))) @> array['commission_rate','commission_invoice'] then passes:=passes+1;else fails:=fails||'rate/invoice problems missing;';end if;
 begin perform proposal_clean(base||jsonb_build_object('commission',m,'tender','{}'::jsonb));fails:=fails||'schedule and tender template together accepted;';exception when others then if sqlerrm like 'PROPOSAL_INPUT%' then passes:=passes+1;else fails:=fails||'both templates: '||sqlerrm||';';end if;end;
 -- An ordinary proposal without a schedule is unchanged.
 j:=proposal_clean(base||'{"scope":"Work","lines":[{"description":"Fee","kind":"fixed","amount":100000}]}'::jsonb);
 if not (j ? 'commission') and proposal_problems(j)='{}' and (proposal_totals(j)->>'subtotal')::bigint=100000 then passes:=passes+1;else fails:=fails||'ordinary proposal changed;';end if;

 -- Schedule 1: both dates in order and at least one described delivery stage are needed before issue; a draft may be saved without.
 if proposal_problems(proposal_clean(base||jsonb_build_object('commission',m-'dates')))='{commission_dates}' and proposal_clean(base||jsonb_build_object('commission',m-'dates'))#>'{commission,dates}'='{"commencement":"","completion":""}'::jsonb then passes:=passes+1;else fails:=fails||'missing dates: '||proposal_problems(proposal_clean(base||jsonb_build_object('commission',m-'dates')))::text||';';end if;
 if proposal_problems(proposal_clean(base||jsonb_build_object('commission',m||'{"dates":{"commencement":"2027-02-12","completion":"2027-01-04"}}'::jsonb)))='{commission_dates_order}' then passes:=passes+1;else fails:=fails||'date order;';end if;
 begin perform proposal_clean(base||jsonb_build_object('commission',m||'{"dates":{"commencement":"2027-02-30","completion":""}}'::jsonb));fails:=fails||'impossible date accepted;';exception when others then if sqlerrm like 'PROPOSAL_INPUT%' then passes:=passes+1;else fails:=fails||'bad date: '||sqlerrm||';';end if;end;
 if proposal_problems(proposal_clean(base||jsonb_build_object('commission',m||'{"stages":[]}'::jsonb)))='{commission_scope}' and proposal_problems(proposal_clean(base||jsonb_build_object('commission',m||'{"stages":[],"total_qty":200}'::jsonb)))='{}' then passes:=passes+1;else fails:=fails||'scope needed;';end if;
 -- VAT: 20% unless the document states another rate; worked once on the subtotal.
 if (proposal_totals(proposal_clean(base||jsonb_build_object('commission',m,'vat_rate',1250)))->>'vat')::bigint=82500 and (proposal_totals(proposal_clean(base||jsonb_build_object('commission',m,'vat_rate',1250)))->>'total')::bigint=742500
    and (proposal_totals(proposal_clean(base||jsonb_build_object('commission',m,'vat_rate',2000)))->>'vat')::bigint=132000 and not (proposal_clean(base||jsonb_build_object('commission',m)) ? 'vat_rate')
    and (proposal_totals(proposal_clean(base||jsonb_build_object('commission',m,'vat_rate',0)))->>'total')::bigint=660000 then passes:=passes+1;else fails:=fails||'vat rate totals;';end if;
 begin perform proposal_clean(base||jsonb_build_object('commission',m,'vat_rate',10001));fails:=fails||'VAT over 100% accepted;';exception when others then if sqlerrm like 'PROPOSAL_VAT%' then passes:=passes+1;else fails:=fails||'vat max: '||sqlerrm||';';end if;end;
 begin perform proposal_clean(base||jsonb_build_object('commission',m,'vat_rate','20'));fails:=fails||'VAT as text accepted;';exception when others then if sqlerrm like 'PROPOSAL_VAT%' then passes:=passes+1;else fails:=fails||'vat text: '||sqlerrm||';';end if;end;

 -- Master settings: starting defaults carry no rates and 55p mileage; only Owner/Admins with commercial access read or save; every version kept.
 execute 'reset role'; perform set_config('request.jwt.claims',owner,true); execute 'set local role authenticated';
 j:=commission_settings_current(t);
 if (j->>'version')::int=0 and j#>'{settings,grades}'='[]'::jsonb and (j#>>'{settings,defaults,mileage_pence}')::int=55 and (j#>>'{settings,defaults,payment_days}')::int=14 and (j#>>'{settings,defaults,valid_days}')::int=14 and j#>>'{settings,defaults,invoice}'='last_thursday' and j#>>'{settings,defaults,vat}'='add_20' then passes:=passes+1;else fails:=fails||'defaults: '||j::text||';';end if;
 v:=save_commission_settings(t,(j->'settings')||'{"grades":[{"grade":"Test grade","rate":9900,"max":null},{"grade":"Range","rate":9200,"max":11650}],"founder_rate":7500}'::jsonb,0);
 if v=1 and (select count(*) from commission_settings_history where tenant_id=t)=1 and (commission_settings_current(t)#>>'{settings,grades,1,max}')::int=11650 then passes:=passes+1;else fails:=fails||'settings save;';end if;
 begin perform save_commission_settings(t,j->'settings',0);fails:=fails||'stale settings save accepted;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale settings: '||sqlerrm||';';end if;end;
 begin perform save_commission_settings(t,(j->'settings')||'{"grades":[{"grade":"Bad","rate":100,"max":50}]}'::jsonb,1);fails:=fails||'reversed rate range accepted;';exception when others then if sqlerrm like 'COMMISSION_NUMBER%' then passes:=passes+1;else fails:=fails||'range: '||sqlerrm||';';end if;end;
 -- Agreement text: versioned, never edited, numbering must be confirmed before a proposal is finalised with it.
 v:=save_commission_terms(t,'Test agreement',clauses,'Derived numbering',0);
 if v=1 and (select numbering_reviewed_at is null from commission_terms where tenant_id=t and version=1) then passes:=passes+1;else fails:=fails||'terms save;';end if;
 n:=save_proposal_draft(t,q,base||jsonb_build_object('commission',m||jsonb_build_object('agreement',jsonb_build_object('version',1,'clauses',clauses))));
 if n=1 and (select content#>>'{commission,agreement,clauses,0,text}' from opportunity_proposals where opportunity_id=q) like '%{{invoice_frequency}}%' and (select content::text from opportunity_proposals where opportunity_id=q) not like '%bi-weekly%' then passes:=passes+1;else fails:=fails||'draft with agreement;';end if;
 begin perform save_proposal_draft(t,q,base||jsonb_build_object('commission',m||jsonb_build_object('agreement',jsonb_build_object('version',1,'clauses','[{"ref":"1","level":1,"text":"Different words"}]'::jsonb))),1);fails:=fails||'altered agreement text accepted;';exception when others then if sqlerrm like 'PROPOSAL_TERMS:%' then passes:=passes+1;else fails:=fails||'altered terms: '||sqlerrm||';';end if;end;
 -- No route round the schedule: a manual draft, the old tender steps, a commission not yet at Proposal, one on hold, and a stored earlier draft are all refused by the database.
 begin perform save_proposal_draft(t,q,base||'{"scope":"Work","lines":[{"description":"Fee","kind":"fixed","amount":100000}]}'::jsonb,1);fails:=fails||'manual fee lines saved;';exception when others then if sqlerrm like 'PROPOSAL_SCHEDULE%' then passes:=passes+1;else fails:=fails||'manual save: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,q,base||'{"tender":{"fee_basis":"estimate","stages":[],"extras":[],"client_info":[],"exclusions":[]}}'::jsonb,1);fails:=fails||'tender steps saved;';exception when others then if sqlerrm like 'PROPOSAL_%' and (select version from opportunity_proposals where opportunity_id=q)=1 then passes:=passes+1;else fails:=fails||'tender save: '||sqlerrm||';';end if;end;
 begin perform save_proposal_draft(t,q2,base||jsonb_build_object('commission',m));fails:=fails||'draft saved before the Proposal stage;';exception when others then if sqlerrm like 'PROPOSAL_STAGE%' then passes:=passes+1;else fails:=fails||'stage save: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,q2,1,'{}'::jsonb,'x','x',1,gen_random_uuid(),true);fails:=fails||'finalised before the Proposal stage;';exception when others then if sqlerrm like 'PROPOSAL_NOT_FOUND%' or sqlerrm like 'PROPOSAL_STAGE%' then passes:=passes+1;else fails:=fails||'stage finalise: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,q3,1,'{}'::jsonb,'x','x',1,gen_random_uuid(),true);fails:=fails||'earlier manual draft finalised;';exception when others then if sqlerrm like 'PROPOSAL_SCHEDULE%' then passes:=passes+1;else fails:=fails||'legacy finalise: '||sqlerrm||';';end if;end;
 if (select content from opportunity_proposals where opportunity_id=q3)->'lines'->0->>'amount'='100000' and (select version from opportunity_proposals where opportunity_id=q3)=1 then passes:=passes+1;else fails:=fails||'earlier draft was altered;';end if;
 perform commission_hold(t,q,null,(select version from commissions where opportunity_id=q),true,'Client paused the tender');
 begin perform save_proposal_draft(t,q,base||jsonb_build_object('commission',m),1);fails:=fails||'draft saved while on hold;';exception when others then if sqlerrm like 'PROPOSAL_HOLD%' then passes:=passes+1;else fails:=fails||'hold save: '||sqlerrm||';';end if;end;
 begin perform finalise_proposal(t,q,1,'{}'::jsonb,'x','x',1,gen_random_uuid(),true);fails:=fails||'finalised while on hold;';exception when others then if sqlerrm like 'PROPOSAL_HOLD%' then passes:=passes+1;else fails:=fails||'hold finalise: '||sqlerrm||';';end if;end;
 perform commission_hold(t,q,null,(select version from commissions where opportunity_id=q),false,'Client resumed the tender');
 begin perform finalise_proposal(t,q,1,'{}'::jsonb,'x','x',1,gen_random_uuid(),true);fails:=fails||'finalised with unreviewed numbering;';exception when others then if sqlerrm like 'PROPOSAL_TERMS_REVIEW%' then passes:=passes+1;else fails:=fails||'unreviewed: '||sqlerrm||';';end if;end;
 begin perform proposal_final_check(t,q,1);fails:=fails||'pre-check passed with unreviewed numbering;';exception when others then if sqlerrm like 'PROPOSAL_TERMS_REVIEW%' then passes:=passes+1;else fails:=fails||'pre-check unreviewed: '||sqlerrm||';';end if;end;
 begin perform review_commission_terms(t,1,false);fails:=fails||'review without confirming accepted;';exception when others then if sqlerrm like 'COMMISSION_CONFIRM%' then passes:=passes+1;else fails:=fails||'review confirm: '||sqlerrm||';';end if;end;
 perform review_commission_terms(t,1,true);
 begin perform finalise_proposal(t,q,1,'{}'::jsonb,'x','x',1,gen_random_uuid(),true);fails:=fails||'finalised with a wrong snapshot;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'after review: '||sqlerrm||';';end if;end;
 begin if proposal_final_check(t,q,1) then passes:=passes+1; end if; exception when others then fails:=fails||'pre-check after review: '||sqlerrm||';';end;
 begin perform proposal_final_check(t,q,0);fails:=fails||'pre-check passed for a stale draft;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'pre-check stale: '||sqlerrm||';';end if;end;
 -- A corrected agreement: saved as version 2 and not confirmed; version 1 stays exactly as written; a draft still holding version 1 can no longer be made final.
 begin perform save_commission_terms(t,'Test agreement','[{"ref":"10.1","level":1,"text":"Invoices will be submitted {{invoice_frequency}}."}]'::jsonb,'Renumbered',0);fails:=fails||'correction saved over an out-of-date copy;';exception when others then if sqlerrm like 'STALE_RECORD%' then passes:=passes+1;else fails:=fails||'stale correction: '||sqlerrm||';';end if;end;
 v:=save_commission_terms(t,'Test agreement','[{"ref":"10.1","level":1,"text":"Invoices will be submitted {{invoice_frequency}}."}]'::jsonb,'Renumbered against the master',1);
 if v=2 and (select ct.numbering_reviewed_at is null and ct.numbering_reviewed_by is null and ct.clauses->0->>'ref'='10.1' from commission_terms ct where ct.tenant_id=t and ct.version=2)
    and (select ct.numbering_reviewed_at is not null and ct.clauses='[{"ref":"11.1","level":1,"text":"Invoices will be submitted {{invoice_frequency}}."}]'::jsonb and ct.source_note='Derived numbering' from commission_terms ct where ct.tenant_id=t and ct.version=1) then passes:=passes+1;else fails:=fails||'corrected version saved unconfirmed with version 1 kept;';end if;
 begin perform finalise_proposal(t,q,1,'{}'::jsonb,'x','x',1,gen_random_uuid(),true);fails:=fails||'finalised with a superseded agreement version;';exception when others then if sqlerrm like 'PROPOSAL_TERMS_SUPERSEDED%' then passes:=passes+1;else fails:=fails||'superseded: '||sqlerrm||';';end if;end;
 begin perform proposal_final_check(t,q,1);fails:=fails||'pre-check passed with a superseded agreement version;';exception when others then if sqlerrm like 'PROPOSAL_TERMS_SUPERSEDED%' then passes:=passes+1;else fails:=fails||'pre-check superseded: '||sqlerrm||';';end if;end;
 begin perform save_commission_terms(t,'Test agreement','[{"ref":"10.1","level":1,"text":"  "}]'::jsonb,'Blank',2);fails:=fails||'blank clause saved;';exception when others then if (select count(*) from commission_terms ct where ct.tenant_id=t and ct.version=3)=0 then passes:=passes+1;else fails:=fails||'blank clause: '||sqlerrm||';';end if;end;
 -- Guidance: starting text for all eight stages; a director saves a version; old versions kept.
 j:=workflow_guidance_current(t);
 if (select count(*) from jsonb_object_keys(j))=8 and (j#>>'{appointment,version}')::int=0 and jsonb_array_length(j#>'{appointment,content,checklist}')>=3 then passes:=passes+1;else fails:=fails||'guidance defaults;';end if;
 v:=save_workflow_guidance(t,'enquiry','{"guidance":"Our way","example":"","pitfalls":["Late"],"checklist":[{"key":"lead_named","text":"Lead named","mandatory":true}]}'::jsonb,0);
 if v=1 and workflow_guidance_current(t)#>>'{enquiry,content,guidance}'='Our way' and (workflow_guidance_current(t)#>>'{enquiry,version}')::int=1 then passes:=passes+1;else fails:=fails||'guidance save;';end if;
 begin perform save_workflow_guidance(t,'enquiry','{"guidance":"x","checklist":[{"key":"a","text":"A","mandatory":true},{"key":"a","text":"B","mandatory":true}]}'::jsonb,1);fails:=fails||'duplicate checklist key accepted;';exception when others then if sqlerrm like 'GUIDANCE_INPUT%' then passes:=passes+1;else fails:=fails||'dup key: '||sqlerrm||';';end if;end;
 -- An employee reads guidance but nothing commercial, and edits nothing.
 execute 'reset role'; perform set_config('request.jwt.claims',emp,true); execute 'set local role authenticated';
 if workflow_guidance_current(t)#>>'{enquiry,content,guidance}'='Our way' and (select count(*) from commission_settings where tenant_id in(t,t2))=0 and (select count(*) from commission_settings_history where tenant_id in(t,t2))=0 and (select count(*) from commission_terms where tenant_id in(t,t2))=0 then passes:=passes+1;else fails:=fails||'employee read;';end if;
 begin perform commission_settings_current(t);fails:=fails||'employee read settings;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'emp settings: '||sqlerrm||';';end if;end;
 begin perform save_workflow_guidance(t,'enquiry','{"guidance":"x"}'::jsonb,1);fails:=fails||'employee saved guidance;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'emp guidance: '||sqlerrm||';';end if;end;
 -- A manager with commercial access is not a director: no rate card, no agreement text.
 execute 'reset role'; perform set_config('request.jwt.claims',rmc,true); execute 'set local role authenticated';
 if (select count(*) from commission_settings where tenant_id in(t,t2))=0 and (select count(*) from commission_terms where tenant_id in(t,t2))=0 then passes:=passes+1;else fails:=fails||'manager read rate card or terms;';end if;
 begin perform save_commission_settings(t,'{}'::jsonb,1);fails:=fails||'manager saved settings;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'rm settings: '||sqlerrm||';';end if;end;
 -- Another business sees none of it and cannot use this business's agreement text.
 execute 'reset role'; perform set_config('request.jwt.claims',other,true); execute 'set local role authenticated';
 if (select count(*) from commission_settings where tenant_id in(t,t2))=0 and (select count(*) from commission_terms where tenant_id in(t,t2))=0 and (select count(*) from workflow_guidance where tenant_id in(t,t2))=0 and commission_settings_current(t2)#>'{settings,grades}'='[]'::jsonb then passes:=passes+1;else fails:=fails||'other business read;';end if;
 begin perform commission_settings_current(t);fails:=fails||'other business read settings;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other settings: '||sqlerrm||';';end if;end;
 begin perform review_commission_terms(t,1,true);fails:=fails||'other business reviewed terms;';exception when others then if sqlerrm like 'NOT_AUTHORISED%' then passes:=passes+1;else fails:=fails||'other review: '||sqlerrm||';';end if;end;
 execute 'reset role'; perform set_config('request.jwt.claims','',true);
 -- Kept as written.
 begin update commission_terms set clauses='[]'::jsonb where tenant_id=t and version=1;fails:=fails||'agreement version edited;';exception when others then if sqlerrm like 'COMMISSION_TERMS%' then passes:=passes+1;else fails:=fails||'terms edit: '||sqlerrm||';';end if;end;
 begin delete from workflow_guidance where tenant_id=t and stage='enquiry' and version=1;fails:=fails||'guidance version deleted;';exception when others then if sqlerrm like 'APPEND_ONLY%' then passes:=passes+1;else fails:=fails||'guidance delete: '||sqlerrm||';';end if;end;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
