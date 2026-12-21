-- Resource Planner internal time (internal_allocations): storage, access, guards, audit and tenant isolation.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Dates are relative: {m0}..{m6} is a Monday-to-Sunday week four weeks ahead, {n0}..{n6} the week after.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c101","t2":"00000000-0000-0000-0000-00000000c102",
  "u":"10000000-0000-0000-0000-00000000c101","w":"10000000-0000-0000-0000-00000000c103","w2":"10000000-0000-0000-0000-00000000c104",
  "r":"10000000-0000-0000-0000-00000000c105","o":"10000000-0000-0000-0000-00000000c107",
  "eo":"20000000-0000-0000-0000-00000000c101","ew":"20000000-0000-0000-0000-00000000c103","ew2":"20000000-0000-0000-0000-00000000c104",
  "er":"20000000-0000-0000-0000-00000000c105","ei":"20000000-0000-0000-0000-00000000c106","ex":"20000000-0000-0000-0000-00000000c107",
  "c":"30000000-0000-0000-0000-00000000c101","p":"40000000-0000-0000-0000-00000000c101",
  "i1":"60000000-0000-0000-0000-00000000c101","i2":"60000000-0000-0000-0000-00000000c102","i3":"60000000-0000-0000-0000-00000000c103",
  "i4":"60000000-0000-0000-0000-00000000c104","q1":"70000000-0000-0000-0000-00000000c101"}';
 m date := date_trunc('week', current_date)::date + 28;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 -- ===== set-up (privileged): two businesses, default patterns, one project, leave booked later for one person =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Planner SQL acceptance','Plan SQL','PSQ',true),('{t2}','Planner SQL other','Plan other','PSO',true)$q$,'ok'],
 ['setup modules','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id='clients_projects'$q$,'ok'],
 ['setup modules 2','',$q$update tenant_modules set enabled=true where tenant_id in('{t}','{t2}') and module_id in('resource_planning','timesheets')$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@psq.test','owner_admin','active',true),('{t}','{w}','emp@psq.test','employee','active',false),('{t}','{w2}','emp2@psq.test','employee','active',false),('{t}','{r}','rm@psq.test','resource_manager','active',false),('{t2}','{o}','owner@pso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Plan Owner','{u}'),('{ew}','{t}','Plan Employee','{w}'),('{ew2}','{t}','Plan Employee Two','{w2}'),('{er}','{t}','Plan Manager','{r}'),('{ei}','{t}','Plan Leaver',null),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup client','',$q$insert into clients(id,tenant_id,name) values('{c}','{t}','Plan Client')$q$,'ok'],
 ['setup project','',$q$insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{p}','{t}','Plan project','{c}','active','2026-01-01','2030-01-01')$q$,'ok'],
 ['setup leave periods','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew2}','{ps}','{pe}',80)$q$,'ok'],
 -- ===== who may plan internal time =====
 ['manager plans training','r',$q$insert into internal_allocations(id,tenant_id,employee_id,activity,allocation_date,hours,note,client_request_id) values('{i1}','{t}','{ew}','training','{m0}',3,'Course','{q1}')$q$,'rows=1'],
 ['owner splits the same day with business development','u',$q$insert into internal_allocations(id,tenant_id,employee_id,activity,allocation_date,hours) values('{i2}','{t}','{ew}','business_development','{m0}',2)$q$,'rows=1'],
 ['manager plans admin, management and other','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{er}','admin','{m1}',1),('{t}','{er}','management','{m1}',1.5),('{t}','{er}','other','{m1}',0.25)$q$,'rows=3'],
 ['time planned before leave is booked','r',$q$insert into internal_allocations(id,tenant_id,employee_id,activity,allocation_date,hours) values('{i3}','{t}','{ew2}','admin','{n1}',4)$q$,'rows=1'],
 ['employee cannot plan internal time','w',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{m2}',1)$q$,'err:row-level security'],
 ['other business owner cannot plan here','o',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{m2}',1)$q$,'err:row-level security'],
 ['signed-out caller cannot plan','anon',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{m2}',1)$q$,'err:permission denied'],
 ['a person from another business is refused','o',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t2}','{ew}','admin','{m2}',1)$q$,'err:CROSS_TENANT_REFERENCE'],
 -- ===== what may be stored =====
 ['leave is not an internal activity','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','leave','{m2}',1)$q$,'err:check constraint'],
 ['an invented activity is refused','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','golf','{m2}',1)$q$,'err:check constraint'],
 ['nought hours refused','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{m2}',0)$q$,'err:check constraint'],
 ['more than a day refused','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{m2}',24.25)$q$,'err:check constraint'],
 ['long note refused','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours,note) values('{t}','{ew}','admin','{m2}',1,repeat('x',201))$q$,'err:check constraint'],
 ['a retried save is not stored twice','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours,client_request_id) values('{t}','{ew}','training','{m0}',3,'{q1}')$q$,'err:duplicate key'],
 -- ===== who may read =====
 ['manager reads everyone','r',$q$select count(*) from internal_allocations where tenant_id='{t}'$q$,'n=6'],
 ['owner reads everyone','u',$q$select count(*) from internal_allocations where tenant_id='{t}'$q$,'n=6'],
 ['employee reads only their own','w',$q$select count(*) from internal_allocations$q$,'n=2'],
 ['employee does not see a colleague''s time','w',$q$select count(*) from internal_allocations where employee_id<>'{ew}'$q$,'n=0'],
 ['other business owner reads nothing','o',$q$select count(*) from internal_allocations$q$,'n=0'],
 ['signed-out caller cannot read','anon',$q$select count(*) from internal_allocations$q$,'err:permission denied'],
 -- ===== changes =====
 ['employee cannot change their own planned time','w',$q$update internal_allocations set hours=1 where id='{i1}'$q$,'rows=0'],
 ['employee cannot remove it','w',$q$delete from internal_allocations where id='{i1}'$q$,'rows=0'],
 ['other business owner cannot change it','o',$q$update internal_allocations set hours=1 where id='{i1}'$q$,'rows=0'],
 ['manager changes hours and activity','r',$q$update internal_allocations set hours=3.5, activity='admin' where id='{i1}' and version=1$q$,'rows=1'],
 ['the change moved the version on','',$q$select version from internal_allocations where id='{i1}'$q$,'n=2'],
 ['a stale save changes nothing','r',$q$update internal_allocations set hours=6 where id='{i1}' and version=1$q$,'rows=0'],
 ['planned time cannot move to another business','u',$q$update internal_allocations set tenant_id='{t2}' where id='{i2}'$q$,'err:CROSS_TENANT_REFERENCE'],
 ['nor move there with one of that business''s people','',$q$update internal_allocations set tenant_id='{t2}', employee_id='{ex}' where id='{i2}'$q$,'err:TENANT_IMMUTABLE'],
 ['owner removes a line','u',$q$delete from internal_allocations where id='{i2}'$q$,'rows=1'],
 -- ===== closure days, approved leave and inactive people, as for project bookings =====
 ['setup shutdown','u',$q$select add_shutdown('{t}','Plan shutdown','{m4}','{m4}')$q$,'ok'],
 ['no new internal time on a closure day','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','admin','{m4}',1)$q$,'err:DATE_CLOSED'],
 ['nor moved onto one','r',$q$update internal_allocations set allocation_date='{m4}' where id='{i1}'$q$,'err:DATE_CLOSED'],
 ['setup leave request','w2',$q$select request_leave('{t}','{n0}','{n2}','')$q$,'ok'],
 ['setup approve it','u',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{ew2}'),true,'',1)$q$,'ok'],
 ['time planned before the leave is kept','r',$q$select count(*) from internal_allocations where id='{i3}' and hours=4$q$,'n=1'],
 ['no new internal time on approved leave','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew2}','admin','{n0}',1)$q$,'err:PERSON_UNAVAILABLE'],
 ['nor more hours on a kept line','r',$q$update internal_allocations set hours=5 where id='{i3}'$q$,'err:PERSON_UNAVAILABLE'],
 ['a kept line can be reduced','r',$q$update internal_allocations set hours=2 where id='{i3}'$q$,'rows=1'],
 ['pending or other people''s leave does not block','r',$q$insert into internal_allocations(id,tenant_id,employee_id,activity,allocation_date,hours) values('{i4}','{t}','{ew}','other','{n0}',1)$q$,'rows=1'],
 ['setup leaver','',$q$update employees set active=false where id='{ei}'$q$,'ok'],
 ['inactive people get no new internal time','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ei}','admin','{m2}',1)$q$,'err:EMPLOYEE_INACTIVE'],
 ['setup deactivate a person with planned time','',$q$update employees set active=false where id='{ew}'$q$,'ok'],
 ['their future internal time is flagged for review','r',$q$select count(*) from internal_allocations where employee_id='{ew}' and needs_review$q$,'n=2'],
 ['nobody else''s is flagged','r',$q$select count(*) from internal_allocations where employee_id<>'{ew}' and needs_review$q$,'n=0'],
 -- ===== module switch =====
 ['setup planning off','',$q$update tenant_modules set enabled=false where tenant_id='{t}' and module_id='resource_planning'$q$,'ok'],
 ['planning off: manager reads nothing','r',$q$select count(*) from internal_allocations$q$,'n=0'],
 ['planning off: manager cannot add','r',$q$insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{er}','admin','{m2}',1)$q$,'err:row-level security'],
 ['setup planning on','',$q$update tenant_modules set enabled=true where tenant_id='{t}' and module_id='resource_planning'$q$,'ok'],
 ['data is kept while switched off','r',$q$select count(*) from internal_allocations$q$,'n=6'],
 -- ===== nothing leaks into projects, billable work or timesheets; every change is audited =====
 ['no dummy project was created','',$q$select count(*) from projects where tenant_id in('{t}','{t2}')$q$,'n=1'],
 ['no project booking was created','',$q$select count(*) from allocations where tenant_id in('{t}','{t2}')$q$,'n=0'],
 ['no timesheet line was created','',$q$select count(*) from timesheet_lines where tenant_id in('{t}','{t2}')$q$,'n=0'],
 ['inserts, changes and removals are in the audit history','',$q$select count(distinct action) from audit_log where tenant_id='{t}' and record_table='internal_allocations' and category='allocation'$q$,'n=3'],
 ['the other business holds none of it','',$q$select count(*) from internal_allocations where tenant_id='{t2}'$q$,'n=0']
 ];
begin
 for k in 0..6 loop
  ids := ids || jsonb_build_object('m' || k, (m + k)::text, 'n' || k, (m + 7 + k)::text);
 end loop;
 ids := ids || jsonb_build_object('ps', (m - 100)::text, 'pe', (m + 200)::text);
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
