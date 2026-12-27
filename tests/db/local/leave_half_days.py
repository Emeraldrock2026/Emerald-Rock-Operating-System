"""Leave policy and AM/PM half days, checked against a private local PostgreSQL built from drizzle/migrations plus the applied
drizzle/migrations/0116_leave_policy_half_days.sql. Made-up people only; nothing here can reach the app's database.
Run: python3 tests/db/local/leave_half_days.py
"""
import json, pathlib, sys, threading, time
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ROOT, fresh, must

MIG = "drizzle/migrations/0116_leave_policy_half_days.sql"
BACK = "docs/leave/rollback/leave_policy_half_days_rollback.sql"
T, T2 = "00000000-0000-0000-0000-00000000d101", "00000000-0000-0000-0000-00000000d102"
U = {k: f"10000000-0000-0000-0000-00000000d1{n:02d}" for n, k in enumerate(["u", "w", "w2", "r", "m", "o", "s", "i", "a2"], 1)}
E = {k: f"20000000-0000-0000-0000-00000000d1{n:02d}" for n, k in enumerate(["eu", "ew", "ew2", "er", "em", "eo", "es", "ei", "ea2"], 1)}
C, PJ = "30000000-0000-0000-0000-00000000d101", "40000000-0000-0000-0000-00000000d101"
FINGERPRINTS = "select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('request_leave','availability_blocks','employee_absent','absence_calendar','guard_allocation','guard_internal_allocation','finance_day_capacity')"

db = fresh("erc_leave")
before = must(db, FINGERPRINTS)
holidays = json.loads((ROOT / "src/lib/domain/fixtures/gov-uk-bank-holidays-england-and-wales.json").read_text())["events"]
esc = lambda s: s.replace("'", "''")
must(db, f"""
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-leave.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','Leave SQL','Leave SQL','LSQ',true),('{T2}','Leave other','Leave other','LSO',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id in('clients_projects','resource_planning','timesheets');
insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values
 ('{T}','{U["u"]}','u@zz-leave.test','owner_admin','active',true),('{T}','{U["a2"]}','a2@zz-leave.test','owner_admin','active',false),
 ('{T}','{U["w"]}','w@zz-leave.test','employee','active',false),('{T}','{U["w2"]}','w2@zz-leave.test','employee','active',false),
 ('{T}','{U["r"]}','r@zz-leave.test','resource_manager','active',false),('{T}','{U["m"]}','m@zz-leave.test','employee','active',false),
 ('{T}','{U["s"]}','s@zz-leave.test','employee','suspended',false),('{T}','{U["i"]}','i@zz-leave.test','employee','invited',false),
 ('{T2}','{U["o"]}','o@zz-leave.test','owner_admin','active',true);
insert into employees(id,tenant_id,full_name,user_id) values('{E["eu"]}','{T}','Zz Owner','{U["u"]}'),('{E["ea2"]}','{T}','Zz Second Admin','{U["a2"]}'),('{E["ew"]}','{T}','Zz Full Time','{U["w"]}'),
 ('{E["ew2"]}','{T}','Zz Part Time','{U["w2"]}'),('{E["er"]}','{T}','Zz Planner','{U["r"]}'),('{E["em"]}','{T}','Zz Line Manager','{U["m"]}'),
 ('{E["es"]}','{T}','Zz Suspended','{U["s"]}'),('{E["ei"]}','{T}','Zz Invited','{U["i"]}'),('{E["eo"]}','{T2}','Zz Other Owner','{U["o"]}');
update working_patterns set mon_hours=8,tue_hours=8,wed_hours=8,thu_hours=0,fri_hours=0 where employee_id='{E["ew2"]}';
insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{T}','{E["ew"]}','{E["em"]}',true,false);
insert into clients(id,tenant_id,name) values('{C}','{T}','Zz Client');
insert into projects(id,tenant_id,name,client_id,status,start_date,planned_finish_date) values('{PJ}','{T}','Zz project','{C}','active','2026-01-01','2030-01-01');
insert into project_team(tenant_id,project_id,employee_id) values('{T}','{PJ}','{E['ew']}');
insert into calendar_closures(tenant_id,kind,name,starts_on,ends_on,region) values {",".join(f"('{T}','bank_holiday','{esc(h['title'])}','{h['date']}','{h['date']}','england-and-wales')" for h in holidays)};
insert into tenant_calendar_settings(tenant_id,holiday_region,holidays_from,holidays_to) values('{T}','england-and-wales','2026-01-01','2029-12-26');
insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{T}','{E["ew"]}','2027-01-01','2027-12-31',187.5),('{T}','{E["ew"]}','2028-01-01','2028-12-31',187.5),
 ('{T}','{E["ew2"]}','2027-01-01','2027-12-31',8),('{T}','{E["es"]}','2027-01-01','2027-12-31',100),('{T}','{E["eu"]}','2027-01-01','2027-12-31',200);
""")
c = Checks(db)
t, ew, ew2 = T, E["ew"], E["ew2"]
rid = lambda where: must(db, f"select id||','||version from leave_requests where tenant_id='{t}' and {where}").split(",")
def decide(user, where, approve=True, note=""):
    i, v = rid(where); return f"select decide_leave('{t}','{i}',{str(approve).lower()},'{note}',{v})"

# ---- records made BEFORE the change: a booked full-day request and a booking ----
c.check("legacy: employee books two full days with the existing function", U["w"], f"select request_leave('{t}','2027-02-01','2027-02-02','legacy')", "ok")
c.check("legacy: owner approves", U["u"], decide("u", "note='legacy'"), "ok")
c.check("legacy: planner books Monday 8 March before any leave", U["u"], f"insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{PJ}','2027-03-08',7.5)", "ok")
legacy = must(db, f"select hours||'|'||day_hours::text||'|'||status||'|'||version from leave_requests where note='legacy'")
periods = must(db, f"select string_agg(entitlement_hours||':'||version, ',' order by employee_id, starts_on) from leave_periods where tenant_id='{t}'")
must(db, file=str(ROOT / MIG), one=True)

c.check("existing request keeps its hours, days, status and version", "", f"select hours||'|'||day_hours::text||'|'||status||'|'||version from leave_requests where note='legacy'", legacy)
c.check("existing request is a full-day request", "", "select first_part||last_part from leave_requests where note='legacy'", "fullfull")
c.check("existing leave periods and entitlements are untouched", "", f"select string_agg(entitlement_hours||':'||version, ',' order by employee_id, starts_on) from leave_periods where tenant_id='{t}'", periods)
c.check("existing booked days still block whole days", U["r"], f"select string_agg(day||':'||part||':'||coalesce(hours::text,'-'), ',' order by day) from availability_blocks('{t}','2027-02-01','2027-02-05')", "2027-02-01:full:-,2027-02-02:full:-")
c.check("applying the change twice is refused, not half-applied", "", f"\\i {ROOT / MIG}", "err:PREREQUISITE_CHANGED")

# ---- requesting: full, AM, PM ----
c.check("the old four-argument call still works", U["w"], f"select request_leave('{t}','2027-03-01','2027-03-02','old call')", "ok")
c.check("…and is two full days, 15 h", "", "select hours||first_part||last_part from leave_requests where note='old call'", "15.00fullfull")
c.check("a morning", U["w"], f"select request_leave('{t}','2027-03-03','2027-03-03','am3','am','am')", "ok")
c.check("…takes half that day's hours", "", "select hours||'|'||day_hours::text from leave_requests where note='am3'", '3.75|[{"date": "2027-03-03", "part": "am", "hours": 3.75}]')
c.check("the afternoon of the same day is allowed", U["w"], f"select request_leave('{t}','2027-03-03','2027-03-03','pm3','pm','pm')", "ok")
c.check("the same morning again is refused", U["w"], f"select request_leave('{t}','2027-03-03','2027-03-03','','am','am')", "err:LEAVE_OVERLAP")
c.check("a full day over two halves is refused", U["w"], f"select request_leave('{t}','2027-03-03','2027-03-03','')", "err:LEAVE_OVERLAP")
c.check("several days from an afternoon to a morning", U["w"], f"select request_leave('{t}','2027-03-04','2027-03-08','span','pm','am')", "ok")
c.check("…counts 3.75 + 7.5 + 3.75 and no weekend", "", "select hours||'|'||jsonb_array_length(day_hours) from leave_requests where note='span'", "15.00|3")
c.check("the free morning before the span", U["w"], f"select request_leave('{t}','2027-03-04','2027-03-04','am4','am','am')", "ok")
c.check("the taken afternoon is refused", U["w"], f"select request_leave('{t}','2027-03-04','2027-03-04','','pm','pm')", "err:LEAVE_OVERLAP")
c.check("a half day inside the span's full day is refused", U["w"], f"select request_leave('{t}','2027-03-05','2027-03-05','','am','am')", "err:LEAVE_OVERLAP")
c.check("the free afternoon after the span", U["w"], f"select request_leave('{t}','2027-03-08','2027-03-08','pm8','pm','pm')", "ok")
c.check("a range touching a taken half is refused", U["w"], f"select request_leave('{t}','2027-03-08','2027-03-09','','pm','full')", "err:LEAVE_OVERLAP")
for label, a in [("several days cannot start with a morning", "'2027-04-12','2027-04-13','','am','full'"), ("several days cannot end with an afternoon", "'2027-04-12','2027-04-13','','full','pm'"),
                 ("one day cannot be two different parts", "'2027-04-12','2027-04-12','','am','pm'"), ("an unknown part is refused", "'2027-04-12','2027-04-12','','noon','noon'")]:
    c.check(label, U["w"], f"select request_leave('{t}',{a})", "err:LEAVE_BAD_PART")
c.check("a half day on a Saturday is refused", U["w"], f"select request_leave('{t}','2027-04-10','2027-04-10','','am','am')", "err:LEAVE_PART_NOT_WORKING")
c.check("a half day on Good Friday is refused", U["w"], f"select request_leave('{t}','2027-03-26','2027-03-26','','pm','pm')", "err:LEAVE_PART_NOT_WORKING")
c.check("a half day on a substitute bank holiday is refused", U["w"], f"select request_leave('{t}','2027-12-27','2027-12-27','','am','am')", "err:LEAVE_PART_NOT_WORKING")
c.check("a range starting with an afternoon on a non-working day is refused", U["w"], f"select request_leave('{t}','2027-04-10','2027-04-13','','pm','full')", "err:LEAVE_PART_NOT_WORKING")

# ---- bank holidays never cost leave; weekends; boundaries; leap year ----
c.check("Thursday to Tuesday over Easter", U["w"], f"select request_leave('{t}','2027-03-25','2027-03-30','easter')", "ok")
c.check("…costs only Thursday and Tuesday", "", "select hours||'|'||(select string_agg(x->>'date', ',') from jsonb_array_elements(day_hours) x) from leave_requests where note='easter'", "15.00|2027-03-25,2027-03-30")
c.check("Christmas week 2027 with both substitute days", U["w"], f"select request_leave('{t}','2027-12-24','2027-12-31','xmas')", "ok")
c.check("…costs 24, 29, 30 and 31 December only", "", "select hours||'|'||(select string_agg(x->>'date', ',') from jsonb_array_elements(day_hours) x) from leave_requests where note='xmas'", "30.00|2027-12-24,2027-12-29,2027-12-30,2027-12-31")
c.check("a bank holiday alone has nothing to book", U["w"], f"select request_leave('{t}','2027-05-03','2027-05-03','')", "err:LEAVE_NO_WORKING_HOURS")
c.check("a request across two leave years is refused", U["w"], f"select request_leave('{t}','2027-12-31','2028-01-04','')", "err:LEAVE_OUTSIDE_PERIOD")
c.check("29 February 2028 is counted", U["w"], f"select request_leave('{t}','2028-02-28','2028-03-01','leap')", "ok")
c.check("…as three days", "", "select hours from leave_requests where note='leap'", "22.50")
c.check("the 2028 substitute New Year's Day costs nothing", U["w"], f"select request_leave('{t}','2028-01-03','2028-01-04','ny28','full','am')", "ok")
c.check("…only Tuesday morning", "", "select hours from leave_requests where note='ny28'", "3.75")
c.check("dates do not shift with the session's time zone", U["w"], f"set timezone='Pacific/Kiritimati'; select request_leave('{t}','2027-06-01','2027-06-01','tz','pm','pm')", "ok")
c.check("…the day is still 1 June", "", "select starts_on||'|'||(day_hours->0->>'date') from leave_requests where note='tz'", "2027-06-01|2027-06-01")

# ---- balances ----
c.check("balance: pending and booked hours add up", "", f"select sum(hours) from leave_requests where employee_id='{ew}' and status in ('pending','approved') and starts_on between '2027-01-01' and '2027-12-31'", "108.75")
c.check("part-timer: a morning of an 8 h day is 4 h", U["w2"], f"select request_leave('{t}','2027-03-01','2027-03-01','p-am','am','am')", "ok")
c.check("part-timer: the afternoon fits the 8 h allowance exactly", U["w2"], f"select request_leave('{t}','2027-03-01','2027-03-01','p-pm','pm','pm')", "ok")
c.check("part-timer: nothing more can be booked", U["w2"], f"select request_leave('{t}','2027-03-02','2027-03-02','','am','am')", "err:LEAVE_OVERBOOKED")
c.check("part-timer: withdrawing gives the half day back", U["w2"], "select withdraw_leave('%s','%s',%s)" % (t, *rid("note='p-pm'")), "ok")
c.check("…so another half day can be booked", U["w2"], f"select request_leave('{t}','2027-03-02','2027-03-02','p-am2','am','am')", "ok")
c.check("part-timer: a half day on a day they do not work is refused", U["w2"], f"select request_leave('{t}','2027-03-04','2027-03-04','','am','am')", "err:LEAVE_PART_NOT_WORKING")

# ---- permissions ----
c.check("a suspended member cannot request", U["s"], f"select request_leave('{t}','2027-03-01','2027-03-01','','am','am')", "err:NOT_AUTHORISED")
c.check("an invited member cannot request", U["i"], f"select request_leave('{t}','2027-03-01','2027-03-01','')", "err:NOT_AUTHORISED")
c.check("another business's owner cannot request here", U["o"], f"select request_leave('{t}','2027-03-01','2027-03-01','')", "err:NOT_AUTHORISED")
c.check("signed-out callers are refused", "anon", f"select request_leave('{t}','2027-03-01','2027-03-01','')", "err:permission denied")
c.check("requests cannot be written directly", U["w"], f"update leave_requests set first_part='full', last_part='full', hours=1 where employee_id='{ew}'", "err:permission denied")
c.check("the part helper is not callable", U["w"], "select leave_part_on('2027-01-01','2027-01-01','am','am','2027-01-01')", "err:permission denied")
c.check("the hours helper is not callable", U["u"], f"select employee_part_absent_hours('{t}','{ew}','2027-03-04')", "err:permission denied")
c.check("nobody decides their own half day", U["w"], decide("w", "note='am3'"), "err:NOT_AUTHORISED")
c.check("a planner cannot decide leave", U["r"], decide("r", "note='am3'"), "err:NOT_AUTHORISED")

# ---- approval, partial occupancy, planner ----
c.check("line manager approves the afternoon-to-morning span", U["m"], decide("m", "note='span'"), "ok")
c.check("owner approves the morning of 3 March", U["u"], decide("u", "note='am3'"), "ok")
c.check("a booked morning alone does not make the day absent", "", f"select employee_absent('{t}','{ew}','2027-03-03')||'|'||employee_part_absent_hours('{t}','{ew}','2027-03-03')", "false|3.75")
c.check("a pending afternoon does not block", U["r"], f"select part||':'||hours from availability_blocks('{t}','2027-03-03','2027-03-03')", "am:3.75")
c.check("owner approves the afternoon too", U["u"], decide("u", "note='pm3'"), "ok")
c.check("morning plus afternoon is a whole day away", "", f"select employee_absent('{t}','{ew}','2027-03-03')||'|'||employee_part_absent_hours('{t}','{ew}','2027-03-03')", "true|0")
c.check("planner sees it as one whole blocked day", U["r"], f"select part||':'||coalesce(hours::text,'-') from availability_blocks('{t}','2027-03-03','2027-03-03')", "full:-")
c.check("planner sees the span as half, whole, whole, whole, half", U["r"], f"select string_agg(part||':'||coalesce(hours::text,'-'), ',' order by day) from availability_blocks('{t}','2027-03-04','2027-03-08') where employee_id='{ew}'", "pm:3.75,full:-,full:-,full:-,am:3.75")
c.check("an employee sees only their own days", U["w2"], f"select count(*) from availability_blocks('{t}','2027-02-01','2027-03-31') where employee_id<>'{ew2}'", "0")
c.check("another business sees nothing", U["o"], f"select count(*) from availability_blocks('{t}','2027-02-01','2027-03-31')", "0")
c.check("signed-out callers cannot read availability", "anon", f"select count(*) from availability_blocks('{t}','2027-02-01','2027-03-31')", "err:permission denied")
c.check("new work fits the free half of a half day", U["u"], f"insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{PJ}','2027-03-04',3.75)", "ok")
c.check("more project work on that day is refused", U["u"], f"insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{PJ}','2027-03-04',0.25)", "err:PERSON_PART_UNAVAILABLE")
c.check("internal time on that day is refused too", U["r"], f"insert into internal_allocations(tenant_id,employee_id,activity,allocation_date,hours) values('{t}','{ew}','training','2027-03-04',0.25)", "err:PERSON_PART_UNAVAILABLE")
c.check("work on the whole day away is refused", U["u"], f"insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{PJ}','2027-03-05',1)", "err:PERSON_UNAVAILABLE")
c.check("work booked before the leave is kept", "", f"select hours from allocations where employee_id='{ew}' and allocation_date='2027-03-08'", "7.50")
c.check("…and can be reduced", U["u"], f"update allocations set hours=3 where employee_id='{ew}' and allocation_date='2027-03-08'", "ok")
c.check("…but not increased past the free half", U["u"], f"update allocations set hours=4 where employee_id='{ew}' and allocation_date='2027-03-08'", "err:PERSON_PART_UNAVAILABLE")
c.check("finance capacity leaves the other half available", "", f"select string_agg(available::text, ',' order by day) from finance_day_capacity('{t}','2027-03-03','2027-03-05') where employee_id='{ew}'", "0,3.75,0")

# ---- draft timesheet imports only bookings that fit the remaining half-day capacity ----
c.check("a remaining half-day booking is copied to a draft", U["w"], f"select open_timesheet('{t}','2027-03-01',true)", "ok")
c.check("only Thursday's valid half-day booking is copied", U["w"], f"select string_agg(l.work_date||':'||l.actual_hours, ',' order by l.work_date) from timesheet_lines l join timesheets ts on ts.id=l.timesheet_id where ts.tenant_id='{t}' and ts.week_start='2027-03-01'", "2027-03-04:3.75")
# The old Monday booking was 7.5 h before leave was approved. Restore it privileged for this isolated fixture: it must not be claimed as worked.
must(db, f"alter table allocations disable trigger allocations_guard; update allocations set hours=7.5 where tenant_id='{t}' and employee_id='{ew}' and allocation_date='2027-03-08'; alter table allocations enable trigger allocations_guard;")
c.check("the overbooked half-day is skipped when making a draft", U["w"], f"select open_timesheet('{t}','2027-03-08',true)", "ok")
c.check("no overbooked half-day hours become actuals", U["w"], f"select count(*) from timesheet_lines l join timesheets ts on ts.id=l.timesheet_id where ts.tenant_id='{t}' and ts.week_start='2027-03-08'", "0")
c.check("the skipped-unavailable count is recorded", "", f"select (ev.detail->>'skipped_unavailable') from timesheet_events ev join timesheets ts on ts.id=ev.timesheet_id where ts.tenant_id='{t}' and ts.week_start='2027-03-08' and ev.action='generated'", "1")
# ---- calendar privacy ----
cal = lambda who, day: f"select coalesce(string_agg((x->>'kind')||':'||(x->>'part'), ',' order by x->>'kind', x->>'part'), 'none') from jsonb_array_elements(absence_calendar('{t}','{day}','{day}')->'days') x where x->>'employee_id'='{ew}'"
c.check("owner sees booked leave with its part", U["u"], cal("u", "2027-03-04"), "leave:pm,pending:am")
c.check("line manager sees only 'unavailable' and no pending half", U["m"], cal("m", "2027-03-04"), "unavailable:pm")
c.check("a colleague sees nothing of it", U["w2"], cal("w2", "2027-03-04"), "none")
c.check("the approver's inbox carries each day's part", U["u"], f"select string_agg(distinct x->>'part', ',') from jsonb_array_elements(approval_inbox('{t}')->'leave') r, jsonb_array_elements(r->'day_hours') x where r->>'note'='am4'", "am")

# ---- declining and cancelling free the slot ----
c.check("owner declines the morning of 4 March", U["u"], decide("u", "note='am4'", False, "no cover"), "ok")
c.check("the declined morning can be requested again", U["w"], f"select request_leave('{t}','2027-03-04','2027-03-04','am4b','am','am')", "ok")
i, v = rid("note='span'")
c.check("only an Owner/Admin cancels booked leave", U["m"], f"select cancel_leave('{t}','{i}','x',{v})", "err:NOT_AUTHORISED")
c.check("owner cancels the span", U["u"], f"select cancel_leave('{t}','{i}','changed plans',{v})", "ok")
c.check("the cancelled half and whole days are free again", U["r"], f"select count(*) from availability_blocks('{t}','2027-03-04','2027-03-08') where employee_id='{ew}'", "0")
c.check("…so work can be planned on them", U["u"], f"insert into allocations(tenant_id,employee_id,project_id,allocation_date,hours) values('{t}','{ew}','{PJ}','2027-03-05',7.5)", "ok")
c.check("…and the hours return to the balance", "", f"select sum(hours) from leave_requests where employee_id='{ew}' and status in ('pending','approved') and starts_on between '2027-01-01' and '2027-12-31'", "93.75")

# ---- policy ----
c.check("without a saved policy the standard one is reported", U["w"], f"select leave_policy('{t}')::text", '{"saved": false, "version": 0, "half_days": true, "full_time_days": 25, "year_start_month": 1}')
for who in ["w", "r", "m", "o", "s"]:
    c.check(f"{who} cannot change the policy", U[who], f"select set_leave_policy('{t}',30,1,true,0)", "err:NOT_AUTHORISED")
c.check("the policy table cannot be written directly", U["u"], f"insert into tenant_leave_policies(tenant_id) values('{t}')", "err:permission denied")
for bad in ["25.3,1,true", "61,1,true", "-1,1,true", "25,13,true", "25,0,true", "null,1,true", "25,1,null"]:
    c.check(f"policy {bad} is refused", U["u"], f"select set_leave_policy('{t}',{bad},0)", "err:LEAVE_POLICY_INVALID")
c.check("owner saves 26.5 days from April with half days off", U["u"], f"select set_leave_policy('{t}',26.5,4,false,0)", "1")
c.check("a stale save is refused", U["a2"], f"select set_leave_policy('{t}',25,1,true,0)", "err:STALE_RECORD")
c.check("everyone in the business reads the saved policy", U["w"], f"select (leave_policy('{t}')->>'full_time_days')||'|'||(leave_policy('{t}')->>'year_start_month')||'|'||(leave_policy('{t}')->>'half_days')", "26.5|4|false")
c.check("the other business still has the standard policy", U["o"], f"select (leave_policy('{T2}')->>'full_time_days')||(leave_policy('{T2}')->>'saved')", "25false")
c.check("a member cannot read another business's policy", U["w"], f"select leave_policy('{T2}')", "err:NOT_AUTHORISED")
c.check("the change is in the audit trail", "", f"select count(*) from audit_log where tenant_id='{t}' and record_table='tenant_leave_policies'", "1")
c.check("changing the policy touched no leave period", "", f"select string_agg(entitlement_hours||':'||version, ',' order by employee_id, starts_on) from leave_periods where tenant_id='{t}'", periods)
c.check("with half days off a half day is refused", U["w"], f"select request_leave('{t}','2027-07-01','2027-07-01','','am','am')", "err:LEAVE_HALF_DAYS_OFF")
c.check("…a full day is still fine", U["w"], f"select request_leave('{t}','2027-07-01','2027-07-01','full-ok')", "ok")
c.check("half days already booked are kept", "", "select status from leave_requests where note='am3'", "approved")
c.check("owner turns half days back on", U["u"], f"select set_leave_policy('{t}',25,1,true,1)", "2")

# ---- explicit allowance for one person ----
for who in ["w", "r", "m", "o"]:
    c.check(f"{who} cannot set an allowance", U[who], f"select set_leave_allowance('{t}','{ew2}',15,'contract',0)", "err:NOT_AUTHORISED")
c.check("an allowance needs a note", U["u"], f"select set_leave_allowance('{t}','{ew2}',15,' ',0)", "err:LEAVE_ALLOWANCE_INVALID")
c.check("an allowance for someone in another business is refused", U["u"], f"select set_leave_allowance('{t}','{E['eo']}',15,'x',0)", "err:HR_NOT_FOUND")
c.check("owner sets 15 days for the part-timer", U["u"], f"select set_leave_allowance('{t}','{ew2}',15,'Contract dated 01/02/2027',0)", "1")
c.check("the person reads their own allowance", U["w2"], "select annual_days from employee_leave_allowances", "15.0")
for who in ["w", "r", "m", "o"]:
    c.check(f"{who} cannot read it", U[who], "select count(*) from employee_leave_allowances", "0")
c.check("it cannot be written directly", U["u"], f"update employee_leave_allowances set annual_days=40 where employee_id='{ew2}'", "err:permission denied")
c.check("setting an allowance changes no leave period", "", f"select string_agg(entitlement_hours||':'||version, ',' order by employee_id, starts_on) from leave_periods where tenant_id='{t}'", periods)
c.check("allowances never reach the audit trail", "", "select count(*) from audit_log where record_table='employee_leave_allowances'", "0")
c.check("owner removes it", U["u"], f"select set_leave_allowance('{t}','{ew2}',null,null,1)", "0")
c.check("…and it is gone", "", "select count(*) from employee_leave_allowances", "0")

# ---- two requests at the same moment ----
def race(first, second, note):
    out = {}
    slow = f"begin; select request_leave('{t}','2027-09-0{note}','2027-09-0{note}','race{note}a',{first}); select pg_sleep(1.2); commit;"
    a = threading.Thread(target=lambda: out.__setitem__("a", c.run(U["w"], slow)))
    b = threading.Thread(target=lambda: out.__setitem__("b", c.run(U["w"], f"select request_leave('{t}','2027-09-0{note}','2027-09-0{note}','race{note}b',{second})")))
    a.start(); time.sleep(0.4); b.start(); a.join(); b.join(); return out
r1 = race("'am','am'", "'am','am'", 1)
c.check("same morning at the same moment: the first is saved", "", "select count(*) from leave_requests where note like 'race1%'", "1")
if not r1["b"].startswith("err:") or "LEAVE_OVERLAP" not in r1["b"]: c.failed.append(f"same morning at the same moment: second should be LEAVE_OVERLAP, got {r1['b'][:200]}")
else: c.passed += 1
r2 = race("'am','am'", "'pm','pm'", 2)
c.check("morning and afternoon at the same moment: both are saved", "", "select count(*)||'|'||sum(hours) from leave_requests where note like 'race2%'", "2|7.50")
r3 = race("'full','full'", "'pm','pm'", 3)
c.check("full day and afternoon at the same moment: only one is saved", "", "select count(*) from leave_requests where note like 'race3%'", "1")

# ---- unknown bank holiday coverage fails closed, never guessed ----
must(db, f"update tenant_calendar_settings set holidays_to='2026-12-28' where tenant_id='{t}'")
c.check("missing-year requests are refused without charging leave", U["w"], f"select request_leave('{t}','2027-10-04','2027-10-04','')", "err:LEAVE_HOLIDAY_COVERAGE")
must(db, f"update tenant_calendar_settings set holiday_region='scotland',holidays_to='2029-12-26' where tenant_id='{t}'")
c.check("wrong-region requests are refused", U["w"], f"select request_leave('{t}','2027-10-04','2027-10-04','')", "err:LEAVE_HOLIDAY_COVERAGE")
must(db, f"update tenant_calendar_settings set holiday_region='england-and-wales' where tenant_id='{t}'")
# ---- undo ----
c.check("the undo script stops while half days are booked", "", f"\\i {ROOT / BACK}", "err:ROLLBACK_BLOCKED")
must(db, "update leave_requests set status='cancelled' where status in ('pending','approved') and (first_part<>'full' or last_part<>'full')")
must(db, file=str(ROOT / BACK), one=True)
c.check("after the undo the seven functions are exactly as before", "", FINGERPRINTS, before)
c.check("…the old call works again", U["w"], f"select request_leave('{t}','2027-10-04','2027-10-04','after undo')", "ok")
c.check("…and the new tables and columns are gone", "", "select count(*) from information_schema.columns where table_schema='public' and (table_name in ('tenant_leave_policies','employee_leave_allowances') or column_name in ('first_part','last_part'))", "0")
c.done("leave policy and half days")
