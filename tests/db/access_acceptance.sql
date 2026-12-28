-- Database acceptance checks for tenant isolation, roles, modules and business rules.
-- Runs entirely inside one transaction and always ends by raising, so nothing is kept.
-- The final error message reports: RESULT passes=<n> fails={...}. Expect fails={}. Private run: python3 tests/db/local/access_acceptance.py (throwaway local database).
do $$
declare
  v_river boolean;
  tA uuid := '00000000-0000-0000-0000-00000000000a';
  tB uuid := '00000000-0000-0000-0000-00000000000b';
  uAdmA uuid := '10000000-0000-0000-0000-000000000001';
  uRmA  uuid := '10000000-0000-0000-0000-000000000002';
  uEmpA uuid := '10000000-0000-0000-0000-000000000003';
  uAdmB uuid := '10000000-0000-0000-0000-000000000004';
  uMulti uuid := '10000000-0000-0000-0000-000000000005';
  uPlat uuid := '10000000-0000-0000-0000-000000000006';
  eA1 uuid := '20000000-0000-0000-0000-000000000001';
  eA2 uuid := '20000000-0000-0000-0000-000000000002';
  eAm uuid := '20000000-0000-0000-0000-000000000003';
  eB1 uuid := '20000000-0000-0000-0000-000000000004';
  eRm uuid := '20000000-0000-0000-0000-000000000005';
  cA uuid := '30000000-0000-0000-0000-000000000001';
  cB uuid := '30000000-0000-0000-0000-000000000002';
  pA uuid := '40000000-0000-0000-0000-000000000001';
  pA2 uuid := '40000000-0000-0000-0000-000000000002';
  pB uuid := '40000000-0000-0000-0000-000000000003';
  pDraft uuid := '40000000-0000-0000-0000-000000000004';
  today date;
  n int;
  t text;
  passes int := 0;
  fails text[] := '{}';
begin
  -- ---------- Fixtures (as the service, no user) ----------
  perform set_config('request.jwt.claims', '', true);
  insert into tenants (id, business_name, display_name, project_prefix) values
    (tA, 'Test Tenant A', 'A', 'TTA'), (tB, 'Test Tenant B', 'B', 'TTB');
  update tenant_modules set enabled = true where tenant_id = tA and module_id = 'clients_projects';
  update tenant_modules set enabled = true where tenant_id = tA and module_id in ('resource_planning', 'commercial');
  update tenant_modules set enabled = true where tenant_id = tB and module_id = 'clients_projects';
  insert into platform_admins (user_id, email) values (uPlat, 'plat@test.invalid');
  insert into tenant_memberships (tenant_id, user_id, email, role, status) values
    (tA, uAdmA, 'adma@test.invalid', 'owner_admin', 'active'),
    (tA, uRmA, 'rma@test.invalid', 'resource_manager', 'active'),
    (tA, uEmpA, 'empa@test.invalid', 'employee', 'active'),
    (tB, uAdmB, 'admb@test.invalid', 'owner_admin', 'active'),
    (tA, uMulti, 'multi@test.invalid', 'employee', 'active'),
    (tB, uMulti, 'multi@test.invalid', 'owner_admin', 'active');
  insert into employees (id, tenant_id, full_name, user_id) values
    (eA1, tA, 'Alice A', uEmpA), (eA2, tA, 'Bob A', null), (eAm, tA, 'Multi A', uMulti), (eB1, tB, 'Brenda B', null), (eRm, tA, 'Rita A', uRmA);
  insert into clients (id, tenant_id, name) values (cA, tA, 'Client A'), (cB, tB, 'Client B');
  today := tenant_today(tA);
  insert into projects (id, tenant_id, name, client_id, status, start_date, planned_finish_date) values
    (pA, tA, 'Project A', cA, 'active', today - 30, today + 60),
    (pA2, tA, 'Project A2', cA, 'active', today - 30, today + 60),
    (pB, tB, 'Project B', cB, 'active', today - 30, today + 60),
    (pDraft, tA, 'Draft A', cA, 'draft', today, today + 10);
  insert into project_commercials (project_id, tenant_id, agreed_fee, budget_hours) values (pA, tA, 10000, 100);
  insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values
    (tA, eA1, pA, today + 1, 4), (tA, eA2, pA, today + 1, 7.5), (tA, eA1, pA, today - 1, 3);

  -- T: project references use prefix + 4-digit sequence per tenant
  select count(*) into n from projects where reference in ('TTA-0001', 'TTA-0002', 'TTB-0001', 'TTA-0003');
  if n = 4 then passes := passes + 1; else fails := fails || ('references ' || n); end if;

  -- ---------- Owner/Admin of A ----------
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from projects;
  if n = 3 then passes := passes + 1; else fails := fails || ('adminA projects ' || n); end if;
  select count(*) into n from projects where tenant_id = tB;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'adminA sees B projects'); end if;
  select count(*) into n from employees where tenant_id = tB;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'adminA sees B employees'); end if;
  select count(*) into n from project_commercials;
  if n = 1 then passes := passes + 1; else fails := fails || ('adminA commercials ' || n); end if;
  begin
    insert into projects (tenant_id, name, status, start_date, planned_finish_date) values (tB, 'Sneaky', 'active', today, today);
    fails := array_append(fails, 'adminA inserted into B');
  exception when others then passes := passes + 1; end;
  begin
    insert into projects (tenant_id, name, client_id, status, start_date, planned_finish_date) values (tA, 'Cross', cB, 'active', today, today);
    fails := array_append(fails, 'cross-tenant client accepted');
  exception when foreign_key_violation then passes := passes + 1; end;
  begin
    insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values (tA, eB1, pA, today, 1);
    fails := array_append(fails, 'cross-tenant employee accepted');
  exception when foreign_key_violation then passes := passes + 1; end;
  update tenant_modules set enabled = false where tenant_id = tA and module_id = 'commercial';
  get diagnostics n = row_count;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'tenant admin changed a module'); end if;
  begin
    update tenant_memberships set role = 'employee' where user_id = uAdmA and tenant_id = tA;
    fails := array_append(fails, 'self role change allowed');
  exception when others then
    if sqlerrm like 'SELF_CHANGE%' then passes := passes + 1; else fails := fails || ('self change: ' || sqlerrm); end if;
  end;
  begin
    update tenants set status = 'suspended' where id = tA;
    fails := array_append(fails, 'tenant admin suspended tenant');
  exception when others then
    if sqlerrm like 'PLATFORM_ONLY%' then passes := passes + 1; else fails := fails || ('suspend: ' || sqlerrm); end if;
  end;
  begin
    insert into audit_log (tenant_id, category, action, record_table) values (tA, 'project', 'insert', 'x');
    fails := array_append(fails, 'user wrote audit');
  exception when insufficient_privilege then passes := passes + 1; end;
  select count(*) into n from audit_log where category = 'allocation' and tenant_id = tA;
  if n = 3 then passes := passes + 1; else fails := fails || ('adminA allocation audit ' || n); end if;
  begin
    insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values (tA, eA1, pDraft, today, 1);
    fails := array_append(fails, 'draft project accepted allocation');
  exception when others then
    if sqlerrm like 'PROJECT_NOT_ALLOCATABLE%' then passes := passes + 1; else fails := fails || ('draft: ' || sqlerrm); end if;
  end;
  begin
    insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values (tA, eA1, pA, today, 0);
    fails := array_append(fails, 'zero hours accepted');
  exception when check_violation then passes := passes + 1; end;
  begin
    update projects set status = 'completed' where id = pA;
    fails := array_append(fails, 'closed project with future allocations');
  exception when others then
    if sqlerrm like 'PROJECT_HAS_FUTURE_ALLOCATIONS%' then passes := passes + 1; else fails := fails || ('close: ' || sqlerrm); end if;
  end;
  begin
    insert into working_patterns (tenant_id, employee_id, effective_from, thu_hours, fri_hours) values (tA, eA1, today - 7, 0, 0);
    fails := array_append(fails, 'past pattern rewrote history');
  exception when others then
    if sqlerrm like 'PATTERN_REWRITES_HISTORY%' then passes := passes + 1; else fails := fails || ('pattern: ' || sqlerrm); end if;
  end;
  insert into working_patterns (tenant_id, employee_id, effective_from, thu_hours, fri_hours) values (tA, eA1, today + 1, 0, 0);
  passes := passes + 1;
  begin
    update projects set reference = 'TTA-9999' where id = pA;
    fails := array_append(fails, 'reference changed');
  exception when others then passes := passes + 1; end;
  update employees set active = false where id = eA2;
  select count(*) into n from allocations where employee_id = eA2 and needs_review;
  if n = 1 then passes := passes + 1; else fails := fails || ('deactivation flags ' || n); end if;
  begin
    insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values (tA, eA2, pA2, today + 2, 1);
    fails := array_append(fails, 'inactive employee allocated');
  exception when others then
    if sqlerrm like 'EMPLOYEE_INACTIVE%' then passes := passes + 1; else fails := fails || ('inactive: ' || sqlerrm); end if;
  end;

  -- ---------- Resource Manager of A ----------
  perform set_config('request.jwt.claims', json_build_object('sub', uRmA, 'role', 'authenticated')::text, true);
  select count(*) into n from project_commercials;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'RM sees commercials without grant'); end if;
  -- Director-controlled project access (migration 0100, decided 21/12/2026): a manager sees a project and its bookings only while on its team.
  select count(*) into n from allocations;
  if n = 0 then passes := passes + 1; else fails := fails || ('RM off the team sees bookings ' || n); end if;
  select count(*) into n from projects;
  if n = 0 then passes := passes + 1; else fails := fails || ('RM off the team sees projects ' || n); end if;
  begin
    insert into project_team (tenant_id, project_id, employee_id, project_role) values (tA, pA, eRm, 'member');
    fails := array_append(fails, 'RM added themselves to a project team');
  exception when others then passes := passes + 1; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into project_team (tenant_id, project_id, employee_id, project_role) values (tA, pA, eRm, 'member');
  perform set_config('request.jwt.claims', json_build_object('sub', uRmA, 'role', 'authenticated')::text, true);
  select count(*) into n from projects;
  if n = 1 then passes := passes + 1; else fails := fails || ('RM on the team projects ' || n); end if;
  select count(*) into n from allocations;
  if n = 3 then passes := passes + 1; else fails := fails || ('RM allocations ' || n); end if;
  select count(*) into n from project_commercials;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'RM on the team sees commercials without grant'); end if;
  select count(*) into n from audit_log;
  if n = 0 then passes := passes + 1; else fails := fails || ('RM sees audit ' || n); end if;
  begin
    update tenant_memberships set role = 'owner_admin' where user_id = uRmA;
    get diagnostics n = row_count;
    if n = 0 then passes := passes + 1; else fails := array_append(fails, 'RM escalated role'); end if;
  exception when others then passes := passes + 1; end;

  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  update tenant_memberships set commercial_access = true where user_id = uRmA;
  perform set_config('request.jwt.claims', json_build_object('sub', uRmA, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from project_commercials;
  if n = 1 then passes := passes + 1; else fails := array_append(fails, 'RM with grant cannot see commercials'); end if;
  select count(*) into n from project_commercials where project_id <> pA;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'RM with grant sees fees of unassigned projects'); end if;
  -- Fee history is Owner/Admin only since migration 0100, even for a manager with the commercial grant.
  select count(*) into n from audit_log;
  if n = 0 then passes := passes + 1; else fails := fails || ('RM with grant sees audit ' || n); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  select count(*) into n from audit_log where category = 'commercial' and tenant_id = tA;
  if n = 1 then passes := passes + 1; else fails := fails || ('adminA commercial audit ' || n); end if;

  -- ---------- Employee of A ----------
  perform set_config('request.jwt.claims', json_build_object('sub', uEmpA, 'role', 'authenticated')::text, true);
  select count(*) into n from project_commercials;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'employee sees commercials'); end if;
  select count(*) into n from allocations;
  if n = 2 then passes := passes + 1; else fails := fails || ('employee allocations ' || n); end if;
  select count(*) into n from employees;
  if n = 1 then passes := passes + 1; else fails := fails || ('employee sees employees ' || n); end if;
  select count(*) into n from clients;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'employee sees clients'); end if;
  -- Bookings never give access: booked on Project A but not on its team, the employee sees no project and no client name.
  select count(*) into n from projects;
  if n = 0 then passes := passes + 1; else fails := fails || ('booked employee off the team sees projects ' || n); end if;
  select count(*) into n from my_project_client_names(tA);
  if n = 0 then passes := passes + 1; else fails := fails || ('booked employee off the team gets client names ' || n); end if;
  begin
    insert into project_team (tenant_id, project_id, employee_id, project_role) values (tA, pA, eA1, 'member');
    fails := array_append(fails, 'employee added themselves to a project team');
  exception when others then passes := passes + 1; end;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  insert into project_team (tenant_id, project_id, employee_id, project_role) values (tA, pA, eA1, 'member');
  perform set_config('request.jwt.claims', json_build_object('sub', uEmpA, 'role', 'authenticated')::text, true);
  select count(*) into n from projects;
  if n = 1 then passes := passes + 1; else fails := fails || ('employee projects ' || n); end if;
  select count(*) into n from project_commercials;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'assigned employee sees commercials'); end if;
  select count(*) into n from clients;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'assigned employee sees clients'); end if;
  begin
    insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values (tA, eA1, pA, today, 1);
    fails := array_append(fails, 'employee created allocation');
  exception when others then passes := passes + 1; end;

  -- ---------- Multi-tenant user: employee in A, admin in B ----------
  -- Invitations: only Owner/Admins may invite (Employee here); unknown emails need an account first
  begin
    perform add_member_invitation(tA, 'someone@test.invalid', 'employee');
    fails := array_append(fails, 'employee could invite');
  exception when others then
    if sqlerrm like 'NOT_AUTHORISED%' then passes := passes + 1; else fails := fails || ('emp invite: ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', uMulti, 'role', 'authenticated')::text, true);
  select count(*) into n from projects where tenant_id = tA;
  if n = 0 then passes := passes + 1; else fails := fails || ('multi sees A projects ' || n); end if;
  select count(*) into n from projects where tenant_id = tB;
  if n = 1 then passes := passes + 1; else fails := fails || ('multi B projects ' || n); end if;
  select count(*) into n from employees where tenant_id = tB;
  if n = 1 then passes := passes + 1; else fails := fails || ('multi B employees ' || n); end if;

  -- ---------- Admin of B: Resource Planning disabled ----------
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmB, 'role', 'authenticated')::text, true);
  begin
    insert into allocations (tenant_id, employee_id, project_id, allocation_date, hours) values (tB, eB1, pB, today, 1);
    fails := array_append(fails, 'allocation allowed with module off');
  exception when others then passes := passes + 1; end;
  select count(*) into n from projects;
  if n = 1 then passes := passes + 1; else fails := fails || ('adminB projects ' || n); end if;

  -- ---------- Platform admin ----------
  perform set_config('request.jwt.claims', json_build_object('sub', uPlat, 'role', 'authenticated')::text, true);
  select count(*) into n from tenants where id in (tA, tB);
  if n = 2 then passes := passes + 1; else fails := fails || ('platform tenants ' || n); end if;
  select count(*) into n from projects;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'platform admin sees projects'); end if;
  select count(*) into n from employees;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'platform admin sees employees'); end if;
  select count(*) into n from project_commercials;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'platform admin sees fees'); end if;
  begin
    perform add_member_invitation(tA, 'someone@test.invalid', 'employee');
    fails := array_append(fails, 'platform admin invited an employee');
  exception when others then
    if sqlerrm like 'NOT_AUTHORISED%' then passes := passes + 1; else fails := fails || ('plat invite: ' || sqlerrm); end if;
  end;
  begin
    perform add_member_invitation(tA, 'nobody-here@test.invalid', 'owner_admin');
    fails := array_append(fails, 'invitation without account accepted');
  exception when others then
    if sqlerrm like 'NO_ACCOUNT%' then passes := passes + 1; else fails := fails || ('no account: ' || sqlerrm); end if;
  end;
  begin
    update tenant_modules set enabled = false where tenant_id = tA and module_id = 'clients_projects';
    fails := array_append(fails, 'disabled module with dependants');
  exception when others then
    if sqlerrm like 'MODULE_HAS_DEPENDANTS%' then passes := passes + 1; else fails := fails || ('dependants: ' || sqlerrm); end if;
  end;
  update tenant_modules set enabled = false where tenant_id = tB and module_id = 'clients_projects';
  begin
    update tenant_modules set enabled = true where tenant_id = tB and module_id = 'resource_planning';
    fails := array_append(fails, 'enabled module without dependency');
  exception when others then
    if sqlerrm like 'MODULE_DEPENDENCY_DISABLED%' then passes := passes + 1; else fails := fails || ('dependency: ' || sqlerrm); end if;
  end;
  update tenant_modules set enabled = true where tenant_id = tB and module_id = 'clients_projects';
  update tenant_modules set enabled = false where tenant_id = tA and module_id = 'commercial';
  select count(*) into n from audit_log where category = 'module' and tenant_id in (tA, tB);
  if n >= 3 then passes := passes + 1; else fails := fails || ('platform module audit ' || n); end if;

  -- Commercial disabled: admin A loses fees but keeps projects; re-enabling restores the same row
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  select count(*) into n from project_commercials;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'fees visible with Commercial off'); end if;
  select count(*) into n from projects;
  if n = 3 then passes := passes + 1; else fails := array_append(fails, 'projects lost with Commercial off'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uPlat, 'role', 'authenticated')::text, true);
  update tenant_modules set enabled = true where tenant_id = tA and module_id = 'commercial';
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  select count(*) into n from project_commercials where agreed_fee = 10000;
  if n = 1 then passes := passes + 1; else fails := array_append(fails, 'fees not restored'); end if;

  -- Suspended tenant: all access gone; suspended membership likewise
  perform set_config('request.jwt.claims', json_build_object('sub', uPlat, 'role', 'authenticated')::text, true);
  update tenants set status = 'suspended' where id = tA;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  select count(*) into n from projects;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'suspended tenant still readable'); end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  update tenants set status = 'active' where id = tA;
  update tenant_memberships set status = 'suspended' where user_id = uRmA;
  perform set_config('request.jwt.claims', json_build_object('sub', uRmA, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from allocations;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'suspended member still reads'); end if;

  -- Platform overview: setup counts for platform admins only
  perform set_config('request.jwt.claims', json_build_object('sub', uPlat, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select owners_active into n from platform_tenant_overview() where tenant_id = tB;
  if n = 2 then passes := passes + 1; else fails := fails || ('overview owners ' || n); end if; -- adminB and multi
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  begin
    perform * from platform_tenant_overview();
    fails := array_append(fails, 'tenant admin read platform overview');
  exception when others then
    if sqlerrm like 'NOT_AUTHORISED%' then passes := passes + 1; else fails := fails || ('overview: ' || sqlerrm); end if;
  end;

  -- Stage 6: inactive clients can't get new projects; employees see client names only for allocated projects
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  update tenant_memberships set status = 'active' where user_id = uRmA;
  update clients set active = false where id = cA;
  perform set_config('request.jwt.claims', json_build_object('sub', uRmA, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into projects (tenant_id, name, client_id, status, start_date, planned_finish_date) values (tA, 'Inactive client', cA, 'draft', today, today);
    fails := array_append(fails, 'project on inactive client');
  exception when others then
    if sqlerrm like 'CLIENT_INACTIVE%' then passes := passes + 1; else fails := fails || ('inactive client: ' || sqlerrm); end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', uEmpA, 'role', 'authenticated')::text, true);
  select count(*) into n from clients;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'employee reads clients'); end if;
  select count(*) into n from my_project_client_names(tA);
  if n = 1 then passes := passes + 1; else fails := fails || ('employee client names ' || n); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmB, 'role', 'authenticated')::text, true);
  select count(*) into n from my_project_client_names(tA);
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'other business reads client names'); end if;

  -- Project stage 1: team members see their project; viewers can't add records; other businesses can't see the team
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  update tenant_modules set enabled = true where tenant_id = tA and module_id = 'rfis';
  insert into project_modules (tenant_id, project_id, module_id) values (tA, pA2, 'rfis');
  insert into project_team (tenant_id, project_id, employee_id, project_role) values (tA, pA2, eAm, 'viewer');
  perform set_config('request.jwt.claims', json_build_object('sub', uMulti, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from projects where tenant_id = tA;
  if n = 1 then passes := passes + 1; else fails := fails || ('team viewer projects ' || n); end if;
  begin
    insert into project_records (tenant_id, project_id, module_id, title) values (tA, pA2, 'rfis', 'Q');
    fails := array_append(fails, 'viewer added record');
  exception when others then passes := passes + 1; end;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmB, 'role', 'authenticated')::text, true);
  select count(*) into n from project_team;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'other business sees team'); end if;

  -- Health settings use project permissions; weights never expose commercial figures.
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  insert into project_health_settings (tenant_id, project_id) values (tA, pA2);
  select count(*) into n from project_health_settings where project_id = pA2;
  if n = 1 then passes := passes + 1; else fails := array_append(fails, 'health owner read'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uMulti, 'role', 'authenticated')::text, true);
  select count(*) into n from project_health_settings where project_id = pA2;
  if n = 1 then passes := passes + 1; else fails := array_append(fails, 'health viewer read'); end if;
  update project_health_settings set actions_weight = 90 where project_id = pA2;
  get diagnostics n = row_count;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'health viewer write'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmB, 'role', 'authenticated')::text, true);
  select count(*) into n from project_health_settings where project_id = pA2;
  if n = 0 then passes := passes + 1; else fails := array_append(fails, 'health cross business read'); end if;

  -- Business dashboard configuration: owner writes, viewers read configuration only,
  -- outsiders cannot read, and project managers do not become business settings admins.
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmA, 'role', 'authenticated')::text, true);
  insert into tenant_dashboard_settings (tenant_id) values (tA);
  select count(*) into n from tenant_dashboard_settings where tenant_id=tA;
  if n=1 then passes:=passes+1; else fails := array_append(fails, 'dashboard owner read'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uMulti, 'role', 'authenticated')::text, true);
  select count(*) into n from tenant_dashboard_settings where tenant_id=tA;
  if n=1 then passes:=passes+1; else fails := array_append(fails, 'dashboard member read'); end if;
  update tenant_dashboard_settings set config=jsonb_set(config,'{freshness,milestones}','14') where tenant_id=tA;
  get diagnostics n=row_count;
  if n=0 then passes:=passes+1; else fails := array_append(fails, 'dashboard member wrote'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uRmA, 'role', 'authenticated')::text, true);
  update tenant_dashboard_settings set config=jsonb_set(config,'{freshness,milestones}','14') where tenant_id=tA;
  get diagnostics n=row_count;
  if n=0 then passes:=passes+1; else fails := array_append(fails, 'dashboard RM wrote'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uAdmB, 'role', 'authenticated')::text, true);
  select count(*) into n from tenant_dashboard_settings where tenant_id=tA;
  if n=0 then passes:=passes+1; else fails := array_append(fails, 'dashboard cross tenant read'); end if;
  execute 'reset role';
  -- Client profiles: linked contacts, verification and controlled proposals.
  execute 'reset role';
  perform set_config('request.jwt.claims','',true);
  update clients set profile='{"legal_name":"Client A Limited","registration_number":"00123456","jurisdiction":"UK","registered_address":"1 Test Street"}' where id=cA;
  insert into client_contacts(tenant_id,client_id,name,roles) values(tA,cA,'Shared contact',array['relationship','invoice_approver']);
  perform set_config('request.jwt.claims',json_build_object('sub',uAdmA,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  select version into n from clients where id=cA;
  perform verify_client_profile(cA,n,'Checked test incorporation evidence');
  begin update clients set name='Unreviewed replacement' where id=cA;fails := array_append(fails, 'verified client direct replacement');exception when others then if sqlerrm like 'SENSITIVE_CHANGE_REVIEW_REQUIRED%' then passes:=passes+1;else fails:=fails||sqlerrm;end if;end;
  select count(*) into n from client_contacts where client_id=cA and roles @> array['relationship','invoice_approver'];if n=1 then passes:=passes+1;else fails := array_append(fails, 'multi role contact');end if;
  perform set_config('request.jwt.claims',json_build_object('sub',uEmpA,'role','authenticated')::text,true);
  select count(*) into n from client_contacts where client_id=cA;if n=0 then passes:=passes+1;else fails := array_append(fails, 'employee client contacts disclosure');end if;
  perform set_config('request.jwt.claims',json_build_object('sub',uAdmB,'role','authenticated')::text,true);
  select count(*) into n from client_contacts where client_id=cA;if n=0 then passes:=passes+1;else fails := array_append(fails, 'cross tenant client contacts');end if;
  execute 'reset role';perform set_config('request.jwt.claims','',true);
  select count(*) into n from audit_log where tenant_id=tA and category='client' and record_id=cA::text;if n>0 then passes:=passes+1;else fails := array_append(fails, 'client audit missing');end if;

  -- Appointment boundary regression (full-suite isolated fixtures).
  insert into project_appointments(tenant_id,project_id,contracting_client_id,invoicing_client_id,title) values(tA,pA,cA,cA,'Access acceptance appointment');
  perform set_config('request.jwt.claims',json_build_object('sub',uAdmB,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  select count(*) into n from project_appointments where tenant_id=tA;if n=0 then passes:=passes+1;else fails := array_append(fails, 'cross tenant appointments');end if;
  execute 'reset role';perform set_config('request.jwt.claims','',true);
  -- Prepared owner-only River schema: no protected owner is inferred from these fixture admins.
  -- Skipped on the earlier schema; only read-only capability checks, no real grants or owner changes.
  if to_regprocedure('public.river_access(uuid)') is not null then
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub',uAdmA,'role','authenticated')::text,true);
    execute 'set local role authenticated';
    execute 'select (public.river_access($1)->>''allowed'')::boolean' into v_river using tA;
    if v_river is false then passes:=passes+1; else fails:=array_append(fails,'River inferred fixture admin as owner'); end if;
    execute 'select (public.river_access($1)->>''allowed'')::boolean' into v_river using tB;
    if v_river is false then passes:=passes+1; else fails:=array_append(fails,'River cross tenant capability'); end if;
    execute 'reset role'; perform set_config('request.jwt.claims','',true);
  end if;
  -- Plan adds no direct-write privileges and uses tenant-checked actions.
  if to_regclass('public.plan_programmes') is not null then
    if not has_table_privilege('authenticated','public.plan_programmes','INSERT') and not has_table_privilege('authenticated','public.plan_programmes','UPDATE') and not has_table_privilege('authenticated','public.plan_programmes','DELETE') then passes:=passes+1;else fails:=array_append(fails,'Plan direct writes');end if;
    if not has_function_privilege('anon','public.plan_create(uuid,uuid,text,text,text,uuid,uuid,jsonb)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Plan anonymous create');end if;
  end if;
  -- Leave in days: dedicated paths, no raw colleague records or private-fact direct grants.
  if to_regprocedure('public.leave_book(uuid,uuid,text,date,date,text,text,text,uuid)') is not null then
    if not has_function_privilege('anon','public.leave_book(uuid,uuid,text,date,date,text,text,text,uuid)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Leave anonymous booking');end if;
    if not has_table_privilege('authenticated','public.leave_requests','INSERT') and not has_table_privilege('authenticated','public.leave_requests','UPDATE') then passes:=passes+1;else fails:=array_append(fails,'Leave direct writes');end if;
    if not has_table_privilege('authenticated','public.employee_leave_facts','SELECT') then passes:=passes+1;else fails:=array_append(fails,'Leave private-facts direct reads');end if;
    if not has_table_privilege('authenticated','public.leave_policy_documents','UPDATE') then passes:=passes+1;else fails:=array_append(fails,'Leave policy direct writes');end if;
    if not has_function_privilege('authenticated','public.leave_check(uuid,uuid,text,date,date,text,text,uuid,boolean)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Leave helper callable');end if;
    if not has_function_privilege('anon','public.company_availability(uuid,date,date)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Leave anonymous company calendar');end if;
  end if;
  -- Library: function-only tables, nothing for signed-out visitors, internal helpers not callable.
  if to_regclass('public.library_documents') is not null then
    if not has_table_privilege('authenticated','public.library_documents','SELECT') and not has_table_privilege('authenticated','public.library_revisions','SELECT') and not has_table_privilege('authenticated','public.library_events','SELECT') then passes:=passes+1;else fails:=array_append(fails,'Library direct reads');end if;
    if not has_table_privilege('authenticated','public.library_revisions','UPDATE') and not has_table_privilege('authenticated','public.library_events','DELETE') then passes:=passes+1;else fails:=array_append(fails,'Library direct writes');end if;
    if not has_function_privilege('anon','public.library_overview(uuid)','EXECUTE') and not has_function_privilege('anon','public.library_document(uuid,uuid)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Library anonymous reads');end if;
    if not has_function_privilege('authenticated','public.library_can_read(uuid)','EXECUTE') and not has_function_privilege('authenticated','public.library_log(uuid,uuid,uuid,text,jsonb)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Library helper callable');end if;
  end if;
  -- Guidance cards and River's Library scope: function-only tables, nothing for signed-out visitors, the scope helper not callable.
  if to_regclass('public.crib_cards') is not null then
    if not has_table_privilege('authenticated','public.crib_cards','SELECT') and not has_table_privilege('authenticated','public.crib_cards','UPDATE') and not has_table_privilege('authenticated','public.river_library_access','SELECT') and not has_table_privilege('authenticated','public.river_library_access','INSERT') then passes:=passes+1;else fails:=array_append(fails,'Guidance or River Library direct table access');end if;
    if not has_function_privilege('anon','public.crib_cards(uuid)','EXECUTE') and not has_function_privilege('anon','public.river_library_search(uuid,text)','EXECUTE') and not has_function_privilege('anon','public.river_set_library(uuid,uuid,boolean)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'Guidance or River Library anonymous access');end if;
    if not has_function_privilege('authenticated','public.river_library_on(uuid)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'River Library helper callable');end if;
  end if;
  -- P1.03 People & HR: private function-only recruitment/offboarding and owner-only personal tasks.
  -- Behavioural positive/negative controls are independently exercised by tests/db/local/people_p103.py.
  if to_regclass('public.recruitment_applications') is not null then
    if not has_table_privilege('authenticated','public.recruitment_applications','SELECT') and not has_table_privilege('authenticated','public.recruitment_candidates','SELECT') and not has_table_privilege('authenticated','public.employee_offboarding','UPDATE') then passes:=passes+1;else fails:=array_append(fails,'P103 private direct table access');end if;
    if not has_function_privilege('anon','public.recruitment_overview(uuid)','EXECUTE') and not has_function_privilege('anon','public.recruitment_handover(uuid,uuid,date,boolean,integer[],integer)','EXECUTE') and not has_function_privilege('anon','public.offboarding_get(uuid,uuid)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'P103 anonymous private functions');end if;
    if not has_function_privilege('authenticated','public.recruit_log(uuid,uuid,uuid,text,text,text,text)','EXECUTE') and not has_function_privilege('authenticated','public.recruit_guard(uuid)','EXECUTE') then passes:=passes+1;else fails:=array_append(fails,'P103 internal helper callable');end if;
    if (select count(*) from pg_class where relnamespace='public'::regnamespace and relname in ('recruitment_vacancies','recruitment_candidates','recruitment_applications','recruitment_events','personal_tasks','employee_offboarding') and relrowsecurity)=6 and not has_table_privilege('anon','public.personal_tasks','SELECT') then passes:=passes+1;else fails:=array_append(fails,'P103 row security and private tasks');end if;
  end if;
  raise exception 'RESULT passes=% fails=%', passes, fails;
end $$;
