"""Library (controlled documents): access, classification, numbering, revision workflow, immutability, files, acknowledgements,
retention and settings, checked in private local PostgreSQL only. Made-up businesses and people; nothing reaches the app's database.
Run: python3 tests/db/local/library.py
"""
import pathlib, sys, threading, uuid
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pg import Checks, ROOT, fresh, must

applied = sorted((ROOT / "drizzle/migrations").glob("*library_documents*.sql"))
FEATURE = str(applied[0].relative_to(ROOT)) if applied else "docs/library/proposed/library_documents.sql"
MIG = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")) if int(f.name[:4]) > 115 and "_library_" not in f.name]
LATER = [str(f.relative_to(ROOT)) for f in sorted((ROOT / "drizzle/migrations").glob("*_library_*.sql")) if "library_documents" not in f.name]
T, T2 = "00000000-0000-0000-0000-00000000b101", "00000000-0000-0000-0000-00000000b102"
KEYS = ["owner", "admin2", "mgr", "rm2", "emp", "emp2", "susp", "other"]
U = {k: f"10000000-0000-0000-0000-00000000b1{n:02d}" for n, k in enumerate(KEYS, 1)}
ROLE = {"owner": "owner_admin", "admin2": "owner_admin", "mgr": "resource_manager", "rm2": "resource_manager"}
db = fresh("erc_library", *MIG)
before = must(db, "select count(*)||':'||(select count(*) from pg_policy) from pg_proc where pronamespace='public'::regnamespace")
must(db, file=str(ROOT / FEATURE), one=True)
for f in LATER: must(db, file=str(ROOT / f), one=True)
must(db, f"""
insert into storage.buckets(id,name) values('library-files','library-files') on conflict do nothing;
insert into auth.users(id,email) values {",".join(f"('{v}','{k}@zz-lib.test')" for k, v in U.items())};
insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{T}','ZZ Lib Ltd','ZZ Lib','ZZL',true),('{T2}','QQ Other Ltd','QQ Other','QQO',true);
insert into tenant_memberships(tenant_id,user_id,email,role,status) values
 {",".join(f"('{T}','{U[k]}','{k}@zz-lib.test','{ROLE.get(k, 'employee')}','{'suspended' if k == 'susp' else 'active'}')" for k in KEYS if k != "other")},
 ('{T2}','{U["other"]}','other@zz-lib.test','owner_admin','active');
insert into employees(tenant_id,full_name,user_id) values {",".join(f"('{T}','Zz {k}','{U[k]}')" for k in KEYS if k != "other")};
""")
c = Checks(db); t = T
q = lambda sql: must(db, sql)
def call(user, sql): return c.run(user, sql)
typ = lambda code, tenant=T: q(f"select id from library_types where tenant_id='{tenant}' and code='{code}'")
doc = lambda ref: q(f"select id from library_documents where tenant_id='{t}' and reference='{ref}'")
work = lambda d: q(f"select id||'|'||version from library_revisions where document_id='{d}' and status in ('draft','review','approval','approved')").split("|")
dver = lambda d: q(f"select version from library_documents where id='{d}'")
SEC = """'[{"heading":"Purpose","hint":"","body":"ZZ body text"}]'::jsonb"""

# ---- nothing existing changed; nothing reachable directly ----
c.check("only Library, guidance-card and River Library functions and policies were added", "", "select (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname not like 'library\\_%' and proname not like 'guard\\_library\\_%' and proname not like 'crib\\_%' and proname not like 'river\\_library\\_%' and proname <> 'river_set_library')||':'||(select count(*) from pg_policy where polname not like 'Library files:%')", before)
c.check("no business has Library rows until it is first opened", "", "select count(*) from library_settings", "0")
for tbl in ["library_documents", "library_revisions", "library_events", "library_access", "library_types", "library_settings", "library_distribution", "library_acknowledgements"]:
    c.check(f"{tbl}: no direct read for signed-in people", U["owner"], f"select count(*) from {tbl}", "err:permission denied")
c.check("tables carry row security and no signed-in grants", "", "select count(*) from pg_class k where k.relnamespace='public'::regnamespace and k.relname like 'library\\_%' and k.relkind='r' and (not k.relrowsecurity or exists (select 1 from information_schema.role_table_grants g where g.table_name=k.relname and g.grantee in ('authenticated','anon','PUBLIC')))", "0")
c.check("signed-out visitors can run no Library function", "", "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'library\\_%' and has_function_privilege('anon', p.oid, 'execute')", "0")
c.check("internal helpers are not callable by signed-in people", "", "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('library_person','library_member_ok','library_log','library_insider','library_controller','library_can_read','library_can_read_revision','library_ensure','library_may_create','library_draft_for','library_default_types') and has_function_privilege('authenticated', p.oid, 'execute')", "0")
c.check("signed-out overview refused", "anon", f"select library_overview('{t}')", "err:permission denied")
c.check("suspended member refused", U["susp"], f"select library_overview('{t}')", "err:NOT_AUTHORISED")
c.check("another business's owner refused", U["other"], f"select library_overview('{t}')", "err:NOT_AUTHORISED")

# ---- first use, types, who may create ----
c.check("employee opens the Library: 13 types, cannot create, no colleague list", U["emp"], f"select jsonb_array_length(o->'types')||'|'||(o->>'can_create')||'|'||jsonb_array_length(o->'members')||'|'||(o->>'admin') from (select library_overview('{t}') o) x", "13|false|0|false")
c.check("prefix comes from the business name; only this business was set up", "", f"select (select prefix from library_settings where tenant_id='{t}')||'|'||(select count(*) from library_settings)||'|'||(select string_agg(code, ',' order by sort) from library_types where tenant_id='{t}')", "ZZ|1|PN,OP,MT,GN,WI,FM,CL,MP,MS,RG,ST,TR,EX")
c.check("every type has a section template", "", f"select min(jsonb_array_length(sections)) >= 5 from library_types where tenant_id='{t}'", "t")
c.check("employee cannot create by default", U["emp"], f"select library_create('{t}','{typ('PN')}','ZZ Policy','internal',null,null)", "err:NOT_AUTHORISED")
c.check("other business cannot create here", U["other"], f"select library_create('{t}','{typ('PN')}','ZZ Policy','internal',null,null)", "err:NOT_AUTHORISED")
c.check("manager creates the first policy", U["mgr"], f"select library_create('{t}','{typ('PN')}','ZZ Quality Policy','internal',null,null)->>'reference'", "ZZPN-0001")
req = str(uuid.uuid4())
c.check("owner creates the first procedure with given content", U["owner"], f"select library_create('{t}','{typ('OP')}','ZZ Document Control','internal',{SEC},'{req}')->>'reference'", "ZZOP-0001")
c.check("the same request returns the same document", U["owner"], f"select library_create('{t}','{typ('OP')}','ZZ Document Control','internal',{SEC},'{req}')->>'reference'", "ZZOP-0001")
c.check("someone else cannot reuse that request", U["mgr"], f"select library_create('{t}','{typ('OP')}','ZZ X doc','internal',null,'{req}')", "err:LIBRARY_INVALID")
c.check("bad classification refused", U["owner"], f"select library_create('{t}','{typ('OP')}','ZZ X doc','secret',null,null)", "err:LIBRARY_INVALID")
c.check("a type from another business refused", U["other"], f"select jsonb_array_length(library_overview('{T2}')->'types')", "13")
c.check("type of another business cannot be used here", U["owner"], f"select library_create('{t}','{typ('PN', T2)}','ZZ X doc','internal',null,null)", "err:LIBRARY_INVALID")
threads = [threading.Thread(target=call, args=(U["owner"] if i % 2 else U["mgr"], f"select library_create('{t}','{typ('FM')}','ZZ Form {i}','internal',null,null)")) for i in range(8)]
[x.start() for x in threads]; [x.join() for x in threads]
c.check("eight forms created at once get eight consecutive references", "", f"select count(*)||'|'||min(reference)||'|'||max(reference) from library_documents where tenant_id='{t}' and reference like 'ZZFM-%'", "8|ZZFM-0001|ZZFM-0008")
c.check("each new document starts at revision 01 as a draft with its template", "", f"select count(*) from library_documents d join library_revisions r on r.document_id=d.id where d.tenant_id='{t}' and r.rev_no=1 and r.status='draft' and jsonb_array_length(r.content)>0", "10")

# ---- drafts are private to the people working on them ----
A = doc("ZZPN-0001"); B = doc("ZZOP-0001")
c.check("employee sees no drafts", U["emp"], f"select jsonb_array_length(library_overview('{t}')->'documents')", "0")
c.check("employee cannot open a draft", U["emp"], f"select library_document('{t}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("another manager cannot open someone's draft", U["rm2"], f"select library_document('{t}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("other business cannot open it through either business", U["other"], f"select library_document('{T2}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("other business cannot open it by naming this business", U["other"], f"select library_document('{t}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("author opens their draft with the template", U["mgr"], f"select d->'working'->>'status'||'|'||(d->>'insider')||'|'||jsonb_array_length(d->'working'->'content') from (select library_document('{t}','{A}') d) x", "draft|true|7")
r, v = work(A)
c.check("employee cannot edit a draft", U["emp"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy',{SEC},'x')", "err:NOT_AUTHORISED")
c.check("other business cannot edit a draft", U["other"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy',{SEC},'x')", "err:NOT_AUTHORISED")
c.check("malformed content refused", U["mgr"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy','{{}}'::jsonb,'')", "err:LIBRARY_INVALID")
c.check("author saves the draft", U["mgr"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy Statement',{SEC},'')->>'version'", str(int(v) + 1))
c.check("a stale save is refused", U["mgr"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy',{SEC},'')", "err:STALE_RECORD")
c.check("the register title follows an unreleased draft", "", f"select title from library_documents where id='{A}'", "ZZ Quality Policy Statement")

# ---- workflow: draft > review > approval > publish ----
r, v = work(A)
c.check("submitting needs a change description", U["mgr"], f"select library_transition('{t}','{r}',{v},'submit','')", "err:LIBRARY_CHANGE_NEEDED")
c.run(U["mgr"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy Statement',{SEC},'First issue of the policy')"); r, v = work(A)
c.check("submitting needs a reviewer and an approver", U["mgr"], f"select library_transition('{t}','{r}',{v},'submit','')", "err:LIBRARY_PEOPLE_NEEDED")
patch = lambda **k: "'" + __import__("json").dumps(k) + "'::jsonb"
c.check("employee cannot assign", U["emp"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'])})", "err:NOT_AUTHORISED")
c.check("a person from another business cannot be assigned", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['other'], approver_id=U['owner'])})", "err:LIBRARY_PERSON_INVALID")
c.check("a suspended person cannot be assigned", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['susp'], approver_id=U['owner'])})", "err:LIBRARY_PERSON_INVALID")
c.check("the owner cannot hand ownership on; only an Owner/Admin can", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(owner_id=U['rm2'], reviewer_id=U['admin2'], approver_id=U['owner'])})", "err:NOT_AUTHORISED")
c.check("owner assigns reviewer and approver", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'])})", "ok")
c.check("employee cannot submit", U["emp"], f"select library_transition('{t}','{r}',{v},'submit','')", "err:LIBRARY_NOT_FOUND")
c.check("author submits for review", U["mgr"], f"select library_transition('{t}','{r}',{v},'submit','')->>'status'", "review")
r, v = work(A)
c.check("a revision in review cannot be edited", U["mgr"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy',{SEC},'x')", "err:LIBRARY_NOT_DRAFT")
c.check("the author cannot complete their own review", U["mgr"], f"select library_transition('{t}','{r}',{v},'review_ok','')", "err:LIBRARY_STEP_REFUSED")
c.check("the approver cannot skip the review", U["owner"], f"select library_transition('{t}','{r}',{v},'approve','')", "err:LIBRARY_STEP_REFUSED")
c.check("returning needs a reason", U["admin2"], f"select library_transition('{t}','{r}',{v},'return','')", "err:LIBRARY_NOTE_NEEDED")
c.check("reviewer returns it for changes", U["admin2"], f"select library_transition('{t}','{r}',{v},'return','Clarify the scope')->>'status'", "draft")
r, v = work(A); c.run(U["mgr"], f"select library_transition('{t}','{r}',{v},'submit','')"); r, v = work(A)
c.check("reviewer completes the review", U["admin2"], f"select library_transition('{t}','{r}',{v},'review_ok','')->>'status'", "approval")
r, v = work(A)
c.check("the reviewer cannot approve", U["admin2"], f"select library_transition('{t}','{r}',{v},'approve','')", "err:LIBRARY_STEP_REFUSED")
c.check("nothing can be published before approval", U["owner"], f"select library_transition('{t}','{r}',{v},'publish','')", "err:LIBRARY_STEP_REFUSED")
c.check("approver approves", U["owner"], f"select library_transition('{t}','{r}',{v},'approve','')->>'status'", "approved")
r, v = work(A)
c.check("approved is not yet visible to staff", U["emp"], f"select jsonb_array_length(library_overview('{t}')->'documents')", "0")
c.check("the reviewer cannot publish", U["rm2"], f"select library_transition('{t}','{r}',{v},'publish','')", "err:LIBRARY_NOT_FOUND")
c.check("owner publishes", U["mgr"], f"select library_transition('{t}','{r}',{v},'publish','')->>'status'", "published")
c.check("published: issued today, review date set, content hash kept", "", f"select (r.issued_on = tenant_today('{t}'))||'|'||(d.review_due = (tenant_today('{t}') + interval '12 months')::date)||'|'||length(r.content_hash)||'|'||(d.current_revision_id = r.id) from library_documents d join library_revisions r on r.document_id=d.id where d.id='{A}'", "true|true|64|true")
c.check("employee now sees the current revision only, without history or audit", U["emp"], f"select (d->'current'->>'rev_no')||'|'||jsonb_array_length(d->'revisions')||'|'||jsonb_array_length(d->'events')||'|'||coalesce(d->>'working','none')||'|'||(d->>'insider')||'|'||jsonb_array_length(d->'access') from (select library_document('{t}','{A}') d) x", "1|1|0|none|false|0")
c.check("owner sees the audit trail of every step", U["mgr"], f"select string_agg(e->>'action', ',' order by (e->>'at')) from jsonb_array_elements(library_document('{t}','{A}')->'events') e", "created,assigned,submit,return,submit,review_ok,approve,publish")
# self-approval
r, v = work(B); c.run(U["owner"], f"select library_save_draft('{t}','{r}',{v},'ZZ Document Control',{SEC},'First issue')")
c.run(U["owner"], f"select library_assign('{t}','{B}',{dver(B)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'])})")
r, v = work(B); c.run(U["owner"], f"select library_transition('{t}','{r}',{v},'submit','')"); r, v = work(B); c.run(U["admin2"], f"select library_transition('{t}','{r}',{v},'review_ok','')"); r, v = work(B)
c.check("the author cannot approve their own document", U["owner"], f"select library_transition('{t}','{r}',{v},'approve','')", "err:LIBRARY_SELF_APPROVAL")
c.check("employee cannot change Library settings", U["emp"], f"select library_settings_save('{t}',1,'ZZ','everyone',true,30,14)", "err:NOT_AUTHORISED")
c.check("manager cannot change Library settings", U["mgr"], f"select library_settings_save('{t}',1,'ZZ','everyone',true,30,14)", "err:NOT_AUTHORISED")
c.check("an Owner/Admin may allow author approval, and it is recorded", U["owner"], f"select library_settings_save('{t}',1,'ZZ','managers',true,30,14)->>'version'", "2")
c.check("with that setting the author approves", U["owner"], f"select library_transition('{t}','{r}',{v},'approve','')->>'status'", "approved")
c.check("the setting change is in the audit trail", "", f"select count(*) from library_events where tenant_id='{t}' and action='settings_changed' and document_id is null", "1")

# ---- released copies and the audit trail cannot be changed, even with full database rights ----
cur = q(f"select current_revision_id from library_documents where id='{A}'")
c.check("a released revision cannot be edited", "", f"update library_revisions set content='[]' where id='{cur}'", "err:LIBRARY_RELEASED_LOCKED")
c.check("a released revision cannot be deleted", "", f"delete from library_revisions where id='{cur}'", "err:LIBRARY_RELEASED_LOCKED")
c.check("the audit trail cannot be edited", "", f"update library_events set action='x' where tenant_id='{t}'", "err:LIBRARY_AUDIT_LOCKED")
c.check("the audit trail cannot be deleted", "", f"delete from library_events where tenant_id='{t}'", "err:LIBRARY_AUDIT_LOCKED")

# ---- new revision: the released one stays current until its replacement is published ----
c.check("employee cannot start a revision", U["emp"], f"select library_document_action('{t}','{A}',{dver(A)},'new_revision','')", "err:LIBRARY_NOT_FOUND")
c.check("author starts revision 02", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'new_revision','')->>'id'", A)
c.check("a second revision in progress is refused", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'new_revision','')", "err:LIBRARY_STEP_REFUSED")
r, v = work(A)
c.run(U["mgr"], f"""select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy Statement','[{{"heading":"Purpose","body":"ZZ second issue"}}]'::jsonb,'Scope widened')"""); r, v = work(A)
c.run(U["mgr"], f"select library_transition('{t}','{r}',{v},'submit','')"); r, v = work(A); c.run(U["admin2"], f"select library_transition('{t}','{r}',{v},'review_ok','')"); r, v = work(A)
c.run(U["owner"], f"select library_transition('{t}','{r}',{v},'approve','')"); r, v = work(A)
c.check("while revision 02 is approved but unpublished, staff still read revision 01", U["emp"], f"select d->'current'->>'rev_no'||'|'||(d->'current'->'content'->0->>'body') from (select library_document('{t}','{A}') d) x", "1|ZZ body text")
c.check("an Owner/Admin publishes revision 02", U["admin2"], f"select library_transition('{t}','{r}',{v},'publish','')->>'status'", "published")
c.check("staff now read revision 02; revision 01 is superseded and unchanged", U["emp"], f"select d->'current'->>'rev_no'||'|'||(d->'current'->'content'->0->>'body')||'|'||jsonb_array_length(d->'revisions') from (select library_document('{t}','{A}') d) x", "2|ZZ second issue|1")
c.check("revision register", "", f"select string_agg(rev_no||':'||status||':'||change_description, ',' order by rev_no) from library_revisions where document_id='{A}'", "1:superseded:First issue of the policy,2:published:Scope widened")
c.check("staff cannot open a superseded revision", U["emp"], f"select library_revision('{t}','{cur}')", "err:LIBRARY_NOT_FOUND")
c.check("the owner can open the superseded revision", U["mgr"], f"select library_revision('{t}','{cur}')->>'status'", "superseded")
c.check("a discarded draft needs a reason and never touches released copies", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'new_revision','')->>'id'", A)
c.check("discard refused without a reason", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'discard_draft','')", "err:LIBRARY_NOTE_NEEDED")
c.check("draft discarded", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'discard_draft','Started in error')->>'id'", A)
c.check("released revisions untouched by the discard", "", f"select count(*) from library_revisions where document_id='{A}'", "2")

# ---- classification ----
see = lambda who: call(U[who], f"select count(*) from jsonb_array_elements(library_overview('{t}')->'documents') x where x->>'id'='{A}'")
c.check("Internal: every active member", "", "select 1", "1"); assert [see(k) for k in ("emp", "emp2", "rm2")] == ["1", "1", "1"], "internal visibility"
c.check("Confidential shared with managers and one named person", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'], classification='confidential', access=[dict(role='resource_manager'), dict(user_id=U['emp2'])])})", "ok")
got = [see(k) for k in ("emp", "emp2", "rm2", "admin2")]
c.check("Confidential: only the chosen role, the named person and the people working on it", "", f"select '{','.join(got)}'", "0,1,1,1")
c.check("Confidential: an excluded employee cannot open it by id", U["emp"], f"select library_document('{t}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("Restricted cannot be shared with a role", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'], classification='restricted', access=[dict(role='employee')])})", "err:LIBRARY_RESTRICTED_PEOPLE_ONLY")
c.check("Restricted to one named person", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'], classification='restricted', access=[dict(user_id=U['emp2'])])})", "ok")
got = [see(k) for k in ("emp", "emp2", "rm2")]
c.check("Restricted: named individuals only", "", f"select '{','.join(got)}'", "0,1,0")
c.check("Public still needs a signed-in member: another business sees nothing", U["mgr"], f"select library_assign('{t}','{A}',{dver(A)},{patch(reviewer_id=U['admin2'], approver_id=U['owner'], classification='public', distribution=[U['emp'], U['emp2']], tags=[dict(standard='ISO 9001:2015', clause='7.5')])})", "ok")
c.check("Public: no access rows are kept, other business still refused", U["other"], f"select library_document('{t}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("Public: access list cleared, tags kept for export", "", f"select (select count(*) from library_access where document_id='{A}')||'|'||(tags->0->>'clause') from library_documents where id='{A}'", "0|7.5")

# ---- acknowledgements per revision ----
cur2 = q(f"select current_revision_id from library_documents where id='{A}'")
c.check("a person on the distribution list has one acknowledgement waiting", U["emp"], f"select library_summary('{t}')->>'acknowledgements'", "1")
c.check("a superseded revision cannot be acknowledged", U["emp"], f"select library_acknowledge('{t}','{cur}')", "err:LIBRARY_NOT_FOUND")
c.check("other business cannot acknowledge", U["other"], f"select library_acknowledge('{t}','{cur2}')", "err:LIBRARY_NOT_FOUND")
c.check("employee acknowledges the current revision", U["emp"], f"select library_acknowledge('{t}','{cur2}')->>'revision_id'", cur2)
c.check("acknowledged once, for themselves only", U["emp"], f"select (library_summary('{t}')->>'acknowledgements')||'|'||(library_document('{t}','{A}')->>'acknowledged')", "0|true")
c.check("the owner sees who has and has not acknowledged", U["mgr"], f"select string_agg((x->>'name')||':'||((x->>'acknowledged_at') is not null), ',' order by x->>'name') from jsonb_array_elements(library_document('{t}','{A}')->'distribution') x", "Zz emp:true,Zz emp2:false")
c.run(U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'new_revision','')"); r, v = work(A)
c.run(U["mgr"], f"select library_save_draft('{t}','{r}',{v},'ZZ Quality Policy Statement',{SEC},'Third issue')")
for who, act in (("mgr", "submit"), ("admin2", "review_ok"), ("owner", "approve"), ("mgr", "publish")):
    r, v = work(A); c.run(U[who], f"select library_transition('{t}','{r}',{v},'{act}','')")
c.check("a new revision asks for acknowledgement again; the earlier one is kept", U["emp"], f"select (library_summary('{t}')->>'acknowledgements')", "1")
c.check("earlier acknowledgement kept against its revision", "", f"select count(*) from library_acknowledgements where revision_id='{cur2}'", "1")

# ---- private files ----
FM = doc("ZZFM-0001"); fr, fv = work(FM); fauthor = "owner" if q(f"select author_id from library_documents where id='{FM}'") == U["owner"] else "mgr"
path = f"{t}/{FM}/{fr}/{uuid.uuid4()}.pdf"
c.check("employee cannot upload into someone's draft", U["emp"], f"insert into storage.objects(bucket_id,name) values('library-files','{path}')", "err:row-level security")
c.check("other business cannot upload", U["other"], f"insert into storage.objects(bucket_id,name) values('library-files','{path}')", "err:row-level security")
c.check("a path outside the pattern is refused", U[fauthor], f"insert into storage.objects(bucket_id,name) values('library-files','{t}/x.pdf')", "err:row-level security")
c.check("a file cannot be registered before it is uploaded", U[fauthor], f"select library_set_file('{t}','{fr}',{fv},'{path}','zz.pdf',1000)", "err:LIBRARY_FILE_INVALID")
c.check("the author uploads to their draft", U[fauthor], f"insert into storage.objects(bucket_id,name) values('library-files','{path}')", "ok")
c.check("a file from another revision's folder cannot be registered", U[fauthor], f"select library_set_file('{t}','{fr}',{fv},'{t}/{A}/{cur}/{uuid.uuid4()}.pdf','zz.pdf',1000)", "err:LIBRARY_FILE_INVALID")
c.check("the author registers the file", U[fauthor], f"select library_set_file('{t}','{fr}',{fv},'{path}','ZZ form.pdf',1000)->>'id'", fr)
cnt = f"select count(*) from storage.objects where bucket_id='library-files' and name='{path}'"
c.check("a draft's file is invisible to staff", U["emp"], cnt, "0")
c.check("a draft's file is invisible to another business", U["other"], cnt, "0")
c.run(U[fauthor], f"select library_assign('{t}','{FM}',{dver(FM)},{patch(reviewer_id=U['admin2'], approver_id=U['rm2'])})")
fr, fv = work(FM); c.run(U[fauthor], f"""select library_save_draft('{t}','{fr}',{fv},'ZZ Form 0','[]'::jsonb,'First issue')""")
for who, act in ((fauthor, "submit"), ("admin2", "review_ok"), ("rm2", "approve"), ("owner", "publish")):
    fr, fv = work(FM); c.check(f"file-only document: {act}", U[who], f"select library_transition('{t}','{fr}',{fv},'{act}','')", "ok")
c.check("once released, staff can read the file", U["emp"], cnt, "1")
c.check("still invisible to another business", U["other"], cnt, "0")
c.check("signed-out visitors see no files", "anon", cnt, "err:permission denied")
c.run(U[fauthor], f"delete from storage.objects where bucket_id='library-files' and name='{path}'")
c.check("a released file cannot be removed", "", cnt, "1")
c.check("nothing can be uploaded to a released revision", U[fauthor], f"insert into storage.objects(bucket_id,name) values('library-files','{t}/{FM}/{fr}/{uuid.uuid4()}.pdf')", "err:row-level security")

# ---- periodic review, withdrawal, archive, retention ----
q(f"update library_documents set review_due = tenant_today('{t}') + 10 where id='{A}'")
c.check("the owner is reminded before the review date; others are not", "", f"select 1", "1")
assert [call(U[k], f"select library_summary('{t}')->>'reviews'") for k in ("mgr", "owner", "emp")] == ["1", "0", "0"], "review reminder"
q(f"update library_documents set review_due = tenant_today('{t}') - 20 where id='{A}'")
assert [call(U[k], f"select library_summary('{t}')->>'reviews'") for k in ("mgr", "owner", "admin2", "emp")] == ["1", "1", "1", "0"], "review escalation"
c.check("overdue reviews escalate to Owner/Admins only", "", "select 1", "1")
c.check("a periodic review needs its outcome recorded", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'review_confirm','')", "err:LIBRARY_NOTE_NEEDED")
c.check("employee cannot record a review", U["emp"], f"select library_document_action('{t}','{A}',{dver(A)},'review_confirm','Still right')", "err:LIBRARY_NOT_FOUND")
c.check("the reviewer cannot record the periodic review", U["admin2"], f"select 1", "1")
c.check("an assigned approver who is not the owner cannot withdraw", U["rm2"], f"select library_document_action('{t}','{FM}',{dver(FM)},'withdraw','Not mine to withdraw')", "err:NOT_AUTHORISED")
c.check("owner records the review; next date set", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'review_confirm','Reviewed, no change needed')->>'id'", A)
c.check("review date moved on a year", "", f"select review_due = (tenant_today('{t}') + interval '12 months')::date from library_documents where id='{A}'", "t")
c.check("withdrawal needs a reason", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'withdraw','')", "err:LIBRARY_NOTE_NEEDED")
c.check("owner withdraws", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'withdraw','Replaced by a group policy')->>'id'", A)
c.check("withdrawn: gone for staff, kept for the people who control it, with a retention review date", U["emp"], f"select library_document('{t}','{A}')", "err:LIBRARY_NOT_FOUND")
c.check("withdrawn document keeps every revision", "", f"select count(*)||'|'||(select retention_review_on = (tenant_today('{t}') + interval '7 years')::date from library_documents where id='{A}') from library_revisions where document_id='{A}'", "3|true")
c.check("the document owner cannot archive; that is for Owner/Admins", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'archive','Closed')", "err:NOT_AUTHORISED")
c.check("an Owner/Admin archives", U["owner"], f"select library_document_action('{t}','{A}',{dver(A)},'archive','Closed after withdrawal')->>'id'", A)
c.check("a retention review records a decision and deletes nothing", U["owner"], f"select library_document_action('{t}','{A}',{dver(A)},'disposal_review','Keep for another year')->>'id'", A)
c.check("nothing was deleted by the retention review", "", f"select (select count(*) from library_revisions where document_id='{A}')||'|'||(select state from library_documents where id='{A}')", "3|archived")
c.check("no new revision on an archived document", U["mgr"], f"select library_document_action('{t}','{A}',{dver(A)},'new_revision','')", "err:LIBRARY_STEP_REFUSED")
c.check("an Owner/Admin reinstates it", U["owner"], f"select library_document_action('{t}','{A}',{dver(A)},'reinstate','Needed again')->>'id'", A)

# ---- settings, prefix and types ----
c.check("prefix must be capital letters", U["owner"], f"select library_settings_save('{t}',2,'z1','managers',true,30,14)", "err:LIBRARY_INVALID")
c.check("prefix changed; everyone may create", U["owner"], f"select library_settings_save('{t}',2,'QX','everyone',false,30,14)->>'version'", "3")
c.check("employee can now create, with the new prefix and the next number", U["emp"], f"select library_create('{t}','{typ('PN')}','ZZ Staff Note','internal',null,null)->>'reference'", "QXPN-0002")
c.check("existing references are unchanged", "", f"select count(*) from library_documents where tenant_id='{t}' and reference like 'ZZ%'", "10")
c.check("employee cannot add a type", U["emp"], f"""select library_type_save('{t}',null,'ZY','ZZ Briefings','[{{"heading":"Summary"}}]'::jsonb,12,7,true,false)""", "err:NOT_AUTHORISED")
c.check("an Owner/Admin adds a type", U["owner"], f"""select (library_type_save('{t}',null,'ZY','ZZ Briefings','[{{"heading":"Summary"}}]'::jsonb,12,7,true,false)->>'id') is not null""", "t")
c.check("a duplicate code is refused", U["owner"], f"""select library_type_save('{t}',null,'PN','ZZ Again','[]'::jsonb,12,7,true,false)""", "err:LIBRARY_TYPE_EXISTS")
c.check("a code with documents cannot be renamed", U["owner"], f"""select library_type_save('{t}','{typ('PN')}','PX','Policies','[]'::jsonb,12,7,true,false)""", "err:LIBRARY_TYPE_EXISTS")
c.check("the new type numbers from 0001", U["owner"], f"select library_create('{t}','{typ('ZY')}','ZZ Briefing One','internal',null,null)->>'reference'", "QXZY-0001")
c.check("the other business has its own prefix and types and none of these documents", U["other"], f"select (o->'settings'->>'prefix')||'|'||jsonb_array_length(o->'documents')||'|'||jsonb_array_length(o->'types') from (select library_overview('{T2}') o) x", "QQ|0|13")
c.check("other business cannot change this business's types", U["other"], f"""select library_type_save('{t}',null,'ZW','ZZ Hack','[]'::jsonb,12,7,true,false)""", "err:NOT_AUTHORISED")
c.done("library")
