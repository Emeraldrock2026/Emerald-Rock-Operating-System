"""P1.02 project set-up, end to end in private local PostgreSQL only: one sequential reference from enquiry to project, what an
appointment carries into its project, what is refused when data is missing, who may create projects, and the optional SharePoint
folder address set at set-up. Made-up businesses, people, client and addresses; nothing reaches the app's database or Microsoft.
Run: python3 tests/db/local/project_setup.py
"""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ROOT, fresh, must

MIG = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")) if int(f.name[:4]) > 115]
db = fresh("erc_project_setup", *MIG)
T, T2 = "00000000-0000-0000-0000-00000000e101", "00000000-0000-0000-0000-00000000e102"
KEYS = ["owner", "mgrc", "emp", "lead", "other"]
U = {k: f"10000000-0000-0000-0000-00000000e1{n:02d}" for n, k in enumerate(KEYS, 1)}
E = {k: f"20000000-0000-0000-0000-00000000e1{n:02d}" for n, k in enumerate(KEYS, 1)}
ROLE = {"owner": "owner_admin", "mgrc": "resource_manager"}
CL, CLB = "30000000-0000-0000-0000-00000000e101", "30000000-0000-0000-0000-00000000e102"
Q = [f"70000000-0000-0000-0000-00000000e1{n:02d}" for n in range(1, 12)]
GOOD = "https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9001"
GOOD2 = "https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9002"
must(db, f"""
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-setup.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','ZZ Setup Ltd','ZZ Setup','ZPS',true),('{T2}','QQ Setup Ltd','QQ Setup','QPS',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','resource_planning','commercial');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
 {",".join(f"('{T}','{U[k]}','{k}@zz-setup.test','{ROLE.get(k, 'employee')}','active',{str(k in ('owner', 'mgrc')).lower()})" for k in KEYS if k != "other")},
 ('{T2}','{U["other"]}','other@zz-setup.test','owner_admin','active',true);
insert into employees(id,tenant_id,full_name,user_id) values {",".join(f"('{E[k]}','{T2 if k == 'other' else T}','Zz {k}','{U[k]}')" for k in KEYS)};
insert into clients(id,tenant_id,name,active) values('{CL}','{T}','ZZ Client Ltd',true),('{CLB}','{T2}','QQ Client Ltd',true);
insert into project_numbering_settings(tenant_id,reserved_through) values('{T}',559);
""")
c = Checks(db); o = U["owner"]
q = lambda sql: must(db, sql)
yy = q("select to_char((now() at time zone 'Europe/London')::date,'YY')")
ref = lambda n, sec, svc: f"ZPS-{yy}-{n:04d}-{sec}-{svc}"
nums = f"select count(*)||'|'||count(distinct number)||'|'||coalesce(min(number),0)||'|'||coalesce(max(number),0) from project_numbers where tenant_id='{T}'"
nxt = f"select next_number from project_numbering_settings where tenant_id='{T}'"
ver = lambda oid: q(f"select version from opportunities where id='{oid}'")
enq = json.dumps({"client_id": CL, "title": "ZZ Dock programme", "scope": "Tender planning and baseline programme", "owner_employee_id": E["lead"],
                  "delivery_start": "2027-02-01", "delivery_end": "2027-06-30", "fee": 12500, "estimated_hours": 150})
recv = lambda data, rq, sec, svc: f"select receive_enquiry('{T}','{data}'::jsonb,'{rq}','{sec}','{svc}')->>'reference'"

# ---- reference convention: nothing before the next number is confirmed, then one sequence ----
c.check("no enquiry before the next number is confirmed", o, recv(enq, Q[0], "RES", "TND"), "err:NUMBERING_NOT_CONFIRMED")
c.check("owner confirms the next number", o, f"select confirm_next_project_number('{T}',560,true,(select version from project_numbering_settings where tenant_id='{T}')) is not null", "ok")
for k in ("mgrc", "emp", "other"):
    c.check(f"{k} cannot log an enquiry", U[k], recv(enq, Q[0], "RES", "TND"), "err:NOT_AUTHORISED")
c.check("signed-out caller cannot log an enquiry", "anon", recv(enq, Q[0], "RES", "TND"), "err:permission denied")
c.check("refusals used no number", "", nxt, "560")
c.check("enquiry takes the next reference on receipt", o, recv(enq, Q[0], "RES", "TND"), ref(560, "RES", "TND"))
c.check("a retry returns the same reference", o, recv(enq, Q[0], "COM", "PM"), ref(560, "RES", "TND"))
c.check("the retry made no second enquiry or number", "", f"select (select count(*) from opportunities where tenant_id='{T}')||'|'||(select count(*) from project_numbers where tenant_id='{T}')", "1|1")
c.check("second enquiry takes the following number", o, recv(json.dumps({"client_id": CL, "title": "ZZ Wharf review"}), Q[1], "COM", "PM"), ref(561, "COM", "PM"))
O1 = q(f"select id from opportunities where tenant_id='{T}' and request_id='{Q[0]}'"); O2 = q(f"select id from opportunities where tenant_id='{T}' and request_id='{Q[1]}'")
c.check("lost enquiry is closed", o, f"select set_opportunity_stage('{T}','{O2}','lost','Price',{ver(O2)}) is not null", "ok")
c.check("lost enquiry keeps its reference", "", f"select reference from opportunities where id='{O2}'", ref(561, "COM", "PM"))

# ---- independent project creation: Owner/Admin only, next number, never a reused one ----
newp = lambda t, name, cl: f"insert into projects(tenant_id,reference,name,client_id,status,start_date,planned_finish_date,sector_code,service_code) values('{t}','','{name}','{cl}','draft','2027-01-04','2027-03-31','INF','AUD') returning reference"
for k in ("mgrc", "emp", "other"):
    c.check(f"{k} cannot create a project here", U[k], newp(T, "ZZ Sneaky", CL), "err:row-level security")
c.check("owner cannot create a project without sector and service", o, f"insert into projects(tenant_id,reference,name,client_id,status,start_date,planned_finish_date) values('{T}','','ZZ No codes','{CL}','draft','2027-01-04','2027-03-31')", "err:NUMBERING_")
c.check("owner cannot create a project for another business's client", o, newp(T, "ZZ Cross", CLB), "err:")
c.check("refused projects used no number", "", nxt, "562")
c.check("owner creates an independent project with the next number, not the lost one", o, newp(T, "ZZ Canal audit", CL), ref(562, "INF", "AUD"))

# ---- appointment: missing or wrong data is refused and leaves nothing behind ----
STAGE0 = q(f"select stage from opportunities where id='{O1}'")
conf = lambda oid, rq, fee, hrs, ok="true", start="2027-02-08", fin="2027-07-02", v=None, name="ZZ Dock programme delivery": f"select confirm_opportunity_appointment('{T}','{oid}',{v or ver(oid)},'{rq}','{name}','{start}','{fin}',{fee},{hrs},{ok})"
for label, sql, want in [("without a fee", conf(O1, Q[2], "null", 150), "err:OPP_AMOUNT"), ("with a zero fee", conf(O1, Q[2], 0, 150), "err:OPP_AMOUNT"),
                         ("without budget hours", conf(O1, Q[2], 12000, "null"), "err:OPP_HOURS"), ("with finish before start", conf(O1, Q[2], 12000, 150, start="2027-07-02", fin="2027-02-08"), "err:OPP_DATES"),
                         ("without a project name", conf(O1, Q[2], 12000, 150, name=" "), "err:OPP_TEXT"), ("unless the appointment is confirmed", conf(O1, Q[2], 12000, 150, ok="false"), "err:OPP_CONFIRM"),
                         ("from an out-of-date screen", conf(O1, Q[2], 12000, 150, v=99), "err:STALE_RECORD")]:
    c.check(f"appointment refused {label}", o, sql, want)
c.check("a lost enquiry cannot be appointed", o, conf(O2, Q[3], 5000, 40), "err:OPP_CLOSED")
for k in ("mgrc", "emp", "other"):
    c.check(f"{k} cannot confirm the appointment", U[k], conf(O1, Q[2], 12000, 150), "err:NOT_AUTHORISED")
c.check("refusals created no project, used no number and left the enquiry's stage alone", "", f"select (select count(*) from projects where tenant_id='{T}')||'|'||({nxt})||'|'||(select stage from opportunities where id='{O1}')", f"1|563|{STAGE0}")

# ---- appointment: one draft project carrying the enquiry's details ----
c.check("owner confirms the appointment", o, conf(O1, Q[2], 12000, 160) + " is not null", "t")
P = q(f"select project_id from opportunities where id='{O1}'")
c.check("project keeps the enquiry's reference exactly", "", f"select reference from projects where id='{P}'", ref(560, "RES", "TND"))
c.check("client, lead and scope carry through", "", f"select client_id||'|'||project_manager_id||'|'||scope from projects where id='{P}'", f"{CL}|{E['lead']}|Tender planning and baseline programme")
c.check("name, dates and Draft status are as confirmed", "", f"select name||'|'||start_date||'|'||planned_finish_date||'|'||status from projects where id='{P}'", "ZZ Dock programme delivery|2027-02-08|2027-07-02|draft")
c.check("agreed fee and budget hours are on the project once", "", f"select count(*)||'|'||max(agreed_fee)::numeric(12,2)||'|'||max(budget_hours)::numeric(8,2) from project_commercials where project_id='{P}'", "1|12000.00|160.00")
c.check("enquiry is Won, linked, and keeps its own estimates", "", f"select stage||'|'||fee::int||'|'||estimated_hours::int||'|'||final_fee::int||'|'||final_budget_hours::int from opportunities where id='{O1}'", "won|12500|150|12000|160")
c.check("one register row links the number to both enquiry and project", "", f"select count(*) from project_numbers where tenant_id='{T}' and number=560 and opportunity_id='{O1}' and project_id='{P}'", "1")
c.check("conversion used no new number", "", nxt, "563")
c.check("a retry returns the same project", o, conf(O1, Q[2], 12000, 160, v=1), P)
c.check("a second attempt is refused", o, conf(O1, Q[4], 12000, 160), "err:OPP_ALREADY_WON")
c.check("still one project for the enquiry", "", f"select count(*) from projects where tenant_id='{T}'", "2")
c.check("numbers are unique and continuous 560 to 562", "", nums, "3|3|560|562")
c.check("no two projects share a reference", "", f"select count(*)=count(distinct reference) from projects where tenant_id='{T}'", "t")
c.check("no two enquiries share a reference", "", f"select count(*)=count(distinct reference) from opportunities where tenant_id='{T}'", "t")
c.check("the only reference shared by an enquiry and a project is the won pair", "", f"select count(*) from opportunities o join projects p on p.tenant_id=o.tenant_id and p.reference=o.reference where o.tenant_id='{T}' and o.project_id is distinct from p.id", "0")
c.check("the next enquiry continues the sequence", o, recv(json.dumps({"client_id": CL, "title": "ZZ Later enquiry"}), Q[5], "EDU", "TND"), ref(563, "EDU", "TND"))
c.check("nobody is put on the project team automatically", "", f"select count(*) from project_team where project_id='{P}'", "0")
c.check("the lead does not see the project until a director adds them", U["lead"], f"select count(*) from projects where id='{P}'", "0")

# ---- SharePoint folder address at set-up: address only, existing project access ----
setl = lambda url: f"with x as (update projects set sharepoint_folder_url={url} where tenant_id='{T}' and id='{P}' returning 1) select count(*) from x"
rd = f"select coalesce(max(sharepoint_folder_url),'none') from projects where id='{P}'"
c.check("a new project starts with no link (skip)", "", rd, "none")
c.check("owner adds the link at set-up", o, setl(f"'{GOOD}'"), "1")
for bad in ("https://zzfictional.sharepoint.com/:f:/s/Projects/EaBcDeFgHiJk", "https://zzfictional-my.sharepoint.com/personal/zz/Documents/A", "http://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/A", "https://zzfictional.sharepoint.com.evil.test/sites/a/b"):
    c.check(f"refused: {bad[:48]}", o, setl(f"'{bad}'"), "err:projects_sharepoint_folder_url_ok")
for k in ("mgrc", "emp", "lead", "other"):
    c.check(f"{k} (not on the team) cannot read the link", U[k], f"select count(*) from projects where id='{P}'", "0")
    c.check(f"{k} (not on the team) cannot change the link", U[k], setl("null"), "0")
c.check("signed-out caller cannot read the link", "anon", f"select count(*) from projects where id='{P}'", "err:permission denied")
c.check("owner adds the lead to the team", o, f"insert into project_team(tenant_id,project_id,employee_id,project_role) values('{T}','{P}','{E['lead']}','member')", "ok")
c.check("team member opens the link", U["lead"], rd, GOOD)
c.check("team member cannot change the link", U["lead"], setl(f"'{GOOD2}'"), "0")
c.check("owner changes the link", o, setl(f"'{GOOD2}'"), "1")
c.check("owner removes the link", o, setl("null"), "1")
c.check("link is gone, project otherwise unchanged", "", f"select coalesce(sharepoint_folder_url,'none')||'|'||reference||'|'||status from projects where id='{P}'", f"none|{ref(560, 'RES', 'TND')}|draft")
c.check("add, change and remove are each in the project's history", "", f"select count(*) from audit_log where tenant_id='{T}' and record_table='projects' and record_id='{P}' and action='update'", "3")
c.check("history is Owner/Admin only", U["lead"], f"select count(*) from audit_log where tenant_id='{T}'", "0")
c.check("the address appears in no database function that feeds client pages, exports or River", "", "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.prosrc ilike '%sharepoint%' and p.proname<>'sharepoint_folder_url_ok'", "0")

# ---- existing commissions: a reference already issued on paper is registered and used exactly, outside the automatic sequence ----
before = q(nxt)
hist = lambda n, rq: f"select register_historic_number('{T}',25,{n},'BUI','TND','ZZ Existing commission','issued before the OS','{rq}')"
for k in ("mgrc", "emp", "other"):
    c.check(f"{k} cannot register an issued reference", U[k], hist(412, Q[6]), "err:")
c.check("owner registers a reference issued earlier", o, hist(412, Q[6]) + " is not null", "ok")
c.check("the same number cannot be registered twice", o, hist(412, Q[7]), "err:")
c.check("a number already used by the sequence cannot be registered as historic", o, hist(560, Q[8]), "err:")
H = q(f"select id from project_numbers where tenant_id='{T}' and number=412")
c.check("registering used no number from the sequence", "", nxt, before)
c.check("an existing live commission becomes a project with exactly its issued reference", o, f"insert into projects(tenant_id,reference,name,client_id,status,start_date,planned_finish_date,number_id) values('{T}','','ZZ Existing commission','{CL}','draft','2026-09-01','2027-03-31','{H}') returning reference", "ZPS-25-0412-BUI-TND")
c.check("that project has no enquiry or appointment record behind it", "", f"select count(*) from opportunities o join projects p on p.id=o.project_id where p.tenant_id='{T}' and p.reference='ZPS-25-0412-BUI-TND'", "0")
c.check("the issued reference cannot be taken by a second project", o, f"insert into projects(tenant_id,reference,name,client_id,status,start_date,planned_finish_date,number_id) values('{T}','','ZZ Duplicate','{CL}','draft','2026-09-01','2027-03-31','{H}')", "err:")
c.check("the issued reference cannot be taken by an enquiry either", o, f"select receive_enquiry('{T}','{json.dumps({'client_id': CL, 'title': 'ZZ Reuse'})}'::jsonb,'{Q[9]}',null,null,'{H}')", "err:")
c.check("still no number used and no duplicate numbers", "", f"select ({nxt})||'|'||(select count(*)=count(distinct number) from project_numbers where tenant_id='{T}')", f"{before}|true")
c.done("project set-up")
