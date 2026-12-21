-- Training & Competence matrix (migrations 0093, 0094): scope decided in the database before anything is returned.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
-- People: u owner, r resource manager, m and m2 employee-role line managers, w and w2 employees, x member with no person record, o owner of another business.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c301","t2":"00000000-0000-0000-0000-00000000c302",
  "u":"10000000-0000-0000-0000-00000000c301","w":"10000000-0000-0000-0000-00000000c303","w2":"10000000-0000-0000-0000-00000000c304",
  "r":"10000000-0000-0000-0000-00000000c305","m":"10000000-0000-0000-0000-00000000c306","m2":"10000000-0000-0000-0000-00000000c309","x":"10000000-0000-0000-0000-00000000c308","o":"10000000-0000-0000-0000-00000000c307",
  "eo":"20000000-0000-0000-0000-00000000c301","ew":"20000000-0000-0000-0000-00000000c303","ew2":"20000000-0000-0000-0000-00000000c304",
  "er":"20000000-0000-0000-0000-00000000c305","em":"20000000-0000-0000-0000-00000000c306","em2":"20000000-0000-0000-0000-00000000c309","ei":"20000000-0000-0000-0000-00000000c30a","ex":"20000000-0000-0000-0000-00000000c307"}';
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Matrix SQL acceptance','Matrix SQL','MSQ',true),('{t2}','Matrix SQL other','Matrix other','MSO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@msq.test','owner_admin','active',true),('{t}','{w}','emp@msq.test','employee','active',false),('{t}','{w2}','emp2@msq.test','employee','active',false),('{t}','{r}','rm@msq.test','resource_manager','active',false),('{t}','{m}','lm@msq.test','employee','active',false),('{t}','{m2}','lm2@msq.test','employee','active',false),('{t}','{x}','nolink@msq.test','employee','active',false),('{t2}','{o}','owner@mso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Matrix Owner','{u}'),('{ew}','{t}','Matrix Employee','{w}'),('{ew2}','{t}','Matrix Employee Two','{w2}'),('{er}','{t}','Matrix Planner','{r}'),('{em}','{t}','Matrix Manager','{m}'),('{em2}','{t}','Matrix Manager Two','{m2}'),('{ei}','{t}','Matrix Leaver',null),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup line managers, with no approval grants','',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew}','{em}',false,false),('{t}','{ew2}','{em2}',false,false),('{t}','{ei}','{em}',false,false)$q$,'ok'],
 ['setup training','',$q$insert into training_records(tenant_id,employee_id,kind,title,status,completed_on,expires_on,notes,provider) values
   ('{t}','{ew}','certification','Site card','completed','{old}','{d-1}','SECRETNOTE one','SECRETPROVIDER'),
   ('{t}','{ew}','certification','  Site card ','completed','{old}',null,'SECRETNOTE two',''),
   ('{t}','{ew}','course','Excel','in_progress',null,null,'',''),
   ('{t}','{ew}','course','Dropped course','cancelled',null,null,'',''),
   ('{t}','{ew}','goal','PRIVATEGOAL lead a team','planned',null,null,'',''),
   ('{t}','{ew2}','certification','First aid','completed','{old}','{far}','',''),
   ('{t}','{ei}','certification','LEAVERCARD','completed','{old}','{far}','',''),
   ('{t}','{eo}','certification','Owner card','completed','{old}','{far}','',''),
   ('{t}','{em}','certification','Manager card','completed','{old}','{far}','',''),
   ('{t2}','{ex}','certification','OTHERBUSINESS card','completed','{old}','{far}','','')$q$,'ok'],
 ['the leaver is inactive','',$q$update employees set active=false where id='{ei}'$q$,'ok'],

 ['owner sees every active person','u',$q$select jsonb_array_length(training_matrix('{t}')->'people')$q$,'n=6'],
 ['owner scope is the whole business','u',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='all' and (j->>'can_edit')::boolean$q$,'n=1'],
 ['owner gets courses and certificates only, never goals or cancelled','u',$q$select jsonb_array_length(training_matrix('{t}')->'records')$q$,'n=6'],
 ['both same-title records are kept, title trimmed','u',$q$select count(*) from jsonb_array_elements(training_matrix('{t}')->'records') r where r->>'employee_id'='{ew}' and r->>'title'='Site card'$q$,'n=2'],
 ['the undated duplicate keeps a null expiry','u',$q$select count(*) from jsonb_array_elements(training_matrix('{t}')->'records') r where r->>'title'='Site card' and r->>'expires_on' is null$q$,'n=1'],
 ['no private notes, provider, goal, leaver or other business in what the owner gets','u',$q$select count(*) from (select training_matrix('{t}')::text j) s where j like '%SECRET%' or j like '%PRIVATEGOAL%' or j like '%LEAVERCARD%' or j like '%Matrix Leaver%' or j like '%OTHERBUSINESS%' or j like '%Dropped course%'$q$,'n=0'],
 ['only the allowed fields come back per record','u',$q$select count(*) from jsonb_array_elements(training_matrix('{t}')->'records') r where (select count(*) from jsonb_object_keys(r)) <> 7 or r ? 'notes' or r ? 'provider' or r ? 'target_on' or r ? 'version'$q$,'n=0'],
 ['only name and job title come back per person','u',$q$select count(*) from jsonb_array_elements(training_matrix('{t}')->'people') p where (select count(*) from jsonb_object_keys(p)) <> 3 or p ? 'email' or p ? 'user_id'$q$,'n=0'],

 ['line manager sees only their current report','m',$q$select count(*) from jsonb_array_elements(training_matrix('{t}')->'people') p where p->>'id'='{ew}'$q$,'n=1'],
 ['and nobody else, not themselves and not the leaver','m',$q$select jsonb_array_length(training_matrix('{t}')->'people')$q$,'n=1'],
 ['line manager gets that report''s three records','m',$q$select jsonb_array_length(training_matrix('{t}')->'records')$q$,'n=3'],
 ['line manager scope is direct reports, read-only','m',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='reports' and not (j->>'can_edit')::boolean$q$,'n=1'],
 ['line manager gets no notes, goals or other people''s records','m',$q$select count(*) from (select training_matrix('{t}')::text j) s where j like '%SECRET%' or j like '%PRIVATEGOAL%' or j like '%First aid%' or j like '%Owner card%' or j like '%Manager card%' or j like '%LEAVERCARD%'$q$,'n=0'],
 ['the other line manager sees only theirs','m2',$q$select count(*) from (select training_matrix('{t}') j) s where jsonb_array_length(j->'people')=1 and j->'people'->0->>'id'='{ew2}' and jsonb_array_length(j->'records')=1$q$,'n=1'],
 ['the table itself still gives a line manager only their own records','m',$q$select count(*) from training_records$q$,'n=1'],
 ['a line manager cannot change a report''s record','m',$q$update training_records set title='Changed' where employee_id='{ew}'$q$,'rows=0'],
 ['a line manager cannot add a record for a report','m',$q$insert into training_records(tenant_id,employee_id,kind,title) values('{t}','{ew}','course','Planted')$q$,'err:row-level security'],

 ['resource manager with no reports gets nobody','r',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='none' and jsonb_array_length(j->'people')=0 and jsonb_array_length(j->'records')=0$q$,'n=1'],
 ['employee gets nobody','w',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='none' and jsonb_array_length(j->'people')=0 and jsonb_array_length(j->'records')=0$q$,'n=1'],
 ['member with no person record gets nobody','x',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='none' and jsonb_array_length(j->'people')=0 and jsonb_array_length(j->'records')=0$q$,'n=1'],
 ['other business owner is refused here','o',$q$select training_matrix('{t}')$q$,'err:NOT_AUTHORISED'],
 ['other business owner sees only their own business','o',$q$select count(*) from (select training_matrix('{t2}') j) s where jsonb_array_length(j->'people')=1 and j::text like '%OTHERBUSINESS%' and j::text not like '%Site card%'$q$,'n=1'],
 ['our owner is refused in the other business','u',$q$select training_matrix('{t2}')$q$,'err:NOT_AUTHORISED'],
 ['our line manager is refused in the other business','m',$q$select training_matrix('{t2}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller is refused','anon',$q$select training_matrix('{t}')$q$,'err:permission denied'],

 ['the report moves to the other line manager','',$q$update line_managers set manager_employee_id='{em2}' where tenant_id='{t}' and employee_id='{ew}'$q$,'ok'],
 ['the old line manager loses them at once','m',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='none' and jsonb_array_length(j->'people')=0 and jsonb_array_length(j->'records')=0$q$,'n=1'],
 ['the new line manager has both','m2',$q$select count(*) from (select training_matrix('{t}') j) s where jsonb_array_length(j->'people')=2 and jsonb_array_length(j->'records')=4$q$,'n=1'],
 ['the new line manager is marked inactive','',$q$update employees set active=false where id='{em2}'$q$,'ok'],
 ['an inactive line manager gets nobody','m2',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='none' and jsonb_array_length(j->'people')=0 and jsonb_array_length(j->'records')=0$q$,'n=1'],
 ['active again','',$q$update employees set active=true where id='{em2}'$q$,'ok'],
 ['their access is suspended','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{m2}'$q$,'ok'],
 ['a suspended line manager is refused','m2',$q$select training_matrix('{t}')$q$,'err:NOT_AUTHORISED'],
 ['access restored','',$q$update tenant_memberships set status='active' where tenant_id='{t}' and user_id='{m2}'$q$,'ok'],
 ['a report marked inactive drops out','',$q$update employees set active=false where id='{ew2}'$q$,'ok'],
 ['only the active report remains','m2',$q$select count(*) from (select training_matrix('{t}') j) s where jsonb_array_length(j->'people')=1 and j->'people'->0->>'id'='{ew}' and j::text not like '%First aid%'$q$,'n=1'],
 ['the link is removed','',$q$delete from line_managers where tenant_id='{t}' and employee_id='{ew}'$q$,'ok'],
 ['with no reports left there is nothing','m2',$q$select count(*) from (select training_matrix('{t}') j) s where j->>'scope'='none' and jsonb_array_length(j->'records')=0$q$,'n=1'],
 ['the owner still sees every active person','u',$q$select jsonb_array_length(training_matrix('{t}')->'people')$q$,'n=5'],
 ['nothing was written by reading','',$q$select count(*) from training_records where tenant_id='{t}'$q$,'n=9']
 ];
begin
 ids := ids || jsonb_build_object('d-1', (current_date - 1)::text, 'old', (current_date - 400)::text, 'far', (current_date + 400)::text);
 foreach spec slice 1 in array specs loop
  q := spec[3];
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   if spec[2] = '' then perform set_config('request.jwt.claims','',true);
   elsif spec[2] = 'anon' then
    perform set_config('request.jwt.claims','{"role":"anon"}',true);
    execute 'set local role anon';
   else
    perform set_config('request.jwt.claims',json_build_object('sub',ids->>spec[2],'role','authenticated')::text,true);
    execute 'set local role authenticated';
   end if;
   if spec[4] like 'n=%' then
    execute q into n;
    if n = substr(spec[4],3)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (got ' || n || ')'); end if;
   else
    execute q; get diagnostics n = row_count;
    if spec[4] = 'ok' then passes := passes + 1;
    elsif spec[4] like 'rows=%' then
     if n = substr(spec[4],6)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (rows ' || n || ')'); end if;
    else fails := fails || (spec[1] || ' (was allowed)');
    end if;
   end if;
  exception when others then
   if spec[4] like 'err:%' and sqlerrm ilike '%' || substr(spec[4],5) || '%' then passes := passes + 1;
   else fails := fails || (spec[1] || ': ' || left(sqlerrm, 120)); end if;
  end;
 end loop;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
