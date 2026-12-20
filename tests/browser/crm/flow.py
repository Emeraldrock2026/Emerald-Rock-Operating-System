import asyncio, sys, json
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from mocks import Mock, T, B
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
        mk=Mock(); await page.route("**/*", mk.handle)
        page.on("console", lambda m: m.type=="error" and print("CONSOLE", m.text[:300]))
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:500]))
        try:
            await page.goto(f"{B}/t/{T}/opportunities"); await page.get_by_role("button",name="Create proposal").click()
            await page.get_by_role("button",name="Start a new opportunity").click()
            d=page.get_by_role("dialog")
            await d.get_by_label("Title").fill("ZZ mock tender")
            await d.locator("#opp-client").select_option(label="D Morgan")
            await expect(d.locator("#opp-contact option")).to_have_count(2)
            await d.locator("#opp-contact").select_option(index=1)
            await d.get_by_label("Fee excl. VAT (£)").fill("1200.50")
            await d.get_by_role("button",name="Add and start proposal").click()
            await expect(page).to_have_url(__import__("re").compile(r"/proposal$"), timeout=15000)
            print("URL", page.url.split(T)[-1]); print("save payload", json.dumps(mk.calls[-1][1]["_data"])[:400])
            await expect(page.get_by_role("button",name="Save draft")).to_be_visible(timeout=20000)
            await page.get_by_label("Scope of services").fill("Tender programme and narrative")
            await page.get_by_label("Deliverables").fill("Programme\nNarrative")
            await page.get_by_role("button",name="Save draft").click()
            await expect(page.get_by_text("Draft saved. Nothing has been sent.")).to_be_visible(timeout=10000)
            json.dump(mk.calls[-1][1], open("/tmp/browser/crm/draft_payload.json","w"))
            await expect(page.get_by_role("button",name="Save draft")).to_be_disabled()
            print("draft region:", (await page.get_by_role("region",name="Draft and final copy").inner_text())[:500].replace("\n"," | "))
            await page.get_by_role("button",name="Preview draft PDF").click()
            dl=page.get_by_role("dialog"); await expect(dl).to_be_visible(timeout=20000)
            print("preview:", (await dl.inner_text())[:300].replace("\n"," | "))
            async with page.expect_download() as di: await dl.get_by_role("link",name="Download draft PDF").click()
            d0=await di.value; pth=await d0.path(); import os; print("PDF", d0.suggested_filename, os.path.getsize(pth)); import shutil; shutil.copy(pth,"/tmp/browser/crm/draft.pdf")
            await dl.get_by_role("button",name="Close").first.click()
            # resume
            await page.goto(f"{B}/t/{T}/overview"); await page.get_by_role("button",name="Create proposal").click()
            ch=page.get_by_role("dialog"); await expect(ch.get_by_role("link",name="Resume draft: ZZ mock tender")).to_be_visible(timeout=15000)
            print("chooser:", (await ch.inner_text())[:400].replace("\n"," | "))
            await ch.get_by_role("link",name="Resume draft: ZZ mock tender").click()
            await expect(page.get_by_label("Scope of services")).to_have_value("Tender programme and narrative", timeout=15000); print("RESUME OK")
        except Exception as e:
            print("FAIL", str(e).split("Call log")[0][:400]); print((await page.locator("body").aria_snapshot())[:3000])
        print("BLOCKED", mk.blocked, [c[0] for c in mk.calls]); await page.unroute_all(behavior="ignoreErrors"); await b.close()
asyncio.run(main())
