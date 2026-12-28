"""The programme appendix joins the existing proposal transaction: all tests run on private local PostgreSQL only."""
import pathlib,sys,re
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import fresh,ROOT,psql,must
M=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and 'plan_proposal_snapshot' not in f.name]
F=sorted((ROOT/'drizzle/migrations').glob('*plan_proposal_snapshot*.sql'))
FEATURE=str(F[0].relative_to(ROOT)) if F else 'docs/plan/proposed/plan_proposal_snapshot.sql'
db=fresh('erc_plan_proposal',*M)
must(db,file=str(ROOT/FEATURE),one=True)
sql=(ROOT/'tests/db/proposals_acceptance.sql').read_text()
r=psql(db,sql=sql,one=True);print('existing proposal regressions:',r.stderr.strip().split('RESULT')[-1][:150]);assert 'fails=\n' in r.stderr or re.search(r'fails=\s*\n',r.stderr)
extra="""
 -- A programme appendix is frozen in the same finalisation transaction, without changing any existing copy.
 perform pg_temp.act(null); update opportunities set stage='pricing',closed_on=null,close_reason='' where id=o1 and tenant_id=t; perform pg_temp.act(u);
 declare
  prog uuid; path1 text:=t||'/'||o1||'/50000000-0000-0000-0000-000000009999.pdf';
  path2 text:=t||'/'||o1||'/50000000-0000-0000-0000-000000009998.pdf';
  final1 text:=t||'/'||o1||'/50000000-0000-0000-0000-000000009997.pdf';
  final2 text:=t||'/'||o1||'/50000000-0000-0000-0000-000000009996.pdf';
  final3 text:=t||'/'||o1||'/50000000-0000-0000-0000-000000009995.pdf';
  snap jsonb; a jsonb; oldpdf text; issue uuid;
 begin
  prog:=plan_create(t,gen_random_uuid(),'programme','ZZ Programme','A',null,o1,'{"activities":[]}'::jsonb);
  perform pg_temp.act(null);
  insert into storage.objects(bucket_id,name,owner_id) values('proposals',path1,u::text),('proposals',path2,u::text),('proposals',final1,u::text),('proposals',final2,u::text),('proposals',final3,u::text);
  select sha256 into oldpdf from opportunity_proposal_revisions where tenant_id=t and opportunity_id=o1 order by revision_no desc limit 1;
  perform pg_temp.act(u);
  perform plan_attach_appendix(t,prog,1,path1,repeat('e',64),1234,1,'A4');
  a:=plan_appendix_snapshot(t,o1);
  snap:=jsonb_build_object('reference',ref,'revision','C','client_name','Acme Developments','consultancy','Proposal SQL acceptance','content',(select content from opportunity_proposals where tenant_id=t and opportunity_id=o1),'totals',proposal_totals((select content from opportunity_proposals where tenant_id=t and opportunity_id=o1)),'valid_until','2027-01-02');
  x:=pg_temp.refused('appendix omitted','select finalise_proposal('||tq||','||oq||',3,'||quote_literal(snap::text)||','||quote_literal(final1)||',repeat(''a'',64),1234,gen_random_uuid(),true)','STALE_RECORD%'); if x='' then passes:=passes+1;else fails:=fails||x;end if;
  snap:=snap||jsonb_build_object('plan_appendix',a);
  code:=finalise_proposal(t,o1,3,snap,final1,repeat('f',64),10000,gen_random_uuid(),true);
  if code='C' then passes:=passes+1;else fails:=fails||'appendix-only revision C;';end if;
  select id into issue from opportunity_proposal_revisions where tenant_id=t and opportunity_id=o1 and revision_code='C';
  if (select count(*)=1 from plan_appendix_issues where tenant_id=t and revision_id=issue and sha256=repeat('e',64)) then passes:=passes+1;else fails:=fails||'appendix issued atomically;';end if;
  if (select snapshot->'plan_appendix'=a and basis->'plan_appendix'=a from opportunity_proposal_revisions where id=issue and tenant_id=t) then passes:=passes+1;else fails:=fails||'snapshot and basis;';end if;
  x:=pg_temp.refused('same appendix','select finalise_proposal('||tq||','||oq||',3,'||quote_literal((snap||'{"revision":"D"}'::jsonb)::text)||','||quote_literal(final2)||',repeat(''a'',64),1234,gen_random_uuid(),true)','PROPOSAL_UNCHANGED%'); if x='' then passes:=passes+1;else fails:=fails||x;end if;
  perform plan_attach_appendix(t,prog,1,path2,repeat('d',64),2345,2,'A3');
  x:=pg_temp.refused('stale appendix','select finalise_proposal('||tq||','||oq||',3,'||quote_literal((snap||'{"revision":"D"}'::jsonb)::text)||','||quote_literal(final2)||',repeat(''a'',64),1234,gen_random_uuid(),true)','STALE_RECORD%'); if x='' then passes:=passes+1;else fails:=fails||x;end if;
  snap:=snap||jsonb_build_object('revision','D','plan_appendix',plan_appendix_snapshot(t,o1));
  code:=finalise_proposal(t,o1,3,snap,final2,repeat('d',64),10000,gen_random_uuid(),true);
  if code='D' and (select count(*)=2 from plan_appendix_issues where tenant_id=t and opportunity_id=o1) then passes:=passes+1;else fails:=fails||'changed appendix revision D;';end if;
  if (select sha256=repeat('f',64) from opportunity_proposal_revisions where tenant_id=t and id=issue) and (select sha256=repeat('e',64) from plan_appendix_issues where tenant_id=t and revision_id=issue) then passes:=passes+1;else fails:=fails||'issued C unchanged;';end if;
  perform plan_remove_appendix(t,o1);
  snap:=(snap-'plan_appendix')||'{"revision":"E"}'::jsonb;
  code:=finalise_proposal(t,o1,3,snap,final3,repeat('c',64),10000,gen_random_uuid(),true);
  if code='E' and (select count(*)=2 from plan_appendix_issues where tenant_id=t and opportunity_id=o1) then passes:=passes+1;else fails:=fails||'removing appendix creates E, issued rows kept;';end if;
 end;
 perform pg_temp.act(null);
"""
sql=sql.replace(" raise exception 'RESULT passes=% fails=%',passes,fails;",extra+" raise exception 'RESULT passes=% fails=%',passes,fails;")
r=psql(db,sql=sql,one=True);print('proposal plus appendix:',r.stderr[-900:]);assert re.search(r'fails=\s*\n',r.stderr),r.stderr
