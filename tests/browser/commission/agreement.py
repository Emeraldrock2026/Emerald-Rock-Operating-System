"""Agreement text in Commission settings: the numbering warning, a director's corrected version saved as a new version, earlier versions kept,
and no confirmation made by the page itself. Fully mocked with made-up wording (../strict.py); the handler is installed before the first page
is opened and nothing is read from or written to the database. Run: python3 tests/browser/commission/agreement.py [width]."""
import asyncio, sys, os, re, copy
HERE=os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..")); sys.path.insert(0, os.path.join(HERE, "..", "crm")); sys.path.insert(0, HERE)
from playwright.async_api import async_playwright, expect
from strict import isolated_context as signed_in_context
from strict import Refuse, refusal, T, B
import workflow as wfm
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
ok=0; clean=True
C=lambda ref,text,level=1:{"ref":ref,"text":text,"level":level}
# Made-up wording with the same fault as a derived list: sections 1, 2, then 4 and 5.
CLAUSES=[C("","ZZ AGREEMENT",0),C("1","ZZ SERVICES",0),C("1.1","ZZ The services are set out here."),C("2","ZZ METHOD",0),C("2.1","ZZ Work is done as agreed."),
 C("4","ZZ PAYMENT",0),C("4.1","ZZ Invoices are sent {{invoice_frequency}}."),C("4.2","ZZ Late payment under clause 4.1 carries interest and clause 9.9 applies."),
 C("5","ZZ TERM",0),C("5.1","ZZ The agreement starts on signing."),C("5.2","ZZ Provided that this clause 6.2 shall not limit liability.")]
def world(role="owner_admin", commercial=True, stored=True):
    mk=wfm.world(role, commercial)
    mk.terms=[{"version":1,"title":"ZZ Agreement","clauses":copy.deepcopy(CLAUSES),"source_note":"ZZ numbers were derived, not read from the document.","numbering_reviewed_at":None,"created_at":"2026-12-23T08:00:00+00:00"}] if stored else []
    def terms(q,u):
        if "clauses" in u: return mk.terms[0] if mk.terms else None
        return [{k:v for k,v in t.items() if k in("version","created_at","numbering_reviewed_at")} for t in mk.terms]
    def save(b):
        if b["_expected_version"]!=mk.terms[0]["version"]: raise Refuse(refusal("STALE_RECORD","changed by someone else"))
        mk.terms.insert(0,{"version":b["_expected_version"]+1,"title":b["_title"],"clauses":b["_clauses"],"source_note":b["_note"],"numbering_reviewed_at":None,"created_at":"2026-12-23T12:00:00+00:00"}); return mk.terms[0]["version"]
    mk.tables["commission_terms"]=terms; mk.rpcs["save_commission_terms"]=save
    return mk
async def step(b, title, mk, fn):
    global ok, clean
    ctx=await signed_in_context(b, viewport={"width":W,"height":1800 if W>500 else 900}); page=await ctx.new_page()
    await page.route("**/*", mk.handle); page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:300]))
    try:
        await fn(page, mk); ok+=1; print("PASS", title)
    except Exception as e:
        print("FAIL", title, "::", str(e)[:1500]); snap=await page.locator("main").aria_snapshot(); i=snap.find("Agreement text"); print(snap[max(0,i-100):i+3500])
    if not mk.report(): clean=False
    await page.unroute_all(behavior="ignoreErrors"); await ctx.close()

async def card(page):
    await page.goto(f"{B}/t/{T}/settings/commission"); a=page.get_by_role("region",name="Agreement text",exact=True); await expect(a).to_be_visible(timeout=60000); return a
async def warning(page, mk):
    a=await card(page); chk=a.get_by_role("region",name="Numbering check")
    await expect(chk).to_contain_text("Section numbers in this version skip 3: they run 1 to 2, then 4 to 5.",timeout=40000)
    await expect(chk).to_contain_text("Numbered without a gap: ZZ PAYMENT 3 (shown here as 4); ZZ TERM 4 (shown here as 5).")
    refs=chk.get_by_role("list",name="References between clauses").get_by_role("listitem"); await expect(refs).to_have_count(3)
    await expect(refs.nth(0)).to_contain_text("4.2 (ZZ PAYMENT) refers to clause 4.1: ZZ PAYMENT"); await expect(refs.nth(0)).to_contain_text("without a gap: ZZ TERM")
    await expect(refs.nth(1)).to_contain_text("refers to clause 9.9: no clause has this number"); await expect(refs.nth(2)).to_contain_text("refers to clause 6.2: no clause has this number")
    await expect(chk).to_contain_text("It does not say which is right and is not legal advice. Nothing is corrected or confirmed automatically")
    await expect(a.get_by_text("Note saved with version 1:")).to_be_visible(); await expect(a).to_contain_text("Clause numbering needs a director's review")
    await expect(a).to_contain_text("Version 1 still has the numbering points listed above.")
    await expect(a.get_by_role("button",name="Confirm clause numbering")).to_be_disabled()
    assert not mk.called("review_commission_terms") and not mk.called("save_commission_terms")
async def correct(page, mk):
    a=await card(page); before=copy.deepcopy(mk.terms[0])
    await a.get_by_role("button",name="Prepare a corrected version").click(); d=a.get_by_role("region",name="Corrected version")
    await expect(d.get_by_role("status",name="Before saving")).to_have_text("Nothing has been changed yet."); await expect(d.get_by_role("button",name="Save as version 2")).to_be_disabled()
    await expect(a.get_by_role("button",name="Confirm clause numbering")).to_have_count(0)   # no confirming while a correction is open
    await expect(d.get_by_role("status",name="Draft check")).to_contain_text("Skips 3; sections 1 to 2, then 4 to 5; 2 of 3 references")
    await d.get_by_role("button",name="Renumber sections without gaps").click()
    await expect(d.get_by_label("Clause 6 number")).to_have_value("3"); await expect(d.get_by_label("Clause 8 number")).to_have_value("3.2"); await expect(d.get_by_label("Clause 11 number")).to_have_value("4.2")
    await expect(d.get_by_label("Clause 8 wording")).to_have_value("ZZ Late payment under clause 4.1 carries interest and clause 9.9 applies.")   # wording untouched by the renumbering
    await expect(d.get_by_role("status",name="Draft check")).to_contain_text("No section number skipped; sections 1 to 4")
    await expect(d.get_by_label("What was corrected, and what it was checked against")).to_have_value("Sections renumbered without gaps: ZZ PAYMENT 4 to 3; ZZ TERM 5 to 4. References written inside the wording were not changed by the renumbering.")
    # The director corrects the references by hand.
    await d.get_by_label("Clause 8 wording").fill("ZZ Late payment under clause 3.1 carries interest and clause 4.1 applies."); await d.get_by_label("Clause 11 wording").fill("ZZ Provided that this clause 4.2 shall not limit liability.")
    await expect(d.get_by_role("status",name="Draft check")).to_contain_text("0 of 3 references point to no clause")
    await d.get_by_label("What was corrected, and what it was checked against").fill("ZZ Checked against the signed master by a director.")
    await d.get_by_role("button",name="Save as version 2").click()
    await expect(a).to_contain_text("ZZ Agreement · version 2",timeout=40000); await expect(a).to_contain_text("Clause numbering needs a director's review")
    s=mk.called("save_commission_terms"); assert len(s)==1 and s[0]["_tenant"]==T and s[0]["_expected_version"]==1 and s[0]["_note"]=="ZZ Checked against the signed master by a director.", s
    assert [c["ref"] for c in s[0]["_clauses"]]==["","1","1.1","2","2.1","3","3.1","3.2","4","4.1","4.2"] and len(s[0]["_clauses"])==len(CLAUSES) and "{{invoice_frequency}}" in s[0]["_clauses"][6]["text"], s[0]["_clauses"]
    assert mk.terms[1]==before, "version 1 changed"
    v=a.get_by_role("list",name="Saved versions").get_by_role("listitem"); await expect(v).to_have_count(2)
    await expect(v.nth(0)).to_contain_text("Version 2"); await expect(v.nth(0)).to_contain_text("numbering not confirmed · used on new proposals"); await expect(v.nth(1)).to_contain_text("Version 1"); await expect(v.nth(1)).to_contain_text("kept unchanged")
    await expect(a.get_by_role("region",name="Numbering check")).to_contain_text("Sections are numbered 1 to 4, with no number skipped.")
    await expect(a.get_by_text("Note saved with version 2:")).to_be_visible(); await expect(a.get_by_role("button",name="Confirm clause numbering")).to_be_disabled()
    assert not mk.called("review_commission_terms"), "the page confirmed the numbering by itself"
async def stale(page, mk):
    a=await card(page); await a.get_by_role("button",name="Prepare a corrected version").click(); d=a.get_by_role("region",name="Corrected version")
    await d.get_by_role("button",name="Renumber sections without gaps").click()
    mk.terms[0]["version"]=3   # someone else saved meanwhile
    await d.get_by_role("button",name="Save as version 2").click()
    await expect(page.get_by_text("Someone else changed this record. Refresh the page and try again.").first).to_be_visible(timeout=40000)
    assert len(mk.terms)==1 and mk.terms[0]["clauses"]==CLAUSES
    # Discarding leaves everything as stored.
    a=await card(page); await a.get_by_role("button",name="Prepare a corrected version").click(); await a.get_by_role("region",name="Corrected version").get_by_role("button",name="Discard").click()
    await expect(a.get_by_role("region",name="Corrected version")).to_have_count(0); assert len(mk.called("save_commission_terms"))==1
async def none(page, mk):
    a=await card(page); await expect(a).to_contain_text("No agreement text is stored for this business. Proposals are made without one.",timeout=40000)
    await expect(a.get_by_role("button",name="Prepare a corrected version")).to_have_count(0)
async def manager(page, mk):
    await page.goto(f"{B}/t/{T}/settings/commission"); await expect(page.get_by_text("Commission settings are for Owner/Admins").first).to_be_visible(timeout=60000)
    await expect(page.get_by_role("region",name="Agreement text",exact=True)).to_have_count(0); assert "commission_terms" not in mk.reads and not mk.called("save_commission_terms"), mk.reads

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        steps=[("the settings page warns accurately about a skipped section number and lists each reference with what it points to, and confirms nothing",world(),warning),
            ("a director prepares a corrected version: renumbering leaves the wording alone, references are corrected by hand, it saves as version 2 unconfirmed and version 1 is kept",world(),correct),
            ("a correction made on an out-of-date copy is refused and explained; discarding saves nothing",world(),stale),
            ("a business with no agreement text is told so and offered no correction",world(stored=False),none),
            ("a manager with commercial access gets no agreement text and none is requested",world("resource_manager",True),manager)]
        only=sys.argv[2] if len(sys.argv)>2 else None
        for title,mk,fn in steps:
            if only and fn.__name__!=only: continue
            await step(b,title,mk,fn)
        print(f"width {W}: {ok} passed of {len(steps) if not only else 1};", "nothing reached the database" if clean else "CHECK THE LISTS ABOVE")
        await b.close()
        assert clean and ok == (len(steps) if not only else 1), f"{ok} checks passed"
if __name__=="__main__": asyncio.run(main())
