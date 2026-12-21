"""Performance & development: page checks with made-up people, conversations, reviews and objectives. Every read the pages make is mocked
and every save is kept in this script's memory, so nothing reaches the database.
Run: python3 tests/browser/people/performance.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
PHONE=W<768
T="9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7"; B="http://localhost:8080"
TD=datetime.now(ZoneInfo("Europe/London")).date()
d=lambda n:(TD+timedelta(days=n)).isoformat(); uk=lambda n:(TD+timedelta(days=n)).strftime("%d/%m/%Y")
QN=(TD.month-1)//3+1; QL=f"Q{QN} {TD.year}"
E1,E2,E3,E4=[str(uuid.UUID(int=0xE60+i)) for i in range(4)]
NAME={E1:"ZZ Alex Planner",E2:"ZZ Bea Parttime",E3:"ZZ Cy Nopattern",E4:"ZZ Dee Full"}
MGR={E1:E4,E2:E1}   # Alex reports to Dee; Bea reports to Alex (the signed-in person); Cy and Dee have no line manager
H1=str(uuid.UUID(int=0xA60)); HA1=str(uuid.UUID(int=0xA61)); TR1=str(uuid.UUID(int=0xA62)); G0=str(uuid.UUID(int=0xA63))
ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
class S:
    role=None; fail=False; fail_once=False; calls=[]; blocked=[]
    meetings=[{"id":H1,"employee_id":E2,"meeting_type":"check_in","scheduled_for":"2026-11-02","status":"held","held_on":"2026-11-02","notes":"ZZ historic note","version":1,"shared_to":None}]
    actions=[{"id":HA1,"employee_id":E2,"check_in_id":H1,"description":"ZZ historic action","owner":"employee","due_on":None,"done":False,"done_on":None,"version":1}]
    reviews=[]; plans={}
    goals=[{"id":G0,"employee_id":E2,"objective":"ZZ Bea objective","success_measure":"ZZ measured","target_on":d(40),"support_needed":"","progress_note":"","status":"in_progress","version":1,"training":None}]
viewer=lambda e:"self" if e==E1 else ("manager" if S.role=="employee" else "admin")
def seen(rec,e): return viewer(e)!="manager" or (rec["shared_to"] is not None and rec["shared_to"]==MGR.get(e))
def share(rec,e): return {**{k:v for k,v in rec.items() if k not in("employee_id","shared_to")},"shared":rec["shared_to"] is not None and rec["shared_to"]==MGR.get(e),"shared_name":NAME.get(rec["shared_to"])}
def person(e):
    ms=[m for m in S.meetings if m["employee_id"]==e and seen(m,e)]; ids={m["id"] for m in ms}
    return {"viewer":viewer(e),"today":d(0),"employee":{"id":e,"full_name":NAME[e],"job_title":"ZZ Planner","active":True},"manager":{"id":MGR[e],"full_name":NAME[MGR[e]]} if e in MGR else None,
      "meetings":[share(m,e) for m in sorted(ms,key=lambda m:m["scheduled_for"],reverse=True)],"actions":[{k:v for k,v in a.items() if k!="employee_id"} for a in S.actions if a["check_in_id"] in ids],
      "reviews":[share(r,e) for r in S.reviews if r["employee_id"]==e and seen(r,e)],"plan":S.plans.get(e),"goals":[{k:v for k,v in g.items() if k!="employee_id"} for g in S.goals if g["employee_id"]==e],
      "training":[{"id":TR1,"title":"ZZ NEC4","kind":"course","status":"planned"}] if e==E1 else []}
def overview():
    admin=S.role!="employee"; ppl=list(NAME) if admin else [e for e,m in MGR.items() if m==E1]
    vis=lambda rec,e: admin or rec["shared_to"]==E1
    def row(e):
        ms=[m for m in S.meetings if m["employee_id"]==e and vis(m,e)]; ids={m["id"] for m in ms}; rv=[r for r in S.reviews if r["employee_id"]==e and vis(r,e) and r["review_year"]==TD.year and r["review_quarter"]==QN]
        return {"id":e,"full_name":NAME[e],"job_title":"ZZ Planner","manager_name":NAME.get(MGR.get(e)),"scheduled":[{"id":m["id"],"date":m["scheduled_for"],"type":m["meeting_type"]} for m in ms if m["status"]=="scheduled"],
          "last_held":max([m["held_on"] for m in ms if m["status"]=="held"],default=None),"actions":[{"id":a["id"],"description":a["description"],"owner":a["owner"],"due_on":a["due_on"]} for a in S.actions if a["check_in_id"] in ids and not a["done"]],
          "goals":[{"status":g["status"],"target_on":g["target_on"]} for g in S.goals if g["employee_id"]==e and g["status"]!="dropped"],"review":rv[0]["status"] if rv else None}
    return {"today":d(0),"me":E1,"scope":"all" if admin else "reports" if ppl else "none","people":[row(e) for e in ppl]}
PERSON=lambda i:{"id":i,"full_name":NAME[i],"job_title":"ZZ Planner","email":None,"active":True,"user_id":None,"version":1}
async def handle(route):
    r=route.request; u=r.url
    if "supabase.co" not in u or "/auth/" in u: return await route.continue_()
    m=r.method; pu=urlparse(u); tail=pu.path.split("/v1/")[-1]; q=parse_qs(pu.query); name=tail.replace("rpc/","")
    js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    err=lambda code,text: js({"message":f"{code}: {text}","code":"P0001"},400)
    eq=lambda k:q.get(k,["eq."])[0][3:]
    if m in("GET","HEAD"):
        if tail=="employees":
            if "user_id" in q: return await js({**PERSON(E1),"user_id":eq("user_id")})
            return await js([PERSON(i) for i in NAME if S.role!="employee" or i==E1])
        if tail in("working_patterns","training_records","check_ins","check_in_actions","performance_reviews","timesheets","diary_entries","allocations","internal_allocations","diary_whereabouts","line_managers","employee_documents","employee_private_profiles","leave_periods","leave_requests","calendar_closures"): return await js([])
        if tail=="tenant_memberships" and S.role and "commercial_access" in u and "role" in u and "email" not in u: return await js({"id":str(uuid.UUID(int=400)),"role":S.role,"status":"active","commercial_access":False})
        return await route.continue_()
    body=r.post_data_json if r.post_data else None
    if name=="performance_person":
        assert set(body)=={"_tenant","_employee"} and body["_tenant"]==T, body; e=body["_employee"]
        if viewer(e)=="manager" and MGR.get(e)!=E1: return await err("NOT_AUTHORISED","not shared")
        return await js(person(e))
    if name=="performance_overview":
        assert body=={"_tenant":T}, body; S.calls.append(("overview",))
        if S.fail: return await js({"message":"boom","code":"XX000"},500)
        return await js(overview())
    if name=="save_meeting":
        assert set(body)=={"_tenant","_employee","_meeting","_type","_scheduled_for","_status","_held_on","_notes","_version"} and uuid.UUID(body["_meeting"]), body
        e=body["_employee"]; S.calls.append(("meeting",body["_meeting"],body["_type"],body["_status"],body["_version"])); hit=[x for x in S.meetings if x["id"]==body["_meeting"]]
        if hit and body["_version"]!=0:
            if hit[0]["version"]!=body["_version"]: return await err("STALE_RECORD","changed")
            assert seen(hit[0],e), "a manager may only change what was shared with them"
            hit[0].update(status=body["_status"],held_on=body["_held_on"],notes=body["_notes"],version=hit[0]["version"]+1)
        elif not hit:
            assert body["_version"]==0 and len(body["_notes"])<=2000, body
            S.meetings.append({"id":body["_meeting"],"employee_id":e,"meeting_type":body["_type"],"scheduled_for":body["_scheduled_for"],"status":body["_status"],"held_on":body["_held_on"],"notes":body["_notes"],"version":1,"shared_to":MGR.get(e)})
        if S.fail_once: S.fail_once=False; return await js({"message":"boom","code":"XX000"},500)  # saved, but the reply is lost
        return await js(body["_meeting"])
    if name=="save_meeting_action":
        assert set(body)=={"_tenant","_meeting","_action","_description","_owner","_due_on","_done","_version"} and body["_owner"] in("employee","manager"), body
        mt=[x for x in S.meetings if x["id"]==body["_meeting"]][0]; assert seen(mt,mt["employee_id"]); hit=[x for x in S.actions if x["id"]==body["_action"]]
        S.calls.append(("action",body["_action"],body["_owner"],body["_done"],body["_version"]))
        if hit and body["_version"]!=0:
            if hit[0]["version"]!=body["_version"]: return await err("STALE_RECORD","changed")
            hit[0].update(description=body["_description"],owner=body["_owner"],due_on=body["_due_on"],done=body["_done"],done_on=d(0) if body["_done"] else None,version=hit[0]["version"]+1)
        elif not hit: S.actions.append({"id":body["_action"],"employee_id":mt["employee_id"],"check_in_id":mt["id"],"description":body["_description"],"owner":body["_owner"],"due_on":body["_due_on"],"done":False,"done_on":None,"version":1})
        return await js(body["_action"])
    if name=="start_review":
        e=body["_employee"]; S.calls.append(("start",e,body["_year"],body["_quarter"]))
        if not any(x["employee_id"]==e and x["review_year"]==body["_year"] and x["review_quarter"]==body["_quarter"] for x in S.reviews):
            S.reviews.insert(0,{"id":str(uuid.uuid4()),"employee_id":e,"review_year":body["_year"],"review_quarter":body["_quarter"],"status":"open","employee_reflection":"","upward_feedback":"","manager_feedback":"","agreed_goals":"","completed_at":None,"version":1,"shared_to":MGR.get(e)})
        return await js(S.reviews[0]["id"])
    if name=="save_review_reflection":
        rv=[x for x in S.reviews if x["id"]==body["_review"]][0]; assert rv["employee_id"]==E1 and rv["version"]==body["_version"] and rv["status"]=="open", "only the person writes their reflection"
        rv.update(employee_reflection=body["_reflection"],upward_feedback=body["_upward"],version=rv["version"]+1); S.calls.append(("reflection",rv["id"])); return await js(None)
    if name=="save_review_feedback":
        rv=[x for x in S.reviews if x["id"]==body["_review"]][0]; assert rv["employee_id"]!=E1 and rv["version"]==body["_version"] and seen(rv,rv["employee_id"]), "feedback is never written by the person themselves"
        rv.update(manager_feedback=body["_feedback"],agreed_goals=body["_goals"],status=body["_status"],version=rv["version"]+1); S.calls.append(("feedback",rv["id"],body["_status"])); return await js(None)
    if name=="save_development_plan":
        assert body["_employee"]==E1, "only the person changes their plan"; cur=S.plans.get(E1); assert body["_version"]==(cur["version"] if cur else 0), body
        S.plans[E1]={"direction":body["_direction"],"next_steps":body["_next_steps"],"version":(cur["version"]+1 if cur else 1)}; S.calls.append(("plan",)); return await js(None)
    if name=="save_development_goal":
        assert set(body)=={"_tenant","_employee","_goal","_objective","_measure","_target_on","_support","_progress","_status","_training","_version"} and body["_employee"]==E1, body
        hit=[x for x in S.goals if x["id"]==body["_goal"]]; tr={"id":TR1,"title":"ZZ NEC4","kind":"course","status":"planned","completed_on":None,"expires_on":None} if body["_training"]==TR1 else None
        vals=dict(objective=body["_objective"],success_measure=body["_measure"],target_on=body["_target_on"],support_needed=body["_support"],progress_note=body["_progress"],status=body["_status"],training=tr)
        S.calls.append(("goal",body["_status"],body["_training"],body["_version"]))
        if hit and body["_version"]!=0: assert hit[0]["version"]==body["_version"]; hit[0].update(**vals,version=hit[0]["version"]+1)
        elif not hit: S.goals.append({"id":body["_goal"],"employee_id":E1,**vals,"version":1})
        return await js(body["_goal"])
    if name=="approval_summary": return await js({"approver":S.role!="employee","admin":S.role!="employee","time_on":True,"timesheets":0,"leave":0})
    if name=="approval_inbox": return await js({"admin":S.role!="employee","time_on":True,"leave":[],"timesheets":[]})
    if name in("my_manager_flags","manager_flag_inbox","availability_blocks","my_project_client_names","leave_calendar_conflicts"): return await js([])
    if name=="employee_onboarding": return await js({"role":"none","me":E1,"plans":[],"mine":None})
    if name=="training_matrix": return await js({"scope":"none","can_edit":False,"me":E1,"people":[],"records":[]})
    if name=="employee_hr_documents": return await js({"items":[]})
    if name=="sickness_records": return await js({"records":[],"events":[]})
    if name=="my_line_manager": return await js(None)
    if m in("PATCH","DELETE","PUT") or (m=="POST" and (not tail.startswith("rpc/") or re.match(r"(set|record|create|confirm|generate|issue|cancel|save|reverse|update|delete|remove|add|move|decide|request|raise|resolve|start|change|withdraw|acknowledge|register|void)_",name))): S.blocked.append((m,tail)); return await route.abort()
    return await route.continue_()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if not PHONE else 900}); page=await ctx.new_page()
        await page.route("**/*", handle)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400])); page.on("console", lambda m: print("CONSOLE", m.text[:300]) if m.type=="error" and "404" not in m.text and "400" not in m.text and "500" not in m.text else None)
        main_=page.locator("main"); shot=lambda n: page.screenshot(path=f"/tmp/browser/performance/{n}_{W}.png")
        note=page.get_by_role("note",name="Who can see this"); plan=page.get_by_role("form",name="Plan a conversation"); convs=page.get_by_role("list",name="Conversations")
        agenda=page.get_by_role("region",name="Suggested agenda"); prep=page.get_by_role("region",name="Preparation"); out=page.get_by_role("region",name="Outstanding commitments"); agreed=page.get_by_role("region",name="Agreed actions"); wrap=page.get_by_role("region",name="Wrap up")
        meet=lambda:[c for c in S.calls if c[0]=="meeting"]
        async def add_action(text,who,due):
            f=agreed.get_by_role("form",name="Add an action"); await f.get_by_label("Action").fill(text); await f.get_by_label("Who will do it").select_option(who); await f.get_by_label("Due").fill(due); await f.get_by_role("button",name="Add action").click()
            await expect(agreed.get_by_role("list",name="Actions from this conversation")).to_contain_text(text)
        try:
            # ===== My Space: who can see it, then plan a check-in with its agenda =====
            await page.goto(f"{B}/t/{T}/people/me?section=check-ins"); await expect(note).to_have_text("New conversations and reviews are seen by you, ZZ Dee Full (line manager) and Owner/Admins. Nobody else can see them, and a later line manager is not given them.", timeout=40000)
            await expect(main_).to_contain_text("No conversations yet. Plan one above."); await expect(plan.get_by_label("Kind of conversation").locator("option")).to_have_text(["Regular check-in (15 min)","Development and career conversation (30 min)","Quick support conversation (10 min)","Quarterly review (45 min)"])
            await plan.get_by_label("Kind of conversation").select_option("development"); await expect(plan).to_contain_text("About 30 minutes."); await plan.get_by_label("Kind of conversation").select_option("check_in"); await expect(plan).to_contain_text("About 15 minutes."); await expect(plan).to_contain_text("Nothing is added to anyone's calendar or emailed.")
            await plan.get_by_role("button",name="Schedule conversation").click(); await expect(page.get_by_text("Choose a date.").first).to_be_visible(); assert not meet()
            await plan.get_by_label("Date").fill(d(3)); S.fail_once=True; await plan.get_by_role("button",name="Schedule conversation").click(); await expect(page.get_by_text("boom").first).to_be_visible()
            await plan.get_by_role("button",name="Schedule conversation").click(); await expect(agenda).to_be_visible()
            mm=meet(); assert len(mm)==2 and mm[0][1]==mm[1][1] and len(S.meetings)==2 and S.meetings[-1]["shared_to"]==E4, (mm,len(S.meetings))
            await expect(agenda).to_contain_text("Suggested agenda · about 15 minutes"); await expect(agenda).to_contain_text("Nobody has to share anything personal.")
            await expect(agenda.get_by_role("listitem")).to_have_count(5)
            for i,x in enumerate(["How's your week?","Wins","Workload and blockers","What can I take off your plate?","Agree next steps"]): await expect(agenda.get_by_role("listitem").nth(i)).to_contain_text(x)
            nf=page.get_by_role("form",name=f"Notes for Regular check-in {uk(3)}"); await expect(nf).to_contain_text("Seen by you, ZZ Dee Full (line manager) and Owner/Admins."); await expect(nf).to_contain_text("Please don't record medical or other sensitive personal details here.")
            await expect(nf.get_by_label("Shared notes")).to_have_attribute("maxlength","2000"); await shot("agenda")
            passed("My Space names who will see a conversation before anything is typed; four kinds with timings; a missing date is refused; a lost reply and a retry make one conversation, opened with its 15-minute agenda and optional prompts")

            # ===== Notes, both sides' actions, done and reopen =====
            await nf.get_by_label("Status").select_option("held"); await nf.get_by_label("Date held").fill(d(0)); await nf.get_by_label("Shared notes").fill("ZZ good week"); await nf.get_by_role("button",name="Save conversation").click()
            await expect(convs).to_contain_text(f"Regular check-in · {uk(3)} · Held {uk(0)}"); await expect(prep).to_contain_text("No outstanding actions from earlier conversations.")
            await add_action("ZZ send programme","employee",d(5)); await add_action("ZZ cover the client call","manager",d(-1))
            await expect(out).to_contain_text("Me (1)"); await expect(out).to_contain_text("My manager (support) (1)"); await expect(out.get_by_role("list",name="My manager (support) commitments")).to_contain_text(f"ZZ cover the client call"); await expect(out.get_by_role("list",name="My manager (support) commitments")).to_contain_text(f"due {uk(-1)} (overdue)")
            await out.get_by_role("checkbox",name="Mark done: ZZ send programme").click(); await expect(out).to_contain_text("Me (0)"); await expect(agreed).to_contain_text(f"done {uk(0)}")
            await agreed.get_by_role("checkbox",name="Reopen: ZZ send programme").click(); await expect(out).to_contain_text("Me (1)")
            await page.reload(); await expect(page.get_by_role("form",name=f"Notes for Regular check-in {uk(3)}").get_by_label("Shared notes")).to_have_value("ZZ good week", timeout=40000); await expect(out).to_contain_text("My manager (support) (1)")
            assert len(S.actions)==3 and [c[2:] for c in S.calls if c[0]=="action"]==[("employee",False,0),("manager",False,0),("employee",True,1),("employee",False,2)], S.calls
            passed("short shared notes and a held date are saved and kept after a refresh; each side's commitments show with owner and due date, an overdue one is marked, and an action can be done and reopened")

            # ===== Wrap up: next check-in, with open actions brought forward, not copied =====
            nx=wrap.get_by_role("form",name="Schedule next check-in"); await expect(nx.get_by_label("Next check-in")).to_have_value(nx_date)
            await nx.get_by_role("button",name="Schedule next check-in").click(); await expect(wrap).to_contain_text(f"Next conversation: Regular check-in on {nx_uk}.")
            await wrap.get_by_role("button",name="Open it").click(); await expect(page.get_by_role("form",name=f"Notes for Regular check-in {nx_uk}")).to_be_visible()
            fw=prep.get_by_role("list",name="Brought forward"); await expect(fw.get_by_role("listitem")).to_have_count(2); await expect(fw).to_contain_text("ZZ cover the client call"); await expect(fw).to_contain_text(f"agreed {uk(0)}"); await expect(agreed).to_contain_text("None recorded for this conversation.")
            await fw.get_by_role("checkbox",name="Mark done: ZZ cover the client call").click(); await expect(fw.get_by_role("listitem")).to_have_count(1); await expect(out).to_contain_text("My manager (support) (0)")
            assert len(S.actions)==3 and len(S.meetings)==3, "bringing forward must not copy actions"
            await shot("wrap_up"); passed("wrap-up schedules the next check-in from a suggested date; preparing it brings the open actions forward as the same actions, where they can be ticked off, with nothing duplicated")

            # ===== Development plan: the person's own =====
            await page.goto(f"{B}/t/{T}/people/me?section=development"); await expect(note).to_contain_text("This plan is yours: only you can change it. ZZ Dee Full (your current line manager) and Owner/Admins can read it", timeout=40000)
            cd=page.get_by_role("form",name="Career direction"); await cd.get_by_label("Aspirational role or career direction").fill("ZZ Senior planner"); await cd.get_by_label("Practical next steps").fill("ZZ lead a programme review"); await cd.get_by_role("button",name="Save plan").click()
            await expect(page.get_by_text("Development plan saved.").first).to_be_visible(); await page.reload(); await expect(cd.get_by_label("Aspirational role or career direction")).to_have_value("ZZ Senior planner", timeout=40000)
            await main_.get_by_role("button",name="Add an objective").click(); gf=page.get_by_role("form",name="Add an objective"); await gf.get_by_role("button",name="Add objective").click()
            for x in ["Say what the objective is.","Say how you will know it has been achieved.","Give a target date."]: await expect(gf.get_by_role("alert")).to_contain_text(x)
            await gf.get_by_label("Objective",exact=True).fill("ZZ pass NEC4"); await gf.get_by_label("Success measure").fill("ZZ certificate held"); await gf.get_by_label("Target date").fill(d(60)); await gf.get_by_label("Support needed (optional)").fill("ZZ study days")
            await expect(gf.get_by_label("Linked course or certificate (optional)").locator("option")).to_have_text(["None","Course: ZZ NEC4"]); await gf.get_by_label("Linked course or certificate (optional)").select_option(TR1); await gf.get_by_role("button",name="Add objective").click()
            goals=page.get_by_role("list",name="Development objectives",exact=True); g=goals.get_by_role("listitem").filter(has_text="ZZ pass NEC4")
            for x in ["Not started","ZZ certificate held",uk(60),"ZZ study days","Course: ZZ NEC4 · In progress"]: await expect(g).to_contain_text(x)
            await expect(main_).to_contain_text("it never marks training as done")
            await page.goto(f"{B}/t/{T}/people/me?section=reviews"); await expect(page.get_by_role("region",name="Objectives to discuss")).to_contain_text("ZZ pass NEC4", timeout=40000)
            passed("the person writes their career direction and next steps; an objective needs what, a measure and a date; a linked course shows its own status and is never marked done; live objectives are surfaced for the review")

            # ===== Quarterly review: reflection is the person's, feedback is not =====
            await expect(main_).to_contain_text("with no scores or ratings"); await page.get_by_role("form",name="Start a review").get_by_role("button",name="Start review").click()
            rl=page.get_by_role("list",name="Quarterly reviews"); rf=page.get_by_role("form",name=f"Reflection {QL}"); fb=page.get_by_role("form",name=f"Feedback {QL}"); await expect(rl).to_contain_text(f"{QL} · Open")
            await expect(rl).to_contain_text("Seen by you, ZZ Dee Full (line manager) and Owner/Admins."); await expect(fb.get_by_label("Manager feedback")).not_to_be_editable(); await expect(fb.get_by_role("button")).to_have_count(0); await expect(fb).to_contain_text("never by you")
            await rf.get_by_label("My reflection").fill("ZZ my quarter"); await rf.get_by_label("Feedback for my manager (optional)").fill("ZZ more notice of site visits"); await rf.get_by_role("button",name="Save reflection").click()
            await expect(page.get_by_text("Reflection saved.").first).to_be_visible(); await page.reload(); await expect(rf.get_by_label("Feedback for my manager (optional)")).to_have_value("ZZ more notice of site visits", timeout=40000)
            await page.goto(f"{B}/t/{T}/people/me?section=development"); g=page.get_by_role("list",name="Development objectives",exact=True).get_by_role("listitem").filter(has_text="ZZ pass NEC4"); await g.get_by_role("button",name="Update").click(timeout=40000)
            uf=page.get_by_role("form",name="Update objective: ZZ pass NEC4"); await uf.get_by_label("Status").select_option("achieved"); await uf.get_by_label("Progress (optional)").fill("ZZ exam passed"); await uf.get_by_role("button",name="Save objective").click()
            g=page.get_by_role("list",name="Development objectives",exact=True).get_by_role("listitem").filter(has_text="ZZ pass NEC4"); await expect(g).to_contain_text("Achieved"); await expect(g).to_contain_text("Course: ZZ NEC4 · In progress")
            assert [c for c in S.calls if c[0]=="goal"]==[("goal","not_started",TR1,0),("goal","achieved",TR1,1)] and not S.blocked, (S.calls,S.blocked)
            await shot("plan"); passed("the person starts a review and writes their reflection and their feedback for their manager, with the manager's part read-only; marking an objective achieved leaves the linked course untouched")

            # ===== Line manager: direct reports only, shared records only =====
            S.role="employee"; await page.goto(f"{B}/t/{T}/people/performance"); await expect(main_.get_by_role("status")).to_contain_text("Your current direct reports only", timeout=40000)
            ppl=main_.get_by_role("list",name="People",exact=True); await expect(ppl.get_by_role("listitem").filter(has_text="line manager")).to_have_count(1); bea=ppl.get_by_role("listitem").filter(has_text="ZZ Bea Parttime")
            await expect(bea).to_contain_text("None booked"); await expect(bea).to_contain_text("0 theirs · 0 manager"); await expect(bea).to_contain_text("1 live"); await expect(bea).to_contain_text(f"{QL} reviewNot started"); await expect(main_).not_to_contain_text("ZZ historic"); await expect(main_).not_to_contain_text("ZZ Dee Full")
            await bea.get_by_role("link",name="Open ZZ Bea Parttime").click(); await expect(page).to_have_url(re.compile(rf"person={E2}$")); await expect(main_).to_contain_text("You are their line manager: you see what has been shared with you.", timeout=40000)
            await expect(note.first).to_contain_text("seen by ZZ Bea Parttime, you as line manager and Owner/Admins"); await expect(main_).to_contain_text("No conversations yet. Plan one above."); await expect(main_).not_to_contain_text("ZZ historic")
            await plan.get_by_label("Kind of conversation").select_option("development"); await plan.get_by_label("Date").fill(d(2)); await plan.get_by_role("button",name="Schedule conversation").click()
            await expect(agenda).to_contain_text("about 30 minutes"); await expect(agenda.get_by_role("listitem").first).to_contain_text("Aspirations"); await expect(prep.get_by_role("list",name="Live development objectives")).to_contain_text("ZZ Bea objective")
            await expect(page.get_by_role("form",name=f"Notes for Development and career conversation {uk(2)}")).to_contain_text("Seen by ZZ Bea Parttime, you as line manager and Owner/Admins.")
            await add_action("ZZ arrange mentoring","manager",d(-2)); await expect(out).to_contain_text("Manager (support) (1)"); await expect(out).to_contain_text("ZZ Bea Parttime (0)")
            await expect(main_).to_contain_text("Only ZZ Bea Parttime can change this plan. You can read it to support them."); await expect(page.get_by_role("list",name="Development objectives",exact=True)).to_contain_text("ZZ Bea objective")
            await expect(main_.get_by_role("button",name="Add an objective")).to_have_count(0); await expect(main_.get_by_role("button",name="Save plan")).to_have_count(0); await expect(main_.get_by_role("button",name="Update")).to_have_count(0)
            await page.get_by_role("form",name="Start a review").get_by_role("button",name="Start review").click(); rf=page.get_by_role("form",name=f"Reflection {QL}"); fb=page.get_by_role("form",name=f"Feedback {QL}")
            await expect(rf.get_by_label("ZZ Bea Parttime's reflection")).not_to_be_editable(); await expect(rf.get_by_role("button")).to_have_count(0)
            await fb.get_by_label("Manager feedback").fill("ZZ led the tender well"); await fb.get_by_label("Growth and commitments").fill("ZZ shadow a bid review"); await fb.get_by_role("button",name="Save and complete").click()
            await expect(page.get_by_role("list",name="Quarterly reviews")).to_contain_text(f"{QL} · Completed"); await expect(page.get_by_role("form",name=f"Feedback {QL}").get_by_role("button",name="Reopen")).to_be_visible()
            await page.goto(f"{B}/t/{T}/people/performance"); bea=main_.get_by_role("list",name="People",exact=True).get_by_role("listitem").filter(has_text="ZZ Bea Parttime"); await expect(bea).to_contain_text(f"{uk(2)} · Development and career conversation", timeout=40000)
            for x in ["0 theirs · 1 manager","1 overdue",f"{QL} reviewCompleted","ZZ arrange mentoring"]: await expect(bea).to_contain_text(x)
            tot=page.get_by_role("region",name="Overview totals")
            for x in ["People1","No next meeting booked0","Overdue commitments1","Manager commitments open1"]: await expect(tot).to_contain_text(x)
            await page.goto(f"{B}/t/{T}/people/performance?person={E3}"); await expect(main_.get_by_role("alert")).to_contain_text("This person's records didn't load. Nothing has been changed.", timeout=40000)
            await shot("manager"); passed("a line manager sees only their direct report and only what was shared with them, never earlier records; they plan a development conversation, add their own support action, write feedback and complete the review, but cannot change the person's plan, objectives or reflection; someone who is not their report is refused")

            # ===== Owner/Admin: everyone, including earlier records, which stay unshared =====
            S.role=None; await page.goto(f"{B}/t/{T}/people/performance"); await expect(main_.get_by_role("status")).to_contain_text("Every active person.", timeout=40000)
            ppl=main_.get_by_role("list",name="People",exact=True); await expect(ppl.get_by_role("listitem").filter(has_text="line manager")).to_have_count(4); await expect(ppl.get_by_role("listitem").filter(has_text="ZZ Bea Parttime")).to_contain_text("ZZ historic action")
            await expect(ppl.get_by_role("listitem").filter(has_text="ZZ Cy Nopattern")).to_contain_text("no line manager set"); await expect(ppl.get_by_role("listitem").filter(has_text="ZZ Cy Nopattern")).to_contain_text("None booked")
            await page.goto(f"{B}/t/{T}/people/performance?person={E2}"); await expect(main_).to_contain_text("You see these as an Owner/Admin.", timeout=40000)
            await convs.get_by_role("button",name="Regular check-in · 02/11/2026").click(); await expect(page.get_by_role("form",name="Notes for Regular check-in 02/11/2026")).to_contain_text("Seen by ZZ Bea Parttime and Owner/Admins only. No line manager can open it.")
            await expect(page.get_by_role("form",name="Notes for Regular check-in 02/11/2026").get_by_label("Shared notes")).to_have_value("ZZ historic note")
            passed("an Owner/Admin sees every active person with earlier commitments, and an earlier check-in keeps its notes and says no line manager can open it")

            # ===== No reports, links, error and retry =====
            S.role="employee"; MGR.pop(E2); await page.goto(f"{B}/t/{T}/people/performance"); await expect(main_.get_by_role("status")).to_contain_text("You have no direct reports.", timeout=40000)
            await expect(main_.get_by_role("link",name="Open my check-ins in My Space")).to_have_attribute("href",re.compile(r"/people/me\?section=check-ins$")); await expect(main_.get_by_role("list",name="People",exact=True)).to_have_count(0)
            S.fail=True; await page.reload(); await expect(main_.get_by_role("alert")).to_contain_text("Performance & development didn't load. Nothing has been changed.", timeout=40000)
            S.fail=False; await main_.get_by_role("button",name="Try again").click(); await expect(main_.get_by_role("status")).to_contain_text("You have no direct reports.")
            await page.goto(f"{B}/t/{T}/people"); await expect(page.get_by_role("link",name="Performance & development")).to_have_attribute("href",re.compile(r"/people/performance$"), timeout=40000)
            await page.goto(f"{B}/t/{T}/people/me"); await expect(page.get_by_role("link",name="Performance & development").first).to_have_attribute("href",re.compile(r"/people/performance$"), timeout=40000)
            passed("someone with no direct reports is pointed to their own check-ins; a failed load can be retried; the page is linked from People and My Space")
            assert not S.blocked, S.blocked; passed("every save stayed in this script")
        except Exception as e:
            print("FAIL", type(e).__name__, str(e)[:1800]); print((await page.locator("body").aria_snapshot())[:6000]); await page.screenshot(path="/tmp/browser/performance/failure.png"); await b.close(); sys.exit(1)
        await b.close(); print(f"RESULT {ok} passed at {W}px")
_n=TD+timedelta(days=3+14); _n=_n+timedelta(days=(7-_n.weekday()) if _n.weekday()>=5 else 0); nx_date=_n.isoformat(); nx_uk=_n.strftime("%d/%m/%Y")
asyncio.run(main())
