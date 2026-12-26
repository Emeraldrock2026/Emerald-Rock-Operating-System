-- NOT RUN. Acceptance check for the PROPOSED programme_assessments table; it can only run after that migration has been approved and applied.
-- Made-up fixtures only (exact ...eb0x ids, .test addresses). It stops before its first write if the table is missing or a made-up id is
-- already in use, names the made-up business and an exact key in every change, and always ends by raising, so everything is rolled back.
create function pg_temp.act(_u uuid) returns void language plpgsql as $$
begin execute 'reset role'; if _u is null then perform set_config('request.jwt.claims','',true); else perform set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true); execute 'set local role authenticated'; end if; end $$;
create function pg_temp.refused(_what text, _sql text, _like text) returns text language plpgsql as $$
begin execute _sql; return _what||': was allowed;'; exception when others then if sqlerrm like _like then return ''; else return _what||': '||sqlerrm||';'; end if; end $$;
do $$
declare
 t uuid:='00000000-0000-0000-0000-00000000eb01'; t2 uuid:='00000000-0000-0000-0000-00000000eb02';
 owner uuid:='10000000-0000-0000-0000-00000000eb01'; member uuid:='10000000-0000-0000-0000-00000000eb02'; outsider uuid:='10000000-0000-0000-0000-00000000eb03'; other uuid:='10000000-0000-0000-0000-00000000eb04';
 aid uuid:='40000000-0000-0000-0000-00000000eb01'; tq text:=quote_literal('00000000-0000-0000-0000-00000000eb01'); aq text:=quote_literal('40000000-0000-0000-0000-00000000eb01');
 x text; passes int:=0; fails text:='';
begin
 perform pg_temp.act(null);
 if to_regclass('public.programme_assessments') is null then raise exception 'NOT_APPLIED: the proposed programme_assessments migration has not been applied; nothing was written'; end if;
 if exists(select 1 from tenants where id in(t,t2)) or exists(select 1 from tenant_memberships where user_id in(owner,member,outsider,other)) or exists(select 1 from programme_assessments where id=aid) then
   raise exception 'FIXTURE_COLLISION: a made-up id used by this check already exists; nothing was written'; end if;
 -- Fixtures to add here when the migration is approved: two made-up businesses (t, t2) with Clients & Projects and Programmes on, one project in t with
 -- Programmes chosen, a programmes register record, one stored file version, owner (Owner/Admin), member (on the project team), outsider (active
 -- employee not on the team) and other (Owner/Admin of t2); then one assessment saved through save_programme_assessment() as the service role.
 -- Assertions to make, each naming tenant_id = t and the exact assessment id:
 --  1. owner and member read the assessment; outsider, other and a signed-out visitor read no row (select ... where tenant_id=t and id=aid).
 --  2. Programmes switched off for the project (update project_modules ... where tenant_id=t and project_id=<p> and module_id='programmes'): nobody reads it.
 --  3. authenticated insert, update and delete are refused ('permission denied%' / row-level security).
 perform pg_temp.act(owner);
 x:=pg_temp.refused('owner updates an assessment','update programme_assessments set score=100 where tenant_id='||tq||' and id='||aq,'%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('owner deletes an assessment','delete from programme_assessments where tenant_id='||tq||' and id='||aq,'%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 x:=pg_temp.refused('owner calls the save function','select save_programme_assessment('||tq||','||tq||','||tq||','||tq||','||tq||',null,''{}''::jsonb,null,''x'',''x'',''{}''::jsonb,''{}''::jsonb,null,''file'')','permission denied%'); if x='' then passes:=passes+1; else fails:=fails||x; end if;
 --  4. the service role cannot update or delete either (guard_append_only), and a second save for the same file makes a second row, never an overwrite.
 --  5. save_programme_assessment() refuses a record, source file or baseline file from another project or business (ASSESSMENT_RECORD / _FILE / _BASELINE).
 --  6. can_assess_programme() is true for owner and member, false (never null) for outsider, other, and for a record of another module.
 perform pg_temp.act(null);
 raise exception 'RESULT passes=% fails=% (fixtures and assertions 1, 2, 4, 5 and 6 are still to be written when the migration is approved)',passes,fails;
end $$;
