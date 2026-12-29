"""P1.04B labour control (finance_warning_settings, set_finance_warning_levels, project_labour_signals), checked in private local
PostgreSQL with made-up businesses, people and pay. Nothing here reaches the app's database.
Run: python3 tests/db/local/labour_control.py"""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ROOT, fresh, must
found = sorted((ROOT / "drizzle/migrations").glob("*_labour_control.sql"))
CHANGE = str(found[0].relative_to(ROOT)) if found else "docs/finance/proposed/labour_control.sql"
N = int(found[0].name[:4]) if found else 10**6
ROLLBACK = "docs/finance/rollback/labour_control_rollback.sql"
MIG = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")) if 115 < int(f.name[:4]) < N]
db = fresh("erc_labour", *MIG); c = Checks(db)
T, T2 = "00000000-0000-0000-0000-00000000f401", "00000000-0000-0000-0000-00000000f402"
KEYS = ["owner", "mgrc", "emp", "emp2", "other"]
U = {k: f"10000000-0000-0000-0000-00000000f4{n:02d}" for n, k in enumerate(KEYS, 1)}
E = {k: f"20000000-0000-0000-0000-00000000f4{n:02d}" for n, k in enumerate(KEYS, 1)}
ROLE = {"owner": "owner_admin", "mgrc": "resource_manager"}
PH, PD, PF, PB = (f"40000000-0000-0000-0000-00000000f40{n}" for n in (1, 2, 3, 4))
CL, CLB = "30000000-0000-0000-0000-00000000f401", "30000000-0000-0000-0000-00000000f402"
TS = lambda n: f"50000000-0000-0000-0000-00000000f4{n:02d}"
must(db, f"""
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-lab.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','ZZ Labour Ltd','ZZ Labour','ZZL',true),('{T2}','QQ Other Ltd','QQ Other','QQL',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','resource_planning','commercial','timesheets');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
 {",".join(f"('{T}','{U[k]}','{k}@zz-lab.test','{ROLE.get(k, 'employee')}','active',{str(k in ('owner', 'mgrc')).lower()})" for k in KEYS if k != "other")},
 ('{T2}','{U["other"]}','other@zz-lab.test','owner_admin','active',true);
insert into employees(id,tenant_id,full_name,user_id) values {",".join(f"('{E[k]}','{T2 if k == 'other' else T}','Zz {k}','{U[k]}')" for k in KEYS)};
insert into clients(id,tenant_id,name) values('{CL}','{T}','ZZ Client'),('{CLB}','{T2}','QQ Client');
insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values
 ('{PH}','{T}','ZZ Hourly','{CL}','active',current_date-90,current_date+90),('{PD}','{T}','ZZ Day','{CL}','active',current_date-90,current_date+90),
 ('{PF}','{T}','ZZ Fixed','{CL}','active',current_date-90,current_date+90),('{PB}','{T2}','QQ Project','{CLB}','active',current_date-90,current_date+90);
insert into project_commercials(project_id,tenant_id,agreed_fee,budget_hours) values('{PH}','{T}',10000,100),('{PD}','{T}',6000,80),('{PF}','{T}',5000,50),('{PB}','{T2}',30000,300);
set session_replication_role=replica;
insert into project_fee_agreements(project_id,tenant_id,basis,original_fee,original_hours,unit_rate,hours_per_day) values
 ('{PD}','{T}','day',6000,80,600,8),('{PF}','{T}','fixed',5000,50,null,null);
-- emp: 40,000 / 1,600 h = 25/h cost, 90/h charge, then 48,000 / 1,600 = 30/h and 100/h from 20 days ago. emp2 has no rate at all.
insert into employee_rates(tenant_id,employee_id,effective_from,annual_salary,annual_productive_hours,charge_out_rate) values
 ('{T}','{E["emp"]}',current_date-400,40000,1600,90),('{T}','{E["emp"]}',current_date-20,48000,1600,100),('{T2}','{E["other"]}',current_date-400,80000,1600,150);
insert into timesheets(id,tenant_id,employee_id,week_start,status) values
 ('{TS(1)}','{T}','{E["emp"]}',date_trunc('week',current_date-35)::date,'approved'),('{TS(2)}','{T}','{E["emp"]}',date_trunc('week',current_date-7)::date,'approved'),
 ('{TS(3)}','{T}','{E["emp"]}',date_trunc('week',current_date-14)::date,'submitted'),('{TS(4)}','{T}','{E["emp"]}',date_trunc('week',current_date-21)::date,'draft'),
 ('{TS(5)}','{T}','{E["emp2"]}',date_trunc('week',current_date-7)::date,'submitted'),('{TS(6)}','{T2}','{E["other"]}',date_trunc('week',current_date-7)::date,'approved');
insert into timesheet_lines(tenant_id,timesheet_id,work_date,kind,project_id,planned_hours,actual_hours) values
 ('{T}','{TS(1)}',date_trunc('week',current_date-35)::date,'project_chargeable','{PH}',0,8),
 ('{T}','{TS(1)}',date_trunc('week',current_date-35)::date+1,'project_non_chargeable','{PH}',0,2),
 ('{T}','{TS(2)}',date_trunc('week',current_date-7)::date,'project_chargeable','{PH}',0,4),
 ('{T}','{TS(3)}',date_trunc('week',current_date-14)::date,'project_chargeable','{PH}',0,6),
 ('{T}','{TS(4)}',date_trunc('week',current_date-21)::date,'project_chargeable','{PH}',0,3),
 ('{T}','{TS(5)}',date_trunc('week',current_date-7)::date,'project_chargeable','{PD}',0,5),
 ('{T}','{TS(6)}',date_trunc('week',current_date-7)::date,'project_chargeable','{PB}',0,9);
insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values
 ('{T}','{E["emp"]}','{PH}',current_date+3,4),('{T}','{E["emp"]}','{PD}',current_date+4,4),('{T}','{E["emp"]}','{PF}',current_date+5,6),
 ('{T}','{E["emp2"]}','{PH}',current_date+3,2),('{T}','{E["emp"]}','{PH}',current_date-3,7),('{T2}','{E["other"]}','{PB}',current_date+3,8);
set session_replication_role=origin;
""")
NEW = "('finance_warning_settings')"
COUNT = "select (select count(*) from information_schema.tables where table_schema='public')||'|'||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||'|'||(select count(*) from pg_policies where schemaname='public')"
SHAPE = f"select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public' and table_name not in{NEW}"
FUNCS = "select md5(string_agg(p.proname||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,''),',' order by p.proname,p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in('set_finance_warning_levels','project_labour_signals')"
POL = f"select md5(string_agg(tablename||':'||policyname||':'||coalesce(qual,'')||':'||coalesce(with_check,''),',' order by tablename,policyname)) from pg_policies where schemaname='public' and tablename not in{NEW}"
ROWS = "select (select count(*) from employee_rates)||'|'||(select count(*) from employee_rate_changes)||'|'||(select count(*) from allocations)||'|'||(select count(*) from timesheet_lines)||'|'||(select count(*) from audit_log)"
before, shape, funcs, pol, rows = (must(db, q) for q in (COUNT, SHAPE, FUNCS, POL, ROWS))
SIG = lambda t=T, a="": f"project_labour_signals('{t}'{a})"
P = lambda pid, path: f"select (select x from jsonb_array_elements({SIG()}->'projects') x where x->>'project_id'='{pid}')#>>'{{{path}}}'"
c.check("before the change the function does not exist", U["owner"], f"select {SIG()}", "err:does not exist")
must(db, file=str(ROOT / CHANGE), one=True)
b = [int(x) for x in before.split("|")]
c.check("additive: one table, two functions, one read rule", "", COUNT, f"{b[0]+1}|{b[1]+2}|{b[2]+1}")
c.check("no existing table or column changed", "", SHAPE, shape)
c.check("no existing function or grant changed (rates, financials, planner, fees)", "", FUNCS, funcs)
c.check("no existing access rule changed", "", POL, pol)
c.check("applying it writes no rate, booking, time or audit row", "", ROWS, rows)
c.check("the settings table starts empty with row security on", "", "select (select count(*) from finance_warning_settings)||'|'||(select relrowsecurity from pg_class where oid='public.finance_warning_settings'::regclass)", "0|true")
c.check("signed-in people may only read the table; visitors hold nothing", "", "select (select string_agg(p,',') from unnest(array['select','insert','update','delete']) p where has_table_privilege('authenticated','public.finance_warning_settings',p))||'|'||(select count(*) from unnest(array['select','insert','update','delete']) p where has_table_privilege('anon','public.finance_warning_settings',p))", "select|0")
c.check("visitors cannot run either function", "", "select has_function_privilege('anon','public.project_labour_signals(uuid,date,date)','execute')::text||'|'||has_function_privilege('anon','public.set_finance_warning_levels(uuid,numeric,numeric,numeric,integer)','execute')::text", "false|false")

# ---- who may read labour figures ----
for who, label in [("mgrc", "a Resource Manager with commercial access"), ("emp", "an employee"), ("other", "another business's Owner/Admin")]:
    c.check(f"{label} is refused labour figures", U[who], f"select {SIG()}", "err:NOT_AUTHORISED")
    c.check(f"{label} is refused a period reading", U[who], f"select {SIG(a=',current_date-60,current_date')}", "err:NOT_AUTHORISED")
    c.check(f"{label} cannot change warning levels", U[who], f"select set_finance_warning_levels('{T}',60,80,95,0)", "err:NOT_AUTHORISED")
    c.check(f"{label} reads no warning level row", U[who], "select count(*) from finance_warning_settings", "0")
    c.check(f"{label} still reads no rate of this business", U[who], f"select count(*) from employee_rates where tenant_id='{T}'", "0")
c.check("a signed-out visitor is refused", "anon", f"select {SIG()}", "err:permission denied")
c.check("an employee cannot set their own rate", U["emp"], f"select set_employee_rate('{T}','{E['emp']}',current_date,1,0,0,0,1,1)", "err:NOT_AUTHORISED")
c.check("a Resource Manager with commercial access cannot set a rate", U["mgrc"], f"select set_employee_rate('{T}','{E['emp2']}',current_date,1,0,0,0,1,1)", "err:NOT_AUTHORISED")
c.check("an Owner/Admin cannot set a rate for a person in another business", U["owner"], f"select set_employee_rate('{T}','{E['other']}',current_date,1,0,0,0,1,1)", "err:NOT_AUTHORISED")
must(db, f"update tenant_modules set enabled=false where tenant_id='{T}' and module_id='commercial'")
c.check("with Commercial off even the Owner/Admin is refused", U["owner"], f"select {SIG()}", "err:NOT_AUTHORISED")
must(db, f"update tenant_modules set enabled=true where tenant_id='{T}' and module_id='commercial'")

# ---- the figures ----
c.check("defaults are 70/85/100 with no row", U["owner"], f"select {SIG()}->'levels'", '{"warn": 85, "limit": 100, "watch": 70, "version": 0}')
c.check("only this business's projects are returned", U["owner"], f"select count(*)||'|'||count(*) filter (where x->>'project_id'='{PB}') from jsonb_array_elements({SIG()}->'projects') x", "3|0")
c.check("pending = submitted, not approved: 6 h at the rate in force on the day worked (30/h)", U["owner"], P(PH, "pending"), '{"cost": 180.00, "hours": 6.00, "unrated_hours": 0}')
c.check("draft hours are counted apart and never costed", U["owner"], P(PH, "draft_hours"), "3.00")
c.check("approved non-chargeable project time is reported with its cost", U["owner"], P(PH, "unrecovered"), '{"cost": 50.00, "hours": 2.00}')
c.check("pending time from a person with no rate withholds the cost, never nought", U["owner"], P(PD, "pending"), '{"cost": null, "hours": 5.00, "unrated_hours": 5.00}')
c.check("bookings from today only: the past booking is not counted", U["owner"], P(PH, "future,hours"), "6.00")
c.check("standard-rate project with an unrated person withholds the booking value", U["owner"], P(PH, "future,value") + " is null as n", "t")
c.check("...and says how many hours have no charge rate", U["owner"], P(PH, "future,value_unrated_hours"), "2.00")
c.check("agreed day rate takes precedence over the person's rate: 4 h of an 8 h day at 600", U["owner"], P(PD, "future"), '{"mode": "agreed_day", "hours": 4.00, "value": 300.00, "blocked_hours": 0, "value_unrated_hours": 0}')
c.check("a fixed fee earns nothing from booked hours: value withheld, mode blocked", U["owner"], P(PF, "future,mode"), "blocked")
c.check("people with no rate are named per project", U["owner"], P(PH, "unrated_people,0,name") , "Zz emp2")
c.check("the day-rate project names its unrated person too", U["owner"], P(PD, "unrated_people,0,name"), "Zz emp2")
c.check("no pay or rate figure appears anywhere in the reply", U["owner"], f"select ({SIG()}::text ~ '(salary|loaded|charge_out)')::text", "false")
c.check("active people with no rate today are counted (owner, manager, emp2)", U["owner"], f"select {SIG()}->>'people_without_rate'", "3")
# period
PER = SIG(a=",current_date-60,current_date")
c.check("period: approved hours only (8+2+4), chargeable 12, cost at each day's rate (10 x 25 + 4 x 30)", U["owner"], f"select (x->>'approved_hours')||'|'||(x->>'chargeable_hours')||'|'||(x->>'labour_cost')||'|'||(x->>'pending_hours') from (select {PER}->'period' x) q", "14.00|12.00|370.00|11.00")
c.check("period lists only projects with approved time", U["owner"], f"select jsonb_array_length({PER}#>'{{period,projects}}')", "1")
c.check("a rate change re-costs only work from its start date", "", f"update employee_rates set effective_from=current_date-60 where tenant_id='{T}' and effective_from=current_date-20", "ok")
c.check("...so the earlier week is now costed at the newer rate (14 x 30)", U["owner"], f"select {PER}#>>'{{period,labour_cost}}'", "420.00")
c.check("removing every rate withholds the period cost rather than showing nought", U["owner"], f"select remove_employee_rate('{T}',id,version) from employee_rates where tenant_id='{T}'; select coalesce({PER}#>>'{{period,labour_cost}}','withheld')||'|'||({PER}#>>'{{period,unrated_hours}}')", "withheld|14.00")
c.check("rate history kept every change and removal", "", f"select count(*) filter (where action='removed')||'|'||(count(*)>=3) from employee_rate_changes where tenant_id='{T}'", "2|true")
c.check("no pay figure reached the audit log", "", "select count(*) from audit_log where coalesce(old_values::text,'')||coalesce(new_values::text,'') ~ '(annual_salary|loaded_hourly_rate)'", "0")
c.check("one date without the other is refused", U["owner"], f"select {SIG(a=',current_date')}", "err:SIGNALS_INVALID")
c.check("a period over a year is refused", U["owner"], f"select {SIG(a=',current_date-500,current_date')}", "err:SIGNALS_INVALID")
# an edited or removed booking changes the saved impact
c.check("removing a booking reduces the hours from today", "", f"delete from allocations where tenant_id='{T}' and project_id='{PD}'; select 1", "1")
c.check("...the day-rate project now has no bookings from today", U["owner"], P(PD, "future,hours"), "0")

# ---- warning levels ----
SET = lambda a, b, d, v: f"select set_finance_warning_levels('{T}',{a},{b},{d},{v})"
c.check("levels that do not rise are refused", U["owner"], SET(85, 70, 100, 0), "err:WARNING_LEVELS_INVALID")
c.check("a level above 200 is refused", U["owner"], SET(70, 85, 250, 0), "err:WARNING_LEVELS_INVALID")
c.check("the Owner/Admin sets 60/80/95", U["owner"], SET(60, 80, 95, 0), "1")
c.check("a stale second save is refused", U["owner"], SET(50, 70, 90, 0), "err:STALE_RECORD")
c.check("the next save needs the current version", U["owner"], SET(65, 85, 100, 1), "2")
c.check("the new levels are returned", U["owner"], f"select {SIG()}#>>'{{levels,watch}}'", "65.00")
c.check("the row cannot be written directly", U["owner"], f"update finance_warning_settings set watch_percent=1 where tenant_id='{T}'", "err:permission denied")
c.check("another business keeps the defaults", U["other"], f"select {SIG(T2)}#>>'{{levels,watch}}'", "70")
c.check("another business sees only its own project", U["other"], f"select jsonb_array_length({SIG(T2)}->'projects')", "1")

must(db, file=str(ROOT / ROLLBACK), one=True)
c.check("rollback returns the counts to where they were", "", COUNT, before)
c.check("and leaves every other table as it was", "", SHAPE, shape)
c.check("and every other function", "", FUNCS, funcs)
c.done("labour control")
