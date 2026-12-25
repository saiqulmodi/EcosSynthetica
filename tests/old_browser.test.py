"""Stratos #40: the phone never shows a blank page, also on older phone browsers.

    python tests/old_browser.test.py

Headless Chromium cannot be an old Safari, so the old browser is imitated:
1) "old browser": index.html is served WITHOUT its import map (Safari before 16.4 / Chrome before 89 have none) and the
   newer built-ins the game uses are deleted before any script runs (Array/String .at, .flat, .flatMap,
   Object.fromEntries, Promise.allSettled, globalThis). The path screen, Nature Trail, Eco Scientist and Eco
   Professional must still open, with no page errors.
2) "cannot start": js/main.js fails to load. Instead of a blank page with the corner buttons, the message and a
   reload button show, and the corner Q/A Bank / Quit buttons are hidden.
Both inside an iframe (like stratos.games) on a phone (390x844).
"""
import os, re, sys, threading
from http.server import SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qserver import QueueServer  # noqa: E402

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")
WRAP = '<!DOCTYPE html><html><body style="margin:0"><iframe name="g" src="index.html" style="border:0;width:100vw;height:100vh;display:block"></iframe></body></html>'
OLD = """(() => { for (const [o, k] of [[Array.prototype, 'at'], [String.prototype, 'at'], [Array.prototype, 'flat'], [Array.prototype, 'flatMap'],
  [Object, 'fromEntries'], [Promise, 'allSettled']]) delete o[k]; try { delete globalThis.globalThis; } catch (e) {} })();"""

fails = 0
def check(cond, msg):
    global fails
    if not cond: fails += 1
    print(("ok  " if cond else "FAIL"), msg, flush=True)

class H(SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=HERE, **k)
    def log_message(s, *a): pass
    def do_GET(s):
        if s.path.startswith("/__wrap.html"):
            b = WRAP.encode(); s.send_response(200); s.send_header("Content-Type", "text/html"); s.end_headers(); s.wfile.write(b); return
        return super().do_GET()
srv = QueueServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/__wrap.html"

def no_importmap(route):
    html = open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    html2 = re.sub(r'<script type="importmap">.*?</script>', "", html, flags=re.S)
    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=html2)
    no_importmap.removed = html2 != html

with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True, args=["--mute-audio", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"])
    # 1) old browser
    for tier, ready in (("explorer", "#exPanel [data-m=plants]"), ("scientist", "#start:not([hidden]) #btnBegin"), ("professional", "#proMain [data-track]")):
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, service_workers="block")
        ctx.add_init_script(OLD)
        ctx.route(re.compile(r".*/index\.html(\?.*)?$"), no_importmap)
        p = ctx.new_page(); errs = []
        p.on("pageerror", lambda e: errs.append(str(e)[:160]))
        p.on("console", lambda m: m.type == "error" and errs.append(m.text[:160]))
        p.goto(URL)
        g = p.frame(name="g")
        try:
            g.wait_for_selector("#paths .path-card", timeout=60000)
            g.evaluate("() => { const p = JSON.parse(localStorage.getItem('ecos-profiles-v2')); p.list[0].placement = { scientist: true, professional: true }; localStorage.setItem('ecos-profiles-v2', JSON.stringify(p)); location.reload(); }")
            p.wait_for_timeout(500); g = p.frame(name="g"); g.wait_for_selector("#paths .path-card", timeout=60000)
            if tier == "explorer":
                check(no_importmap.removed, "old browser: index.html served without its import map")
                check(g.evaluate("() => [].at === undefined || typeof [].at === 'function'") and g.evaluate("() => typeof [].flat === 'function' && typeof Object.fromEntries === 'function' && typeof Promise.allSettled === 'function'"),
                      "old browser: the deleted built-ins are back (index.html stand-ins)")
                check(g.locator("#paths .path-card").count() == 3, "old browser: the path screen shows its 3 paths")
            g.locator(f"[data-play={tier}]").first.dispatch_event("click")
            g.wait_for_selector(ready, timeout=90000, state="attached")
            check(True, f"old browser: {tier} opens")
        except Exception as e:
            check(False, f"old browser: {tier} did not open ({str(e).splitlines()[0][:120]})")
        check(not errs, f"old browser: {tier}, no page errors {errs[:3]}")
        ctx.close()
    # 2) cannot start
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, service_workers="block")
    ctx.route(re.compile(r".*/js/main\.js$"), lambda r: r.fulfill(status=404, body="missing"))
    p = ctx.new_page(); p.goto(URL); g = p.frame(name="g")
    g.wait_for_load_state("load"); p.wait_for_timeout(2500)
    check(g.evaluate("() => !document.getElementById('fatal').hidden"), "cannot start: the message shows (not a blank page)")
    check(g.evaluate("() => /too old|update/.test(document.getElementById('fatal').textContent)"), "cannot start: it says to update the browser or use Chrome")
    check(g.evaluate("() => { const h = document.querySelector('.hud-actions'); return !h || getComputedStyle(h).display === 'none'; }"), "cannot start: the corner Q/A Bank / Quit buttons are hidden")
    check(g.evaluate("() => !!document.querySelector('#fatal button')"), "cannot start: a reload button")
    p.screenshot(path=os.path.join(os.path.expanduser("~"), "Documents", "EcosSynthetica_fit_tests", "old_browser_cannot_start.jpg"), type="jpeg", quality=60)
    ctx.close()
    b.close()
srv.shutdown()
print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
