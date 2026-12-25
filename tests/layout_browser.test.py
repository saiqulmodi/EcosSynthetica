"""Phone layout (cache ecos-v9): the corner Q/A Bank / Quit row and the joystick no longer cover controls. Real taps in
headless Chromium (Playwright):

    python tests/layout_browser.test.py            # this folder (must pass)
    python tests/layout_browser.test.py b29ae3a    # an older version from git history, served the same way (fails there)

Devices: Pixel 7 (412x839), a shorter Pixel 7 (412x730), iPhone SE (320x568) and Pixel 7 landscape (863x360).
Each tap is a real mouse click at the centre of the control, so whatever is drawn on top receives it.
1) Eco Scientist start screen: English / हिन्दी / বাংলা each switch the page language (no Q/A Bank tab opens, no Quit).
2) In the world: Desk, Q&A, Codex and Lab open; NEET Close closes the panel; the joystick still drags its knob.
3) Desktop 1280x800: the positions of the start screen, corner row, HUD, action buttons and NEET panel are identical to
   aab6533 (the tested Stratos version, 25-Dec), which is served from git history next to this folder.
The player is the returning-player fixture (tests/returning-player-v6.json), loaded into a fresh profile; service
workers are off here (tests/offline_browser.test.py covers the worker). Profiles are short folders (C:\\t\\ly\\..).
"""
import io, json, os, shutil, subprocess, sys, tarfile, tempfile, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qserver import QueueServer

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "aab6533"                                     # desktop must look exactly like the tested Stratos version (25-Dec; was b29ae3a)
PROF = r"C:\t\ly"
FIX = json.load(open(os.path.join(HERE, "tests", "returning-player-v6.json"), encoding="utf-8"))["keys"]
if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")

TMP = tempfile.mkdtemp(prefix="ely-")
def extract(rev):
    d = os.path.join(TMP, rev)
    tar = subprocess.run(["git", "-C", HERE, "archive", rev, "--", ".", ":!node_modules", ":!www", ":!android"], capture_output=True, check=True).stdout
    with tarfile.open(fileobj=io.BytesIO(tar)) as t: t.extractall(d, filter="data")
    return d
def serve(folder):
    class H(SimpleHTTPRequestHandler):
        def __init__(s, *a, **k): super().__init__(*a, directory=folder, **k)
        def log_message(s, *a): pass
    srv = QueueServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"

TEST_REV = sys.argv[1] if len(sys.argv) > 1 else None
srv_t, URL = serve(extract(TEST_REV) if TEST_REV else HERE)
srv_b, URL_BASE = serve(extract(BASE))

fails = 0
def check(cond, msg):
    global fails
    if not cond: fails += 1
    print(("ok  " if cond else "FAIL"), msg, flush=True)

R = "(e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }"
HIT = "([x, y]) => { const e = document.elementFromPoint(x, y); const c = e && e.closest('[id],[class]'); return c ? (c.id ? '#' + c.id : '.' + [...c.classList].join('.')) : null; }"
def rect(p, sel): return p.locator(sel).first.evaluate(R)
def mid(r): return (r[0] + r[2] / 2, r[1] + r[3] / 2)
def tap(p, sel):
    """A real click at the centre of the control; returns what was on top there."""
    xy = mid(rect(p, sel)); hit = p.evaluate(HIT, list(xy)); p.mouse.click(*xy); p.wait_for_timeout(400); return hit
def hidden(p, sel): return p.evaluate("(s) => document.querySelector(s).hidden", sel)

def open_scientist(pw, name, opts, url):
    path = os.path.join(PROF, name); shutil.rmtree(path, ignore_errors=True)
    assert len(path) < 40, path
    opts = dict(opts); opts.pop("default_browser_type", None)
    c = pw.chromium.launch_persistent_context(path, headless=True, channel="chromium", service_workers="block",
        args=["--mute-audio", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"], **opts)
    p = c.pages[0]; p.on("dialog", lambda d: d.dismiss())          # a covered Quit would ask "Quit and return to start?"
    p.goto(url); p.evaluate("(fx) => { localStorage.clear(); for (const [k, v] of Object.entries(fx)) localStorage.setItem(k, v); }", FIX)
    p.reload(); p.wait_for_selector("#paths:not([hidden]) .path-card", timeout=60000)
    p.click("[data-play=scientist]"); p.wait_for_function("!!(window.ecos && window.ecosUI)", timeout=60000)
    p.wait_for_selector("#start:not([hidden]) #langPick .tab", timeout=30000); p.wait_for_timeout(500)
    return c, p

def enter_world(p):
    p.locator("#langPick .tab").first.dispatch_event("click"); p.wait_for_timeout(200)   # back to English for the rest
    p.click("#btnBegin", force=True); p.wait_for_timeout(800)
    for _ in range(4):                                                        # the form's intro, if shown
        b = p.locator("#dialog:not([hidden]) #dlgButtons button")
        if b.count(): b.last.click(force=True); p.wait_for_timeout(300)
    p.wait_for_selector("#btnDesk", timeout=20000); p.wait_for_timeout(400)

def phone(pw, name, opts):
    c, p = open_scientist(pw, name, opts, URL)
    vp = p.viewport_size; dev = f"{name} {vp['width']}x{vp['height']}"
    # 1) the three language tabs
    for i, want in enumerate(["en", "hi", "bn"]):
        if i == 0: p.locator("#langPick .tab").nth(1).dispatch_event("click"); p.wait_for_timeout(200)   # start from Hindi so English must change it
        n = len(c.pages); hit = tap(p, f"#langPick .tab >> nth={i}")
        got = p.evaluate("document.documentElement.lang"); extra = len(c.pages) - n
        for e in c.pages[1:]: e.close()
        check(got == want and extra == 0, f"{dev}: language tab {want} switches the language (got {got}, top: {hit}, new tabs {extra})")
    # 2) the world
    enter_world(p)
    for sel, modal in [("#btnDesk", "#desk"), ("#btnNeet", "#academicModal"), ("#btnCodex", "#codex"), ("#btnLab", "#lab")]:
        hit = tap(p, sel); ok = not hidden(p, modal)
        check(ok, f"{dev}: {sel} {rect(p, sel)} opens {modal} (top: {hit})")
        if modal == "#academicModal":
            if not ok: p.evaluate("document.getElementById('btnNeet').click()"); p.wait_for_timeout(400)   # still check its Close
            r = rect(p, "#btnAcademicClose"); hit = tap(p, "#btnAcademicClose")
            check(hidden(p, modal), f"{dev}: NEET Close {r} closes the panel (top: {hit})")
        if not hidden(p, modal): p.evaluate("(s) => { document.querySelector(s).hidden = true; }", modal)
    j = rect(p, "#joy"); x, y = mid(j)
    p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x, y - 40, steps=4); k = rect(p, "#joyKnob"); p.mouse.up()
    check(k[1] + k[3] / 2 < y - 20, f"{dev}: the joystick {j} still drags (knob centre {k[1] + k[3] // 2} from {int(y)})")
    c.close()

DESK_SEL = ["#start .start-inner", "#langPick", "#btnBegin", ".hud-actions", "#btnQuitApp", "#hudLeft", "#hudRight",
            "#actions", "#btnDesk", "#btnNeet", "#btnCodex", "#btnLab", "#btnScan", "#keysHint", "#targetChip", "#btnEvolve"]
def desktop_rects(pw, name, url):
    c, p = open_scientist(pw, name, {"viewport": {"width": 1280, "height": 800}}, url)
    out = {"start": {s: rect(p, s) for s in DESK_SEL[:5]}}
    out["z"] = p.evaluate("['#start', '#academicModal', '#joy', '#targetChip'].map((s) => getComputedStyle(document.querySelector(s)).zIndex + ' ' + getComputedStyle(document.querySelector(s)).bottom + ' ' + getComputedStyle(document.querySelector(s)).paddingTop)")
    enter_world(p)
    p.evaluate("for (const i of ['targetChip', 'btnEvolve']) document.getElementById(i).hidden = false")
    out["world"] = {s: rect(p, s) for s in DESK_SEL[5:]}
    p.evaluate("for (const i of ['targetChip', 'btnEvolve']) document.getElementById(i).hidden = true")
    # the panel's height follows the question drawn at random, so compare what does not: its left edge and width, and
    # where Close sits inside its header
    tap(p, "#btnNeet"); pn, cl = rect(p, "#academicModal .panel"), rect(p, "#btnAcademicClose")
    out["neet"] = {"panel left, width": pn[0::2], "Close left, top-in-panel, size": [cl[0], cl[1] - pn[1], cl[2], cl[3]]}
    tap(p, "#btnAcademicClose"); out["neet_closed"] = hidden(p, "#academicModal")
    c.close(); return out

with sync_playwright() as pw:
    P7 = pw.devices["Pixel 7"]
    for name, opts in [("p7", P7), ("p7s", {**P7, "viewport": {"width": 412, "height": 730}}),
                       ("se", pw.devices["iPhone SE"]), ("p7l", pw.devices["Pixel 7 landscape"])]:
        phone(pw, name, opts)
    a = desktop_rects(pw, "dbase", URL_BASE); b = desktop_rects(pw, "dnow", URL)
    for part in a:
        check(a[part] == b[part], f"desktop 1280x800 {part}: identical to {BASE}" + ("" if a[part] == b[part] else f"\n     {BASE}: {a[part]}\n     now:  {b[part]}"))
    check(b["neet_closed"], "desktop 1280x800: NEET Close closes the panel")
srv_t.shutdown(); srv_b.shutdown()
shutil.rmtree(TMP, ignore_errors=True); shutil.rmtree(PROF, ignore_errors=True)
print(f"\n{fails} FAILED" if fails else "\nall passed")
sys.exit(1 if fails else 0)
