"""Our Space home, Company Updates, Events and Knowledge Forums. Fully mocked (../strict.py): sign-in, people and every answer are
made up, every save stays in this script's memory, and nothing reaches the database. The stand-in applies the same broad rules as
the database (who may publish, edit and remove) so a control the screen should not offer would be refused and reported.
Run: python3 tests/browser/our-space/check.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, json, re, uuid
from urllib.parse import urlparse, parse_qs
ROOT="/dev-server/tests/browser"; sys.path.insert(0, ROOT)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
sys.argv=sys.argv[:1]
from playwright.async_api import async_playwright, expect
from strict import isolated_context, Strict, T, B, U
ME=U(91); BEA=U(92); E_ME=U(301); E_BEA=U(302); E_CAL=U(303)
TABLES=("space_posts","space_events","forum_topics","forum_replies")
passed=0
def ok(m):
    global passed; passed+=1; print("PASS",m)
class World:
    def __init__(s, role="owner_admin", founder=True, on=True):
        s.on=on; s.role=role; s.founder=founder; s.rows={t:[] for t in TABLES}; s.saves=[]; s.denied=[]; s.n=0; s.asked=[]
        s.mk=Strict(role=role, commercial=False)
        s.mk.tables["employees"]=lambda q,u: {"id":E_ME,"full_name":"ZZ Dan Founder","job_title":"ZZ Director","email":None,"active":True,"user_id":ME,"version":1} if "user_id=eq" in u else []
    @property
    def manager(s): return s.role in ("owner_admin","resource_manager")
    def new(s): s.n+=1; return str(uuid.UUID(int=0xA000+s.n))
    def stamp(s): s.n+=1; return f"2026-12-27T10:{s.n%60:02d}:00+00:00"
    def seed(s, table, **row):
        base={"id":s.new(),"tenant_id":T,"author_user_id":BEA,"author_name":"ZZ Bea Planner","created_at":s.stamp(),"edited_at":None,"version":1}
        if table=="space_posts": base.update(recognised_name="",recognised_employee_id=None)
        if table=="space_events": base.update(ends_on=None,time_note="",location="",details="")
        if table=="forum_topics": base.update(reply_count=0,last_activity_at=base["created_at"])
        base.update(row); s.rows[table].append(base); return base
    def may(s, table, op, row):
        mine=row.get("author_user_id")==ME
        if table=="space_posts":
            k=row["kind"]
            if k=="founder_note": return s.founder and (op!="edit" or mine)
            if k=="recognition": return True if op=="add" else mine or (op=="remove" and s.manager)
            return s.manager
        if table=="space_events": return s.manager
        return True if op=="add" else mine or (op=="remove" and s.manager)
    async def handle(s, route):
        r=route.request; pu=urlparse(r.url); host=pu.hostname or ""
        if "supabase.co" not in host and not host.endswith(".lovable.cloud"): return await s.mk.handle(route)
        m=r.method; tail=pu.path.split("/v1/")[-1]; q={k:v[0] for k,v in parse_qs(pu.query).items()}
        one="vnd.pgrst.object" in (r.headers.get("accept") or "")
        js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        gone=lambda what: js({"code":"PGRST205" if what=="table" else "PGRST202","message":f"Could not find the {what} in the schema cache","details":None,"hint":None},404)
        if tail in ("rpc/space_founder","rpc/space_colleagues"):
            if not s.on: return await gone("function")
            return await js(s.founder if tail.endswith("founder") else [{"id":E_BEA,"full_name":"ZZ Bea Planner"},{"id":E_CAL,"full_name":"ZZ Cal Engineer"},{"id":E_ME,"full_name":"ZZ Dan Founder"}])
        if tail not in TABLES: return await s.mk.handle(route)
        s.asked.append(tail+"?"+pu.query)
        if not s.on: return await gone("table")
        assert q.get("tenant_id")==f"eq.{T}" or m=="POST", ("every read and change names the business",tail,q)
        rows=s.rows[tail]
        def match(x):
            for k,v in q.items():
                if k in ("select","order","limit","offset","or","tenant_id"): continue
                op,_,val=v.partition(".")
                have=str(x.get(k))
                if op=="eq" and have!=val: return False
                if op=="neq" and have==val: return False
                if op=="lt" and not have<val: return False
                if op=="like" and val.strip("%").replace("\\","") not in (x["title"]+" "+x["body"]).lower(): return False
            if "or" in q and tail=="space_events":
                d=re.findall(r"\d{4}-\d{2}-\d{2}",q["or"])[0]
                if "gte" in q["or"]: return x["starts_on"]>=d or (x["ends_on"] or "")>=d
                return x["ends_on"] is None or x["ends_on"]<d
            return True
        if m in ("GET","HEAD"):
            found=[x for x in rows if match(x)]
            key={"space_posts":lambda x:x["created_at"],"space_events":lambda x:x["starts_on"],"forum_topics":lambda x:x["last_activity_at"],"forum_replies":lambda x:x["created_at"]}[tail]
            found.sort(key=key, reverse="desc" in q.get("order",""))
            off=int(q.get("offset","0")); found=found[off:off+int(q.get("limit","1000"))]
            if one: return await (js(found[0]) if found else js({"code":"PGRST116","message":"0 rows","details":None,"hint":None},406))
            return await js(found)
        body=r.post_data_json if r.post_data else {}
        if m=="POST":
            assert body.get("tenant_id")==T, body
            assert "author_name" not in body and "reply_count" not in body and "recognised_name" not in body, ("names and counts must never come from the screen",body)
            if not s.may(tail,"add",body): s.denied.append((tail,"add")); return await js({"code":"42501","message":"new row violates row-level security policy"},403)
            row=s.seed(tail, **{**body,"author_user_id":ME,"author_name":"ZZ Dan Founder"})
            if body.get("recognised_employee_id"): row["recognised_name"]={E_BEA:"ZZ Bea Planner",E_CAL:"ZZ Cal Engineer"}.get(body["recognised_employee_id"],"")
            if tail=="forum_replies": s.tally(body["topic_id"])
            s.saves.append((tail,"add",body)); return await js([row],201)
        hit=[x for x in rows if match(x)]
        op="edit" if m=="PATCH" else "remove"
        allowed=[x for x in hit if s.may(tail,op,x)]
        if len(allowed)!=len(hit): s.denied.append((tail,op))
        if m=="PATCH":
            assert not ({"author_user_id","author_name","kind","tenant_id","reply_count"} & set(body)), body
            for x in allowed: x.update(body); x["version"]+=1; x["edited_at"]=s.stamp()
            s.saves.append((tail,"edit",body)); return await js(allowed)
        for x in allowed:
            rows.remove(x)
            if tail=="forum_topics": s.rows["forum_replies"]=[y for y in s.rows["forum_replies"] if y["topic_id"]!=x["id"]]
            if tail=="forum_replies": s.tally(x["topic_id"])
        s.saves.append((tail,"remove",q.get("id"))); return await js(allowed)
    def tally(s, topic):
        rs=[y for y in s.rows["forum_replies"] if y["topic_id"]==topic]
        for t in s.rows["forum_topics"]:
            if t["id"]==topic: t["reply_count"]=len(rs); t["last_activity_at"]=max([t["created_at"]]+[y["created_at"] for y in rs])

async def open_page(b, world, path=""):
    c=await isolated_context(b, viewport={"width":W,"height":1800 if W==1280 else 844})
    await c.route("**/*", world.handle)
    page=await c.new_page(); page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await page.goto(f"{B}/t/{T}{path}", wait_until="domcontentloaded")
    return c, page
async def fits(page): assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "the page scrolls sideways"
def clean(w):
    assert not w.denied, ("the screen offered something the rules refuse", w.denied)
    assert not w.mk.refused, w.mk.refused

async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(headless=True)
    page=None
    try:
      # ---- 1. before the database change: Home still works
      w=World(on=False); c,page=await open_page(b,w)
      await expect(page.get_by_role("heading",level=1,name="Welcome, ZZ",exact=True)).to_be_visible()
      await expect(page.get_by_text("aren't switched on yet")).to_be_visible()
      await expect(page.get_by_role("heading",name="Latest")).to_have_count(0); await expect(page.get_by_role("heading",name="Knowledge Forums")).to_have_count(0)
      await page.get_by_role("link",name="My Day Overview",exact=True).click()
      await expect(page.get_by_role("heading",level=1,name="My Day",exact=True)).to_be_visible(); await expect(page.get_by_role("heading",name="Planned Work")).to_be_visible()
      await expect(page).to_have_url(f"{B}/t/{T}/day")
      ok("before the change: Home greets the person, says quietly what isn't on, and My Day is one link away with its cards")
      await page.goto(f"{B}/t/{T}/forums", wait_until="domcontentloaded")
      await expect(page.get_by_text("Our Space isn't switched on yet")).to_be_visible(); await expect(page.get_by_role("button",name="Start A Discussion")).to_have_count(0)
      assert not w.saves; ok("before the change: Knowledge Forums explains itself and offers nothing to save")
      await c.close()
      w=World(role="employee",founder=False,on=False); c,page=await open_page(b,w)
      await expect(page.get_by_role("link",name="My Day Overview",exact=True)).to_be_visible(); await expect(page.get_by_text("switched on")).to_have_count(0)
      ok("before the change: an employee sees only the greeting and the way to My Day"); await c.close()

      # ---- 2. the founder, first use
      w=World(); c,page=await open_page(b,w)
      await expect(page.get_by_role("heading",name="Latest")).to_be_visible()
      await expect(page.get_by_role("region",name="From The Founder")).to_have_count(0)
      await expect(page.get_by_text("Nothing has been shared yet.")).to_be_visible()
      await expect(page.get_by_text("No events are planned yet.")).to_be_visible()
      await expect(page.get_by_text("No discussions yet. Yours could be the first.")).to_be_visible()
      await expect(page.get_by_role("link",name="Start The First Discussion")).to_be_visible()
      nav=page.get_by_role("navigation",name=re.compile("main",re.I)).first
      await fits(page); ok("first use: welcoming empty states, no founder block, no tiles or figures")
      await page.get_by_role("button",name="Write a note from the founder").click()
      f=page.get_by_role("form",name="Write a note from the founder")
      await f.get_by_label("Heading").fill("  A <b>big</b> thank you  ")
      await f.get_by_label("Your Note").fill("Line one <script>alert(1)</script>\n\n\n\n\nLine two")
      await f.get_by_role("button",name="Publish Note").click()
      note=page.get_by_role("region",name="From The Founder")
      await expect(note.get_by_role("heading",name="A <b>big</b> thank you",exact=True)).to_be_visible()
      await expect(note.get_by_text("ZZ Dan Founder, Founder",exact=True)).to_be_visible()
      await expect(note.get_by_text("Line one <script>alert(1)</script>")).to_be_visible()
      assert await page.locator("section script, section b").count()==0
      sent=[x for x in w.saves if x[0]=="space_posts"][-1][2]
      assert sent["kind"]=="founder_note" and sent["title"]=="A <b>big</b> thank you" and sent["body"]=="Line one <script>alert(1)</script>\n\nLine two", sent
      ok("the founder publishes a note; it is signed with the name the database holds, and markup stays plain text")
      await page.reload(wait_until="domcontentloaded")
      note=page.get_by_role("region",name="From The Founder")
      await expect(note.get_by_text("ZZ Dan Founder, Founder",exact=True)).to_be_visible(); ok("the note is still there after a reload")
      await note.get_by_role("button",name="Edit the founder's note").click()
      f=page.get_by_role("form",name=re.compile("^Edit "))
      await f.get_by_label("Your Note").fill("Shorter words."); await f.get_by_role("button",name="Save Changes").click()
      await expect(page.get_by_role("region",name="From The Founder").get_by_text("Shorter words.")).to_be_visible()
      await expect(page.get_by_role("region",name="From The Founder").get_by_text("· edited")).to_be_visible(); ok("the founder edits the note and it is marked as edited")

      # ---- 3. updates, recognition and events
      for kind,title in (("News","ZZ New office"),("Achievement","ZZ Award shortlist"),("Project Update","ZZ Depot handover"),("Community","ZZ Charity run")):
        await page.get_by_role("button",name="Share An Update").click()
        f=page.get_by_role("form",name="Share an update")
        await f.get_by_label("Type").select_option(label=kind); await f.get_by_label("Title").fill(title); await f.get_by_label("Details").fill(f"{title} details.")
        await f.get_by_role("button",name="Share",exact=True).click()
        await expect(page.get_by_role("article",name=title)).to_be_visible()
      await page.get_by_role("button",name="Share An Update").click()
      f=page.get_by_role("form",name="Share an update"); await f.get_by_label("Type").select_option(label="Recognition")
      await f.get_by_role("button",name="Share",exact=True).click()
      await f.get_by_label("What For").fill("ZZ Above and beyond"); await f.get_by_label("Details").fill("Thank you."); await f.get_by_role("button",name="Share",exact=True).click()
      await expect(f.get_by_role("alert")).to_have_text("Choose the colleague you'd like to recognise.")
      await f.get_by_label("Colleague").select_option(label="ZZ Cal Engineer"); await f.get_by_role("button",name="Share",exact=True).click()
      await expect(page.get_by_role("article",name="ZZ Above and beyond").get_by_text("Recognition · ZZ Cal Engineer")).to_be_visible()
      latest=page.get_by_role("region",name="Latest")
      await expect(latest.get_by_role("article")).to_have_count(3)
      await expect(latest.get_by_role("article")).to_have_text([re.compile("ZZ Above and beyond"),re.compile("ZZ Charity run"),re.compile("ZZ Depot handover")])
      ok("news, an achievement, project and community updates and recognition are shared; Home keeps to the newest three")
      for title,day in (("ZZ Away Day","2027-03-12"),("ZZ CPD Talk","2027-01-20"),("ZZ Summer Social","2027-07-09"),("ZZ Planning Forum","2027-02-03")):
        await page.get_by_role("button",name="Add An Event").click()
        f=page.get_by_role("form",name="Add an event"); await f.get_by_label("Event",exact=True).fill(title); await f.get_by_label("Date",exact=True).fill(day)
        if title=="ZZ Away Day": await f.get_by_label("Last Day (Optional)").fill("2027-03-13"); await f.get_by_label("Where (Optional)").fill("ZZ Leeds")
        await f.get_by_role("button",name="Add Event",exact=True).click()
        await expect(f).to_have_count(0)
      events=page.get_by_role("region",name="Coming Up")
      await expect(events.get_by_role("heading",level=3)).to_have_text(["ZZ CPD Talk","ZZ Planning Forum","ZZ Away Day"])
      await expect(events.get_by_text("Fri 12 – Sat 13 Mar 2027 · ZZ Leeds")).to_be_visible(); await expect(events.get_by_text("Wed 20 Jan 2027")).to_be_visible()
      await fits(page); ok("events are added; Home shows the next three with UK dates, soonest first")
      await page.screenshot(path=f"/tmp/browser/our-space/home-{W}.png", full_page=True)
      await latest.get_by_role("link",name="See all updates").click()
      await expect(page.get_by_role("heading",level=1,name="Company Updates")).to_be_visible(); await expect(page.get_by_role("article")).to_have_count(5)
      await page.get_by_label("Show").select_option(label="Achievement")
      await expect(page.get_by_role("article")).to_have_count(1); await expect(page).to_have_url(re.compile(r"kind=achievement"))
      await page.get_by_role("button",name="Edit ZZ Award shortlist").click()
      f=page.get_by_role("form",name="Edit ZZ Award shortlist"); await f.get_by_label("Title").fill("ZZ Award won"); await f.get_by_role("button",name="Save Changes").click()
      await expect(page.get_by_role("article",name="ZZ Award won")).to_be_visible()
      await page.get_by_role("button",name="Remove ZZ Award won").click()
      await expect(page.get_by_text("Nothing has been shared under Achievement yet.")).to_be_visible()
      await fits(page); ok("Company Updates lists everything, filters by type in the address, and a manager edits and removes an update")
      await page.goto(f"{B}/t/{T}/events", wait_until="domcontentloaded")
      await expect(page.get_by_role("heading",level=3)).to_have_count(4)
      await page.get_by_role("button",name="Edit ZZ Summer Social").click()
      f=page.get_by_role("form",name="Edit ZZ Summer Social"); await f.get_by_label("Last Day (Optional)").fill("2027-07-01"); await f.get_by_role("button",name="Save Event").click()
      await expect(f.get_by_role("alert")).to_have_text("The last day can't be before the first.")
      await f.get_by_label("Last Day (Optional)").fill(""); await f.get_by_label("Time (Optional)").fill("18:00"); await f.get_by_role("button",name="Save Event").click()
      await expect(page.get_by_text("Fri 9 Jul 2027 · 18:00")).to_be_visible()
      await page.get_by_role("button",name="Remove ZZ Summer Social").click(); await expect(page.get_by_role("heading",level=3)).to_have_count(3)
      await page.get_by_role("link",name="See past events").click(); await expect(page.get_by_text("There are no past events.")).to_be_visible()
      await fits(page); ok("Events lists what's coming, refuses an end before the start, and a manager edits and removes an event")

      # ---- 4. Knowledge Forums
      await page.goto(f"{B}/t/{T}", wait_until="domcontentloaded")
      await page.get_by_role("link",name="Start The First Discussion").click()
      await expect(page.get_by_text("Welcome To The Knowledge Forums")).to_be_visible()
      await expect(page.get_by_label("Category").locator("option")).to_have_text(["All Categories","Planning & Project Controls","Asta & P6","NEC & JCT","Lessons Learned","General"])
      await page.get_by_role("button",name="Start A Discussion").click()
      f=page.get_by_role("form",name="Start a discussion")
      await f.get_by_label("Category").select_option(label="Asta & P6"); await f.get_by_label("Title").fill("ZZ Baseline comparison in P6")
      await f.get_by_label("Your Question Or Contribution").fill("How do you compare <two> baselines?"); await f.get_by_role("button",name="Start Discussion").click()
      await expect(page.get_by_role("heading",level=1,name="ZZ Baseline comparison in P6")).to_be_visible()
      await expect(page.get_by_text("How do you compare <two> baselines?")).to_be_visible(); await expect(page.get_by_text("Nobody has replied yet.")).to_be_visible()
      await expect(page.get_by_text("ZZ Dan Founder · 27 Dec 2026")).to_be_visible()
      ok("a discussion is started in a category and opens with its author and date")
      topic=w.rows["forum_topics"][0]["id"]
      w.seed("forum_replies", topic_id=topic, body="ZZ Use the claim digger."); w.tally(topic)
      await page.get_by_role("textbox",name="Add A Reply").fill("ZZ Thanks, that worked."); await page.get_by_role("button",name="Post Reply").click()
      await expect(page.get_by_role("heading",name="2 replies",exact=True)).to_be_visible()
      mine=page.get_by_role("article",name="Reply from ZZ Dan Founder"); theirs=page.get_by_role("article",name="Reply from ZZ Bea Planner")
      await expect(theirs.get_by_role("button",name=re.compile("^Edit"))).to_have_count(0); await expect(theirs.get_by_role("button",name=re.compile("^Remove"))).to_have_count(1)
      await mine.get_by_role("button",name=re.compile("^Edit")).click()
      f=page.get_by_role("form",name="Edit reply"); await f.get_by_label("Your Reply").fill("ZZ Thanks, solved."); await f.get_by_role("button",name="Save Reply").click()
      await expect(page.get_by_role("article",name="Reply from ZZ Dan Founder").get_by_text("ZZ Thanks, solved.")).to_be_visible()
      await theirs.get_by_role("button",name=re.compile("^Remove")).click(); await expect(page.get_by_role("heading",name="1 reply",exact=True)).to_be_visible()
      ok("replies are read and added; the author edits their own; a manager can remove a colleague's reply but not reword it")
      w.seed("forum_topics", category="contracts", title="ZZ NEC4 clause 31 timing", body="When is the first programme due?")
      await page.get_by_role("link",name="Knowledge Forums").first.click()
      rows=page.get_by_role("list",name="Discussions").get_by_role("listitem")
      await expect(rows).to_have_text([re.compile("ZZ NEC4 clause 31 timing"),re.compile("ZZ Baseline comparison in P6")])   # latest activity first
      await expect(rows.nth(1)).to_contain_text("1 reply · last activity 27 Dec 2026")
      await expect(rows.nth(0)).to_contain_text("NEC & JCT"); await expect(rows.nth(0)).to_contain_text("ZZ Bea Planner"); await expect(rows.nth(0)).to_contain_text("No replies yet")
      await page.get_by_label("Search Discussions").fill("clause 31")
      await expect(rows).to_have_count(1); await expect(page).to_have_url(re.compile(r"q=clause"))
      assert any("search_text=like." in a for a in w.asked), "search must run in the database"
      await page.get_by_label("Search Discussions").fill("zzzz nothing"); await expect(page.get_by_text("No Discussions Match")).to_be_visible()
      await page.get_by_label("Search Discussions").fill(""); await expect(rows).to_have_count(2)
      await page.get_by_label("Category").select_option(label="Asta & P6"); await expect(rows).to_have_count(1); await expect(page).to_have_url(re.compile(r"category=software"))
      await fits(page); await page.screenshot(path=f"/tmp/browser/our-space/forums-{W}.png", full_page=True)
      ok("the forums list shows author, date, reply count and latest activity, and searches and filters by category")
      await rows.first.get_by_role("link").click()
      await page.get_by_role("button",name="Edit this discussion").click()
      f=page.get_by_role("form",name="Edit discussion"); await f.get_by_label("Title").fill("ZZ Baseline comparison"); await f.get_by_role("button",name="Save Discussion").click()
      await expect(page.get_by_role("heading",level=1,name="ZZ Baseline comparison",exact=True)).to_be_visible()
      await page.get_by_role("button",name="Remove this discussion").click()
      await expect(page.get_by_role("heading",level=1,name="Knowledge Forums")).to_be_visible(); assert not w.rows["forum_replies"]
      ok("the author edits and removes their own discussion, with its replies")
      before=len(w.asked); await page.goto(f"{B}/t/{T}/forums/not-a-discussion", wait_until="domcontentloaded")
      await expect(page.get_by_text("This Discussion Isn't Available")).to_be_visible(); assert not any("forum_" in a for a in w.asked[before:])
      ok("a broken discussion link says so without asking the database")
      await page.goto(f"{B}/t/{T}", wait_until="domcontentloaded")
      await expect(page.get_by_role("region",name="Knowledge Forums").get_by_role("link",name=re.compile("ZZ NEC4 clause 31 timing"))).to_be_visible()
      await expect(page.get_by_role("link",name="Open Knowledge Forums")).to_be_visible()
      ok("Home shows the latest active discussion in one compact forums entry")
      clean(w); await c.close()

      # ---- 5. an employee
      w=World(role="employee",founder=False)
      w.seed("space_posts",kind="founder_note",title="ZZ Founder words",body="ZZ note body",author_name="ZZ Other Owner")
      w.seed("space_posts",kind="news",title="ZZ News item",body="ZZ b"); thanks=w.seed("space_posts",kind="recognition",title="ZZ Thanks Dan",body="ZZ b",recognised_name="ZZ Dan Founder")
      t=w.seed("forum_topics",category="lessons",title="ZZ Lesson on float",body="ZZ b"); w.seed("forum_replies",topic_id=t["id"],body="ZZ reply"); w.tally(t["id"])
      c,page=await open_page(b,w)
      note=page.get_by_role("region",name="From The Founder")
      await expect(note.get_by_text("ZZ Other Owner, Founder",exact=True)).to_be_visible()
      await expect(note.get_by_role("button")).to_have_count(0); await expect(page.get_by_role("button",name=re.compile("note",re.I))).to_have_count(0)
      await expect(page.get_by_role("button",name=re.compile("^(Edit|Remove) "))).to_have_count(0)
      await expect(page.get_by_role("heading",name="Coming Up")).to_have_count(0); await expect(page.get_by_role("button",name="Add An Event")).to_have_count(0)
      await expect(page.get_by_role("button",name="Share An Update")).to_have_count(0)
      await page.get_by_role("button",name="Recognise A Colleague").click()
      f=page.get_by_role("form",name="Recognise a colleague"); await expect(f.get_by_label("Type")).to_have_count(0)
      await f.get_by_label("Colleague").select_option(label="ZZ Bea Planner"); await f.get_by_label("What For").fill("ZZ Great handover"); await f.get_by_label("Details").fill("Thanks.")
      await f.get_by_role("button",name="Share",exact=True).click()
      await expect(page.get_by_role("article",name="ZZ Great handover")).to_be_visible()
      await expect(page.get_by_role("button",name=re.compile("^(Edit|Remove) "))).to_have_count(0)   # Home stays uncluttered: controls live on Company Updates
      await page.get_by_role("link",name="See all updates").click()
      own=page.get_by_role("article",name="ZZ Great handover")
      await expect(own.get_by_role("button",name="Edit ZZ Great handover")).to_be_visible(); await expect(own.get_by_role("button",name="Remove ZZ Great handover")).to_be_visible()
      await expect(page.get_by_role("article",name="ZZ Thanks Dan").get_by_role("button")).to_have_count(0)
      await expect(page.get_by_role("article",name="ZZ News item").get_by_role("button")).to_have_count(0)
      ok("an employee reads everything, cannot write or change the founder's note, news or events, and can recognise a colleague and manage their own")
      await page.goto(f"{B}/t/{T}/events", wait_until="domcontentloaded")
      await expect(page.get_by_text("They'll appear here as soon as one is added.")).to_be_visible(); await expect(page.get_by_role("button",name=re.compile("Event|^Edit|^Remove"))).to_have_count(0)
      await page.goto(f"{B}/t/{T}/forums/{t['id']}", wait_until="domcontentloaded")
      await expect(page.get_by_role("heading",level=1,name="ZZ Lesson on float")).to_be_visible()
      await expect(page.get_by_role("button",name=re.compile("^(Edit|Remove) "))).to_have_count(0)
      await page.get_by_role("textbox",name="Add A Reply").fill("ZZ My view."); await page.get_by_role("button",name="Post Reply").click()
      await expect(page.get_by_role("article",name="Reply from ZZ Dan Founder").get_by_role("button")).to_have_count(2)
      await expect(page.get_by_role("article",name="Reply from ZZ Bea Planner").get_by_role("button")).to_have_count(0)
      ok("an employee replies and manages only their own reply; no moderation controls, no event controls")
      clean(w); await c.close()

      # ---- 6. an Owner/Admin who is not the founder, and an empty founder slot
      w=World(role="owner_admin",founder=False); c,page=await open_page(b,w)
      await expect(page.get_by_role("heading",name="Latest")).to_be_visible()
      await expect(page.get_by_role("region",name="From The Founder")).to_have_count(0); await expect(page.get_by_role("button",name=re.compile("founder",re.I))).to_have_count(0)
      await page.get_by_role("button",name="Share An Update").click()
      await expect(page.get_by_role("form",name="Share an update").get_by_label("Type").locator("option")).to_have_text(["News","Achievement","Recognition","Project Update","Community"])
      w.seed("space_posts",kind="founder_note",title="ZZ Founder words",body="ZZ b",author_name="ZZ Other Owner"); await page.reload(wait_until="domcontentloaded")
      await expect(page.get_by_role("region",name="From The Founder").get_by_role("button")).to_have_count(0)
      ok("another Owner/Admin gets no founder controls and no founder option; with no note there is no founder block at all")
      await expect(page.get_by_text("Our Space",exact=True).first).to_be_visible()
      if W>=1280: await expect(page.get_by_role("navigation",name="Main").get_by_role("link")).to_have_text(["Home","Projects","Resources","People","My Space","Business"])
      ok("the band above the page reads Our Space and the main menu is unchanged")
      clean(w); await c.close(); page=None
      print(f"{passed} scenarios passed at {W}px; nothing reached the database")
    except Exception:
      if page:
        try: print(await page.locator("body").aria_snapshot())
        except Exception: pass
      raise
    finally: await b.close()
asyncio.run(main())
