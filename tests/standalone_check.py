# Checks the single-file HTML demo: loads offline, makes no network requests, matches the server's numbers, and the workflow works.
import sys, pathlib
from playwright.sync_api import sync_playwright
path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "dist/ertha-carbonhub-demo.html").resolve(); errs = []; log = []; reqs = []
def ok(n, c): log.append(("PASS " if c else "FAIL ") + n)
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(accept_downloads=True); pg = ctx.new_page(); pg.set_default_timeout(8000)
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text)); pg.on("request", lambda r: reqs.append(r.url) if not r.url.startswith(("file:", "data:", "blob:")) else None)
    pg.on("dialog", lambda d: d.accept("Test reason"))
    pg.goto(path.as_uri()); pg.wait_for_selector("text=GHG inventory dashboard")
    ok("single file loads and makes no network requests", not reqs)
    par = pg.evaluate("__parity()"); ok(f"in-browser engine matches the server's calculations for {par['n']} sample records (max diff {par['max']:.2e})", par["n"] >= 25 and par["max"] < 1e-9)
    chk = pg.evaluate("__check()"); ok("dashboard totals match the server's inventory", all(abs(a - c) < 1e-9 for a, c in chk.values()) and chk["totL"][0] > 100)
    ok("dashboard shows totals, both Scope 2 methods and charts", "APPROVED total, location-based" in pg.inner_text("main") and "never added together" in pg.inner_text("main") and pg.locator("svg").count() >= 3)
    before = pg.evaluate("__check()")
    # owner: scope 2 with REC
    pg.click("#nav >> text=New record"); pg.click("[data-scope='2']"); pg.fill("#f_qty", "10000"); pg.fill("#f_ref", "MTR-DEMO"); pg.select_option("#f_inst", "REC"); pg.fill("#f_rq", "4000"); pg.fill("#f_rr", "REC-DEMO-1")
    pv = pg.inner_text("#prev"); ok("Scope 2 preview: location-based 5.000 and market-based 3.600 side by side", "5.000 tCO2e (location-based)" in pv and "3.600 tCO2e (market-based)" in pv and "never added together" in pv and "ILLUSTRATIVE" in pv)
    pg.fill("#f_rq", "20000"); ok("instrument quantity above consumption is blocked", "cannot exceed" in pg.inner_text("#prev")); pg.fill("#f_rq", "4000")
    pg.click("#savebtn"); pg.wait_for_selector("h2:has-text('Activity data register')"); ok("draft saved to the register", "provisional" in pg.inner_text("tr:has(td) >> nth=0"))
    pg.click("tr:has(td) >> nth=0 >> text=Submit for review"); pg.wait_for_selector("[role=alert]"); ok("submission without evidence is refused", "evidence" in pg.inner_text("[role=alert]").lower())
    pg.click("tr:has(td) >> nth=0 >> text=Attach sample evidence"); pg.click("tr:has(td) >> nth=0 >> text=Submit for review"); pg.wait_for_selector("tr:has(td) >> nth=0 >> .s-submitted"); ok("evidence attached and record submitted", True)
    ok("owner cannot approve", pg.locator("tr:has(td) >> nth=0 >> text=Approve").count() == 0)
    # consultant
    pg.select_option("#role", "consultant"); pg.click("tr:has(td) >> nth=0 >> text=Start review"); pg.click("tr:has(td) >> nth=0 >> text=Approve"); pg.wait_for_selector("tr:has(td) >> nth=0 >> .s-approved")
    after = pg.evaluate("__check()"); ok("approval moves the record into the official inventory (+5.000 location, +3.600 market)", abs(after["s2"][0] - before["s2"][0] - 5) < 1e-9 and abs(after["s2m"][0] - before["s2m"][0] - 3.6) < 1e-9)
    ok("approved record offers reopen only for consultant", pg.locator("tr:has(td) >> nth=0 >> text=Reopen").count() == 1)
    # scope 3
    pg.select_option("#role", "owner"); pg.click("#nav >> text=New record"); pg.click("[data-scope='3']"); pg.select_option("#f_cat", "cat6"); pg.select_option("#f_type", "air_short_haul"); pg.fill("#f_qty", "12000")
    ok("Scope 3 category 6 preview 1.800 tCO2e", "1.800 tCO2e" in pg.inner_text("#prev")); ok("only activated Scope 3 categories are offered", pg.locator("#f_cat option").count() == 6)
    pg.select_option("#f_cat", "cat4"); pg.select_option("#f_method", "mass_distance"); pg.select_option("#f_type", "road_freight"); pg.fill("#f_qty", "20"); pg.fill("#f_dist", "150"); ok("mass x distance: 20 t x 150 km = 3000 tkm -> 0.300 tCO2e", "0.300 tCO2e" in pg.inner_text("#prev") and "3000 tkm" in pg.inner_text("#prev"))
    pg.select_option("#f_cat", "cat1"); pg.select_option("#f_method", "spend"); pg.fill("#f_qty", "1000"); pg.select_option("#f_unit", "USD"); ok("spend in the wrong currency is blocked (no silent conversion)", "Incompatible" in pg.inner_text("#prev"))
    # pages
    pg.click("#nav >> text=Scope 3"); pg.wait_for_selector("text=Category relevance and coverage"); ok("Scope 3 page lists 15 categories with statuses and exclusion justification", pg.locator("table >> nth=0 >> tr").count() == 16 and "No investments held" in pg.inner_text("main"))
    pg.click("#nav >> text=Emission factors"); ok("factor library shows illustrative badges", pg.locator(".ill").count() >= 40)
    pg.click("#nav >> text=Report"); pg.wait_for_selector("text=Consolidated GHG Inventory"); rt = pg.inner_text("main"); ok("report: summary, both Scope 2 methods, coverage, methodology, references, exclusions", all(k in rt for k in ["APPROVED Scope 2, location-based", "APPROVED Scope 2, market-based", "Scope 3 category coverage", "Calculation methodology", "Emission factor references", "Assumptions, exclusions", "DRAFT:", "standalone demonstration"]))
    with pg.expect_download() as dl: pg.click("#csvbtn")
    ok("CSV download works", dl.value.suggested_filename.endswith(".csv"))
    pg.select_option("#role", "viewer"); pg.click("#nav >> text=Register"); ok("read-only role has no workflow buttons", pg.locator("tr:has(td) button").count() == 0)
    pg.click("#resetbtn"); after2 = pg.evaluate("__check()"); ok("reset restores the original sample data", abs(after2["totL"][0] - before["totL"][0]) < 1e-9)
    b.close()
print("\n".join(log)); print("JS errors:", errs or "none")
