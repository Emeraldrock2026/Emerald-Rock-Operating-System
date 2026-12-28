"""The optional SharePoint Folder question and the team reminder in Confirm Appointment (enquiry to project). Fully mocked
(../strict.py, records from ../crm/enquiry.py): sign-in, the business and every answer are made up, nothing is written to
the database and no request ever goes to Microsoft.
Run: python3 tests/browser/sharepoint-link/appointment.py"""
import asyncio, sys, os
ROOT="/dev-server/tests/browser"
for d in ("", "crm"): sys.path.insert(0, os.path.join(ROOT, d))
sys.argv=sys.argv[:1]
from playwright.async_api import async_playwright, expect
from strict import isolated_context, T, B, U
import enquiry
NEW=U(991); O2=enquiry.O2
TIDY="https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9001"
SHARING="https://zzfictional.sharepoint.com/:f:/s/Projects/EaBcDeFgHiJkLmNoPq?e=AbC123"
def world():
    mk=enquiry.world(); mk.confirmed=[]; mk.links=[]
    def confirm(b):
        assert b["_tenant"]==T and b["_opportunity"]==O2 and b["_confirmed"] is True and "_sector" not in b, b
        assert not any("sharepoint" in str(v).lower() for v in b.values()), b
        mk.confirmed.append(b); o=next(x for x in mk.opps if x["id"]==O2); o.update(stage="won",project_id=NEW,version=o["version"]+1); return NEW
    def patch(q,b):
        assert set(b)=={"sharepoint_folder_url"} and q.get("tenant_id")==[f"eq.{T}"] and q.get("id")==[f"eq.{NEW}"], (q,b)
        assert mk.confirmed, "the link was saved before the project existed"
        mk.links.append(b["sharepoint_folder_url"]); return [{"id":NEW}]
    mk.rpcs["confirm_opportunity_appointment"]=confirm; mk.patches["projects"]=patch
    return mk
passed=0
def ok(m):
    global passed; passed+=1; print("PASS",m)
async def dialog(b, mk, w):
    ctx=await isolated_context(b, viewport={"width":w,"height":1800 if w>500 else 844}); await ctx.route("**/*", mk.handle)
    page=await ctx.new_page(); mk.outside=[]
    page.on("request", lambda r: mk.outside.append(r.url) if "sharepoint.com" in r.url else None)
    await page.goto(f"{B}/t/{T}/opportunities/{O2}?act=appoint", wait_until="domcontentloaded")
    dlg=page.get_by_role("dialog"); await expect(dlg.get_by_role("heading",name="Confirm Appointment",exact=True)).to_be_visible(timeout=60000)
    box=dlg.get_by_label("SharePoint Folder Link (Optional)",exact=True); await expect(box).to_be_visible()
    await expect(dlg.get_by_text("ZZT-26-9001-RES-TND")).to_be_visible()
    await dlg.get_by_label("Project Start",exact=True).fill("2027-02-01"); await dlg.get_by_label("Planned Finish",exact=True).fill("2027-06-30")
    await dlg.get_by_label("Final agreed fee excl. VAT (£)",exact=True).fill("12000"); await dlg.get_by_label("Budget Hours",exact=True).fill("96")
    await dlg.get_by_role("checkbox").check()
    return ctx,page,dlg,box
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        for w in (1280,390):
            mk=world(); ctx,page,dlg,box=await dialog(b,mk,w)
            try:
                note=dlg.get_by_role("note")
                await expect(note).to_contain_text("is not added to the project team automatically"); await expect(note).to_contain_text("The client contact stays on the enquiry.")
                assert await page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "the page scrolls sideways"
                ok(f"{w}: the form says the lead still needs adding to the project team and the contact stays on the enquiry")
                await dlg.get_by_role("button",name="Confirm And Create Project",exact=True).click()
                await expect(page.get_by_text("Appointment confirmed. The project has been created as a draft.")).to_be_visible()
                assert len(mk.confirmed)==1 and mk.links==[] and mk.outside==[], (mk.confirmed,mk.links,mk.outside)
                c=mk.confirmed[0]; assert (c["_project_name"],c["_start_date"],c["_finish_date"],float(c["_final_fee"]),float(c["_budget_hours"]))==("ZZ Dock road tender","2027-02-01","2027-06-30",12000.0,96.0), c
                ok(f"{w}: leaving the link blank skips it: one appointment with the typed name, dates, fee and hours, nothing saved or requested about SharePoint")
            except Exception:
                print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
            mk=world(); ctx,page,dlg,box=await dialog(b,mk,w)
            try:
                await box.fill(SHARING); await dlg.get_by_role("button",name="Confirm And Create Project",exact=True).click()
                await expect(dlg.get_by_role("alert").filter(has_text="sharing link")).to_be_visible()
                await expect(dlg.get_by_role("heading",name="Confirm Appointment",exact=True)).to_be_visible()
                assert mk.confirmed==[] and mk.links==[] and next(x for x in mk.opps if x["id"]==O2)["stage"]=="pricing", (mk.confirmed,mk.links)
                ok(f"{w}: a sharing link is refused with a reason and the enquiry is not converted")
                await box.fill(TIDY); await dlg.get_by_role("button",name="Confirm And Create Project",exact=True).click()
                await expect(page.get_by_text("Appointment confirmed. The project has been created as a draft.")).to_be_visible()
                assert len(mk.confirmed)==1 and mk.links==[TIDY] and mk.outside==[], (mk.confirmed,mk.links,mk.outside)
                ok(f"{w}: a folder address is saved once, against the project the appointment created, after it exists, with no request to SharePoint")
            except Exception:
                print(await page.locator("body").aria_snapshot()); raise
            finally: await ctx.close()
        await b.close()
    print(f"{passed} appointment checks passed; every record was a made-up fixture")
asyncio.run(main())
