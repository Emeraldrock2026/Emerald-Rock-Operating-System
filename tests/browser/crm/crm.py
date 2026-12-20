import asyncio, sys, json, re
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from mocks import Mock, T, B
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
ok=0
def passed(msg):
    global ok; ok+=1; print("PASS", msg)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        mk=Mock(); await page.route("**/*", mk.handle)
        page.on("console", lambda m: m.type=="error" and print("CONSOLE", m.text[:300]))
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:500]))
        try:
            # --- from a CRM client profile
            await page.goto(f"{B}/t/{T}/clients")
            link=page.get_by_role("table").get_by_role("link",name="D Morgan",exact=True); await expect(link).to_be_visible(timeout=20000); await link.click()
            await expect(page.get_by_role("heading",name="D Morgan")).to_be_visible(timeout=15000)
            await page.get_by_role("main").get_by_role("button",name="Create proposal").click()
            d=page.get_by_role("dialog"); await expect(d.get_by_text("There are no open opportunities with this client yet.")).to_be_visible(timeout=15000); passed("client chooser opens, nothing saved")
            assert not mk.calls
            await d.get_by_role("button",name="Start a new opportunity").click()
            d=page.get_by_role("dialog",name="Add opportunity")
            await expect(d.locator("#opp-client")).to_have_value(re.compile(r"^[0-9a-f-]{36}$")); cid=await d.locator("#opp-client").input_value()
            await expect(d.locator("#opp-client option:checked")).to_have_text("D Morgan"); passed("client preselected from profile")
            # new contact for that client, with a refused email first
            await d.get_by_role("button",name="New contact").click()
            await d.get_by_label("Name").fill("ZZ New Contact"); await d.get_by_label("Email (optional)").fill("bad@nowhere")
            await d.get_by_role("button",name="Add contact").click()
            await expect(d.get_by_role("alert")).to_contain_text("full email address"); passed("bad email explained, nothing sent"); assert not mk.calls
            await d.get_by_label("Email (optional)").fill("zz@example.com"); await d.get_by_label("Email (optional)").press("Enter")
            await expect(d.locator("#opp-contact option:checked")).to_have_text("ZZ New Contact", timeout=10000); passed("new contact added and selected (Enter did not submit the opportunity)")
            c=mk.calls[-1]; assert c[0]=="client_contacts" and c[1]["client_id"]==cid and c[1]["tenant_id"]==T, c
            assert [x[0] for x in mk.calls]==["client_contacts"]; passed("contact linked to the chosen client and business")
            # submit with no title -> inline error, no save
            await d.get_by_role("button",name="Add and start proposal").click()
            await expect(d.get_by_text("Give the opportunity a title.")).to_be_visible(); assert "save_opportunity" not in [x[0] for x in mk.calls]; passed("missing title explained")
            # server refusal is shown in words
            mk.fail["rpc/save_opportunity"]={"code":"P0001","message":"OPP_CONTACT: contact does not belong","details":None,"hint":None}
            await d.get_by_label("Title").fill("ZZ client tender"); await d.get_by_role("button",name="Add and start proposal").click()
            await expect(page.get_by_text("That contact doesn't belong to this client.")).to_be_visible(timeout=10000); await expect(d).to_be_visible(); passed("refused save shows a plain reason and keeps the form")
            mk.fail.clear()
            await d.get_by_role("button",name="Add and start proposal").click()
            await expect(page).to_have_url(re.compile(r"/proposal$"), timeout=15000)
            sv=[x for x in mk.calls if x[0]=="save_opportunity"][-1][1]; kid=[x for x in mk.contacts][-1]["id"]
            assert sv["_data"]["client_id"]==cid and sv["_data"]["contact_id"]==kid and sv["_tenant"]==T; passed("opportunity saved against the profile's client and the new contact")
            await expect(page.get_by_role("region",name="Opportunity")).to_contain_text("D Morgan · ZZ New Contact", timeout=20000)
            await expect(page.get_by_label("For the attention of (optional)")).to_have_value("ZZ New Contact"); passed("editor opens prefilled with client and contact")
            # --- from Opportunities with a brand-new client
            await page.goto(f"{B}/t/{T}/opportunities"); await page.get_by_role("button",name="Add opportunity").click()
            d=page.get_by_role("dialog",name="Add opportunity")
            await expect(d.get_by_role("button",name="New contact")).to_be_disabled()
            await d.get_by_role("button",name="New client").click()
            mk.fail["clients"]={"code":"23505","message":'duplicate key value violates unique constraint "clients_tenant_name_idx"',"details":None,"hint":None}
            await d.get_by_label("Name").fill("D Morgan"); await d.get_by_role("button",name="Add client").click()
            await expect(d.get_by_role("alert")).to_contain_text("A client with that name already exists."); passed("duplicate client name explained")
            mk.fail.clear(); await d.get_by_label("Name").fill("ZZ Quick Client"); await d.get_by_role("button",name="Add client").click()
            await expect(d.locator("#opp-client option:checked")).to_have_text("ZZ Quick Client", timeout=10000); passed("new client added and selected")
            await expect(d.locator("#opp-contact")).to_have_value("")
            await d.get_by_label("Title").fill("ZZ quick tender"); await d.get_by_role("button",name="Add opportunity",exact=True).click()
            await expect(page.get_by_role("list",name="Opportunities").get_by_text("ZZ Quick Client")).to_be_visible(timeout=10000); passed("pipeline refreshed with the new opportunity and its client")
            sv=[x for x in mk.calls if x[0]=="save_opportunity"][-1][1]; assert sv["_data"]["client_id"]==mk.clients[-1]["id"]; passed("opportunity linked to the new client")
            # client filter in the chooser
            await page.get_by_role("main").get_by_role("button",name="Create proposal").click(); ch=page.get_by_role("dialog")
            await expect(ch.get_by_role("link",name="Start proposal: ZZ quick tender")).to_be_visible(); await expect(ch.get_by_role("link",name="Start proposal: ZZ client tender")).to_be_visible(); passed("chooser lists both open opportunities")
        except Exception as e:
            print("FAIL", str(e).split("Call log")[0][:500]); print((await page.get_by_role("dialog").first.aria_snapshot())[:2500] if await page.get_by_role("dialog").count() else (await page.locator("main").aria_snapshot())[:2500])
        print(f"width {W}: {ok} passed; BLOCKED", mk.blocked, [c[0] for c in mk.calls]); await page.unroute_all(behavior="ignoreErrors"); await b.close()
asyncio.run(main())
