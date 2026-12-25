// main.js - boots the path screen; each tier is loaded only when it is chosen.
import { Shell } from './app/Shell.js';
import { saveKeyFor } from './app/Profile.js';
import { addShareButtons } from './teacher/share.js';
import { addServerButton, llm } from './app/Connect.js';
import { addDaily } from './app/daily.js';
import { track } from './app/hooks.js';
import { watchPerformance } from './app/perf.js';
import { addStrings } from './app/strings.js';
import { Backdrop3D } from './app/Backdrop3D.js';
import { autoFit } from './app/fit.js';

addStrings({
  en: { 'hk.second': 'Second chance: keep going here' },
  hi: { 'hk.second': 'दूसरा मौका: यहीं से जारी रखें' },
  bn: { 'hk.second': 'দ্বিতীয় সুযোগ: এখান থেকেই চালিয়ে যাও' },
});

const $ = (id) => document.getElementById(id);

// Eco Scientist: the original game (4 forms, Lab, Codex, evolve quiz).
async function startScientist(profile) {
  const [{ Game, setSaveKey }, { UI }, { Sound }, { loadBank }] = await Promise.all([
    import('./GameLoop.js'), import('./UI.js'), import('./Sound.js'), import('./Quiz.js'),
  ]);
  setSaveKey(saveKeyFor(profile));
  const sound = new Sound();
  const ui = new UI(sound);
  try {
    const game = new Game($('stage'), ui, sound);
    ui.bind(game);
    window.ecos = game; // handy for testing from the browser console
    watchPerformance(game.renderer);
    track('level_start', { tier: 'scientist', form: game.tier });
    const evolve = game.evolve.bind(game);
    game.evolve = () => { const from = game.tier; evolve(); if (game.tier !== from) { track('level_complete', { tier: 'scientist', form: from, level: 21 + from }); /* level 21+ = Stratos Coins once per form */ track('level_start', { tier: 'scientist', form: game.tier }); } };
    window.ecosUI = ui;
    loadBank(game.tier);
    for (const fn of scientistAddOns) await fn(game, ui, profile);
    autoFit($('desk'), { box: (r) => r.querySelector('#deskBody') });   // Stratos #40: no scrolling inside the Desk
  } catch (err) {
    console.error(err);
    $('fatal').hidden = false;
  }
}

// Later modules add to the Scientist game (dashboard, journal, experiments, tutor).
export const scientistAddOns = [];
scientistAddOns.push((game, ui, profile) => import('./tiers/scientist/AddOns.js').then((m) => m.mount(game, ui, profile)));

const tiers = {
  explorer: { available: true, start: (p) => import('./tiers/explorer/ExplorerGame.js').then((m) => m.start(p)) },
  scientist: { available: true, start: startScientist },
  professional: { available: true, total: 11, start: (p) => import('./tiers/professional/ProfessionalGame.js').then((m) => m.start(p)) },
};

const shell = new Shell(tiers);
// Stratos #40 / #30: no panel scrolls on any screen; too-tall content shrinks a little, or shows as pages ‹ 1 / 2 ›.
autoFit(shell.modal, { box: (r) => r.querySelector('.scroll') || r.querySelector('.panel') });
for (const id of ['lab', 'codex', 'quiz', 'dialog', 'academicModal']) autoFit($(id), { box: (r) => r.querySelector('.scroll') });
autoFit($('sheet'), { box: (r) => r.querySelector('#sheetBody') });
autoFit($('start'));   // Eco Scientist start screen
// The living 3D world behind the path screen; it stops while a tier is being played
const backdrop = new Backdrop3D();
const showShell = shell.show.bind(shell), hideShell = shell.hide.bind(shell);
shell.show = () => { showShell(); backdrop.start(); document.body.classList.toggle('has-3d', !!backdrop.renderer); document.body.classList.add('on-paths'); };
shell.hide = () => { hideShell(); backdrop.stop(); document.body.classList.remove('has-3d', 'on-paths'); };
addShareButtons(shell);
// Stratos rule (kids section): nothing about the child leaves the device, so the optional school server / live AI
// tutor is offered only when the game is opened on its own, never inside stratos.games.
const onStratos = window.self !== window.top || /stratos/i.test(location.hostname);
if (!onStratos) addServerButton(shell);
// Inside stratos.games the old corner "Q/A Bank / Quit Game" buttons are not shown: they covered each path's own
// top bar, and every path already has its own way back. The Q/A Bank stays in the path screen's bottom row.
if (onStratos) document.body.classList.add('on-stratos');
addDaily(shell);
// The Q/A Bank sits with the other extras at the bottom of the path screen (not over the language buttons).
shell.addFooter((foot) => foot.insertAdjacentHTML('beforeend', '<a class="btn" href="qa-bank.html" target="_blank" rel="noopener">📚 Q/A Bank</a>'));
window.ecosApp = { shell, tiers, scientistAddOns, llm };
shell.show();

// Offline play: cache what has been opened (only on http/https pages).
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
