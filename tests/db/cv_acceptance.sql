-- Employee CV source: who may read it and exactly what it returns. Isolated fixtures only; the final
-- RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c001","t2":"00000000-0000-0000-0000-00000000c002",
  "u":"10000000-0000-0000-0000-00000000c001","w":"10000000-0000-0000-0000-00000000c003","w2":"10000000-0000-0000-0000-00000000c004",
  "r":"10000000-0000-0000-0000-00000000c005","x":"10000000-0000-0000-0000-00000000c006","o":"10000000-0000-0000-0000-00000000c007",
  "eo":"20000000-0000-0000-0000-00000000c001","ew":"20000000-0000-0000-0000-00000000c003","ew2":"20000000-0000-0000-0000-00000000c004",
  "er":"20000000-0000-0000-0000-00000000c005","ex":"20000000-0000-0000-0000-00000000c007",
  "c":"30000000-0000-0000-0000-00000000c001","p":"40000000-0000-0000-0000-00000000c001","p2":"40000000-0000-0000-0000-00000000c002","pf":"40000000-0000-0000-0000-00000000c003"}';
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 -- ===== set-up (privileged) =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','CV SQL acceptance','CV SQL','CVS',true),('{t2}','CV SQL other','CV other','CVO',true)$q$,'ok'],
 ['setup modules','',$q$update tenant_modules set enabled=true where tenant_id='{t}' and module_id='clients_projects'$q$,'ok'],
 ['setup modules 2','',$q$update tenant_modules set enabled=true where tenant_id='{t}' and module_id in('resource_planning','commercial')$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@cvs.test','owner_admin','active',true),('{t}','{w}','emp@cvs.test','employee','active',false),('{t}','{w2}','emp2@cvs.test','employee','active',false),('{t}','{r}','rm@cvs.test','resource_manager','active',true),('{t}','{x}','unlinked@cvs.test','employee','active',false),('{t2}','{o}','owner@cvo.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,job_title,email,user_id) values('{eo}','{t}','CV Owner','Director','owner-directory@cvs.test','{u}'),('{ew}','{t}','CV Employee','Planner','SECRET-EMAIL@cvs.test','{w}'),('{ew2}','{t}','CV Employee Two','Planner',null,'{w2}'),('{er}','{t}','CV Manager','Manager',null,'{r}'),('{ex}','{t2}','Other Owner','Director',null,'{o}')$q$,'ok'],
 ['setup client','',$q$insert into clients(id,tenant_id,name) values('{c}','{t}','CV Client Ltd')$q$,'ok'],
 ['setup projects','',$q$insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{p}','{t}','Ongoing project','{c}','active','2026-01-01','2030-01-01'),('{p2}','{t}','Finished project','{c}','active','2026-01-01','2030-01-01'),('{pf}','{t}','Future project','{c}','active','2026-01-01','2030-01-01')$q$,'ok'],
 ['setup planned work','',$q$insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours,note) values('{t}','{ew}','{p}','{dm30}',8,'SECRET-NOTE'),('{t}','{ew}','{p}','{dm1}',8,null),('{t}','{ew}','{p}','{dp5}',8,null),('{t}','{ew}','{p2}','{dm60}',7,null),('{t}','{ew}','{p2}','{dm40}',7,null),('{t}','{ew}','{pf}','{dp9}',6,null)$q$,'ok'],
 ['setup fee','',$q$insert into project_commercials(tenant_id,project_id,agreed_fee,budget_hours) values('{t}','{p}',918273645,55443) on conflict (project_id) do update set agreed_fee=918273645,budget_hours=55443$q$,'ok'],
 ['setup training','u',$q$insert into training_records(tenant_id,employee_id,kind,title,provider,status,completed_on,expires_on,notes) values('{t}','{ew}','course','Done course','Provider A','completed','{dm60}',null,'SECRET-TRAINING-NOTE'),('{t}','{ew}','certification','Done certificate','Provider B','completed','{dm30}','{dp9}',''),('{t}','{ew}','goal','Private development goal','','completed','{dm30}',null,''),('{t}','{ew}','course','Planned course','','planned',null,null,'')$q$,'ok'],
 ['setup private profile','w',$q$insert into employee_private_profiles(tenant_id,employee_id,personal_email,home_address,emergency_name) values('{t}','{ew}','SECRET-PERSONAL@home.test','SECRET-ADDRESS','SECRET-CONTACT')$q$,'ok'],
 -- ===== who may make a CV =====
 ['the person reads their own CV details','w',$q$select employee_cv_source('{t}','{ew}')$q$,'ok'],
 ['an Owner/Admin reads a person''s CV details','u',$q$select employee_cv_source('{t}','{ew}')$q$,'ok'],
 ['a Resource Manager is refused','r',$q$select employee_cv_source('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['a Resource Manager still gets their own','r',$q$select employee_cv_source('{t}','{er}')$q$,'ok'],
 ['another employee is refused','w2',$q$select employee_cv_source('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['an unlinked login is refused','x',$q$select employee_cv_source('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['another business''s owner is refused','o',$q$select employee_cv_source('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['an owner cannot reach a person in another business','u',$q$select employee_cv_source('{t}','{ex}')$q$,'err:NOT_AUTHORISED'],
 ['an owner cannot use another business id','u',$q$select employee_cv_source('{t2}','{ex}')$q$,'err:NOT_AUTHORISED'],
 ['a signed-out caller is refused','anon',$q$select employee_cv_source('{t}','{ew}')$q$,'err:permission denied'],
 -- ===== exactly what comes back =====
 ['only the four allowlisted parts','w',$q$select count(*) from jsonb_object_keys(employee_cv_source('{t}','{ew}')) k where k not in('person','projects','training','project_history')$q$,'n=0'],
 ['person is name and job title only','w',$q$select count(*) from jsonb_object_keys(employee_cv_source('{t}','{ew}')->'person') k where k not in('full_name','job_title')$q$,'n=0'],
 ['projects carry only allowlisted fields','w',$q$select count(*) from jsonb_array_elements(employee_cv_source('{t}','{ew}')->'projects') e, jsonb_object_keys(e) k where k not in('project_id','reference','name','client','first_on','last_on','ongoing')$q$,'n=0'],
 ['training carries only allowlisted fields','w',$q$select count(*) from jsonb_array_elements(employee_cv_source('{t}','{ew}')->'training') e, jsonb_object_keys(e) k where k not in('id','kind','title','provider','completed_on','expires_on')$q$,'n=0'],
 ['no notes, private details, fees or hours','w',$q$select count(*) where employee_cv_source('{t}','{ew}')::text ~* 'SECRET|918273645|55443|hours|email|address'$q$,'n=0'],
 ['same for the Owner/Admin','u',$q$select count(*) where employee_cv_source('{t}','{ew}')::text ~* 'SECRET|918273645|55443|hours|email|address'$q$,'n=0'],
 ['two projects with work up to today','w',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=2'],
 ['a project planned only in the future is not offered','w',$q$select count(*) from jsonb_array_elements(employee_cv_source('{t}','{ew}')->'projects') e where e->>'name'='Future project'$q$,'n=0'],
 ['work still planned is ongoing, with dates up to today only','w',$q$select count(*) from jsonb_array_elements(employee_cv_source('{t}','{ew}')->'projects') e where e->>'name'='Ongoing project' and (e->>'ongoing')::boolean and e->>'first_on'='{dm30}' and e->>'last_on'='{dm1}' and e->>'client'='CV Client Ltd'$q$,'n=1'],
 ['finished work keeps its real dates','w',$q$select count(*) from jsonb_array_elements(employee_cv_source('{t}','{ew}')->'projects') e where e->>'name'='Finished project' and not (e->>'ongoing')::boolean and e->>'first_on'='{dm60}' and e->>'last_on'='{dm40}'$q$,'n=1'],
 ['only completed courses and certificates','w',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'training')$q$,'n=2'],
 ['no development goals or planned training','w',$q$select count(*) from jsonb_array_elements(employee_cv_source('{t}','{ew}')->'training') e where e->>'kind'='goal' or e->>'title'='Planned course'$q$,'n=0'],
 ['a person with no history gets empty lists','w2',$q$select jsonb_array_length(employee_cv_source('{t}','{ew2}')->'projects')+jsonb_array_length(employee_cv_source('{t}','{ew2}')->'training')$q$,'n=0'],
 -- ===== switched-off modules =====
 ['setup planning off','',$q$update tenant_modules set enabled=false where tenant_id='{t}' and module_id='resource_planning'$q$,'ok'],
 ['no project history when planning is off','w',$q$select count(*) where jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')=0 and not (employee_cv_source('{t}','{ew}')->>'project_history')::boolean$q$,'n=1'],
 ['Owner/Admin gets none either','u',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'projects')$q$,'n=0'],
 ['training is still offered','w',$q$select jsonb_array_length(employee_cv_source('{t}','{ew}')->'training')$q$,'n=2'],
 ['a business with projects off gets none','o',$q$select count(*) where not (employee_cv_source('{t2}','{ex}')->>'project_history')::boolean$q$,'n=1'],
 ['reading CV details changed nothing','',$q$select (select count(*) from allocations where tenant_id='{t}')+(select count(*) from training_records where tenant_id='{t}')$q$,'n=10']
 ];
begin
 ids := ids || jsonb_build_object('dm60', (current_date - 60)::text, 'dm40', (current_date - 40)::text, 'dm30', (current_date - 30)::text, 'dm1', (current_date - 1)::text, 'dp5', (current_date + 5)::text, 'dp9', (current_date + 9)::text);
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
