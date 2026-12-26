// sw.js - offline play. Pages, code and content: network first (so updates show
// at once), cached copy when offline. Fonts: cache first. Map tiles and the
// optional AI/sync servers are never stored (they do not count towards 20 MB).
// v8 (release 3c-fix, 01-Dec): the NCERT hub bar is removed, so js/ncert-hub-client.js left CORE (28 core files). Nothing else changed.
// v7 (release 3c, 01-Dec): every startup file is core and must download, the rest of the game is cached in the
// background after v7 takes over, installs skip the browser's HTTP cache, an uncached file offline gets a real 503, and only this
// game's old caches (ecos-*) are deleted, never the other games' caches on the same site.
// v6: emblem with the five mission badges + new icons (08-Nov); v5: 3D world + emblem (01-Nov)
const CACHE = 'ecos-v15'; // v15 to v13: path cards fit very small phones and very short upright screens (26-Dec); v12: path-card arrows and class labels on phones (26-Dec); v11: v10 (panels fit, bigger buttons) joined with the older-browser fixes (25-Dec)
// Build of this worker file: tells it from the older ones (v9, v9.1, v9.2); not used by the code.
const SW_BUILD = 'v15';

// Core: the path screen and everything js/main.js imports at startup. All must succeed, or v7 stays active.
const CORE = [
  './', 'index.html', 'css/tiers.css', 'vendor/three.module.min.js', 'icons/favicon-32.png', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
  'js/main.js', 'js/app/Shell.js', 'js/app/Profile.js', 'js/app/strings.js', 'js/app/emblem.js', 'js/app/Backdrop3D.js',
  'js/i18n.js', 'js/lang/hi.js', 'js/lang/hi2.js', 'js/lang/bn.js', 'js/lang/bn2.js', 'js/lang/why.js', 'js/Database.js', 'js/Quiz.js', 'js/Organisms.js',
  'js/teacher/share.js', 'js/teacher/report.js', 'js/app/Connect.js', 'js/app/daily.js', 'js/app/hooks.js', 'js/app/perf.js', 'js/app/fitbox.js',
  'js/app/fit.js',
];

// Background: the three tiers, their text and question packs, and the Q/A Bank and teacher pages (about 9.4 MB).
// Downloaded AFTER v8 takes over, so a slow connection never holds back or fails the update. Best effort: a file not
// saved yet is fetched again the next time the worker wakes online, or the first time it is opened. The Bengali voice mp3 files are
// left out (4.8 MB); the voice falls back to device speech when a recording is missing.
const SCI = [0, 1, 2, 3].map((f) => `content/questions/scientist/form-${f}.json`);
const EXP = Array.from({ length: 10 }, (_, i) => `content/questions/explorer/class-${i + 1}.json`);
const NEET = ['biology', 'chemistry', 'physics'].flatMap((s) => [11, 12].map((c) => `content/questions/professional/neet-${s}-${c}.json`));
const XE = ['class-8', 'class-9', 'class-10', 'class-11', 'class-12', 'neet-mbbs', 'index'].map((f) => `content/questions/extraedge/${f}.json`);
const CHAPTERS = [
  'bio_11_body_fluids_circulation', 'bio_11_cell_cycle_division', 'bio_11_cell_unit_of_life', 'bio_11_excretory_products', 'bio_11_neural_coordination',
  'bio_12_biotechnology_principles', 'bio_12_human_reproduction', 'bio_12_molecular_basis_inheritance', 'bio_12_principles_of_inheritance',
  'chem_11_chemical_bonding', 'chem_11_equilibrium', 'chem_11_thermodynamics', 'chem_12_aldehydes_ketones_acids',
  'phy_11_laws_of_motion', 'phy_11_work_energy_power', 'phy_12_current_electricity', 'phy_12_ray_optics',
].map((f) => `data/chapters/${f}.json`);
const BACKGROUND = [
  'js/GameLoop.js', 'js/Controls.js', 'js/ScannerSystem.js', 'js/SynthesisEngine.js', 'js/UI.js', 'js/Speech.js', 'js/Sound.js',
  'js/tiers/scientist/AddOns.js', 'js/tiers/scientist/models.js', 'js/charts/svg.js', 'js/ai/Mentor.js',
  'js/tiers/explorer/ExplorerGame.js', 'js/tiers/explorer/World.js', 'js/tiers/explorer/Missions.js', 'js/tiers/explorer/Voice.js',
  'js/tiers/professional/ProfessionalGame.js', 'js/tiers/professional/cases.js', 'js/tiers/professional/health/models.js',
  'js/tiers/professional/tracks/cases.js', 'js/tiers/professional/tracks/models.js',
  'js/tiers/professional/research/Research.js', 'js/tiers/professional/research/stats.js',
  'css/explorer.css', 'css/scientist.css', 'css/professional.css',
  'content/text/concepts.json', 'content/text/explorer.json', 'content/text/scientist.json',
  ...['agriculture', 'common', 'engineering', 'forestry', 'health', 'research'].map((f) => `content/text/professional/${f}.json`),
  ...['co2_mauna_loa', 'india_forest_cover_isfr', 'india_population_census', 'india_tigers_aite'].map((f) => `content/datasets/${f}.csv`),
  ...EXP, ...SCI, 'content/questions/professional/index.json', ...NEET, ...XE,
  'qa-bank.html', 'teacher.html', 'vendor/qrcode.min.js', 'questions.json', 'data/manifest.json', 'data/neet_academic_bank.json', ...CHAPTERS,
  'content/audio/bn/index.json',
];

// "reload" skips the browser's HTTP cache, so a new version never stores stale copies.
const fresh = (u) => new Request(u, { cache: 'reload' });
const OFFLINE = () => new Response('Offline and not saved on this device yet.', { status: 503, statusText: 'Service Unavailable', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

self.addEventListener('install', (e) => {
  // only the core files: they must all succeed (a failure fails the install), then v8 takes over at once
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map(fresh))).then(() => self.skipWaiting()));
});

// The background files not saved yet, once per worker start; never rejects. A file that fails is tried twice more
// (after 5 s and 20 s), each time only if it is still not saved. Each fetch keeps the worker awake for it (waitUntil),
// so a download cut short by the browser carries on the next time the worker starts.
const RETRY_MS = [5000, 20000];
const later = (ms) => new Promise((r) => setTimeout(r, ms));
function saveOne(c, u, left = RETRY_MS) {
  return c.match(u).then((hit) => hit || c.add(fresh(u)).catch((err) =>
    (left.length ? later(left[0]).then(() => saveOne(c, u, left.slice(1))) : Promise.reject(err))));
}
let filling = null;
function fillBackground() {
  if (!filling) {
    filling = caches.open(CACHE).then((c) => Promise.all(BACKGROUND.map((u) => saveOne(c, u).catch(() => null))))   // = allSettled (old Safari has none)
      .catch(() => {});
  }
  return filling;
}

self.addEventListener('activate', (e) => {
  // Only this game's old caches: the other games on the same site keep theirs.
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('ecos-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
  fillBackground(); // not waited on: activation (and every page request) never waits for the background files
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !font) return;
  if (same) e.waitUntil(fillBackground());
  if (font) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    })));
    return;
  }
  e.respondWith(fetch(req).then((res) => {
    // only full responses: partial (206) audio answers cannot be stored
    if (res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.open(CACHE).then((c) => c.match(req).then((hit) => hit
    || (req.mode === 'navigate' ? c.match('index.html') : null)))
    .then((hit) => hit || OFFLINE())));
});
