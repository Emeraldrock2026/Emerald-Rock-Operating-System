"""Employee onboarding & probation: page checks with made-up people and plans. Every read the pages make is mocked and every save is
kept in this script's memory by a small stand-in for the checked database functions, so nothing reaches the database.
Run: python3 tests/browser/people/starters.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<768
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
TD=datetime.now(ZoneInfo("Europe/London")).date()
d=lambda n:(TD+timedelta(days=n)).isoformat(); uk=lambda n:(TD+timedelta(days=n)).strftime("%d/%m/%Y")
plus=lambda iso,n:(datetime.fromisoformat(iso).date()+timedelta(days=n)).isoformat()
E1,E2,E3=[str(uuid.UUID(int=0xE50+i)) for i in range(3)]
NOW=lambda: datetime.now(timezone.utc).isoformat()
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
STD=[("before_start","equipment","Order and prepare equipment","hr",-3),("before_start","software_access","Set up email, Emerald Rock OS login and software access","hr",-3),
 ("before_start","policies","Send the contract and starter information","hr",-3),("before_start","induction","Plan the first-week induction and introductions","manager",-3),
 ("day_one","induction","Welcome, introductions and how we work","manager",0),("day_one","equipment","Hand over equipment and check it works","manager",0),
 ("day_one","software_access","Sign in to email and Emerald Rock OS and confirm access works","starter",0),("day_one","policies","Read the health and safety policy and staff handbook","starter",0),
 ("first_week","policies","Confirm the company policies have been read","starter",4),("first_week","induction","Complete personal details in My Space","starter",4),
 ("first_week","training_review","Review required training and existing certificates with the starter","manager",4),("first_week","role_expectations","Agree role expectations and first objectives","manager",4),
 ("follow_up","role_expectations","Check in on role expectations and workload","manager",28),("follow_up","training_review","Confirm training needs are recorded in Training","hr",28),
 ("follow_up","software_access","Confirm all equipment and access is in place","hr",28)]
class S:
    role=None; srole="admin"; reports=[]; fail=False; lose=False
    people=[]; plans={}; requests={}; calls=[]; inserts=[]; blocked=[]; refused=[]
PERSON=lambda i,n,job="ZZ Planner":{"id":i,"full_name":n,"job_title":job,"email":None,"active":True,"user_id":None,"version":1}
def build(emp,start,probation,weeks):
    S.plans[emp]={"id":str(uuid.uuid4()),"employee_id":emp,"start_date":start,"probation":probation,"version":1,
        "tasks":[{"id":str(uuid.uuid4()),"stage":st,"category":c,"title":t,"owner":o,"due_on":plus(start,off),"completed_at":None,"completed_by_name":None,"version":1} for st,c,t,o,off in STD],
        "reviews":[{"id":str(uuid.uuid4()),"label":f"Week {w} probation review","due_on":plus(start,w*7),"held_on":None,"version":1} for w in weeks] if probation else [],
        "decisions":[],"events":[{"action":"plan_started","detail":"","actor_name":"ZZ Admin Person","created_at":NOW()}]}
    return S.plans[emp]
def seed():
    S.people=[PERSON(E1,"ZZ Alex Planner"),PERSON(E2,"ZZ Bea Parttime"),PERSON(E3,"ZZ Cy Nopattern")]
    build(E2,d(-30),True,[4,8,12])
    me=build(E1,d(-3),True,[4,8,12])
    # an extension already recorded for the signed-in person: it must never reach their own My Space card
    me["decisions"].append({"id":str(uuid.uuid4()),"revision":1,"outcome":"extended","decided_on":d(-1),"next_review_on":d(100),"recorded_by_name":"ZZ Admin Person","created_at":NOW()})
    me["reviews"].append({"id":str(uuid.uuid4()),"label":"Probation review","due_on":d(100),"held_on":None,"version":1})
def payload():
    name=lambda e:next(p for p in S.people if p["id"]==e)
    def full(p,admin):
        e=name(p["employee_id"]); out={**{k:p[k] for k in("id","employee_id","start_date","probation","version")},"full_name":e["full_name"],"job_title":e["job_title"],"active":e["active"],
            "tasks":p["tasks"],"reviews":sorted(p["reviews"],key=lambda r:r["due_on"])}
        # The database leaves outcomes and history out for a manager. They are sent here anyway to prove the page ignores them.
        return {**out,"decisions":p["decisions"],"events":p["events"]}
    plans=[full(p,True) for p in S.plans.values()] if S.srole=="admin" else [full(S.plans[e],False) for e in S.reports if e in S.plans] if S.srole=="manager" else []
    mine=S.plans.get(E1)
    return {"role":S.srole,"me":E1,"plans":plans,"mine":{"id":mine["id"],"start_date":mine["start_date"],"tasks":[t for t in mine["tasks"] if t["owner"]=="starter"],"reviews":sorted(mine["reviews"],key=lambda r:r["due_on"])} if mine else None}
def find(kind,i):
    for p in S.plans.values():
        for x in p[kind]:
            if x["id"]==i: return p,x
    return None,None
ERR=lambda code:({"message":f"{code}: refused by the stand-in","code":"P0001"},400)
def act(name,b):
    """Stand-in for the checked database functions. Returns (json, status)."""
    admin=S.srole=="admin"; ev=lambda p,a,dt="": p["events"].insert(0,{"action":a,"detail":dt,"actor_name":"ZZ Admin Person","created_at":NOW()})
    if name in("add_employee_with_onboarding","start_employee_onboarding"):
        if not admin: S.refused.append(name); return ERR("STARTER_FORBIDDEN")
        if b["_request"] in S.requests: return {"employee_id":S.requests[b["_request"]],"existing":True},200
        if name=="add_employee_with_onboarding":
            emp=str(uuid.uuid4()); S.people.append(PERSON(emp,b["_full_name"],b["_job_title"]))
        else:
            emp=b["_employee"]
            if emp in S.plans: return {"employee_id":emp,"existing":True},200
        build(emp,b["_start"],b["_probation"],b["_weeks"]); S.requests[b["_request"]]=emp; return {"employee_id":emp,"existing":False},200
    if name=="set_onboarding_task_done":
        p,t=find("tasks",b["_task"])
        may=admin or (S.srole=="manager" and p["employee_id"] in S.reports and t["owner"]=="manager") or (p["employee_id"]==E1 and t["owner"]=="starter")
        if not may: S.refused.append((name,t["title"])); return ERR("STARTER_FORBIDDEN")
        if t["version"]!=b["_version"]: return ERR("STARTER_STALE")
        t.update(completed_at=NOW() if b["_done"] else None,completed_by_name=("ZZ Admin Person" if admin else "ZZ Alex Planner") if b["_done"] else None,version=t["version"]+1); return None,200
    if name=="set_probation_review_held":
        p,r=find("reviews",b["_review"])
        if not (admin or (S.srole=="manager" and p["employee_id"] in S.reports and b["_held_on"])): S.refused.append(name); return ERR("STARTER_FORBIDDEN")
        if r["version"]!=b["_version"]: return ERR("STARTER_STALE")
        r.update(held_on=b["_held_on"],version=r["version"]+1); return None,200
    if not admin: S.refused.append(name); return ERR("STARTER_FORBIDDEN")
    plan=next((p for p in S.plans.values() if p["id"]==b.get("_plan")),None)
    if name=="save_onboarding_task":
        if b["_task"]:
            _,t=find("tasks",b["_task"])
            if t["version"]!=b["_version"]: return ERR("STARTER_STALE")
            t.update(stage=b["_stage"],category=b["_category"],title=b["_title"],owner=b["_owner"],due_on=b["_due"],version=t["version"]+1)
        else: plan["tasks"].append({"id":str(uuid.uuid4()),"stage":b["_stage"],"category":b["_category"],"title":b["_title"],"owner":b["_owner"],"due_on":b["_due"],"completed_at":None,"completed_by_name":None,"version":1}); ev(plan,"task_added",b["_title"])
        return None,200
    if name=="remove_onboarding_task":
        p,t=find("tasks",b["_task"]); p["tasks"].remove(t); ev(p,"task_removed",t["title"]); return None,200
    if name=="save_probation_review":
        if b["_review"]:
            _,r=find("reviews",b["_review"])
            if r["version"]!=b["_version"]: return ERR("STARTER_STALE")
            r.update(label=b["_label"],due_on=b["_due"],version=r["version"]+1)
        else: plan["reviews"].append({"id":str(uuid.uuid4()),"label":b["_label"],"due_on":b["_due"],"held_on":None,"version":1})
        return None,200
    if name=="remove_probation_review":
        p,r=find("reviews",b["_review"]); p["reviews"].remove(r); return None,200
    if name=="set_onboarding_probation":
        plan.update(probation=b["_probation"],version=plan["version"]+1); return None,200
    if name=="record_probation_decision":
        if b["_request"] in S.requests: return None,200
        if plan["version"]!=b["_version"]: return ERR("STARTER_STALE")
        plan["decisions"].insert(0,{"id":str(uuid.uuid4()),"revision":len(plan["decisions"])+1,"outcome":b["_outcome"],"decided_on":b["_decided_on"],"next_review_on":b["_next_review_on"],"recorded_by_name":"ZZ Admin Person","created_at":NOW()})
        if b["_outcome"]=="extended": plan["reviews"].append({"id":str(uuid.uuid4()),"label":"Probation review","due_on":b["_next_review_on"],"held_on":None,"version":1})
        else: plan["reviews"]=[r for r in plan["reviews"] if r["held_on"]]
        plan["version"]+=1; S.requests[b["_request"]]=plan["id"]; ev(plan,"decision_recorded",b["_outcome"]); return None,200
    return None,None
KNOWN={"add_employee_with_onboarding","start_employee_onboarding","set_onboarding_task_done","set_probation_review_held","save_onboarding_task","remove_onboarding_task","save_probation_review","remove_probation_review","set_onboarding_probation","record_probation_decision"}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    eq=lambda k:q.get(k,["eq."])[0][3:]
    if m in("GET","HEAD"):
        if tail=="employees":
            if "user_id" in q: return await js({**S.people[0],"user_id":eq("user_id")})
            return await js(sorted([p for p in S.people if S.role!="employee" or p["id"]==E1],key=lambda p:p["full_name"]))
        if tail in("working_patterns","training_records","check_ins","check_in_actions","performance_reviews","timesheets","leave_requests","leave_periods","diary_entries","allocations","internal_allocations","diary_whereabouts","calendar_closures","line_managers"): return await js([])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await route.continue_()
    body=r.post_data_json if r.post_data else None
    if name=="employee_onboarding":
        assert body=={"_tenant":T}, body
        if S.fail: return await js({"message":"boom","code":"XX000"},500)
        return await js(payload())
    if name=="training_matrix": return await js({"scope":"none","can_edit":False,"me":E1,"people":[],"records":[]})
    if name=="approval_summary": return await js({"approver":False,"admin":S.role!="employee","time_on":True,"timesheets":0,"leave":0})
    if name=="approval_inbox": return await js({"admin":S.role!="employee","time_on":True,"leave":[],"timesheets":[]})
    if name in("my_manager_flags","manager_flag_inbox","availability_blocks","my_project_client_names"): return await js([])
    if name=="employee_hr_documents": return await js({"items":[]})
    if name=="my_line_manager": return await js(None)
    if tail=="employees" and m=="POST":
        S.inserts.append(body); S.people.append(PERSON(str(uuid.uuid4()),body["full_name"],body["job_title"])); return await route.fulfill(status=201, content_type="application/json", body="")
    if tail.startswith("rpc/") and name in KNOWN:
        assert body.get("_tenant")==T, body
        out,status=act(name,body)
        if status is not None:
            S.calls.append((name,body,status))
            if S.lose and status==200: S.lose=False; return await route.abort()   # saved, but the answer never arrives
            return await js(out,status)
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request|raise|resolve|start)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    seed()
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("dialog", lambda dg: asyncio.ensure_future(dg.accept()))
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "400" not in m.text and "500" not in m.text and "ERR_FAILED" not in m.text else None)
        main_=page.locator("main"); dlg=page.get_by_role("dialog")
        shot=lambda n: page.screenshot(path=f"/tmp/browser/starters/{n}_{W}.png")
        plans=page.get_by_role("list",name="Onboarding plans").locator("> li"); plan=lambda n: plans.filter(has_text=n)
        summary=lambda label: page.get_by_role("list",name="Summary").get_by_role("listitem").filter(has_text=label)
        box=lambda t: page.get_by_role("checkbox",name=re.compile(f"^(Mark done|Reopen): {re.escape(t)}$"))
        calls=lambda n: [c for c in S.calls if c[0]==n]
        ONB=f"{B}/t/{T}/people/onboarding"
        async def choose(combo,option):
            await combo.click(); await page.get_by_role("option",name=option,exact=True).click()
        try:
            # ===== Owner/Admin adds a person: a plan by default, and a lost answer retried without a second person =====
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("link",name="ZZ Bea Parttime")).to_be_visible(timeout=40000)
            await page.get_by_role("button",name="Add person").click(); await expect(dlg.get_by_role("checkbox",name="Create an onboarding plan")).to_be_checked()
            await expect(dlg.get_by_label("Start date",exact=True)).to_have_value(d(0)); await expect(dlg.get_by_role("checkbox",name="Probation applies")).to_be_checked()
            await expect(dlg).to_contain_text(f"Reviews on {uk(28)}, {uk(56)} and {uk(84)}. Weeks 4, 8 and 12 are a suggestion; change them to suit.")
            await dlg.get_by_label("Full name").fill("ZZ Nia Newstarter"); await dlg.get_by_label("Job title").fill("ZZ Graduate planner")
            weeks=dlg.get_by_label("Review weeks after the start date"); await weeks.fill("4, 4"); await expect(dlg).to_contain_text("Each review week can only be listed once.")
            await dlg.get_by_label("Start date",exact=True).fill(d(7)); await weeks.fill("6, 12"); await expect(dlg).to_contain_text(f"Reviews on {uk(49)} and {uk(91)}."); await shot("add")
            S.lose=True; await dlg.get_by_role("button",name="Save profile only").click()
            await expect(page.locator("[data-sonner-toast]").first).to_be_visible()
            await expect(dlg.get_by_role("button",name="Save profile only")).to_be_enabled(); await expect(dlg.get_by_label("Full name")).to_have_value("ZZ Nia Newstarter")
            await dlg.get_by_role("button",name="Save profile only").click()
            await expect(page.get_by_text(f"Person added with the standard working week and an onboarding plan from {uk(7)}.")).to_be_visible(); await expect(dlg).to_have_count(0)
            c=calls("add_employee_with_onboarding"); assert len(c)==2 and c[0][1]["_request"]==c[1][1]["_request"], "the retry carries the same request"
            assert c[0][1]["_weeks"]==[6,12] and c[0][1]["_probation"] is True and c[0][1]["_start"]==d(7), c[0][1]
            assert len([x for x in S.people if x["full_name"]=="ZZ Nia Newstarter"])==1 and len(S.plans)==3 and not S.inserts
            await expect(page.get_by_role("link",name="ZZ Nia Newstarter")).to_be_visible()
            NIA=next(x["id"] for x in S.people if x["full_name"]=="ZZ Nia Newstarter")
            await page.get_by_role("link",name="Onboarding & probation").click(); await expect(plans).to_have_count(3,timeout=40000); await shot("overview")
            await expect(main_).to_contain_text(f"Every onboarding plan in this business. As at {uk(0)}."); await expect(summary("Plans")).to_contain_text("3")
            for t in ["0 of 15 tasks done","In progress",f"Next review: Week 6 probation review, {uk(49)}","In probation · no outcome recorded",f"starts {uk(7)}","Next: Order and prepare equipment · due in 4 days","ZZ Graduate planner"]: await expect(plan("ZZ Nia Newstarter")).to_contain_text(t)
            await expect(plans.nth(0)).to_contain_text("ZZ Bea Parttime"); await expect(plan("ZZ Bea Parttime")).to_contain_text("Needs attention"); await expect(plan("ZZ Bea Parttime")).to_contain_text("15 overdue")
            passed("Owner/Admin: Add person offers a plan by default with the start date and suggested review dates, refuses repeated weeks, and a save whose answer was lost is retried with the same request so one person and one plan exist; the plan appears in the overview with its own weeks")

            # ===== opt-out for a non-starter, then an explicit start with no probation =====
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("link",name="ZZ Nia Newstarter")).to_be_visible(timeout=40000)
            await page.get_by_role("button",name="Add person").click(); await dlg.get_by_label("Full name").fill("ZZ Olu Returner")
            await dlg.get_by_role("checkbox",name="Create an onboarding plan").click(); await expect(dlg).to_contain_text("No plan will be created, for example for someone who isn't a new starter. You can start one later from their record.")
            await expect(dlg.get_by_label("Start date",exact=True)).to_have_count(0); await dlg.get_by_role("button",name="Save profile only").click()
            await expect(page.get_by_text("Person added with the business's standard working week.")).to_be_visible(); await expect(page.get_by_role("link",name="ZZ Olu Returner")).to_be_visible()
            assert len(S.inserts)==1 and S.inserts[0]["full_name"]=="ZZ Olu Returner" and len(calls("add_employee_with_onboarding"))==2 and len(S.plans)==3, "no plan for the opt-out"
            await page.goto(ONB); await expect(plans).to_have_count(3,timeout=40000); await expect(main_).not_to_contain_text("ZZ Olu Returner's plan")
            who=page.get_by_role("combobox",name="Person"); await who.click()
            await expect(page.get_by_role("option")).to_have_text(["ZZ Cy Nopattern","ZZ Olu Returner"]); await page.get_by_role("option",name="ZZ Olu Returner").click()
            await page.get_by_role("button",name="Start onboarding plan").click(); await expect(dlg).to_contain_text("Start onboarding for ZZ Olu Returner")
            await dlg.get_by_label("Start date",exact=True).fill(d(-5)); await dlg.get_by_role("checkbox",name="Probation applies").click(); await expect(dlg).to_contain_text("No probation: no review dates are created and no outcome can be recorded.")
            await dlg.get_by_role("button",name="Start plan").click(); await expect(page.get_by_text(f"Onboarding plan started for ZZ Olu Returner from {uk(-5)}.")).to_be_visible()
            await expect(plans).to_have_count(4); await expect(plan("ZZ Olu Returner")).to_contain_text("No probation"); await expect(plan("ZZ Olu Returner")).to_contain_text("0 of 15 tasks done")
            c=calls("start_employee_onboarding"); assert len(c)==1 and c[0][1]["_probation"] is False and c[0][1]["_weeks"]==[] and c[0][1]["_start"]==d(-5), c
            await page.reload(); await expect(plans).to_have_count(4,timeout=40000); await who.click(); await expect(page.get_by_role("option")).to_have_text(["ZZ Cy Nopattern"]); await page.keyboard.press("Escape")
            passed("opt-out: unticking adds the person the usual way with no plan; an explicit start later for an existing person, with no probation and a past start date, creates one plan and they are no longer offered after a reload")

            # ===== Owner/Admin works a plan: tick, refresh, reopen, stale change, add task, review dates, private outcome with a retried save =====
            await page.get_by_role("button",name="Open ZZ Bea Parttime's plan").click(); await expect(page).to_have_url(re.compile(f"person={E2}"))
            hr="Order and prepare equipment"; await expect(box(hr)).not_to_be_checked(); await expect(main_).to_contain_text("0 of 15 tasks done")
            for g in ["Before start","Day one","First week","Follow-up"]: await expect(page.get_by_role("list",name=f"{g} tasks")).to_be_visible()
            await box(hr).click(); await expect(box(hr)).to_be_checked(); await expect(main_).to_contain_text("1 of 15 tasks done"); await expect(main_).to_contain_text("Completed by ZZ Admin Person on")
            await page.reload(); await expect(box(hr)).to_be_checked(timeout=40000); await expect(main_).to_contain_text("1 of 15 tasks done")
            await box(hr).click(); await expect(box(hr)).not_to_be_checked(); await expect(main_).to_contain_text("0 of 15 tasks done")
            _,t=find("tasks",next(x["id"] for x in S.plans[E2]["tasks"] if x["title"]==hr)); t["version"]+=1   # someone else changed it meanwhile
            await box(hr).click(); await expect(page.get_by_text("Someone else changed this just now. It has been refreshed; check it and try again.")).to_be_visible(); await expect(box(hr)).not_to_be_checked()
            await box(hr).click(); await expect(box(hr)).to_be_checked()
            await page.get_by_role("button",name="Add task").click(); await dlg.get_by_label("Task",exact=True).fill("ZZ Collect site boots"); await choose(dlg.get_by_role("combobox",name="Responsible"),"Starter"); await choose(dlg.get_by_role("combobox",name="Stage"),"Day one")
            await dlg.get_by_role("button",name="Add task").click(); await expect(page.get_by_role("list",name="Day one tasks")).to_contain_text("ZZ Collect site boots"); await expect(main_).to_contain_text("1 of 16 tasks done")
            rv=page.get_by_role("list",name="Review dates").locator("> li")
            await expect(rv).to_have_count(3); await expect(rv.nth(0)).to_contain_text(f"{uk(-2)}"); await expect(rv.nth(0)).to_contain_text("2 days overdue")
            await page.get_by_role("button",name="Change review date: Week 8 probation review").click(); await dlg.get_by_label("Review date").fill(d(40)); await dlg.get_by_role("button",name="Save review date").click()
            await expect(rv.filter(has_text="Week 8 probation review")).to_contain_text(uk(40))
            await page.get_by_role("button",name="Record as held: Week 4 probation review").click(); await expect(dlg).to_contain_text("This records only the date the review took place, not what was said or any outcome.")
            await dlg.get_by_role("button",name="Save").click(); await expect(rv.filter(has_text="Week 4 probation review")).to_contain_text(f"Held on {uk(0)}")
            await expect(page.get_by_label("Probation status")).to_have_text("In probation · no outcome recorded"); await expect(main_).to_contain_text("No outcome has been recorded. Nothing is decided automatically, whatever the dates say.")
            await page.get_by_role("button",name="Record outcome").click(); await expect(dlg).to_contain_text("recording it doesn't change this person's status, login or access")
            await dlg.get_by_role("button",name="Record outcome").click(); await expect(page.get_by_text("Choose the outcome.")).to_be_visible()
            await choose(dlg.get_by_role("combobox",name="Outcome"),"Extended"); await dlg.get_by_label("Next review date").fill(d(60))
            S.lose=True; await dlg.get_by_role("button",name="Record outcome").click(); await expect(dlg.get_by_role("button",name="Record outcome")).to_be_enabled()
            await expect(page.get_by_label("Probation status")).to_have_text(f"Extended on {uk(0)} · next review {uk(60)}")
            await dlg.get_by_role("button",name="Record outcome").click(); await expect(page.get_by_text("Probation outcome recorded.")).to_be_visible(); await expect(dlg).to_have_count(0)
            c=calls("record_probation_decision"); assert len(c)==2 and c[0][1]["_request"]==c[1][1]["_request"] and len(S.plans[E2]["decisions"])==1, "the retried outcome is recorded once"
            out=page.get_by_role("list",name="Recorded outcomes").get_by_role("listitem"); await expect(out).to_have_count(1); await expect(out).to_contain_text(f"Extended · decided {uk(0)} · next review {uk(60)}"); await expect(out).to_contain_text("Recorded by ZZ Admin Person")
            await expect(rv).to_have_count(4); await expect(rv.nth(3)).to_contain_text(uk(60)); await expect(main_).to_contain_text("Outcomes are shown to Owner/Admins only, never to the line manager or the person here."); await shot("plan_admin")
            assert all(x["active"] for x in S.people), "recording an outcome changed nobody's status"
            await page.reload(); await expect(out).to_have_count(1,timeout=40000); await expect(rv).to_have_count(4)
            await page.goto(f"{B}/t/{T}/people/{E2}"); card=page.get_by_label("Onboarding and probation"); await expect(card).to_contain_text(f"Started {uk(-30)} · 1 of 16 tasks done · Extended on {uk(0)}",timeout=40000)
            await expect(card.get_by_role("link",name="Open onboarding plan")).to_have_attribute("href",re.compile(f"/people/onboarding\\?person={E2}$"))
            passed("Owner/Admin plan: ticking shows who and when and survives a reload, reopen works, a stale change is refused and refreshed, a task is added, a review date moved and a review recorded as held; an extension needs a next date, is recorded once despite a lost answer, adds a review date, stays after a reload and shows on the person's record")

            # ===== the line manager: current direct report only, manager tasks and review dates, no outcomes =====
            S.role="employee"; S.srole="manager"; S.reports=[E2]; n=len(S.calls)
            await page.goto(f"{B}/t/{T}/people"); link=page.get_by_role("link",name="Onboarding & probation"); await expect(link).to_be_visible(timeout=40000); await expect(page.get_by_role("button",name="Add person")).to_have_count(0); await link.click()
            await expect(plans).to_have_count(1,timeout=40000); await expect(main_).to_contain_text("Onboarding plans for your current direct reports."); await expect(main_).to_contain_text("probation outcomes aren't shown to you")
            for t in ["ZZ Nia Newstarter","ZZ Olu Returner","Start a plan for someone already in People","Extended","In probation","no outcome recorded"]: await expect(main_).not_to_contain_text(t)
            await expect(plan("ZZ Bea Parttime")).to_contain_text("Next review: Week 8 probation review")
            await page.get_by_role("button",name="Open ZZ Bea Parttime's plan").click(); await expect(box(hr)).to_be_disabled(); await expect(box("ZZ Collect site boots")).to_be_disabled()
            mg="Welcome, introductions and how we work"; await expect(box(mg)).to_be_enabled(); await box(mg).click(); await expect(box(mg)).to_be_checked(); await expect(main_).to_contain_text("Completed by ZZ Alex Planner on"); await expect(main_).to_contain_text("2 of 16 tasks done")
            for nm in ["Add task","Record outcome","Add review date","Switch probation on"]: await expect(main_.get_by_role("button",name=nm,exact=True)).to_have_count(0)
            await expect(main_.get_by_role("button",name=re.compile("^(Change task|Remove task|Change review date|Remove review date|Clear held date)"))).to_have_count(0)
            await expect(main_).to_contain_text("Probation outcomes are recorded by an Owner/Admin and aren't shown here.")
            for t in ["Recorded outcomes","Extended","History (latest","Probation outcome recorded",f"Open ZZ Bea Parttime's record"]: await expect(main_).not_to_contain_text(t)
            await expect(rv).to_have_count(4); await page.get_by_role("button",name="Record as held: Week 8 probation review").click(); await dlg.get_by_role("button",name="Save").click()
            await expect(rv.filter(has_text="Week 8 probation review")).to_contain_text(f"Held on {uk(0)}"); await shot("plan_manager")
            await page.reload(); await expect(box(mg)).to_be_checked(timeout=40000); await expect(rv.filter(has_text="Week 8 probation review")).to_contain_text(f"Held on {uk(0)}")
            await page.goto(f"{ONB}?person={NIA}"); await expect(main_).to_contain_text("That person has no onboarding plan you can see.",timeout=40000); await expect(main_).not_to_contain_text("ZZ Nia Newstarter")
            assert [c[0] for c in S.calls[n:]]==["set_onboarding_task_done","set_probation_review_held"] and not S.refused, (S.calls[n:],S.refused)
            passed("line manager: reaches the page from People, sees only the current direct report, ticks a manager task and records a review as held (both kept after a reload), cannot tick HR/admin or starter tasks, has no add, change, remove or outcome controls, and sees no outcome or history even when one exists; someone else's plan by address shows nothing")

            # ===== My Space: the person's own starter actions and review dates, never the outcome =====
            await page.goto(f"{B}/t/{T}/people/me"); mine=page.get_by_role("region",name="My onboarding"); await expect(mine).to_be_visible(timeout=40000)
            await expect(mine).to_contain_text(f"Started {uk(-3)}. These are the actions for you; your manager and HR/admin have their own."); acts=mine.get_by_role("list",name="My starter actions").locator("> li"); await expect(acts).to_have_count(4)
            await expect(mine).to_contain_text("0 of 4 tasks done"); await expect(mine).to_contain_text("2 overdue")
            for t in [hr,mg,"Recorded outcomes","Extended","outcome","Passed","Unsuccessful","ZZ Bea Parttime"]: await expect(mine).not_to_contain_text(t)
            mr=mine.get_by_role("list",name="My review dates").get_by_role("listitem"); await expect(mr).to_have_text([re.compile(f"Week 4 probation review.*{uk(25)}.*Due in 25 days"),re.compile(f"Week 8 probation review.*{uk(53)}"),re.compile(f"Week 12 probation review.*{uk(81)}"),re.compile(f"^Probation review.*{uk(100)}")])
            own="Read the health and safety policy and staff handbook"; await mine.get_by_role("checkbox",name=f"Mark done: {own}").click(); await expect(mine.get_by_role("checkbox",name=f"Reopen: {own}")).to_be_checked(); await expect(mine).to_contain_text("1 of 4 tasks done"); await shot("my_space")
            await page.reload(); await expect(mine.get_by_role("checkbox",name=f"Reopen: {own}")).to_be_checked(timeout=40000); await expect(mine).to_contain_text("1 overdue")
            assert S.calls[-1][0]=="set_onboarding_task_done" and not S.refused
            passed("My Space: own starter actions and review dates only, with progress and overdue; ticking one is kept after a reload; no HR/admin or manager tasks, nobody else's plan, and the extension already recorded for this person is not shown")

            # ===== nobody reports to them, and a failed read =====
            S.srole="none"; S.reports=[]
            await page.goto(ONB); await expect(main_).to_contain_text("Nobody to show here",timeout=40000); await expect(main_.get_by_role("link",name="Open your own onboarding in My Space")).to_have_attribute("href",re.compile("/people/me$")); await expect(main_).not_to_contain_text("ZZ Bea Parttime")
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("link",name="ZZ Alex Planner")).to_be_visible(timeout=40000); await expect(page.get_by_role("link",name="Onboarding & probation")).to_have_count(0)
            passed("no reports: a clear message with a link to the person's own onboarding, nobody else shown, and no onboarding link on People")
            S.role=None; S.srole="admin"; S.fail=True; await page.goto(ONB); await expect(page.get_by_role("alert").filter(has_text="Onboarding plans didn't load. Nothing has been changed.")).to_be_visible(timeout=60000)
            S.fail=False; await page.get_by_role("button",name="Try again").click(); await expect(plans).to_have_count(4,timeout=40000)
            passed("a failed read shows an error with Try again, which recovers")
            assert not S.blocked, S.blocked; assert not S.refused, S.refused; passed(f"every save ({len(S.calls)} calls, 1 plain insert) stayed in this script; nothing was refused or sent on")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1800]); print((await page.locator("body").aria_snapshot())[:6000]); await page.screenshot(path="/tmp/browser/starters/failure.png"); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
asyncio.run(main())
