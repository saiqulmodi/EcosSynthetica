"""Stratos #40 / #30: every screen fits with no scrolling, on every screen size, in English, Hindi and Bengali.

    python tests/fit_screens.test.py                       # all sizes, all languages (inside an iframe, like stratos.games)
    python tests/fit_screens.test.py --size 844x390 --lang hi
    python tests/fit_screens.test.py --standalone          # opened on its own (GitHub Pages), corner buttons shown
    python tests/fit_screens.test.py --jobs 3              # sizes in parallel (each size is its own browser)
    python tests/fit_screens.test.py --shots D:/somewhere   # screenshot folder (default: Documents/EcosSynthetica_fit_tests)

For every screen it checks, inside the game page:
  doc     document scrollHeight <= innerHeight and scrollWidth <= innerWidth
  scroll  no visible element with overflow auto/scroll whose content is bigger than its box
  btn     every visible button is whole: inside the viewport, not clipped by a parent, not covered by something else
  err     no console errors / page errors
Screens: start (path screen), daily question, placement test (Eco Scientist + Eco Professional), Nature Trail map, badges,
every lesson card of Plants / Animals / Water Cycle / Food Chains / Pollution plus the step bar or mini-game after it,
the 3-question check, the result card, waste sorting, Eco Scientist (start, intro, world with joystick, Lab, Codex,
Q&A, Desk) and an Eco Professional case (track list, case list, all 5 steps).
The player is Class 10 (every band open, the most story cards) and has the Scientist / Professional placement passed.
Prints one pass/fail table and writes results.json next to the screenshots.
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, threading, time, traceback
from http.server import SimpleHTTPRequestHandler

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qserver import QueueServer  # noqa: E402

if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")

SIZES = [("phone 360x640", 360, 640, True), ("phone 390x844", 390, 844, True), ("phone side 640x360", 640, 360, True),
         ("phone side 844x390", 844, 390, True), ("tablet 768x1024", 768, 1024, True), ("laptop 1366x653", 1366, 653, False), ("laptop 1366x553", 1366, 553, False),
         ("laptop 1280x600", 1280, 600, False), ("desktop 1920x1080", 1920, 1080, False)]
LANGS = ["en", "hi", "bn"]
MODS = ["plants", "animals", "water", "foodchain", "pollution"]

CHECK_JS = r"""() => {
  const tol = 1, W = innerWidth, H = innerHeight, de = document.documentElement, out = { doc: [], scroll: [], btn: [] };
  const sh = Math.max(de.scrollHeight, document.body.scrollHeight), sw = Math.max(de.scrollWidth, document.body.scrollWidth);
  if (sh > H + tol || sw > W + tol) out.doc.push(`page ${sw}x${sh} in ${W}x${H}`);
  const name = (e) => e.id ? '#' + e.id : (e.className && typeof e.className === 'string' ? e.tagName.toLowerCase() + '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase());
  const shown = (e) => { if (!e.getClientRects().length) return false; for (let a = e; a && a.nodeType === 1; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false; } return true; };
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e);
    const oy = /auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + tol;
    const ox = /auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + tol;
    if ((oy || ox) && e.clientHeight > 0 && shown(e)) out.scroll.push(`${name(e)} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`);
    // content cut off: a box that hides its overflow but is too short for what is in it
    else if (/hidden|clip/.test(cs.overflowY) && e.clientHeight > 24 && e.scrollHeight > e.clientHeight + 3 && !/^(CANVAS|svg|BODY|HTML)$/.test(e.tagName) && !e.matches('#stage, #stage *, .ex-stage, .ex-stage *, .bar, .bar *, .tbar, .tbar *') && shown(e))
      out.scroll.push(`cut: ${name(e)} ${e.scrollHeight} in ${e.clientHeight}`);
  }
  const overlay = (e) => { for (let a = e; a && a.nodeType === 1; a = a.parentElement) { const r = a.getBoundingClientRect(), cs = getComputedStyle(a);
      if ((cs.position === 'fixed' || cs.position === 'absolute') && r.width >= W * 0.9 && r.height >= H * 0.9 && a !== document.body && a.matches('.modal, [role=dialog], .qa-modal, #sheetScrim, #desk, #pro, #explorer, #paths, #start, #hud')) return a; } return null; };
  for (const b of document.querySelectorAll('button, a.btn, [role=button], select')) {
    if (!shown(b) || b.closest('[hidden]')) continue;
    const r = b.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const label = (b.id ? '#' + b.id + ' ' : '') + '"' + (b.textContent || b.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 22) + '"';
    if (r.left < -tol || r.top < -tol || r.right > W + tol || r.bottom > H + tol) { out.btn.push(`${label} off screen [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}]`); continue; }
    let clip = null;
    for (let a = b.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a); if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect();
      if (r.left < ar.left - tol || r.top < ar.top - tol || r.right > ar.right + tol || r.bottom > ar.bottom + tol) { clip = a; break; }
    }
    if (clip) { out.btn.push(`${label} cut by ${name(clip)}`); continue; }
    const cx = Math.min(W - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    if (hit && hit !== b && !b.contains(hit) && !hit.contains(b)) {
      const ov = overlay(hit), mine = overlay(b);
      if (!(ov && ov !== mine && !ov.contains(b))) out.btn.push(`${label} under ${name(hit)}`);
    }
  }
  return out;
}"""

WRAP = """<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}
iframe{border:0;display:block;width:100%;height:100%}</style></head><body><iframe name="g" src="index.html" allow="autoplay; fullscreen"></iframe></body></html>"""


def profile_json(cls=10, placed=True):
    pl = {"scientist": True, "professional": True} if placed else {}
    return json.dumps({"active": "t1", "list": [{"id": "t1", "name": "Asha", "cls": cls, "saveKey": "ecos-synthetica-v1",
                                                 "created": "2026-12-01T00:00:00Z", "placement": pl, "unlocked": {}, "classCode": ""}]})


class Run:
    def __init__(self, page, url, lang, size_name, shots, standalone):
        self.page, self.url, self.lang, self.size, self.shots, self.standalone = page, url, lang, size_name, shots, standalone
        self.rows, self.errors = [], []
        page.on("console", lambda m: m.type == "error" and self.errors.append(m.text[:160]))
        page.on("pageerror", lambda e: self.errors.append(("pageerror: " + str(e))[:160]))
        page.on("dialog", lambda d: d.dismiss())

    @property
    def g(self):
        return self.page if self.standalone else self.page.frame(name="g")

    def load(self, cls=10, placed=True):
        p = self.page
        p.goto(self.url)
        g = self.g
        g.wait_for_selector("#paths .path-card", timeout=90000)
        g.evaluate("([pj, lang]) => { localStorage.clear(); localStorage.setItem('ecos-profiles-v2', pj); localStorage.setItem('ecos-lang', lang); localStorage.setItem('ecos-sound', '0'); }",
                   [profile_json(cls, placed), self.lang])
        p.reload() if self.standalone else g.evaluate("() => location.reload()")
        time.sleep(0.5)
        self.g.wait_for_selector("#paths .path-card", timeout=90000)
        self.g.wait_for_timeout(700)

    PAGER_NEXT = ".fit-pager:not(.fit-off) .fit-next:not([disabled])"

    def visible_pager(self):
        return self.g.evaluate("(s) => [...document.querySelectorAll(s)].some((b) => b.getClientRects().length && !b.closest('[hidden]'))", self.PAGER_NEXT)

    def check(self, screen):
        """Checks the screen; a panel shown as pages (‹ 1 / 2 ›) is checked page by page, then back to page 1."""
        self.check_one(screen)
        n = 1
        while n < 6 and self.visible_pager():
            self.g.evaluate("(s) => [...document.querySelectorAll(s)].find((b) => b.getClientRects().length).click()", self.PAGER_NEXT)
            n += 1
            self.check_one(f"{screen} p{n}")
        for _ in range(n - 1):
            self.g.evaluate("() => { const b = [...document.querySelectorAll('.fit-pager .fit-prev:not([disabled])')].find((x) => x.getClientRects().length); if (b) b.click(); }")
            self.g.wait_for_timeout(120)

    def check_one(self, screen):
        self.g.wait_for_timeout(350)
        try:
            out = self.g.evaluate(CHECK_JS)
        except Exception as e:  # frame navigated, etc.
            out = {"doc": [f"check failed: {e}"[:120]], "scroll": [], "btn": []}
        errs, self.errors = self.errors, []
        errs = [e for e in errs if "favicon" not in e]
        row = {"size": self.size, "lang": self.lang, "screen": screen, "doc": out["doc"], "scroll": out["scroll"], "btn": out["btn"], "err": errs}
        row["ok"] = not (out["doc"] or out["scroll"] or out["btn"] or errs)
        self.rows.append(row)
        fn = re.sub(r"[^a-z0-9]+", "_", f"{self.size}_{self.lang}_{screen}".lower()).strip("_") + ".jpg"
        try: self.page.screenshot(path=os.path.join(self.shots, fn), type="jpeg", quality=55)
        except Exception: pass
        print(("ok  " if row["ok"] else "FAIL"), self.size, self.lang, screen, "" if row["ok"] else json.dumps({k: row[k] for k in ("doc", "scroll", "btn", "err") if row[k]}, ensure_ascii=False), flush=True)

    def reveal(self, sel, timeout=20000):
        """Waits for sel; if it sits on another page of a paged panel, turns pages until it shows."""
        self.g.wait_for_selector(sel, timeout=timeout, state="attached")
        for way in (".fit-prev", ".fit-next"):        # first back to page 1, then forward
            for _ in range(6):
                if self.g.locator(sel).first.is_visible(): return
                moved = self.g.evaluate("(s) => { const b = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); if (b) b.click(); return !!b; }",
                                        f".fit-pager:not(.fit-off) {way}:not([disabled])")
                if not moved: break
                self.g.wait_for_timeout(200)
        self.g.wait_for_selector(sel, timeout=timeout, state="visible")

    def click(self, sel, timeout=20000):
        self.reveal(sel, timeout)
        self.g.locator(sel).first.dispatch_event("click")
        self.g.wait_for_timeout(300)

    # ---------- the screens ----------
    def shell_screens(self):
        self.load(placed=False)
        self.check("start")
        if self.g.locator(".daily-btn").count():
            self.click(".daily-btn"); self.reveal("#dailyBox .daily-opts button, #dailyBox p", timeout=20000); self.g.wait_for_timeout(300)
            self.check("daily question")
            if self.g.locator("#dailyBox .daily-opts button").count():
                self.g.locator("#dailyBox .daily-opts button").first.dispatch_event("click"); self.check("daily answered")
            self.click("#dailyClose")
        else:
            self.rows.append({"size": self.size, "lang": self.lang, "screen": "daily question", "doc": ["no daily button"], "scroll": [], "btn": [], "err": [], "ok": False})
        for tier in ("scientist", "professional"):
            self.click(f"[data-place={tier}]")
            self.reveal("#shellModal .qopt", timeout=30000)
            self.check(f"placement {tier}")
            self.reveal("#shellModal .qopt"); self.g.locator("#shellModal .qopt").first.dispatch_event("click"); self.g.wait_for_timeout(300)
            self.check(f"placement {tier} answered")
            self.click("#plClose")

    def explorer(self):
        self.load()
        self.click("[data-play=explorer]")
        self.reveal("#exPanel [data-m=plants]", timeout=90000); self.g.wait_for_timeout(800)
        self.check("trail map")
        for m in MODS:
            self.click(f"#exPanel [data-m={m}]")
            n = 0
            while True:
                self.reveal("#exNext", timeout=20000)
                n += 1
                self.check(f"{m} card {n}")
                last = "➜" not in self.g.locator("#exNext").inner_text()
                self.click("#exNext")
                if last: break
                if n > 8: break
            self.g.wait_for_timeout(900)
            if self.g.locator("#exWrap:not([hidden]) .ex-cards").count(): self.check(f"{m} mini-game")
            else: self.check(f"{m} play (step bar)")
            self.click("#exMap"); self.reveal("#exPanel [data-m=plants]", timeout=20000)
        self.g.evaluate("() => { ecosExplorer.check('plants'); }"); self.reveal("#exPanel .ex-opt", timeout=20000)
        self.check("check question")
        self.reveal("#exPanel .ex-opt"); self.g.locator("#exPanel .ex-opt").first.dispatch_event("click"); self.g.wait_for_timeout(300)
        self.check("check answered")
        self.g.evaluate("() => { ecosExplorer.result('water', { score: 3, n: 3 }, 0); }"); self.reveal("#exDone", timeout=10000)
        self.check("result")
        self.g.evaluate("() => import('./js/tiers/explorer/Missions.js').then((m) => { m.MINIS.sortWaste(ecosExplorer.ui); })"); self.reveal("#exPanel .ex-bins", timeout=10000)
        self.check("waste sorting")
        self.click("#exBadges"); self.reveal("#exBadgeBack", timeout=10000)
        self.check("badges")

    def scientist(self):
        self.load()
        self.click("[data-play=scientist]")
        self.g.wait_for_function("!!(window.ecos && window.ecosUI)", timeout=90000)
        self.g.wait_for_selector("#start:not([hidden]) #btnBegin", timeout=30000); self.g.wait_for_timeout(600)
        self.check("scientist start")
        self.click("#btnBegin"); self.g.wait_for_timeout(800)
        k = 0
        while self.g.locator("#dialog:not([hidden]) #dlgButtons button").count() and k < 5:
            k += 1; self.check(f"scientist intro {k}")
            self.g.locator("#dialog:not([hidden]) #dlgButtons button").last.dispatch_event("click"); self.g.wait_for_timeout(400)
        self.g.wait_for_selector("#btnDesk", timeout=30000); self.g.wait_for_timeout(600)
        self.check("scientist world")
        for open_, close, nm in (("#btnLab", "[data-close=lab]", "lab"), ("#btnCodex", "[data-close=codex]", "codex"),
                                 ("#btnNeet", "#btnAcademicClose", "q&a"), ("#btnDesk", "#deskClose", "desk")):
            self.click(open_); self.g.wait_for_timeout(700)
            self.check(f"scientist {nm}")
            self.click(close); self.g.wait_for_timeout(300)

    def professional(self):
        self.load()
        self.click("[data-play=professional]")
        self.reveal("#proMain [data-track]", timeout=90000); self.g.wait_for_timeout(600)
        self.check("professional tracks")
        self.click("#proMain [data-track]")
        self.reveal("#proMain [data-case]", timeout=30000); self.g.wait_for_timeout(400)
        self.check("professional cases")
        self.click("#proMain [data-case]")
        self.reveal("#proMain [data-step]", timeout=30000); self.g.wait_for_timeout(500)
        for s in range(5):
            if s == 3:
                self.click("[data-step='2']"); self.click("#proRun"); self.g.wait_for_timeout(700)
            else:
                self.click(f"[data-step='{s}']")
            self.g.wait_for_timeout(300)
            self.check(f"professional step {s + 1}")


def run_size(args, size, url, shots):
    from playwright.sync_api import sync_playwright
    name, w, h, mobile = size
    rows = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, args=["--mute-audio", "--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for lang in args.langs:
            for part in ("shell_screens", "explorer", "scientist", "professional"):
                ctx = b.new_context(viewport={"width": w, "height": h}, is_mobile=mobile, has_touch=mobile, device_scale_factor=1, service_workers="block")
                page = ctx.new_page()
                r = Run(page, url, lang, name, shots, args.standalone)
                try:
                    getattr(r, part)()
                except Exception as e:
                    r.rows.append({"size": name, "lang": lang, "screen": f"{part} (stopped)", "doc": [f"{type(e).__name__}: {str(e).splitlines()[0][:140]}"], "scroll": [], "btn": [], "err": r.errors, "ok": False})
                    print("FAIL", name, lang, part, "stopped:", str(e).splitlines()[0][:200], flush=True)
                    try: page.screenshot(path=os.path.join(shots, re.sub(r"[^a-z0-9]+", "_", f"{name}_{lang}_{part}_stopped".lower()) + ".jpg"), type="jpeg", quality=55)
                    except Exception: pass
                rows += r.rows
                ctx.close()
        b.close()
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", action="append"); ap.add_argument("--lang", action="append")
    ap.add_argument("--standalone", action="store_true"); ap.add_argument("--jobs", type=int, default=1)
    ap.add_argument("--shots", default=os.path.join(os.path.expanduser("~"), "Documents", "EcosSynthetica_fit_tests"))
    ap.add_argument("--folder", default=HERE, help="game folder to serve (default: this project)")
    ap.add_argument("--worker", help=argparse.SUPPRESS)
    args = ap.parse_args()
    args.langs = args.lang or LANGS
    sizes = [s for s in SIZES if not args.size or any(f in s[0] for f in args.size)]
    shots = os.path.join(args.shots, "standalone" if args.standalone else "in-iframe")
    os.makedirs(shots, exist_ok=True)

    class H(SimpleHTTPRequestHandler):
        def __init__(s, *a, **k): super().__init__(*a, directory=args.folder, **k)
        def log_message(s, *a): pass
        def do_GET(s):
            if s.path.startswith("/__wrap.html"):
                body = WRAP.encode(); s.send_response(200); s.send_header("Content-Type", "text/html"); s.send_header("Content-Length", str(len(body))); s.end_headers(); s.wfile.write(body); return
            return super().do_GET()
    srv = QueueServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/" + ("index.html" if args.standalone else "__wrap.html")

    rows = []
    if args.jobs > 1 and len(sizes) > 1:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(args.jobs) as ex:
            for r in ex.map(lambda s: run_size(args, s, url, shots), sizes): rows += r
    else:
        for s in sizes: rows += run_size(args, s, url, shots)
    srv.shutdown()

    json.dump(rows, open(os.path.join(shots, "results.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    # table: one line per size x language, one column per screen group
    groups = [("start", r"^(start|daily)"), ("placement", r"^placement"), ("trail", r"^(trail map|badges|result|check|waste)"),
              ("plants", r"^plants"), ("animals", r"^animals"), ("water", r"^water"), ("food", r"^foodchain"), ("pollution", r"^pollution"),
              ("scientist", r"^scientist"), ("profess.", r"^professional")]
    print("\n" + "size".ljust(20) + "lang  " + "".join(g[0].ljust(11) for g in groups))
    bad = 0
    for s in sizes:
        for lang in args.langs:
            line = s[0].ljust(20) + lang.ljust(6)
            for gname, rx in groups:
                rs = [r for r in rows if r["size"] == s[0] and r["lang"] == lang and (re.match(rx, r["screen"]) or (r["screen"].endswith("(stopped)") and gname in ("start", "trail", "scientist", "profess.") and {"shell_screens": "start", "explorer": "trail", "scientist": "scientist", "professional": "profess."}.get(r["screen"].split(" ")[0]) == gname))]
                if not rs: line += "-".ljust(11); continue
                f = sum(1 for r in rs if not r["ok"]); bad += f
                line += (f"PASS {len(rs)}" if not f else f"FAIL {f}/{len(rs)}").ljust(11)
            print(line)
    print(f"\nscreens checked: {len(rows)}, failed: {sum(1 for r in rows if not r['ok'])}; screenshots: {shots}")
    sys.exit(1 if any(not r["ok"] for r in rows) else 0)


if __name__ == "__main__":
    main()
