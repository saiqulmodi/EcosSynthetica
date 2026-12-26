# CLAUDE.md: Ecos-Synthetica (MODIS_EcosSynthetica)

Read this before any change (global rules in ~/.claude/CLAUDE.md apply). Record every change here: what, why, date, the user's words.

## What and where
- 3D nature learning game (Three.js), English / Hindi / Bengali, three paths: Eco Explorer (Nature Trail, Class 1-10),
  Eco Scientist (Class 11-12, Lab / Codex / Q&A / Desk), Eco Professional (cases in 5 steps, Research).
- Source: this folder, repo https://github.com/saiqulmodi/EcosSynthetica (branch main, GitHub Pages).
- Stratos copy ("box"): `~/OneDrive/Desktop/stratos-games-site/games/saiqulmodi-ecos-synthetica/`, published to the
  `staging` branch -> https://stratos-family-staging.vercel.app. Work only in that folder there; never touch other games,
  site files or `site.json` (Mohua takes games off `hidden_on_live`).
- Build the box: `python tools/make_stratos_box.py <temp folder>`, then copy changed files into the box. Do NOT build
  straight into the box: the script deletes every box file except game.json and thumbnail.png (it would remove
  preview.mp4, the hover clip).

## Tests (run before every publish)
- `node tests/<name>.test.mjs` (all), `python tools/validate_content.py`, `python tools/check_size.py` (20 MB).
- `python tests/fit_screens.test.py --jobs 3`: Stratos #40/#30 fit check. 9 sizes (360x640, 390x844, 640x360,
  844x390, 768x1024, 1366x653, 1366x553, 1280x600, 1920x1080) x en/hi/bn, every screen, inside an iframe like
  stratos.games: no page scroll, no scrolling panel, no cut content, every button whole and not covered, no console
  errors. Screenshots + results.json in `~/Documents/EcosSynthetica_fit_tests/`. `--standalone` = opened on its own.
- `python tests/old_browser.test.py`: no import map + newer built-ins deleted -> game still opens; main.js broken ->
  message instead of a blank page.
- `python tests/layout_browser.test.py`, `python tests/offline_browser.test.py` (service worker, cache `ecos-v15`, SW_BUILD v15).

## Rules for changes
- No scrolling anywhere in the game (Q/A Bank and Teacher pages open in a new tab and may scroll).
  Since the 25-Dec-2026 join the panels are fitted by the Stratos `js/app/fitbox.js` (`startFit()` in main.js, and
  `fit()`/`pages()` in Professional). `js/app/fit.js` `autoFit()` is used only for the Desk and the Eco Scientist start screen.
  Never put both on one panel. A new panel belongs to fitbox.js.
- Old phones: no `??`, `?.`, class fields, regex look-behind, import maps or bare `'three'` imports in game JS;
  check with an acorn scan before publishing. Newer built-ins (.at, .flat, fromEntries, allSettled, globalThis) have
  stand-ins in index.html's first script.
- Every new text needs hi + bn entries. A new startup file goes into sw.js CORE (tests/sw.test.mjs counts them).

## Change log
- 26-Dec-2026. Asked: "fix the locked cards at 320x440 and push it." css/tiers.css (end): under 460 px tall the spaces around the
  path cards are smaller, so the locked cards fit; no button is smaller. Also, at 340 px wide or narrower "Eco Professional" ran
  1.4 px into its button in Chromium (from the 540 px fix below): the name is 15 px there. Cache `ecos-v15`. Checked from
  320x420 up, en/hi/bn, new and returning player, Chromium and WebKit: 0 bad.
  On Stratos staging since the same day: only css/tiers.css and sw.js copied, site commit 01f343fc.
- 26-Dec-2026. Asked: "fix upright screens shorter than 540 px and push it." css/tiers.css (end): on upright screens under 540 px
  tall each path card has its button at the right, beside the name, class label and progress, not under them. Cache `ecos-v14`.
  Checked from 320x460 to 375x500 and at the larger sizes, en/hi/bn, new and returning player, Chromium and WebKit: 0 bad.
  At 320x440 the "Opens when..." card was a few px short: fixed later the same day (entry above).
  On Stratos staging since the same day: only css/tiers.css and sw.js copied, site commit 72489fd7.
- 26-Dec-2026. Asked: "copy the small phone fix to Ecos on Stratos staging." Only css/tiers.css and sw.js copied, site commit
  6f8ebd5c, cache `ecos-v13`. Tested on that copy (10 sizes) and on the staging page (5 sizes), Chromium and WebKit: 0 bad; a saved
  player went from v12 to v13 with every record the same.
- 26-Dec-2026. Asked: "fix the cards on very small phones and push it." The path cards were cut on upright phones under about
  600 px tall: 320x568, and 360x560 or 375x553 when the browser's bars show. css/tiers.css (end): under 640 px tall the six small
  buttons stand in 2 rows of 3 (were 3 rows of 2) and the cards get that height; on 340 px or narrower the "Opens when..." line is
  11 px so it stays on one line. Cache `ecos-v13`. Checked in en/hi/bn, new and returning player, Chromium and WebKit: 0 bad from
  540 px tall. Shorter than that: fixed later the same day (entry above). On Stratos staging since the same day (entry above).
- 26-Dec-2026. Asked: "copy both fixes to Ecos on Stratos staging" (path-card arrows and class labels, entries below). Only
  css/tiers.css and sw.js copied, site commit 596c008a, cache `ecos-v12`. Tested on that copy and on the staging page.
  For tests: Chrome does not look for a new sw.js right after the worker was installed, so quick reloads stay on the old cache
  (v9 did the same). Use `registration.update()`; not a fault in the game.
- 26-Dec-2026. Asked: "fix the cut class labels on the path cards and push it." The card had no room for the label's own line
  ("CLASS 1-10"): cut at 390x844, 390x861 and 412x870, gone at 360x640 and 375x667, for new and returning players. css/tiers.css (end):
  on upright phones up to 900 px tall the label sits on the name's line, at the right; name and icon a little smaller, small logo up
  to 760 px tall; buttons stay 44 px (40 on the smallest). Also ends the 6 px overrun at 360x640 in WebKit. Goes out with the arrows
  below in cache `ecos-v12`. Checked at 15 sizes (360x640 to 820x900) x en/hi/bn, new and returning player, Chromium and WebKit: 0 bad.
  The cards at 320x568 were fixed later the same day (entry above). The long Professional label ends in "…" on phones, as before.
- 26-Dec-2026. Asked: "fix the missing arrow on the path cards and push it." The arrows between the three path cards
  (Explorer -> Scientist -> Professional) were hidden up to 820 px wide by `#paths .path-arrow { display: none; }` (aab6533,
  to save height). css/tiers.css: they are back in 0-high grid rows (0-wide columns on a phone turned sideways), so the cards
  keep their exact size. Cache `ecos-v12`. Checked at 12 sizes x en/hi/bn x Chromium and WebKit: shown, cover no text or button.
- 26-Dec-2026. Asked: "Put the tested Ecos join (branch at 7b19f27) on main and push it", then "update CLAUDE.md on main and push it."
  `main` moved forward from 5a189f1 to 7b19f27 (no force push); old main kept as branch `main-before-join-2026-12-26` (5a189f1).
  Public page https://saiqulmodi.github.io/EcosSynthetica/ now serves cache `ecos-v11` (was `ecos-v9`). Tested on that page:
  Chromium at 390x844 and 1366x653, WebKit also at 844x390: loads, all three paths open and respond, online and offline; the
  v6 and v9 returning players keep every save record. One Chromium reload hung 30 s while three tests ran at once; cause not
  found, not seen again in 18 timed reloads.
  Known, small: the "→" after "Continue" no longer shows on two path cards at 390x844; the buttons are there.
  Later the same day ("bring my work folder up to the new main") the work folder on the laptop moved to the new main, clean.
  The 32 unfinished changes are in the join; exact copies: branch `unfinished-32-changes-2026-12-25` and a git stash on the
  laptop. Do not restore either on top of the new main.
- 26-Dec-2026. Asked: "copy the Ecos join to Stratos staging." 28 files copied (game.json, cover, clip untouched), site commit 1c0b704c, cache `ecos-v11`.
  Tested on that copy: fit_screens 1,582 screens, 0 failed; old saves and offline cache go from v10 to v11 unchanged (Chromium, WebKit).
  The join went on `main` later the same day (entry above). `tests/hub_drift.test.mjs` needs LF files: a new git
  worktree on Windows writes CRLF and makes it fail.
- 25-Dec-2026, branch `join-stratos-unfinished-2026-12-25` (on `main` since 26-Dec-2026). Asked: "back up the 32 unfinished changes on their
  own branch. On a new branch, join them with stratos-staging-2026-12-25. Keep the tested Stratos behaviour where they
  conflict. Lose nothing, and list each conflict." Backup: `unfinished-32-changes-2026-12-25` (9196da6).
  The 10-Dec entry below is that unfinished work; where it names autoFit on panels, the join uses fitbox.js instead.
  Conflicts (Stratos kept where both change the same thing):
  1. `css/explorer.css`: Stratos phone rules come last; unfinished short-screen rules only from 641 px wide.
  2. `css/tiers.css`: unfinished short-screen rules first, Stratos rules after them.
  3. `js/app/Shell.js`: a comment only.
  4. `js/main.js`: Stratos `startFit()` for panels; autoFit only for the Desk and the Eco Scientist start screen.
  5. `js/tiers/professional/ProfessionalGame.js`: Stratos `fit()`/`pages()`.
  6. `sw.js`: one list with fitbox.js and fit.js, cache `ecos-v11`, SW_BUILD v11.
  7. `js/tiers/explorer/ExplorerGame.js` (git did not flag it): autoFit on the panel removed, fitbox.js handles it.
  Small repairs made in the join, because these screens were cut on Stratos too (fit_screens.test.py):
  the Desk is fitted by fit.js again; path cards at 390x844 and on a phone turned sideways; badges at 640x360;
  Professional step 4 on phones (`trim()`). On Stratos staging since 26-Dec-2026.
- 10-Dec-2026, Stratos issue #40 (+ #30 "fit the screen with no scrolling"). User: "Phone never shows a blank screen
  ... Nothing scrolls, on phone or computer ... Little text up front". Staging was v9.1 (site commit 42cd55d).
  - Blank phone screen: cause = Three.js loaded through an import map (Safari < 16.4, Chrome < 89 have none) and `??`
    syntax (Safari < 13.1, Chrome < 80); either stops the whole page, leaving only the corner Q/A Bank / Quit buttons.
    Fixed: direct `vendor/three.module.min.js` imports (5 files), every `??`/`?.` rewritten to the same meaning in
    older syntax, built-in stand-ins + "this browser is too old / ⟳" message in index.html. sw.js: fit.js in CORE,
    no Promise.allSettled, SW_BUILD v9.2 (cache name still ecos-v9).
  - No scrolling: new js/app/fit.js on the Explorer panel, path-screen modals (placement, daily), Scientist
    Lab/Codex/quiz/dialog/Q&A/organism sheet/start/Desk, Professional (was zoom >= 70% then scroll). Short-screen
    CSS: Nature Trail map = 3 bands side by side, each in one row; smaller lesson cards (Next and 🔊 always whole);
    Explorer top bar (language, sound) always above the panel; path cards side by side on phones turned sideways;
    question answers in 2 columns; compact Scientist HUD + joystick (it covered Sound); shorter Desk charts.
  - Also: missing "hud.quit" label (showed the raw key) added in en/hi/bn; Professional placement no longer
    fetches content/questions/professional/placement.json (never existed, a 404 each time; same questions as before).
