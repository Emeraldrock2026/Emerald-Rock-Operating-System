"""Professional Profile, skills, project experience, private photo, CV and Development Pathway. Fully mocked (../strict.py):
sign-in, people and every answer are made up, every save stays in this script's memory, and nothing reaches the database or file storage.
Run: python3 tests/browser/career/check.py [width] (1280 by default, 390 for a phone)."""
import asyncio, sys, os, io, json, re, uuid
from urllib.parse import urlparse, parse_qs
ROOT="/dev-server/tests/browser"; sys.path.insert(0, ROOT)
W=int(sys.argv[1]) if len(sys.argv)>1 else 1280
sys.argv=sys.argv[:1]
from playwright.async_api import async_playwright, expect
from PIL import Image
from pypdf import PdfReader
from strict import isolated_context, Strict, T, B, U
ME=U(301); OTHER=U(302); P1=U(401)
TABLES=("employee_career_profiles","employee_employment_history","employee_memberships","employee_skills","employee_project_experience","pathway_levels","employee_pathway_levels")
SECRET="1 ZZ Secret Street"
passed=0
def ok(m):
    global passed; passed+=1; print("PASS",m)
class World:
    """The made-up database for one scenario."""
    def __init__(s, role="owner_admin", on=True):
        s.on=on; s.role=role; s.rows={t:[] for t in TABLES}; s.files={}; s.saves=[]; s.n=0
        s.mk=Strict(role=role, commercial=False)
        person=lambda i,n,u:{"id":i,"full_name":n,"job_title":"ZZ Planner","email":None,"active":True,"user_id":u,"version":1}
        s.mk.tables["employees"]=lambda q,u: person(ME,"ZZ Alex Planner",U(91)) if "user_id=eq" in u else [person(ME,"ZZ Alex Planner",U(91)),person(OTHER,"ZZ Bea Parttime",None)]
        s.mk.tables["employee_private_profiles"]=lambda q,u: {"personal_email":"private@fictional.test","personal_phone":"","home_address":SECRET,"emergency_name":"","emergency_relationship":"","emergency_phone":"","version":1}
        s.mk.rpcs["employee_cv_source"]=lambda b: {"person":{"full_name":"ZZ Alex Planner","job_title":"ZZ Planner"},"projects":[{"project_id":P1,"reference":"ZZT-26-0001","name":"ZZ Depot","client":"ZZ Harbour","first_on":"2026-01-05","last_on":"2026-12-18","ongoing":True}],
            "training":[{"id":U(501),"kind":"certification","title":"ZZ Site Card","provider":"ZZ Provider","completed_on":"2025-06-01","expires_on":"2030-06-01"}],"project_history":True}
        s.mk.rpcs["training_matrix"]=lambda b: {"scope":"all" if role=="owner_admin" else "none","can_edit":role=="owner_admin","me":ME,"people":[{"id":ME,"full_name":"ZZ Alex Planner","job_title":"ZZ Planner"},{"id":OTHER,"full_name":"ZZ Bea Parttime","job_title":""}] if role=="owner_admin" else [],"records":[]}
    def missing(s, what): return {"code":"PGRST205" if what=="table" else "PGRST202","message":f"Could not find the {what} in the schema cache","details":None,"hint":None}
    def new(s): s.n+=1; return str(uuid.UUID(int=0x9000+s.n))
    async def handle(s, route):
        r=route.request; pu=urlparse(r.url); host=pu.hostname or ""
        if "supabase.co" not in host and not host.endswith(".lovable.cloud"): return await s.mk.handle(route)
        m=r.method; tail=pu.path.split("/v1/")[-1]; q={k:v[0] for k,v in parse_qs(pu.query).items()}
        one="vnd.pgrst.object" in (r.headers.get("accept") or "")
        js=lambda body,status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        if "/storage/v1/object/" in pu.path and "employee-photos" in pu.path:
            path=pu.path.split("employee-photos/")[-1] if "employee-photos/" in pu.path else ""
            if m=="POST":
                raw=r.post_data_buffer or b""; a=raw.find(b"\xff\xd8"); z=raw.rfind(b"\xff\xd9")
                if not s.on: return await js({"statusCode":"404","error":"Bucket not found","message":"Bucket not found"},400)
                s.files[path]=raw[a:z+2] if a>=0 else raw; s.saves.append(("photo-upload",path)); return await js({"Key":f"employee-photos/{path}","Id":s.new()})
            if m=="DELETE":
                for p in (r.post_data_json or {}).get("prefixes",[]): s.files.pop(p,None); s.saves.append(("photo-remove",p))
                return await js([])
            if path in s.files: return await route.fulfill(status=200, content_type="image/jpeg", body=s.files[path])
            return await js({"message":"Object not found"},400)
        if tail in ("rpc/employee_profile_projects","rpc/skills_matrix"):
            if not s.on: return await js(s.missing("function"),404)
            if tail.endswith("projects"): return await js([{"project_id":P1,"reference":"ZZT-26-0001","name":"ZZ Depot","client":"ZZ Harbour","sector_code":"RAI","contract_form":"NEC4 ECC Option A","first_on":"2026-01-05","last_on":"2026-12-18","ongoing":True,"agreed_fee":999999}])
            people=[{"id":ME,"full_name":"ZZ Alex Planner","job_title":"ZZ Planner"},{"id":OTHER,"full_name":"ZZ Bea Parttime","job_title":""}] if s.role=="owner_admin" else []
            return await js({"scope":"all" if people else "none","can_edit":bool(people),"me":ME,"people":people,"skills":[{**k,"employee_id":k.get("employee_id",ME)} for k in s.rows["employee_skills"]] if people else []})
        if tail not in TABLES: return await s.mk.handle(route)
        if not s.on: return await js(s.missing("table"),404)
        rows=s.rows[tail]; eq=lambda k:q[k][3:] if k in q and q[k].startswith("eq.") else None
        match=lambda x: all(str(x.get(k))==eq(k) for k in ("id","employee_id","version") if eq(k) is not None and k in x)
        if m in ("GET","HEAD"):
            found=[x for x in rows if match(x)] if tail!="pathway_levels" else sorted(rows,key=lambda x:x["position"])
            if one: return await (js(found[0]) if found else js({"code":"PGRST116","message":"0 rows","details":None,"hint":None},406))
            return await js(found)
        body=r.post_data_json if r.post_data else {}
        if m=="POST":
            assert body.get("tenant_id")==T, body
            if tail=="employee_skills":
                assert "rated_by" not in body, "who rated must never come from the screen"
                if any(x["name"].strip().lower()==body["name"].strip().lower() for x in rows): return await js({"code":"23505","message":'duplicate key value violates unique constraint "employee_skills_one_per_name"'},409)
                body={**body,"rated_by":"self"}
            row={"id":s.new(),"version":1,**body}; rows.append(row); s.saves.append((tail,"add",body)); return await js([row],201)
        if m=="PATCH":
            hit=[x for x in rows if match(x)]
            for x in hit: x.update(body); x["version"]+=1
            s.saves.append((tail,"edit",body)); return await js(hit)
        if m=="DELETE":
            hit=[x for x in rows if match(x)]
            if tail=="pathway_levels" and any(a["level_id"]==x["id"] for x in hit for a in s.rows["employee_pathway_levels"]): return await js({"code":"23503","message":"violates foreign key constraint"},409)
            for x in hit: rows.remove(x)
            s.saves.append((tail,"remove",q)); return await js(hit)
        return await s.mk.handle(route)

async def page_for(b, w: World, path):
    ctx=await isolated_context(b, viewport={"width":W,"height":1800 if W>500 else 844}, accept_downloads=True); await ctx.route("**/*", w.handle)
    page=await ctx.new_page(); page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await page.goto(f"{B}/t/{T}{path}", wait_until="domcontentloaded")
    return ctx, page
panel=lambda page,title: page.locator("details").filter(has=page.locator("summary", has_text=title))
async def open_panel(page,title):
    p=panel(page,title); await p.locator("summary").click(); return p
def colourful_png():
    im=Image.new("RGB",(900,600)); px=im.load()
    for x in range(900):
        for y in range(600): px[x,y]=(255 if x<300 else 0, 255 if 300<=x<600 else 0, 255 if x>=600 else 0)
    out=io.BytesIO(); im.save(out,"PNG"); return out.getvalue()
def is_grey(jpeg):
    im=Image.open(io.BytesIO(jpeg)).convert("RGB"); return im.size, max(max(abs(r-g),abs(g-b),abs(r-b)) for r,g,b in im.get_flattened_data())

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        # ---- 1. Before the database update: clear notices, everything else works, nothing is saved
        w=World(on=False); ctx,page=await page_for(b,w,"/people/me?section=career")
        await expect(page.get_by_text("The Professional Profile Isn't Switched On Yet")).to_be_visible(); ok("before the update: Professional Profile says it isn't switched on yet")
        await page.goto(f"{B}/t/{T}/people/me?section=cv", wait_until="domcontentloaded")
        await expect(page.get_by_label("CV preview")).to_contain_text("ZZ Alex Planner"); await expect(page.get_by_label("CV preview")).to_contain_text("ZZ Depot"); ok("before the update: the CV still works from the existing records")
        await page.goto(f"{B}/t/{T}/people/me?section=profile", wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="Private Contact Details")).to_be_visible(); ok("before the update: Personal Profile is unaffected")
        await page.goto(f"{B}/t/{T}/settings/pathway", wait_until="domcontentloaded")
        await expect(page.get_by_text("The Development Pathway Isn't Switched On Yet")).to_be_visible(); ok("before the update: Settings shows the pathway isn't switched on yet")
        await page.goto(f"{B}/t/{T}/people/training", wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="People And Qualifications")).to_be_visible()
        await expect(page.get_by_text("Skill ratings aren't switched on yet")).to_be_visible(); ok("before the update: the training matrix still shows, with a note about skill ratings")
        assert not w.saves and not w.mk.refused, (w.saves, w.mk.refused); ok("before the update: nothing was saved or attempted")
        await ctx.close()

        # ---- 2. The person fills in their profile
        w=World(); w.rows["pathway_levels"]=[{"id":U(601),"name":"ZZ Planner","role_summary":"ZZ plans","responsibilities":"ZZ builds programmes","position":1,"version":1},{"id":U(602),"name":"ZZ Senior Planner","role_summary":"ZZ leads","responsibilities":"ZZ reviews programmes","position":2,"version":1}]
        w.rows["employee_pathway_levels"]=[{"employee_id":ME,"level_id":U(601),"version":1}]
        ctx,page=await page_for(b,w,"/people/me?section=career")
        await expect(page.get_by_text("0 of 5 sections started.")).to_be_visible(); ok("starts empty: 0 of 5 sections started")
        await expect(page.locator("details[open]")).to_have_count(0); ok("every section starts collapsed")
        pr=await open_panel(page,"Professional Profile")
        await pr.get_by_label("Job Title", exact=True).fill("ZZ Senior Planner"); await pr.get_by_label("Years Of Experience", exact=True).fill("12"); await pr.get_by_label("Professional Summary", exact=True).fill("ZZ twelve years in planning.")
        await pr.get_by_role("button", name="Save Profile").click()
        await expect(page.get_by_text("1 of 5 sections started.")).to_be_visible()
        assert w.rows["employee_career_profiles"][0]|{"id":0}=={"id":0,"version":1,"professional_title":"ZZ Senior Planner","summary":"ZZ twelve years in planning.","years_experience":12,"tenant_id":T,"employee_id":ME}, w.rows["employee_career_profiles"]
        ok("profile saved: title, 12 years and summary, for this person in this business only")
        # photo
        await pr.get_by_label("Choose a photo", exact=True).set_input_files({"name":"me.png","mimeType":"image/png","buffer":colourful_png()})
        await expect(pr.get_by_role("img", name="Photo of ZZ Alex Planner, shown in black and white")).to_be_visible()
        path=w.rows["employee_career_profiles"][0]["photo_path"]
        assert re.fullmatch(rf"{T}/{ME}/[0-9a-f-]{{36}}\.jpg", path), path
        size,spread=is_grey(w.files[path]); assert size==(480,480) and spread<=2, (size,spread)
        ok(f"photo: a colourful picture is stored as a 480px black-and-white JPEG in the person's own folder (colour spread {spread})")
        assert "grayscale" in (await pr.get_by_role("img", name="Photo of ZZ Alex Planner, shown in black and white").get_attribute("class")); ok("photo: shown with the black-and-white filter as well")
        await pr.get_by_label("Choose a photo", exact=True).set_input_files({"name":"me2.png","mimeType":"image/png","buffer":colourful_png()})
        await expect(pr.get_by_role("button", name="Replace Photo")).to_be_enabled()
        for _ in range(50):
            if len(w.files)==1 and w.rows["employee_career_profiles"][0]["photo_path"]!=path: break
            await asyncio.sleep(0.1)
        assert len(w.files)==1 and w.rows["employee_career_profiles"][0]["photo_path"] in w.files and path not in w.files, w.files.keys(); ok("photo: replacing stores the new one and removes the old file")
        # skills
        sk=await open_panel(page,"Skills & Competencies")
        for name in ("Asta Powerproject","Microsoft Project","Primavera P6","TILOS","Excel","Power BI","Bluebeam Revu"): await expect(sk.get_by_role("button", name=name, exact=True)).to_be_visible()
        ok("skills: the seven named software packages are offered as quick adds")
        await sk.get_by_role("button", name="Primavera P6", exact=True).click()
        assert [o.strip() for o in await sk.get_by_label("Proficiency", exact=True).locator("option").all_inner_texts()]==["Not Rated Yet","1 Awareness","2 Foundation","3 Competent","4 Advanced","5 Expert / Mentor"]; ok("skills: levels are 1 Awareness to 5 Expert / Mentor, with not rated kept separate")
        await sk.get_by_label("Proficiency", exact=True).select_option("4"); await sk.get_by_role("button", name="Add Skill").click()
        row=sk.locator("li").filter(has_text="Primavera P6"); await expect(row).to_contain_text("4 Advanced"); await expect(row).to_contain_text("Self-rated"); ok("skills: Primavera P6 saved at 4 Advanced and marked self-rated")
        await sk.get_by_role("button", name="Add Professional Skill").click(); await sk.get_by_label("Skill", exact=True).fill("ZZ Delay Analysis"); await sk.get_by_role("button", name="Add Skill").click()
        row2=sk.locator("li").filter(has_text="ZZ Delay Analysis"); await expect(row2).to_contain_text("Not rated"); await expect(row2).not_to_contain_text("Self-rated")
        assert [(x["name"],x["category"],x["level"]) for x in w.rows["employee_skills"]]==[("Primavera P6","software",4),("ZZ Delay Analysis","professional",None)]; ok("skills: a custom professional skill with no rating shows as Not rated, never as a level")
        await sk.get_by_role("button", name="Add Software Skill").click(); await sk.get_by_label("Skill", exact=True).fill("  primavera   p6 "); await sk.get_by_role("button", name="Add Skill").click()
        await expect(page.get_by_text("That skill is already listed. Change its rating instead.")).to_be_visible(); assert len(w.rows["employee_skills"])==2; ok("skills: the same skill can't be listed twice")
        await sk.get_by_role("button", name="Cancel").click()
        await sk.get_by_role("button", name="Edit ZZ Delay Analysis").click(); await sk.get_by_label("Proficiency", exact=True).select_option("3"); await sk.get_by_role("button", name="Save Skill").click()
        await expect(sk.locator("li").filter(has_text="ZZ Delay Analysis")).to_contain_text("3 Competent"); ok("skills: a rating can be edited")
        await sk.get_by_role("button", name="Remove ZZ Delay Analysis").click(); await expect(sk.locator("li").filter(has_text="ZZ Delay Analysis")).to_have_count(0); ok("skills: a skill can be removed")
        # history and memberships
        eh=await open_panel(page,"Employment History"); await eh.get_by_role("button", name="Add Employer").click()
        await eh.get_by_label("Employer", exact=True).fill("ZZ Builder Ltd"); await eh.get_by_label("Role", exact=True).fill("ZZ Planner"); await eh.get_by_label("From", exact=True).fill("2015-09-01"); await eh.get_by_label("To", exact=True).fill("2019-03-31")
        await eh.get_by_role("button", name="Add Employer").click(); await expect(eh.locator("li").filter(has_text="ZZ Builder Ltd")).to_contain_text("ZZ Planner · Sep 2015 - Mar 2019"); ok("employment history: employer, role and dates saved")
        pm=await open_panel(page,"Professional Memberships"); await pm.get_by_role("button", name="Add Membership").click()
        await pm.get_by_label("Professional Body", exact=True).fill("ZZ Institute Of Planning"); await pm.get_by_label("Grade", exact=True).fill("Member"); await pm.get_by_label("Postnominals", exact=True).fill("MZZIP"); await pm.get_by_label("Renewal Date", exact=True).fill("2027-06-30")
        await pm.get_by_role("button", name="Add Membership").click(); await expect(pm.locator("li").filter(has_text="ZZ Institute Of Planning (MZZIP)")).to_contain_text("Member · Renews 30/06/2027"); ok("memberships: body, grade, postnominals and renewal date saved")
        # project experience
        xp=await open_panel(page,"Project Experience")
        dep=xp.locator("li").filter(has_text="ZZ Depot"); await expect(dep).to_have_count(1); await expect(dep).to_contain_text("ERC Project · ZZT-26-0001"); await expect(dep).to_contain_text("Contract: NEC4 ECC Option A"); await expect(dep).to_contain_text("Rail")
        await expect(xp).not_to_contain_text("999"); ok("experience: the linked ERC project is listed once with its contract form and sector, and no money")
        await xp.get_by_role("button", name="Edit ZZ Depot").click()
        await expect(xp.get_by_label("Project Name", exact=True)).to_have_count(0)
        assert "NEC4 ECC Option B" in await xp.locator("datalist option").evaluate_all("o=>o.map(x=>x.value)")
        await xp.get_by_label("Your Role", exact=True).fill("ZZ Lead Planner"); await xp.get_by_label("Contract Type", exact=True).fill("NEC4 ECC Option B"); await xp.get_by_label("Responsibilities And Achievements", exact=True).fill("ZZ built the baseline\n- ZZ ran monthly updates")
        await xp.get_by_role("button", name="Save My Contribution").click()
        await expect(dep).to_contain_text("Contract: NEC4 ECC Option B"); await expect(dep).to_contain_text("ZZ Lead Planner")
        saved=w.rows["employee_project_experience"][0]; assert saved["project_id"]==P1 and "name" not in saved and "client" not in saved and saved["contract_type"]=="NEC4 ECC Option B", saved
        ok("experience: a personal contribution with contract type NEC4 ECC Option B is saved against the linked project, whose own name and client can't be edited")
        await xp.get_by_role("button", name="Add Earlier Project").click()
        await xp.get_by_label("Project Name", exact=True).fill("ZZ Old Hospital"); await xp.get_by_label("Client", exact=True).fill("ZZ Trust"); await xp.get_by_label("Contract Type", exact=True).fill("ZZ Bespoke PPC (custom)"); await xp.get_by_label("Sector", exact=True).fill("Healthcare")
        await xp.get_by_label("Project Value (£)", exact=True).fill("25000000"); await xp.get_by_label("Your Role", exact=True).fill("ZZ Planner"); await xp.get_by_label("From", exact=True).fill("2016-01-04"); await xp.get_by_label("To", exact=True).fill("2018-11-30")
        await xp.get_by_role("button", name="Add Experience").click()
        old=xp.locator("li").filter(has_text="ZZ Old Hospital"); await expect(old).to_contain_text("Contract: ZZ Bespoke PPC (custom)"); await expect(old).to_contain_text("£25,000,000"); await expect(old).to_contain_text("Jan 2016 - Nov 2018")
        await expect(xp.locator("li").filter(has_text="ZZ Depot")).to_have_count(1); ok("experience: a historic project with a custom contract type and value is added; the linked project still appears once")
        await expect(page.get_by_text("5 of 5 sections started.")).to_be_visible(); ok("completion indicator reaches 5 of 5")
        # pathway
        pw=await open_panel(page,"Development Pathway")
        await expect(pw).to_contain_text("Current Level"); await expect(pw.locator("section").filter(has_text="Current Level")).to_contain_text("ZZ Planner"); await expect(pw.locator("section").filter(has_text="Next Level")).to_contain_text("ZZ Senior Planner"); await expect(pw.locator("section").filter(has_text="Next Level")).to_contain_text("ZZ reviews programmes")
        await expect(pw.get_by_role("button")).to_have_count(0); ok("pathway: current and next level with role and responsibilities, read-only for the person")
        assert await page.evaluate("document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"); ok(f"no sideways scrolling at {W}px")
        # ---- 3. CV
        await page.goto(f"{B}/t/{T}/people/me?section=cv", wait_until="domcontentloaded")
        cv=page.get_by_label("CV preview")
        for t in ("ZZ Alex Planner MZZIP","ZZ Senior Planner","12 years' experience","ZZ twelve years in planning.","Primavera P6 (4 Advanced)","ZZ Depot","Contract: NEC4 ECC Option B","ZZ built the baseline","ZZ ran monthly updates","ZZ Old Hospital","Contract: ZZ Bespoke PPC (custom)","Value £25,000,000","ZZ Builder Ltd","ZZ Institute Of Planning","ZZ Site Card"):
            await expect(cv).to_contain_text(t)
        ok("CV preview: saved profile, postnominals, skills, both projects with contract type, history, membership and training")
        for t in ("Current Level","ZZ reviews programmes",SECRET,"private@fictional.test","30/06/2027"): await expect(cv).not_to_contain_text(t)
        ok("CV preview: no Development Pathway, private contact details or renewal dates")
        await expect(cv.get_by_role("img", name="Photo of ZZ Alex Planner, shown in black and white")).to_be_visible()
        async with page.expect_download() as dl: await page.get_by_role("button", name="Download PDF").click()
        pdf=PdfReader(await (await dl.value).path()); text=" ".join(" ".join(pg.extract_text() for pg in pdf.pages).split())
        for t in ("ZZ Alex Planner MZZIP","Primavera P6 (4 Advanced)","Contract: NEC4 ECC Option B","Contract: ZZ Bespoke PPC (custom)","ZZ Builder Ltd","ZZ Institute Of Planning","ZZ Site Card"): assert t in text, t
        for t in ("Current Level","ZZ reviews programmes",SECRET,"private@fictional.test"): assert t not in text, t
        imgs=[i for pg in pdf.pages for i in pg.images]; assert len(imgs)==1; _,spread=is_grey(imgs[0].data); assert spread<=2, spread
        ok(f"CV PDF: carries the saved sections and contract types, one photo in black and white (colour spread {spread}), and no pathway or private details")
        for name in ("Include Photo","Primavera P6","ZZ Old Hospital","ZZ Builder Ltd","ZZ Institute Of Planning"): await page.get_by_role("checkbox", name=re.compile("^"+name)).uncheck()
        for t in ("Primavera P6","ZZ Old Hospital","ZZ Builder Ltd","ZZ Institute Of Planning","MZZIP"): await expect(cv).not_to_contain_text(t)
        await expect(cv.get_by_role("img")).to_have_count(0)
        async with page.expect_download() as dl: await page.get_by_role("button", name="Download PDF").click()
        pdf=PdfReader(await (await dl.value).path()); text=" ".join(" ".join(pg.extract_text() for pg in pdf.pages).split())
        assert "ZZ Old Hospital" not in text and "Primavera" not in text and not [i for pg in pdf.pages for i in pg.images] and "ZZ Depot" in text
        ok("CV: unticking leaves the photo, a skill, a project, an employer and a membership out of the preview and the PDF")
        # ---- 4. Matrix
        w.rows["employee_skills"].append({"id":"k9","employee_id":OTHER,"name":"primavera p6","category":"software","level":2,"rated_by":"admin","version":1})
        w.rows["employee_skills"].append({"id":"k10","employee_id":OTHER,"name":"ZZ Claims","category":"professional","level":None,"rated_by":"self","version":1})
        await page.goto(f"{B}/t/{T}/people/training", wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="People And Qualifications")).to_be_visible(); await expect(page.get_by_role("heading", name="Skills And Proficiency")).to_be_visible()
        grid=page.get_by_label("Skills and proficiency matrix") if W>=768 else page.get_by_label("Skills and proficiency by person")
        alex=grid.locator("tr" if W>=768 else "li.rounded-lg").filter(has_text="ZZ Alex Planner"); bea=grid.locator("tr" if W>=768 else "li.rounded-lg").filter(has_text="ZZ Bea Parttime")
        await expect(alex).to_contain_text("4 Advanced"); await expect(alex).to_contain_text("Self-rated"); await expect(bea).to_contain_text("2 Foundation"); await expect(bea).to_contain_text("Rated by Owner/Admin"); await expect(bea).to_contain_text("Not rated")
        if W>=768:
            await expect(alex).to_contain_text("Not listed"); assert await grid.locator("thead th").count()==3
        ok("matrix: software and professional proficiencies from the same saved ratings; self-rated, admin-rated, not rated and not listed kept apart, one column per skill")
        for t in ("Expired","In date","Due soon"): await expect(grid).not_to_contain_text(t)
        ok("matrix: proficiency never borrows the expiry states")
        assert not w.mk.refused, w.mk.refused; ok("no unexpected saves were attempted"); await ctx.close()

        # ---- 5. Settings: Owner/Admin defines levels and assigns them
        w=World(); ctx,page=await page_for(b,w,"/settings")
        await page.get_by_role("link", name=re.compile("Development Pathway Define")).click()
        await expect(page.get_by_text("No levels have been defined yet. Add the first one; none are supplied for you.")).to_be_visible(); ok("settings: no levels are invented")
        for name in ("ZZ Planner","ZZ Principal","ZZ Senior Planner"):
            await page.get_by_role("button", name="Add Level").click(); await page.get_by_label("Level Name").fill(name); await page.get_by_role("button", name="Add Level").click()
            await expect(page.get_by_role("button", name=f"Edit {name}")).to_be_visible()
        await page.get_by_role("button", name="Move ZZ Senior Planner up").click()
        await expect(page.locator("ol > li").nth(1)).to_contain_text("ZZ Senior Planner"); assert [x["name"] for x in sorted(w.rows["pathway_levels"],key=lambda x:x["position"])]==["ZZ Planner","ZZ Senior Planner","ZZ Principal"]; ok("settings: levels are created and reordered")
        await page.get_by_role("button", name="Edit ZZ Senior Planner").click(); await page.get_by_label("Role", exact=True).fill("ZZ leads planning"); await page.get_by_label("Responsibilities").fill("ZZ reviews programmes"); await page.get_by_role("button", name="Save Level").click()
        await expect(page.locator("ol > li").nth(1)).to_contain_text("ZZ reviews programmes"); ok("settings: role and responsibilities can be written later")
        await page.get_by_label("ZZ Alex Planner").select_option(label="ZZ Senior Planner")
        await expect(page.locator("ol > li").nth(1)).to_contain_text("Current level of 1 person.")
        assert w.rows["employee_pathway_levels"]==[{"id":w.rows["employee_pathway_levels"][0]["id"],"version":1,"tenant_id":T,"employee_id":ME,"level_id":w.rows["pathway_levels"][2]["id"] if w.rows["pathway_levels"][2]["name"]=="ZZ Senior Planner" else next(x["id"] for x in w.rows["pathway_levels"] if x["name"]=="ZZ Senior Planner")}]
        assert not [x for x in w.mk.calls if x[0]=="tenant_memberships"] and not [x for x in w.mk.refused]; ok("settings: a current level is assigned; no access role is touched")
        await expect(page.get_by_role("button", name="Remove ZZ Senior Planner")).to_be_disabled(); await page.get_by_role("button", name="Remove ZZ Principal").click()
        await expect(page.get_by_role("button", name="Edit ZZ Principal")).to_have_count(0); ok("settings: a level in use can't be removed; an unused one can")
        await page.goto(f"{B}/t/{T}/people/me?section=career", wait_until="domcontentloaded")
        pw=await open_panel(page,"Development Pathway"); await expect(pw.locator("section").filter(has_text="Current Level")).to_contain_text("ZZ Senior Planner"); await expect(pw).to_contain_text("This is the highest level defined at the moment."); ok("the person then sees that level, with no next level invented")
        await ctx.close()

        # ---- Optional ERC template: explicit action only, eight editable levels, no access changes
        w=World(); ctx,page=await page_for(b,w,"/settings/pathway")
        await expect(page.get_by_role("button",name="Add ERC Standard Levels",exact=True)).to_be_visible()
        assert not w.saves
        await page.get_by_role("button",name="Add ERC Standard Levels",exact=True).click()
        await expect(page.get_by_role("button",name="Edit Partner",exact=True)).to_be_visible()
        assert [r["name"] for r in w.rows["pathway_levels"]]==["Graduate Planning Consultant","Assistant Planning Consultant","Planning Consultant","Senior Planning Consultant","Principal Consultant","Associate Director","Director","Partner"]
        assert not [n for n,b in w.mk.calls if n=="tenant_memberships"]
        ok("optional ERC template: eight levels in order only after confirmation, no role/grant changes")
        await ctx.close()

        # ---- 6. An employee: no settings controls, no pathway requests there
        w=World(role="employee"); ctx,page=await page_for(b,w,"/settings/pathway")
        await expect(page.get_by_text("The Development Pathway Is Set Up By Owner/Admins")).to_be_visible()
        assert not [t for t in w.mk.reads if "pathway" in t] and not w.saves; ok("an employee gets no pathway controls in Settings and nothing is requested")
        await page.goto(f"{B}/t/{T}/people/me?section=career", wait_until="domcontentloaded")
        pw=await open_panel(page,"Development Pathway"); await expect(pw).to_contain_text("This business hasn't defined its pathway levels yet."); await expect(pw.get_by_role("link")).to_have_count(0); ok("an employee with no levels defined sees a plain empty state and no settings link")
        await ctx.close(); await b.close()
    print(f"{passed} passed at {W}px")
asyncio.run(main())
