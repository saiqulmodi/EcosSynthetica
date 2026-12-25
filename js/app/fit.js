// fit.js - Stratos #40 / #30: no panel ever scrolls, on any screen.
// autoFit(root, opts) watches a panel. When its content is taller (or wider) than the panel can be, the content is
// shrunk just enough to fit, never below MIN. If it still does not fit, the content is shown as pages with a
// small ‹ 1 / 3 › bar, and every page fits. An actions row at the end (Next, Close, ...) stays on every page.
// Plain ES2017 on purpose: old phone browsers must be able to load it.

const MIN = 0.72;          // smallest shrink before pages are used (text stays readable)
const FLOOR = 0.3;         // a single piece that is still too tall on its own page is shrunk down to this
const PIN = /(^|\s)(ex-actions|sheet-actions|academic-footer-actions|synth-row)(\s|$)/;
const LEAF = /^(BUTTON|svg|SVG|CANVAS|TABLE|IMG|P|H\d|LABEL|LEGEND|A|SELECT|INPUT|TEXTAREA|UL|OL)$/;
// a heading or question line never ends a page: it goes to the next page with what it introduces
const HEAD = (el) => /^(H\d|LEGEND)$/.test(el.tagName) || /(^|\s)(eyebrow|question|ex-q|ex-prompt|ex-band-h|daily-q)(\s|$)/.test(el.className || '');
const TOP = /\s(nav|pro-steps|tabs|desk-tabs|academic-filter-bar|rs-tabs)\s/;
const watched = [];

function addStyle() {
  if (document.getElementById('fitStyle')) return;
  const s = document.createElement('style');
  s.id = 'fitStyle';
  s.textContent = '.fit-off{display:none!important}'
    + '.fit-pager{display:flex;align-items:center;justify-content:center;gap:14px;margin:6px 0 0;padding:0;flex:none}'
    + '.fit-pager button{min-width:48px;min-height:40px;border-radius:12px;border:2px solid rgba(127,127,127,.45);background:rgba(127,127,127,.12);color:inherit;font:700 22px/1 system-ui,sans-serif;cursor:pointer;padding:0 10px}'
    + '.fit-pager button:disabled{opacity:.3;cursor:default}'
    + '.fit-pager span{font:600 14px system-ui,sans-serif;opacity:.8;min-width:44px;text-align:center}';
  document.head.appendChild(s);
}

function shown(el) {
  if (!el || !el.isConnected || !el.getClientRects().length) return false;
  for (let a = el; a && a.nodeType === 1; a = a.parentElement) if (a.hidden) return false;
  return true;
}

function kids(el) {
  const out = [];
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (!c.classList.contains('fit-pager')) out.push(c);
  return out;
}

function reset(box) {
  const pager = box.querySelector(':scope > .fit-pager');
  if (pager) pager.remove();
  const off = box.querySelectorAll('.fit-off');
  for (let i = 0; i < off.length; i++) off[i].classList.remove('fit-off');
  const ks = kids(box);
  for (let i = 0; i < ks.length; i++) if (ks[i].style.zoom) ks[i].style.zoom = '';
}

function zoomTo(box, z) {
  const ks = kids(box);
  const v = z >= 0.999 ? '' : String(Math.round(z * 1000) / 1000);
  for (let i = 0; i < ks.length; i++) if (!ks[i].classList.contains('fit-pager')) ks[i].style.zoom = v;
}

// the pieces that can go on separate pages: children, and the children of any child taller than a page
function pieces(el, room, pinned) {
  const out = [];
  const ks = kids(el);
  for (let i = 0; i < ks.length; i++) {
    const c = ks[i];
    if (c === pinned || getComputedStyle(c).display === 'none') continue;
    const h = c.getBoundingClientRect().height;
    const inner = kids(c).filter((k) => getComputedStyle(k).display !== 'none');
    if (h > room * 0.85 && inner.length && !LEAF.test(c.tagName)) out.push.apply(out, pieces(c, room, pinned));
    else out.push(c);
  }
  return out;
}

function fitNow(st) {
  const box = st.opts.box ? st.opts.box(st.root) : st.root;
  if (st.box && st.box !== box && st.box.isConnected) reset(st.box);
  st.box = box;
  if (!box || !box.isConnected) return;
  reset(box);
  if (!shown(box)) return;
  // a new screen in the same panel (its first line or its headings changed) starts on page 1
  const first = box.firstElementChild;
  let sig = first ? (first.textContent || '').slice(0, 80) : '';
  const hs = box.querySelectorAll('h1, h2, h3, h4, legend, .tab.on');
  for (let i = 0; i < hs.length && sig.length < 400; i++) if (hs[i].getClientRects().length) sig += '|' + (hs[i].textContent || '').slice(0, 40);
  if (sig !== st.sig) { st.sig = sig; st.page = 0; }
  const roomOf = () => (st.opts.room ? st.opts.room(box) : box.clientHeight);
  const room = roomOf();
  if (room <= 40) return;
  const over = () => box.scrollHeight > room + 1 || box.scrollWidth > box.clientWidth + 1;
  if (!over()) return;
  // 1) shrink just enough
  zoomTo(box, MIN);
  if (!over()) {
    let lo = MIN, hi = 1;
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; zoomTo(box, m); if (over()) hi = m; else lo = m; }
    zoomTo(box, lo);
    return;
  }
  // 2) pages at MIN size
  const ks = kids(box);
  const last = ks[ks.length - 1];
  const pinned = last && (PIN.test(last.className || '') || last.tagName === 'FOOTER') ? last : null;
  const pager = document.createElement('div');
  pager.className = 'fit-pager';
  pager.innerHTML = '<button type="button" class="fit-prev" aria-label="previous">‹</button><span></span><button type="button" class="fit-next" aria-label="next">›</button>';
  if (pinned) box.insertBefore(pager, pinned); else box.appendChild(pager);
  // step tabs / tab rows at the top stay on every page, so the player can always switch
  const units = pieces(box, room, pinned).filter((u) => !TOP.test(u.tagName === 'NAV' ? ' nav ' : ` ${u.className || ''} `));
  const pages = [];
  for (let i = 0; i < units.length; i++) units[i].classList.add('fit-off');
  let cur = [];
  for (let i = 0; i < units.length; i++) {
    units[i].classList.remove('fit-off');
    if (over() && cur.length) {
      units[i].classList.add('fit-off');
      const carry = [];
      while (cur.length > 1 && HEAD(cur[cur.length - 1])) carry.unshift(cur.pop());
      for (let k = 0; k < cur.length; k++) cur[k].classList.add('fit-off');
      pages.push(cur);
      cur = carry.concat([units[i]]);
      for (let k = 0; k < cur.length; k++) cur[k].classList.remove('fit-off');
    } else cur.push(units[i]);
  }
  if (cur.length) pages.push(cur);
  if (pages.length < 2) { pager.remove(); for (let i = 0; i < units.length; i++) units[i].classList.remove('fit-off'); }
  else {
    st.page = Math.max(0, Math.min(st.page, pages.length - 1));
    for (let i = 0; i < units.length; i++) units[i].classList.add('fit-off');
    for (let i = 0; i < pages[st.page].length; i++) pages[st.page][i].classList.remove('fit-off');
    pager.querySelector('span').textContent = `${st.page + 1} / ${pages.length}`;
    const prev = pager.querySelector('.fit-prev'), next = pager.querySelector('.fit-next');
    prev.disabled = st.page === 0;
    next.disabled = st.page === pages.length - 1;
    prev.onclick = (e) => { e.stopPropagation(); st.page--; st.schedule(); };
    next.onclick = (e) => { e.stopPropagation(); st.page++; st.schedule(); };
  }
  // 3) one piece too tall for a page on its own: shrink this page further
  if (over()) {
    let lo = FLOOR, hi = MIN;
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; zoomTo(box, m); if (over()) hi = m; else lo = m; }
    zoomTo(box, lo);
  }
}

// root: the element to watch (a modal, a panel). opts.box(root): the part that must fit (default root itself).
// opts.room(box): the height it may use (default: its own height, as limited by the page's CSS).
export function autoFit(root, opts) {
  if (!root) return null;
  addStyle();
  const st = { root, opts: opts || {}, page: 0, raf: 0, sig: null, box: null };
  const watch = () => st.mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'disabled'] });
  const run = () => {
    st.raf = 0;
    st.mo.disconnect();
    try { fitNow(st); } catch (e) { /* never break the game over layout */ }
    st.mo.takeRecords();
    watch();
  };
  st.schedule = () => { if (!st.raf) st.raf = requestAnimationFrame(run); };
  st.mo = new MutationObserver(st.schedule);
  watch();
  root.addEventListener('load', st.schedule, true);   // a picture inside finished loading
  watched.push(st);
  st.schedule();
  return st;
}

export function refitAll() { for (let i = 0; i < watched.length; i++) watched[i].schedule(); }
window.addEventListener('resize', refitAll);
window.addEventListener('orientationchange', refitAll);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(refitAll, () => {});
