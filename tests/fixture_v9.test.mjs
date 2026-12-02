// Checks the returning-player fixture tests/returning-player-v9.json (made from the LIVE v9 game, commit 924505e, by real
// clicks: tests/fixture_v9_make.py --live):
//  1) it is valid JSON, says how and when it was made (commit 924505e, a date, cache ecos-v9), and every value is a string
//     exactly as localStorage holds it;
//  2) it has the expected keys for both profiles: the first profile uses the legacy key ecos-synthetica-v1, the second
//     ecos-synthetica-v1:<id>; each has ecos-progress-v2:<id> with Explorer progress and today's question, a passed
//     placement test and a Scientist save; ecos-qa-players-v1 holds a score card;
//  3) the keys match what the live code writes: a FRESH run of the live version (by default commit 924505e from git
//     history, served locally; with --live the Pages site itself) makes the same key names (ids replaced) and the same
//     shape of every value (field names and types; values such as dates, ids and the random questions differ).
// Run: node tests/fixture_v9.test.mjs            (static checks + fresh run of 924505e, about 3 minutes)
//      node tests/fixture_v9.test.mjs --live     (fresh run on https://saiqulmodi.github.io/EcosSynthetica/)
//      node tests/fixture_v9.test.mjs --static   (checks 1 and 2 only, no browser)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'tests', 'returning-player-v9.json');
const COMMIT = '924505ece34783f3bb0214ddc3c5735dcc65ba16';
const args = process.argv.slice(2);
let fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) fail++; };

// ---------- 1) valid JSON, how it was made ----------
let fx = null;
try { fx = JSON.parse(fs.readFileSync(FIX, 'utf8')); } catch (e) { check('fixture is valid JSON', false, e.message); process.exit(1); }
check('fixture is valid JSON', true);
const comment = (fx._comment || []).join(' ');
check('_comment says it came from the LIVE site', /LIVE v9 game \(https:\/\/saiqulmodi\.github\.io\/EcosSynthetica\/\)/.test(comment));
check('_comment names commit 924505e and cache ecos-v9', comment.includes(COMMIT) && comment.includes("'ecos-v9'"));
check('_comment has the date it was made', /made on \d{2}-[A-Z][a-z]{2}-\d{4}/.test(comment));
check('made: commit, date, live worker and cache ecos-v9', fx.made && fx.made.commit === COMMIT && /^\d{4}-\d{2}-\d{2}T/.test(fx.made.date)
  && fx.made.worker === '<site>/sw.js' && JSON.stringify(fx.made.caches) === '["ecos-v9"]', JSON.stringify(fx.made));
const K = fx.keys || {};
check('every value is a string (as localStorage stores it)', Object.values(K).length > 0 && Object.values(K).every((v) => typeof v === 'string'));
const J = (k) => { try { return JSON.parse(K[k]); } catch (e) { return undefined; } };

// ---------- 2) the expected keys for both profiles ----------
const prof = J('ecos-profiles-v2') || { list: [] };
const [p1, p2] = prof.list;
check('ecos-profiles-v2: two profiles, the first one active', prof.list.length === 2 && prof.active === (p1 || {}).id);
check('first profile: legacy save key ecos-synthetica-v1', p1 && p1.saveKey === 'ecos-synthetica-v1');
check('second profile: save key ecos-synthetica-v1:<id>', p2 && p2.saveKey === `ecos-synthetica-v1:${p2.id}`);
const expected = ['ecos-first-session', 'ecos-lang', 'ecos-profiles-v2', `ecos-progress-v2:${p1 && p1.id}`, `ecos-progress-v2:${p2 && p2.id}`,
  'ecos-qa-players-v1', 'ecos-synthetica-v1', `ecos-synthetica-v1:${p2 && p2.id}`].sort();
check('exactly the expected keys', JSON.stringify(Object.keys(K).sort()) === JSON.stringify(expected), Object.keys(K).join(', '));
for (const [n, p] of [['first', p1], ['second', p2]]) {
  if (!p) continue;
  const pr = J(`ecos-progress-v2:${p.id}`) || {};
  const sci = J(p.saveKey) || {};
  check(`${n} profile: placement test passed (placement.scientist)`, p.placement && p.placement.scientist === true);
  check(`${n} profile: Explorer progress (Plants module, 3 trees, answers recorded)`, !!(pr.modules && pr.modules.plants) && pr.trees === 3
    && Object.keys(pr.attempts || {}).some((a) => a.startsWith('ex:plants:')));
  check(`${n} profile: today's nature question answered`, !!(pr.daily && /^\d{4}-\d{2}-\d{2}$/.test(pr.daily.last) && pr.daily.streak >= 1));
  check(`${n} profile: Scientist save with a scan`, Array.isArray(sci.scanned) && sci.scanned.length >= 1 && typeof sci.tier === 'number');
}
const qa = J('ecos-qa-players-v1') || { list: [] };
const card = qa.list.find((x) => x.name === qa.active);
check('ecos-qa-players-v1: the active player is the first profile, with a score card', !!card && p1 && card.name === p1.name);
check('score card: 3 Eco Professional and 1 Eco Scientist answers', !!card && Object.keys(card.levels.professional.answered).length === 3
  && Object.keys(card.levels.scientist.answered).length === 1);

// ---------- 3) the same keys and shapes as a fresh run of the live code ----------
// key names with the profile ids replaced by their order
function names(keys) {
  const pf = JSON.parse(keys['ecos-profiles-v2'] || '{"list":[]}').list.map((p) => p.id);
  return Object.keys(keys).map((k) => pf.reduce((s, id, i) => s.split(id).join(`<id${i + 1}>`), k)).sort();
}
// every field path with its type; maps whose keys are data (question keys, badge names) are '*', arrays are '[]'.
// A data map may be empty in one run and not in the other (e.g. the Plants badge is earned only when the randomly
// placed first option of the check happens to be right). So a path on one side only is accepted ONLY when it is
// directly under a data map (<map>.*) and that same map exists and is empty on the other side; any other one-sided
// path, including fields nested deeper inside those maps (<map>.*.field), is a difference.
const DATA_MAPS = /(^|\.)(attempts|answered|badges)$/;
function shape(v, at = '', out = new Map()) {
  const add = (t) => { if (!out.has(at)) out.set(at, new Set()); out.get(at).add(t); };
  if (v === null) add('null');
  else if (Array.isArray(v)) { add('array'); v.forEach((x) => shape(x, `${at}[]`, out)); }
  else if (typeof v === 'object') { add('object'); for (const [k, x] of Object.entries(v)) shape(x, `${at}.${DATA_MAPS.test(at) ? '*' : k}`, out); }
  else add(typeof v);
  return out;
}
// same paths; at each path the same types, where null may stand for a value not set yet (e.g. attempts.*.due)
// a data map at path m that exists (an object) and has no entries
const emptyMap = (s, m) => !!(s.has(m) && s.get(m).has('object')) && ![...s.keys()].some((k) => k.startsWith(`${m}.*`));
function sameShape(a, b) {
  const bad = [];
  for (const p of new Set([...a.keys(), ...b.keys()])) {
    if (!a.has(p) || !b.has(p)) {
      const other = a.has(p) ? b : a, m = p.endsWith('.*') ? p.slice(0, -2) : '';
      if (!(m && DATA_MAPS.test(m) && emptyMap(other, m))) bad.push(`${p} only in ${a.has(p) ? 'fixture' : 'fresh run'}`);
      continue;
    }
    const x = [...a.get(p)].filter((t) => t !== 'null').sort().join('|'), y = [...b.get(p)].filter((t) => t !== 'null').sort().join('|');
    if (x && y && x !== y) bad.push(`${p}: ${x} vs ${y}`);
  }
  return bad;
}
function parse(s) { try { return JSON.parse(s); } catch (e) { return s; } }

// self-check of the rule above, on fixed made-up values (no browser, no chance involved)
{
  const cmp = (x, y) => sameShape(shape(x), shape(y));
  const att = (f) => ({ attempts: { 'ex:plants:1': { n: 1, [f]: 0, step: 0, due: null } } });
  check('self-check: badges.plants on one side, empty badges on the other -> same shape',
    cmp({ badges: { plants: '2026-12-02T00:00:00.000Z' } }, { badges: {} }).length === 0);
  const renamed = cmp(att('wrong'), att('wrongX'));
  check('self-check: attempts.*.wrong renamed to attempts.*.wrongX -> a difference',
    renamed.includes('.attempts.*.wrong only in fixture') && renamed.includes('.attempts.*.wrongX only in fresh run'), renamed.join('; '));
  check('self-check: a field nested deeper under an empty map on the other side -> a difference',
    cmp(att('wrong'), { attempts: {} }).some((x) => x.startsWith('.attempts.*.')));
  check('self-check: badges.plants on one side, badges missing on the other -> a difference',
    cmp({ badges: { plants: 'x' } }, {}).length > 0);
  check('self-check: different value types under a data map (string vs number) -> a difference',
    cmp({ badges: { plants: 'x' } }, { badges: { water: 1 } }).length > 0);
}

if (args.includes('--static')) {
  console.log('(fresh run skipped: --static)');
} else {
  const live = args.includes('--live');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'efx-')), 'fresh.json');
  console.log(`fresh run of the live version (${live ? 'the Pages site' : 'commit 924505e served locally'}) by real clicks ...`);
  const r = spawnSync('python', ['tests/fixture_v9_make.py', ...(live ? ['--live'] : ['--rev', COMMIT]), '--prof', 'C:\\t\\fx\\t', '--out', out],
    { cwd: ROOT, encoding: 'utf8', timeout: 900000 });
  check('fresh run finished', r.status === 0, r.status === 0 ? '' : (r.stdout + r.stderr).split('\n').filter(Boolean).slice(-3).join(' | '));
  if (r.status === 0) {
    const fresh = JSON.parse(fs.readFileSync(out, 'utf8'));
    check('fresh run: same commit and cache ecos-v9', fresh.made.commit === COMMIT && JSON.stringify(fresh.made.caches) === '["ecos-v9"]');
    check('same key names as the fresh run (ids replaced)', JSON.stringify(names(K)) === JSON.stringify(names(fresh.keys)),
      `${names(K).join(', ')} | ${names(fresh.keys).join(', ')}`);
    // pair the values by key name with the ids replaced
    const pf = (keys) => JSON.parse(keys['ecos-profiles-v2']).list.map((p) => p.id);
    const norm = (keys) => Object.fromEntries(Object.entries(keys).map(([k, v]) => [pf(keys).reduce((s, id, i) => s.split(id).join(`<id${i + 1}>`), k), v]));
    const A = norm(K), B = norm(fresh.keys);
    const earned = (keys) => Object.entries(keys).filter(([k, v]) => k.startsWith('ecos-progress-v2:') && ((parse(v) || {}).badges || {}).plants).map(([k]) => k);
    console.log(`     fresh run earned badges.plants: ${earned(B).length ? 'yes (' + earned(B).join(', ') + ')' : 'no'}; fixture: ${earned(A).length ? 'yes (' + earned(A).join(', ') + ')' : 'no'}`);
    for (const n of Object.keys(A).sort()) {
      if (!(n in B)) continue;
      const bad = sameShape(shape(parse(A[n])), shape(parse(B[n])));
      check(`${n}: same shape as the fresh run`, bad.length === 0, bad.slice(0, 4).join('; '));
    }
  }
}

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
