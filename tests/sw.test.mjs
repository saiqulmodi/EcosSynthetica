// Checks sw.js (phone-layout fix, cache ecos-v9) without a browser: the file lists, install, activate and the offline
// answers, by running sw.js against small stand-ins for the browser's caches and network. Also checks that every new
// offline text exists in English, Hindi and Bengali.
// Run: node tests/sw.test.mjs   (the real browser checks: python tests/offline_browser.test.py)
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) fail++; };

// ---------- load sw.js with stand-ins ----------
const ORIGIN = 'https://example.test/EcosSynthetica/';
function load({ net = () => new Response('x', { status: 200 }), start = [], stores = new Map(start.map((k) => [k, new Map()])) } = {}) {
  const store = (k) => { if (!stores.has(k)) stores.set(k, new Map()); return stores.get(k); };
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
  const log = [];
  const doFetch = async (r) => { const req = typeof r === 'string' ? new Request(new URL(r, ORIGIN)) : r; log.push(req); const res = await net(req); if (!res) throw new TypeError('Failed to fetch'); return res; };
  const cacheObj = (k) => ({
    addAll: async (reqs) => { const got = await Promise.all(reqs.map(doFetch)); if (got.some((x) => !x.ok)) throw new TypeError('addAll: bad response'); got.forEach((x, i) => store(k).set(key(reqs[i]), x)); },
    add: async (r) => { const x = await doFetch(r); if (!x.ok) throw new TypeError('add: bad response'); store(k).set(key(r), x); },
    put: async (r, x) => { store(k).set(key(r), x); },
    match: async (r) => { const hit = store(k).get(key(r)); return hit ? hit.clone() : undefined; },
  });
  const caches = {
    open: async (k) => cacheObj(k),
    keys: async () => [...stores.keys()],
    delete: async (k) => stores.delete(k),
    match: async (r) => { for (const k of stores.keys()) { const hit = store(k).get(key(r)); if (hit) return hit.clone(); } return undefined; },
  };
  const handlers = {};
  const events = [];
  const self = {
    addEventListener: (t, fn) => { handlers[t] = fn; },
    skipWaiting: () => { events.push('skipWaiting'); return Promise.resolve(); },
    clients: { claim: () => { events.push('claim'); return Promise.resolve(); } },
    location: new URL(ORIGIN + 'sw.js'),
  };
  // relative paths resolve against the worker's address, as in a browser
  const Req = class extends Request { constructor(u, init) { super(typeof u === 'string' ? new URL(u, ORIGIN) : u, init); } };
  const ctx = { self, caches, fetch: doFetch, Request: Req, Response, URL, Promise, console };
  vm.runInNewContext(`${read('sw.js')}\n;this.__L = { CACHE, CORE, BACKGROUND };`, ctx);
  const fire = async (type, extra = {}) => {
    let p = null; let responded = null;
    const ev = { ...extra, responded: false, waitUntil: (x) => { p = x; }, respondWith: (x) => { ev.responded = true; responded = x; } };
    handlers[type](ev);
    const res = await responded;
    if (type !== 'fetch') await p;          // a fetch's waitUntil is the background download: not waited on here
    return { res, ev, bg: p };
  };
  return { L: ctx.__L, stores, store, events, fire, log };
}

const { L } = load();
const ALL = [...L.CORE, ...L.BACKGROUND];

// ---------- the lists ----------
check('cache name is ecos-v9', L.CACHE === 'ecos-v9');
const missing = ALL.filter((f) => f !== './' && !fs.existsSync(path.join(ROOT, f)));
check('every CORE and background path exists in the repo', !missing.length, missing.join(', '));
check('no path is listed twice', new Set(ALL).size === ALL.length);
check('no Bengali voice mp3 in the lists', !ALL.some((f) => f.endsWith('.mp3')));
check('nothing from www/ or node_modules/ in the lists', !ALL.some((f) => /^(www|node_modules)\//.test(f)));
check('today\'s 11 core entries are still core', ['./', 'index.html', 'css/tiers.css', 'vendor/three.module.min.js', 'js/main.js', 'js/app/Shell.js', 'js/app/Profile.js', 'js/app/strings.js', 'js/app/emblem.js', 'js/app/Backdrop3D.js', 'icons/favicon-32.png'].every((f) => L.CORE.includes(f)));
check('CORE has 28 entries (11 + 17 startup files)', L.CORE.length === 28, String(L.CORE.length));
check('the removed NCERT hub bar is gone: not in the lists, not on any page, no file', !ALL.includes('js/ncert-hub-client.js')
  && !['index.html', 'qa-bank.html', 'teacher.html'].some((f) => read(f).includes('ncert-hub-client')) && !fs.existsSync(path.join(ROOT, 'js/ncert-hub-client.js')));
check('background has 90 entries', L.BACKGROUND.length === 90, String(L.BACKGROUND.length));

// js/main.js's module graph: static imports must be CORE, imports loaded on demand must be in the background.
const stat = new Set(); const dyn = new Set();
function scan(f, isStatic) {
  if (stat.has(f) || (!isStatic && dyn.has(f))) return;
  (isStatic ? stat : dyn).add(f);
  const src = read(f);
  for (const m of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*['"](\.[^'"]+)['"]|^\s*import\s*['"](\.[^'"]+)['"]/gm)) scan(path.posix.join(path.posix.dirname(f), m[1] || m[2]), isStatic);
  for (const m of src.matchAll(/import\(\s*['"`](\.[^'"`$]+)['"`]\s*\)/g)) { const t = path.posix.join(path.posix.dirname(f), m[1]); if (!stat.has(t)) scan(t, false); }
}
scan('js/main.js', true);
const staticMissing = [...stat].filter((f) => !L.CORE.includes(f));
check(`CORE covers every static import of js/main.js (${stat.size} modules)`, !staticMissing.length, staticMissing.join(', '));
const dynMissing = [...dyn].filter((f) => !stat.has(f) && !L.BACKGROUND.includes(f));
check(`background covers every module loaded on demand (${[...dyn].filter((f) => !stat.has(f)).length})`, !dynMissing.length, dynMissing.join(', '));
const pageRefs = [...read('index.html').matchAll(/(?:href|src)="((?:icons|css|vendor|js)\/[^"]+)"/g)].map((m) => m[1]);
const pageMissing = pageRefs.filter((f) => !L.CORE.includes(f));
check('CORE covers every local file index.html loads at startup', !pageMissing.length, pageMissing.join(', '));
const qaRefs = [...read('qa-bank.html').matchAll(/(?:href|src)="((?:icons|css|vendor|js)\/[^"]+)"/g), ...read('teacher.html').matchAll(/(?:href|src)="((?:icons|css|vendor|js)\/[^"]+)"/g)].map((m) => m[1]);
check('qa-bank.html and teacher.html files are cached', qaRefs.every((f) => ALL.includes(f)), qaRefs.filter((f) => !ALL.includes(f)).join(', '));
const tiers = ['explorer', 'scientist', 'professional'].map((t) => `css/${t}.css`);
check('the three tier css files are in the background', tiers.every((f) => L.BACKGROUND.includes(f)));
const packs = ['explorer', 'scientist', 'extraedge'].flatMap((d) => fs.readdirSync(path.join(ROOT, 'content/questions', d)).map((f) => `content/questions/${d}/${f}`))
  .concat(JSON.parse(read('content/questions/professional/index.json')).map((f) => `content/questions/professional/${f}`), 'content/questions/professional/index.json');
check(`every question pack is in the background (${packs.length})`, packs.every((f) => L.BACKGROUND.includes(f)), packs.filter((f) => !L.BACKGROUND.includes(f)).join(', '));
const manifest = JSON.parse(read('data/manifest.json')).map((m) => m.file);
check('every data/manifest.json chapter is in the background', manifest.every((f) => L.BACKGROUND.includes(f)), manifest.filter((f) => !L.BACKGROUND.includes(f)).join(', '));
const bytes = (l) => l.filter((f) => f !== './').reduce((s, f) => s + fs.statSync(path.join(ROOT, f)).size, 0);
const mb = (n) => (n / 1048576).toFixed(2);
check('background download stays under 10 MB', bytes(L.BACKGROUND) < 10 * 1048576, `core ${mb(bytes(L.CORE))} MB + background ${mb(bytes(L.BACKGROUND))} MB`);

const req = (f, init) => new Request(new URL(f, ORIGIN), init);
// ---------- install, then the background download after v8 takes over ----------
const until = async (fn, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 5)); } return false; };
const href = (f) => new URL(f, ORIGIN).href;
{
  const w = load();
  await w.fire('install');
  const c = w.store('ecos-v9');
  check('install stores exactly the 28 CORE files', c.size === L.CORE.length && L.CORE.every((f) => c.has(href(f))), `${c.size} stored`);
  check('install does not download the background files', w.log.length === L.CORE.length);
  check('skipWaiting once the CORE files are stored', w.events.includes('skipWaiting'));
  await w.fire('activate');
  check('after activation the background files download too', await until(() => c.size === ALL.length), `${c.size} stored`);
  check('every install and background request skips the HTTP cache (cache: "reload")', w.log.length === ALL.length && w.log.every((r) => r.cache === 'reload'));
}
{
  const w = load({ net: (r) => (r.url === href('js/Quiz.js') ? new Response('no', { status: 404 }) : new Response('x', { status: 200 })) });
  let err = null;
  try { await w.fire('install'); } catch (e) { err = e; }
  check('a CORE file that fails fails the install (nothing swallowed)', !!err);
  check('no skipWaiting when a CORE file fails', !w.events.includes('skipWaiting'));
}
{
  const w = load({ net: (r) => (r.url === href('js/Quiz.js') ? null : new Response('x', { status: 200 })) });
  let err = null;
  try { await w.fire('install'); } catch (e) { err = e; }
  check('a CORE file lost to a network error fails the install too', !!err && !w.events.includes('skipWaiting'));
}
{
  // slow: every background file hangs (never answers); install and activation must not wait for them
  const bg = new Set(L.BACKGROUND.map(href));
  const w = load({ net: (r) => (bg.has(r.url) ? new Promise(() => {}) : new Response('x', { status: 200 })) });
  const t0 = Date.now();
  const done = Promise.all([w.fire('install'), Promise.resolve()]).then(() => w.fire('activate')).then(() => true);
  const ok = await Promise.race([done, new Promise((r) => setTimeout(() => r(false), 1000))]);
  check('a slow background download does not delay install or activation', ok && w.events.includes('skipWaiting') && w.events.includes('claim'), `${Date.now() - t0} ms`);
  check('  the background downloads did start', await until(() => w.log.length === ALL.length));
  const page = (await w.fire('fetch', { request: req('index.html') })).res;
  check('  pages are answered while the background download is still running', page.status === 200);
}
{
  // failing: some background files fail (500 and a network error); activation still happens, the rest are saved
  const bad = new Set(['content/questions/scientist/form-2.json', 'qa-bank.html', 'js/UI.js'].map(href));
  let online = true;
  const w = load({ net: (r) => (!online ? null : bad.has(r.url) ? (r.url.endsWith('UI.js') ? null : new Response('no', { status: 500 })) : new Response('x', { status: 200 })) });
  let err = null;
  try { await w.fire('install'); await w.fire('activate'); } catch (e) { err = e; }
  check('failing background files never fail the install or activation', !err && w.events.includes('skipWaiting') && w.events.includes('claim'));
  check('  the other background files are still stored', await until(() => w.store('ecos-v9').size === ALL.length - 3), String(w.store('ecos-v9').size));
  online = false;
  const miss = (await w.fire('fetch', { request: req('content/questions/scientist/form-2.json') })).res;
  check('  offline, a background file not saved yet gets the 503 (so the game shows its Retry panel)', miss.status === 503);
  const mod = (await w.fire('fetch', { request: req('js/UI.js') })).res;
  check('  offline, a module not saved yet gets the 503 too', mod.status === 503);
  // the next time the worker starts online, only the missing files are fetched
  online = true;
  const w2 = load({ net: () => new Response('x', { status: 200 }), stores: w.stores });
  const { bg } = await w2.fire('fetch', { request: req('index.html') });
  await bg;
  check('the next worker start fetches only the 3 files still missing', w2.log.filter((r) => r.cache === 'reload').length === 3 && w2.store('ecos-v9').size === ALL.length,
    `${w2.log.filter((r) => r.cache === 'reload').length} fetched`);
}

// ---------- activate ----------
{
  const w = load({ start: ['ecos-v6', 'ecos-v5', 'ecos-v7', 'ecos-v8', 'ecos-v9', 'setu-shilpa-v13', 'bridgeworks-campus-v19', 'other'] });
  await w.fire('activate');
  const left = [...w.stores.keys()].sort().join(',');
  check('activate deletes only old ecos-* caches', left === 'bridgeworks-campus-v19,ecos-v9,other,setu-shilpa-v13', left);
  check('activate claims the open pages', w.events.includes('claim'));
}

// ---------- fetch ----------
{
  const w = load({ net: () => new Response('fresh', { status: 200 }) });
  const { res } = await w.fire('fetch', { request: req('content/text/explorer.json') });
  await new Promise((r) => setTimeout(r, 10));
  check('online: network first, and a full (200) answer is stored', (await res.text()) === 'fresh' && w.store('ecos-v9').has(new URL('content/text/explorer.json', ORIGIN).href));
}
{
  const w = load({ net: () => new Response('part', { status: 206, headers: { 'Content-Range': 'bytes 0-3/9' } }) });
  await w.fire('fetch', { request: req('content/audio/bn/x.mp3') });
  await new Promise((r) => setTimeout(r, 10));
  check('a partial (206) answer is not stored', !w.store('ecos-v9').has(new URL('content/audio/bn/x.mp3', ORIGIN).href));
}
{
  const w = load({ net: () => new Response('nf', { status: 404 }) });
  await w.fire('fetch', { request: req('nope.json') });
  await new Promise((r) => setTimeout(r, 10));
  check('a 404 is not stored', !w.store('ecos-v9').size);
}
{
  const w = load({ net: () => null });
  await w.store('ecos-v9').set(new URL('content/text/explorer.json', ORIGIN).href, new Response('cached', { status: 200 }));
  await w.store('ecos-v9').set(new URL('index.html', ORIGIN).href, new Response('<html>shell', { status: 200 }));
  const hit = (await w.fire('fetch', { request: req('content/text/explorer.json') })).res;
  check('offline: a cached file comes from the cache', hit.status === 200 && (await hit.text()) === 'cached');
  const miss = (await w.fire('fetch', { request: req('content/text/scientist.json') })).res;
  check('offline: an uncached file gets a real 503', miss.status === 503 && (await miss.text()) === 'Offline and not saved on this device yet.');
  check('the 503 is plain text', /text\/plain/.test(miss.headers.get('Content-Type')));
  const nav = (await w.fire('fetch', { request: { ...req('?class=9'), url: new URL('?class=9', ORIGIN).href, method: 'GET', mode: 'navigate' } })).res;
  check('offline: an uncached page load falls back to the cached index.html', nav.status === 200 && (await nav.text()) === '<html>shell');
  const mod = (await w.fire('fetch', { request: req('js/tiers/explorer/ExplorerGame.js') })).res;
  check('offline: an uncached module gets 503, never index.html', mod.status === 503);
}
{
  const w = load({ net: () => null, start: ['setu-shilpa-v13'] });
  await w.store('setu-shilpa-v13').set(new URL('content/text/scientist.json', ORIGIN).href, new Response('other game', { status: 200 }));
  const r = (await w.fire('fetch', { request: req('content/text/scientist.json') })).res;
  check('offline answers come only from this game\'s cache', r.status === 503);
}
{
  const w = load();
  const post = (await w.fire('fetch', { request: req('x', { method: 'POST', body: 'a' }) })).ev;
  const hub = (await w.fire('fetch', { request: new Request('http://localhost:8094/api') })).ev;
  check('POST requests and other servers (localhost:8094) are left alone', !post.responded && !hub.responded);
}

// ---------- texts ----------
const strings = read('js/app/strings.js');
const qa = read('qa-bank.html');
const T = {
  en: ['This needs an internet connection the first time you open it.', 'Retry', 'Back'],
  hi: ['पहली बार खोलने पर इसके लिए इंटरनेट कनेक्शन चाहिए।', 'फिर से कोशिश करें', 'वापस'],
  bn: ['প্রথমবার খোলার সময় ইন্টারনেট সংযোগ লাগবে।', 'আবার চেষ্টা করো', 'ফিরে যাও'],
};
for (const [l, [need, retry, back]] of Object.entries(T)) {
  check(`${l}: game panel texts (off.need, off.retry, off.back)`, strings.includes(`'off.need': '${need}', 'off.retry': '${retry}', 'off.back': '${back}'`));
  check(`${l}: qa-bank.html texts`, qa.includes(`${l}: { need: '${need}', retry: '${retry}' }`));
}
const failspan = path.join(ROOT, '..', 'FAILSPAN', 'js', 'i18n.js');
if (fs.existsSync(failspan)) check('Bengali reuses FAILSPAN\'s offline wording', fs.readFileSync(failspan, 'utf8').includes('প্রথমবার খোলার সময়') && fs.readFileSync(failspan, 'utf8').includes('ইন্টারনেট সংযোগ লাগবে।'));

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
