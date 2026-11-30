'use strict';
/* Stavební prvky mobilního rozhraní: DOM, ikony, formátování, vysouvací panel, grafy, přepínače.
   Texty se vkládají vždy přes textContent, nikdy přes innerHTML. */

/* ---------- DOM ---------- */
const NS = 'http://www.w3.org/2000/svg';
const $ = (sel, root = document) => root.querySelector(sel);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
function s(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* bez úložiště to jede dál */ } },
};

/* ---------- ikony (čárové SVG, barva z textu) ---------- */
const ICONS = {
  run: '<circle cx="15" cy="4.5" r="2"/><path d="M12 8.5l-3 2.5 2.5 3-2 5.5M12 8.5l4 2.5 3.5-1M11.5 14l4 1.5 1 4.5M9 11l-4.5 1"/>',
  strength: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  walk: '<circle cx="13" cy="4.5" r="2"/><path d="M12 8.5l-2.5 4 3 3v5M12 8.5l3.5 3.5 2.5.5M9.5 12.5L7 15"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-8h5l3 8M10 8l3.5 8M9 8H7"/>',
  mountain: '<path d="M3 20l6.5-11 4 6.5 2.5-3.5L21 20z"/>',
  swim: '<path d="M3 17c1.5 1.5 3 1.5 4.5 0s3-1.5 4.5 0 3 1.5 4.5 0 3-1.5 4.5 0M3 12c1.5 1.5 3 1.5 4.5 0s3-1.5 4.5 0 3 1.5 4.5 0 3-1.5 4.5 0M14 4.5a1.5 1.5 0 100 .01"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0112 7.6a4.2 4.2 0 017.5 2.2C19.5 15.4 12 20 12 20z"/>',
  moon: '<path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z"/>',
  battery: '<rect x="2.5" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6.5 10v4M10.5 10v4"/>',
  steps: '<path d="M8 3c2 0 3 2 3 4s-1 3-3 3-3-1-3-3 1-4 3-4zM16 12c2 0 3 2 3 4s-1 5-3 5-3-1-3-3 1-6 3-6z"/>',
  stress: '<path d="M3 12c1.8-6 3.6-6 5.4 0s3.6 6 5.4 0 3.6-6 5.4 0"/>',
  flame: '<path d="M12 21c4 0 6.5-2.6 6.5-6 0-3-2-4.5-3-7-1 1.5-2 2-3 2 0-3-1.5-5-3-6 .5 4-4 5.5-4 11 0 3.4 2.5 6 6.5 6z"/>',
  home: '<path d="M3 11l9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  chart: '<path d="M3 3v18h18M7 15l4-4 3 3 5-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  sync: '<path d="M21 12a9 9 0 01-15.5 6.2L3 16M3 12A9 9 0 0118.5 5.8L21 8M21 3v5h-5M3 21v-5h5"/>',
  up: '<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>',
  down: '<path d="M12 5v14M5.5 12.5L12 19l6.5-6.5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 000-6H9a3 3 0 010-6h7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  warn: '<path d="M12 3l9.5 17h-19zM12 10v4M12 17h.01"/>',
  thumb: '<path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 012 2v4h5.5a2 2 0 012 2.3l-1.2 7A2 2 0 0117.3 20H7"/>',
};
function icon(name, size = 20, cls = '') {
  const e = document.createElementNS(NS, 'svg');
  e.setAttribute('viewBox', '0 0 24 24'); e.setAttribute('width', size); e.setAttribute('height', size);
  e.setAttribute('class', `ico ${cls}`.trim()); e.setAttribute('aria-hidden', 'true');
  e.setAttribute('fill', 'none'); e.setAttribute('stroke', 'currentColor'); e.setAttribute('stroke-width', '2');
  e.setAttribute('stroke-linecap', 'round'); e.setAttribute('stroke-linejoin', 'round');
  e.innerHTML = ICONS[name] || ICONS.pulse;   // jen vlastní konstanty výše, žádná cizí data
  return e;
}

/* ---------- formátování ---------- */
const nf = (d = 0) => new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: d });
const num = (v, d = 0) => (v == null || !isFinite(v) ? '–' : nf(d).format(v));
const parseDay = (iso) => new Date(String(iso).slice(0, 10) + 'T00:00:00');
const dayLabel = (iso) => parseDay(iso).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });
const dayLong = (iso) => parseDay(iso).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(/\.$/, '');
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = () => isoOf(new Date());
const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoOf(d); };
function relDay(iso) {
  const d = String(iso).slice(0, 10);
  if (d === todayIso()) return 'Dnes';
  if (d === isoDaysAgo(1)) return 'Včera';
  return dayLong(d);
}
function fmtDur(sec) {
  if (!sec) return '–';
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}
// Do dlaždic: od 10 hodin jen hodiny, ať se číslo vejde na řádek.
const fmtDur0 = (sec) => (!sec ? '0 min' : sec >= 36000 ? `${num(sec / 3600)} h` : fmtDur(sec));
function fmtPace(minPerKm) {
  if (!minPerKm || !isFinite(minPerKm)) return '–';
  const total = Math.round(minPerKm * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} /km`;
}
const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const fmtPaceShort = (v) => { const t = Math.round(v * 60); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const mean = (xs) => { const v = xs.filter((x) => x != null && isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

const TYPES = {
  running: 'Běh', trail_running: 'Trail', treadmill_running: 'Běh na pásu', track_running: 'Dráha', virtual_run: 'Virtuální běh',
  strength_training: 'Síla', cycling: 'Kolo', walking: 'Chůze', hiking: 'Turistika', indoor_cardio: 'Kardio', hiit: 'HIIT', yoga: 'Jóga',
  lap_swimming: 'Plavání', resort_skiing: 'Lyžování', resort_snowboarding: 'Snowboard', cross_country_skiing_ws: 'Běžky',
  rowing_v2: 'Veslování', fitness_equipment: 'Fitness',
};
const TYPE_ICON = {
  running: 'run', trail_running: 'run', treadmill_running: 'run', track_running: 'run', virtual_run: 'run', strength_training: 'strength',
  indoor_cardio: 'pulse', hiit: 'flame', fitness_equipment: 'strength', walking: 'walk', hiking: 'mountain', cycling: 'bike',
  resort_skiing: 'mountain', resort_snowboarding: 'mountain', cross_country_skiing_ws: 'mountain', lap_swimming: 'swim', rowing_v2: 'swim',
};
const typeLabel = (k) => TYPES[k] || (k ? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ') : 'Jiné');
const typeIcon = (k) => TYPE_ICON[k] || 'pulse';
const isRun = (k) => /run/.test(k || '');
const typeTone = (k) => (isRun(k) ? 'run' : k === 'strength_training' ? 'strength' : '');
const exName = (c) => (!c || c === 'UNKNOWN' ? 'Neurčeno' : c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, ' '));

/* ---------- vysouvací panel (bottom sheet) ---------- */
// sheet(title, obsah) otevře panel zespodu. Zavírá se křížkem, klepnutím mimo, tažením dolů nebo tlačítkem Zpět v gestu.
function sheet(title, ...content) {
  const body = h('div', { class: 'sheet-body' }, content);
  const closeBtn = h('button', { type: 'button', class: 'sheet-close', 'aria-label': 'Zavřít' }, icon('close', 16));
  const head = h('div', { class: 'sheet-head' }, h('h2', {}, title), closeBtn);
  const dlg = h('dialog', { class: 'sheet opening', 'aria-label': title }, head, body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    dlg.classList.add('closing');
    setTimeout(() => { dlg.close(); dlg.remove(); }, 240);
  };
  closeBtn.addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });   // klepnutí na pozadí
  // tažení za hlavičku dolů panel zavře
  let startY = null;
  head.addEventListener('pointerdown', (e) => { startY = e.clientY; head.setPointerCapture(e.pointerId); dlg.style.transition = 'none'; });
  head.addEventListener('pointermove', (e) => { if (startY != null) dlg.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`; });
  head.addEventListener('pointerup', (e) => {
    if (startY == null) return;
    const dy = e.clientY - startY; startY = null;
    dlg.style.transition = ''; dlg.style.transform = '';
    if (dy > 80) close();
  });
  document.body.append(dlg);
  dlg.showModal();
  requestAnimationFrame(() => requestAnimationFrame(() => dlg.classList.remove('opening')));
  return { dlg, body, close };
}
// Malé (i) tlačítko, které otevře vysvětlení.
function infoBtn(title, text) {
  if (!text) return null;
  return h('button', { type: 'button', class: 'info-btn', 'aria-label': `Vysvětlení: ${title}`,
    onclick: (e) => { e.stopPropagation(); sheet(title, h('p', { class: 'sheet-text' }, text)); } }, icon('info', 18));
}

/* ---------- toast ---------- */
let toastTimer = null;
function toast(text, ms = 3200) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/* ---------- přepínač a další prvky ---------- */
// seg([[hodnota, popisek]], aktuální, onChange)
function seg(options, current, onChange, label = 'Volba') {
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  options.forEach(([v, l]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(v === current) }, l);
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-pressed') === 'true') return;
      wrap.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
      onChange(v);
    });
    wrap.append(b);
  });
  return wrap;
}
function tile({ label, value, unit, detail, ic, trend, onClick, wide }) {
  const tag = onClick ? 'button' : 'div';
  return h(tag, { class: `tile${wide ? ' wide' : ''}`, type: onClick ? 'button' : null, onclick: onClick || null },
    h('span', { class: 'tl' }, ic && icon(ic, 15), label),
    h('span', { class: 'tv' }, value, unit && h('small', {}, unit), trend),
    detail && h('span', { class: 'td' }, detail));
}
function meter({ name, value, max = 100, text, ic, tone, desc }) {
  const pct = Math.max(0, Math.min(100, Math.round(((value || 0) / max) * 100)));
  return h('div', { class: 'meter' },
    h('span', { class: 'm-name' }, ic && icon(ic, 15), name),
    h('span', { class: 'm-val' }, text ?? num(value)),
    h('div', { class: 'track', role: 'img', 'aria-label': `${name}: ${text ?? num(value)}` }, h('div', { class: `fill ${tone || ''}`, style: `width:${pct}%` })),
    desc && h('span', { class: 'm-desc' }, desc));
}
// Řádek seznamu. onClick nebo href udělá řádek klikací s šipkou.
function row({ title, sub, val, ic, tone, onClick, href, cls = '', chevron, wrap }) {
  const tag = href ? 'a' : onClick ? 'button' : 'div';
  return h(tag, { class: `row ${ic ? 'with-ico' : ''} ${cls}`, href: href || null, type: tag === 'button' ? 'button' : null, onclick: onClick || null },
    ic && h('span', { class: `r-ico ${tone || ''}` }, icon(ic, 18)),
    h('span', { class: 'r-main' }, h('span', { class: `r-title${wrap ? ' wrap' : ''}`, style: 'display:block' }, title), sub && h('span', { class: `r-sub${wrap ? ' wrap' : ''}`, style: 'display:block' }, sub)),
    val != null && h('span', { class: 'r-val' }, val),
    (chevron ?? Boolean(onClick || href)) && icon('chevron', 16, 'chev'));
}
// Šipka trendu: better = 'up' (víc je lépe) nebo 'down'. Do 3 % změny je šedá.
function trendBadge(cur, base, better = 'up') {
  if (cur == null || base == null || !base) return null;
  const rel = (cur - base) / Math.abs(base);
  const dir = rel > 0.03 ? 'up' : rel < -0.03 ? 'down' : 'flat';
  const cls = dir === 'flat' ? 'flat' : dir === better ? 'good' : 'bad';
  // velký nárůst (víc než trojnásobek) jako násobek, procenta by byla nečitelná
  const pct = rel >= 2 ? `${num(cur / base, cur / base < 10 ? 1 : 0)}×` : `${num(Math.abs(rel) * 100)} %`;
  const label = dir === 'flat' ? 'beze změny' : `${dir === 'up' ? 'více' : 'méně'} o ${pct}`;
  return h('span', { class: `trend ${cls}`, role: 'img', 'aria-label': label }, dir === 'flat' ? '=' : [icon(dir, 11), pct]);
}

/* ---------- grafy (SVG bez knihoven, ovládání prstem) ---------- */
function niceTicks(min, max, n = 3) {
  if (max === min) max = min + 1;
  const raw = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const ticks = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 1000; v += step) ticks.push(Math.round(v / step * 1000) / 1000 * step);
  return ticks;
}
const CH = 180, CM = { l: 4, r: 40, t: 10, b: 22 };   // osa hodnot je vpravo, ať graf využije šířku

// Společné ovládání: prst nebo myš přejíždí po grafu a nahoře se ukazuje hodnota. Po puštění se vrátí souhrn.
function scrubber(svg, plotW, xs, onPick, onReset) {
  const cross = s('line', { class: 'cross', y1: CM.t, y2: CH - CM.b, visibility: 'hidden' });
  svg.append(cross);
  const pick = (clientX) => {
    const r = svg.getBoundingClientRect();
    const mx = ((clientX - r.left) / r.width) * plotW;
    let best = 0, bd = Infinity;
    xs.forEach((x, i) => { const d = Math.abs(x - mx); if (d < bd) { bd = d; best = i; } });
    cross.setAttribute('x1', xs[best]); cross.setAttribute('x2', xs[best]); cross.setAttribute('visibility', 'visible');
    onPick(best);
  };
  const reset = () => { cross.setAttribute('visibility', 'hidden'); onReset(); };
  let active = false, startX = 0, startY = 0, locked = false;
  svg.addEventListener('pointerdown', (e) => { active = true; locked = e.pointerType !== 'touch'; startX = e.clientX; startY = e.clientY; if (locked) pick(e.clientX); });
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !active) { pick(e.clientX); return; }
    if (!active) return;
    // na dotyku se graf ovládá až po vodorovném pohybu, svislý pohyb dál posouvá stránku
    if (!locked && Math.abs(e.clientX - startX) > 6 && Math.abs(e.clientX - startX) > Math.abs(e.clientY - startY)) { locked = true; svg.setPointerCapture(e.pointerId); }
    if (locked) pick(e.clientX);
  });
  svg.addEventListener('click', (e) => { if (!locked) pick(e.clientX); });
  svg.addEventListener('pointerup', () => { active = false; });
  svg.addEventListener('pointercancel', () => { active = false; reset(); });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') reset(); });
  return { cross, reset };
}

// cfg: { data:[{label, value, tip}], fmt, aria }
function drawBars(plot, readout, cfg) {
  const W = Math.max(240, plot.clientWidth), n = cfg.data.length;
  if (!n) { plot.replaceChildren(h('p', { class: 'empty' }, 'V tomto období nejsou žádná data.')); readout.replaceChildren(); return; }
  const iw = W - CM.l - CM.r, ih = CH - CM.t - CM.b;
  const ticks = niceTicks(0, Math.max(...cfg.data.map((d) => d.value || 0), 1));
  const top = ticks[ticks.length - 1] || 1;
  const y = (v) => CM.t + ih - (v / top) * ih;
  const svg = s('svg', { viewBox: `0 0 ${W} ${CH}`, height: CH, role: 'img', 'aria-label': cfg.aria });
  ticks.forEach((t) => svg.append(
    s('line', { class: t === 0 ? 'axis' : 'grid', x1: CM.l, x2: W - CM.r, y1: y(t), y2: y(t) }),
    s('text', { class: 'tick', x: W - CM.r + 6, y: y(t) + 4 }, cfg.fmt(t))));
  const band = iw / n, bw = Math.max(2, Math.min(22, band * 0.7));
  const every = Math.ceil(n / Math.max(1, Math.floor(iw / 52)));
  const bars = [], xs = [];
  cfg.data.forEach((d, i) => {
    const cx = CM.l + band * i + band / 2, hh = ((d.value || 0) / top) * ih;
    xs.push(cx);
    const r = Math.min(3, bw / 2, hh);
    const bar = hh > 0.5 ? s('path', { class: 'bar', d: `M${cx - bw / 2},${y(0)} V${y(d.value) + r} Q${cx - bw / 2},${y(d.value)} ${cx - bw / 2 + r},${y(d.value)} H${cx + bw / 2 - r} Q${cx + bw / 2},${y(d.value)} ${cx + bw / 2},${y(d.value) + r} V${y(0)} Z` }) : null;
    if (bar) svg.append(bar);
    bars.push(bar);
    if (i % every === 0) svg.append(s('text', { class: 'tick', x: cx, y: CH - 5, 'text-anchor': 'middle' }, d.label));
  });
  const avg = cfg.data.reduce((a, d) => a + (d.value || 0), 0) / n;
  svg.append(s('line', { class: 'avgline', x1: CM.l, x2: W - CM.r, y1: y(avg), y2: y(avg) }));
  const summary = () => (cfg.quiet ? readout.replaceChildren(h('span', {}, 'Přejeď prstem po grafu a uvidíš hodnoty')) : readout.replaceChildren(h('b', {}, cfg.fmt(avg)), h('span', {}, cfg.avgLabel || 'průměr období')));
  summary();
  scrubber(svg, W, xs, (i) => {
    bars.forEach((b, j) => b && b.classList.toggle('on', j === i));
    readout.replaceChildren(h('b', {}, cfg.fmt(cfg.data[i].value || 0)), h('span', {}, cfg.data[i].tip));
  }, () => { bars.forEach((b) => b && b.classList.remove('on')); summary(); });
  plot.replaceChildren(svg);
}

// cfg: { points:[{day|t, value|null}], fmt, aria, numeric?, xlabel?, tipLabel?, invert?, min?, max? }
function drawLine(plot, readout, cfg) {
  const W = Math.max(240, plot.clientWidth);
  const valid = cfg.points.filter((p) => p.value != null);
  if (valid.length < 2) { plot.replaceChildren(h('p', { class: 'empty' }, 'V tomto období není dost dat.')); readout.replaceChildren(); return; }
  const iw = W - CM.l - CM.r, ih = CH - CM.t - CM.b;
  const vals = valid.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 1) * 0.15;
  const ticks = niceTicks(Math.max(lo - pad, cfg.min ?? -Infinity), Math.min(hi + pad, cfg.max ?? Infinity));
  const dmin = ticks[0], dmax = ticks[ticks.length - 1];
  const tx = (p) => (cfg.numeric ? p.t : parseDay(p.day).getTime());
  const t0 = tx(cfg.points[0]), t1 = tx(cfg.points[cfg.points.length - 1]);
  const x = (p) => CM.l + ((tx(p) - t0) / (t1 - t0 || 1)) * iw;
  const frac = (v) => (v - dmin) / (dmax - dmin || 1);
  const y = (v) => (cfg.invert ? CM.t + frac(v) * ih : CM.t + ih - frac(v) * ih);
  const svg = s('svg', { viewBox: `0 0 ${W} ${CH}`, height: CH, role: 'img', 'aria-label': cfg.aria });
  ticks.forEach((t) => svg.append(
    s('line', { class: 'grid', x1: CM.l, x2: W - CM.r, y1: y(t), y2: y(t) }),
    s('text', { class: 'tick', x: W - CM.r + 6, y: y(t) + 4 }, cfg.fmt(t))));
  const labelCount = Math.max(2, Math.min(5, Math.floor(iw / 72)));
  for (let i = 0; i < labelCount; i++) {
    const p = cfg.points[Math.round((i * (cfg.points.length - 1)) / (labelCount - 1))];
    svg.append(s('text', { class: 'tick', x: x(p), y: CH - 5, 'text-anchor': i === 0 ? 'start' : i === labelCount - 1 ? 'end' : 'middle' }, cfg.numeric ? cfg.xlabel(p) : dayLabel(p.day)));
  }
  // čára se láme tam, kde chybí hodnota; pod čárou jemná plocha
  let seg_ = [];
  const flush = () => {
    if (seg_.length > 1) {
      const d = 'M' + seg_.map((q) => `${q[0]},${q[1]}`).join(' L');
      const base = cfg.invert ? CM.t : CM.t + ih;
      svg.append(s('path', { class: 'area', d: `${d} L${seg_[seg_.length - 1][0]},${base} L${seg_[0][0]},${base} Z` }), s('path', { class: 'line', d }));
    } else if (seg_.length === 1) svg.append(s('circle', { class: 'dot', cx: seg_[0][0], cy: seg_[0][1], r: 3 }));
    seg_ = [];
  };
  cfg.points.forEach((p) => { if (p.value == null) flush(); else seg_.push([x(p), y(p.value)]); });
  flush();
  const avg = mean(vals);
  svg.append(s('line', { class: 'avgline', x1: CM.l, x2: W - CM.r, y1: y(avg), y2: y(avg) }));
  const last = valid[valid.length - 1];
  const mark = s('circle', { class: 'dot', r: 4.5, cx: x(last), cy: y(last.value) });
  svg.append(mark);
  const summary = () => {
    mark.setAttribute('cx', x(last)); mark.setAttribute('cy', y(last.value));
    if (cfg.quiet) readout.replaceChildren(h('span', {}, `Poslední ${cfg.fmt(last.value)} · přejeď prstem po grafu`));
    else readout.replaceChildren(h('b', {}, cfg.fmt(avg)), h('span', {}, `průměr · poslední ${cfg.fmt(last.value)}`));
  };
  summary();
  scrubber(svg, W, valid.map(x), (i) => {
    const p = valid[i];
    mark.setAttribute('cx', x(p)); mark.setAttribute('cy', y(p.value));
    readout.replaceChildren(h('b', {}, cfg.fmt(p.value)), h('span', {}, cfg.numeric ? cfg.tipLabel(p) : dayLong(p.day)));
  }, summary);
  plot.replaceChildren(svg);
}

function makeTable(t) {
  const left = new Set(t.text || [0]);
  const cls = (i) => (left.has(i) ? '' : 'n');
  return h('table', {},
    h('thead', {}, h('tr', {}, t.cols.map((c, i) => h('th', { class: cls(i) }, c)))),
    h('tbody', {}, t.rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: cls(i) }, c))))));
}
// Karta s grafem. Každý graf má i tabulku (pro přesné hodnoty a čtečku obrazovky).
function chartCard({ title, ic, info, draw, table, tone }) {
  const readout = h('div', { class: 'readout', 'aria-live': 'polite' });
  const plot = h('div', { class: `plot ${tone || ''}` });
  const tbl = h('div', { class: 'tbl', hidden: true }, makeTable(table));
  const toggle = h('button', { type: 'button', class: 'chart-toggle', 'aria-pressed': 'false' }, 'Tabulka');
  toggle.addEventListener('click', () => {
    const showTable = tbl.hidden;
    tbl.hidden = !showTable; plot.hidden = showTable; readout.hidden = showTable;
    toggle.setAttribute('aria-pressed', String(showTable));
    toggle.textContent = showTable ? 'Graf' : 'Tabulka';
    if (!showTable) draw(plot, readout);
  });
  const card = h('section', { class: 'card stack chart-card' },
    h('div', { class: 'card-h' }, h('h2', { class: 'h2', style: 'display:flex;align-items:center;gap:6px' }, title, infoBtn(title, info)), toggle), readout, plot, tbl);
  let lastW = 0;
  new ResizeObserver(() => { if (!plot.hidden && plot.clientWidth !== lastW) { lastW = plot.clientWidth; draw(plot, readout); } }).observe(plot);
  return card;
}

// Prstenec skóre 0 až 100 (v tmavé hlavní kartě).
function ring(score, tone, label) {
  const R = 42, C = 2 * Math.PI * R;
  const fg = s('circle', { class: `fg ${tone}`, cx: 50, cy: 50, r: R, fill: 'none', 'stroke-width': 10, 'stroke-dasharray': C, 'stroke-dashoffset': C });
  const svg = s('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }, s('circle', { class: 'bg', cx: 50, cy: 50, r: R, fill: 'none', 'stroke-width': 10 }), fg);
  requestAnimationFrame(() => requestAnimationFrame(() => fg.setAttribute('stroke-dashoffset', C * (1 - Math.max(0, Math.min(100, score)) / 100))));
  return h('div', { class: 'ring', role: 'img', 'aria-label': `${label}: ${score} ze 100` }, svg, h('div', { class: 'rv' }, String(score)));
}
