"""P1.01 role boundaries, independent of the older suites: assigned-project fees against Finance, private HR documents (who opens the
file, and that an issued file is kept), a suspended membership and another business. Private local PostgreSQL only, made-up
businesses and people; nothing reaches the app's database or its file store.
Hosted storage is imitated in this throwaway database only: signed-out callers hold the same table privilege as hosted (so row rules,
not a missing privilege, must refuse them) and, in the second half, the platform's own block on direct deletion is added.
Run: python3 tests/db/local/role_boundaries.py
"""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ROOT, fresh, must

MIG = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")) if int(f.name[:4]) > 115]
db = fresh("erc_role_bounds", *MIG)
T, T2 = "00000000-0000-0000-0000-00000000d101", "00000000-0000-0000-0000-00000000d102"
KEYS = ["owner", "mgrc", "mgr", "emp", "emp2", "inact", "other"]
U = {k: f"10000000-0000-0000-0000-00000000d1{n:02d}" for n, k in enumerate(KEYS, 1)}
E = {k: f"20000000-0000-0000-0000-00000000d1{n:02d}" for n, k in enumerate(KEYS, 1)}
ROLE = {"owner": "owner_admin", "mgrc": "resource_manager", "mgr": "resource_manager"}
P1, P2, PB = (f"40000000-0000-0000-0000-00000000d10{n}" for n in (1, 2, 3))
CL, CLB = "30000000-0000-0000-0000-00000000d101", "30000000-0000-0000-0000-00000000d102"
D1, V1, Q1, OB, SCRATCH = (f"{p}0000000-0000-0000-0000-00000000d101" for p in "56798")
PATH = f"{T}/{D1}/{V1}.pdf"
PDF = """'{"mimetype":"application/pdf","size":2048}'"""
must(db, f"""
grant select, insert, update, delete on storage.objects to anon;
insert into storage.buckets(id,name) values('hr-documents','hr-documents') on conflict do nothing;
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-roles.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','ZZ Roles Ltd','ZZ Roles','ZZR',true),('{T2}','QQ Other Ltd','QQ Other','QQO',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','resource_planning','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
 {",".join(f"('{T}','{U[k]}','{k}@zz-roles.test','{ROLE.get(k, 'employee')}','active',{str(k in ('owner', 'mgrc')).lower()})" for k in KEYS if k != "other")},
 ('{T2}','{U["other"]}','other@zz-roles.test','owner_admin','active',true);
insert into employees(id,tenant_id,full_name,user_id) values {",".join(f"('{E[k]}','{T2 if k == 'other' else T}','Zz {k}','{U[k]}')" for k in KEYS)};
insert into clients(id,tenant_id,name) values('{CL}','{T}','ZZ Client'),('{CLB}','{T2}','QQ Client');
insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values
 ('{P1}','{T}','ZZ Assigned','{CL}','active',current_date-10,current_date+60),('{P2}','{T}','ZZ Unassigned','{CL}','active',current_date-10,current_date+60),
 ('{PB}','{T2}','QQ Project','{CLB}','active',current_date-10,current_date+60);
insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values('{P1}','{T}',10000,100),('{P2}','{T}',20000,200),('{PB}','{T2}',30000,300);
insert into project_team(tenant_id,project_id,employee_id,project_role) values {",".join(f"('{T}','{P1}','{E[k]}','member')" for k in ("mgrc", "mgr", "emp", "inact"))};
insert into employee_rates(tenant_id,employee_id,effective_from,annual_salary,annual_productive_hours,charge_out_rate) values('{T}','{E["emp"]}','2026-01-01',40000,1600,90);
""")
c = Checks(db)
fees = f"select count(*) from project_commercials where tenant_id='{T}'"
rates = f"select count(*) from employee_rates where tenant_id='{T}'"
files = "select count(*) from storage.objects where bucket_id='hr-documents'"
kept = f"select count(*)||'|'||coalesce(max(metadata->>'size'),'') from storage.objects where bucket_id='hr-documents' and name='{PATH}'"

# ---- assigned-project fees: the grant AND the team, never one alone ----
c.check("owner reads every fee", U["owner"], fees, "2")
c.check("manager with grant reads the assigned project's fee only", U["mgrc"], fees, "1")
c.check("manager with grant gets no fee for the unassigned project", U["mgrc"], fees + f" and project_id='{P2}'", "0")
c.check("manager on the team without the grant reads no fee", U["mgr"], fees, "0")
c.check("assigned employee reads no fee", U["emp"], fees, "0")
c.check("manager with grant cannot change the unassigned project's fee", U["mgrc"], f"with x as (update project_commercials set agreed_fee=1 where tenant_id='{T}' and project_id='{P2}' returning 1) select count(*) from x", "0")
c.check("manager without the grant cannot change the assigned project's fee", U["mgr"], f"with x as (update project_commercials set agreed_fee=1 where tenant_id='{T}' and project_id='{P1}' returning 1) select count(*) from x", "0")
c.check("fees are unchanged", "", f"select string_agg(agreed_fee::int::text,',' order by agreed_fee) from project_commercials where tenant_id='{T}'", "10000,20000")
c.check("the assigned manager still sees the project itself", U["mgr"], f"select count(*) from projects where tenant_id='{T}'", "1")

# ---- Finance: Owner/Admin only, narrower than the commercial grant ----
c.check("owner is a finance admin", U["owner"], f"select finance_admin('{T}')", "t")
c.check("owner reads rates", U["owner"], rates, "1")
c.check("owner gets the forecast", U["owner"], f"select finance_forecast('{T}') is not null", "t")
for k in ("mgrc", "mgr", "emp"):
    c.check(f"{k} is not a finance admin", U[k], f"select finance_admin('{T}')", "f")
    c.check(f"{k} reads no rates", U[k], rates, "0")
    c.check(f"{k} gets no forecast", U[k], f"select finance_forecast('{T}')", "err:NOT_AUTHORISED")
c.check("employee cannot read their own rate", U["emp"], rates + f" and employee_id='{E['emp']}'", "0")

# ---- private HR documents: the file ----
up = f"insert into storage.objects(id,bucket_id,name,metadata) values('{OB}','hr-documents','{PATH}',{PDF})"
for k in ("emp", "mgr", "mgrc", "other"):
    c.check(f"{k} cannot upload an HR file", U[k], up, "err:row-level security")
c.check("signed-out caller cannot upload an HR file", "anon", up, "err:row-level security")
c.check("owner uploads the file", U["owner"], up, "ok")
c.check("owner issues it to two people", U["owner"], f"select issue_hr_document('{T}','{Q1}','{D1}','{V1}','policy','ZZ policy','v1.0','p.pdf',null,null,null,array['{E['emp']}','{E['inact']}']::uuid[],0) is not null", "t")
c.check("recipient opens the file", U["emp"], files, "1")
c.check("second recipient opens it while active", U["inact"], files, "1")
c.check("owner opens the file", U["owner"], files, "1")
for k in ("emp2", "mgr", "mgrc", "other"):
    c.check(f"{k} cannot open the file", U[k], files, "0")
c.check("signed-out caller sees no file (row rules, privilege held as hosted)", "anon", files, "0")
c.check("recipient reads their own documents", U["emp"], f"select employee_hr_documents('{T}','{E['emp']}') is not null", "t")
c.check("owner reads the person's documents", U["owner"], f"select employee_hr_documents('{T}','{E['emp']}') is not null", "t")
for k in ("emp2", "mgr", "mgrc", "other"):
    c.check(f"{k} cannot read another person's documents", U[k], f"select employee_hr_documents('{T}','{E['emp']}')", "err:NOT_AUTHORISED")
c.check("signed-out caller cannot read documents", "anon", f"select employee_hr_documents('{T}','{E['emp']}')", "err:permission denied")
c.check("owner reads the register", U["owner"], f"select hr_document_register('{T}') is not null", "t")
c.check("manager with grant cannot read the register", U["mgrc"], f"select hr_document_register('{T}')", "err:NOT_AUTHORISED")

# ---- retention of the issued file, by the migration's rules alone (no platform block yet) ----
rm = f"with x as (delete from storage.objects where bucket_id='hr-documents' and name='{PATH}' returning 1) select count(*) from x"
ch = f"with x as (update storage.objects set metadata='{{}}' where bucket_id='hr-documents' and name='{PATH}' returning 1) select count(*) from x"
c.check("stand-in really deletes when privileged (control)", "", f"insert into storage.objects(id,bucket_id,name) values('{SCRATCH}','hr-documents','zz-scratch/control.pdf'); with x as (delete from storage.objects where id='{SCRATCH}' returning 1) select count(*) from x", "1")
for k in ("owner", "emp", "mgrc", "other"):
    c.check(f"{k}: removing the issued file affects nothing", U[k], rm, "0")
    c.check(f"{k}: overwriting the issued file affects nothing", U[k], ch, "0")
c.check("signed-out: removing the issued file affects nothing", "anon", rm, "0")
c.check("the issued file is still there, unaltered", "", kept, "1|2048")
c.check("owner cannot upload over the issued file", U["owner"], up.replace(OB, SCRATCH), "err:row-level security")

# ---- the platform's own block on direct deletion, imitated ----
must(db, """
create function storage.protect_delete() returns trigger language plpgsql as $$ begin
  if coalesce(current_setting('storage.allow_delete_query', true), 'false') != 'true' then
    raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' using errcode = '42501'; end if;
  return null; end $$;
create trigger protect_delete before delete on storage.objects for each statement execute function storage.protect_delete();
""")
c.check("owner: direct removal is refused outright", U["owner"], rm, "err:Direct deletion")
c.check("privileged SQL: direct removal is refused outright", "", f"set role service_role; {rm}", "err:Direct deletion")
c.check("the issued file is still there after every attempt", "", kept, "1|2048")

# ---- suspended membership: nothing, even with an assignment and a team place ----
must(db, f"update tenant_memberships set status='suspended' where tenant_id='{T}' and user_id='{U['inact']}'")
for label, sql, want in [("projects", f"select count(*) from projects where tenant_id='{T}'", "0"), ("fees", fees, "0"), ("rates", rates, "0"), ("the HR file", files, "0"),
                         ("colleagues", f"select count(*) from employees where tenant_id='{T}'", "0"), ("their own documents", f"select employee_hr_documents('{T}','{E['inact']}')", "err:NOT_AUTHORISED"),
                         ("the forecast", f"select finance_forecast('{T}')", "err:NOT_AUTHORISED")]:
    c.check(f"suspended member gets no {label}", U["inact"], sql, want)
c.check("the active recipient still opens the file", U["emp"], files, "1")

# ---- another business ----
for label, sql, want in [("projects", f"select count(*) from projects where tenant_id='{T}'", "0"), ("fees", fees, "0"), ("rates", rates, "0"),
                         ("people", f"select count(*) from employees where tenant_id='{T}'", "0"), ("forecast", f"select finance_forecast('{T}')", "err:NOT_AUTHORISED"),
                         ("HR register", f"select hr_document_register('{T}')", "err:NOT_AUTHORISED")]:
    c.check(f"other business owner gets no {label} here", U["other"], sql, want)
c.check("other business owner keeps their own fee", U["other"], f"select count(*) from project_commercials where tenant_id='{T2}'", "1")
c.check("this owner reads no fee of the other business", U["owner"], f"select count(*) from project_commercials where tenant_id='{T2}'", "0")
c.check("this owner gets no forecast for the other business", U["owner"], f"select finance_forecast('{T2}')", "err:NOT_AUTHORISED")
c.done("role boundaries")
