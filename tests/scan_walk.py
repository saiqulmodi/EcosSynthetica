"""Scan in Eco Scientist as a player does, for the browser tests (tests/offline_browser.test.py, tests/fixture_v9_make.py).

A scan only runs while its target is within 12 units of the player (js/ScannerSystem.js), and Scan picks the nearest
unscanned organism within 22 (js/GameLoop.js scanAction). A test that stands still could wait forever on a target 12-22
away while attackers bring integrity to 0 and the 'Overwhelmed' dialog covers Scan (seen 3 times in 8 runs, 02-Dec-2026).
So: close any open #dialog with its own button, press Scan with a REAL click (a covered Scan is reported, never pressed
by keyboard), then walk towards the scan target with held W/A/S/D (re-checked every 200 ms) until it is within range,
and wait there until the game saves. Fails clearly when the target never comes within 12 units or nothing is saved.
"""
import math, time

RANGE = 12          # js/ScannerSystem.js this.range
CLOSE = 10          # walk until this close, so a moving target stays within RANGE while the scan runs

STATE = """() => { const g = window.ecos; if (!g) return null; const t = g.scanner.target, p = g.player.position;
  const live = t && !t.removed && t.state !== 'contained';
  return { over: !!g.over, yaw: g.controls.yaw, progress: g.scanner.progress || 0,
           target: live ? { id: t.org.id, dx: t.root.position.x - p.x, dz: t.root.position.z - p.z } : null }; }"""
# what covers the centre of Scan (null = Scan itself gets the click)
COVER = """() => { const b = document.getElementById('btnScan'), r = b.getBoundingClientRect();
  const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!e || e === b || b.contains(e)) return null;
  const h = e.closest('section,[id]') || e, hr = h.getBoundingClientRect(), d = document.getElementById('dialog');
  return { element: `${h.tagName.toLowerCase()}#${h.id}`, rect: [hr.left, hr.top, hr.width, hr.height].map(Math.round),
           dialog: d && !d.hidden ? (document.getElementById('dlgTitle') || {}).innerText || '' : '' }; }"""


def keys_toward(s):
    """W/A/S/D that move the player towards the target. Controls.js: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)."""
    sy, cy, dx, dz = math.sin(s["yaw"]), math.cos(s["yaw"]), s["target"]["dx"], s["target"]["dz"]
    f, r = -(sy * dx + cy * dz), cy * dx - sy * dz
    n = math.hypot(f, r) or 1
    f, r = f / n, r / n
    return {k for k, on in (("w", f > 0.38), ("s", f < -0.38), ("d", r > 0.38), ("a", r < -0.38)) if on}


def scan_and_walk(p, key, limit=60):
    """Scans until the game saves under `key`. Returns {saved, first, reached, covered, why, presses, dialogs}:
    first = distance to the scan target at the first Scan; reached = True once it was within RANGE."""
    res = {"saved": False, "first": None, "reached": False, "covered": None, "why": "", "presses": 0, "dialogs": []}
    held = set()

    def hold(keys):
        for k in held - keys: p.keyboard.up(k)
        for k in keys - held: p.keyboard.down(k)
        held.clear(); held.update(keys)

    saved = lambda: p.evaluate("(k) => !!localStorage.getItem(k)", key)
    end, last = time.time() + limit, None
    try:
        while time.time() < end:
            if saved():
                res["saved"] = True
                return res
            while p.locator("#dialog:not([hidden]) button").count():          # an open dialog: its own button, as a player would
                hold(set())
                res["dialogs"].append(p.inner_text("#dlgTitle"))
                p.locator("#dialog:not([hidden]) button").last.click(); p.wait_for_timeout(300)
            s = p.evaluate(STATE)
            if not s:
                res["why"] = "the Scientist game is not running"; return res
            if not s["target"]:                                              # nothing being scanned: press Scan
                hold(set())
                cov = p.evaluate(COVER)
                if cov:
                    res["covered"] = cov
                    res["why"] = f"Scan is covered by {cov['element']} {cov['rect']}" + (f" (dialog '{cov['dialog']}')" if cov["dialog"] else "")
                    return res
                p.click("#btnScan", timeout=4000); res["presses"] += 1
                p.wait_for_timeout(200)
                continue
            d = math.hypot(s["target"]["dx"], s["target"]["dz"]); last = d
            if res["first"] is None: res["first"] = round(d, 1)
            if d <= RANGE: res["reached"] = True
            hold(keys_toward(s) if d > CLOSE else set())
            p.wait_for_timeout(200)
        res["why"] = (f"no save in {limit} s: the scan target was within {RANGE} units but the scan did not finish" if res["reached"]
                      else f"the scan target never came within {RANGE} units in {limit} s (last distance {last and round(last, 1)})")
        return res
    finally:
        hold(set())
