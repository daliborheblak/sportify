'use strict';

/* ---------- pomocné funkce ---------- */
const NS = 'http://www.w3.org/2000/svg';
const $ = (sel, root = document) => root.querySelector(sel);

// Texty se vkládají vždy přes textContent / createTextNode, nikdy přes innerHTML.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
function s(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}

/* ---------- ikony (jednoduché čárové SVG, barva se dědí z textu) ---------- */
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
  flat: '<path d="M5 12h14M14 7l5 5-5 5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  sparkle: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 000-6H9a3 3 0 010-6h7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
};
// Typ aktivity určuje ikonu, aby seznam působil živěji.
const TYPE_ICON = {
  running: 'run', trail_running: 'run', treadmill_running: 'run', track_running: 'run', strength_training: 'strength',
  indoor_cardio: 'pulse', hiit: 'flame', fitness_equipment: 'strength', walking: 'walk', hiking: 'mountain', cycling: 'bike',
  resort_skiing: 'mountain', resort_snowboarding: 'mountain', cross_country_skiing_ws: 'mountain', lap_swimming: 'swim', rowing_v2: 'swim',
};
const typeIcon = (k) => TYPE_ICON[k] || 'pulse';
function icon(name, size = 18, cls = '') {
  const e = document.createElementNS(NS, 'svg');
  e.setAttribute('viewBox', '0 0 24 24'); e.setAttribute('width', size); e.setAttribute('height', size);
  e.setAttribute('class', `ico ${cls}`.trim()); e.setAttribute('aria-hidden', 'true');
  e.setAttribute('fill', 'none'); e.setAttribute('stroke', 'currentColor'); e.setAttribute('stroke-width', '1.8');
  e.setAttribute('stroke-linecap', 'round'); e.setAttribute('stroke-linejoin', 'round');
  e.innerHTML = ICONS[name] || ICONS.pulse;   // jen vlastní konstanty výše, žádná cizí data
  return e;
}

// Vysvětlující text schovaný do tooltipu u malé ikony informace.
function infoTip(text, title = 'Vysvětlení') {
  return hoverTip(h('span', { class: 'itip', tabindex: 0, role: 'img', 'aria-label': `${title}: ${text}` }, icon('info', 15)), title, text);
}
const AVG_HELP = 'Tady vidíš, jak se ti daří v posledních 7, 30, 90 a 365 dnech. Šipka říká, jestli se hodnota oproti delšímu období vpravo zlepšila (zelená), zhoršila (červená) nebo zůstala stejná (šedá). Počítají se jen dny, ze kterých hodinky poslaly data.';
// V kompaktním režimu text nahradí ikona. Tooltip s původním textem se ukáže jen tam.
function compactTip(el, value, label = '') {
  const show = (ev) => {
    if (!document.body.classList.contains('compact')) return;
    const r = el.getBoundingClientRect();
    showTip(ev.clientX || r.left + r.width / 2, ev.clientY || r.top, value, label);
  };
  el.addEventListener('pointerenter', show); el.addEventListener('pointermove', show);
  el.addEventListener('pointerleave', hideTip); el.addEventListener('focus', show); el.addEventListener('blur', hideTip);
  return el;
}
const ROW_ICON = { rhr: 'heart', sleep: 'moon', steps: 'steps', runKm: 'run', bb: 'battery', stress: 'stress', acts: 'list', hours: 'clock', runs: 'run', runPace: 'run', strength: 'strength' };
const QROW_ICON = { intensity: 'flame', strength: 'strength', steps: 'steps', sleep_hours: 'moon', regularity: 'clock', rhr: 'heart', stress: 'stress', body_battery: 'battery', sessions: 'list', consistency: 'chart' };
const AREA_ICON = { Pohyb: 'run', Spánek: 'moon', Regenerace: 'heart', Trénink: 'strength' };
const PART_ICON = { sleep: 'moon', body_battery: 'battery', resting_hr: 'heart', hrv: 'pulse' };
function titleIcon(title) {
  const s_ = title.toLowerCase();
  return s_.includes('běh') || s_.includes('tempo') ? 'run' : s_.includes('síla') ? 'strength' : s_.includes('klidový') || s_.startsWith('tep') ? 'heart'
    : s_.includes('body') ? 'battery' : s_.includes('spánk') ? 'moon' : s_.includes('kroky') ? 'steps' : s_.includes('stres') ? 'stress' : 'chart';
}
const nf = (d = 0) => new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: d });
const num = (v, d = 0) => (v == null ? '–' : nf(d).format(v));
const parseDay = (iso) => new Date(String(iso).slice(0, 10) + 'T00:00:00');
const dayLabel = (iso) => parseDay(iso).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });
const dayLong = (iso) => parseDay(iso).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' });
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function fmtDur(sec) {
  if (!sec) return '–';
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}
function fmtPace(minPerKm) {
  if (!minPerKm || !isFinite(minPerKm)) return '–';
  const total = Math.round(minPerKm * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} /km`;
}
const TYPES = {
  running: 'Běh', trail_running: 'Trail', treadmill_running: 'Běh na pásu', track_running: 'Dráha',
  strength_training: 'Síla', cycling: 'Kolo', walking: 'Chůze', hiking: 'Turistika',
  indoor_cardio: 'Kardio', hiit: 'HIIT', yoga: 'Jóga', lap_swimming: 'Plavání',
  resort_skiing: 'Lyžování', resort_snowboarding: 'Snowboard', cross_country_skiing_ws: 'Běžky',
  rowing_v2: 'Veslování', fitness_equipment: 'Fitness',
};
const typeLabel = (k) => TYPES[k] || (k ? k.replace(/_/g, ' ') : 'Jiné');
const isRun = (k) => /run/.test(k || '');
const exName = (c) => (!c || c === 'UNKNOWN' ? 'Neurčeno' : c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, ' '));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* bez úložiště to jede dál */ } },
};

/* ---------- data: funkce api() je v data.js (Supabase) ---------- */

/* ---------- tooltip ---------- */
const tip = $('#tip');
let touchHold = false, shownAt = 0;
function showTip(x, y, value, label) {
  shownAt = performance.now();
  tip.replaceChildren(h('div', { class: 'v' }, h('span', { class: 'k' }), value), h('div', { class: 'l' }, label));
  tip.hidden = false;
  const w = tip.offsetWidth, hh = tip.offsetHeight;
  let left = Math.min(Math.max(8, x + 14), window.innerWidth - w - 8);
  let top = y - hh - 12;
  if (top < 8) top = y + 18;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}
const hideTip = () => { if (!touchHold) tip.hidden = true; };
const hideTipNow = () => { touchHold = false; tip.hidden = true; };
// Na dotykovém displeji není najetí myší, tooltip proto zůstane po klepnutí, dokud se neklepne jinam.
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  touchHold = false;
  if (performance.now() - shownAt > 120) tip.hidden = true;
}, true);
document.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') touchHold = !tip.hidden; }, true);

/* ---------- grafy (SVG bez knihoven) ---------- */
function niceTicks(min, max, n = 4) {
  if (max === min) { max = min + 1; }
  const raw = (max - min) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = start; v <= end + step / 1000; v += step) ticks.push(Math.round(v / step * 1000) / 1000 * step);
  return ticks;
}
function roundTop(x, y, w, hgt) {
  const r = Math.min(1, w / 2, hgt);
  return `M${x},${y + hgt} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + hgt} Z`;
}
const CH = 220, M = { l: 44, r: 14, t: 16, b: 26 };

// cfg: { data:[{label, value, tipLabel}], fmt, aria }
function drawBars(plot, cfg) {
  const W = Math.max(260, plot.clientWidth), n = cfg.data.length;
  if (!n) { plot.replaceChildren(h('p', { class: 'empty' }, 'V tomto období nejsou žádná data.')); return; }
  const iw = W - M.l - M.r, ih = CH - M.t - M.b;
  const ticks = niceTicks(0, Math.max(...cfg.data.map((d) => d.value || 0), 1));
  const top = ticks[ticks.length - 1] || 1;
  const y = (v) => M.t + ih - (v / top) * ih;
  const svg = s('svg', { width: W, height: CH, viewBox: `0 0 ${W} ${CH}`, role: 'img', 'aria-label': cfg.aria });
  ticks.forEach((t) => {
    svg.append(s('line', { class: t === 0 ? 'axis' : 'grid', x1: M.l, x2: W - M.r, y1: y(t), y2: y(t) }),
      s('text', { class: 'tick', x: M.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, cfg.fmt(t)));
  });
  const band = iw / n, bw = Math.min(24, Math.max(2, band - 2));
  const every = Math.ceil(n / Math.max(1, Math.floor(iw / 58)));
  cfg.data.forEach((d, i) => {
    const cx = M.l + band * i + band / 2, hh = ((d.value || 0) / top) * ih;
    let bar = null;
    if (hh > 0.5) { bar = s('path', { class: 'bar', d: roundTop(cx - bw / 2, y(d.value), bw, hh) }); svg.append(bar); }
    if (i % every === 0) svg.append(s('text', { class: 'tick', x: cx, y: CH - 6, 'text-anchor': 'middle' }, d.label));
    if (i === n - 1 && d.value > 0) svg.append(s('text', { class: 'val-lbl', x: cx, y: y(d.value) - 6, 'text-anchor': 'middle' }, cfg.fmt(d.value)));
    const hit = s('rect', { class: 'hit', x: M.l + band * i, y: M.t, width: band, height: ih, tabindex: 0, 'aria-label': `${d.tipLabel}: ${cfg.fmt(d.value)}` });
    const on = (ev) => {
      const r = hit.getBoundingClientRect();
      showTip(ev && ev.clientX != null && ev.type !== 'focus' ? ev.clientX : r.left + r.width / 2, ev && ev.type !== 'focus' ? ev.clientY : r.top, cfg.fmt(d.value), d.tipLabel);
      if (bar) bar.classList.add('on');
    };
    const off = () => { hideTip(); if (bar) bar.classList.remove('on'); };
    hit.addEventListener('pointermove', on); hit.addEventListener('pointerleave', off);
    hit.addEventListener('focus', on); hit.addEventListener('blur', off);
    svg.append(hit);
  });
  const avg = cfg.data.reduce((a, d) => a + (d.value || 0), 0) / n;
  addAverage(svg, avg, y(avg), cfg.fmt, M.l, W - M.r);
  plot.replaceChildren(svg);
}

// Vodorovná čára průměru zobrazeného období s popiskem.
function addAverage(svg, avg, yy, fmt, x1, x2) {
  svg.append(s('line', { class: 'avgline', x1, x2, y1: yy, y2: yy }),
    s('text', { class: 'avg-lbl', x: x1 + 4, y: yy - 5 }, 'Ø ' + fmt(avg)));
}

// cfg: { points:[{day|t, label, value|null}], fmt, aria, numeric?, xlabel?, tipLabel?, invert? }
function drawLine(plot, cfg) {
  const W = Math.max(260, plot.clientWidth);
  const valid = cfg.points.filter((p) => p.value != null);
  if (valid.length < 2) { plot.replaceChildren(h('p', { class: 'empty' }, 'V tomto období není dost dat.')); return; }
  const iw = W - M.l - M.r, ih = CH - M.t - M.b;
  const vals = valid.map((p) => p.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo || 1) * 0.15;
  const ticks = niceTicks(Math.max(lo - pad, cfg.min ?? -Infinity), Math.min(hi + pad, cfg.max ?? Infinity));
  const dmin = ticks[0], dmax = ticks[ticks.length - 1];
  const tx = (p) => (cfg.numeric ? p.t : parseDay(p.day).getTime());
  const t0 = tx(cfg.points[0]), t1 = tx(cfg.points[cfg.points.length - 1]);
  const x = (p) => M.l + ((tx(p) - t0) / (t1 - t0 || 1)) * iw;
  const frac = (v) => (v - dmin) / (dmax - dmin || 1);
  // obrácená osa (tempo): menší hodnota, tedy rychlejší, je nahoře
  const y = (v) => (cfg.invert ? M.t + frac(v) * ih : M.t + ih - frac(v) * ih);
  const svg = s('svg', { width: W, height: CH, viewBox: `0 0 ${W} ${CH}`, role: 'img', 'aria-label': cfg.aria });
  ticks.forEach((t) => {
    svg.append(s('line', { class: t === (cfg.invert ? dmax : dmin) ? 'axis' : 'grid', x1: M.l, x2: W - M.r, y1: y(t), y2: y(t) }),
      s('text', { class: 'tick', x: M.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, cfg.fmt(t)));
  });
  const labelCount = Math.max(2, Math.min(6, Math.floor(iw / 70)));
  for (let i = 0; i < labelCount; i++) {
    const p = cfg.points[Math.round((i * (cfg.points.length - 1)) / (labelCount - 1))];
    svg.append(s('text', { class: 'tick', x: x(p), y: CH - 6, 'text-anchor': i === 0 ? 'start' : i === labelCount - 1 ? 'end' : 'middle' }, cfg.numeric ? cfg.xlabel(p) : dayLabel(p.day)));
  }
  // čára se láme tam, kde chybí hodnota
  let seg = [];
  const flush = () => {
    if (seg.length > 1) svg.append(s('path', { class: 'line', d: 'M' + seg.map((q) => `${q[0]},${q[1]}`).join(' L') }));
    else if (seg.length === 1) svg.append(s('circle', { class: 'dot', cx: seg[0][0], cy: seg[0][1], r: 3.5 })); // osamocená hodnota
    seg = [];
  };
  cfg.points.forEach((p) => { if (p.value == null) flush(); else seg.push([x(p), y(p.value)]); });
  flush();
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  addAverage(svg, avg, y(avg), cfg.fmt, M.l, W - M.r);
  const last = valid[valid.length - 1];
  svg.append(s('circle', { class: 'dot', cx: x(last), cy: y(last.value), r: 4 }),
    s('text', { class: 'val-lbl', x: x(last), y: y(last.value) - 10, 'text-anchor': 'end' }, cfg.fmt(last.value)));
  const cross = s('line', { class: 'cross', y1: M.t, y2: M.t + ih, visibility: 'hidden' });
  const mark = s('circle', { class: 'dot', r: 4, visibility: 'hidden' });
  const over = s('rect', { class: 'hit', x: M.l, y: M.t, width: iw, height: ih, tabindex: 0, 'aria-label': `${cfg.aria}. Šipkami vlevo a vpravo procházíš hodnoty.` });
  let idx = valid.length - 1;
  const focusAt = (i, clientX, clientY) => {
    idx = i;
    const p = valid[i], px = x(p);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    mark.setAttribute('cx', px); mark.setAttribute('cy', y(p.value)); mark.setAttribute('visibility', 'visible');
    const r = svg.getBoundingClientRect();
    showTip(clientX ?? r.left + px, clientY ?? r.top + y(p.value), cfg.fmt(p.value), cfg.numeric ? cfg.tipLabel(p) : dayLong(p.day));
  };
  const clear = () => { cross.setAttribute('visibility', 'hidden'); mark.setAttribute('visibility', 'hidden'); hideTip(); };
  over.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect(), mx = ev.clientX - r.left;
    let best = 0, bd = Infinity;
    valid.forEach((p, i) => { const d = Math.abs(x(p) - mx); if (d < bd) { bd = d; best = i; } });
    focusAt(best, ev.clientX, ev.clientY);
  });
  over.addEventListener('pointerleave', clear);
  over.addEventListener('focus', () => focusAt(idx));
  over.addEventListener('blur', clear);
  over.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); focusAt(Math.max(0, idx - 1)); }
    if (ev.key === 'ArrowRight') { ev.preventDefault(); focusAt(Math.min(valid.length - 1, idx + 1)); }
  });
  svg.append(cross, mark, over);
  plot.replaceChildren(svg);
}

// t.text = indexy sloupců s textem (zarovnané vlevo), ostatní sloupce jsou čísla.
function makeTable(t) {
  const left = new Set(t.text || [0]);
  const cls = (i) => (left.has(i) ? '' : 'n');
  return h('table', {},
    h('thead', {}, h('tr', {}, t.cols.map((c, i) => h('th', { class: cls(i) }, c)))),
    h('tbody', {}, t.rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: cls(i) }, c))))));
}
// Každý graf má tabulkovou obdobu, tooltip nikdy není jediná cesta k hodnotě.
function chartCard({ title, sub, draw, table }) {
  const plot = h('div', { class: 'plot' });
  const tbl = h('div', { class: 'tbl', hidden: true }, makeTable(table));
  const btn = h('button', { type: 'button', class: 'btn ghost', 'aria-pressed': 'false' }, 'Tabulka');
  btn.addEventListener('click', () => {
    const showTable = tbl.hidden;
    tbl.hidden = !showTable; plot.hidden = showTable;
    btn.setAttribute('aria-pressed', String(showTable));
    btn.textContent = showTable ? 'Graf' : 'Tabulka';
    hideTip();
  });
  const card = h('section', { class: 'card' },
    h('header', { class: 'card-h' }, h('h3', {}, icon(titleIcon(title), 16, 'ti'), title, sub && infoTip(sub, title)), btn), plot, tbl);
  new ResizeObserver(() => { if (!plot.hidden) draw(plot); }).observe(plot);
  return card;
}

/* ---------- obrazovka Dnes ---------- */
const PART_LABELS = { sleep: 'Spánek', body_battery: 'Body Battery', resting_hr: 'Klidový tep', hrv: 'HRV' };
function status(score) {
  if (score >= 75) return { cls: 'good', icon: '✓', label: 'Připraven' };
  if (score >= 50) return { cls: 'warn', icon: '!', label: 'Střední připravenost' };
  return { cls: 'crit', icon: '▼', label: 'Nízká připravenost' };
}
// Konkrétní doporučení od trenéra. Bez něj zůstane obecná věta ze skóre.
// Tooltip na řádku složky skóre: co ukazuje, jestli je hodnota vysoká a proč je taková.
function meterTip(r, key, el) {
  const info = (r.parts_info || []).find((x) => x.key === key);
  if (!info) return el;
  return hoverTip(el, info.title, [info.what, info.verdict, info.reason].filter(Boolean).join('\n\n'));
}
// Věty o tom, proč je skóre takové, přicházejí z backendu (pravidla v app/metrics.py). Tady se jen zobrazí.
function readinessBasis(r) {
  const mark = { good: '✓', ok: '•', bad: '▼' };
  const lines = (r.reasons || []).map((x) => `${mark[x.tone] || '•'} ${x.text}`);
  return lines.length ? lines.join('\n') :'Zatím mám málo dat, abych mohl říct proč.';
}
// Štítky s tím nejdůležitějším z doporučení (délka, kilometry, tep). Jsou vidět v obou režimech.
function planChips(plan) {
  if (!plan) return null;
  const items = [];
  const why = plan.why || {};
  if (plan.minutes) items.push(['clock', `${plan.minutes} min`, 'Proč právě tolik', why.minutes]);
  if (plan.km) items.push(['route', `${plan.km} km`, 'Proč právě tolik', why.km]);
  if (plan.intervals) items.push(['pulse', plan.intervals, 'Jak na to', why.intervals]);
  if (plan.hr) items.push(['heart', `tep ${plan.hr}`, 'Proč právě tenhle tep', why.hr]);
  const chips = items.map(([ic, text, tipTitle, tipText]) => hoverTip(h('span', { class: 'plan-chip', tabindex: 0 }, icon(ic, 16), text), tipTitle, tipText || text));
  if (plan.intensity) {
    const { level, label } = plan.intensity;
    const help = { 1: 'Velmi nenáročné, stačí chůze nebo lehký pohyb.', 2: 'Klidné tempo, při kterém se dá povídat.',
      3: 'Znatelná námaha, kterou zvládáš bez vyčerpání.', 4: 'Náročné, počítej s větší únavou a potřebou odpočinku.' }[level];
    chips.push(hoverTip(h('span', { class: 'plan-chip', tabindex: 0 }, icon('flame', 16),
      h('span', { class: 'ibars', role: 'img', 'aria-label': `Intenzita ${level} ze 4` }, [1, 2, 3, 4].map((i) => h('i', { class: i <= level ? 'on' : '' }))),
      `Intenzita: ${label}`), 'Proč právě tahle intenzita', why.intensity || help));
  }
  return chips.length ? h('div', { class: 'plan' }, chips) : null;
}
function recActions(t) {
  const post = async (path, body) => { await api(path, { method: 'POST', body: JSON.stringify(body) }); render(); };
  const fb = t.feedback || {};
  const btn = (label, pressed, onclick, tipText) => hoverTip(h('button', { type: 'button', class: 'btn ghost', 'aria-pressed': String(pressed), onclick }, label), label, tipText);
  return h('div', { class: 'rec-actions' },
    btn('Sedí mi', fb.today === true, () => post('/api/feedback', { helpful: true, kind: t.recommendation?.kind }), 'Doporučení pro dnešek ti dává smysl. Zapíše se to a uvidíš to v Profilu.'),
    btn('Nesedí mi', fb.today === false, () => post('/api/feedback', { helpful: false, kind: t.recommendation?.kind }), 'Doporučení pro dnešek ti nesedí. Zapíše se to a uvidíš to v Profilu.'),
    btn(t.unwell ? 'Už mi je dobře' : 'Necítím se dobře', t.unwell, () => post('/api/unwell', { on: !t.unwell }),
      t.unwell ? 'Vrátí běžné doporučení podle tvých dat.' : 'Dnešní doporučení se změní na odpočinek, ať ti skóre říká cokoli.'));
}
function recommendationBlock(rec, r, t) {
  if (!rec) return h('p', { class: 'advice' }, r.advice);
  // Podrobný popis, zdůvodnění i tipy jsou v tooltipu u ikony informace.
  const more = [rec.choice, rec.detail, ...(rec.tips || []).map((x) => `Tip: ${x}`)].filter(Boolean).join('\n\n');
  return h('div', { class: 'rec' },
    compactTip(h('p', { class: 'hero-lbl' }, icon('sparkle', 14, 'hl'), h('span', { class: 'tl' }, 'Doporučení na dnes')), 'Doporučení na dnes', 'Co by ti dnes dávalo smysl dělat podle tvých dat.'),
    h('h2', { class: 'rec-title' }, rec.title,
      more && hoverTip(h('span', { class: 'info-ico', tabindex: 0, role: 'img', 'aria-label': 'Proč právě tohle a jak na to' }, icon('info', 18)), 'Proč právě tohle', more)),
    planChips(rec.plan), t && recActions(t));
}
function whyBlock(rec) {
  if (!rec || !rec.reasons.length) return null;
  return h('details', { class: 'why' }, h('summary', {}, `Proč to doporučujeme (${rec.reasons.length})`),
    h('ul', {}, rec.reasons.map((x) => h('li', {}, x))));
}
function tile(label, value, unit, detail, ic) {
  return compactTip(h('div', { class: 'tile' }, h('div', { class: 'l' }, ic && icon(ic, 15), h('span', { class: 'tl' }, label)),
    h('div', { class: 'v' }, value, unit && h('small', {}, ' ' + unit)), detail && h('div', { class: 'd' }, detail)), label, detail || '');
}

// Tabulka aktivit. Bez opts.onPick se detail rozbalí přímo pod řádkem, dalším kliknutím se sbalí.
function activityTable(list, opts = {}) {
  if (!list.length) return h('p', { class: 'empty' }, 'Zatím žádné aktivity. Spusť synchronizaci.');
  const tbody = h('tbody', {});
  let openId = null;
  const closeAll = () => {
    tbody.querySelectorAll('tr.detail-row').forEach((r) => r.remove());
    tbody.querySelectorAll('tr.click').forEach((r) => { r.classList.remove('sel', 'open'); r.setAttribute('aria-expanded', 'false'); });
    openId = null;
  };
  async function toggle(row, a) {
    const wasOpen = openId === a.id;
    closeAll();
    if (wasOpen) return;
    openId = a.id;
    row.classList.add('sel', 'open');
    row.setAttribute('aria-expanded', 'true');
    const body = h('div', { class: 'inline-detail' }, h('p', { class: 'muted' }, 'Načítám detail…'));
    row.after(h('tr', { class: 'detail-row' }, h('td', { colspan: 7 }, body)));
    try {
      const d = await api(`/api/activities/${a.id}`);
      if (openId === a.id) body.replaceChildren(activityDetail(d));
    } catch (e) {
      body.replaceChildren(h('p', { class: 'empty' }, `Detail se nepodařilo načíst. ${e.message}`));
    }
  }
  list.forEach((a) => {
    const row = h('tr', { class: 'click', tabindex: 0, role: 'button', 'aria-expanded': opts.onPick ? null : 'false', 'aria-label': `Detail aktivity ${a.name || typeLabel(a.type_key)}` },
      h('td', {}, !opts.onPick && icon('chevron', 14, 'chev'), ' ', dayLabel(a.start_time)),
      h('td', {}, compactTip(h('span', { class: 'tag' }, icon(typeIcon(a.type_key), 14), h('span', { class: 'tl' }, typeLabel(a.type_key))), typeLabel(a.type_key), a.name || '')),
      h('td', {}, a.name || '–'), h('td', { class: 'n' }, fmtDur(a.duration_s)),
      h('td', { class: 'n' }, a.distance_m > 50 ? `${num(a.distance_m / 1000, 2)} km` : '–'),
      h('td', { class: 'n' }, num(a.avg_hr)), h('td', { class: 'n' }, a.training_load ? num(a.training_load) : '–'));
    const act = () => (opts.onPick ? opts.onPick(a.id) : toggle(row, a));
    row.addEventListener('click', act);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
    tbody.append(row);
  });
  return h('div', { class: 'tbl' }, h('table', { class: 'act' },
    h('thead', {}, h('tr', {}, ['Datum', 'Typ', 'Název', 'Délka', 'Vzdálenost', 'Tep', 'Zátěž'].map((c, i) => h('th', { class: i > 2 ? 'n' : '' }, c)))),
    tbody));
}

const GOAL_LABELS = { sessions: 'Tréninků týdně', run_km: 'Kilometrů běhu týdně', strength: 'Silových tréninků týdně' };
const GOAL_UNITS = { sessions: '', run_km: ' km', strength: '' };

function goalsEditor(goals) {
  const save = async (key, target) => { await api(`/api/goals/${key}`, { method: 'PUT', body: JSON.stringify({ target }) }); render(); };
  const sel = h('select', { 'aria-label': 'Druh cíle' }, Object.entries(GOAL_LABELS).map(([k, l]) => h('option', { value: k }, l)));
  const inp = h('input', { type: 'number', min: '1', step: 'any', inputmode: 'decimal', 'aria-label': 'Cíl za týden', placeholder: 'kolik' });
  const err = h('p', { class: 'err', hidden: true });
  const form = h('form', { class: 'goal-form' }, sel, inp, h('button', { type: 'submit', class: 'btn' }, 'Nastavit'), err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await save(sel.value, Number(String(inp.value).replace(',', '.'))); } catch { err.textContent = 'Tohle číslo nejde nastavit, zkus menší.'; err.hidden = false; }
  });
  return h('details', { class: 'why' }, h('summary', {}, goals.length ? 'Změnit cíle' : 'Nastavit cíl'),
    goals.map((g) => h('div', { class: 'goal-row' }, `${GOAL_LABELS[g.key]}: ${num(g.target, 1)}`,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => save(g.key, null) }, 'Smazat'))),
    form);
}

function weekCard(w) {
  const a = w.this, b = w.previous;
  const dur = (s_) => (fmtDur(s_) === '–' ? '0 min' : fmtDur(s_));
  const tiles = [
    tile('Tréninky', num(a.sessions), null, `minulý týden ${num(b.sessions)}`, 'list'),
    tile('Aktivní čas', dur(a.active_seconds), null, `minulý týden ${dur(b.active_seconds)}`, 'clock'),
    tile('Běh', num(a.run_km, 1), 'km', `minulý týden ${num(b.run_km, 1)} km`, 'run'),
    tile('Síla', num(a.strength), null, `minulý týden ${num(b.strength)}`, 'strength'),
  ];
  const goals = h('div', { class: 'meters' }, w.goals.map((g) => {
    const pct = Math.min(100, Math.round((g.value / g.target) * 100));
    return h('div', { class: 'meter goal' }, h('span', { class: 'name' }, GOAL_LABELS[g.key]),
      h('div', { class: 'track', role: 'img', 'aria-label': `${GOAL_LABELS[g.key]}: ${num(g.value, 1)} z ${num(g.target, 1)}` }, h('div', { class: 'fill', style: `width:${pct}%` })),
      h('span', { class: 'val' }, `${num(g.value, 1)} / ${num(g.target, 1)}${GOAL_UNITS[g.key]}`));
  }));
  return h('section', { class: 'card week-card' },
    h('header', { class: 'card-h' }, h('h3', {}, icon('chart', 16, 'ti'), 'Tento týden',
      infoTip('Týden začíná v pondělí. Pod čísly vidíš celý minulý týden pro srovnání. Chůze a jóga se do tréninků nepočítají.', 'Tento týden'))),
    h('div', { class: 'tiles' }, tiles), w.goals.length > 0 && goals, goalsEditor(w.goals));
}

async function viewToday() {
  const [t, acts, week] = await Promise.all([api('/api/today'), api('/api/activities?limit=5'), api('/api/week').catch(() => null)]);
  const { daily, sleep, readiness: r } = t;
  const out = [];
  const hero = h('section', { class: 'card hero' });
  if (r.score == null) {
    hero.append(h('div', {}, h('p', { class: 'hero-lbl' }, 'Připravenost'), h('p', { class: 'advice' }, r.advice)));
  } else {
    const st = status(r.score);
    const basisText = readinessBasis(r);
    hero.append(
      h('div', {}, h('p', { class: 'hero-lbl' }, 'Připravenost'), hoverTip(h('div', { class: 'hero-num', tabindex: 0 }, String(r.score)), r.headline || 'Proč tohle skóre', basisText),
        hoverTip(h('div', { class: `chip ${st.cls}`, tabindex: 0 }, h('span', { 'aria-hidden': 'true' }, st.icon), st.label), r.headline || st.label, basisText)),
      h('div', {}, recommendationBlock(t.recommendation, r, t),
        h('div', { class: 'meters' }, Object.entries(r.parts).map(([k, v]) =>
          meterTip(r, k, h('div', { class: 'meter', tabindex: 0 }, h('span', { class: 'name' }, icon(PART_ICON[k] || 'pulse', 15), h('span', { class: 'tl' }, PART_LABELS[k] || k)),
            h('div', { class: 'track', role: 'img', 'aria-label': `${PART_LABELS[k] || k}: ${v} ze 100` }, h('div', { class: 'fill', style: `width:${v}%` })),
            h('span', { class: 'val' }, String(v)))))),
        whyBlock(t.recommendation)));
  }
  out.push(hero);
  if (daily) {
    const stale = daily.date !== todayIso();
    const bb = daily.body_battery_at_wake ?? daily.body_battery_high;
    // Dlaždice se rozklikávají na místě: pod nimi je volba období (dnes, 7 dní, 30 dní), souhrn a graf.
    const panel = h('div', { class: 'tile-panel' });
    let openKey = null;
    // 1 = jen dnešek (nebo poslední den s daty), ostatní jsou počty dní
    const TILE_PERIODS = [[1, 'Dnes'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok']];
    const savedPeriod = store.get('sportify_tile_period_v2');
    let tilePeriod = TILE_PERIODS.some(([d]) => String(d) === savedPeriod) ? Number(savedPeriod) : 30;
    const rowsCache = {};
    const metrics = {
      steps: { title: 'Kroky', sub: 'Kolik kroků jsi každý den udělal', bars: true, src: 'daily', val: (r) => r.steps || 0, fmt: (v) => (v >= 1000 ? `${num(v / 1000, 1)} tis.` : num(v)), full: (v) => num(v), hi: 'Nejvíc', lo: 'Nejmíň',
        extra: (r) => [r.calories != null && ['Kalorie za den', `${num(r.calories)} kcal`]] },
      rhr: { title: 'Klidový tep', sub: 'Nižší klidový tep bývá známkou odpočatého těla', src: 'daily', val: (r) => r.resting_hr, fmt: (v) => num(v), full: (v) => `${num(v, 1)} tepů/min`, hi: 'Nejvyšší', lo: 'Nejnižší' },
      sleep: { title: 'Délka spánku', sub: 'Kolik hodin jsi spal každou noc', src: 'sleep', val: (r) => (r.sleep_seconds == null ? null : r.sleep_seconds / 3600), fmt: (v) => `${num(v, 1)} h`, full: (v) => fmtDur(v * 3600), hi: 'Nejdéle', lo: 'Nejkratší',
        extra: (r) => [['Hluboký spánek', fmtDur(r.deep_seconds)], ['Lehký spánek', fmtDur(r.light_seconds)], ['REM', fmtDur(r.rem_seconds)], ['Vzhůru v noci', fmtDur(r.awake_seconds)],
          r.sleep_score != null && ['Skóre spánku', num(r.sleep_score)]] },
      bb: { title: 'Body Battery při probuzení', sub: 'Jak dobře ses přes noc nabil (0 až 100)', src: 'daily', val: (r) => r.body_battery_at_wake, fmt: (v) => num(v), full: (v) => num(v), min: 0, max: 100, hi: 'Nejvyšší', lo: 'Nejnižší',
        extra: (r) => [['Po probuzení', num(r.body_battery_at_wake)], ['Nejvyšší za den', num(r.body_battery_high)], ['Nejnižší za den', num(r.body_battery_low)]] },
      stress: { title: 'Průměrný denní stres', sub: 'Jak velký stres ti hodinky během dne naměřily', src: 'daily', val: (r) => (r.avg_stress == null || r.avg_stress < 0 ? null : r.avg_stress), fmt: (v) => num(v), full: (v) => num(v), hi: 'Nejvyšší', lo: 'Nejnižší' },
    };
    const tileEls = {};
    const loadRows = async (src) => { if (!rowsCache[src]) rowsCache[src] = await api(`/api/${src}?days=3650`); return rowsCache[src]; };

    async function showPanel(key) {
      const m = metrics[key];
      panel.replaceChildren(h('p', { class: 'muted' }, 'Načítám…'));
      try {
        const rows = await loadRows(m.src);
        if (openKey !== key) return;
        const pts = rows.map((r) => ({ day: r.date, label: dayLong(r.date), value: m.val(r) }));
        const known = pts.filter((p) => p.value != null);
        const period = h('div', { class: 'segmented period', role: 'group', 'aria-label': 'Období' },
          TILE_PERIODS.map(([d, label]) => {
            const b = h('button', { type: 'button', class: 'seg', 'aria-pressed': String(d === tilePeriod) }, label);
            b.addEventListener('click', () => { tilePeriod = d; store.set('sportify_tile_period_v2', String(d)); showPanel(key); });
            return b;
          }));
        const stat = (label, value) => h('div', { class: 'mini' }, h('span', { class: 'ml' }, label), h('span', { class: 'mv' }, value));
        const parts = [h('div', { class: 'act-head' }, h('h3', { class: 'act-title' }, icon(titleIcon(m.title), 18, 'ti'), m.title), period)];
        if (tilePeriod === 1) {
          // jeden den se nekreslí do grafu: hodnota, srovnání s obvyklým stavem za 30 dní a doplňující údaje
          const lastIdx = pts.map((q) => q.value != null).lastIndexOf(true);
          if (lastIdx < 0) {
            parts.push(h('p', { class: 'empty' }, 'Za dnešek zatím nejsou data.'));
          } else {
            const last = pts[lastIdx], row = rows[lastIdx];
            const usual = known.filter((q) => q.day !== last.day && q.day > isoDaysAgo(30)).map((q) => q.value);
            const avg30 = usual.length ? mean(usual) : null;
            const when = last.day === todayIso() ? 'Dnes' : `Poslední záznam (${dayLong(last.day).replace(/\.$/, '')})`;
            const stats = [stat(when, m.full(last.value))];
            if (avg30 != null) {
              stats.push(stat('Obvykle (30 dní)', m.full(avg30)));
              const pct = avg30 ? Math.round(((last.value - avg30) / avg30) * 100) : 0;
              stats.push(stat('Oproti obvyklému', m.bars && last.day === todayIso() ? 'den ještě neskončil' : Math.abs(pct) < 3 ? 'zhruba stejně' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`));
            }
            (m.extra ? m.extra(row) : []).filter((x) => x && x[1] !== '–').forEach(([l, v]) => stats.push(stat(l, v)));
            parts.push(h('div', { class: 'minis' }, stats));
          }
        } else {
          const sel = tilePeriod ? pts.filter((p) => p.day > isoDaysAgo(tilePeriod)) : pts;
          const vals = sel.filter((p) => p.value != null).map((p) => p.value);
          if (vals.length) {
            parts.push(h('div', { class: 'minis' }, stat('Průměr', m.full(mean(vals))), stat(m.hi, m.full(Math.max(...vals))), stat(m.lo, m.full(Math.min(...vals))), stat('Dní s daty', num(vals.length))));
          }
          const aria = tilePeriod ? `${m.title}, ${tilePeriod} dní` : `${m.title}, celé období`;
          parts.push(m.bars
            ? chartCard({ title: m.title, sub: m.sub,
                draw: (p) => drawBars(p, { aria, fmt: m.fmt, data: sel.map((q) => ({ label: dayLabel(q.day), value: q.value || 0, tipLabel: dayLong(q.day) })) }),
                table: { cols: ['Datum', m.title], rows: sel.map((q) => [dayLong(q.day), num(q.value)]) } })
            : chartCard({ title: m.title, sub: m.sub,
                draw: (p) => drawLine(p, { aria, fmt: m.fmt, points: sel, min: m.min, max: m.max }),
                table: { cols: ['Datum', m.title], rows: sel.map((q) => [dayLong(q.day), q.value == null ? '–' : num(q.value, 1)]) } }));
        }
        panel.replaceChildren(...parts);
      } catch (e) {
        panel.replaceChildren(h('p', { class: 'empty' }, `Graf se nepodařilo načíst. ${e.message}`));
      }
    }
    async function toggleTile(key) {
      Object.values(tileEls).forEach((el) => { el.classList.remove('sel'); el.setAttribute('aria-expanded', 'false'); });
      if (openKey === key) { openKey = null; panel.replaceChildren(); return; }
      openKey = key;
      tileEls[key].classList.add('sel');
      tileEls[key].setAttribute('aria-expanded', 'true');
      showPanel(key);
    }
    const mk = (key, ...args) => { const el = tile(...args); el.classList.add('click'); el.setAttribute('tabindex', '0'); el.setAttribute('role', 'button'); el.setAttribute('aria-expanded', 'false');
      el.addEventListener('click', () => toggleTile(key));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleTile(key); } });
      tileEls[key] = el; return el; };
    out.push(h('div', { class: 'tiles' },
      mk('steps', 'Kroky', num(daily.steps), null, null, 'steps'),
      mk('rhr', 'Klidový tep', num(daily.resting_hr), 'tepů/min', r.rhr_baseline_30d ? `obvykle ${num(r.rhr_baseline_30d, 1)}` : null, 'heart'),
      mk('sleep', 'Spánek', sleep ? fmtDur(sleep.sleep_seconds) : '–', null, sleep ? null : 'žádná data za dnešek', 'moon'),
      mk('bb', 'Body Battery', num(bb), null, daily.body_battery_low != null ? `nejnižší dnes: ${daily.body_battery_low}` : null, 'battery'),
      mk('stress', 'Stres', num(daily.avg_stress), null, 'za celý den', 'stress')), panel);
    if (stale) out.push(h('p', { class: 'note' }, `Poslední data jsou ze dne ${dayLong(daily.date).replace(/\.$/, '')}. Garmin zatím neposlal novější. Nech hodinky synchronizovat v aplikaci Garmin Connect a tady pak klikni na Synchronizovat.`));
  }
  if (week) out.push(weekCard(week));
  out.push(h('section', { class: 'card' }, h('header', { class: 'card-h' }, h('h3', {}, 'Poslední aktivity')),
    activityTable(acts)));
  return h('div', { class: 'stack' }, out);
}

/* ---------- obrazovka Aktivity ---------- */
// Dashboard aktivit: přepínač období, přehledové dlaždice s trendem, tři kategorie jako filtr a seznam s rozklikem.
const ACT_PERIODS = [[7, '7 dní'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok']];
const ACT_CATS = {
  run: { label: 'Běh', icon: 'run', test: (a) => isRun(a.type_key) },
  strength: { label: 'Síla', icon: 'strength', test: (a) => a.type_key === 'strength_training' },
  other: { label: 'Ostatní', icon: 'pulse', test: (a) => !isRun(a.type_key) && a.type_key !== 'strength_training' },
};
const PAGE = 10;

// Po cvicích za poslední 4 týdny proti předchozím 4. Řádky chodí po týdnech, takže hranice je přibližná.
function strengthProgressCard(rows) {
  const cut1 = isoDaysAgo(28), cut2 = isoDaysAgo(56);
  const by = {};
  rows.forEach((r) => {
    const e = by[r.exercise] || (by[r.exercise] = { cur: { reps: 0, vol: 0, max: 0 }, prev: { reps: 0, vol: 0, max: 0 } });
    const bucket = r.day > cut1 ? e.cur : r.day > cut2 ? e.prev : null;
    if (!bucket) return;
    bucket.reps += r.reps || 0; bucket.vol += r.volume_kg || 0; bucket.max = Math.max(bucket.max, r.max_weight_kg || 0);
  });
  const list = Object.entries(by).filter(([, e]) => e.cur.reps || e.prev.reps).sort((x, y) => y[1].cur.reps - x[1].cur.reps).slice(0, 8);
  if (!list.length) return null;
  const weight = (e) => (e.cur.max ? `${num(e.cur.max, 1)} kg` : '–');
  return h('section', { class: 'card sprog' },
    h('header', { class: 'card-h' }, h('h3', {}, icon('strength', 16, 'ti'), 'Silový pokrok',
      infoTip('Opakování za poslední 4 týdny. Šipka porovnává s předchozími 4 týdny: zelená je víc, červená míň. U cviků s vlastní vahou se váha neukazuje.', 'Silový pokrok'))),
    h('div', { class: 'tbl' }, makeTable({ text: [0], cols: ['Cvik', 'Opakování', 'Max. váha', 'Objem'],
      rows: list.map(([name, e]) => [exName(name),
        h('span', {}, num(e.cur.reps), trendBadge(e.cur.reps, e.prev.reps, 'up', (v) => num(v), 'Teď', 'předchozí 4 týdny')),
        weight(e), e.cur.vol ? `${num(e.cur.vol)} kg` : '–']) })));
}

async function viewActivities() {
  const [all, strengthRows] = await Promise.all([api('/api/activities?limit=500'), api('/api/strength/volume?weeks=12').catch(() => [])]);
  let period = Number(store.get('sportify_act_period')) || 7;
  if (!ACT_PERIODS.some(([d]) => d === period)) period = 7;
  let cat = null, shown = PAGE;
  const root = h('div', { class: 'stack acts' });

  const day = (a) => a.start_time.slice(0, 10);
  const inRange = (from, to) => all.filter((a) => day(a) > from && day(a) <= to);   // od je mimo, do včetně
  const stats = (list) => ({
    count: list.length,
    secs: list.reduce((s_, a) => s_ + (a.duration_s || 0), 0),
    days: new Set(list.map(day)).size,
    km: list.filter((a) => isRun(a.type_key)).reduce((s_, a) => s_ + (a.distance_m || 0) / 1000, 0),
  });

  function paint() {
    const cut = isoDaysAgo(period), prevCut = isoDaysAgo(period * 2);
    const cur = inRange(cut, '9999-12-31'), prev = inRange(prevCut, cut);
    const sc = stats(cur), sp = stats(prev);
    const weeks = period / 7;
    const prevLabel = `předchozím ${ACT_PERIODS.find(([d]) => d === period)[1].replace('Rok', '365 dnům').replace(/ dní$/, ' dnům')}`;

    // volba období
    const seg = h('div', { class: 'segmented period', role: 'group', 'aria-label': 'Období přehledu' },
      ACT_PERIODS.map(([d, label]) => {
        const b = h('button', { type: 'button', class: 'seg', 'aria-pressed': String(d === period) }, label);
        b.addEventListener('click', () => { period = d; shown = PAGE; store.set('sportify_act_period', String(d)); paint(); });
        return b;
      }));

    // přehledové dlaždice, šipka porovnává s předchozím stejně dlouhým obdobím
    const withTrend = (el, curV, prevV, fmt) => {
      const badge = trendBadge(curV, prevV, 'up', fmt, 'Teď', prevLabel);
      if (badge) el.querySelector('.v').append(badge);
      return el;
    };
    const tiles = h('div', { class: 'tiles' },
      withTrend(tile('Aktivity', num(sc.count), null, `za ${period === 365 ? 'rok' : period + ' dní'}`, 'list'), sc.count, sp.count, (v) => num(v)),
      withTrend(tile('Aktivní čas', fmtDur(sc.secs) === '–' ? '0 min' : fmtDur(sc.secs), null, 'celkem', 'clock'), sc.secs, sp.secs, (v) => fmtDur(v)),
      tile('Průměrně týdně', fmtDur(sc.secs / weeks) === '–' ? '0 min' : fmtDur(sc.secs / weeks), null, 'aktivního času', 'chart'),
      withTrend(tile('Dny s pohybem', `${sc.days}`, null, `z ${period} dní`, 'steps'), sc.days, sp.days, (v) => num(v)));

    // kategorie slouží zároveň jako filtr
    const cats = h('div', { class: 'cats', role: 'group', 'aria-label': 'Druh aktivity' },
      Object.entries(ACT_CATS).map(([key, c]) => {
        const items = cur.filter(c.test), s_ = stats(items);
        const sub = key === 'run' ? `${num(s_.km, 1)} km · ${fmtDur(s_.secs) === '–' ? '0 min' : fmtDur(s_.secs)}` : (fmtDur(s_.secs) === '–' ? '0 min' : fmtDur(s_.secs));
        const el = h('button', { type: 'button', class: 'cat' + (cat === key ? ' sel' : ''), 'aria-pressed': String(cat === key) },
          icon(c.icon, 24, 'cat-ico'), h('span', { class: 'cat-name' }, c.label),
          h('span', { class: 'cat-count' }, String(s_.count)), h('span', { class: 'cat-sub' }, sub));
        el.addEventListener('click', () => { cat = cat === key ? null : key; shown = PAGE; paint(); });
        return hoverTip(el, c.label, `${s_.count} ${s_.count === 1 ? 'aktivita' : s_.count >= 2 && s_.count <= 4 ? 'aktivity' : 'aktivit'}, ${sub}. Kliknutím zobrazíš jen tuto kategorii.`);
      }));

    const rows = (cat ? cur.filter(ACT_CATS[cat].test) : cur);
    const title = cat ? ACT_CATS[cat].label : 'Všechny aktivity';
    const list = rows.length
      ? h('div', {}, activityTable(rows.slice(0, shown)),
          rows.length > shown && h('button', { type: 'button', class: 'btn more', onclick: () => { shown += PAGE; paint(); } }, `Zobrazit dalších ${Math.min(PAGE, rows.length - shown)} (zbývá ${rows.length - shown})`))
      : h('p', { class: 'empty' }, `V tomto období tu není žádná aktivita${cat ? ' tohoto druhu' : ''}. Zkus delší období.`);
    const card = h('section', { class: 'card' },
      h('header', { class: 'card-h' }, h('h3', {}, icon('list', 16, 'ti'), `${title} (${rows.length})`,
        infoTip('Kliknutím na řádek se rozbalí detail s grafem tempa a tepu.', 'Seznam aktivit'))), list);

    const progress = cat === 'strength' ? strengthProgressCard(strengthRows) : null;
    root.replaceChildren(
      h('div', { class: 'act-head' }, h('h3', { class: 'act-title' }, icon('chart', 18, 'ti'), 'Přehled aktivit',
        infoTip('Čísla jsou za zvolené období. Šipka porovnává s předchozím stejně dlouhým obdobím: zelená je víc, červená míň.', 'Přehled aktivit')), seg),
      tiles, cats, progress || [], card);
  }
  paint();
  return root;
}

const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const fmtPaceShort = (v) => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`;

// Průběh aktivity z FIT souboru. První otevření může chvíli trvat, další jsou z databáze.
function activityCharts(a) {
  const host = h('div', { class: 'charts' }, h('p', { class: 'muted' }, 'Načítám průběh aktivity…'));
  api(`/api/activities/${a.id}/series`).then((sr) => {
    const mk = (key, title, sub, fmt, extra = {}) => {
      const pts = sr[key].map(([t, v]) => ({ t, value: v }));
      return chartCard({
        title, sub,
        draw: (p) => drawLine(p, { points: pts, numeric: true, xlabel: (q) => `${Math.round(q.t / 60)} min`, tipLabel: (q) => `${fmtClock(q.t)} od začátku`, fmt, aria: title, ...extra }),
        table: { cols: ['Čas', title], rows: pts.map((q) => [fmtClock(q.t), fmt(q.value)]) },
      });
    };
    const cards = [];
    if (isRun(a.type_key) && sr.pace.length >= 2) cards.push(mk('pace', 'Tempo', 'minut na kilometr, rychlejší je nahoře', fmtPaceShort, { invert: true }));
    if (sr.hr.length >= 2) cards.push(mk('hr', 'Tep', 'tepů za minutu', (v) => num(v)));
    host.replaceChildren(cards.length
      ? h('div', { class: cards.length > 1 ? 'grid2' : 'stack' }, cards)
      : h('p', { class: 'muted' }, 'Hodinky pro tuto aktivitu neuložily průběh tepu ani tempa.'));
  }).catch((e) => host.replaceChildren(h('p', { class: 'muted' }, e instanceof UserError ? e.message : `Průběh aktivity se nepodařilo načíst. ${e.message}`)));
  return host;
}

function activityDetail({ activity: a, exercises }) {
  const tiles = [tile('Délka', fmtDur(a.duration_s), null, null, 'clock')];
  if (a.distance_m > 50) {
    tiles.push(tile('Vzdálenost', num(a.distance_m / 1000, 2), 'km', null, 'route'));
    if (isRun(a.type_key)) tiles.push(tile('Tempo', fmtPace(a.duration_s / 60 / (a.distance_m / 1000)), null, null, 'run'));
  }
  if (a.avg_hr) tiles.push(tile('Tep', num(a.avg_hr), 'tepů/min', a.max_hr ? `maximum ${a.max_hr}` : null, 'heart'));
  if (a.calories) tiles.push(tile('Kalorie', num(a.calories), 'kcal', null, 'flame'));
  if (a.training_load) tiles.push(tile('Tréninková zátěž', num(a.training_load), null, a.training_effect_label ? a.training_effect_label.replace(/_/g, ' ').toLowerCase() : null, 'pulse'));
  if (a.vo2max) tiles.push(tile('VO2max', num(a.vo2max, 1), null, null, 'heart'));
  if (a.elevation_gain_m) tiles.push(tile('Nastoupáno', num(a.elevation_gain_m), 'm', null, 'mountain'));
  if (a.total_sets != null) tiles.push(tile('Série / opakování', `${num(a.active_sets ?? a.total_sets)} / ${num(a.total_reps)}`, null, null, 'strength'));

  const zones = [a.hr_zone1_s, a.hr_zone2_s, a.hr_zone3_s, a.hr_zone4_s, a.hr_zone5_s];
  const zoneTotal = zones.reduce((acc, v) => acc + (v || 0), 0);
  const parts = [h('div', { class: 'tiles' }, tiles), activityCharts(a)];
  if (zoneTotal > 0) {
    parts.push(h('section', { class: 'card adv' }, h('header', { class: 'card-h' }, h('h3', {}, 'Čas v tepových zónách')),
      h('div', { class: 'meters' }, zones.map((v, i) => {
        const pct = Math.round(((v || 0) / zoneTotal) * 100);
        return h('div', { class: 'meter' }, h('span', { class: 'name' }, `Zóna ${i + 1}`),
          h('div', { class: 'track', role: 'img', 'aria-label': `Zóna ${i + 1}: ${fmtDur(v)}, ${pct} %` }, h('div', { class: 'fill', style: `width:${pct}%` })),
          h('span', { class: 'val' }, `${pct} %`));
      }))));
  }
  if (exercises.length) {
    parts.push(h('section', { class: 'card adv' }, h('header', { class: 'card-h' }, h('h3', {}, 'Cviky', infoTip('Garmin dává jen souhrn za cvik, ne jednotlivé série.', 'Cviky'))),
      h('div', { class: 'tbl' }, makeTable({
        text: [0],
        cols: ['Cvik', 'Série', 'Opakování', 'Max. váha', 'Objem'],
        rows: exercises.map((e) => [exName(e.category), num(e.sets), num(e.reps),
          e.max_weight_kg ? `${num(e.max_weight_kg, 1)} kg` : '–', e.volume_kg ? `${num(e.volume_kg)} kg` : '–']),
      }))));
  }
  return h('div', { class: 'stack' }, parts);
}

/* ---------- průměry za různá období ---------- */
const AVG_PERIODS = [[7, '7 dní'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok']];

function isoDaysAgo(n) {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const mean = (xs) => {
  const v = xs.filter((x) => x != null && isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

// Všechny hodnoty se počítají z dat za posledních P dní včetně dneška. Chybějící dny se do průměru nezapočítají.
function periodStats(P, daily, sleep, acts) {
  const cut = isoDaysAgo(P), today = todayIso();
  const d = daily.filter((r) => r.date > cut);
  const sl = sleep.filter((r) => r.date > cut);
  const ac = acts.filter((a) => a.start_time.slice(0, 10) > cut);
  const runs = ac.filter((a) => isRun(a.type_key));
  const strength = ac.filter((a) => a.type_key === 'strength_training');
  const weeksCount = P / 7;
  const runKm = runs.reduce((s_, a) => s_ + (a.distance_m || 0) / 1000, 0);
  const runMin = runs.reduce((s_, a) => s_ + (a.duration_s || 0) / 60, 0);
  return {
    rhr: mean(d.map((r) => r.resting_hr)),
    sleep: mean(sl.map((r) => r.sleep_seconds)),
    bb: mean(d.map((r) => r.body_battery_at_wake)),
    stress: mean(d.map((r) => r.avg_stress)),
    steps: mean(d.filter((r) => r.date !== today).map((r) => r.steps)),   // dnešek je nedokončený
    acts: ac.length / weeksCount,
    runKm: runKm / weeksCount,
    runPace: runKm > 0 ? runMin / runKm : null,
    runs: runs.length / weeksCount,
    strength: strength.length / weeksCount,
    hours: ac.reduce((s_, a) => s_ + (a.duration_s || 0), 0) / 3600 / weeksCount,
  };
}

// Šipka trendu: zelená znamená zlepšení, červená zhoršení, šedá beze změny (do 3 %). Popisek se ukáže při najetí myší.
function trendBadge(cur, base, better, fmt, curLabel, baseLabel) {
  if (cur == null || base == null || base === 0) return null;
  const rel = (cur - base) / Math.abs(base);
  const dir = rel > 0.03 ? 'up' : rel < -0.03 ? 'down' : 'flat';
  const good = dir === better;
  const cls = dir === 'flat' ? 'flat' : `${dir}-${good ? 'good' : 'bad'}`;
  const verdict = dir === 'flat' ? 'beze změny' : good ? 'zlepšení' : 'zhoršení';
  const pct = `${rel >= 0 ? '+' : '−'}${num(Math.abs(rel) * 100, 0)} %`;
  const title = `${curLabel}: ${fmt(cur)}, oproti tomu ${baseLabel}: ${fmt(base)}. Změna ${pct}, ${verdict}.`;
  const el = h('span', { class: `trend ${cls}`, tabindex: 0, role: 'img', 'aria-label': title }, icon(dir === 'flat' ? 'flat' : dir, 15));
  const show = (ev) => {
    ev.stopPropagation();   // tooltip karty, ve které šipka leží, ho nesmí přebít
    const r = el.getBoundingClientRect();
    showTip(ev.clientX || r.left + r.width / 2, ev.clientY || r.top, dir === 'flat' ? 'Beze změny' : `${good ? 'Zlepšení' : 'Zhoršení'} o ${num(Math.abs(rel) * 100, 0)} %`, `oproti ${baseLabel.replace(/^90 dní$/, 'posledním 90 dnům').replace(/^30 dní$/, 'posledním 30 dnům').replace(/^Rok$/, 'poslednímu roku')}`);
  };
  el.addEventListener('pointerenter', show); el.addEventListener('pointermove', show);
  el.addEventListener('pointerleave', hideTip); el.addEventListener('focus', show); el.addEventListener('blur', hideTip);
  return el;
}

function averagesCard(daily, sleep, acts) {
  const st = AVG_PERIODS.map(([p]) => periodStats(p, daily, sleep, acts));
  // Prvních KEY_ROWS řádků je vidět vždy, zbytek se rozbalí.
  const KEY_ROWS = 4;
  // [název, klíč, co je lepší (up = vyšší, down = nižší), formát]
  const rows = [
    ['Klidový tep', 'rhr', 'down', (v) => `${num(v, 1)} tepů/min`],
    ['Spánek za noc', 'sleep', 'up', (v) => fmtDur(v)],
    ['Kroky za den', 'steps', 'up', (v) => num(v)],
    ['Kilometrů běhu za týden', 'runKm', 'up', (v) => `${num(v, 1)} km`],
    ['Body Battery při probuzení', 'bb', 'up', (v) => num(v)],
    ['Stres (denní průměr)', 'stress', 'down', (v) => num(v)],
    ['Aktivit za týden', 'acts', 'up', (v) => num(v, 1)],
    ['Čas pohybu za týden', 'hours', 'up', (v) => `${num(v, 1)} h`],
    ['Běhů za týden', 'runs', 'up', (v) => num(v, 1)],
    ['Průměrné tempo běhu', 'runPace', 'down', (v) => fmtPace(v)],
    ['Silových tréninků za týden', 'strength', 'up', (v) => num(v, 1)],
  ];
  // Každý sloupec se porovná s delším obdobím vpravo (7 dní se 30 dny, 30 s 90 a 90 s rokem). Rok šipku nemá.
  const cells = rows.map(([name, key, better, fmt]) => [compactTip(h('span', { class: 'rn' }, icon(ROW_ICON[key] || 'pulse', 16, 'ri'), h('span', { class: 'tl' }, name)), name), ...st.map((x, i) => {
    const v = x[key];
    if (v == null) return '–';
    const next = st[i + 1];
    const badge = next ? trendBadge(v, next[key], better, fmt, AVG_PERIODS[i][1], AVG_PERIODS[i + 1][1]) : null;
    return [fmt(v), badge];
  })]);
  const tableEl = makeTable({ text: [0], cols: ['', ...AVG_PERIODS.map(([, l]) => l)], rows: cells });
  tableEl.querySelectorAll('tbody tr').forEach((tr, i) => { if (i >= KEY_ROWS) tr.classList.add('extra'); });

  const card = h('section', { class: 'card avg' + (store.get('sportify_avg_open') === '1' ? '' : ' collapsed') });
  const btn = h('button', { type: 'button', class: 'btn ghost', 'aria-controls': 'avgTable' });
  const sync = () => {
    const open = !card.classList.contains('collapsed');
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? 'Méně' : `Zobrazit vše (${rows.length})`;
  };
  btn.addEventListener('click', () => {
    card.classList.toggle('collapsed');
    store.set('sportify_avg_open', card.classList.contains('collapsed') ? '0' : '1');
    sync();
  });
  sync();
  card.append(
    h('header', { class: 'card-h' }, h('h3', {}, 'Průměry za různá období', infoTip(AVG_HELP, 'Průměry za různá období')), btn),
    h('div', { class: 'tbl', id: 'avgTable' }, tableEl));
  return card;
}

/* ---------- obrazovka Trendy ---------- */
async function viewTrends(days, filterRow) {
  const weeks = Math.max(2, Math.ceil(days / 7));
  const [daily, sleep, run, str, daily365, sleep365, acts] = await Promise.all([
    api(`/api/daily?days=${days}`), api(`/api/sleep?days=${days}`),
    api(`/api/running/weekly?weeks=${weeks}`), api(`/api/strength/volume?weeks=${weeks}`),
    api('/api/daily?days=365'), api('/api/sleep?days=365'), api('/api/activities?limit=500'),
  ]);
  const wk = (w) => `T${w.split('W')[1]}`;
  // Klíč týdne stejný jako strftime('%Y-W%W') v SQLite (týden začíná pondělkem).
  const weekKey = (d) => {
    const yday = Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 86400000);
    const monday0 = (d.getDay() + 6) % 7;
    return `${d.getFullYear()}-W${String(Math.floor((yday + 7 - monday0) / 7)).padStart(2, '0')}`;
  };
  // Všechny týdny období, i ty bez tréninku, aby pauza byla v grafu vidět.
  const weekKeys = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const k = weekKey(new Date(Date.now() - i * 7 * 86400000));
    if (!weekKeys.includes(k)) weekKeys.push(k);
  }
  const runBy = Object.fromEntries(run.map((r) => [r.week, r]));
  const series = (rows, key, conv = (v) => v) => rows.map((r) => ({ day: r.date, label: dayLong(r.date), value: r[key] == null ? null : conv(r[key]) }));
  const lineTable = (pts, unit) => ({ cols: ['Datum', unit], rows: pts.map((p) => [dayLong(p.day), p.value == null ? '–' : num(p.value, 1)]) });

  const cards = [];
  cards.push(chartCard({
    title: 'Běh: týdenní kilometry', sub: 'Kolik kilometrů jsi každý týden naběhal',
    draw: (p) => drawBars(p, { aria: 'Týdenní kilometry v běhu', fmt: (v) => `${num(v, 1)} km`,
      data: weekKeys.map((w) => {
        const r = runBy[w];
        return { label: wk(w), value: r ? r.km : 0, tipLabel: r ? `týden ${w.split('W')[1]}: ${r.runs}× běh, ${fmtDur(r.minutes * 60)}, ${fmtPace(r.pace_min_per_km)}` : `týden ${w.split('W')[1]}: bez běhu` };
      }) }),
    table: { cols: ['Týden', 'Běhů', 'Kilometry', 'Čas', 'Tempo'], rows: weekKeys.map((w) => {
      const r = runBy[w];
      return r ? [wk(w), r.runs, num(r.km, 1), fmtDur(r.minutes * 60), fmtPace(r.pace_min_per_km)] : [wk(w), 0, '–', '–', '–'];
    }) },
  }));
  const byWeek = {};
  str.forEach((r) => { byWeek[r.week] = (byWeek[r.week] || 0) + r.reps; });
  const strWeeks = weekKeys;
  cards.push(chartCard({
    title: 'Síla: týdenní opakování', sub: 'Kolik opakování jsi každý týden odcvičil',
    draw: (p) => drawBars(p, { aria: 'Týdenní počet opakování v silových trénincích', fmt: (v) => num(v),
      data: strWeeks.map((w) => ({ label: wk(w), value: byWeek[w] || 0, tipLabel: `týden ${w.split('W')[1]}${byWeek[w] ? '' : ': bez silového tréninku'}` })) }),
    table: { text: [0, 1], cols: ['Týden', 'Cvik', 'Série', 'Opakování', 'Objem'], rows: str.map((r) => [wk(r.week), exName(r.exercise), num(r.sets), num(r.reps), r.volume_kg ? `${num(r.volume_kg)} kg` : '–']) },
  }));
  const rhr = series(daily, 'resting_hr'), bb = series(daily, 'body_battery_at_wake'), sl = series(sleep, 'sleep_seconds', (v) => v / 3600);
  cards.push(chartCard({ title: 'Klidový tep', sub: 'Nižší klidový tep bývá známkou odpočatého těla',
    draw: (p) => drawLine(p, { points: rhr, aria: 'Klidový tep po dnech', fmt: (v) => num(v) }), table: lineTable(rhr, 'Tepů/min') }));
  cards.push(chartCard({ title: 'Body Battery při probuzení', sub: 'Jak dobře ses přes noc nabil (0 až 100)',
    draw: (p) => drawLine(p, { points: bb, aria: 'Body Battery při probuzení po dnech', fmt: (v) => num(v), min: 0, max: 100 }), table: lineTable(bb, 'Body Battery') }));
  cards.push(chartCard({ title: 'Délka spánku', sub: 'Kolik hodin jsi spal každou noc',
    draw: (p) => drawLine(p, { points: sl, aria: 'Délka spánku po nocích', fmt: (v) => `${num(v, 1)} h` }), table: lineTable(sl, 'Hodin') }));
  const steps = daily.map((r) => ({ label: dayLabel(r.date), value: r.steps || 0, tipLabel: dayLong(r.date) }));
  cards.push(chartCard({ title: 'Kroky', sub: 'Kolik kroků jsi každý den udělal',
    draw: (p) => drawBars(p, { aria: 'Kroky po dnech', fmt: (v) => (v >= 1000 ? `${num(v / 1000, 1)} tis.` : num(v)), data: steps }),
    table: { cols: ['Datum', 'Kroky'], rows: daily.map((r) => [dayLong(r.date), num(r.steps)]) } }));
  return h('div', { class: 'stack' }, averagesCard(daily365, sleep365, acts), filterRow, h('div', { class: 'grid2' }, cards));
}

/* ---------- obrazovka Profil ---------- */
const ST = {
  good: { icon: '✓', cls: 'good' }, ok: { icon: '!', cls: 'warn' }, low: { icon: '▼', cls: 'crit' },
  info: { icon: 'i', cls: 'muted' }, nodata: { icon: '–', cls: 'muted' },
};
function statusChip(status, label) {
  const s_ = ST[status] || ST.info;
  return compactTip(h('span', { class: `chip ${s_.cls}` }, h('span', { 'aria-hidden': 'true' }, s_.icon), h('span', { class: 'tl' }, label)), label);
}
// Plný řádek metriky s cílem, zdrojem a poznámkou. Je schovaný v rozbalovací sekci.
function metricRow(m) {
  const basis = m.basis_label ? (m.source ? `${m.basis_label}: ${m.source}` : m.basis_label) : (m.source || null);
  const sub = [m.target ? `cíl: ${m.target}` : null].filter(Boolean).join(' · ');
  return h('li', { class: 'mrow' },
    h('div', { class: 'mmain' }, h('span', { class: 'mlabel' }, m.label, m.note && infoTip(m.note, m.label)), h('span', { class: 'mval' }, m.display)),
    h('div', { class: 'msub' }, statusChip(m.status, m.status_label), sub && h('span', { class: 'muted' }, sub),
      basis && h('span', { class: `basis ${m.basis || ''}` }, basis)));
}
// Jednoduchý řádek na povrchu: název, hodnota a malá značka stavu s popiskem po najetí.
// Vlastní tooltip (nativní popisek se v prohlížeči nezobrazuje spolehlivě).
function hoverTip(el, value, label) {
  const show = (ev) => { const r = el.getBoundingClientRect(); showTip(ev.clientX || r.left + r.width / 2, ev.clientY || r.top, value, label); };
  el.addEventListener('pointerenter', show); el.addEventListener('pointermove', show);
  el.addEventListener('pointerleave', hideTip); el.addEventListener('focus', show); el.addEventListener('blur', hideTip);
  return el;
}
const STATUS_HELP = {
  good: 'Hodnota je v dobrém rozmezí nebo splňuje doporučení.', ok: 'Hodnota je na hranici nebo splňuje doporučení jen částečně.',
  low: 'Hodnota je mimo rozmezí nebo pod doporučením.', info: 'Jen informace, bez hodnocení.', nodata: 'Na hodnocení je málo dat.',
};
function quickRow(m) {
  const s_ = ST[m.status] || ST.info;
  return h('li', { class: 'qrow' }, compactTip(h('span', { class: 'mlabel' }, icon(QROW_ICON[m.key] || 'pulse', 16, 'qi'), h('span', { class: 'tl' }, m.label)), m.label, m.display),
    h('span', { class: 'qval' }, m.display,
      hoverTip(h('span', { class: `dot ${s_.cls}`, tabindex: 0, role: 'img', 'aria-label': `${m.label}: ${m.status_label}` }, s_.icon), m.status_label, STATUS_HELP[m.status] || '')));
}
const DIM_META = { movement: ['run', ['intensity', 'strength', 'steps']], sleep: ['moon', ['sleep_hours', 'regularity']],
  recovery: ['heart', ['rhr', 'stress', 'body_battery']], training: ['strength', ['sessions', 'consistency']] };
function dimensionCard(d) {
  const [ic, keys] = DIM_META[d.key] || ['pulse', []];
  const quick = keys.map((k) => d.metrics.find((m) => m.key === k)).filter(Boolean);
  return h('section', { class: 'card dim' },
    h('header', { class: 'card-h' }, h('div', { class: 'dim-t' }, icon(ic, 20, 'dim-ico'), h('div', {}, h('h3', {}, d.title), d.summary && h('p', { class: 'sub' }, d.summary))),
      statusChip(d.rating, d.rating_label)),
    h('ul', { class: 'qlist' }, quick.map(quickRow)),
    h('details', { class: 'why' }, h('summary', {}, `Podrobnosti (${d.metrics.length})`),
      h('ul', { class: 'mlist' }, d.metrics.map(metricRow))));
}
// Neříkáme "plněno": Garmin minuty nejsou totéž co minuty podle WHO a z hodinek nepoznáme náročnost posilování.
function whoChip(label, ok) {
  if (ok == null) return statusChip('nodata', `${label}: málo dat`);
  return statusChip(ok ? 'good' : 'ok', `${label}: ${ok ? 'ano' : 'zatím ne'}`);
}
function recItem(r) {
  return h('li', {},
    h('div', { class: 'rtitle' }, compactTip(h('span', { class: 'tag' }, icon(AREA_ICON[r.area] || 'pulse', 14), h('span', { class: 'tl' }, r.area)), r.area), ' ', r.title),
    h('p', { class: 'advice' }, r.detail),
    h('details', { class: 'why inline' }, h('summary', {}, 'Proč'),
      h('p', { class: 'muted small' }, r.why, r.evidence && ` Zdroj: ${r.evidence}.`)));
}

async function downloadCsv(kind, btn) {
  btn.disabled = true;
  try {
    const blob = await api(`/api/export/${kind}`, { blob: true });
    const a = h('a', { href: URL.createObjectURL(blob), download: `sportify-${kind}.csv` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { btn.textContent = 'Nepodařilo se'; } finally { btn.disabled = false; }
}
function dataCard(fb) {
  const exp = [['daily', 'Denní data'], ['sleep', 'Spánek'], ['activities', 'Aktivity']].map(([k, l]) => {
    const b = h('button', { type: 'button', class: 'btn' }, icon('route', 15), ` ${l}`);
    b.addEventListener('click', () => downloadCsv(k, b));
    return b;
  });
  return h('section', { class: 'card' }, h('header', { class: 'card-h' }, h('h3', {}, icon('user', 16, 'ti'), 'Tvoje data')),
    fb && fb.total > 0 && h('p', { class: 'advice' }, `Doporučení ti za posledních 90 dní sedělo ${fb.helpful} z ${fb.total} dnů, kdy jsi ho ohodnotil.`),
    h('p', { class: 'muted small' }, 'Stáhnout jako tabulku (CSV, otevře se v Excelu):'),
    h('div', { class: 'export-row' }, exp),
    h('p', { class: 'note' }, 'Data jsou v tvé databázi v Supabase a vidí je jen tvůj účet po přihlášení. Záloha se dělá jednou týdně do soukromého úložiště Supabase. Sportify není zdravotnický prostředek a nenahrazuje lékaře. Normy vycházejí z obecných doporučení pro zdravé dospělé, takže pro tebe nemusí sedět přesně.'),
    h('div', { class: 'export-row' }, h('button', { type: 'button', class: 'btn ghost', onclick: logout }, 'Odhlásit')));
}

const coverageText = (cov) => `Profil vychází z posledních 4 týdnů a z tréninků za 3 měsíce. Spolehlivost: ${cov.confidence}.${cov.reasons.length ? ' ' + cov.reasons.join(' ') : ''}`;

// Okno s nepovinným nastavením: věk, pohlaví, výška, váha a cíl. Ukládá se do Supabase.
async function openProfileSettings() {
  const { user, goals, sexes } = await api('/api/profile/settings');
  const field = (label, control, hint) => h('label', { class: 'pf' }, h('span', { class: 'pf-l' }, label), control, hint && h('span', { class: 'pf-h' }, hint));
  const num_ = (v, props) => h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: v ?? '', ...props });
  const opts = (map, current, none) => [h('option', { value: '' }, none), ...Object.entries(map).map(([k, l]) => h('option', { value: k, selected: k === current }, l))];
  const year = num_(user.birth_year, { min: '1920', max: String(new Date().getFullYear() - 14), placeholder: 'např. 1990', 'aria-label': 'Rok narození' });
  const sex = h('select', { 'aria-label': 'Pohlaví' }, opts(sexes, user.sex, 'Neuvádět'));
  const height = num_(user.height_cm, { min: '120', max: '230', placeholder: 'cm', 'aria-label': 'Výška v centimetrech' });
  const weight = num_(user.weight_kg, { min: '30', max: '250', placeholder: 'kg', 'aria-label': 'Váha v kilogramech' });
  const goal = h('select', { 'aria-label': 'Cíl' }, opts(goals, user.goal, 'Bez konkrétního cíle'));
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const dlg = h('dialog', { class: 'pdlg', 'aria-label': 'Nastavení profilu' });
  const close = () => { dlg.close(); dlg.remove(); };
  const val = (el) => (el.value === '' ? null : el.value);
  const form = h('form', { method: 'dialog' },
    h('h2', {}, icon('settings', 20, 'ti'), 'Nastavení profilu'),
    h('p', { class: 'muted small' }, 'Nic z toho není povinné. Údaje jsou jen ve tvé databázi a slouží k přizpůsobení doporučení. Doporučení se po uložení přepočítá do pár minut.'),
    h('div', { class: 'pf-grid' },
      field('Rok narození', year, 'Pro odhad maximálního tepu, normy spánku a kroků a VO2max.'),
      field('Pohlaví', sex, 'Jen pro normy VO2max.'),
      field('Výška (cm)', height, 'Pro výpočet BMI.'),
      field('Váha (kg)', weight, 'Pro BMI a množství bílkovin.')),
    field('Cíl', goal, 'Změní se podle něj doporučení. Pokud nic nevybereš, aplikace radí obecně.'),
    err,
    h('div', { class: 'pf-actions' },
      h('button', { type: 'submit', class: 'btn primary' }, 'Uložit'),
      h('button', { type: 'button', class: 'btn', onclick: close }, 'Zrušit'),
      h('button', { type: 'button', class: 'btn ghost', onclick: async () => {
        await api('/api/profile/settings', { method: 'PUT', body: JSON.stringify({ birth_year: null, sex: null, height_cm: null, weight_kg: null, goal: null }) });
        close(); render();
      } }, 'Smazat údaje')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/profile/settings', { method: 'PUT', body: JSON.stringify({
        birth_year: val(year) && Number(val(year)), sex: val(sex), height_cm: val(height) && Number(val(height)),
        weight_kg: val(weight) && Number(val(weight)), goal: val(goal) }) });
      close(); render();
    } catch (x) { err.textContent = x instanceof UserError ? x.message : 'Uložení se nepodařilo. Zkontroluj připojení.'; err.hidden = false; }
  });
  dlg.append(form);
  dlg.addEventListener('cancel', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
const profileHead = () => h('div', { class: 'act-head' }, h('h3', { class: 'act-title' }, icon('user', 18, 'ti'), 'Profil'),
  hoverTip(h('button', { type: 'button', class: 'btn', 'aria-label': 'Nastavení profilu', onclick: openProfileSettings }, icon('settings', 16), h('span', { class: 'tl' }, ' Nastavit profil')),
    'Nastavení profilu', 'Věk, pohlaví, výška, váha a cíl. Nepovinné, jen pro tebe.'));

const BASIS_WORD = { guideline: 'oficiální doporučení', consensus: 'shoda odborníků', heuristic: 'orientační pravidlo' };
const SEX_WORD = { male: 'muž', female: 'žena' };

// Karta s osobními údaji a cílem. Zobrazí se jen tehdy, když si uživatel něco nastavil.
function personalCard(pc) {
  if (!pc) return null;
  const facts = [];
  if (pc.age != null) facts.push(`${pc.age} let`);
  if (pc.sex) facts.push(SEX_WORD[pc.sex]);
  if (pc.bmi != null) facts.push(`BMI ${num(pc.bmi, 1)} (${pc.bmi_label})`);
  const head = pc.goal_label ? `Tvůj cíl: ${pc.goal_label.toLowerCase()}` : 'Tvoje údaje';
  return h('section', { class: 'card goal-card' },
    h('header', { class: 'card-h' }, h('h3', {}, icon('sparkle', 16, 'ti'), head,
      infoTip('Doporučení v celé aplikaci se podle toho přizpůsobují. Údaje i cíl změníš tlačítkem Nastavit profil. U každé rady vidíš, o co se opírá a jak silný ten podklad je.', 'Podle čeho se radí'))),
    facts.length > 0 && h('p', { class: 'advice goal-facts' }, facts.join(' · ')),
    pc.warnings.map((w) => h('p', { class: 'conf-warn', role: 'note' }, icon('info', 16), h('span', {}, w))),
    pc.missing.length > 0 && h('p', { class: 'note keep' }, `Doplň ${pc.missing.join(' a ')}, ať můžu čísla spočítat přesněji.`),
    pc.items.length > 0 && h('ul', { class: 'goal-items' }, pc.items.map((x) => h('li', {},
      h('div', { class: 'rtitle' }, x.title),
      h('p', { class: 'advice' }, x.detail),
      h('p', { class: 'goal-src' }, `Zdroj: ${x.source} · ${BASIS_WORD[x.basis] || x.basis}`)))),
    h('div', { class: 'note keep' }, pc.notes.map((x) => h('p', {}, x))));
}

async function viewProfile() {
  const p = await api('/api/profile');
  if (p.empty) return h('div', { class: 'stack' }, profileHead(), h('section', { class: 'card' }, h('p', { class: 'empty' }, p.message)));
  const a = p.archetype, f = a.facts, cov = p.coverage;
  const out = [profileHead()];

  const tiles = [
    tile('Tréninků za týden', num(f.sessions_per_week, 1), null, 'za poslední 3 měsíce', 'list'),
    tile('Hodin tréninku za týden', num(f.hours_per_week, 1), null, 'za poslední 3 měsíce', 'clock'),
    tile('Intenzivní minuty za týden', f.intensity_per_week == null ? '–' : num(f.intensity_per_week), null, 'podle Garminu, 3 měsíce', 'flame'),
    tile('Kroky za den', f.steps_per_day == null ? '–' : num(f.steps_per_day), null, 'za poslední 3 měsíce', 'steps'),
  ];
  if (f.share) tiles.push(tile('Čas na běhu a na síle', `${f.share.run} % / ${f.share.strength} %`, null, null, 'pulse'));
  out.push(h('section', { class: 'card profile-hero' },
    h('p', { class: 'hero-lbl' }, icon('user', 14), 'Tvůj profil pohybu', cov && infoTip(coverageText(cov), 'Z jakých dat')),
    h('h2', { class: 'rec-title big' }, a.label),
    h('p', { class: 'advice' }, a.mix ? `${a.description} Zaměření: ${a.mix}.` : a.description),
    h('div', { class: 'chips' }, whoChip('Garmin minuty aspoň 150 týdně', a.who.aerobic), whoChip('Aspoň 2 silové dny týdně', a.who.strength)),
    h('details', { class: 'why' }, h('summary', {}, 'Čísla a vysvětlení'),
      h('div', { class: 'tiles', style: 'margin-top:10px' }, tiles),
      h('p', { class: 'note' }, 'Štítky nahoře ukazují poslední 4 týdny. Garmin měří pohyb po svém, jeho minuty se proto nemusí přesně shodovat s doporučením. Typ a čísla níže jsou za poslední 3 měsíce.'),
      a.framework_note && h('p', { class: 'note' }, a.framework_note),
      cov && h('p', { class: 'note' }, coverageText(cov)))),
    cov && cov.reasons.length > 0 && h('p', { class: 'conf-warn', role: 'note' }, icon('info', 16), h('span', {}, `Data nemusí být spolehlivá. ${cov.reasons.join(' ')}`)));

  out.push(personalCard(p.personal));
  out.push(h('div', { class: 'grid2' }, p.dimensions.map(dimensionCard)));

  if (p.recommendations.length) {
    const top = p.recommendations.slice(0, 3), rest = p.recommendations.slice(3);
    out.push(h('section', { class: 'card' }, h('header', { class: 'card-h' }, h('div', { class: 'dim-t' }, icon('sparkle', 20, 'dim-ico'),
      h('div', {}, h('h3', {}, 'Na čem zapracovat', infoTip('Obecná doporučení seřazená podle důležitosti, žádná lékařská rada.', 'Na čem zapracovat'))))),
      h('ol', { class: 'recs' }, top.map(recItem)),
      rest.length > 0 && h('details', { class: 'why' }, h('summary', {}, `Další doporučení (${rest.length})`), h('ol', { class: 'recs', style: '--start:3' }, rest.map(recItem)))));
  }
  if (p.strengths.length) {
    out.push(h('section', { class: 'card' }, h('header', { class: 'card-h' }, h('h3', {}, 'Co ti jde')),
      h('div', { class: 'pills' }, p.strengths.map((x) => h('span', { class: 'pill' }, h('span', { class: 'chip good', 'aria-hidden': 'true' }, '✓'), x)))));
  }
  out.push(dataCard(p.feedback));
  out.push(h('section', { class: 'card adv' }, h('details', { class: 'why open-title' }, h('summary', {}, 'Obecné tipy a poznámky k datům'),
    h('ul', { class: 'plain' }, p.general_tips.map((x) => h('li', {}, x))),
    h('div', { class: 'note' }, p.notes.map((x) => h('p', {}, x))))));
  return h('div', { class: 'stack' }, out);
}

/* ---------- směrování, synchronizace ---------- */
const view = $('#view');
let trendDays = 30, renderId = 0;

async function render() {
  const tab = (location.hash || '#today').slice(1);
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const mine = ++renderId;
  hideTipNow();
  view.classList.add('loading');     // staré vykreslení zůstane, jen zesvětlá
  try {
    let content;
    if (tab === 'activities') content = await viewActivities();
    else if (tab === 'profile') content = await viewProfile();
    else if (tab === 'trends') {
      const sel = h('select', { id: 'rangeSel', 'aria-label': 'Období' }, [[14, '14 dní'], [30, '30 dní'], [90, '90 dní'], [180, '180 dní'], [365, 'Rok'], [730, '2 roky']]
        .map(([v, l]) => h('option', { value: v, selected: v === trendDays }, l)));
      sel.addEventListener('change', () => { trendDays = Number(sel.value); render(); });
      content = await viewTrends(trendDays, h('div', { class: 'row-filters' }, h('label', { for: 'rangeSel' }, 'Období grafů'), sel));
    } else content = await viewToday();
    if (mine !== renderId) return;
    view.replaceChildren(content);
    // Čtečka obrazovky dostane jen krátké oznámení, ne celý obsah stránky.
    const label = { today: 'Dnes', activities: 'Aktivity', trends: 'Trendy', profile: 'Profil' }[tab] || 'Dnešek';
    document.title = `${label} · Sportify`;
    $('#live').textContent = `Načteno: ${label}`;
  } catch (e) {
    if (mine === renderId) view.replaceChildren(h('p', { class: 'empty' }, `Data se nepodařilo načíst. ${e.message}`));
  } finally {
    if (mine === renderId) { view.classList.remove('loading'); syncStatus(); }
  }
}

function showBanner(health) {
  const el = $('#banner');
  if (!health || health.level === 'ok') { el.hidden = true; el.replaceChildren(); return; }
  el.className = `banner ${health.level}`;
  el.title = health.detail || '';
  el.replaceChildren(icon(health.level === 'error' ? 'info' : 'sync', 16), h('span', {}, health.text));
  el.hidden = false;
}
// Po ruční synchronizaci, která nepřinesla dnešní data, zůstane vysvětlení, proč je přehled starší (sync proběhl, ale Garmin nic novějšího nemá).
let syncNote = null;
async function syncStatus() {
  try {
    const st = await api('/api/sync/status');
    showBanner(syncNote || st.health);
    if (st.finished_at) {
      const when = new Date(st.finished_at).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
      $('#syncInfo').textContent = `${st.ok ? 'Synchronizováno' : 'Sync s chybou'}: ${when}`;
      $('#syncInfo').title = st.message || '';
    } else if (st.status === 'never') $('#syncInfo').textContent = 'Zatím nesynchronizováno';
    return st;
  } catch { return null; }
}
function setSyncLabel(text, spinning) {
  $('#syncBtn').replaceChildren(icon('sync', 15, spinning ? 'spin' : ''), h('span', { class: 'tl' }, ' ' + text));
}
setSyncLabel('Synchronizovat', false);
// Tooltip tlačítka ukazuje, kdy se naposledy synchronizovalo.
(() => {
  const btn = $('#syncBtn');
  const show = (ev) => {
    const r = btn.getBoundingClientRect();
    const info = $('#syncInfo').textContent || 'Zatím nesynchronizováno';
    showTip(ev.clientX || r.left + r.width / 2, ev.clientY || r.top, 'Synchronizovat', `${info}\nKlikni pro stažení nových dat.`);
  };
  btn.addEventListener('pointerenter', show); btn.addEventListener('pointermove', show);
  btn.addEventListener('pointerleave', hideTip); btn.addEventListener('focus', show); btn.addEventListener('blur', hideTip);
})();
$('#syncBtn').addEventListener('click', async () => {
  const btn = $('#syncBtn'), before = (await syncStatus())?.finished_at;
  btn.disabled = true; setSyncLabel('Synchronizuji…', true);
  try {
    try {
      await api('/api/sync?days=7', { method: 'POST' });
    } catch (e) {
      showBanner({ level: 'error', text: e.message });
      return;
    }
    // Synchronizace běží na GitHubu, než se rozběhne a doběhne, trvá to obvykle 1 až 3 minuty.
    for (let i = 0; i < 60; i++) {                 // nejdéle 5 minut
      await new Promise((r) => setTimeout(r, 5000));
      const st = await syncStatus();
      if (st && st.finished_at && st.finished_at !== before) break;
    }
    const done = await syncStatus();
    const latest = done && done.latest_day;
    syncNote = latest && latest < todayIso() && done.ok
      ? { level: 'stale', text: `Synchronizace proběhla, ale Garmin zatím nemá data za dnešek (poslední jsou z ${dayLong(latest).replace(/\.$/, '')}). Otevři aplikaci Garmin Connect, nech hodinky synchronizovat a za chvíli zkus znovu.` }
      : null;
    await render();
  } finally { btn.disabled = false; setSyncLabel('Synchronizovat', false); }
});

window.addEventListener('hashchange', render);
syncStatus();
render();

// ikony v hlavičce (navigace je ve statickém HTML)
document.querySelectorAll('nav a').forEach((a) => {
  const label = a.textContent.trim();
  a.replaceChildren(icon({ today: 'home', activities: 'list', trends: 'chart', profile: 'user' }[a.dataset.tab], 16), h('span', { class: 'tl nl' }, label));
  hoverTip(a, label, '');
});

/* ---------- přepínač zobrazení: podrobné / kompaktní ---------- */
(function initMode() {
  const KEY = 'sportify_mode';
  const apply = (mode) => { document.body.classList.toggle('compact', mode === 'compact'); };
  let mode = store.get(KEY) === 'compact' ? 'compact' : 'detail';
  apply(mode);
  const mkBtn = (m, label, ic) => {
    const b = h('button', { type: 'button', class: 'seg', 'aria-pressed': String(mode === m), 'data-mode': m, 'data-label': label, 'aria-label': label }, icon(ic, 15), label);
    b.addEventListener('click', () => {
      mode = m; store.set(KEY, m); apply(m);
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.mode === m)));
      $('#live').textContent = m === 'compact' ? 'Kompaktní zobrazení' : 'Podrobné zobrazení';
    });
    return b;
  };
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Způsob zobrazení' }, mkBtn('detail', 'Podrobné', 'list'), mkBtn('compact', 'Kompaktní', 'sparkle'));
  $('.sync').prepend(seg);
})();
