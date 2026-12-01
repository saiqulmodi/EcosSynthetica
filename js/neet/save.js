// js/neet/save.js - NEET practice progress, one save per profile under ecos-neet-v1:<profile id> (release 3d).
// It reads and writes no other key: the profile list is handed in by the caller, and the storage object too
// (localStorage in the game, a stand-in in tests). Nothing here runs until a page imports it (none does in 3d-2).
//
// Fields: v, quarter, start (index in the tier list; -1 = not picked yet), unlock (js/hub/unlock.js format, only goes up),
// done {tier: base64 bitmap, bit n = question id n}, doneN {tier: distinct right answers}, tried {tier: answers given},
// chip {tier: last chip picked}, mig ('existing' | 'new'), migAt.
// Two tabs (the groups of FAILSPAN's mergeSave): done = bitwise OR, doneN and tried = the higher, start = the first pick
// wins, unlock = union of full and half and the higher open count (NEET has no lock, so the union is always safe).
import '../hub/unlock.js';

const U = globalThis.BWUnlock;
export const PREFIX = 'ecos-neet-v1:';
export const keyFor = (id) => PREFIX + id;

export const blank = (quarter = 'q1') => ({ v: 1, quarter, start: -1, unlock: { v: 1, full: {}, open: {}, half: {} },
  done: {}, doneN: {}, tried: {}, chip: {}, mig: '', migAt: '' });

// ---------- id bitmaps ----------
export function bytes(b64) { try { return Uint8Array.from(atob(b64 || ''), (c) => c.charCodeAt(0)); } catch (e) { return new Uint8Array(0); } }
export function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode.apply(null, u8.subarray(i, i + 4096)); return btoa(s); }
export function count(u8) { let n = 0; for (const x0 of u8) for (let x = x0; x; x &= x - 1) n++; return n; }
export function isDone(s, tier, id) { const b = bytes(s.done[tier]); return !!(b[id >> 3] & (1 << (id & 7))); }

// a right answer: sets the id's bit; returns true when it is new (doneN then goes up by one)
export function markRight(s, tier, id) {
  const old = bytes(s.done[tier]);
  if (old[id >> 3] & (1 << (id & 7))) return false;
  const b = new Uint8Array(Math.max(old.length, (id >> 3) + 1));
  b.set(old);
  b[id >> 3] |= 1 << (id & 7);
  s.done[tier] = b64(b);
  s.doneN[tier] = Math.max((s.doneN[tier] || 0) + 1, count(b));
  return true;
}
export function markTried(s, tier) { s.tried[tier] = (s.tried[tier] || 0) + 1; }

// ---------- the starting tier ----------
// The first pick only. The picked tier and every tier below it are written into unlock.full, so a later merge with a
// tab that picked another start can never take them away (no permanent lock below the start).
export function pickStart(s, k, levels) {
  if (s.start >= 0) return false;
  s.start = k;
  levels.forEach((L, j) => { if (j <= k) s.unlock.full[L.l] = 1; });
  U.update(levels, s);
  return true;
}

// ---------- two tabs ----------
const num = (v) => +v || 0;
const obj = (v) => (v && typeof v === 'object' ? v : {});
const keys = (a, b) => [...new Set(Object.keys(obj(a)).concat(Object.keys(obj(b))))];
const higher = (a, b) => { const o = {}; for (const k of keys(a, b)) o[k] = Math.max(num(obj(a)[k]), num(obj(b)[k])); return o; };

// takes the stored save into this tab's (mine); never lowers anything stored or held
export function mergeSave(mine, stored) {
  if (!stored) return mine;
  if (stored.start >= 0 && stored.start !== mine.start) mine.start = stored.start;          // the first pick wins
  const done = {}, doneN = higher(stored.doneN, mine.doneN);
  for (const k of keys(stored.done, mine.done)) {
    const a = bytes(obj(stored.done)[k]), b = bytes(obj(mine.done)[k]), o = new Uint8Array(Math.max(a.length, b.length));
    for (let i = 0; i < o.length; i++) o[i] = (a[i] || 0) | (b[i] || 0);
    done[k] = b64(o); doneN[k] = Math.max(doneN[k] || 0, count(o));
  }
  mine.done = done; mine.doneN = doneN;
  mine.tried = higher(stored.tried, mine.tried);
  const su = obj(stored.unlock), mu = obj(mine.unlock);
  mine.unlock = { v: mu.v || su.v || 1, full: Object.assign({}, su.full, mu.full), half: Object.assign({}, su.half, mu.half), open: higher(su.open, mu.open) };
  mine.chip = Object.assign({}, obj(stored.chip), obj(mine.chip));                         // this tab's pick
  if (stored.mig) { mine.mig = stored.mig; mine.migAt = stored.migAt || ''; }              // how it began, as first saved
  return mine;
}

// ---------- storage ----------
export function read(storage, id) {
  try { const s = JSON.parse(storage.getItem(keyFor(id)) || 'null'); return s && typeof s === 'object' ? Object.assign(blank(s.quarter), s) : null; } catch (e) { return null; }
}
// merges the stored save in, applies the unlock rules, writes. unlockAll (?unlock): writes nothing.
export function write(storage, id, mine, levels, { unlockAll = false } = {}) {
  if (unlockAll) return mine;
  mergeSave(mine, read(storage, id));
  if (levels) U.update(levels, mine);
  try { storage.setItem(keyFor(id), JSON.stringify(mine)); } catch (e) { /* storage blocked: lasts this visit */ }
  return mine;
}

// ---------- migration ----------
// Every profile that already exists when the NEET code first runs (before the path screen makes a new one) gets all
// tiers fully open; profiles made later get a 'new' save (the demo) when the path screen first shows them.
export function existingSave(levels, quarter = 'q1', at = new Date().toISOString()) {
  const s = blank(quarter);
  s.start = 0; s.mig = 'existing'; s.migAt = at;
  levels.forEach((L) => { s.unlock.full[L.l] = 1; });
  return s;
}
export function migrateExisting(storage, profileIds, levels, opts = {}) {
  const made = [];
  for (const id of profileIds) {
    if (read(storage, id)) continue;
    write(storage, id, existingSave(levels, opts.quarter, opts.at), levels, opts);
    made.push(id);
  }
  return made;
}
export function ensureNew(storage, id, levels, opts = {}) {
  const s = read(storage, id);
  if (s) return s;
  const n = blank(opts.quarter);
  n.mig = 'new'; n.migAt = opts.at || new Date().toISOString();
  return write(storage, id, n, levels, opts);
}
