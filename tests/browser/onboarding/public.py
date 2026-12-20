import asyncio, sys, json, re
from playwright.async_api import async_playwright, expect
from tss import dec, reply
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
B="http://localhost:8080"; TOK="b"*64
ok=0; r_raw=[]
def passed(m):
    global ok; ok+=1; print("PASS",m)
VIEW={"state":"open","business":"ZZ Consultancy","colour":"#0f5c45","kind":"prospect","name":"Pat Lee","company":"ZZ Northgate Ltd","email":"pat@zz-northgate.test","expiresAt":"2027-01-03T12:00:00+00:00","correctionNote":"","previous":None,"companyLookup":False}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await b.new_context(viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        st={"view":VIEW,"submit":{"result":"submitted"},"sent":[],"db":[],"looked":[],"company":{"state":"none"}}
        async def h(route):
            r=route.request
            if "supabase.co" in r.url and "/auth/" not in r.url: st["db"].append(r.url)
            if "/_serverFn/" not in r.url: return await route.continue_()
            d=dec(json.loads(r.post_data)["t"])["data"]; r_raw.append(r.post_data[r.post_data.find("trading_same")-200:][:600]) if "trading_same" in r.post_data else None
            if "form" in d: st["sent"].append(d); body=reply(st["submit"])
            elif "number" in d: st["looked"].append(d["number"]); body=reply(st["company"])
            else: body=reply(st["view"])
            await route.fulfill(status=200, headers={"content-type":"application/json","x-tss-serialized":"true"}, body=body)
        await page.route("**/*", h)
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:400]))
        try:
            await page.goto(f"{B}/onboarding/{TOK}")
            await expect(page.get_by_role("heading",name="Client onboarding form")).to_be_visible(timeout=20000)
            await expect(page.get_by_text("ZZ Consultancy · New prospect")).to_be_visible()
            await expect(page.get_by_label("Registered name of the company to be invoiced")).to_have_value("ZZ Northgate Ltd")
            await expect(page.get_by_role("button",name="Look up at Companies House")).to_have_count(0)
            c1=page.get_by_role("group",name="Contact 1")
            await expect(c1.get_by_label("Full name")).to_have_value("Pat Lee"); await expect(c1.get_by_label("Email")).to_have_value("pat@zz-northgate.test")
            await expect(c1.get_by_label("Primary / project contact")).to_be_checked()
            await expect(page.get_by_label("Proposed payment terms (days from invoice date)")).to_have_value("14"); passed("opens with only the invitation details and 14-day terms")
            await expect(page.get_by_label("Trading address", exact=True)).to_have_count(0)
            # empty submit
            await page.get_by_role("button",name="Submit form").click()
            await expect(page.locator("#ob-problems")).to_contain_text("6 answers need attention")
            for t in ["Enter the project name.","Say whether a purchase order is required.","Enter your role.","Confirm that the information is accurate.","Confirm that you are authorised to provide it.","Confirm that you have read the privacy statement."]:
                await expect(page.get_by_text(t)).to_be_visible()
            assert not st["sent"]; passed("missing essentials are each explained and nothing is sent")
            # fill
            await page.get_by_label("The trading address is the same as the registered address").click()
            await page.get_by_label("Registered address", exact=True).fill("1 High Street\nYork")
            await page.get_by_label("Trading address", exact=True).fill("2 Low Street\nLeeds")
            await page.get_by_label("Company registration number").fill("87654321")
            await page.get_by_role("button",name="Add another contact").click()
            c2=page.get_by_role("group",name="Contact 2")
            await c2.get_by_label("Full name").fill("Sam Roe"); await c2.get_by_label("Email").fill("AP@zz-northgate.test")
            await c2.get_by_label("Accounts payable").click(); await c2.get_by_label("Invoice approver").click()
            await c1.get_by_label("Authorised signatory").click()
            await page.get_by_label("Project name").fill("ZZ Station tender")
            await page.get_by_label("What you would like us to do").fill("Tender planning support")
            await page.locator("#ob-project-sector").click(); await page.get_by_role("option",name="Rail",exact=True).click()
            await page.get_by_label("Tender Planning").click()
            await page.get_by_label("Expected start date").fill("2027-02-01")
            await page.locator("#ob-project-finish_tbc").click(); await expect(page.get_by_label("Expected finish date")).to_be_disabled()
            await page.locator("#ob-commercial-po_required").click(); await page.get_by_role("option",name="Required, but not raised yet").click()
            await expect(page.get_by_label("When do you expect to raise it?")).to_be_visible()
            await page.get_by_label("Email addresses for invoices").fill("ap@zz-northgate.test, nope")
            await page.get_by_label("Your role").fill("Director")
            for i in ["ob-dec-accurate","ob-dec-authorised","ob-dec-privacy"]: await page.locator("#"+i).click()
            await page.get_by_role("button",name="Submit form").click()
            await expect(page.get_by_text('"nope" is not a complete email address.')).to_be_visible(); assert not st["sent"]; passed("a bad invoice email is caught before sending")
            await page.get_by_label("Email addresses for invoices").fill("ap@zz-northgate.test, accounts@zz-northgate.test")
            ov=await page.evaluate("document.documentElement.scrollWidth - window.innerWidth"); assert ov<=1, ov; passed(f"no sideways scrolling at {W}px")
            # server refuses -> shown, answers kept
            st["submit"]={"result":"check","errors":{"entity.invoiced_name":"Enter the registered name of the company to be invoiced."}}
            await page.get_by_role("button",name="Submit form").click()
            await expect(page.get_by_text("Enter the registered name of the company to be invoiced.")).to_be_visible(); await expect(page.get_by_label("Project name")).to_have_value("ZZ Station tender"); passed("a server refusal is shown and answers are kept")
            st["submit"]={"result":"submitted"}
            await page.get_by_role("button",name="Submit form").click()
            await expect(page.get_by_role("heading",name="Thank you. Your form has been received.")).to_be_visible(timeout=15000)
            s=st["sent"][-1]; f=s["form"]; print("SENT", json.dumps({"c":f["commercial"],"d":f["declaration"],"svc":f["project"]["services"],"tok":s["token"]==TOK})[:900]); print("RAW", r_raw[0][:300] if r_raw else "")
            assert s["token"]==TOK and set(f.keys())=={"entity","contacts","project","commercial","declaration"}, f.keys()
            assert f["entity"]["invoiced_name"]=="ZZ Northgate Ltd" and f["entity"]["trading_same"] is False and f["entity"]["trading_address"]=="2 Low Street\nLeeds"
            assert f["contacts"][0]["roles"]==["primary","signer"] and f["contacts"][1]["email"]=="ap@zz-northgate.test" and f["contacts"][1]["roles"]==["accounts","invoice_approver"], f["contacts"]
            assert f["project"]["name"]=="ZZ Station tender" and f["project"]["sector"]=="RAI" and f["project"]["services"]==["TND"] and f["project"]["finish_tbc"] is True and f["project"]["start_date"]=="2027-02-01"
            assert f["commercial"]["po_required"]=="pending" and f["commercial"]["payment_terms_days"]==14
            assert f["declaration"]["accurate"] is True and f["declaration"]["authorised"] is True and f["declaration"]["privacy"] is True and f["declaration"]["role"]=="Director"
            passed("the submitted form carries exactly the five sections with the typed answers")
            assert not st["db"], st["db"]; passed("the client's page never talks to the database directly")
            assert TOK not in (await page.content()); passed("the thank-you page does not repeat the link")
            # corrections
            st["view"]={**VIEW,"correctionNote":"Please add the VAT number.","previous":f}
            await page.goto(f"{B}/onboarding/{TOK}")
            await expect(page.get_by_text("Please add the VAT number.")).to_be_visible(timeout=20000)
            await expect(page.get_by_label("Project name")).to_have_value("ZZ Station tender"); await expect(page.get_by_role("group",name="Contact 2").get_by_label("Full name")).to_have_value("Sam Roe")
            await expect(page.locator("#ob-dec-accurate")).not_to_be_checked(); passed("a correction request shows the note, the earlier answers and asks for the declaration again")
            # Companies House lookup: optional, confirmed before anything is filled, manual entry always possible
            st["view"]={**VIEW,"companyLookup":True}; await page.goto(f"{B}/onboarding/{TOK}")
            lk=page.get_by_role("button",name="Look up at Companies House"); await expect(lk).to_be_disabled(timeout=20000)
            nm=page.get_by_label("Registered name of the company to be invoiced"); ad=page.get_by_label("Registered address",exact=True)
            await page.get_by_label("Company registration number").fill("1234567")
            st["company"]={"state":"found","company":{"number":"01234567","name":"ZZ NORTHGATE BUILD LTD","status":"active","address":"1 High Street\nLeeds\nLS1 1AA"}}
            await lk.click(); g=page.get_by_role("group",name="Company found"); await expect(g).to_contain_text("ZZ NORTHGATE BUILD LTD",timeout=10000); await expect(g).to_contain_text("LS1 1AA")
            await expect(nm).to_have_value("ZZ Northgate Ltd"); await expect(ad).to_have_value(""); assert st["looked"]==["1234567"]
            await g.get_by_role("button",name="Not this company").click(); await expect(nm).to_have_value("ZZ Northgate Ltd"); await expect(page.get_by_text("Nothing was changed.")).to_be_visible()
            await lk.click(); await page.get_by_role("group",name="Company found").get_by_role("button",name="Use these details").click()
            await expect(nm).to_have_value("ZZ NORTHGATE BUILD LTD"); await expect(ad).to_have_value("1 High Street\nLeeds\nLS1 1AA"); await expect(page.get_by_label("Company registration number")).to_have_value("01234567")
            st["company"]={"state":"unavailable"}; await lk.click(); await expect(page.get_by_text("Companies House couldn't be checked just now. Please type the details yourself.")).to_be_visible(timeout=10000)
            await nm.fill("ZZ Typed Ltd"); await expect(nm).to_have_value("ZZ Typed Ltd"); assert not st["db"]; passed("Companies House lookup fills nothing until confirmed, and typing by hand still works when it fails or is off")
            # update kind needs no project
            st["view"]={**VIEW,"kind":"update"}
            await page.goto(f"{B}/onboarding/{TOK}")
            await expect(page.get_by_text("Only needed if these details are for a particular project.")).to_be_visible(timeout=20000)
            await page.get_by_label("Your role").fill("Director")
            for i in ["ob-dec-accurate","ob-dec-authorised","ob-dec-privacy"]: await page.locator("#"+i).click()
            n=len(st["sent"]); await page.get_by_role("button",name="Submit form").click()
            await expect(page.get_by_role("heading",name="Thank you. Your form has been received.")).to_be_visible(timeout=15000); assert len(st["sent"])==n+1; passed("a details update can be sent without a project or purchase order")
            # used / dead links
            st["view"]={**VIEW,"state":"answered"}; await page.goto(f"{B}/onboarding/{TOK}")
            await expect(page.get_by_role("heading",name="This form has already been submitted")).to_be_visible(timeout=20000)
            st["view"]={**VIEW,"state":"unavailable"}; await page.goto(f"{B}/onboarding/{TOK}")
            await expect(page.get_by_role("heading",name="This link isn't available")).to_be_visible(timeout=20000)
            await page.goto(f"{B}/onboarding/not-a-link"); await expect(page.get_by_role("heading",name="This link isn't available")).to_be_visible(timeout=20000); passed("used, dead and malformed links say so without detail")
        except Exception as e:
            import traceback; print("FAIL", str(e)[:500], traceback.format_exc()[-400:]); print((await page.locator("body").aria_snapshot())[-700:])
        print(f"width {W}: {ok} passed")
        await b.close()
asyncio.run(main())
