"""Makes a returning-player save by REAL CLICKS on the v9 game (sw.js cache 'ecos-v9', commit 924505e) in headless
Chromium (Playwright), and writes every localStorage key the game stored. Nothing is written by hand.

    python tests/fixture_v9_make.py --live --out tests/returning-player-v9.json   # the LIVE site (how the fixture was made)
    python tests/fixture_v9_make.py --rev 924505e --out <file>                   # commit 924505e from git history, served locally
                                                                                 # (tests/fixture_v9.test.mjs runs this)
Profiles are SHORT folders (C:\\t\\fx\\.., under 40 characters). Service workers run for real.

Clicks, in order:
 1) first visit; Change player -> Delete the auto-made 'Player 1' -> New player 'Asha', Class 11 (first profile, so her
    Scientist save key is ecos-synthetica-v1);
 2) Eco Scientist placement test with the right answers (passes, placement.scientist); today's nature question (first
    option); Eco Explorer -> Plants: story cards, the 3D mission (plant and water 3 trees by tapping the glowing goals),
    the 3-question check (first option each), Home, then the site is opened again (on this version the map panel covers
    the Back button); Eco Scientist -> Begin -> Scan until the game saves;
 3) Change player -> New player 'Ravi', Class 12 (second profile, key ecos-synthetica-v1:<id>): the same steps;
 4) Change player -> Asha again (active profile = the first one);
 5) the path screen's Q/A Bank link (new tab) -> Register (name filled in from the game) -> Eco Professional tab:
    3 answers (first option each) -> Eco Scientist tab: 1 answer (score card ecos-qa-players-v1).
"""
import argparse, io, json, os, shutil, subprocess, sys, tarfile, tempfile, threading, time, urllib.request
from datetime import datetime
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIVE = "https://saiqulmodi.github.io/EcosSynthetica/"
REV = "924505e"
if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")

ap = argparse.ArgumentParser()
ap.add_argument("--live", action="store_true", help="play the live site instead of a commit served locally")
ap.add_argument("--rev", default=REV, help="commit to serve locally (default 924505e)")
ap.add_argument("--out", required=True)
ap.add_argument("--prof", default=r"C:\t\fx\a", help="short profile folder")
a = ap.parse_args()
assert len(a.prof) < 40, a.prof

def git(*args): return subprocess.run(["git", "-C", HERE, *args], capture_output=True, check=True).stdout
FULL = git("rev-parse", a.rev).decode().strip()

# right answers of the placement test, from the commit's own question packs (question text -> right option text)
ANS = {}
for i in range(4):
    for q in json.loads(git("show", f"{FULL}:content/questions/scientist/form-{i}.json").decode("utf-8")):
        ANS.setdefault(" ".join(q["q"].split()), set()).add(" ".join(q["opts"][q["ans"]].split()))

if a.live:
    URL = LIVE
    live_sw = urllib.request.urlopen(urllib.request.Request(LIVE + "sw.js", headers={"Cache-Control": "no-cache"}), timeout=30).read()
    if live_sw != git("show", f"{FULL}:sw.js"):
        sys.exit(f"the live sw.js is not the one of {FULL[:7]}: stop")
else:
    site = os.path.join(tempfile.mkdtemp(prefix="efx-"), "site")
    tar = git("archive", FULL, "--", ".", ":!node_modules", ":!www", ":!android")
    with tarfile.open(fileobj=io.BytesIO(tar)) as t: t.extractall(site, filter="data")
    class H(SimpleHTTPRequestHandler):
        def __init__(s, *x, **k): super().__init__(*x, directory=site, **k)
        def log_message(s, *x): pass
    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    URL = f"http://127.0.0.1:{srv.server_address[1]}/"

def log(*m): print("  ", *m, flush=True)

def paths(p): p.wait_for_selector("#paths:not([hidden]) .path-card", timeout=90000)

def placement(p):
    p.click("[data-place=scientist]")
    for _ in range(10):
        p.wait_for_selector("#shellModal .question", timeout=30000)
        good = ANS.get(" ".join(p.inner_text("#shellModal .question").split()), set())
        opts = p.locator("#shellModal .qopt"); hit = 0
        for k in range(opts.count()):
            if " ".join(opts.nth(k).inner_text()[1:].split()) in good: hit = k
        opts.nth(hit).click(); p.click("#plNext")
    txt = p.inner_text("#shellModal .score"); p.click("#plDone")
    log("placement test", txt)

def daily(p):
    p.click(".daily-btn"); p.wait_for_selector("#dailyBox [data-i]", timeout=30000)
    p.locator("#dailyBox [data-i]").first.click(); p.wait_for_selector("#dailyBox .feedback")
    p.click("#dailyClose"); log("daily question answered")

GOAL = """() => { const g0 = window.ecosExplorer; const w = g0 && g0.world; if (!w || !w.pending) return null;
  const g = w.pending.goals[0], v = w.player.position.clone(); g.hit.getWorldPosition(v); v.project(w.camera);
  const r = w.dom.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z, id: g.id, l: r.left, t: r.top, w: r.width, h: r.height }; }"""

def explorer(p):
    p.click("[data-play=explorer]"); p.wait_for_selector("#exPanel [data-m=plants]", timeout=90000)
    p.click("#exPanel [data-m=plants]")
    while p.locator("#exWrap:not([hidden]) #exNext").count():          # story cards, the last one starts the mission
        p.click("#exWrap #exNext"); p.wait_for_timeout(250)
    end, n = time.time() + 300, 0
    while time.time() < end and not p.locator("#exWrap:not([hidden]) .ex-opt").count():
        if p.locator("#exWrap:not([hidden]) #exFactOk").count(): p.click("#exFactOk"); continue
        g = p.evaluate(GOAL)
        if not g: p.wait_for_timeout(300); continue
        # the goal on screen: tap it; off screen: tap the ground towards it (the player walks, the camera follows)
        x = min(max(g["x"], g["l"] + 0.1 * g["w"]), g["l"] + 0.9 * g["w"])
        y = min(max(g["y"], g["t"] + 0.25 * g["h"]), g["t"] + 0.8 * g["h"])
        if g["z"] > 1: x, y = g["l"] + g["w"] / 2, g["t"] + 0.75 * g["h"]
        p.mouse.click(x, y); n += 1
        p.wait_for_timeout(900)
    if not p.locator("#exWrap:not([hidden]) .ex-opt").count(): sys.exit("Explorer: the Plants mission did not finish")
    log(f"Explorer Plants mission done ({n} taps)")
    for _ in range(3):                                                   # the check
        p.wait_for_selector("#exWrap .ex-opt:not([disabled])", timeout=30000)
        p.locator("#exWrap .ex-opt").first.click(); p.click("#exWrap #exNext")
    p.wait_for_selector("#exDone", timeout=30000); p.click("#exDone")
    p.wait_for_selector("#exPanel [data-m=plants]", timeout=30000)
    # the map panel covers the Back button on this version, so the player reopens the site (the module is saved already)
    p.goto(URL); paths(p)
    log("Explorer check answered, back on the path screen")

def scientist(p, key):
    p.click("[data-play=scientist]"); p.wait_for_function("!!(window.ecos && window.ecosUI)", timeout=90000)
    p.click("#btnBegin"); p.wait_for_timeout(800)
    for _ in range(3):                                                   # the form's intro
        if p.locator("#dialog:not([hidden]) button").count(): p.locator("#dialog:not([hidden]) button").last.click(); p.wait_for_timeout(300)
    for _ in range(6):                                                   # the game saves when an organism is scanned
        for _ in range(3):                                               # an intro that opened late: its button, as a player would
            if p.locator("#dialog:not([hidden]) button").count(): p.locator("#dialog:not([hidden]) button").last.click(); p.wait_for_timeout(300)
        p.click("#btnScan")
        try: p.wait_for_function("(k) => !!localStorage.getItem(k)", arg=key, timeout=15000); break
        except Exception: pass
    if not p.evaluate("(k) => !!localStorage.getItem(k)", key): sys.exit(f"Scientist: no save under {key}")
    log(f"Scientist scan saved ({key})")
    p.goto(URL); paths(p)

def new_player(p, name, cls):
    p.click("#btnWho"); p.click("#pfNew")
    p.fill("#pfName", name); p.select_option("#pfClass", str(cls)); p.click("#pfForm button[type=submit]")
    p.wait_for_selector("#shellModal", state="hidden"); paths(p)

def store(p): return p.evaluate("() => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]))")
def profiles(p): return json.loads(store(p)["ecos-profiles-v2"])

shutil.rmtree(a.prof, ignore_errors=True)
with sync_playwright() as pw:
    c = pw.chromium.launch_persistent_context(a.prof, headless=True, channel="chromium", service_workers="allow",
        viewport={"width": 1280, "height": 800}, args=["--mute-audio", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"])
    errs = []
    def watch(pg):
        pg.on("dialog", lambda d: d.accept())
        pg.on("pageerror", lambda e: errs.append(str(e)))
    c.on("page", watch)
    p = c.pages[0] if c.pages else c.new_page(); watch(p)
    p.goto(URL); paths(p)
    p.wait_for_function("navigator.serviceWorker.controller", timeout=90000)
    worker = p.evaluate("navigator.serviceWorker.controller.scriptURL")
    log("worker", worker)

    # 1) the auto-made 'Player 1' out, 'Asha' in as the first profile
    auto = profiles(p)["list"][0]["id"]
    p.click("#btnWho"); p.click(f"[data-del='{auto}']")
    p.wait_for_selector("#pfName"); p.fill("#pfName", "Asha"); p.select_option("#pfClass", "11"); p.click("#pfForm button[type=submit]")
    p.wait_for_selector("#shellModal", state="hidden"); paths(p)
    a1 = profiles(p)["list"][0]
    assert a1["name"] == "Asha" and a1["saveKey"] == "ecos-synthetica-v1", a1
    # 2) Asha plays
    placement(p); daily(p); explorer(p); scientist(p, "ecos-synthetica-v1")
    # 3) Ravi, the second profile
    new_player(p, "Ravi", 12)
    r2 = profiles(p)["list"][1]
    assert r2["saveKey"] == f"ecos-synthetica-v1:{r2['id']}", r2
    placement(p); daily(p); explorer(p); scientist(p, r2["saveKey"])
    # 4) Asha is the active player again
    p.click("#btnWho"); p.click(f".pf-pick[data-id='{a1['id']}']"); p.wait_for_selector("#shellModal", state="hidden")
    # 5) the Q/A Bank score card, opened from the path screen's link
    with c.expect_page() as info: p.click("#pathsFoot a[href='qa-bank.html']")
    q = info.value; q.wait_for_load_state()
    q.wait_for_selector("#playerName"); q.click("#playerBar button.btn-nav")
    for game, n in [("professional", 3), ("scientist", 1)]:
        q.click(f".game-tab[data-game={game}]"); q.wait_for_selector(".qa-card .qa-option:not([disabled])", timeout=90000)
        for i in range(n):
            q.locator(".qa-card").nth(i).locator(".qa-option").first.click()
            q.wait_for_selector(f"#qa-{i} .qa-result", timeout=30000)
    log("Q/A Bank: registered, 4 answers")
    q.close()
    p.goto(URL); paths(p)
    keys = store(p)
    caches = p.evaluate("caches.keys()")
    c.close()

if errs: log("page errors:", errs[:5])
now = datetime.now().astimezone()
out = {
    "_comment": [
        f"Returning-player fixture, made on {now:%d-%b-%Y} from {'the LIVE v9 game (' + LIVE + ')' if a.live else 'commit ' + FULL[:7] + ' served locally from git history'},",
        f"commit {FULL} (sw.js cache 'ecos-v9'; the live sw.js was checked byte-identical to this commit's) by tests/fixture_v9_make.py:" if a.live
        else f"commit {FULL} (sw.js cache 'ecos-v9') by tests/fixture_v9_make.py:",
        "REAL clicks in headless Chromium (Playwright), fresh short profile folder, service workers on:",
        "1) Player 1 deleted -> 'Asha', Class 11 (first profile: Scientist key ecos-synthetica-v1); 2) Asha: Scientist placement test passed,",
        "today's nature question, Explorer Plants (3D mission + 3-question check), Eco Scientist Begin + Scan; 3) 'Ravi', Class 12 (second",
        "profile: key ecos-synthetica-v1:<id>), the same steps; 4) Asha active again; 5) qa-bank.html: Register, 3 Eco Professional answers",
        "and 1 Eco Scientist answer (ecos-qa-players-v1). 'keys' holds EVERY localStorage value exactly as the page stored it (strings).",
    ],
    "made": {"site": URL if a.live else f"git {FULL[:7]} on localhost", "commit": FULL, "date": now.isoformat(timespec="seconds"),
             "worker": worker.replace(URL, "<site>/"), "caches": caches},
    "keys": keys,
}
os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
with open(a.out, "w", encoding="utf-8", newline="\n") as f: json.dump(out, f, ensure_ascii=False, indent=2); f.write("\n")
print("wrote", a.out, "keys:", ", ".join(keys))
