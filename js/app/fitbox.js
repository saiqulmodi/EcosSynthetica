// fitbox.js - no scrolling inside a panel (Stratos #30 / #40, 25-Dec-2026).
// A panel a little too tall for the screen is drawn smaller. A reading panel that is much taller (creature card, Lab,
// Codex) is shown as short pages with ‹ 1 / 3 ›; its action buttons stay on every page. A question always
// stays on one page with all its answers.
// The Desk is fitted by fit.js (main.js): its charts and long tables did not fit here.
const BOXES = '#exPanel, #sheetBody, #shellModal .scroll, .modal .scroll:not(#deskBody)';
const ANSWERS = '.qopts, .ex-opts, .academic-opt-list, .ex-cards, form';
const PIN = '.sheet-actions, .synth-row, .academic-footer-actions, #labSlots, #labFeedback, .tabs, .fit-bar';
const HEAD = 'h1, h2, h3, h4, .eyebrow';
const WHOLE = 'p, button, svg, table, canvas, select, .prof-head';
const SMALL = 0.8;     // a reading panel is shrunk this far, then it gets pages
const PAGE_ZOOM = 0.88;
const SMALLEST = 0.6;  // a question is shrunk this far; anything longer keeps its own scroll

const memo = new WeakMap();
const tall = (box) => box.scrollHeight > box.clientHeight + 1;
const text = (box, sel) => [...box.querySelectorAll(sel)].map((e) => e.textContent).join('|');
const state = (box) => `${box.textContent}|${box.querySelectorAll('[hidden]').length}|${innerWidth}x${innerHeight}`;

function shrink(box, min) {
  let z = 1;
  while (z > min && tall(box)) { z = Math.round((z - 0.04) * 100) / 100; box.style.zoom = z; }
  return !tall(box);
}

// the pieces that can go on separate pages; a heading stays with what it introduces
function pieces(el, room) {
  const out = [];
  let head = [];
  for (const c of el.children) {
    if (!c.offsetHeight || c.matches(PIN)) continue;
    if (c.matches(HEAD)) { head.push(c); continue; }
    const inner = !c.matches(WHOLE) && c.children.length > 1 && c.offsetHeight > room * 0.45 ? pieces(c, room) : [];
    const own = inner.length > 1 ? inner : [[c]];
    own[0].unshift(...head);
    head = [];
    out.push(...own);
  }
  if (head.length) out.push(head);
  return out;
}

function show(box, pages, n) {
  const all = pages.flat(2);
  all.forEach((e) => e.classList.add('fit-off'));
  pages[n].flat().forEach((e) => e.classList.remove('fit-off'));
  // a frame with nothing left inside is hidden too
  const frames = new Set();
  all.forEach((e) => { for (let a = e.parentElement; a && a !== box; a = a.parentElement) frames.add(a); });
  frames.forEach((a) => a.classList.toggle('fit-off', !all.some((e) => a.contains(e) && !e.classList.contains('fit-off')) && !a.querySelector(PIN)));
}

function paginate(box, m) {
  const bar = document.createElement('div');
  bar.className = 'fit-bar';
  bar.innerHTML = '<button class="btn" data-by="-1" aria-label="previous page">‹</button><span></span><button class="btn" data-by="1" aria-label="next page">›</button>';
  box.appendChild(bar);
  box.style.zoom = PAGE_ZOOM;
  const list = pieces(box, box.clientHeight);
  if (list.length < 2) { bar.remove(); box.style.zoom = ''; return false; }
  const pages = [[]];
  for (const piece of list) {
    const last = pages[pages.length - 1];
    last.push(piece);
    show(box, [...pages, list.filter((x) => !pages.flat().includes(x))], pages.length - 1);
    if (last.length > 1 && tall(box)) { last.pop(); pages.push([piece]); }
  }
  const title = text(box, 'h2, .prof-head, .tab.on');
  if (title !== m.title) { m.title = title; m.page = 0; }
  const n = (m.page = Math.min(m.page, pages.length - 1));
  show(box, pages, n);
  bar.querySelector('span').textContent = `${n + 1} / ${pages.length}`;
  bar.querySelectorAll('button').forEach((b) => {
    const to = n + Number(b.dataset.by);
    b.disabled = to < 0 || to >= pages.length;
    b.onclick = () => { m.page = to; m.seen = ''; fitAll(); };
  });
  box.scrollTop = 0;
  for (let z = PAGE_ZOOM; z > 0.7 && tall(box); z -= 0.04) box.style.zoom = z;
  return !tall(box);
}

function fit(box) {
  if (!box.offsetHeight) return;
  const m = memo.get(box) || { page: 0, title: '', seen: '' };
  memo.set(box, m);
  if (m.seen === state(box)) return;
  box.style.zoom = '';
  box.querySelectorAll('.fit-bar').forEach((e) => e.remove());
  box.querySelectorAll('.fit-off').forEach((e) => e.classList.remove('fit-off'));
  const asks = [...box.querySelectorAll(ANSWERS)].some((e) => e.offsetHeight) || box.id === 'exPanel';
  if (tall(box) && !shrink(box, asks ? SMALLEST : SMALL)) {
    box.style.zoom = '';
    if (!asks) paginate(box, m);
  }
  m.seen = state(box);
}

const watch = { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] };
let observer = null;
let asked = false;
function fitAll() {
  if (asked) return;
  asked = true;
  requestAnimationFrame(() => {
    asked = false;
    observer.disconnect();
    try { document.querySelectorAll(BOXES).forEach(fit); } finally { observer.observe(document.body, watch); }
  });
}

export function startFit() {
  observer = new MutationObserver(fitAll);
  observer.observe(document.body, watch);
  window.addEventListener('resize', fitAll);
  fitAll();
}
