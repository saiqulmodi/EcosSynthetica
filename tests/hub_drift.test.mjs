// js/hub/neet-loader.js and js/hub/unlock.js must stay byte-identical copies of NCERT_QA_Hub's js/neet-loader.js and
// js/unlock.js (release 3d-2, copied from hub commit a2f6bf1, hub version headers kept). With the hub folder next to this
// one (..\NCERT_QA_Hub), their sha256 is compared with the hub's files; without it, with the values written below.
// Run: node tests/hub_drift.test.mjs
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HUB = path.resolve(ROOT, '..', 'NCERT_QA_Hub');
const PINNED = {   // hub commit a2f6bf1
  'neet-loader.js': '857b3b023f0c474ad30a8fba3c346f9a6071044abe81ae0d435a556c39e51a9f',
  'unlock.js': 'b8ca7c89fc7b904c90cbeb61965b3e6037d731da43e9e8eadb9a939c7b0afed5',
};
let fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) fail++; };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

const withHub = fs.existsSync(path.join(HUB, 'js', 'neet-loader.js'));
console.log(withHub ? `hub folder found: ${HUB}` : 'hub folder not next to this one: comparing with the sha256 values in this test');
for (const f of Object.keys(PINNED)) {
  const mine = path.join(ROOT, 'js', 'hub', f);
  if (!fs.existsSync(mine)) { check(`js/hub/${f} exists`, false); continue; }
  const got = sha(mine);
  if (withHub) {
    const want = sha(path.join(HUB, 'js', f));
    check(`js/hub/${f} is byte-identical to the hub's js/${f}`, got === want, `${got.slice(0, 12)} vs ${want.slice(0, 12)}`);
    if (want !== PINNED[f]) console.log(`note: the hub's js/${f} is no longer the pinned copy (${want.slice(0, 12)}); recopy and update PINNED together`);
  } else {
    check(`js/hub/${f} has the pinned sha256`, got === PINNED[f], got.slice(0, 12));
  }
  const text = fs.readFileSync(mine, 'utf8');
  check(`js/hub/${f} has LF line ends only (as the hub stores it)`, !text.includes('\r'));
}
check('js/hub/unlock.js keeps the hub version header', fs.readFileSync(path.join(ROOT, 'js', 'hub', 'unlock.js'), 'utf8').startsWith('/* HUB COPY v1 of FAILSPAN js/unlock.js'));

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
