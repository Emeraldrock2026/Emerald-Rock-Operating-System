"""Editable crib cards, River's Library scope and a dump-and-restore of the Library, checked in private local PostgreSQL only.
Made-up businesses and people; nothing reaches the app's database and no AI provider is called.
Run: python3 tests/db/local/library_guidance.py
"""
import json, pathlib, subprocess, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ENV, HOME, PORT, ROOT, _bin, fresh, must

LIB = sorted((ROOT / "drizzle/migrations").glob("*_library_*.sql"))
applied = [f for f in LIB if "library_guidance_river" in f.name]
MIG = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")) if int(f.name[:4]) > 115 and f not in applied]
FEATURE = str(applied[0].relative_to(ROOT)) if applied else "docs/library/proposed/library_guidance_river.sql"
T, T2 = "00000000-0000-0000-0000-00000000c101", "00000000-0000-0000-0000-00000000c102"
KEYS = ["owner", "admin2", "mgr", "emp", "emp2", "susp", "other"]
U = {k: f"10000000-0000-0000-0000-00000000c1{n:02d}" for n, k in enumerate(KEYS, 1)}
ROLE = {"owner": "owner_admin", "admin2": "owner_admin", "mgr": "resource_manager"}
db = fresh("erc_guidance", *MIG)
must(db, f"""
insert into storage.buckets(id,name) values('library-files','library-files') on conflict do nothing;
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-guide.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','ZZ Guide Ltd','ZZ Guide','ZZG',true),('{T2}','QQ Else Ltd','QQ Else','QQE',true);
update tenant_modules set enabled=true where tenant_id in('{T}','{T2}') and module_id='clients_projects';
insert into tenant_memberships(tenant_id,user_id,email,role,status) values
 {",".join(f"('{T}','{U[k]}','{k}@zz-guide.test','{ROLE.get(k, 'employee')}','{'suspended' if k == 'susp' else 'active'}')" for k in KEYS if k != "other")},
 ('{T2}','{U["other"]}','other@zz-guide.test','owner_admin','active');
insert into employees(tenant_id,full_name,user_id) values {",".join(f"('{T}','Zz {k}','{U[k]}')" for k in KEYS if k != "other")};
update tenants set owner_user_id='{U["owner"]}' where id='{T}'; update tenants set owner_user_id='{U["other"]}' where id='{T2}';
""")
c = Checks(db); t = T
q = lambda sql: must(db, sql)
gate_before = c.run(U["owner"], f"select river_access('{t}')::text") + c.run(U["emp"], f"select river_access('{t}')::text")
must(db, file=str(ROOT / FEATURE), one=True)
c.run(U["owner"], f"select library_overview('{t}')"); c.run(U["other"], f"select library_overview('{T2}')")
typ = lambda code: q(f"select id from library_types where tenant_id='{t}' and code='{code}'")
work = lambda d: q(f"select id||'|'||version from library_revisions where document_id='{d}' and status in ('draft','review','approval','approved')").split("|")
dver = lambda d: q(f"select version from library_documents where id='{d}'")
sec = lambda *pairs: "'" + json.dumps([{"heading": h, "hint": "", "body": b} for h, b in pairs]).replace("'", "''") + "'::jsonb"
def create(title, cls, content, code="OP"):
    return json.loads(c.run(U["mgr"], f"select library_create('{t}','{typ(code)}','{title}','{cls}',{content},null)"))["id"]
def publish(d, content, title):
    r, v = work(d); c.run(U["mgr"], f"select library_save_draft('{t}','{r}',{v},'{title}',{content},'Issue')")
    c.run(U["mgr"], f"""select library_assign('{t}','{d}',{dver(d)},'{json.dumps({"reviewer_id": U["admin2"], "approver_id": U["owner"]})}'::jsonb)""")
    for who, step in [("mgr", "submit"), ("admin2", "review_ok"), ("owner", "approve"), ("owner", "publish")]:
        r, v = work(d); c.run(U[who], f"select library_transition('{t}','{r}',{v},'{step}','')")
    return q(f"select coalesce((select r.status||'|'||r.rev_no from library_documents d join library_revisions r on r.id=d.current_revision_id where d.id='{d}'),'none')")

S_INT = sec(("Purpose", "How mileage zebracode claims are made."), ("Rules", "Receipts are kept for every expense."))
INT = create("ZZ Expenses Procedure", "internal", S_INT)
CONF = create("ZZ Confidential Pricing Note", "confidential", sec(("Purpose", "Margins quaggaword for managers.")))
REST = create("ZZ Restricted Board Note", "restricted", sec(("Purpose", "Board okapiword only.")))
DRAFT = create("ZZ Draft Only", "internal", sec(("Purpose", "Unreleased narwhalword text.")))
GONE = create("ZZ Withdrawn Procedure", "internal", sec(("Purpose", "Old dodoword process.")))
c.check("internal document published at revision 1", "", f"select '{publish(INT, S_INT, 'ZZ Expenses Procedure')}'", "published|1")
publish(CONF, sec(("Purpose", "Margins quaggaword for managers.")), "ZZ Confidential Pricing Note")
publish(REST, sec(("Purpose", "Board okapiword only.")), "ZZ Restricted Board Note")
publish(GONE, sec(("Purpose", "Old dodoword process.")), "ZZ Withdrawn Procedure")
must(db, f"insert into library_access(tenant_id,document_id,role) values('{t}','{CONF}','resource_manager'); insert into library_access(tenant_id,document_id,user_id) values('{t}','{REST}','{U['emp2']}')")
c.run(U["mgr"], f"select library_document_action('{t}','{GONE}',{dver(GONE)},'withdraw','No longer used')")
# A second revision of the internal document: revision 1 (zebracode) is superseded by revision 2 (ibexcode).
c.run(U["mgr"], f"select library_document_action('{t}','{INT}',{dver(INT)},'new_revision','')")
S_INT2 = sec(("Purpose", "How mileage ibexcode claims are made."), ("Rules", "Receipts are kept for every expense."))
c.check("internal document now at revision 2", "", f"select '{publish(INT, S_INT2, 'ZZ Expenses Procedure')}'", "published|2")

# ---- crib cards ----
card = lambda docs=(), title="ZZ Expenses", how=("Add the receipt.",), rules=("Claims need a receipt.",): "'" + json.dumps({"title": title, "how": list(how), "rules": list(rules), "documents": list(docs)}) + "'::jsonb"
for tbl in ["crib_cards", "river_library_access"]:
    c.check(f"{tbl}: no direct read", U["owner"], f"select count(*) from {tbl}", "err:permission denied")
    c.check(f"{tbl}: no direct write", U["owner"], f"delete from {tbl}", "err:permission denied")
c.check("new tables carry row security", "", "select count(*) from pg_class where relname in ('crib_cards','river_library_access') and relrowsecurity", "2")
c.check("signed-out visitors can run none of the new functions", "", "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'crib\\_%' or p.proname like 'river\\_library\\_%' or p.proname='river_set_library') and has_function_privilege('anon', p.oid, 'execute')", "0")
c.check("internal helpers are not callable by signed-in people", U["emp"], f"select river_library_on('{t}')", "err:permission denied")
c.check("no cards until one is edited", U["emp"], f"select crib_cards('{t}')->'cards'", "[]")
c.check("signed-out refused", "anon", f"select crib_cards('{t}')", "err:permission denied")
c.check("suspended member refused", U["susp"], f"select crib_cards('{t}')", "err:NOT_AUTHORISED")
c.check("another business's owner refused", U["other"], f"select crib_cards('{t}')", "err:NOT_AUTHORISED")
for who in ["mgr", "emp", "other", "susp"]:
    c.check(f"{who} cannot edit a card", U[who], f"select crib_card_save('{t}','expenses',{card()},0)", "err:NOT_AUTHORISED")
    c.check(f"{who} cannot reset a card", U[who], f"select crib_card_reset('{t}','expenses')", "err:NOT_AUTHORISED")
c.check("bad key refused", U["owner"], f"select crib_card_save('{t}','Bad Key',{card()},0)", "err:CRIB_INVALID")
c.check("empty how-to refused", U["owner"], f"select crib_card_save('{t}','expenses',{card(how=())},0)", "err:CRIB_INVALID")
c.check("over-long line refused", U["owner"], f"select crib_card_save('{t}','expenses',{card(rules=('x' * 301,))},0)", "err:CRIB_INVALID")
c.check("extra fields refused", U["owner"], f"""select crib_card_save('{t}','expenses','{{"title":"ZZ","how":["a"],"rules":[],"documents":[],"html":"x"}}'::jsonb,0)""", "err:CRIB_INVALID")
c.check("a made-up document refused", U["owner"], f"select crib_card_save('{t}','expenses',{card(docs=['00000000-0000-0000-0000-00000000dead'])},0)", "err:CRIB_INVALID")
c.check("another business's owner cannot link this business's document into their own card", U["other"], f"select crib_card_save('{T2}','expenses',{card(docs=[INT])},0)", "err:CRIB_INVALID")
c.check("owner saves a card linking five documents", U["owner"], f"select crib_card_save('{t}','expenses',{card(docs=[INT, CONF, REST, DRAFT, GONE])},0)->>'version'", "1")
c.check("a stale save is refused", U["owner"], f"select crib_card_save('{t}','expenses',{card()},0)", "err:STALE_RECORD")
docs = lambda who: c.run(U[who], f"select coalesce(string_agg((d->>'reference')||' r'||(d->>'rev_no'), ',' order by d->>'reference'),'') from jsonb_array_elements(crib_cards('{t}')->'cards'->0->'documents') d")
refs = {k: q(f"select reference from library_documents where id='{v}'") for k, v in {"INT": INT, "CONF": CONF, "REST": REST}.items()}
c.check("employee sees only the internal document, at its current revision", "", f"select '{docs('emp')}'", f"{refs['INT']} r2")
c.check("named employee also sees the restricted one", "", f"select '{docs('emp2')}'", f"{refs['INT']} r2,{refs['REST']} r1")
c.check("manager sees internal and confidential (author sees own), never the draft or the withdrawn one", "", f"select '{docs('mgr')}'", ",".join(sorted([f"{refs['INT']} r2", f"{refs['CONF']} r1", f"{refs['REST']} r1"])))
c.check("the card text for staff carries no hidden titles or ids", U["emp"], f"select crib_cards('{t}')::text ~ 'Confidential|Restricted|Draft Only|Withdrawn|{CONF}|{REST}|{DRAFT}|{GONE}'", "f")
c.check("staff do not get the raw selection; Owner/Admins do", "", f"""select '{c.run(U["emp"], f"select coalesce(crib_cards('{t}')->'cards'->0->>'selected','none')")}|{c.run(U["admin2"], f"select jsonb_array_length(crib_cards('{t}')->'cards'->0->'selected')")}'""", "none|5")
c.check("the change is in the audit log", "", f"select count(*) from audit_log where tenant_id='{t}' and record_table='crib_cards' and action='insert'", "1")
c.check("the other business has no cards", U["other"], f"select crib_cards('{T2}')->'cards'", "[]")
c.check("second admin edits with the current version", U["admin2"], f"select crib_card_save('{t}','expenses',{card(docs=[INT], title='ZZ Expenses Two')},1)->>'version'", "2")
c.check("reset removes the business's wording", U["owner"], f"select crib_card_reset('{t}','expenses')", "ok")
c.check("after reset there is no card and the reset is audited", "", f"select (select count(*) from crib_cards where tenant_id='{t}')||'|'||(select count(*) from audit_log where tenant_id='{t}' and record_table='crib_cards' and action='delete')", "0|1")
c.check("no Library document was touched by card edits", "", f"select count(*) from library_events where tenant_id='{t}' and action ilike '%crib%'", "0")

# ---- River's Library scope: off for everyone, the owner included ----
gate_after = c.run(U["owner"], f"select river_access('{t}')::text") + c.run(U["emp"], f"select river_access('{t}')::text")
c.check("existing River access is unchanged by the migration", "", f"select {json.dumps(gate_before == gate_after).lower()}", "t")
find = lambda who, words, tenant=T: c.run(U[who], f"select coalesce(string_agg((x->>'reference')||' r'||(x->>'rev_no')||' s'||(x->>'section'), ',' order by x->>'reference', x->>'section'),'none') from jsonb_array_elements(river_library_search('{tenant}','{words}')) x")
for who in ["owner", "admin2", "mgr", "emp", "other", "susp"]:
    c.check(f"{who}: Library search refused while the scope is off", U[who], f"select river_library_search('{t}','mileage')", "err:NOT_AUTHORISED")
    c.check(f"{who}: recheck returns nothing while the scope is off", U[who], f"select river_library_current('{t}',array['{INT}']::uuid[])", "[]")
for who in ["admin2", "mgr", "emp", "other"]:
    c.check(f"{who} cannot switch the Library scope on", U[who], f"select river_set_library('{t}','{U[who]}',true)", "err:NOT_AUTHORISED")
    c.check(f"{who} cannot list who has it", U[who], f"select river_library_people('{t}')", "err:NOT_AUTHORISED")
c.check("owner cannot switch it on for another business's person", U["owner"], f"select river_set_library('{t}','{U['other']}',true)", "err:RIVER_TARGET")
c.check("owner cannot switch it on for a suspended person", U["owner"], f"select river_set_library('{t}','{U['susp']}',true)", "err:RIVER_TARGET")
c.check("another business's owner cannot switch it on here", U["other"], f"select river_set_library('{t}','{U['emp']}',true)", "err:NOT_AUTHORISED")
for who in ["owner", "mgr", "emp", "emp2"]: c.check(f"owner switches it on for {who}", U["owner"], f"select river_set_library('{t}','{U[who]}',true)", "ok")
c.check("owner now has three scopes", U["owner"], f"select river_access('{t}')->'scopes'", '["projects", "integrity", "library"]')
c.check("employee has the Library scope only, and nothing else", U["emp"], f"select (river_access('{t}')->>'allowed')||'|'||(river_access('{t}')->'scopes')::text", 'true|["library"]')
c.check("second admin still has no River access", U["admin2"], f"select river_access('{t}')->>'allowed'", "false")
c.check("the switch is in River's control audit", "", f"select count(*) from river_control_events where tenant_id='{t}' and action='grant'", "4")
c.check("owner lists four people", U["owner"], f"select jsonb_array_length(river_library_people('{t}'))", "4")
c.check("employee finds the current revision's section", "", f"select '{find('emp', 'ibexcode mileage')}'", f"{refs['INT']} r2 s1")
c.check("the superseded revision's wording is not found", "", f"select '{find('emp', 'zebracode')}'", "none")
c.check("a draft is not found, even by its author", "", f"select '{find('mgr', 'narwhalword')}'", "none")
c.check("a withdrawn document is not found, even by its owner", "", f"select '{find('mgr', 'dodoword')}|{find('owner', 'dodoword')}'", "none|none")
c.check("employee cannot find confidential or restricted text", "", f"select '{find('emp', 'quaggaword okapiword')}'", "none")
c.check("manager finds the confidential one, flagged as never for an AI provider", U["mgr"], f"select (x->>'reference')||'|'||(x->>'external_ok') from jsonb_array_elements(river_library_search('{t}','quaggaword')) x", f"{refs['CONF']}|false")
c.check("named employee finds the restricted one", "", f"select '{find('emp2', 'okapiword')}'", f"{refs['REST']} r1 s1")
c.check("internal results may go to an approved provider", U["emp"], f"select x->>'external_ok' from jsonb_array_elements(river_library_search('{t}','ibexcode')) x", "true")
c.check("only short common words: nothing returned", U["emp"], f"select river_library_search('{t}','what is the')", "[]")
c.check("search text cannot inject SQL", U["emp"], f"""select river_library_search('{t}','ibexcode''); drop table crib_cards; --')::text like '%ibexcode%'""", "t")
c.check("at most five extracts, each bounded", U["owner"], f"select count(*) <= 5 and coalesce(max(length(x->>'extract')),0) <= 700 from jsonb_array_elements(river_library_search('{t}','purpose rules receipts mileage margins board')) x", "t")
c.check("the other business cannot search here", U["other"], f"select river_library_search('{t}','ibexcode')", "err:NOT_AUTHORISED")
c.run(U["other"], f"select river_set_library('{T2}','{U['other']}',true)")
c.check("the other business's owner, with the scope on there, finds none of these", "", f"select '{find('other', 'ibexcode mileage purpose', T2)}'", "none")
c.check("recheck: employee still has the internal document at revision 2 and nothing else", U["emp"], f"select river_library_current('{t}',array['{INT}','{CONF}','{REST}','{DRAFT}','{GONE}']::uuid[])::text", f'[{{"doc": "{INT}", "rev_no": 2}}]')
# Assist: only people who may edit an open draft
c.check("author may ask for wording on their draft", U["mgr"], f"select river_library_draft('{t}','{DRAFT}')->>'external_ok'", "true")
c.check("employee may not", U["emp"], f"select river_library_draft('{t}','{DRAFT}')", "err:NOT_AUTHORISED")
c.check("no draft open: refused", U["mgr"], f"select river_library_draft('{t}','{CONF}')", "err:NOT_AUTHORISED")
c.run(U["mgr"], f"select library_document_action('{t}','{CONF}',{dver(CONF)},'new_revision','')")
c.check("a confidential draft's text may never go to a provider", U["mgr"], f"select river_library_draft('{t}','{CONF}')->>'external_ok'", "false")
c.check("second admin without the scope is refused", U["admin2"], f"select river_library_draft('{t}','{DRAFT}')", "err:NOT_AUTHORISED")
c.check("another business refused", U["other"], f"select river_library_draft('{T2}','{DRAFT}')", "err:NOT_AUTHORISED")
# ---- revocation ----
c.run(U["mgr"], f"select library_document_action('{t}','{INT}',{dver(INT)},'withdraw','Replaced')")
c.check("withdrawn mid-conversation: recheck clears it and search stops finding it", U["emp"], f"select river_library_current('{t}',array['{INT}']::uuid[])::text||'|'||river_library_search('{t}','ibexcode')::text", "[]|[]")
c.check("owner switches the employee off", U["owner"], f"select river_set_library('{t}','{U['emp']}',false)", "ok")
c.check("employee: search refused, recheck empty, no River access left", U["emp"], f"select river_library_current('{t}',array['{REST}']::uuid[])::text||'|'||(river_access('{t}')->>'allowed')", "[]|false")
c.check("employee search refused after revocation", U["emp"], f"select river_library_search('{t}','okapiword')", "err:NOT_AUTHORISED")
c.run(U["owner"], f"select river_set_settings('{t}',true,null,null,null,null,0)")
c.check("emergency stop: the owner's Library search is refused", U["owner"], f"select river_library_search('{t}','okapiword')", "err:NOT_AUTHORISED")
c.check("emergency stop: recheck is empty and Assist refused", U["mgr"], f"select river_library_current('{t}',array['{REST}']::uuid[])::text", "[]")
c.check("emergency stop: Assist refused", U["mgr"], f"select river_library_draft('{t}','{DRAFT}')", "err:NOT_AUTHORISED")
c.check("River wrote nothing to the Library", "", f"select count(*) from library_events where tenant_id='{t}' and (action ilike '%river%' or actor_id is null)", "0")

# ---- backup and restore: a logical dump of this database, restored into a new one ----
run = lambda *a, **k: subprocess.run(list(a), capture_output=True, text=True, env=ENV, **k)
conn = ["-h", str(HOME / "run"), "-p", PORT, "-U", "postgres"]
dump = run(f"{_bin()}/pg_dump", *conn, "-d", db, "-Fc", "-f", "/tmp/pgt/guidance.dump")
must("postgres", "drop database if exists erc_guidance_restored with (force)"); must("postgres", "create database erc_guidance_restored")
rest = run(f"{_bin()}/pg_restore", *conn, "-d", "erc_guidance_restored", "--exit-on-error", "/tmp/pgt/guidance.dump")
c.check("dump and restore complete without error", "", f"select '{dump.returncode}|{rest.returncode}'", "0|0")
COUNT = "select " + "||'|'||".join(f"(select count(*)||':'||coalesce(md5(string_agg(x::text, ',' order by x::text)),'') from {tb} x)" for tb in
    ["library_documents", "library_revisions", "library_events", "library_access", "library_types", "library_settings", "crib_cards", "river_library_access"])
c.check("every Library row and its content is identical after restore", "", f"select '{must('erc_guidance_restored', COUNT)}'", must(db, COUNT))
r2 = Checks("erc_guidance_restored")
r2.check("restored: released revisions still cannot be changed", "", f"update library_revisions set title='ZZ changed' where document_id='{REST}' and status='published'", "err:LIBRARY_")
r2.check("restored: the audit trail still cannot be changed", "", "delete from library_events", "err:LIBRARY_AUDIT_LOCKED")
r2.check("restored: tables are still function-only", U["owner"], "select count(*) from library_documents", "err:permission denied")
r2.check("restored: access rules still apply", U["emp2"], f"select count(*) from jsonb_array_elements(library_overview('{t}')->'documents') d where d->>'id' in ('{REST}','{CONF}','{DRAFT}')", "1")
c.passed += r2.passed; c.failed += r2.failed
c.done("library_guidance")
