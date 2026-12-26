"""Phone-layout fix: sw.js ecos-v15 (css/tiers.css changed) and the offline Retry panels, in headless Chromium (Playwright), desktop and Pixel 7:

    python tests/offline_browser.test.py

The game is served on one local address whose files can be switched: first the live v8 version (BEFORE, b29ae3a, taken
from git history), then this folder, so a returning player's save and service worker really come from v8 at the same
address. Service workers run for real. Profiles are SHORT folders (C:\\t\\ec\\..), well under 40 characters.
1) returning player: on the live v8 version a fresh player makes a save by real clicks (Scientist placement test,
   Class 9, today's nature question, Eco Scientist -> Begin -> Scan), so all three save keys (ecos-profiles-v2,
   ecos-progress-v2:<id>, ecos-synthetica-v1) are written by v8 itself; then the folder switches to this version:
   v9 takes control, ecos-v8 is deleted, the other games' caches setu-shilpa-v13 and bridgeworks-campus-v19 are KEPT,
   every core and background file is in ecos-v15, and the three save keys are byte-identical. Offline: the path screen
   loads, all three tiers start, the Scientist quiz answers and the Professional placement test passes.
2) new player: v9 caches everything on the first visit; offline the path screen, a placement test and the tiers work.
3) an uncached file offline: the worker answers 503; Explorer shows the panel (English, Hindi, Bengali) with Retry and
   Back; Retry offline shows it again; Back returns to the paths; back online Retry starts the tier. The same for the
   placement test (Retry) and qa-bank.html (Retry). qa-bank.html works offline when its packs are cached.
4) a slow or failing background download: v9 still takes control within seconds, the path screen works, and offline a
   tier whose files are not saved yet shows the panel; back online Retry starts it.
5) no page errors, console errors, failed requests or HTTP errors while online, apart from the known lookups listed in
   KNOWN (the local hub on localhost:8094, the hub folder next to the game, and two files the game asks for that do
   not exist: the Professional placement pack and the English/Hindi voice lists).
"""
import io, json, os, re, shutil, subprocess, sys, tarfile, tempfile, threading, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scan_walk import scan_and_walk
from qserver import QueueServer
from sw_build import active_build

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BEFORE = "b29ae3a"                                   # the live version (sw.js ecos-v8)
PROF = r"C:\t\ec"
OTHERS = ["setu-shilpa-v13", "bridgeworks-campus-v19"]
TXT = {"en": ("This needs an internet connection the first time you open it.", "Retry", "Back"),
       "hi": ("पहली बार खोलने पर इसके लिए इंटरनेट कनेक्शन चाहिए।", "फिर से कोशिश करें", "वापस"),
       "bn": ("প্রথমবার খোলার সময় ইন্টারনেট সংযোগ লাগবে।", "আবার চেষ্টা করো", "ফিরে যাও")}
KNOWN = re.compile(r"localhost:8094|/NCERT_QA_Hub/|professional/placement\.json|content/audio/(en|hi)/index\.json|fonts\.g")
if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")

# the worker's file lists, read from sw.js itself
LISTS = json.loads(subprocess.run(["node", "-e", "const vm=require('vm');const c={self:{addEventListener(){}}};"
    "vm.runInNewContext(require('fs').readFileSync('sw.js','utf8')+';this.L={CORE,BACKGROUND}',c);console.log(JSON.stringify(c.L))"],
    cwd=HERE, capture_output=True, text=True, check=True).stdout)
ALL = LISTS["CORE"] + LISTS["BACKGROUND"]
# correct answers for the placement tests (question text -> right option text)
ANS = {}
for f in [f"content/questions/scientist/form-{i}.json" for i in range(4)]:
    for q in json.load(open(os.path.join(HERE, f), encoding="utf-8")):
        ANS.setdefault(" ".join(q["q"].split()), set()).add(" ".join(q["opts"][q["ans"]].split()))

fails = 0
def check(cond, msg):
    global fails
    if not cond: fails += 1
    print(("ok  " if cond else "FAIL"), msg, flush=True)

TMP = tempfile.mkdtemp(prefix="eco-")
OLD = os.path.join(TMP, "old")
tar = subprocess.run(["git", "-C", HERE, "archive", BEFORE, "--", ".", ":!node_modules", ":!www", ":!android"], capture_output=True, check=True).stdout
with tarfile.open(fileobj=io.BytesIO(tar)) as t: t.extractall(OLD, filter="data")
SITE = [HERE]
SLOW, FAIL = {}, set()                                 # path -> seconds to wait; paths that answer 500
class Switch(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=SITE[0], **k)
    def log_message(self, *a): pass
    def do_GET(self):
        f = self.path.split("?")[0].lstrip("/")
        if f in FAIL: self.send_error(500); return
        if f in SLOW: time.sleep(SLOW[f])
        super().do_GET()
srv = QueueServer(("127.0.0.1", 0), Switch)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/"

def browser(pw, dev, name):
    path = os.path.join(PROF, f"{dev[0]}{name}"); shutil.rmtree(path, ignore_errors=True)
    assert len(path) < 40, path
    opts = dict(pw.devices["Pixel 7"]) if dev == "pixel7" else {"viewport": {"width": 1280, "height": 800}}
    opts.pop("default_browser_type", None)
    c = pw.chromium.launch_persistent_context(path, headless=True, channel="chromium", service_workers="allow",
        args=["--mute-audio", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"], **opts)
    st = {"errs": [], "quiet": False, "offline": [], "s503": []}
    def add(m):
        if KNOWN.search(m): return
        (st["offline"] if st["quiet"] else st["errs"]).append(m)
    def watch(p):
        p.on("pageerror", lambda e: add(f"pageerror: {e}"))
        p.on("console", lambda m: m.type == "error" and add(f"console: {m.text} {m.location.get('url', '')}"))
        p.on("response", lambda r: (r.status >= 400 and add(f"HTTP {r.status} {r.url}"), r.status == 503 and st["s503"].append(r.url)))
        p.on("requestfailed", lambda r: "ERR_ABORTED" not in (r.failure or "") and add(f"failed {r.url} ({r.failure})"))
        p.on("dialog", lambda d: d.accept())
    c.on("page", watch)
    for p in c.pages: watch(p)
    return c, st, path

def page(c): return c.pages[0] if c.pages else c.new_page()
def paths(p): p.wait_for_selector("#paths:not([hidden]) .path-card", timeout=60000)
def keys(p):
    """The three save keys: ecos-profiles-v2, ecos-progress-v2:<id> and ecos-synthetica-v1, exactly as stored."""
    return p.evaluate("""() => Object.fromEntries(Object.keys(localStorage).filter((k) => k === 'ecos-profiles-v2'
      || k.startsWith('ecos-progress-v2:') || k === 'ecos-synthetica-v1').sort().map((k) => [k, localStorage.getItem(k)]))""")
def cache_names(p): return p.evaluate("caches.keys()")
def cached(p): return set(p.evaluate("caches.open('ecos-v15').then((c) => c.keys()).then((ks) => ks.map((r) => r.url))"))
def wait_v9(p, t=120):
    end = time.time() + t
    while time.time() < end:
        s = p.evaluate("""(async () => { const r = await navigator.serviceWorker.getRegistration();
          return { active: !!(r && r.active && navigator.serviceWorker.controller), names: await caches.keys(),
                   v9: r && r.active ? (await (await fetch(r.active.scriptURL, { cache: 'no-store' })).text()).includes("'ecos-v15'") : false }; })()""")
        if s["active"] and s["v9"] and "ecos-v15" in s["names"] and "ecos-v8" not in s["names"] and not p.evaluate("navigator.serviceWorker.getRegistration().then((r) => !!(r.installing || r.waiting))"):
            return True
        time.sleep(0.5)
    print("     (worker state:", s, ")")
    return False
def wait_all(p, t=120, log=None):
    """The background files download after v9 takes over: wait until every file is saved. The cache is read ONCE per
    check. With a BgLog, each file still missing at the deadline is printed with its network log and the worker state."""
    end = time.time() + t
    while True:
        have = cached(p)
        miss = [f for f in ALL if url_of(f) not in have]
        if not miss: return True
        if time.time() >= end: break
        time.sleep(0.5)
    if log: log.report(p, miss)
    return False

class BgLog:
    """The page's network log for the core and background files (Playwright context events, which include the service
    worker's own requests) and the worker's state (CDP ServiceWorker), from the moment it is made. Prints only when
    report() is called, i.e. only when a file is still missing at the deadline."""
    def __init__(self, c, p):
        self.c, self.t0, self.rows, self.sw, self.files = c, time.time(), [], {}, set(ALL)
        self.cdp = c.new_cdp_session(p)
        self.cdp.on("ServiceWorker.workerVersionUpdated", self._sw)
        self.cdp.send("ServiceWorker.enable")
        self.h = {"request": self._req, "requestfinished": self._fin, "requestfailed": self._fail}
        for ev, fn in self.h.items(): c.on(ev, fn)
    def _t(self): return round(time.time() - self.t0, 2)
    def _sw(self, e):
        for v in e.get("versions", []):
            self.sw[v.get("versionId")] = {"script": (v.get("scriptURL") or "").replace(URL, ""), "status": v.get("status"), "running": v.get("runningStatus"), "at": self._t()}
    def _req(self, r):
        f = r.url.split("?")[0].replace(URL, "") or "./"
        if f in self.files:
            self.rows.append({"r": r, "file": f, "start": self._t(), "end": None, "status": None, "failure": None, "worker": r.service_worker is not None})
    def _row(self, r): return next((x for x in reversed(self.rows) if x["r"] is r), None)
    def _fin(self, r):
        x = self._row(r)
        if x: resp = r.response(); x["end"] = self._t(); x["status"] = resp.status if resp else None
    def _fail(self, r):
        x = self._row(r)
        if x: x["end"] = self._t(); x["failure"] = r.failure
    def report(self, p, miss):
        print(f"     {len(miss)} file(s) still missing at the deadline (network log from the update on; times in s since then):", flush=True)
        for f in miss:
            rows = [x for x in self.rows if x["file"] == f]
            print(f"       {f}:" + ("" if rows else " never requested"), flush=True)
            for x in rows:
                print(f"         requested {x['start']} by the {'worker' if x['worker'] else 'page'}, "
                      + (f"ended {x['end']}, status {x['status']}" if x["end"] is not None and not x["failure"] else
                         f"ended {x['end']}, failed: {x['failure']}" if x["failure"] else "not finished"), flush=True)
        reg = p.evaluate("""navigator.serviceWorker.getRegistration().then((r) => r ? { active: r.active && r.active.state,
          waiting: r.waiting && r.waiting.state, installing: r.installing && r.installing.state, controller: !!navigator.serviceWorker.controller } : null)""")
        print(f"       worker state at {self._t()}: registration {reg}; versions {list(self.sw.values())}", flush=True)
    def close(self):
        for ev, fn in self.h.items(): self.c.remove_listener(ev, fn)
        try: self.cdp.detach()
        except Exception: pass
def offline(c, st, on): c.set_offline(on); st["quiet"] = on
def forget(c, p, files):
    """Remove files from the worker cache AND the browser's HTTP cache, as if never downloaded."""
    p.evaluate("(fs) => caches.open('ecos-v15').then((c) => Promise.all(fs.map((f) => c.delete(f))))", files)
    cdp = c.new_cdp_session(p); cdp.send("Network.clearBrowserCache"); cdp.detach()
def url_of(f): return URL + ("" if f == "./" else f)
def panel(p): return p.locator("#shellModal:not([hidden])")
def set_lang(p, l): p.click(f"#pathLang button[data-l={l}]")

REAL_FAILS = []
def press(p, sel):
    """A real click, and nothing else: a covered or failing click is reported (REAL_FAILS, with what covers the button)
    and NOT pressed another way, so the test fails instead of hiding it."""
    try: p.click(sel, timeout=4000)
    except Exception as e:
        cover = p.evaluate("""(s) => { const b = document.querySelector(s); if (!b) return 'not found';
          const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (!r.width || !r.height) return 'not visible';
          if (!e || e === b || b.contains(e)) return 'nothing covers it';
          const h = e.closest('section,[id]') || e, hr = h.getBoundingClientRect();
          return `covered by ${h.tagName.toLowerCase()}#${h.id} [${[hr.left, hr.top, hr.width, hr.height].map(Math.round)}]`; }""", sel)
        REAL_FAILS.append(f"{sel} ({cover}; {str(e).splitlines()[0][:80]})")
        print(f"     real click on {sel} failed: {cover}", flush=True)

def placement(p, tier):
    """Real clicks through a placement test, picking the right answers."""
    p.click(f"[data-place={tier}]")
    for _ in range(10):
        p.wait_for_selector("#shellModal .question", timeout=30000)
        good = ANS.get(" ".join(p.inner_text("#shellModal .question").split()), set())
        opts = p.locator("#shellModal .qopt"); hit = 0
        for k in range(opts.count()):
            if " ".join(opts.nth(k).inner_text()[1:].split()) in good: hit = k
        opts.nth(hit).click(); press(p, "#plNext")
    txt = p.inner_text("#shellModal"); press(p, "#plDone")
    return txt

def play(p, tier, ready):
    p.click(f"[data-play={tier}]")
    p.wait_for_function(f"!!({ready}) || !document.getElementById('shellModal').hidden", timeout=60000)
    return p.evaluate(f"!!({ready})")

READY = {"explorer": "window.ecosExplorer", "scientist": "window.ecos && window.ecosUI", "professional": "window.ecosPro"}

def offline_tiers(c, st, p, dev, label):
    """Offline: reload, the path screen, then each tier from a fresh offline reload."""
    offline(c, st, True)
    for tier in ["explorer", "scientist", "professional"]:
        p.reload(); paths(p)
        check(play(p, tier, READY[tier]), f"{dev} {label}: offline, {tier} starts")
        check(panel(p).count() == 0, f"{dev} {label}: offline, no offline panel for {tier}")
        if tier == "scientist":
            p.click("#btnBegin"); p.wait_for_timeout(500)
            for _ in range(3):                           # a first-time Scientist sees the form's intro first
                if p.locator("#dialog:not([hidden]) button").count(): p.locator("#dialog:not([hidden]) button").last.click(); p.wait_for_timeout(300)
            p.evaluate("window.ecosUI.openQuiz('evolve')")
            p.wait_for_selector("#quiz:not([hidden]) .qopt", timeout=30000)
            bank = p.evaluate("window.ecosUI.quiz.qs.some((q) => q.source === 'bank')")
            p.locator("#quiz .qopt").first.click()
            check(p.locator("#quiz .feedback").count() == 1 and bank, f"{dev} {label}: offline, the Scientist quiz loads its question bank and answers")
    bad = [u for u in st["s503"] if any(u == url_of(f) for f in ALL)]
    check(not bad, f"{dev} {label}: offline, no cached file got a 503 {bad[:3]}")
    offline(c, st, False)

def returning(pw, dev):
    SITE[0] = OLD
    c, st, _ = browser(pw, dev, "r"); p = page(c)
    p.goto(URL); paths(p)
    p.wait_for_function("navigator.serviceWorker.controller", timeout=60000)
    check(cache_names(p) == ["ecos-v8"], f"{dev} returning: the live v8 is active with cache ecos-v8 {cache_names(p)}")
    p.evaluate("(names) => Promise.all(names.map((n) => caches.open(n).then((c) => c.put('/' + n + '/probe.txt', new Response(n)))))", OTHERS)
    # a save made by the live version itself, by real clicks
    check(placement(p, "scientist").find("is open now") > 0, f"{dev} returning: on v8, the Scientist placement test passes")
    p.click("#btnWho"); p.select_option(".pf-cls", "9"); p.click("#pfClose")
    p.click(".daily-btn"); p.wait_for_selector("#dailyBox [data-i]", timeout=30000)
    p.locator("#dailyBox [data-i]").first.click(); p.click("#dailyClose")
    check(play(p, "scientist", READY["scientist"]), f"{dev} returning: on v8, Eco Scientist starts")
    press(p, "#btnBegin"); p.wait_for_timeout(800)
    for _ in range(3):                                   # the form's intro
        if p.locator("#dialog:not([hidden]) button").count(): p.locator("#dialog:not([hidden]) button").last.click(); p.wait_for_timeout(300)
    # the Scientist save (ecos-synthetica-v1) is written by the game when an organism is scanned: Scan, as a player would,
    # walking to the scan target until it is in range (tests/scan_walk.py); a covered Scan is reported, never keyed
    sc = scan_and_walk(p, "ecos-synthetica-v1")
    print(f"     ({dev} returning: first Scan target {sc['first']} units away, Scan pressed {sc['presses']}x, dialogs closed {sc['dialogs']})", flush=True)
    if not sc["saved"]: check(False, f"{dev} returning: on v8, Scan did not save the Scientist game: {sc['why']}")
    p.goto(URL); paths(p)
    before = keys(p)
    name = json.loads(before.get("ecos-profiles-v2", "{}")).get("list", [{}])[0].get("name", "?")
    check(len(before) == 3 and all(before.values()) and '"tier"' in before.get("ecos-synthetica-v1", "")
          and '"scientist":true' in before.get("ecos-profiles-v2", ""),
          f"{dev} returning: v8 wrote the three save keys {[(k, len(v)) for k, v in before.items()]}")
    # the update (the background files' network log starts here, as the worker downloads them from activation on)
    bg = BgLog(c, p)
    SITE[0] = HERE
    p.reload(); paths(p)
    # Chrome checks sw.js for a new version on its own schedule (not on every quick reload): ask now, as it later would
    p.evaluate("navigator.serviceWorker.getRegistration().then((r) => r.update())")
    check(wait_v9(p), f"{dev} returning: v9 installs, activates and takes control")
    p.reload(); paths(p)
    build, seen = active_build(c, p)               # read inside the running worker (tests/sw_build.py), not downloaded
    check(build == "v15", f"{dev} returning: the running worker reports SW_BUILD v15 ({build!r}; workers {[(s, b) for _, s, b in seen]})")
    names = cache_names(p)
    check("ecos-v8" not in names and "ecos-v15" in names, f"{dev} returning: ecos-v8 deleted, ecos-v15 active {names}")
    check(all(n in names for n in OTHERS), f"{dev} returning: the other games' caches are kept {[n for n in names if n in OTHERS]}")
    check(p.evaluate("(ns) => Promise.all(ns.map((n) => caches.open(n).then((c) => c.match('/' + n + '/probe.txt')).then((r) => r && r.text()))).then((t) => t.join(','))", OTHERS) == ",".join(OTHERS),
          f"{dev} returning: the other games' cached files are intact")
    wait_all(p, log=bg); bg.close(); have = cached(p); miss = [f for f in ALL if url_of(f) not in have]
    check(not miss, f"{dev} returning: all {len(ALL)} core and background files are in ecos-v15 {miss[:5]}")
    check(not any(u.endswith(".mp3") for u in have), f"{dev} returning: no mp3 downloaded in the background")
    after = keys(p)
    check(after == before, f"{dev} returning: the three save keys are byte-identical after the update")
    for k in before: check(after.get(k) == before[k], f"{dev} returning:   {k} identical ({len(before[k])} bytes)")
    check(name in p.inner_text("#paths .who"), f"{dev} returning: same player ({name}) on the path screen")
    check(p.locator("[data-play=scientist]").count() == 1, f"{dev} returning: Eco Scientist is still open")
    offline(c, st, True); p.reload(); paths(p)
    check(placement(p, "professional").find("is open now") > 0, f"{dev} returning: offline, the Professional placement test loads and passes")
    offline(c, st, False)
    offline_tiers(c, st, p, dev, "returning")
    check(not st["errs"], f"{dev} returning: no errors online {st['errs'][:5]}")
    c.close()

def new_player(pw, dev):
    SITE[0] = HERE
    c, st, _ = browser(pw, dev, "n"); p = page(c)
    p.goto(URL); paths(p)
    check(wait_v9(p), f"{dev} new: v9 installs and takes control on the first visit")
    wait_all(p); have = cached(p); miss = [f for f in ALL if url_of(f) not in have]
    check(not miss, f"{dev} new: all {len(ALL)} core and background files are in ecos-v15 {miss[:5]}")
    offline(c, st, True); p.reload(); paths(p)
    check(placement(p, "scientist").find("is open now") > 0, f"{dev} new: offline, the Scientist placement test loads and passes")
    check(placement(p, "professional").find("is open now") > 0, f"{dev} new: offline, the Professional placement test passes")
    offline(c, st, False)
    # the daily question offline (Class 9 has a question pack)
    p.click("#btnWho"); p.select_option(".pf-cls", "9"); p.click("#pfClose")
    offline(c, st, True); p.reload(); paths(p)
    p.click(".daily-btn"); p.wait_for_selector("#dailyBox [data-i]", timeout=30000)
    p.locator("#dailyBox [data-i]").first.click()
    check("Done for today" in p.inner_text("#dailyBox"), f"{dev} new: offline, the daily question loads and answers")
    p.click("#dailyClose")
    offline(c, st, False)
    offline_tiers(c, st, p, dev, "new")

    # ---- an uncached file offline: the Explorer panel ----
    forget(c, p, ["content/text/explorer.json"])
    offline(c, st, True); p.reload(); paths(p)
    r = p.evaluate("fetch('content/text/explorer.json').then(async (r) => [r.status, await r.text()])")
    check(r == [503, "Offline and not saved on this device yet."], f"{dev} uncached: the worker answers 503 {r}")
    for l in ["en", "hi", "bn"]:
        set_lang(p, l)
        p.click("[data-play=explorer]"); p.wait_for_selector("#offRetry", timeout=30000)
        t = p.inner_text("#shellModal")
        check(TXT[l][0] in t and p.inner_text("#offRetry") == TXT[l][1] and p.inner_text("#offBack") == TXT[l][2],
              f"{dev} uncached [{l}]: Explorer shows the panel: {TXT[l][0]} [{TXT[l][1]}] [{TXT[l][2]}]")
        p.click("#offBack"); paths(p)
        check(panel(p).count() == 0, f"{dev} uncached [{l}]: Back returns to the path screen")
    set_lang(p, "en")
    p.click("[data-play=explorer]"); p.wait_for_selector("#offRetry")
    p.click("#offRetry"); p.wait_for_selector("#offRetry", timeout=30000)
    check(panel(p).count() == 1 and not p.evaluate("!!window.ecosExplorer"), f"{dev} uncached: Retry while still offline shows the panel again")
    offline(c, st, False)
    p.click("#offRetry")
    p.wait_for_function("!!window.ecosExplorer", timeout=60000)
    check(panel(p).count() == 0, f"{dev} uncached: back online, Retry starts Explorer")
    check(url_of("content/text/explorer.json") in cached(p), f"{dev} uncached: the file is saved again once loaded online")

    # ---- the placement panel ----
    p.goto(URL); paths(p)                                # a second player, whose Eco Scientist is still locked
    p.click("#btnWho"); p.click("#pfNew"); p.fill("#pfName", "Ravi"); p.click("#pfForm button[type=submit]"); paths(p)
    sci = [f"content/questions/scientist/form-{i}.json" for i in range(4)]
    forget(c, p, sci)
    offline(c, st, True); p.reload(); paths(p)
    p.click("[data-place=scientist]"); p.wait_for_selector("#offRetry", timeout=30000)
    t = p.inner_text("#shellModal")
    check(TXT["en"][0] in t and "0 / 0" not in t and p.locator("#offBack").count() == 0, f"{dev} placement: offline with no pack, the panel with Retry (no '0 / 0')")
    p.click("#offRetry"); p.wait_for_selector("#offRetry", timeout=30000)
    check(TXT["en"][0] in p.inner_text("#shellModal"), f"{dev} placement: Retry while offline shows the panel again")
    offline(c, st, False)
    p.click("#offRetry"); p.wait_for_selector("#shellModal .question", timeout=30000)
    check(True, f"{dev} placement: back online, Retry loads the questions")
    p.click("#plClose")

    # ---- qa-bank.html ----
    offline(c, st, True)
    p.goto(URL + "qa-bank.html"); p.wait_for_selector("#qaContainer .qa-card", timeout=30000)
    check(p.locator("#qaContainer .qa-card").count() > 0, f"{dev} qa-bank: offline, cached packs show questions")
    offline(c, st, False)
    forget(c, p, [f"content/questions/explorer/class-{i}.json" for i in range(1, 11)] + sci)
    offline(c, st, True)
    p.reload(); p.wait_for_selector("#qaRetry", timeout=30000)
    check(p.inner_text("#qaOffline") == TXT["en"][0] and p.inner_text("#qaRetry") == TXT["en"][1], f"{dev} qa-bank: offline, uncached packs show the message and Retry")
    p.evaluate("localStorage.setItem('ecos-lang', 'bn')"); p.reload(); p.wait_for_selector("#qaRetry", timeout=30000)
    check(p.inner_text("#qaOffline") == TXT["bn"][0] and p.inner_text("#qaRetry") == TXT["bn"][1], f"{dev} qa-bank: the message in Bengali")
    p.evaluate("localStorage.setItem('ecos-lang', 'hi')"); p.reload(); p.wait_for_selector("#qaRetry", timeout=30000)
    check(p.inner_text("#qaOffline") == TXT["hi"][0] and p.inner_text("#qaRetry") == TXT["hi"][1], f"{dev} qa-bank: the message in Hindi")
    p.evaluate("localStorage.setItem('ecos-lang', 'en')")
    p.click("#qaRetry"); p.wait_for_selector("#qaRetry", timeout=30000)
    check(p.locator("#qaContainer .qa-card").count() == 0, f"{dev} qa-bank: Retry while offline shows the message again")
    offline(c, st, False)
    p.click("#qaRetry"); p.wait_for_selector("#qaContainer .qa-card", timeout=30000)
    check(True, f"{dev} qa-bank: back online, Retry loads the questions")
    check(not st["errs"], f"{dev} new: no errors online {st['errs'][:5]}")
    c.close()

def slow_background(pw, dev):
    SITE[0] = HERE
    # three background files take 60 s (only three: the local test server speaks HTTP/1.1, where Chrome opens 6
    # connections per host; GitHub Pages uses HTTP/2) and one fails with 500
    SLOWF = ["js/tiers/explorer/ExplorerGame.js", "content/questions/scientist/form-1.json", "content/questions/professional/neet-physics-12.json"]
    SLOW.update({f: 60 for f in SLOWF}); FAIL.add("content/questions/extraedge/class-8.json")
    c, st, _ = browser(pw, dev, "s"); p = page(c)
    t0 = time.time()
    p.goto(URL); paths(p)
    took_ok = wait_v9(p, 20); took = time.time() - t0
    check(took_ok and took < 20, f"{dev} slow: v9 takes control in {took:.1f} s while 3 background files take 60 s and one fails")
    have = cached(p)
    check(all(url_of(f) in have for f in LISTS["CORE"]), f"{dev} slow: all {len(LISTS['CORE'])} core files are saved")
    check(not any(url_of(f) in have for f in SLOWF), f"{dev} slow: the slow background files are still downloading")
    check(url_of("content/questions/extraedge/class-8.json") not in have, f"{dev} slow: the failing background file is not saved")
    p.reload(); paths(p)
    check(p.locator("[data-play=explorer]").count() == 1, f"{dev} slow: the path screen works meanwhile")
    offline(c, st, True); p.reload(); paths(p)
    p.click("[data-play=explorer]"); p.wait_for_selector("#offRetry", timeout=30000)
    check(TXT["en"][0] in p.inner_text("#shellModal") and p.locator("#offBack").count() == 1,
          f"{dev} slow: offline, Explorer (not saved yet) shows the panel with Retry and Back")
    r = p.evaluate("fetch('js/tiers/explorer/ExplorerGame.js').then((r) => r.status)")
    check(r == 503, f"{dev} slow: offline, a background file not saved yet gets 503 ({r})")
    SLOW.clear(); offline(c, st, False)
    p.click("#offRetry"); p.wait_for_function("!!window.ecosExplorer", timeout=60000)
    check(panel(p).count() == 0, f"{dev} slow: back online, Retry starts Explorer")
    # a background file that fails never blocks anything; the next worker start fetches what is still missing
    FAIL.clear()
    c.close(); c, st, _ = browser_again(pw, dev, "s"); p = page(c)
    p.goto(URL); paths(p)
    ok = False; end = time.time() + 120
    while time.time() < end and not ok:
        ok = all(url_of(f) in cached(p) for f in ALL)
        if not ok: time.sleep(1); p.evaluate("fetch('index.html')")
    check(ok, f"{dev} slow: on later visits every background file is saved, including the one that failed")
    check(not st["errs"], f"{dev} slow: no errors online {st['errs'][:5]}")
    c.close()

def browser_again(pw, dev, name):
    """The same profile again (a later visit): the worker starts afresh."""
    path = os.path.join(PROF, f"{dev[0]}{name}")
    opts = dict(pw.devices["Pixel 7"]) if dev == "pixel7" else {"viewport": {"width": 1280, "height": 800}}
    opts.pop("default_browser_type", None)
    c = pw.chromium.launch_persistent_context(path, headless=True, channel="chromium", service_workers="allow",
        args=["--mute-audio", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"], **opts)
    st = {"errs": [], "quiet": False, "offline": [], "s503": []}
    def watch(pg):
        pg.on("pageerror", lambda e: st["errs"].append(f"pageerror: {e}"))
        pg.on("response", lambda r: r.status >= 400 and not KNOWN.search(r.url) and st["errs"].append(f"HTTP {r.status} {r.url}"))
    c.on("page", watch)
    for pg in c.pages: watch(pg)
    return c, st, path

with sync_playwright() as pw:
    for dev in ["desktop", "pixel7"]:
        returning(pw, dev)
        new_player(pw, dev)
        slow_background(pw, dev)
srv.shutdown()
print(f"real clicks that failed: {len(REAL_FAILS)} {sorted(set(REAL_FAILS))}")
check(not REAL_FAILS, "every button pressed in the run took a real click (none covered or failing)")
shutil.rmtree(TMP, ignore_errors=True); shutil.rmtree(PROF, ignore_errors=True)
print(f"\n{fails} FAILED" if fails else "\nall passed")
sys.exit(1 if fails else 0)
