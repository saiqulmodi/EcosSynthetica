// js/neet/pack.js on the hub's real q1 files (..\NCERT_QA_Hub must be next to this folder; without it the data checks
// are SKIPPED and listed): pools equal the hub catalog's live counts (2,004 / 2,271 / 4,275), no excluded id in any
// pool, the strict exclusion list, demo / step / full at min(100, previous tier), the open count per chip, counts never
// lowered, no repeat within 10, and ?unlock.
// Run: node tests/neet_pack.test.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as P from '../js/neet/pack.js';
import * as S from '../js/neet/save.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HUB = path.resolve(ROOT, '..', 'NCERT_QA_Hub');
const U = globalThis.BWUnlock, L = globalThis.NeetLoader;
let fail = 0, skipped = [];
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) fail++; };
const throwsSync = (fn) => { try { fn(); return false; } catch (e) { return true; } };
const rejects = async (p) => { try { await p; return false; } catch (e) { return true; } };

// ---------- without data: the rules on small made-up tiers ----------
check('hub code loaded (BWUnlock, NeetLoader)', !!U && !!L && typeof L.buildAll === 'function');
check('?unlock is read from the address', P.unlockAll('?unlock') && P.unlockAll('?a=1&unlock') && !P.unlockAll('') && !P.unlockAll('?x=1'));
check('start suggested from the class: 11 -> NEET 11, 12 -> NEET 12, college -> Full NEET', P.suggestStart(9) === 0 && P.suggestStart(11) === 0 && P.suggestStart(12) === 1 && P.suggestStart(13) === 2);
check('strict exclusion: missing list is an error', throwsSync(() => P.strictExcluded(null)) && throwsSync(() => P.strictExcluded({ quarter: 'q1' })));
check('strict exclusion: another quarter is an error', throwsSync(() => P.strictExcluded({ quarter: 'q2', ids: [1] })));
check('strict exclusion: q1 list accepted', P.strictExcluded({ quarter: 'q1', ids: [5, 7] }).has(7));
{ // full at min(100, previous tier): a previous tier of 40 live questions opens the next fully at 40 right
  const lv = [{ l: 'a', n: 40 }, { l: 'b', n: 500 }];
  const s = S.blank(); S.pickStart(s, 0, lv);
  s.doneN.a = 39; U.update(lv, s);
  const st39 = L.state(U, lv, s, 1, P.SETTINGS);
  s.doneN.a = 40; U.update(lv, s);
  const st40 = L.state(U, lv, s, 1, P.SETTINGS);
  check('full at min(100, previous tier live): 39 of 40 -> 40 open, 40 of 40 -> full', st39.count === 40 && !st39.full && st40.full);
}
{ // no repeat within 10, on made-up questions with distinct words
  const words = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ');
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ i: i + 1, q: `${words[i % 24]} ${words[(i * 7 + 3) % 24]} ${words[(i * 5 + 11) % 24]} question number`, s: 'Physics' }));
  for (const [n, done] of [[25, 0], [25, 22], [11, 0], [60, 30]]) {
    const pool = mk(n), right = new Set(pool.slice(0, done).map((q) => q.i));
    const d = P.deck(pool, `t${n}-${done}`, (i) => right.has(i));
    const seq = Array.from({ length: 400 }, () => d.next().i);
    let worst = Infinity;
    for (let k = 0; k < seq.length; k++) for (let j = Math.max(0, k - 10); j < k; j++) if (seq[j] === seq[k]) worst = Math.min(worst, k - j);
    check(`no repeat within 10: pool ${n}, ${done} already right, 400 draws`, worst > 10, worst === Infinity ? 'none within 10' : `closest repeat ${worst} apart`);
  }
  const small = mk(5), d = P.deck(small, 'small', () => false), seq = Array.from({ length: 50 }, () => d.next().i);
  check('a pool of 5: never the same question twice in a row', seq.every((x, k) => k === 0 || x !== seq[k - 1]));
  // re-entering the tier in the same tab keeps the last 10 out
  const pool = mk(30), d1 = P.deck(pool, 'reenter', () => false), first = Array.from({ length: 10 }, () => d1.next().i);
  const d2 = P.deck(pool, 'reenter', () => false), next = Array.from({ length: 10 }, () => d2.next().i);
  check('re-entering a tier in the same tab: none of the last 10 again within 10', next.every((x) => !first.includes(x)));
  // not-yet-right questions come first
  const pr = mk(40), rt = new Set(pr.slice(0, 30).map((q) => q.i)), d3 = P.deck(pr, 'notdone', (i) => rt.has(i));
  check('questions not yet answered right come first', Array.from({ length: 10 }, () => d3.next().i).every((i) => !rt.has(i)));
}

// ---------- the hub's real files ----------
if (!fs.existsSync(path.join(HUB, 'index', 'catalog.json'))) {
  skipped.push('every check on the hub files (hub folder not next to this one)');
} else {
  const J = (f) => JSON.parse(fs.readFileSync(path.join(HUB, f), 'utf8'));
  const cat = J('index/catalog.json'), cfg = J('games/ecossynthetica.json');
  const files = P.packFiles(cfg);
  const data = Object.fromEntries(files.bankNames.map((n, i) => [n, J(files.banks[i])]));
  const pack = P.build(cfg, data, J(files.chipMap), J(files.excluded));
  const q1 = cat.banks.neet.quarters.q1;
  const live = (cls) => cat.banks.neet.batches.filter((b) => b.quarter === 'q1' && (!cls || b.path.endsWith(`-${cls}.json`))).reduce((n, b) => n + b.live, 0);
  const n = Object.fromEntries(pack.levels.map((x) => [x.l, x.n]));
  check('tiers in order NEET 11, NEET 12, Full NEET (MBBS hidden)', pack.levels.map((x) => x.l).join(',') === 'neet11,neet12,neet');
  check('pool sizes equal the catalog: 2,004 / 2,271 / 4,275', n.neet11 === live(11) && n.neet12 === live(12) && n.neet === q1.live
    && n.neet11 === 2004 && n.neet12 === 2271 && n.neet === 4275, JSON.stringify(n));
  const ex = new Set(J(files.excluded).ids);
  const leak = Object.values(pack.pools).flat().filter((q) => ex.has(q.i)).length;
  check(`no excluded id in any pool (${ex.size} excluded)`, leak === 0 && ex.size === q1.excludedIds, `${leak} found`);
  check('every pool in ascending id order', Object.values(pack.pools).every((p) => p.every((q, k) => k === 0 || p[k - 1].i < q.i)));
  for (const t of ['neet11', 'neet12']) {
    const want = {};
    cat.banks.neet.batches.filter((b) => b.quarter === 'q1' && b.path.endsWith(`-${t.slice(4)}.json`))
      .forEach((b) => Object.entries(b.chips).forEach(([c, v]) => { want[c] = (want[c] || 0) + v.live; }));
    const got = Object.fromEntries(Object.entries(pack.chipPools[t]).map(([c, p]) => [c, p.length]));
    check(`${t}: chip pools equal the catalog's chip counts`, JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(want).sort()), JSON.stringify(got));
  }
  check('every chip has 30 or more questions in every tier', Object.values(pack.chipPools).every((cp) => Object.values(cp).every((p) => p.length >= 30)));
  check('strict exclusion: build without the list is an error', throwsSync(() => P.build(cfg, data, J(files.chipMap), undefined)));

  // load() through a fetch stand-in, with one file missing at a time
  const fromDisk = (missing) => async (url) => { const f = url.replace('hub/', ''); if (f === missing) throw new Error('503'); return J(f); };
  const loaded = await P.load('hub/', fromDisk(null));
  check('load(): the same pools as build()', loaded.levels.map((x) => x.n).join() === pack.levels.map((x) => x.n).join());
  check('load(): a missing exclusion list is an error (no archived question comes back)', await rejects(P.load('hub/', fromDisk(files.excluded))));
  check('load(): a missing bank file is an error', await rejects(P.load('hub/', fromDisk(files.banks[2]))));
  check('load(): a missing chip map is an error', await rejects(P.load('hub/', fromDisk(files.chipMap))));

  // demo, step and full, per chip
  const s = S.blank(); S.pickStart(s, 0, pack.levels);
  const chipsOf = (t) => P.chipOpenCounts(pack, s, t);
  check('start NEET 11: NEET 11 fully open', P.stateOf(pack, s, 'neet11').full && P.openPool(pack, s, 'neet11').length === 2004);
  check('NEET 12 demo: the first 10 of EVERY chip', Object.values(chipsOf('neet12')).every((c) => c === 10) && P.openPool(pack, s, 'neet12').length === 50, JSON.stringify(chipsOf('neet12')));
  check('demo questions are each chip\'s first 10 in id order', pack.chips.neet12.every((c) => JSON.stringify(P.openPool(pack, s, 'neet12', c).map((q) => q.i)) === JSON.stringify(pack.chipPools.neet12[c].slice(0, 10).map((q) => q.i))));
  check('Full NEET demo too (its previous tier is NEET 12, 0 right)', Object.values(chipsOf('neet')).every((c) => c === 10));
  const right = (k) => { for (const q of pack.pools.neet11.slice(0, k)) S.markRight(s, 'neet11', q.i); U.update(pack.levels, s); };
  right(9);
  check('9 right in NEET 11: still 10 per chip', Object.values(chipsOf('neet12')).every((c) => c === 10));
  right(10);
  check('10 right: 20 per chip', Object.values(chipsOf('neet12')).every((c) => c === 20) && s.doneN.neet11 === 10);
  right(57);
  check('57 right: 60 per chip', Object.values(chipsOf('neet12')).every((c) => c === 60));
  for (const q of pack.pools.neet11.slice(0, 5)) S.markRight(s, 'neet11', q.i);
  check('the same question right again does not count twice', s.doneN.neet11 === 57);
  right(100);
  check('100 right (min(100, 2,004)): NEET 12 fully open', P.stateOf(pack, s, 'neet12').full && P.openPool(pack, s, 'neet12').length === 2271 && s.unlock.full.neet12 === 1);
  check('Full NEET still demo (it needs 100 right in NEET 12)', Object.values(chipsOf('neet')).every((c) => c === 10));
  const chemFirst = P.openPool(pack, s, 'neet', 'Chemistry')[0].i;
  check('a chip filter shows that chip only', P.openPool(pack, s, 'neet', 'Botany').every((q) => q.s === 'Botany') && chemFirst === pack.chipPools.neet.Chemistry[0].i);
  // counts never lowered
  const t = S.blank(); S.pickStart(t, 0, pack.levels);
  for (const q of pack.pools.neet11.slice(0, 35)) S.markRight(t, 'neet11', q.i);
  U.update(pack.levels, t);
  const before = P.chipOpenCounts(pack, t, 'neet12');
  t.doneN.neet11 = 0; t.done.neet11 = ''; U.update(pack.levels, t);
  check('counts never lowered: 40 open stays 40 when the right answers read lower', JSON.stringify(P.chipOpenCounts(pack, t, 'neet12')) === JSON.stringify(before) && t.unlock.open.neet12 === 40, JSON.stringify(before));
  // ?unlock
  const fresh = S.blank();
  check('?unlock: every tier and chip fully open, even for a new player', ['neet11', 'neet12', 'neet'].every((k) => P.openPool(pack, fresh, k, '', true).length === n[k]));
  // a real deck on the real pool
  const d = P.deck(P.openPool(pack, s, 'neet12', 'Zoology'), 'real', (i) => S.isDone(s, 'neet12', i));
  const seq = Array.from({ length: 300 }, () => d.next().i);
  check('real pool (NEET 12 Zoology): no repeat within 10 in 300 draws', seq.every((x, k) => !seq.slice(Math.max(0, k - 10), k).includes(x)));
}

for (const x of skipped) console.log(`SKIP ${x}`);
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
