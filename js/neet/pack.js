// js/neet/pack.js - the NEET practice pools (release 3d), built with the hub's own code: js/hub/neet-loader.js and
// js/hub/unlock.js are byte-identical copies of NCERT_QA_Hub's (tests/hub_drift.test.mjs). Nothing here runs until a
// page imports it (none does in 3d-2), and it touches no storage.
//
// - The quarter is pinned (q1); the files come from the hub's Pages address, same origin as the game.
// - The exclusion list is STRICT: if it is missing or not the pinned quarter's, loading fails (the page then shows the
//   offline panel with Retry). The hub loader's own loadExcluded() would answer "nothing excluded" and bring archived
//   questions back, so it is not used.
// - The open count applies within each chip (owner decision 6): a tier in demo opens the first 10 of EVERY chip, in id order.
// - spread() and the deck are FAILSPAN's: random order, questions not yet answered right first, nothing shown again (or a
//   look-alike) within 10; a pool of 10 or fewer only avoids the one just shown.
// - ?unlock opens everything (and js/neet/save.js writes nothing then).
import '../hub/unlock.js';
import '../hub/neet-loader.js';

const U = globalThis.BWUnlock, L = globalThis.NeetLoader;
export const QUARTER = 'q1';
export const SETTINGS = { permanentLock: false };
export const hubBase = (loc = globalThis.location) => new URL('../NCERT_QA_Hub/', loc).href;
export const unlockAll = (search = (globalThis.location || {}).search || '') => new URLSearchParams(search).has('unlock');

// fetch that fails on anything but a good answer (an uncached file offline is a 503 from sw.js)
export async function fetchStrict(url) {
  const r = await fetch(url, { cache: 'reload' });
  if (!r.ok) throw new Error(`neet: ${url} HTTP ${r.status}`);
  return r.json();
}

// the exclusion list as a Set; an error when missing or for another quarter
export function strictExcluded(json, quarter = QUARTER) {
  if (!json || json.quarter !== quarter || !Array.isArray(json.ids) || !json.ids.every(Number.isInteger))
    throw new Error(`neet: exclusion list for ${quarter} missing or invalid`);
  return new Set(json.ids);
}

// the files of the pack, relative to the hub address
export function packFiles(cfg, quarter = QUARTER) {
  const banks = [...new Set(cfg.tiers.filter((t) => !t.hidden).flatMap((t) => t.files))];
  return { config: 'games/ecossynthetica.json', chipMap: cfg.chipMap, excluded: `mappings/neet-excluded-${quarter}.json`,
    banks: banks.map((f) => cfg.bankPath.replace('{quarter}', quarter).replace('{file}', f)), bankNames: banks };
}

// everything from data already fetched: {tiers, levels, pools, chips, chipPools, quarter}
export function build(cfg, filesData, chipMap, excludedJson, quarter = QUARTER) {
  const ex = strictExcluded(excludedJson, quarter);
  const all = L.buildAll(cfg, filesData, chipMap, ex);
  const chips = {}, chipPools = {};
  for (const t of all.tiers) {
    chips[t.key] = t.chips.slice();
    chipPools[t.key] = Object.fromEntries(t.chips.map((c) => [c, all.pools[t.key].filter((q) => q.s === c)]));   // id order kept
  }
  return Object.assign(all, { quarter, chips, chipPools });
}

export async function load(base = hubBase(), fetchJson = fetchStrict, quarter = QUARTER) {
  const cfg = await fetchJson(base + 'games/ecossynthetica.json');
  const f = packFiles(cfg, quarter);
  const [chipMap, excluded, ...banks] = await Promise.all([f.chipMap, f.excluded, ...f.banks].map((p) => fetchJson(base + p)));
  return build(cfg, Object.fromEntries(f.bankNames.map((n, i) => [n, banks[i]])), chipMap, excluded, quarter);
}

// ---------- what is open ----------
export const tierIndex = (pack, key) => pack.levels.findIndex((x) => x.l === key);
export function stateOf(pack, save, key, all = false) {
  const k = tierIndex(pack, key), n = pack.levels[k].n;
  if (all) return { full: true, count: n, half: false, locked: false };
  return L.state(U, pack.levels, save, k, SETTINGS);
}
// the open questions of one chip (or of every chip when chip is empty), in id order
export function openPool(pack, save, key, chip = '', all = false) {
  const st = stateOf(pack, save, key, all);
  const list = (chip ? [chip] : pack.chips[key]).flatMap((c) => U.pool(pack.chipPools[key][c] || [], st));
  return chip ? list : list.sort((a, b) => a.i - b.i);
}
export function chipOpenCounts(pack, save, key, all = false) {
  return Object.fromEntries(pack.chips[key].map((c) => [c, openPool(pack, save, key, c, all).length]));
}
// the starting tier suggested by the profile's class: 11 or lower -> NEET 11, 12 -> NEET 12, college -> Full NEET
export const suggestStart = (cls) => (cls > 12 ? 2 : cls === 12 ? 1 : 0);

// ---------- order: FAILSPAN js/game.js spread() ----------
// random order; nothing may look like any of the last 10 shown. before = the questions just shown (oldest first),
// so a rebuilt deck does not bring them straight back; when no candidate is free, the one seen longest ago goes first
export function spread(items, before = []) {
  const rest = items.slice();
  for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
  // look-alike = same first five words, or half of the words shared (numbers ignored), as in BridgeWorks
  const sig = (q) => { const w = q.q.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    return { head: w.slice(0, 5).join(' '), set: new Set(w) }; };
  const alike = (a, b) => {
    if (a.head && a.head === b.head) return true;
    if (Math.min(a.set.size, b.set.size) < 0.5 * Math.max(a.set.size, b.set.size)) return false;   // can't share half
    let both = 0; a.set.forEach((x) => { if (b.set.has(x)) both++; });
    const any = a.set.size + b.set.size - both;
    return any > 0 && both / any >= 0.5;
  };
  const sigs = new Map(rest.map((q) => [q, sig(q)]));
  const out = [], recent = before.slice(-10).map((q) => ({ q, s: sigs.get(q) || sig(q) }));
  while (rest.length) {
    let k = -1, best = 0, bestAt = Infinity;
    for (let j = 0; j < Math.min(300, rest.length) && k < 0; j++) {
      // at = how recently it, or something like it, was shown (higher = later); the same question counts worse than any look-alike
      const s = sigs.get(rest[j]); let at = -1;
      for (let r = recent.length - 1; r >= 0; r--) if (recent[r].q === rest[j]) { at = 100 + r; break; } else if (at < 0 && alike(s, recent[r].s)) at = r;
      const h = out.length < 10 ? before.indexOf(rest[j]) : -1; if (h >= 0) at = 200 + h;   // just shown: not again in the next 10
      if (at < 0) k = j; else if (at < bestAt) { bestAt = at; best = j; }
    }
    if (k < 0) k = best;
    const q = rest.splice(k, 1)[0]; out.push(q); recent.push({ q, s: sigs.get(q) }); if (recent.length > 10) recent.shift();
  }
  return out;
}

// the last 10 questions shown per tier (this tab only, never saved; survives leaving and re-entering a tier)
const RECENT = {};
export const recentOf = (key) => RECENT[key] || (RECENT[key] = []);

// a deck over the open pool: not-yet-right first; rebuilt from the pool when used up; a card among the last 10 shown is
// passed over for the next free one (so a few not-yet-right questions shown just now are not shown straight again)
export function deck(pool, key, isDone) {
  const seen = recentOf(key);
  const build = () => {
    const last = seen.slice(pool.length > 10 ? -10 : -1);
    const first = spread(pool.filter((q) => !isDone(q.i)), last);
    return first.concat(spread(pool.filter((q) => isDone(q.i)), last.concat(first).slice(-10)));
  };
  let cards = build(), at = 0;
  // the next card that is not among the last 10 shown (pool of 10 or fewer: not the last one); -1 when none is left
  const free = () => { const last = seen.slice(pool.length > 10 ? -10 : -1); for (let j = at; j < cards.length; j++) if (!last.includes(cards[j])) return j; return -1; };
  return {
    next() {
      if (!pool.length) return null;
      let j = free();
      if (j < 0) { cards = build(); at = 0; j = free(); }
      if (j < 0) j = at;                                   // a pool of one
      [cards[at], cards[j]] = [cards[j], cards[at]];
      const q = cards[at++];
      if (seen[seen.length - 1] !== q) { seen.push(q); if (seen.length > 10) seen.shift(); }
      return q;
    },
  };
}
