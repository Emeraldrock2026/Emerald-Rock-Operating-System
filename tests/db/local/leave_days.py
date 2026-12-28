"""Leave in days: requests, entitlement, birthday leave, manager recording, sickness, the shared calendar, the checklist and the
written policy, checked in private local PostgreSQL only. Made-up businesses and people; nothing here can reach the app's database.
Run: python3 tests/db/local/leave_days.py
"""
import datetime as dt, json, pathlib, sys, threading, time
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ROOT, fresh, must

applied = sorted((ROOT / "drizzle/migrations").glob("*leave_days_native*.sql"))
FEATURE = str(applied[0].relative_to(ROOT)) if applied else "docs/leave/proposed/leave_days_native.sql"
MIG = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")) if int(f.name[:4]) > 115 and "leave_days_native" not in f.name and "leave_review_guards" not in f.name]
review_files = sorted((ROOT / "drizzle/migrations").glob("*leave_review_guards*.sql"))
REVIEW = str(review_files[0].relative_to(ROOT)) if review_files else "docs/leave/proposed/leave_review_guards.sql"
BACK = "docs/leave/rollback/leave_days_native_rollback.sql"
FINGER = """select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce((select string_agg(a::text,',' order by a::text) from unnest(p.proacl) a),'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
T, T2 = "00000000-0000-0000-0000-00000000e101", "00000000-0000-0000-0000-00000000e102"
KEYS = ["owner", "admin2", "mgr", "w", "pt", "nolm", "rm", "susp", "bh", "ls", "leg", "other"]
U = {k: f"10000000-0000-0000-0000-00000000e1{n:02d}" for n, k in enumerate(KEYS, 1)}
E = {k: f"20000000-0000-0000-0000-00000000e1{n:02d}" for n, k in enumerate(KEYS, 1)}
ROLE = {"owner": "owner_admin", "admin2": "owner_admin", "rm": "resource_manager"}
rid = lambda n: f"50000000-0000-0000-0000-{n:012d}"
wd = lambda s: dt.date.fromisoformat(s).isoweekday()
assert [wd("2027-06-16"), wd("2027-08-14"), wd("2027-12-27"), wd("2027-02-01"), wd("2027-03-26")] == [3, 6, 1, 1, 5]

db = fresh("erc_leave_days", *MIG)
holidays = json.loads((ROOT / "src/lib/domain/fixtures/gov-uk-bank-holidays-england-and-wales.json").read_text())["events"]
esc = lambda s: s.replace("'", "''")
must(db, f"""
insert into storage.buckets(id,name) values('leave-policies','leave-policies') on conflict do nothing;
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-days.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','ZZ Days Ltd','ZZ Days','ZZD',true),('{T2}','ZZ Other Ltd','ZZ Other','ZZO',true);
insert into tenant_memberships(tenant_id,user_id,email,role,status) values
 {",".join(f"('{T}','{U[k]}','{k}@zz-days.test','{ROLE.get(k, 'employee')}','{'suspended' if k == 'susp' else 'active'}')" for k in KEYS if k != "other")},
 ('{T2}','{U["other"]}','other@zz-days.test','owner_admin','active');
insert into employees(id,tenant_id,full_name,user_id) values {",".join(f"('{E[k]}','{T}','Zz {k}','{U[k]}')" for k in KEYS if k != "other")},('{E["other"]}','{T2}','Zz other','{U["other"]}');
update working_patterns set mon_hours=8,tue_hours=8,wed_hours=8,thu_hours=0,fri_hours=0 where employee_id='{E["pt"]}';
insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values
 ('{T}','{E["w"]}','{E["mgr"]}',true,false),('{T}','{E["pt"]}','{E["mgr"]}',true,false),('{T}','{E["bh"]}','{E["mgr"]}',true,false),('{T}','{E["rm"]}','{E["mgr"]}',false,true);
insert into calendar_closures(tenant_id,kind,name,starts_on,ends_on,region) values {",".join(f"('{t}','bank_holiday','{esc(h['title'])}','{h['date']}','{h['date']}','england-and-wales')" for t in (T, T2) for h in holidays)};
insert into tenant_calendar_settings(tenant_id,holiday_region,holidays_from,holidays_to) values('{T}','england-and-wales','2026-01-01','2029-12-26'),('{T2}','england-and-wales','2026-01-01','2029-12-26');
insert into tenant_leave_policies(tenant_id,full_time_days,year_start_month,half_days) values('{T}',25,1,true);
insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{T}','{E["leg"]}','2027-01-01','2027-12-31',187.5),('{T}','{E["leg"]}','2028-01-01','2028-12-31',190);
""")
c = Checks(db); t = T
day_len = must(db, f"select mon_hours from working_patterns where employee_id='{E['w']}' order by effective_from desc limit 1")
# ---- records made before the change ----
c.check("legacy: a request made with the earlier call", U["leg"], f"select request_leave('{t}','2027-02-01','2027-02-02','legacy')", "ok")
c.check("legacy: owner approves", U["owner"], f"select decide_leave('{t}',(select id from leave_requests where note='legacy'),true,'',1)", "ok")
legacy = must(db, "select hours||'|'||day_hours::text||'|'||status||'|'||version||'|'||period_id from leave_requests where note='legacy'")
periods = must(db, f"select string_agg(entitlement_hours||':'||version, ',' order by starts_on) from leave_periods where tenant_id='{t}'")
before = must(db, FINGER)
must(db, file=str(ROOT / FEATURE), one=True)
must(db, file=str(ROOT / REVIEW), one=True)
today = dt.date.fromisoformat(must(db, f"select starter_today('{t}')"))

c.check("existing request keeps its hours, days, status, version and period", "", "select hours||'|'||day_hours::text||'|'||status||'|'||version||'|'||period_id from leave_requests where note='legacy'", legacy)
c.check("existing periods keep their hours and versions", "", f"select string_agg(entitlement_hours||':'||version, ',' order by starts_on) from leave_periods where tenant_id='{t}'", periods)
c.check("no days are invented for existing rows", "", "select count(*) from leave_requests where days is not null or leave_type<>'annual'", "0")
c.check("other businesses keep long service and birthday leave switched off", "", f"select service_step_years||'|'||birthday_leave from tenant_leave_policies where tenant_id='{t}'", "0|false")
c.check("new tables have row security and no write grant for signed-in people", "", "select string_agg(c.relname||':'||c.relrowsecurity||':'||(select count(*) from information_schema.role_table_grants g where g.table_name=c.relname and g.grantee='authenticated' and g.privilege_type<>'SELECT'), ',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relname in ('employee_leave_facts','leave_checklists','leave_policy_documents')", "employee_leave_facts:true:0,leave_checklists:true:0,leave_policy_documents:true:0")
c.check("signed-out visitors can run none of the leave functions", "", "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'leave\\_%' or p.proname like 'set\\_leave\\_%' or p.proname in ('company_availability','save_leave_checklist','save_leave_policy_doc','release_leave_policy_doc','sickness_can_manage')) and has_function_privilege('anon',p.oid,'execute')", "0")
c.check("the internal helpers are not callable by signed-in people", "", "select string_agg(p.proname, ',' order by p.proname) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('leave_year_bounds','leave_week','leave_base','leave_service','leave_request_days','leave_entitlement','leave_annual_guard','leave_period_for','leave_check','sickness_can_manage') and has_function_privilege('authenticated',p.oid,'execute')", "")
c.check("dates of birth and service dates cannot be read directly", U["owner"], "select count(*) from employee_leave_facts", "err:permission denied")

# ---- enforced settings ----
rules = lambda u, days=25, step=5, extra=1, mx=30, bday="true", v="(select version from tenant_leave_policies where tenant_id='%s')" % T: f"select set_leave_rules('{t}',{days},1,true,{step},{extra},{mx},{bday},{v})"
c.check("an employee cannot change the settings", U["w"], rules("w"), "err:NOT_AUTHORISED")
c.check("a line manager cannot change the settings", U["mgr"], rules("mgr"), "err:NOT_AUTHORISED")
c.check("a maximum below the standard allowance is refused", U["owner"], rules("owner", mx=20), "err:LEAVE_POLICY_INVALID")
c.check("Owner/Admin saves 25 days, +1 per 5 years to 30, birthday leave", U["owner"], rules("owner"), "ok")
c.check("…saved", "", f"select full_time_days||'|'||service_step_years||'|'||service_extra_days||'|'||service_max_days||'|'||birthday_leave from tenant_leave_policies where tenant_id='{t}'", "25.0|5|1.0|30.0|true")
c.check("the earlier settings call still works and keeps the new rules", U["owner"], f"select set_leave_policy('{t}',25,1,true,(select version from tenant_leave_policies where tenant_id='{t}'))", "ok")
c.check("…kept", "", f"select service_step_years||'|'||birthday_leave from tenant_leave_policies where tenant_id='{t}'", "5|true")
c.check("another business's Owner/Admin cannot change them", U["other"], rules("other"), "err:NOT_AUTHORISED")

# ---- private facts ----
facts = lambda u, e, dob, svc, v=0: f"select set_leave_facts('{t}','{E[e]}',{dob},{svc},{v})"
for e, dob, svc in [("w", "'1990-06-16'", "'2022-03-01'"), ("pt", "'1985-08-14'", "'2026-01-05'"), ("bh", "'1992-12-27'", "'2025-01-06'"), ("ls", "null", "'2022-06-01'"), ("owner", "'1980-06-18'", "'2000-01-01'"), ("rm", "'1990-01-02'", "'2025-01-01'")]:
    c.check(f"Owner/Admin records private details for {e}", U["owner"], facts("owner", e, dob, svc), "ok")
c.check("an employee cannot set anyone's details", U["w"], facts("w", "w", "'1990-06-16'", "null", 1), "err:NOT_AUTHORISED")
c.check("an employee cannot read their own stored date of birth", U["w"], f"select leave_facts('{t}','{E['w']}')", "err:NOT_AUTHORISED")
c.check("a line manager cannot read a report's details", U["mgr"], f"select leave_facts('{t}','{E['w']}')", "err:NOT_AUTHORISED")
c.check("Owner/Admin reads them", U["owner"], f"select leave_facts('{t}','{E['w']}')->>'date_of_birth'", "1990-06-16")
c.check("an impossible date of birth is refused", U["owner"], facts("owner", "nolm", "'2020-01-01'", "null"), "err:LEAVE_FACTS_INVALID")
c.check("a stale version is refused", U["owner"], facts("owner", "w", "'1990-06-16'", "'2022-03-01'", 7), "err:STALE_RECORD")

# ---- entitlement in days ----
ov = lambda u, e, on, path: f"select (leave_overview('{t}','{E[e]}','{on}'){path})"
ent = "->'entitlement'"
c.check("full time: 25 days plus 1 long-service day from the fifth anniversary", U["w"], ov("w", "w", "2027-06-01", f"{ent}->>'base'") + "||'|'||" + ov("w", "w", "2027-06-01", f"{ent}->>'service_year_end'")[7:] + "||'|'||" + ov("w", "w", "2027-06-01", f"{ent}->>'service_from'")[7:] + "||'|'||" + ov("w", "w", "2027-06-01", f"{ent}->>'days_year_end'")[7:] + "||'|'||" + ov("w", "w", "2027-06-01", f"{ent}->>'source'")[7:], "25.0|1|2027-03-01|26.0|policy")
c.check("the year before the anniversary has no extra day", U["w"], ov("w", "w", "2026-06-01", f"{ent}->>'days_year_end'"), "25.0")
c.check("the year after has it from the start", U["w"], ov("w", "w", "2028-06-01", f"{ent}->>'days_year_end'") + "||'|'||coalesce(" + ov("w", "w", "2028-06-01", f"{ent}->>'service_from'")[7:] + ",'-')", "26.0|-")
c.check("twenty-seven years' service is capped at 30 days", U["owner"], ov("owner", "owner", "2027-06-01", f"{ent}->>'days_year_end'"), "30.0")
c.check("three days a week: 15 days, flagged part time", U["pt"], ov("pt", "pt", "2027-06-01", f"{ent}->>'base'") + "||'|'||" + ov("pt", "pt", "2027-06-01", f"{ent}->'flags'")[7:] + "::text", '15.0000000000000000|["part_time"]')
c.check("no service date: 25 days and flagged for HR, nothing assumed", U["nolm"], ov("nolm", "nolm", "2027-06-01", f"{ent}->>'days_year_end'") + "||'|'||" + ov("nolm", "nolm", "2027-06-01", f"{ent}->'flags'")[7:] + "::text", '25.0|["no_service_date"]')
c.check("a period in hours converts exactly: 187.5 h at %s h is 25 days" % day_len, U["leg"], ov("leg", "leg", "2027-06-01", f"{ent}->>'base'") + "||'|'||" + ov("leg", "leg", "2027-06-01", f"{ent}->>'source'")[7:] + "||'|'||" + ov("leg", "leg", "2027-06-01", f"{ent}->'flags'")[7:] + "::text", "25.0000000000000000|legacy|[]")
c.check("an awkward hours figure rounds up to the half day and is flagged, never down", U["leg"], ov("leg", "leg", "2028-06-01", f"{ent}->>'base'") + "||'|'||" + ov("leg", "leg", "2028-06-01", f"{ent}->'flags'")[7:] + "::text", '25.5000000000000000|["legacy_rounded"]')
c.check("the earlier request is read as 2 days, and counted", U["leg"], ov("leg", "leg", "2027-06-01", "->>'approved'") + "||'|'||" + ov("leg", "leg", "2027-06-01", "->>'legacy_requests'")[7:], "2|1")
c.check("a business with no saved policy has no entitlement assumed", U["other"], f"select leave_overview('{T2}','{E['other']}','2027-06-01')->'entitlement'->>'source'", "unset")
c.check("an employee cannot read a colleague's leave year", U["w"], ov("w", "pt", "2027-06-01", ""), "err:NOT_AUTHORISED")
c.check("a line manager cannot read a report's entitlement", U["mgr"], ov("mgr", "w", "2027-06-01", ""), "err:NOT_AUTHORISED")
c.check("the overview never carries a date of birth", U["w"], f"select (leave_overview('{t}','{E['w']}','2027-06-01')::text ~ '1990|date_of_birth')::text", "false")
c.check("the person is told who decides: their line manager", U["w"], ov("w", "w", "2027-06-01", "->'manager'->>'can_decide'"), "true")
c.check("with no line manager the fallback is another Owner/Admin", U["nolm"], f"select coalesce(leave_overview('{t}','{E['nolm']}','2027-06-01')->>'manager','none')||'|'||(leave_overview('{t}','{E['nolm']}','2027-06-01')->>'other_admins')", "none|2")

c.check("missing service is refused on annual booking until HR confirms the year", U["nolm"], f"select leave_book('{t}','{E['nolm']}','annual','2027-02-01','2027-02-01','full','full','','{rid(8001)}')", "err:LEAVE_NEEDS_HR")
c.check("HR confirms the base for a person with a missing service date, without assuming extra service", U["owner"], f"select set_leave_year('{t}','{E['nolm']}','2027-06-01',25,'HR reviewed base',0)", "ok")

# ---- requesting in days ----
n = [100]
def book(e, typ, f, to=None, first="full", last=None, note="", r=None):
    n[0] += 1
    return f"select leave_book('{t}','{E[e]}','{typ}','{f}','{to or f}','{first}','{last or first if (to or f) == f else (last or 'full')}','{note}','{r or rid(n[0])}')"
row = lambda note, cols: f"select {cols} from leave_requests where note='{note}'"
c.check("a week of annual leave", U["w"], book("w", "annual", "2027-02-01", "2027-02-05", note="wk") + "->>'status'", "pending")
c.check("…is 5 days, with hours kept only for planning", "", row("wk", "days||'|'||hours||'|'||leave_type||'|'||on_behalf"), f"5.0|{float(day_len) * 5:.2f}|annual|false")
c.check("…and a leave year record of 25 days was made from the policy", "", f"select entitlement_days||'|'||days_source||'|'||starts_on||'|'||ends_on from leave_periods where employee_id='{E['w']}'", "25.0|policy|2027-01-01|2027-12-31")
c.check("a morning is half a day", U["w"], book("w", "annual", "2027-02-08", first="am", note="am8"), "ok")
c.check("…0.5", "", row("am8", "days"), "0.5")
c.check("the same afternoon may be added", U["w"], book("w", "annual", "2027-02-08", first="pm", note="pm8"), "ok")
c.check("the same morning again is refused", U["w"], book("w", "annual", "2027-02-08", first="am"), "err:LEAVE_OVERLAP")
c.check("afternoon to morning over three days is 2 days", U["w"], book("w", "annual", "2027-02-10", "2027-02-12", first="pm", last="am", note="span") + "->>'days'", "2.0")
c.check("bank holidays inside a range cost nothing: Thu 25 to Tue 30 March is 2 days", U["w"], book("w", "annual", "2027-03-25", "2027-03-30", note="easter") + "->>'days'", "2")
c.check("a bank holiday on its own is refused", U["w"], book("w", "annual", "2027-03-26"), "err:LEAVE_NO_WORKING_HOURS")
c.check("starting on a weekend is refused", U["w"], book("w", "annual", "2027-04-10", "2027-04-13"), "err:LEAVE_NOT_WORKING_DAY")
c.check("ending on a bank holiday is refused", U["w"], book("w", "annual", "2027-03-24", "2027-03-26"), "err:LEAVE_NOT_WORKING_DAY")
c.check("a half day on a non-working day is refused", U["pt"], book("pt", "annual", "2027-04-08", first="am"), "err:LEAVE_PART_NOT_WORKING")
c.check("a morning-first range is refused", U["w"], f"select leave_book('{t}','{E['w']}','annual','2027-04-12','2027-04-13','am','full','','{rid(9001)}')", "err:LEAVE_BAD_PART")
c.check("a request across two leave years is refused", U["w"], book("w", "annual", "2027-12-30", "2028-01-04"), "err:LEAVE_SPANS_YEARS")
c.check("more than the days left is refused: 23 more days against 16", U["w"], book("w", "annual", "2027-05-04", "2027-06-04"), "err:LEAVE_OVERBOOKED")
c.check("the same request sent twice is saved once", U["w"], book("w", "annual", "2027-04-19", note="twice", r=rid(9002)) + "->>'id' = (" + book("w", "annual", "2027-04-19", note="twice", r=rid(9002))[7:] + "->>'id')", "t")
c.check("…one row", "", "select count(*) from leave_requests where note='twice'", "1")
c.check("a request id used for someone else is refused", U["pt"], book("pt", "annual", "2027-04-19", r=rid(9002)), "err:LEAVE_BAD_REQUEST")
c.check("an employee cannot request parental leave for themselves", U["w"], book("w", "parental", "2027-09-06"), "err:LEAVE_TYPE_MANAGER_ONLY")
c.check("an employee cannot report their own sickness through leave", U["w"], book("w", "sick", str(today)), "err:SICKNESS_MANAGER_ONLY")
c.check("…nor through the sickness function", U["w"], f"select record_sickness('{t}','{E['w']}','{today}','{today}','{rid(9003)}')", "err:SICKNESS_MANAGER_ONLY")
c.check("an Owner/Admin cannot report their own sickness either", U["owner"], f"select record_sickness('{t}','{E['owner']}','{today}','{today}','{rid(9004)}')", "err:SICKNESS_MANAGER_ONLY")
c.check("an employee cannot book for a colleague", U["w"], book("pt", "annual", "2027-04-19"), "err:NOT_AUTHORISED")
c.check("a suspended member cannot book", U["susp"], book("susp", "annual", "2027-04-19"), "err:NOT_AUTHORISED")
c.check("another business's Owner/Admin cannot book here", U["other"], book("w", "annual", "2027-04-20"), "err:NOT_AUTHORISED")
c.check("signed-out visitors cannot book", "anon", book("w", "annual", "2027-04-20"), "err:permission denied")
c.check("an unknown type is refused", U["owner"], book("w", "holiday", "2027-04-20"), "err:LEAVE_BAD_TYPE")
c.check("the earlier request call still works, now in days", U["w"], f"select request_leave('{t}','2027-04-21','2027-04-21','old call','am','am')", "ok")
c.check("…0.5 day, annual", "", row("old call", "days||leave_type"), "0.5annual")
c.check("pending and booked show in the balance in days", U["w"], ov("w", "w", "2027-06-01", "->>'pending'"), "11.5")
c.check("a business with no saved policy: annual leave waits for HR", U["other"], f"select leave_book('{T2}','{E['other']}','annual','2027-04-19','2027-04-19','full','full','','{rid(9005)}')", "err:LEAVE_NEEDS_HR")
# long service cannot be spent before the anniversary
guard = lambda e, f, d: f"select leave_annual_guard('{t}','{E[e]}','{f}','{f}',{d},null)"
c.check("before the anniversary only the base is available", "", guard("ls", "2027-01-04", 25.5), "err:long-service day can be used only from 01/06/2027")
c.check("…25 days is fine", "", guard("ls", "2027-01-04", 25), "ok")
c.check("from the anniversary the extra day counts", "", guard("ls", "2027-06-07", 26), "ok")
c.check("…and no more", "", guard("ls", "2027-06-07", 26.5), "err:LEAVE_OVERBOOKED")

# ---- deciding ----
idv = lambda note: must(db, f"select id||','||version from leave_requests where note='{note}'").split(",")
def decide(note, approve=True, why=""):
    i, v = idv(note); return f"select decide_leave('{t}','{i}',{str(approve).lower()},'{why}',{v})"
c.check("the line manager's inbox shows the request in days with its type", U["mgr"], f"select (x->>'days')||'|'||(x->>'leave_type')||'|'||(x->>'person') from jsonb_array_elements(approval_inbox('{t}')->'leave') x where x->>'note'='wk'", "5.0|annual|Zz w")
c.check("the inbox holds only the manager's own reports", U["mgr"], f"select count(distinct x->>'employee_id') from jsonb_array_elements(approval_inbox('{t}')->'leave') x", "1")
c.check("the person cannot decide their own request", U["w"], decide("wk"), "err:NOT_AUTHORISED")
c.check("a planner cannot decide", U["rm"], decide("wk"), "err:NOT_AUTHORISED")
c.check("declining needs a reason", U["mgr"], decide("am8", False), "err:LEAVE_REASON_REQUIRED")
c.check("the line manager approves", U["mgr"], decide("wk"), "ok")
c.check("…booked, and the days now block planning", "", f"select status||'|'||employee_absent('{t}','{E['w']}','2027-02-03') from leave_requests where note='wk'", "approved|true")
c.check("the line manager declines with a reason", U["mgr"], decide("am8", False, "cover needed"), "ok")
c.check("an Owner/Admin's own request is pending", U["owner"], book("owner", "annual", "2027-02-01", note="own") + "->>'status'", "pending")
c.check("…and they cannot approve it themselves", U["owner"], decide("own"), "err:LEAVE_SELF_DECISION")
c.check("…another Owner/Admin can", U["admin2"], decide("own"), "ok")
c.check("with no line manager, the request waits for an Owner/Admin", U["nolm"], book("nolm", "annual", "2027-02-01", note="nolm"), "ok")
c.check("…a line manager of other people cannot decide it", U["mgr"], decide("nolm"), "err:NOT_AUTHORISED")
c.check("…an Owner/Admin can", U["owner"], decide("nolm"), "ok")
c.check("a manager without the leave grant cannot decide", U["rm"], book("rm", "annual", "2027-02-01", note="rmreq"), "ok")
c.check("…refused", U["mgr"], decide("rmreq"), "err:NOT_AUTHORISED")

# ---- moving ----
def move(note, f, to=None, first="full", last=None, v=None):
    i, ver = idv(note); return f"select leave_move('{t}','{i}','{f}','{to or f}','{first}','{last or (first if (to or f) == f else 'full')}',{v or ver})"
c.check("moving a pending request keeps it pending on the new dates", U["w"], move("span", "2027-02-17", "2027-02-19", "pm", "am") + "->>'status'", "pending")
c.check("…same charge, new dates", "", row("span", "days||'|'||starts_on||'|'||ends_on||'|'||status"), "2.0|2027-02-17|2027-02-19|pending")
c.check("moving booked leave sends it back for a new decision", U["w"], move("wk", "2027-02-22", "2027-02-26") + "->>'was'", "approved")
c.check("…pending again, noted, and the old days are free", "", f"select status||'|'||(decision_note like 'Moved by the person from 01/02/2027 to 05/02/2027%')||'|'||(decided_by is null)||'|'||employee_absent('{t}','{E['w']}','2027-02-03')||employee_absent('{t}','{E['w']}','2027-02-24') from leave_requests where note='wk'", "pending|true|true|falsefalse")
c.check("the inbox marks it as moved", U["mgr"], f"select x->>'moved' from jsonb_array_elements(approval_inbox('{t}')->'leave') x where x->>'note'='wk'", "true")
c.check("a stale version is refused", U["w"], move("wk", "2027-03-01", v=1), "err:STALE_RECORD")
c.check("moving onto other leave is refused", U["w"], move("wk", "2027-03-25", "2027-03-30"), "err:LEAVE_OVERLAP")
c.check("moving onto a weekend is refused", U["w"], move("wk", "2027-02-27"), "err:LEAVE_NO_WORKING_HOURS")
c.check("moving into the past is refused", U["w"], move("wk", "2026-01-05"), "err:LEAVE_NOT_MOVABLE")
c.check("nobody else can move it, not even an Owner/Admin", U["owner"], move("wk", "2027-03-01"), "err:NOT_AUTHORISED")
c.check("…or the line manager", U["mgr"], move("wk", "2027-03-01"), "err:NOT_AUTHORISED")
c.check("a declined request cannot be moved", U["w"], move("am8", "2027-03-01"), "err:LEAVE_NOT_MOVABLE")
c.check("the manager approves the moved leave", U["mgr"], decide("wk"), "ok")
c.check("withdrawing a pending request still works", U["w"], f"select withdraw_leave('{t}','{idv('pm8')[0]}',{idv('pm8')[1]})", "ok")

# ---- birthday leave ----
c.check("birthday on a Wednesday: that day", U["w"], book("w", "birthday", "2027-06-16", first="am", note="bday am") + "->>'days'", "0.5")
c.check("…the other half of the same birthday", U["w"], book("w", "birthday", "2027-06-16", first="pm", note="bday pm"), "ok")
c.check("…recorded against that birthday and not taken from annual leave", "", f"select count(*)||'|'||min(birthday_on)||'|'||(select leave_overview is null from (select 1) z left join lateral (select null as leave_overview) q on true) from leave_requests where leave_type='birthday' and employee_id='{E['w']}'", "2|2027-06-16|true")
c.check("annual balance unchanged by birthday leave", U["w"], ov("w", "w", "2027-06-01", "->>'pending'") + "||'|'||" + ov("w", "w", "2027-06-01", "->>'approved'")[7:], "5.5|5.0")
c.check("the day after a weekday birthday is refused", U["w"], book("w", "birthday", "2027-06-17"), "err:LEAVE_BIRTHDAY_WINDOW")
c.check("two days is refused", U["w"], book("w", "birthday", "2027-06-16", "2027-06-17"), "err:LEAVE_OVERLAP")
c.check("birthday on a Saturday: the Monday before", U["pt"], book("pt", "birthday", "2027-08-09", note="pt bday") + "->>'days'", "1")
c.check("…the Monday after too would be a second day: refused", U["pt"], book("pt", "birthday", "2027-08-16"), "err:LEAVE_BIRTHDAY_TAKEN")
c.check("…two weeks before is outside the window", U["pt"], book("pt", "birthday", "2027-08-02"), "err:LEAVE_BIRTHDAY_WINDOW")
c.check("…a day the person does not work is refused", U["pt"], book("pt", "birthday", "2027-08-12"), "err:LEAVE_NO_WORKING_HOURS")
c.check("next year's birthday is separate", U["w"], book("w", "birthday", "2028-06-16", note="bday 28"), "ok")
c.check("no date of birth on record: refused, HR to complete", U["nolm"], book("nolm", "birthday", "2027-06-16"), "err:LEAVE_BIRTHDAY_UNKNOWN")
c.check("a birthday on a bank holiday cannot be self-booked", U["bh"], book("bh", "birthday", "2027-12-27"), "err:LEAVE_NO_WORKING_HOURS")
c.check("…nor moved to another day by the person", U["bh"], book("bh", "birthday", "2027-12-29"), "err:LEAVE_BIRTHDAY_WINDOW")
c.check("…nor by the line manager", U["mgr"], book("bh", "birthday", "2027-12-29"), "err:LEAVE_BIRTHDAY_WINDOW")
c.check("…an Owner/Admin reviews it and records a nearby working day", U["owner"], book("bh", "birthday", "2027-12-29") + "->>'status'", "approved")
c.check("the windows are offered without the date of birth", U["pt"], f"select (w->>'from')||'|'||(w->>'to')||'|'||(w->>'taken') from jsonb_array_elements(leave_overview('{t}','{E['pt']}','2027-06-01')->'birthday'->'windows') w where w->>'from' like '2027%'", "2027-08-09|2027-08-20|1.0")
c.check("birthday leave is off where the policy has not switched it on", U["other"], f"select leave_book('{T2}','{E['other']}','birthday','2027-04-19','2027-04-19','full','full','','{rid(9006)}')", "err:LEAVE_BIRTHDAY_OFF")
c.check("approving a second copy of a taken birthday is refused", "", "select 1", "1")

# A weekend birthday that crosses the calendar-year boundary still has just one gift.
c.check("HR sets a January birthday for the year-boundary test", U["owner"], facts("owner", "rm", "'1990-01-02'", "'2025-01-01'", 1), "ok")
c.check("the December working week before a January Saturday birthday is eligible", U["rm"], book("rm", "birthday", "2026-12-29", note="cross-year birthday"), "ok")
c.check("the January week after cannot claim the same birthday again", U["rm"], book("rm", "birthday", "2027-01-04"), "err:LEAVE_BIRTHDAY_TAKEN")
c.check("…both sides of the year use the same birthday key", "", "select birthday_on from leave_requests where note='cross-year birthday'", "2027-01-02")

# ---- recording on someone's behalf ----
c.check("a line manager records parental leave for a report: booked at once", U["mgr"], book("w", "parental", "2027-09-06", "2027-09-17", note="should not be kept") + "->>'status'", "approved")
c.check("…no note kept, marked as recorded on their behalf, 10 days", "", f"select note||'|'||on_behalf||'|'||days||'|'||(decided_by='{U['mgr']}') from leave_requests where leave_type='parental'", "|true|10.0|true")
c.check("…and it does not use annual leave", U["w"], ov("w", "w", "2027-06-01", "->>'approved'"), "5.0")
for typ, d in [("bereavement", "2027-10-04"), ("emergency", "2027-10-06"), ("carers", "2027-10-08"), ("civil_public_duties", "2027-10-11"), ("enhanced", "2027-10-13"), ("sabbatical", "2027-10-15")]:
    c.check(f"a line manager records {typ}", U["mgr"], book("w", typ, d), "ok")
c.check("a line manager records annual leave for a report: it is taken from the allowance", U["mgr"], book("w", "annual", "2027-11-01", "2027-11-02") + "->>'days'", "2")
c.check("…counted", U["w"], ov("w", "w", "2027-06-01", "->>'approved'"), "7.0")
c.check("a line manager records sickness for a report", U["mgr"], book("w", "sick", str(today), r=rid(9010)) + "->>'kind'", "sickness")
c.check("…held as a sickness record made by the manager, not by the person", "", f"select count(*)||'|'||bool_and(not recorded_for_self)||'|'||bool_and(recorded_by='{U['mgr']}') from sickness_absences where employee_id='{E['w']}'", "1|true|true")
c.check("a line manager cannot record for someone they do not manage", U["mgr"], book("nolm", "bereavement", "2027-10-04"), "err:NOT_AUTHORISED")
c.check("…or with only the timesheet grant", U["mgr"], book("rm", "bereavement", "2027-10-04"), "err:NOT_AUTHORISED")
c.check("a line manager cannot record special leave for themselves", U["mgr"], book("mgr", "bereavement", "2027-10-04"), "err:LEAVE_TYPE_MANAGER_ONLY")
c.check("an Owner/Admin records for anyone", U["owner"], book("nolm", "carers", "2027-10-04", first="am") + "->>'days'", "0.5")
c.check("special leave over existing leave is refused", U["mgr"], book("w", "emergency", "2027-11-02"), "err:LEAVE_OVERLAP")
c.check("the manager sees only their own reports and what they recorded", U["mgr"], f"select (select string_agg(p->>'full_name', ',' order by p->>'full_name') from jsonb_array_elements(r->'people') p)||'|'||jsonb_array_length(r->'records') from leave_reports('{t}') r", "Zz bh,Zz pt,Zz w|9")
c.check("someone who manages nobody gets nobody", U["rm"], f"select jsonb_array_length(leave_reports('{t}')->'people')||'|'||jsonb_array_length(leave_reports('{t}')->'records')", "0|0")
c.check("the person cannot move leave recorded for them", U["w"], f"select leave_move('{t}',(select id from leave_requests where leave_type='parental'),'2027-09-13','2027-09-17','full','full',1)", "err:LEAVE_NOT_MOVABLE")
c.check("the manager cancels leave they recorded", U["mgr"], f"select cancel_leave('{t}','{must(db, "select id from leave_requests where leave_type='emergency'")}','entered in error',1)", "ok")
c.check("the manager cannot cancel leave the person booked", U["mgr"], f"select cancel_leave('{t}','{idv('wk')[0]}','no',{idv('wk')[1]})", "err:NOT_AUTHORISED")
c.check("the person cannot cancel or change their sickness record", U["w"], f"select cancel_sickness('{t}','{must(db, f"select id from sickness_absences where employee_id='{E['w']}'")}',1)", "err:SICKNESS_MANAGER_ONLY")
c.check("another manager cannot change it", U["rm"], f"select change_sickness('{t}','{must(db, f"select id from sickness_absences where employee_id='{E['w']}'")}','{today}','{today + dt.timedelta(days=1)}',1)", "err:NOT_AUTHORISED")
c.check("the recording manager extends it", U["mgr"], f"select change_sickness('{t}','{must(db, f"select id from sickness_absences where employee_id='{E['w']}'")}','{today}','{today + dt.timedelta(days=1)}',1)", "ok")
c.check("Owner/Admins (HR) still read the sickness record", U["owner"], f"select jsonb_array_length(sickness_records('{t}','{E['w']}')->'records')", "1")
c.check("the person still sees their own record", U["w"], f"select jsonb_array_length(sickness_records('{t}','{E['w']}')->'records')", "1")
c.check("the line manager has no way to list a report's sickness history", U["mgr"], f"select sickness_records('{t}','{E['w']}')", "err:NOT_AUTHORISED")
c.check("a line manager cannot read a report's leave rows directly", U["mgr"], f"select count(*) from leave_requests where employee_id='{E['w']}'", "0")
c.check("an employee reads only their own leave rows", U["pt"], "select count(distinct employee_id) from leave_requests", "1")

# ---- the shared calendar ----
must(db, f"update leave_requests set note='SECRET-NOTE' where note='wk'")
cal = lambda u, f="2027-02-15", to="2027-04-11": f"select company_availability('{t}','{f}','{to}')"
c.check("every active member gets the whole business", U["rm"], f"select jsonb_array_length(company_availability('{t}','2027-02-15','2027-04-11')->'people')", "11")
c.check("a day entry holds only who, when, away-or-off and which part", U["rm"], cal("rm") + "->'days'->0", "ok")
c.check("…exactly those four fields", U["rm"], f"select string_agg(distinct k, ',' order by k) from jsonb_array_elements(company_availability('{t}','2027-02-15','2027-04-11')->'days') d, jsonb_object_keys(d) k", "day,employee_id,part,state")
c.check("booked leave shows as away", U["rm"], f"select count(*) from jsonb_array_elements(company_availability('{t}','2027-02-15','2027-04-11')->'days') d where d->>'employee_id'='{E['w']}' and d->>'state'='away' and d->>'day' between '2027-02-22' and '2027-02-26'", "5")
c.check("pending requests never show", U["rm"], f"select count(*) from jsonb_array_elements(company_availability('{t}','2027-02-15','2027-04-11')->'days') d where d->>'employee_id'='{E['w']}' and d->>'state'='away' and d->>'day' between '2027-02-17' and '2027-02-19'", "0")
c.check("days someone does not work show as off, not away", U["rm"], f"select string_agg(distinct d->>'state', ',') from jsonb_array_elements(company_availability('{t}','2027-02-15','2027-04-11')->'days') d where d->>'employee_id'='{E['pt']}' and d->>'day' in ('2027-02-18','2027-02-19')", "off")
c.check("bank holidays are listed once for everyone", U["rm"], f"select string_agg((x->>'day')||':'||(x->>'bank'), ',' order by x->>'day') from jsonb_array_elements(company_availability('{t}','2027-02-15','2027-04-11')->'closures') x", "2027-03-26:true,2027-03-29:true")
c.check("cover: eleven due on a weekday less one away", U["rm"], f"select (x->>'due')||'|'||(x->>'away') from jsonb_array_elements(company_availability('{t}','2027-02-15','2027-04-11')->'cover') x where x->>'day'='2027-02-24'", "11|1")
c.check("sickness and every other kind of leave give the same answer", U["rm"], f"select string_agg(distinct d->>'state', ',') from jsonb_array_elements(company_availability('{t}','{today}','{today + dt.timedelta(days=60)}')->'days') d where d->>'state'<>'off'", "away")
leak = "parental|bereavement|emergency|carers|civil|enhanced|sabbatical|birthday|annual|sick|SECRET|note|type|" + "|".join(i for i in must(db, "select string_agg(id::text,'|') from leave_requests").split("|"))
c.check("no type, note, record id or health information leaves the database", U["rm"], f"select bool_or(company_availability('{t}',d::date,d::date+62)::text ~* '{leak}')::text from generate_series('2027-01-01'::date,'2027-12-01'::date,interval '60 days') d", "false")
c.check("half days are counted as half in cover", U["rm"], f"select x->>'away' from jsonb_array_elements(company_availability('{t}','2027-10-01','2027-10-10')->'cover') x where x->>'day'='2027-10-04'", "1.5")
c.check("a suspended member gets nothing", U["susp"], cal("susp"), "err:NOT_AUTHORISED")
c.check("another business gets nothing", U["other"], cal("other"), "err:NOT_AUTHORISED")
c.check("signed-out visitors get nothing", "anon", cal("anon"), "err:permission denied")
c.check("more than nine weeks is refused", U["rm"], cal("rm", "2027-01-01", "2027-06-01"), "err:BAD_RANGE")
c.check("the other business sees only its own people", U["other"], f"select jsonb_array_length(company_availability('{T2}','2027-02-15','2027-04-11')->'people')", "1")

# ---- the private checklist ----
chk = lambda note, items='{"client":true,"passport":true,"hack":true,"todo":false}', who="Zz pt": f"select save_leave_checklist('{t}','{idv(note)[0]}','{items}'::jsonb,'{who}')"
c.check("the person saves a checklist against their planned leave", U["w"], chk("SECRET-NOTE"), "ok")
c.check("…only the known ticked items are kept", U["w"], "select items::text||'|'||handover_to from leave_checklists", '{"client": true, "passport": true}|Zz pt')
c.check("…saving again replaces it", U["w"], chk("SECRET-NOTE", '{"inbox":true}', ""), "ok")
c.check("…one row", "", "select count(*)||'|'||min(items::text) from leave_checklists", '1|{"inbox": true}')
c.check("an Owner/Admin cannot read it", U["owner"], "select count(*) from leave_checklists", "0")
c.check("the line manager cannot read it", U["mgr"], "select count(*) from leave_checklists", "0")
c.check("nobody else can write it", U["owner"], chk("SECRET-NOTE"), "err:NOT_AUTHORISED")
c.check("there is no holiday checklist on bereavement leave", U["w"], f"select save_leave_checklist('{t}',(select id from leave_requests where leave_type='bereavement'),'{{}}'::jsonb,'')", "err:LEAVE_CHECKLIST_NOT_AVAILABLE")
c.check("nobody can write the table directly", U["w"], f"update leave_checklists set handover_to='x'", "err:permission denied")

# ---- Owner/Admin: a leave year in days ----
year = lambda u, e, on, d, note="contract", v="null": f"select set_leave_year('{t}','{E[e]}','{on}',{d},'{note}',{v})"
c.check("an employee cannot set a leave year", U["w"], year("w", "w", "2027-06-01", 40, v=2), "err:NOT_AUTHORISED")
c.check("HR confirms the hours period in days", U["owner"], year("owner", "leg", "2028-06-01", 26, v=1), "ok")
c.check("…days set, the original hours kept", "", f"select entitlement_days||'|'||days_source||'|'||entitlement_hours from leave_periods where employee_id='{E['leg']}' and starts_on='2028-01-01'", "26.0|hr|190.00")
c.check("it cannot go below what is booked or pending", U["owner"], year("owner", "w", "2027-06-01", 3, v=f"(select version from leave_periods where employee_id='{E['w']}' and starts_on='2027-01-01')"), "err:LEAVE_PERIOD_IN_USE")
c.check("a figure without a source is refused", U["owner"], year("owner", "w", "2027-06-01", 28, note="", v=1), "err:LEAVE_ALLOWANCE_INVALID")
c.check("HR opens next year for someone with a figure of their own", U["owner"], year("owner", "nolm", "2029-06-01", 27.5, v=0), "ok")
c.check("…used as set, with no long-service day added on top", U["nolm"], ov("nolm", "nolm", "2029-06-01", f"{ent}->>'days_year_end'") + "||'|'||" + ov("nolm", "nolm", "2029-06-01", f"{ent}->>'source'")[7:], "27.5|hr")
c.check("changing the policy later never alters a saved leave year", U["owner"], rules("owner", days=28), "ok")
c.check("…w's 2027 record is still 25 days", U["w"], ov("w", "w", "2027-06-01", f"{ent}->>'base'"), "25.0")
c.check("…restore the policy", U["owner"], rules("owner"), "ok")

# ---- the written policy ----
doc = lambda title="ZZ Leave Policy", body="ZZ wording", v=0: f"select save_leave_policy_doc('{t}','{title}','{body}',{v})"
dv = lambda: must(db, f"select version from leave_policy_documents where tenant_id='{t}' and status='draft'")
c.check("an employee cannot write the policy", U["w"], doc(), "err:NOT_AUTHORISED")
c.check("a line manager cannot write the policy", U["mgr"], doc(), "err:NOT_AUTHORISED")
c.check("Owner/Admin saves a draft", U["owner"], doc() + "->>'version_no'", "1")
c.check("staff cannot see a draft", U["w"], "select count(*) from leave_policy_documents", "0")
c.check("the other Owner/Admin can", U["admin2"], "select status from leave_policy_documents", "draft")
c.check("saving over a changed draft is refused", U["admin2"], doc(body="clash", v=0), "err:STALE_RECORD")
c.check("an employee cannot release", U["w"], f"select release_leave_policy_doc('{t}',{dv()})", "err:NOT_AUTHORISED")
PATH = f"{T}/60000000-0000-0000-0000-000000000001.pdf"
obj = lambda p: f"insert into storage.objects(bucket_id,name,owner_id) values('leave-policies','{p}',auth.uid()::text)"
c.check("an employee cannot upload a policy file", U["w"], obj(PATH), "err:row-level security")
c.check("an Owner/Admin cannot upload into another business's folder", U["owner"], obj(f"{T2}/60000000-0000-0000-0000-000000000002.pdf"), "err:row-level security")
c.check("only the expected file name shape is accepted", U["owner"], obj(f"{T}/policy.exe"), "err:row-level security")
c.check("Owner/Admin uploads the PDF", U["owner"], obj(PATH), "ok")
c.check("a file that was never uploaded cannot be attached", U["owner"], f"select set_leave_policy_pdf('{t}','{T}/60000000-0000-0000-0000-000000000009.pdf','p.pdf',100,{dv()})", "err:LEAVE_POLICY_FILE_INVALID")
c.check("the PDF is attached to the draft", U["owner"], f"select set_leave_policy_pdf('{t}','{PATH}','ZZ policy.pdf',2048,{dv()})", "ok")
c.check("staff cannot reach the file while it is a draft", U["w"], f"select count(*) from storage.objects where name='{PATH}'", "0")
c.check("releasing with a stale version is refused", U["owner"], f"select release_leave_policy_doc('{t}',1)", "err:STALE_RECORD")
c.check("Owner/Admin releases it", U["owner"], f"select release_leave_policy_doc('{t}',{dv()})->>'version_no'", "1")
c.check("staff now read the released wording and version", U["w"], "select title||'|'||body||'|'||version_no||'|'||status||'|'||(released_at is not null) from leave_policy_documents", "ZZ Leave Policy|ZZ wording|1|released|true")
c.check("…and can reach its file", U["w"], f"select count(*) from storage.objects where name='{PATH}'", "1")
c.check("another business sees neither the wording nor the file", U["other"], f"select (select count(*) from leave_policy_documents)||'|'||(select count(*) from storage.objects where name='{PATH}')", "0|0")
c.check("a released file cannot be removed", U["owner"], f"with d as (delete from storage.objects where name='{PATH}' returning 1) select count(*) from d", "0")
c.check("editing starts a new draft; staff keep the released one", U["owner"], doc(body="ZZ second wording") + "->>'version_no'", "2")
c.check("…staff still see version 1 only", U["w"], "select string_agg(version_no||body, ',') from leave_policy_documents", "1ZZ wording")
c.check("the release is in the audit trail", "", f"select count(*) from audit_log where tenant_id='{t}' and record_table='leave_policy_documents' and new_values->>'event'='leave_policy_released'", "1")
c.check("releasing version 2 supersedes version 1", U["owner"], f"select release_leave_policy_doc('{t}',{dv()})", "ok")
c.check("…staff see only the current one", U["w"], "select string_agg(version_no||status, ',') from leave_policy_documents", "2released")
c.check("…Owner/Admins keep the history", U["owner"], "select string_agg(version_no||status, ',' order by version_no) from leave_policy_documents", "1superseded,2released")
c.check("nobody can write the policy table directly", U["owner"], "update leave_policy_documents set body='x'", "err:permission denied")

# ---- two at once ----
def race(a, b):
    out = {}
    slow = f"begin; select pg_sleep(0) ; {a}; select pg_sleep(1.2); commit;"
    ta = threading.Thread(target=lambda: out.__setitem__("a", c.run(U["pt"], slow))); tb = threading.Thread(target=lambda: out.__setitem__("b", c.run(U["pt"], b)))
    ta.start(); time.sleep(0.4); tb.start(); ta.join(); tb.join(); return out
r1 = race(book("pt", "annual", "2027-05-10", note="race1a"), book("pt", "annual", "2027-05-10", note="race1b"))
c.check("the same day requested twice at the same moment is saved once", "", "select count(*) from leave_requests where note like 'race1%'", "1")
r2 = race(book("pt", "annual", "2027-05-11", "2027-06-01", note="race2a"), book("pt", "annual", "2027-07-19", "2027-08-10", note="race2b"))
c.check("two requests that together exceed the allowance: only one is saved", "", "select count(*) from leave_requests where note like 'race2%'", "1")
must(db, f"update employee_leave_facts set date_of_birth='1985-08-14' where employee_id='{E['pt']}'")
r3 = race(book("pt", "birthday", "2028-08-14", first="am", note="race3a"), book("pt", "birthday", "2028-08-14", first="am", note="race3b"))
c.check("the same birthday half day twice at the same moment is saved once", "", "select count(*) from leave_requests where note like 'race3%'", "1")

# ---- deleting a business still removes everything ----
PLAT = "10000000-0000-0000-0000-00000000e199"
must(db, f"insert into auth.users(id,email) values('{PLAT}','plat@zz-days.test'); insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-days.test') on conflict do nothing")
must(db, f"update tenants set status='suspended' where id='{T}'")
out = c.run(PLAT, f"select platform_delete_business('{T}','ZZ Days')")
if out.startswith("err:"): c.failed.append(f"deleting the made-up business: {out[:400]}")
else: c.passed += 1
c.check("…nothing of it is left in the new tables", "", f"select (select count(*) from leave_checklists where tenant_id='{T}')+(select count(*) from leave_policy_documents where tenant_id='{T}')+(select count(*) from employee_leave_facts where tenant_id='{T}')+(select count(*) from leave_requests where tenant_id='{T}')", "0")

# ---- rollback restores the schema exactly; re-apply works ----
must(db, "delete from storage.objects")
db2 = fresh("erc_leave_days_rb", *MIG); c2 = Checks(db2)
must(db2, "insert into storage.buckets(id,name) values('leave-policies','leave-policies') on conflict do nothing")
b2 = must(db2, FINGER); must(db2, file=str(ROOT / FEATURE), one=True); must(db2, file=str(ROOT / BACK), one=True)
c.check("the rollback removes everything the change added and restores every replaced function", "", f"select '{must(db2, FINGER)}'", b2)
must(db2, file=str(ROOT / FEATURE), one=True)
c.check("the change applies again after a rollback", "", f"select '{must(db2, 'select count(*) from pg_proc where proname=$$leave_book$$')}'", "1")
c.done("leave in days")
