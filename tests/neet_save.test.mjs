// js/neet/save.js: the ecos-neet-v1:<profile id> save. Needs no hub folder (tier sizes as in the hub catalog).
// - the id bitmap (done), doneN and tried; the first start wins and opens every tier up to it;
// - two tabs never lower progress (bitwise OR, the higher counts, unlock as a union, the first start);
// - migration of both profiles of tests/returning-player-v9.json (made from the live v9 game): all three tiers fully
//   open, every existing key byte-identical, and only ecos-neet-v1:<id> keys added; running it again changes nothing;
// - a new profile gets the demo; ?unlock writes nothing; nothing but ecos-neet-v1:<id> is ever written.
// Run: node tests/neet_save.test.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as S from '../js/neet/save.js';
import { SETTINGS } from '../js/neet/pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const U = globalThis.BWUnlock, L = globalThis.NeetLoader;
let fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) fail++; };
const LV = [{ l: 'neet11', name: 'NEET 11', n: 2004 }, { l: 'neet12', name: 'NEET 12', n: 2271 }, { l: 'neet', name: 'Full NEET', n: 4275 }];
const st = (s, k) => L.state(U, LV, s, k, SETTINGS);
const clone = (x) => JSON.parse(JSON.stringify(x));

// localStorage stand-in that records every write
function store(init = {}) {
  const m = new Map(Object.entries(init)), writes = [];
  return { writes, map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { writes.push(k); m.set(k, String(v)); }, removeItem: (k) => { writes.push('-' + k); m.delete(k); } };
}

// ---------- bitmap ----------
{
  const s = S.blank();
  check('a new save: v 1, quarter q1, no start, nothing done', s.v === 1 && s.quarter === 'q1' && s.start === -1 && !Object.keys(s.done).length);
  check('right answer by id: new the first time only', S.markRight(s, 'neet11', 29096) && !S.markRight(s, 'neet11', 29096) && S.markRight(s, 'neet11', 6168));
  check('bits by question id, base64', S.isDone(s, 'neet11', 29096) && S.isDone(s, 'neet11', 6168) && !S.isDone(s, 'neet11', 6170) && typeof s.done.neet11 === 'string'
    && S.bytes(s.done.neet11).length === (29096 >> 3) + 1, `${s.done.neet11.length} chars`);
  check('doneN counts distinct right answers', s.doneN.neet11 === 2 && S.count(S.bytes(s.done.neet11)) === 2);
  S.markTried(s, 'neet11'); S.markTried(s, 'neet11');
  check('tried counts answers given', s.tried.neet11 === 2);
}
// ---------- start ----------
{
  const s = S.blank();
  check('before a start is picked: every tier shows the 10-question demo', [0, 1, 2].every((k) => st(s, k).count === 10 && !st(s, k).full));
  S.pickStart(s, 1, LV);
  check('start NEET 12: NEET 11 and NEET 12 fully open (no lock below), Full NEET demo', st(s, 0).full && st(s, 1).full && st(s, 2).count === 10
    && s.unlock.full.neet11 === 1 && s.unlock.full.neet12 === 1);
  check('the start is picked once only', S.pickStart(s, 2, LV) === false && s.start === 1);
}
// ---------- two tabs ----------
{
  const sto = store();
  const A = S.blank(), B = S.blank();
  S.pickStart(B, 0, LV); S.markRight(B, 'neet11', 7001); S.markRight(B, 'neet11', 7003); S.markTried(B, 'neet11');
  S.write(sto, 'p1', B, LV);                                             // tab B picks first and saves
  S.pickStart(A, 1, LV); for (const i of [7003, 8000, 8001]) S.markRight(A, 'neet11', i); S.markTried(A, 'neet11'); S.markTried(A, 'neet11'); S.markTried(A, 'neet11');
  A.chip.neet11 = 'Botany';
  S.write(sto, 'p1', A, LV);                                             // tab A picked later, then saves
  const got = S.read(sto, 'p1');
  check('two tabs: the first start wins', got.start === 0);
  check('two tabs: right answers are the union (bitwise OR)', [7001, 7003, 8000, 8001].every((i) => S.isDone(got, 'neet11', i)) && got.doneN.neet11 === 4);
  check('two tabs: tried is the higher', got.tried.neet11 === 3);
  check('two tabs: what the later tab had open stays open (unlock is a union)', got.unlock.full.neet12 === 1 && st(got, 1).full);
  check('two tabs: this tab\'s chip pick is kept', got.chip.neet11 === 'Botany');
  // a stale tab (read before all that) writes: nothing goes down
  const stale = S.blank(); stale.start = 0; stale.unlock.full.neet11 = 1; S.markRight(stale, 'neet11', 9999);
  S.write(sto, 'p1', stale, LV);
  const after = S.read(sto, 'p1');
  check('a stale tab never lowers progress', [7001, 7003, 8000, 8001, 9999].every((i) => S.isDone(after, 'neet11', i)) && after.doneN.neet11 === 5
    && after.tried.neet11 === 3 && after.unlock.full.neet12 === 1 && after.start === 0);
  // open counts: the higher
  const x = S.blank(), y = S.blank(); x.unlock.open.neet = 30; y.unlock.open.neet = 20; y.doneN.neet12 = 5; x.doneN.neet12 = 9;
  S.mergeSave(y, x);
  check('merge: the higher open count and the higher doneN', y.unlock.open.neet === 30 && y.doneN.neet12 === 9);
}
// ---------- migration of the live v9 returning players ----------
{
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'returning-player-v9.json'), 'utf8'));
  const before = clone(fx.keys), sto = store(fx.keys);
  const ids = JSON.parse(fx.keys['ecos-profiles-v2']).list.map((p) => p.id);
  const made = S.migrateExisting(sto, ids, LV, { at: '2026-12-02T00:00:00.000Z' });
  check('migration: both profiles of the fixture get a NEET save', made.length === 2 && JSON.stringify(made) === JSON.stringify(ids));
  check('migration: only ecos-neet-v1:<id> keys are written', sto.writes.length === 2 && sto.writes.every((k) => ids.some((id) => k === S.keyFor(id))), sto.writes.join(', '));
  check('migration: every existing key is byte-identical (the three save keys, the Q/A Bank card and the rest)',
    Object.entries(before).every(([k, v]) => sto.getItem(k) === v) && [...sto.map.keys()].length === Object.keys(before).length + 2);
  for (const id of ids) {
    const s = S.read(sto, id);
    check(`migration: profile ${ids.indexOf(id) + 1} has all three tiers fully open (mig 'existing')`, s.mig === 'existing' && [0, 1, 2].every((k) => st(s, k).full)
      && LV.every((x) => s.unlock.full[x.l] === 1));
  }
  const again = S.migrateExisting(sto, ids, LV);
  check('migration run again: nothing written, nothing changed', again.length === 0 && sto.writes.length === 2);
  // a profile made after that (the path screen's new player) gets the demo
  const n = S.ensureNew(sto, 'newkid', LV, { at: '2026-12-02T00:00:00.000Z' });
  check('a new profile: mig \'new\', no start, every tier on the 10-question demo', n.mig === 'new' && n.start === -1 && [0, 1, 2].every((k) => st(n, k).count === 10 && !st(n, k).full));
  check('a new profile: only ecos-neet-v1:newkid is added', sto.writes.length === 3 && sto.writes[2] === 'ecos-neet-v1:newkid');
  check('a new profile is not turned into an existing one by a later migration run', S.migrateExisting(sto, [...ids, 'newkid'], LV).length === 0 && S.read(sto, 'newkid').mig === 'new');
}
// ---------- ?unlock writes nothing ----------
{
  const sto = store({ 'ecos-profiles-v2': '{"active":"a","list":[{"id":"a"}]}' });
  const s = S.blank(); S.pickStart(s, 0, LV); S.markRight(s, 'neet11', 7001);
  S.write(sto, 'a', s, LV, { unlockAll: true });
  S.migrateExisting(sto, ['a'], LV, { unlockAll: true });
  S.ensureNew(sto, 'b', LV, { unlockAll: true });
  check('?unlock: nothing is written to storage', sto.writes.length === 0 && sto.map.size === 1);
}
// ---------- source check: no other key ----------
{
  // the code without its comments (a comment may say "localStorage in the game")
  const code = ['save.js', 'pack.js'].map((f) => fs.readFileSync(path.join(ROOT, 'js', 'neet', f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')).join('\n');
  const hits = code.match(/localStorage|sessionStorage|ecos-(?!neet-v1:)[a-z][\w-]*/g) || [];
  check('pack.js and save.js code never names localStorage or another key', hits.length === 0, hits.join(', '));
}

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
