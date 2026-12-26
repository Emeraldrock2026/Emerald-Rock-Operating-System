"""Annual leave: the 25-day standard allowance as a starting point, figures in days as well as hours, and the honest note about half days.
Sign-in is synthetic and every read and save is answered from made-up people (../strict.py); the handler is installed before the first
page is opened, so nothing reaches the database. Run: python3 tests/browser/people/leave_allowance.py [1280|390]."""
import asyncio, sys, os, re, datetime
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, "/dev-server/tests/browser")
from playwright.async_api import async_playwright, expect
from strict import isolated_context, Strict, T, B, U
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
OUT="/tmp/browser/leave-allowance"; os.makedirs(OUT, exist_ok=True)
TOTAL=5; ok=0
def passed(m):
    global ok; ok+=1; print("PASS",m)
YEAR=datetime.date.today().year
FULL8,FULL75,PART,NONE=U(21),U(22),U(23),U(24)
P=lambda i,name,user=None:{"id":i,"full_name":name,"job_title":"ZZ Planner","email":None,"active":True,"user_id":user,"version":1}
PAT=lambda e,h:{"id":U(500+len(h)),"employee_id":e,"effective_from":"2020-01-01",**dict(zip(["mon_hours","tue_hours","wed_hours","thu_hours","fri_hours","sat_hours","sun_hours"],h))}
class World(Strict):
    def __init__(s, role="owner_admin"):
        super().__init__(role=role, commercial=role=="owner_admin")
        s.people=[P(U(11),"ZZ Alex Owner",U(91)),P(FULL8,"ZZ Fay Fulltime"),P(FULL75,"ZZ Sol Seven"),P(PART,"ZZ Pat Parttime"),P(NONE,"ZZ Nia Nopattern")]
        s.patterns=[PAT(U(11),[8,8,8,8,8,0,0]),PAT(FULL8,[8,8,8,8,8,0,0]),PAT(FULL75,[7.5,7.5,7.5,7.5,7.5,0,0]),PAT(PART,[8,8,8,0,0,0,0])]
        # An existing contractual period for Sol: 30 days at 7.5 h for this year, with 15 h booked. It must never be altered.
        s.periods={FULL75:[{"id":U(601),"starts_on":f"{YEAR}-01-01","ends_on":f"{YEAR}-12-31","entitlement_hours":225,"note":"ZZ contract","version":3}]}
        s.requests={FULL75:[{"id":U(701),"period_id":U(601),"starts_on":f"{YEAR}-02-02","ends_on":f"{YEAR}-02-03","hours":15,"status":"approved","note":"","decision_note":"","requested_at":f"{YEAR}-01-05T09:00:00Z","decided_at":None,"version":1}]}
        emp=lambda q: q.get("employee_id",["eq."])[0][3:]
        s.tables.update({"employees":lambda q,u:[p for p in s.people if p["user_id"]==U(91)][:1] if "user_id" in q else s.people,
            "working_patterns":lambda q,u:s.patterns,"leave_periods":lambda q,u:s.periods.get(emp(q),[]),"leave_requests":lambda q,u:s.requests.get(emp(q),[]),"calendar_closures":lambda q,u:[]})
        s.posts["leave_periods"]=s.add_period
        s.rpcs["sickness_records"]=lambda b:{"records":[],"events":[]}
    def add_period(s,b):
        assert s.role=="owner_admin" and set(b)=={"starts_on","ends_on","entitlement_hours","note","tenant_id","employee_id"} and b["tenant_id"]==T, b
        row={"id":U(650+len(s.called("leave_periods"))),"starts_on":b["starts_on"],"ends_on":b["ends_on"],"entitlement_hours":b["entitlement_hours"],"note":b["note"],"version":1}
        s.periods.setdefault(b["employee_id"],[]).insert(0,row); return row
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await isolated_context(b, viewport={"width":W,"height":1800 if W>500 else 900})
        w=World(); await ctx.route("**/*", w.handle)   # before any page is opened
        page=await ctx.new_page(); errors=[]; page.on("pageerror", lambda e: errors.append(str(e)))
        main_=page.get_by_role("main"); periods=main_.get_by_role("region",name="Leave Periods And Entitlement")
        add=periods.get_by_role("form",name="Add leave period"); use=periods.get_by_role("button",name="Use Standard Allowance",exact=True)
        async def person(e):
            await page.goto(f"{B}/t/{T}/people/{e}?section=leave", wait_until="domcontentloaded"); await expect(periods).to_be_visible(timeout=60000)
        try:
            # 1. Full time at 8 h: nothing is assumed until the button is pressed; then 1 Jan to 31 Dec and 25 × 8 = 200 h, added only on Add Period.
            await person(FULL8)
            await expect(periods.get_by_text("No leave period has been set, so no allowance is assumed")).to_be_visible()
            await expect(periods.get_by_text("Standard allowance: 25 days for a full-time full year, 1 January to 31 December.")).to_be_visible()
            await expect(periods.get_by_text("Bank holidays are separate from the 25 days")).to_be_visible()
            await expect(periods.get_by_text(re.compile("part-time or part-year entitlement is worked out, and carry-over have not been confirmed"))).to_be_visible()
            await expect(add.get_by_label("Entitlement (Hours)")).to_have_value("")
            await use.scroll_into_view_if_needed(); await expect(use).to_be_in_viewport(ratio=1); await use.click()
            await expect(add.get_by_label("Period Starts")).to_have_value(f"{YEAR}-01-01"); await expect(add.get_by_label("Period Ends")).to_have_value(f"{YEAR}-12-31")
            await expect(add.get_by_label("Entitlement (Hours)")).to_have_value("200")
            await expect(periods.get_by_role("status")).to_have_text("Filled in 25 days at 8 h a day = 200 h. Check it against the contract before adding.")
            assert not w.called("leave_periods"), w.calls
            if W<500: assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "the leave page scrolls sideways on a phone"
            await page.screenshot(path=f"{OUT}/standard-{W}.png")
            await add.get_by_role("button",name="Add Period",exact=True).click()
            row=periods.get_by_role("listitem",name=f"Leave period 01/01/{YEAR} to 31/12/{YEAR}")
            await expect(row).to_contain_text("200 h (25 days) entitlement − 0 h booked − 0 h pending = 200 h (25 days) remaining")
            saved=w.called("leave_periods"); assert len(saved)==1 and saved[0]=={"starts_on":f"{YEAR}-01-01","ends_on":f"{YEAR}-12-31","entitlement_hours":200,"note":"","tenant_id":T,"employee_id":FULL8}, saved
            passed("full time at 8 h: nothing assumed until asked; the standard allowance fills 1 Jan to 31 Dec and 200 h, saved once as 25 days only on Add Period")

            # 2. An existing contractual period is shown in days and never changed; the suggestion moves to the next free year at this person's own day.
            await person(FULL75)
            row=periods.get_by_role("listitem",name=f"Leave period 01/01/{YEAR} to 31/12/{YEAR}")
            await expect(row).to_contain_text("225 h (30 days) entitlement − 15 h booked − 0 h pending = 210 h (28 days) remaining")
            await expect(row.get_by_label("Entitlement (Hours)")).to_have_value("225")
            await expect(main_.get_by_role("region",name="Requests").get_by_text("15 h (2 days)")).to_be_visible()
            await use.click()
            await expect(add.get_by_label("Period Starts")).to_have_value(f"{YEAR+1}-01-01"); await expect(add.get_by_label("Entitlement (Hours)")).to_have_value("187.5")
            await expect(row.get_by_label("Entitlement (Hours)")).to_have_value("225")
            assert len(w.called("leave_periods"))==1 and w.periods[FULL75][0]["entitlement_hours"]==225 and w.periods[FULL75][0]["version"]==3 and not w.refused, (w.calls[-1:], w.refused)
            passed("an existing 30-day contractual period keeps its entitlement and balance; the suggestion is for the next free year at 25 × 7.5 h = 187.5 h and saves nothing")

            # 3. Part time and no working hours: dates only, no hours invented, and the form will not save without an agreed figure.
            await person(PART); await use.click()
            await expect(periods.get_by_role("status")).to_contain_text("working pattern is part time, so no hours are suggested: enter the agreed entitlement")
            await expect(add.get_by_label("Entitlement (Hours)")).to_have_value(""); await expect(add.get_by_label("Period Starts")).to_have_value(f"{YEAR}-01-01")
            await add.get_by_role("button",name="Add Period",exact=True).click()
            await person(NONE); await use.click()
            await expect(periods.get_by_role("status")).to_contain_text("No working hours are set for this person, so no hours are suggested")
            await expect(add.get_by_label("Entitlement (Hours)")).to_have_value("")
            assert len(w.called("leave_periods"))==1, w.called("leave_periods")
            passed("part time or no working hours: only the dates are filled in, no hours are suggested and nothing is saved without an agreed figure")

            # 4. Half days are not offered as if they worked; bank holidays are explained separately.
            note=main_.get_by_role("note")
            await expect(note).to_contain_text("Full days only for now."); await expect(note).to_contain_text("Morning (AM) and afternoon (PM) half days can't be requested yet")
            await expect(main_.get_by_text(re.compile("Bank holidays and company shutdowns held in the working calendar are closure days: they cost no leave"))).to_be_visible()
            await expect(main_.get_by_label(re.compile(r"\bhalf\b|\bAM\b|\bPM\b",re.I))).to_have_count(0)
            passed("half days are stated as not yet available, with no AM or PM control on screen, and bank holidays are explained separately")

            # 5. The person's own page: allowance in hours and days, and a request previewed in full days.
            w.people[0]["id"]=U(11); w.periods[U(11)]=[{"id":U(602),"starts_on":f"{YEAR}-01-01","ends_on":f"{YEAR+1}-12-31","entitlement_hours":200,"note":"","version":1}]
            await page.goto(f"{B}/t/{T}/people/me?section=leave", wait_until="domcontentloaded")
            allow=main_.get_by_role("region",name="Holiday Allowance"); await expect(allow).to_be_visible(timeout=60000)
            await expect(allow).to_contain_text("with days at a full working day of 8 h"); await expect(allow.get_by_text("25 days",exact=True)).to_have_count(2)
            await expect(use).to_be_visible()   # this person is an Owner/Admin
            req=main_.get_by_role("form",name="Request leave")
            mon=datetime.date.today()+datetime.timedelta(days=(7-datetime.date.today().weekday())%7 or 7)
            await req.get_by_label("First Day").fill(mon.isoformat()); await req.get_by_label("Last Day").fill((mon+datetime.timedelta(days=1)).isoformat())
            await expect(req.get_by_role("status")).to_contain_text("This request is 16 h (2 days, each a full day)"); await expect(req.get_by_role("status")).to_contain_text("184 h (23 days) would remain")
            assert len(w.called("leave_periods"))==1 and not w.called("request_leave") and not errors, (w.calls, errors)
            assert w.report()
            passed("My Space shows the allowance in hours and days, and a two-day request previews as 16 h (2 days) leaving 23 days")
        except Exception:
            print("FAILED at", page.url); print((await page.locator("body").aria_snapshot())[:5000]); print(w.calls[-3:], w.refused); await page.screenshot(path=f"{OUT}/failure.png"); raise
        finally: await b.close()
    print(f"{ok} of {TOTAL} checks passed at {W}"); sys.exit(0 if ok==TOTAL else 1)
if __name__=="__main__": asyncio.run(main())
