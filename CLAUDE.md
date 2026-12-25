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
- `python tests/layout_browser.test.py`, `python tests/offline_browser.test.py` (service worker, SW_BUILD v9.2).

## Rules for changes
- No scrolling anywhere in the game (Q/A Bank and Teacher pages open in a new tab and may scroll).
  Panels use `js/app/fit.js` `autoFit()`: shrink to fit (down to 72%), else pages with a ‹ 1 / 2 › bar.
  New panels must be wrapped with autoFit too.
- Old phones: no `??`, `?.`, class fields, regex look-behind, import maps or bare `'three'` imports in game JS;
  check with an acorn scan before publishing. Newer built-ins (.at, .flat, fromEntries, allSettled, globalThis) have
  stand-ins in index.html's first script.
- Every new text needs hi + bn entries. A new startup file goes into sw.js CORE (tests/sw.test.mjs counts them).

## Change log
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
