'use strict';
/* Obrazovky a navigace. Data přicházejí z data.js (api), prvky rozhraní z ui.js. */

/* ---------- mezipaměť dotazů: přepínání záložek je okamžité, stažení dolů ji vyprázdní ---------- */
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();
function get(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  const promise = api(path).catch((e) => { cache.delete(path); throw e; });
  cache.set(path, { at: Date.now(), promise });
  return promise;
}
const invalidate = () => cache.clear();
async function send(path, method, body) {
  await api(path, { method, body: JSON.stringify(body) });
  invalidate();
}

/* ---------- společné části ---------- */
function largeTitle(title, { kicker, aside, right } = {}) {
  return h('div', { class: 'large-title' },
    h('div', {}, kicker && h('span', { class: 'kicker' }, kicker), h('h1', {}, title)),
    right || (aside && h('span', { class: 'aside' }, aside)));
}
function sectionHead(text, right) {
  return h('div', { class: 'section-head' }, h('h2', { class: 'h2' }, text), right);
}
function banner(health) {
  if (!health || health.level === 'ok') return null;
  const cls = health.level === 'error' ? 'error' : health.level === 'info' ? 'info' : '';
  return h('div', { class: `banner ${cls}`, role: 'status' }, icon(health.level === 'error' ? 'warn' : health.level === 'info' ? 'info' : 'sync', 18), h('span', {}, health.text));
}
const disclaimer = () => h('p', { class: 'foot' }, 'Orientační informace z tvých dat, ne lékařská rada. Při bolesti, nemoci nebo neobvyklých hodnotách se poraď s lékařem.');
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const longDate = () => cap(new Date().toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' }));
const timeOf = (iso) => new Date(iso).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
const whenOf = (iso) => new Date(iso).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const NOT_TRAINING = new Set(['walking', 'yoga']);
const stat = (label, value, extra) => h('div', { class: 'stat' }, h('span', { class: 's-l' }, label), h('span', { class: 's-v' }, value), extra);

/* ================= DNES ================= */
const PART_LABELS = { sleep: 'Spánek', body_battery: 'Body Battery', resting_hr: 'Klidový tep', hrv: 'HRV' };
const PART_ICON = { sleep: 'moon', body_battery: 'battery', resting_hr: 'heart', hrv: 'pulse' };
const scoreTone = (v) => (v >= 75 ? 'good' : v >= 50 ? 'warn' : 'crit');
const scoreLabel = (v) => (v >= 75 ? 'Odpočatý, zvládneš zátěž' : v >= 50 ? 'Střední připravenost' : 'Tělo potřebuje klid');

function readinessSheet(r) {
  const mark = { good: 'good', ok: '', bad: 'crit' };
  sheet(r.headline || 'Proč tohle skóre',
    h('section', { class: 'card' }, h('div', { class: 'meters' }, Object.entries(r.parts).map(([k, v]) => {
      const info = (r.parts_info || []).find((x) => x.key === k);
      return meter({ name: PART_LABELS[k] || k, value: v, ic: PART_ICON[k], tone: scoreTone(v), desc: info ? [info.verdict, info.reason].filter(Boolean).join(' ') : null });
    }))),
    (r.reasons || []).length > 0 && h('section', { class: 'card' }, h('ul', { class: 'checks' }, r.reasons.map((x) =>
      h('li', {}, h('span', { class: `dot ${mark[x.tone] || ''}`, style: 'margin-top:6px' }), h('span', {}, x.text))))),
    h('p', { class: 'note' }, 'Skóre je průměr dostupných složek, každá 0 až 100. Spánek a HRV se berou jen z dneška a včerejška.'));
}

function recSheet(rec) {
  const parts = [];
  if (rec.choice) parts.push(h('p', { class: 'sheet-text' }, rec.choice));
  if (rec.detail) parts.push(h('p', { class: 'sheet-text' }, rec.detail));
  if ((rec.tips || []).length) parts.push(h('h3', { class: 'h2' }, 'Tipy'), h('section', { class: 'card' }, h('ul', { class: 'plain-list' }, rec.tips.map((x) => h('li', {}, x)))));
  if ((rec.reasons || []).length) parts.push(h('h3', { class: 'h2' }, 'Proč právě tohle'), h('section', { class: 'card' }, h('ul', { class: 'plain-list' }, rec.reasons.map((x) => h('li', {}, x)))));
  sheet(rec.title, parts);
}

function planChips(plan) {
  if (!plan) return null;
  const why = plan.why || {};
  const items = [];
  const chip = (content, title, text) => h('button', { type: 'button', class: 'plan-chip', onclick: () => sheet(title, h('p', { class: 'sheet-text' }, text)) }, content);
  if (plan.minutes) items.push(chip([icon('clock', 16), `${plan.minutes} min`], 'Proč právě tolik', why.minutes || `${plan.minutes} minut`));
  if (plan.km) items.push(chip([icon('route', 16), `${plan.km} km`], 'Proč právě tolik', why.km || `${plan.km} km`));
  if (plan.intervals) items.push(chip([icon('pulse', 16), plan.intervals], 'Jak na to', why.intervals || plan.intervals));
  if (plan.hr) items.push(chip([icon('heart', 16), `tep ${plan.hr}`], 'Proč právě tenhle tep', why.hr || `tep ${plan.hr}`));
  if (plan.intensity) {
    const { level, label } = plan.intensity;
    const help = { 1: 'Velmi nenáročné, stačí chůze nebo lehký pohyb.', 2: 'Klidné tempo, při kterém se dá povídat.',
      3: 'Znatelná námaha, kterou zvládáš bez vyčerpání.', 4: 'Náročné, počítej s větší únavou a potřebou odpočinku.' }[level];
    items.push(chip([h('span', { class: 'ibars', role: 'img', 'aria-label': `Intenzita ${level} ze 4` }, [1, 2, 3, 4].map((i) => h('i', { class: i <= level ? 'on' : '' }))), cap(label)],
      'Proč právě tahle intenzita', why.intensity || help));
  }
  return items.length ? h('div', { class: 'plan' }, items) : null;
}

function heroCard(t) {
  const r = t.readiness, rec = t.recommendation, fb = t.feedback || {};
  const hasScore = r.score != null;
  const card = h('section', { class: `hero${hasScore ? ' tappable' : ''}` });
  // Vlevo jen skóre, vedle plán na dnes. Klepnutí kamkoli do karty (mimo tlačítka) otevře vysvětlení skóre.
  const planHead = h('span', { class: 'ready-txt' },
    h('span', { class: 'eyebrow' }, 'Plán na dnes'),
    h('span', { class: 'plan-title' }, rec ? rec.title : (r.headline || scoreLabel(r.score))));
  if (!hasScore) card.append(h('div', {}, h('p', { class: 'eyebrow' }, 'Připravenost'), h('p', { class: 'lead', style: 'margin-top:6px' }, r.advice)), rec && planHead);
  else {
    card.append(h('button', { type: 'button', class: 'ready', onclick: () => readinessSheet(r),
      'aria-label': `Připravenost ${r.score} ze 100${rec ? `, plán na dnes: ${rec.title}` : ''}. Zobrazit vysvětlení skóre` },
      ring(r.score, scoreTone(r.score), 'Připravenost'), planHead));
    card.addEventListener('click', (e) => { if (!e.target.closest('button, a')) readinessSheet(r); });
  }
  if (!rec) return card;
  const act = async (el, path, body, msg) => {
    el.disabled = true;
    try { await send(path, 'POST', body); toast(msg); render(); } catch { toast('Nepodařilo se uložit. Zkontroluj připojení.'); el.disabled = false; }
  };
  const thumb = (up) => {
    const ic = icon('thumb', 20);
    if (!up) ic.style.transform = 'rotate(180deg)';
    const el = h('button', { type: 'button', class: 'hero-icon', 'aria-pressed': String(fb.today === up), 'aria-label': up ? 'Doporučení mi sedí' : 'Doporučení mi nesedí' }, ic);
    el.addEventListener('click', () => act(el, '/api/feedback', { helpful: up, kind: rec.kind }, 'Díky, zapsáno.'));
    return el;
  };
  const unwell = h('button', { type: 'button', class: 'hero-link', 'aria-pressed': String(Boolean(t.unwell)) }, t.unwell ? 'Necítíš se dobře · vrátit běžné doporučení' : 'Necítím se dobře');
  unwell.addEventListener('click', () => act(unwell, '/api/unwell', { on: !t.unwell }, t.unwell ? 'Doporučení je zase podle dat.' : 'Dnes odpočívej. Doporučení je změněné na odpočinek.'));
  card.append(
    h('div', { style: 'display:flex;flex-direction:column;gap:12px' },
      planChips(rec.plan),
      h('div', { class: 'hero-actions', style: 'margin-top:4px' },
        h('button', { type: 'button', class: 'hero-btn', onclick: () => recSheet(rec) }, 'Jak na to a proč'), thumb(true), thumb(false)),
      unwell));
  return card;
}

// Dnešní hodnoty v jedné kartě. Klepnutí otevře panel s historií a grafem.
const METRICS = {
  steps: { title: 'Kroky', ic: 'steps', info: 'Kolik kroků jsi každý den udělal.', bars: true, src: 'daily', val: (r) => r.steps || 0, per: 'za den',
    fmt: (v) => (v >= 10000 ? `${num(v / 1000, 1)} tis.` : num(v)), full: (v) => num(v), hi: 'Nejvíc', lo: 'Nejmíň', better: 'up',
    extra: (r) => [r.calories != null && ['Kalorie za den', `${num(r.calories)} kcal`]] },
  rhr: { title: 'Klidový tep', ic: 'heart', info: 'Nižší klidový tep bývá známkou odpočatého těla.', src: 'daily', val: (r) => r.resting_hr, per: 'za den',
    fmt: (v) => num(v), full: (v) => `${num(v, 1)} tepů/min`, hi: 'Nejvyšší', lo: 'Nejnižší', better: 'down' },
  sleep: { title: 'Spánek', ic: 'moon', info: 'Kolik hodin jsi spal každou noc.', src: 'sleep', val: (r) => (r.sleep_seconds == null ? null : r.sleep_seconds / 3600), per: 'za noc',
    fmt: (v) => `${num(v, 1)} h`, full: (v) => fmtDur(v * 3600), hi: 'Nejdéle', lo: 'Nejkratší', better: 'up',
    extra: (r) => [['Hluboký', fmtDur(r.deep_seconds)], ['Lehký', fmtDur(r.light_seconds)], ['REM', fmtDur(r.rem_seconds)], ['Vzhůru', fmtDur(r.awake_seconds)], r.sleep_score != null && ['Skóre spánku', num(r.sleep_score)]] },
  bb: { title: 'Body Battery', ic: 'battery', info: 'Jak dobře ses přes noc nabil (0 až 100), hodnota při probuzení.', src: 'daily', val: (r) => r.body_battery_at_wake, per: 'ráno',
    fmt: (v) => num(v), full: (v) => num(v), min: 0, max: 100, hi: 'Nejvyšší', lo: 'Nejnižší', better: 'up',
    extra: (r) => [['Po probuzení', num(r.body_battery_at_wake)], ['Nejvyšší za den', num(r.body_battery_high)], ['Nejnižší za den', num(r.body_battery_low)]] },
  stress: { title: 'Stres', ic: 'stress', info: 'Průměrný stres, který ti hodinky během dne naměřily (0 až 100).', src: 'daily', val: (r) => (r.avg_stress == null || r.avg_stress < 0 ? null : r.avg_stress), per: 'za den',
    fmt: (v) => num(v), full: (v) => num(v), hi: 'Nejvyšší', lo: 'Nejnižší', better: 'down' },
};
const METRIC_PERIODS = [[1, 'Dnes'], [30, 'Měsíc'], [90, '3 měs.'], [365, 'Rok']];
const stressLabel = (v) => (v <= 25 ? ['klid', 'good'] : v <= 50 ? ['nízký', 'good'] : v <= 75 ? ['střední', 'warn'] : ['vysoký', 'crit']);

function metricSheet(key) {
  const m = METRICS[key];
  let period = Number(store.get('sportify_metric_period')) || 30;
  if (!METRIC_PERIODS.some(([d]) => d === period)) period = 30;
  const area = h('div', { class: 'screen' }, h('p', { class: 'note' }, 'Načítám…'));
  sheet(m.title, seg(METRIC_PERIODS, period, (v) => { period = v; store.set('sportify_metric_period', String(v)); paint(); }, 'Období'), area, h('p', { class: 'note' }, m.info));
  const mini = (label, value) => h('div', { class: 'mini' }, h('span', { class: 'ml' }, label), h('span', { class: 'mv' }, value));
  async function paint() {
    let rows;
    try { rows = await get(`/api/${m.src}?days=3650`); } catch (e) { area.replaceChildren(h('p', { class: 'empty' }, `Data se nepodařilo načíst. ${e.message}`)); return; }
    const pts = rows.map((r) => ({ day: r.date, value: m.val(r) }));
    const known = pts.filter((p) => p.value != null);
    if (period === 1) {
      const lastIdx = pts.map((q) => q.value != null).lastIndexOf(true);
      if (lastIdx < 0) { area.replaceChildren(h('p', { class: 'empty' }, 'Zatím nejsou data.')); return; }
      const last = pts[lastIdx], r = rows[lastIdx];
      const avg30 = mean(known.filter((q) => q.day !== last.day && q.day > isoDaysAgo(30)).map((q) => q.value));
      const stats = [mini(relDay(last.day), m.full(last.value))];
      if (avg30 != null) {
        stats.push(mini('Obvykle (30 dní)', m.full(avg30)));
        const pct = avg30 ? Math.round(((last.value - avg30) / avg30) * 100) : 0;
        stats.push(mini('Oproti obvyklému', m.bars && last.day === todayIso() ? 'den ještě běží' : Math.abs(pct) < 3 ? 'zhruba stejně' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`));
      }
      (m.extra ? m.extra(r) : []).filter((x) => x && x[1] !== '–').forEach(([l, v]) => stats.push(mini(l, v)));
      area.replaceChildren(h('div', { class: 'minis two' }, stats));
      return;
    }
    const sel = pts.filter((p) => p.day > isoDaysAgo(period));
    const vals = sel.filter((p) => p.value != null).map((p) => p.value);
    const parts = [];
    if (vals.length) parts.push(h('div', { class: 'minis two' }, mini('Průměr', m.full(mean(vals))), mini(m.hi, m.full(Math.max(...vals))), mini(m.lo, m.full(Math.min(...vals))), mini('Dní s daty', num(vals.length))));
    const aria = `${m.title}, ${period} dní`;
    parts.push(m.bars
      ? chartCard({ title: m.title, draw: (p, ro) => drawBars(p, ro, { aria, fmt: m.fmt, data: sel.map((q) => ({ label: dayLabel(q.day), value: q.value || 0, tip: dayLong(q.day) })) }),
          table: { cols: ['Datum', m.title], rows: sel.slice().reverse().map((q) => [dayLong(q.day), num(q.value)]) } })
      : chartCard({ title: m.title, draw: (p, ro) => drawLine(p, ro, { aria, fmt: m.fmt, points: sel, min: m.min, max: m.max }),
          table: { cols: ['Datum', m.title], rows: sel.slice().reverse().map((q) => [dayLong(q.day), q.value == null ? '–' : num(q.value, 1)]) } }));
    area.replaceChildren(...parts);
  }
  paint();
}

function vitalsCard(t, recentDaily) {
  const { daily, sleep, readiness: r } = t;
  if (!daily) return null;
  const open = (k) => () => metricSheet(k);
  const label = (ic, text) => h('span', { class: 'v-label' }, icon(ic, 15), text);
  const last7 = recentDaily.slice(-7);
  const maxSteps = Math.max(1, ...last7.map((x) => x.steps || 0));
  const spark = h('div', { class: 'spark', 'aria-hidden': 'true' }, last7.map((x, i) => h('i', { class: i === last7.length - 1 ? 'on' : '', style: `height:${Math.max(3, Math.round(((x.steps || 0) / maxSteps) * 22))}px` })));
  const base = r.rhr_baseline_30d;
  const rhrSub = base == null || daily.resting_hr == null ? h('span', { class: 'v-sub' }, 'tepů/min')
    : h('span', { class: `v-sub ${daily.resting_hr <= base ? 'good' : daily.resting_hr > base + 3 ? 'crit' : ''}` },
      `obvykle ${num(base, 1)} · ${daily.resting_hr < base - 0.5 ? 'o něco níž' : daily.resting_hr > base + 0.5 ? 'výš' : 'stejně'}`);
  const bb = daily.body_battery_at_wake ?? daily.body_battery_high;
  const stress = daily.avg_stress != null && daily.avg_stress >= 0 ? daily.avg_stress : null;
  const [sl, st] = stress == null ? ['', ''] : stressLabel(stress);
  return h('section', { class: 'vitals' },
    h('button', { type: 'button', class: 'vital', onclick: open('steps') }, label('steps', 'Kroky'), h('span', { class: 'v-val' }, num(daily.steps)), spark),
    h('button', { type: 'button', class: 'vital', onclick: open('rhr') }, label('heart', 'Klidový tep'), h('span', { class: 'v-val' }, num(daily.resting_hr), ' ', h('small', {}, 'tepů/min')), rhrSub),
    h('button', { type: 'button', class: 'vital', onclick: open('sleep') }, label('moon', 'Spánek'), h('span', { class: 'v-val' }, sleep ? fmtDur(sleep.sleep_seconds).replace(' min', '') : '–'),
      h('span', { class: 'v-sub' }, sleep ? (sleep.sleep_score != null ? `skóre ${num(sleep.sleep_score)}` : 'poslední noc') : 'za poslední noc nic')),
    h('button', { type: 'button', class: 'vital', onclick: open('bb') }, label('battery', 'Body Battery'), h('span', { class: 'v-val' }, num(bb)),
      h('div', { class: 'mini-track' }, h('div', { style: `width:${Math.max(0, Math.min(100, bb || 0))}%` }))),
    h('button', { type: 'button', class: 'vital wide', onclick: open('stress') }, label('stress', 'Stres během dne'),
      h('span', { style: 'display:flex;align-items:center;gap:8px' }, h('span', { class: 'v-val', style: 'font-size:20px' }, stress == null ? '–' : num(stress)), sl && h('span', { class: `chip ${st}` }, sl))));
}

const GOAL_LABELS = { sessions: 'Tréninky', run_km: 'Běh', strength: 'Silové tréninky' };
const GOAL_FULL = { sessions: 'Tréninků týdně', run_km: 'Kilometrů běhu týdně', strength: 'Silových tréninků týdně' };
const GOAL_UNITS = { sessions: '', run_km: ' km', strength: '' };
const GOAL_LIMITS_UI = { sessions: [1, 14], run_km: [1, 300], strength: [1, 14] };

function goalsSheet(goals) {
  const current = Object.fromEntries(goals.map((g) => [g.key, g.target]));
  const inputs = {};
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const lines = Object.entries(GOAL_FULL).map(([k, label]) => {
    const [lo, hi] = GOAL_LIMITS_UI[k];
    inputs[k] = h('input', { type: 'number', inputmode: 'decimal', min: lo, max: hi, step: 'any', value: current[k] ?? '', placeholder: 'bez cíle', 'aria-label': label });
    return h('div', { class: 'goal-line' }, h('label', {}, label), inputs[k],
      h('button', { type: 'button', class: 'info-btn', 'aria-label': `Smazat cíl ${label}`, onclick: () => { inputs[k].value = ''; } }, icon('close', 16)));
  });
  const save = h('button', { type: 'button', class: 'btn primary block' }, 'Uložit cíle');
  const { close } = sheet('Týdenní cíle', h('section', { class: 'card form' }, lines), err, save,
    h('p', { class: 'note' }, 'Prázdné pole cíl smaže. Týden začíná v pondělí, chůze a jóga se do tréninků nepočítají.'));
  save.addEventListener('click', async () => {
    save.disabled = true; err.hidden = true;
    try {
      for (const k of Object.keys(GOAL_FULL)) {
        const raw = String(inputs[k].value).replace(',', '.').trim();
        const target = raw === '' ? null : Number(raw);
        if (target === (current[k] ?? null)) continue;
        await api(`/api/goals/${k}`, { method: 'PUT', body: JSON.stringify({ target }) });
      }
      invalidate(); close(); toast('Cíle uložené.'); render();
    } catch (e) { err.textContent = e instanceof UserError ? `${e.message}.` : 'Uložení se nepodařilo.'; err.hidden = false; save.disabled = false; }
  });
}

function weekCard(w, acts) {
  const monday = parseDay(w.week_start);
  const trainedDays = new Set(acts.filter((a) => !NOT_TRAINING.has(a.type_key) && a.start_time.slice(0, 10) >= w.week_start).map((a) => a.start_time.slice(0, 10)));
  const days = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map((label, i) => {
    const d = new Date(monday); d.setDate(d.getDate() + i);
    const iso = isoOf(d), done = trainedDays.has(iso);
    return h('div', { class: 'wd' }, label, h('span', { class: `dot-day${done ? ' done' : ''}${iso === todayIso() ? ' today' : ''}`, role: 'img', 'aria-label': `${label}: ${done ? 'trénink' : 'bez tréninku'}` }, done && icon('check', 16)));
  });
  const a = w.this, b = w.previous;
  const goals = w.goals.length
    ? h('div', { class: 'meters' }, w.goals.map((g) => meter({ name: GOAL_LABELS[g.key], value: g.value, max: g.target, tone: g.key === 'run_km' ? 'run' : g.value >= g.target ? 'good' : '',
        text: `${num(g.value, 1)} / ${num(g.target, 1)}${GOAL_UNITS[g.key]}` })))
    : null;
  return h('section', { class: 'card stack' },
    h('div', { class: 'card-h' }, h('h2', { class: 'h2' }, 'Tento týden'), h('button', { type: 'button', class: 'link', onclick: () => goalsSheet(w.goals) }, w.goals.length ? 'Cíle' : 'Nastavit cíl')),
    h('div', { class: 'week-days' }, days),
    goals,
    h('div', { class: 'stats3', style: 'padding-top:14px;border-top:1px solid var(--sep)' },
      stat('Tréninky', num(a.sessions), h('span', { class: 'note' }, `minule ${num(b.sessions)}`)),
      stat('Aktivní čas', fmtDur0(a.active_seconds), h('span', { class: 'note' }, `minule ${fmtDur0(b.active_seconds)}`)),
      stat('Běh', [num(a.run_km, 1), h('small', {}, ' km')], h('span', { class: 'note' }, `minule ${num(b.run_km, 1)} km`))));
}

function activityRow(a) {
  const dist = a.distance_m > 50 ? `${num(a.distance_m / 1000, a.distance_m >= 10000 ? 1 : 2)} km` : null;
  const extra = isRun(a.type_key) && dist ? ` · ${fmtDur(a.duration_s)} · ${fmtPace(a.duration_s / 60 / (a.distance_m / 1000))}` : '';
  return h('a', { class: 'row', href: `#activity/${a.id}` },
    h('span', { class: `r-ico ${typeTone(a.type_key)}` }, icon(typeIcon(a.type_key), 20)),
    h('span', { class: 'r-main' }, h('span', { class: 'r-title' }, a.name || typeLabel(a.type_key)),
      h('span', { class: 'r-sub' }, `${cap(relDay(a.start_time))} · ${a.start_time.slice(11, 16)}${extra}`)),
    h('span', { class: 'r-val' }, dist || fmtDur(a.duration_s)));
}

async function viewToday() {
  const [t, acts, week, daily] = await Promise.all([get('/api/today'), get('/api/activities?limit=30'), get('/api/week').catch(() => null), get('/api/daily?days=30').catch(() => [])]);
  setTitle('Dnes');
  const out = [largeTitle('Dnes', { kicker: t.computed_at ? `${longDate()} · přepočteno ${timeOf(t.computed_at)}` : longDate() }), banner(syncNote || t.sync_health), heroCard(t)];
  if (t.daily) {
    out.push(vitalsCard(t, daily));
    if (t.daily.date !== todayIso()) out.push(h('p', { class: 'note', style: 'padding:0 4px;margin-top:-6px' }, `Poslední data jsou z ${relDay(t.daily.date).toLowerCase()}. Nech hodinky synchronizovat v Garmin Connect a pak tu stáhni nová data.`));
  }
  if (week) out.push(weekCard(week, acts));
  out.push(sectionHead('Poslední aktivity', h('a', { href: '#activities' }, 'Vše')));
  out.push(h('div', { class: 'list' }, acts.length ? acts.slice(0, 3).map(activityRow) : h('p', { class: 'empty' }, 'Zatím žádné aktivity.')));
  out.push(disclaimer());
  return out;
}

/* ================= AKTIVITY ================= */
const ACT_PERIODS = [[7, 'Týden'], [30, 'Měsíc'], [90, '3 měsíce'], [365, 'Rok']];
const ACT_CATS = {
  all: { label: 'Vše', test: () => true },
  run: { label: 'Běh', test: (a) => isRun(a.type_key) },
  strength: { label: 'Síla', test: (a) => a.type_key === 'strength_training' },
  other: { label: 'Ostatní', test: (a) => !isRun(a.type_key) && a.type_key !== 'strength_training' },
};
const ACT_PAGE = 20;
const actState = { period: Number(store.get('sportify_act_period')) || 365, cat: 'all', shown: ACT_PAGE };
if (!ACT_PERIODS.some(([d]) => d === actState.period)) actState.period = 365;

function strengthProgressCard(rows) {
  const cut1 = isoDaysAgo(28), cut2 = isoDaysAgo(56);
  const by = {};
  rows.forEach((r) => {
    const e = by[r.exercise] || (by[r.exercise] = { cur: { reps: 0, vol: 0, max: 0 }, prev: { reps: 0 } });
    if (r.day > cut1) { e.cur.reps += r.reps || 0; e.cur.vol += r.volume_kg || 0; e.cur.max = Math.max(e.cur.max, r.max_weight_kg || 0); }
    else if (r.day > cut2) e.prev.reps += r.reps || 0;
  });
  const list = Object.entries(by).filter(([, e]) => e.cur.reps || e.prev.reps).sort((x, y) => y[1].cur.reps - x[1].cur.reps).slice(0, 8);
  if (!list.length) return null;
  return [sectionHead('Silový pokrok', infoBtn('Silový pokrok', 'Opakování za poslední 4 týdny. Procenta porovnávají s předchozími 4 týdny. U cviků s vlastní vahou se váha neukazuje.')),
    h('div', { class: 'list' }, list.map(([name, e]) => h('div', { class: 'row' },
      h('span', { class: 'r-main' }, h('span', { class: 'r-title' }, exName(name)),
        h('span', { class: 'r-sub' }, [e.cur.max ? `max ${num(e.cur.max, 1)} kg` : null, e.cur.vol ? `objem ${num(e.cur.vol)} kg` : null].filter(Boolean).join(' · ') || 'vlastní váha')),
      h('span', { class: 'r-val' }, `${num(e.cur.reps)} opak.`, trendBadge(e.cur.reps, e.prev.reps)))))];
}

// Skládaný graf hodin: týden a měsíc po dnech, 3 měsíce po týdnech, rok po měsících.
function activityChart(list, period) {
  const buckets = [];
  const now = new Date();
  if (period <= 30) {
    for (let i = period - 1; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); buckets.push({ key: isoOf(d), label: dayLabel(isoOf(d)) }); }
  } else if (period === 90) {
    for (let i = 12; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i * 7 - ((d.getDay() + 6) % 7)); buckets.push({ key: isoOf(d), label: dayLabel(isoOf(d)) }); }
  } else {
    for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); buckets.push({ key: isoOf(d).slice(0, 7), label: d.toLocaleDateString('cs-CZ', { month: 'short' }).replace('.', '') }); }
  }
  const idx = (a) => {
    const day = a.start_time.slice(0, 10);
    if (period <= 30) return buckets.findIndex((b) => b.key === day);
    if (period === 90) { for (let i = buckets.length - 1; i >= 0; i--) if (day >= buckets[i].key) return i; return -1; }
    return buckets.findIndex((b) => b.key === day.slice(0, 7));
  };
  buckets.forEach((b) => { b.run = 0; b.str = 0; b.other = 0; });
  list.forEach((a) => {
    const i = idx(a); if (i < 0) return;
    const hrs = (a.duration_s || 0) / 3600;
    if (isRun(a.type_key)) buckets[i].run += hrs; else if (a.type_key === 'strength_training') buckets[i].str += hrs; else buckets[i].other += hrs;
  });
  const max = Math.max(0.5, ...buckets.map((b) => b.run + b.str + b.other));
  const px = (v) => (v > 0 ? Math.max(2, Math.round((v / max) * 72)) : 0);
  const labels = [buckets[0], buckets[Math.floor(buckets.length / 2)], buckets[buckets.length - 1]].map((b) => b.label);
  return h('div', {},
    h('div', { class: 'stack-chart', role: 'img', 'aria-label': `Hodiny pohybu ${period <= 30 ? 'po dnech' : period === 90 ? 'po týdnech' : 'po měsících'}` }, buckets.map((b) => h('div', { class: 'col' },
      h('i', { style: `height:${px(b.other)}px;background:var(--accent-faint)` }),
      h('i', { style: `height:${px(b.str)}px;background:var(--str-fill)` }),
      h('i', { style: `height:${px(b.run)}px;background:var(--run-fill)` })))),
    h('div', { class: 'axis-labels' }, labels.map((l) => h('span', {}, l))),
    h('div', { class: 'legend', style: 'margin-top:10px' },
      h('span', {}, h('i', { style: 'background:var(--run-fill)' }), 'Běh'), h('span', {}, h('i', { style: 'background:var(--str-fill)' }), 'Síla'),
      h('span', {}, h('i', { style: 'background:var(--accent-faint)' }), 'Ostatní'), h('span', { class: 'end' }, 'hodiny')));
}

async function viewActivities() {
  const [all, strengthRows] = await Promise.all([get('/api/activities?limit=500'), get('/api/strength/volume?weeks=12').catch(() => [])]);
  setTitle('Aktivity');
  const root = h('div', { class: 'screen', style: 'padding:0' });
  const day = (a) => a.start_time.slice(0, 10);
  const stats = (list) => ({ secs: list.reduce((x, a) => x + (a.duration_s || 0), 0), days: new Set(list.map(day)).size,
    km: list.filter((a) => isRun(a.type_key)).reduce((x, a) => x + (a.distance_m || 0) / 1000, 0) });
  const yearCount = all.filter((a) => day(a) > isoDaysAgo(365)).length;

  function paint() {
    const { period, cat } = actState;
    const cut = isoDaysAgo(period), prevCut = isoDaysAgo(period * 2);
    const cur = all.filter((a) => day(a) > cut), prev = all.filter((a) => day(a) > prevCut && day(a) <= cut);
    const sc = stats(cur), sp = stats(prev);
    const summary = h('section', { class: 'card stack' },
      h('div', { class: 'stats3' },
        stat('Aktivní čas', fmtDur0(sc.secs), trendBadge(sc.secs, sp.secs)),
        stat('Dny s pohybem', String(sc.days), trendBadge(sc.days, sp.days)),
        stat('Naběháno', [num(sc.km, sc.km >= 100 ? 0 : 1), h('small', {}, ' km')], trendBadge(sc.km, sp.km))),
      activityChart(cur, period),
      h('p', { class: 'note' }, 'Změna u čísel je proti předchozímu stejně dlouhému období.'));
    const pills = h('div', { class: 'pills', role: 'group', 'aria-label': 'Druh aktivity' }, Object.entries(ACT_CATS).map(([key, c]) =>
      h('button', { type: 'button', class: 'pill', 'aria-pressed': String(cat === key), onclick: () => { actState.cat = key; actState.shown = ACT_PAGE; paint(); } },
        c.label, h('span', { class: 'count' }, String(cur.filter(c.test).length)))));
    const items = cur.filter(ACT_CATS[cat].test);
    const groups = [];
    items.slice(0, actState.shown).forEach((a) => {
      const d = parseDay(a.start_time);
      const label = cap(d.toLocaleDateString('cs-CZ', d.getFullYear() === new Date().getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' }));
      if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
      groups[groups.length - 1].items.push(a);
    });
    const list = items.length
      ? groups.map((g, i) => [h('h3', { class: 'month-label' }, g.label),
          h('div', { class: 'list' }, g.items.map(activityRow),
            i === groups.length - 1 && items.length > actState.shown && h('button', { type: 'button', class: 'list-more', onclick: () => { actState.shown += ACT_PAGE; paint(); } }, `Zobrazit další (${items.length - actState.shown})`))])
      : h('div', { class: 'list' }, h('p', { class: 'empty' }, 'V tomto období tu nic není. Zkus delší období.'));
    root.replaceChildren(...[summary, pills, cat === 'strength' && strengthProgressCard(strengthRows), list].flat(Infinity).filter(Boolean));
  }
  paint();
  return [largeTitle('Aktivity', { kicker: `${yearCount} za poslední rok`, right: multisportBadge() }),
    h('div', { class: 'sticky-seg' }, seg(ACT_PERIODS, actState.period, (v) => { actState.period = v; actState.shown = ACT_PAGE; store.set('sportify_act_period', String(v)); paint(); }, 'Období')),
    root];
}

/* ---------- Multisport: vstupy za měsíc ---------- */
const MS_IN = ['v lednu', 'v únoru', 'v březnu', 'v dubnu', 'v květnu', 'v červnu', 'v červenci', 'v srpnu', 'v září', 'v říjnu', 'v listopadu', 'v prosinci'];
const msMonth = () => isoDaysAgo(0).slice(0, 7);
const msShift = (month, by) => { const [y, m] = month.split('-').map(Number); return isoOf(new Date(y, m - 1 + by, 1)).slice(0, 7); };
const msName = (month) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1, 1);
  return cap(d.toLocaleDateString('cs-CZ', y === new Date().getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' })); };
const vstupu = (n) => (n === 1 ? 'vstup' : n >= 2 && n <= 4 ? 'vstupy' : 'vstupů');

// Kolečko rozdělené na díly podle limitu. Každý využitý vstup obarví jeden díl.
function msRing(used, limit, size) {
  const R = 40, gap = limit > 1 ? 14 : 0, seg = 360 / limit;
  const pt = (deg) => { const a = (deg - 90) * Math.PI / 180; return `${(50 + R * Math.cos(a)).toFixed(2)} ${(50 + R * Math.sin(a)).toFixed(2)}`; };
  const arcs = Array.from({ length: limit }, (_, i) => {
    const a0 = i * seg + gap / 2, a1 = (i + 1) * seg - gap / 2;
    return s('path', { d: `M ${pt(a0)} A ${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(a1)}`, class: i < used ? 'on' : '' });
  });
  return h('span', { class: `ms-ring${used >= limit ? ' full' : ''}`, style: `width:${size}px;height:${size}px` },
    s('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }, arcs),
    h('span', { class: 'ms-val' }, String(used), h('small', {}, `/${limit}`)));
}

// Malé kolečko vpravo nahoře v Aktivitách. Načte se samo, aby nebrzdilo seznam aktivit.
function multisportBadge() {
  const btn = h('button', { type: 'button', class: 'ms-badge', 'aria-label': 'Multisport: načítám vstupy', onclick: () => multisportSheet(btn) },
    msRing(0, 4, 46), h('span', { class: 'ms-cap' }, 'Multisport'));
  refreshMsBadge(btn);
  return btn;
}
async function refreshMsBadge(btn) {
  try {
    const d = await api(`/api/multisport?month=${msMonth()}`);
    const used = d.visits.length, mi = Number(d.month.slice(5, 7)) - 1;
    btn.replaceChildren(msRing(used, d.limit, 46), h('span', { class: 'ms-cap' }, 'Multisport'));
    btn.setAttribute('aria-label', `Multisport: využito ${used} ze ${d.limit} vstupů ${MS_IN[mi]}. Otevřít přehled`);
  } catch {
    btn.replaceChildren(h('span', { class: 'ms-ring err', style: 'width:46px;height:46px' }, icon('warn', 18)), h('span', { class: 'ms-cap' }, 'Multisport'));
    btn.setAttribute('aria-label', 'Multisport: vstupy se nepodařilo načíst. Otevřít přehled');
  }
}

function multisportSheet(badge) {
  const sh = sheet('Multisport', h('p', { class: 'note' }, 'Načítám…'));
  let month = msMonth();
  const busy = (el, on) => { el.disabled = on; };

  async function add(day, el) {
    busy(el, true);
    try {
      await api('/api/multisport', { method: 'POST', body: JSON.stringify({ day }) });
      toast('Vstup zapsán.');
      await load();
      if (badge) refreshMsBadge(badge);
    } catch (e) { toast(e instanceof UserError ? e.message : 'Nepodařilo se uložit. Zkontroluj připojení.', 5000); busy(el, false); }
  }
  async function remove(v, el) {
    if (!confirm(`Smazat vstup ze dne ${parseDay(v.day).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long' })}?`)) return;
    busy(el, true);
    try {
      await api(`/api/multisport/${v.id}`, { method: 'DELETE' });
      toast('Vstup smazán.');
      await load();
      if (badge) refreshMsBadge(badge);
    } catch { toast('Nepodařilo se smazat. Zkontroluj připojení.'); busy(el, false); }
  }

  async function load() {
    let d;
    try { d = await api(`/api/multisport?month=${month}`); } catch (e) {
      sh.body.replaceChildren(h('p', { class: 'sheet-text' }, e instanceof UserError ? e.message : `Vstupy se nepodařilo načíst. ${e.message}`));
      return;
    }
    const used = d.visits.length, left = d.limit - used, mi = Number(month.slice(5, 7)) - 1;
    const isNow = month === msMonth();
    const today = isoDaysAgo(0);
    const nav = h('div', { class: 'ms-nav' },
      h('button', { type: 'button', class: 'icon-btn round', 'aria-label': 'Předchozí měsíc', onclick: () => { month = msShift(month, -1); load(); } }, icon('back', 18)),
      h('span', { class: 'ms-month' }, msName(month)),
      h('button', { type: 'button', class: 'icon-btn round', 'aria-label': 'Další měsíc', disabled: isNow, onclick: () => { month = msShift(month, 1); load(); } }, icon('chevron', 18)));
    const status = left > 0
      ? `${left === 1 ? 'Zbývá' : 'Zbývají'} ${left} ${vstupu(left)}.`
      : isNow ? `Všechny vstupy jsou využité. Nové přibudou 1. ${['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'][(mi + 1) % 12]}.`
        : 'Všechny vstupy byly využité.';
    const summary = h('div', { class: 'ms-summary' }, msRing(used, d.limit, 132),
      h('p', { class: 'ms-line' }, `Využito ${used} ze ${d.limit} vstupů ${MS_IN[mi]}`),
      h('p', { class: 'note' }, status));

    // Zápis: hlavní tlačítko pro dnešek, menší volba pro jiný den (když se zapomene).
    let actions;
    if (left <= 0) actions = h('div', { class: 'ms-locked' }, icon('lock', 16), 'Měsíc je vyčerpaný, další vstup zapsat nejde.');
    else if (month > today.slice(0, 7)) actions = null;
    else {
      const last = isNow ? today : isoOf(new Date(Number(month.slice(0, 4)), mi + 1, 0));
      const date = h('input', { type: 'date', class: 'ms-date', value: last, min: `${month}-01`, max: last, 'aria-label': 'Den vstupu' });
      const other = h('div', { class: 'ms-other', hidden: isNow }, date,
        h('button', { type: 'button', class: 'btn tinted', onclick: (e) => { if (date.value) add(date.value, e.currentTarget); } }, 'Zapsat'));
      actions = h('div', { class: 'ms-actions' },
        isNow && h('button', { type: 'button', class: 'btn primary block', onclick: (e) => add(today, e.currentTarget) }, icon('plus', 18), 'Využil jsem vstup dnes'),
        isNow && h('button', { type: 'button', class: 'link', style: 'align-self:center', onclick: (e) => { other.hidden = false; e.currentTarget.remove(); } }, 'Zapsat jiný den'),
        other);
    }

    const list = d.visits.length
      ? h('div', { class: 'list' }, d.visits.map((v) => h('div', { class: 'row' },
          h('span', { class: 'ms-dot' }, icon('check', 16)),
          h('span', { style: 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px' },
            h('span', { style: 'font-weight:600' }, cap(parseDay(v.day).toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' }))),
            h('span', { class: 'note' }, `zapsáno ${whenOf(v.created_at)}`)),
          h('button', { type: 'button', class: 'icon-btn round ms-del', 'aria-label': `Smazat vstup ze dne ${dayLabel(v.day)}`, onclick: (e) => remove(v, e.currentTarget) }, icon('trash', 17)))))
      : h('div', { class: 'list' }, h('p', { class: 'empty' }, `${msName(month)}: zatím žádný vstup.`));

    sh.body.replaceChildren(...[nav, summary, actions, h('h3', { class: 'h2' }, 'Zapsané vstupy'), list].filter(Boolean));
  }
  load();
}

/* ---------- detail aktivity ---------- */
function activityCharts(a) {
  const host = h('div', { class: 'screen', style: 'padding:0' }, h('p', { class: 'note', style: 'padding:0 4px' }, 'Načítám průběh…'));
  const tone = isRun(a.type_key) ? 'run' : '';
  get(`/api/activities/${a.id}/series`).then((sr) => {
    const mk = (key, title, fmt, extra = {}) => {
      const pts = sr[key].map(([t, v]) => ({ t, value: v }));
      return chartCard({ title, tone,
        draw: (p, ro) => drawLine(p, ro, { points: pts, numeric: true, xlabel: (q) => `${Math.round(q.t / 60)} min`, tipLabel: (q) => `${fmtClock(q.t)} od začátku`, fmt, aria: title, ...extra }),
        table: { cols: ['Čas', title], rows: pts.map((q) => [fmtClock(q.t), fmt(q.value)]) } });
    };
    const cards = [];
    if (sr.hr.length >= 2) cards.push(mk('hr', 'Tep v průběhu', (v) => num(v)));
    if (isRun(a.type_key) && sr.pace.length >= 2) cards.push(mk('pace', 'Tempo v průběhu', fmtPaceShort, { invert: true }));
    host.replaceChildren(...(cards.length ? cards : [h('p', { class: 'note', style: 'padding:0 4px' }, 'Hodinky pro tuto aktivitu neuložily průběh tepu ani tempa.')]));
  }).catch((e) => host.replaceChildren(h('p', { class: 'note', style: 'padding:0 4px' }, e instanceof UserError ? e.message : `Průběh se nepodařilo načíst. ${e.message}`)));
  return host;
}

const ZONES = [['Zóna 1', 'velmi lehká', 'var(--accent-faint)'], ['Zóna 2', 'lehká', '#93A3FF'], ['Zóna 3', 'aerobní', 'var(--accent)'], ['Zóna 4', 'tempová', 'var(--run-fill)'], ['Zóna 5', 'maximální', 'var(--crit)']];

async function viewActivity(id) {
  const { activity: a, exercises } = await get(`/api/activities/${id}`);
  setTitle(a.name || typeLabel(a.type_key), true);
  const start = new Date(a.start_time.replace(' ', 'T'));
  const when = `${start.toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' })}, ${a.start_time.slice(11, 16)}`;
  const hasDist = a.distance_m > 50;
  const durParts = fmtDur(a.duration_s).match(/^(?:(\d+) h )?(\d+) min$/);
  const big = hasDist ? [num(a.distance_m / 1000, 2), 'km'] : durParts ? (durParts[1] ? [`${durParts[1]}:${durParts[2]}`, 'h'] : [durParts[2], 'min']) : ['–', ''];
  const cells = [];
  if (hasDist) cells.push(stat('Čas', fmtDur(a.duration_s)));
  if (hasDist && isRun(a.type_key)) cells.push(stat('Tempo', [fmtPace(a.duration_s / 60 / (a.distance_m / 1000)).replace(' /km', ''), h('small', {}, ' /km')]));
  if (a.avg_hr) cells.push(stat('Tep', num(a.avg_hr)));
  if (a.max_hr) cells.push(stat('Max. tep', num(a.max_hr)));
  if (a.calories) cells.push(stat('Kalorie', num(a.calories)));
  if (a.elevation_gain_m) cells.push(stat('Nastoupáno', [num(a.elevation_gain_m), h('small', {}, ' m')]));
  if (a.training_load) cells.push(stat('Zátěž', num(a.training_load)));
  if (a.vo2max) cells.push(stat('VO2max', num(a.vo2max, 1)));
  if (a.total_sets != null) cells.push(stat('Série / opak.', `${num(a.active_sets ?? a.total_sets)} / ${num(a.total_reps)}`));
  const out = [
    h('section', { class: 'card act-hero' },
      h('div', { class: 'act-head' }, h('span', { class: `r-ico ${typeTone(a.type_key)}` }, icon(typeIcon(a.type_key), 24)),
        h('div', {}, h('h1', {}, a.name || typeLabel(a.type_key)), h('p', { class: 'sub' }, `${typeLabel(a.type_key)} · ${when}`))),
      h('div', { class: 'big-num' }, h('b', {}, big[0]), h('span', {}, big[1])),
      cells.length > 0 && h('div', { class: 'stats3 act-grid' }, cells),
      a.training_effect_label && h('p', { class: 'note' }, `Tréninkový efekt podle Garminu: ${a.training_effect_label.replace(/_/g, ' ').toLowerCase()}.`)),
    activityCharts(a),
  ];
  const zones = [a.hr_zone1_s, a.hr_zone2_s, a.hr_zone3_s, a.hr_zone4_s, a.hr_zone5_s].map((v) => v || 0);
  const total = zones.reduce((x, v) => x + v, 0);
  if (total > 0) {
    const used = ZONES.map((z, i) => ({ z, v: zones[i], pct: Math.round((zones[i] / total) * 100) })).filter((x) => x.v >= 30);
    const unused = ZONES.map((z, i) => (zones[i] >= 30 ? null : i + 1)).filter(Boolean);
    out.push(h('section', { class: 'card stack' }, h('h2', { class: 'h2' }, 'Tepové zóny'),
      h('div', { class: 'zone-bar', role: 'img', 'aria-label': used.map((x) => `${x.z[0]} ${x.pct} %`).join(', ') }, used.map((x) => h('i', { style: `width:${x.pct}%;background:${x.z[2]}` }))),
      h('div', {}, used.map((x) => h('div', { class: 'zone-row' }, h('i', { class: 'sw', style: `background:${x.z[2]}` }), h('span', { class: 'zn' }, `${x.z[0]} · ${x.z[1]}`),
        h('span', { class: 'zt' }, fmtDur(x.v) === '–' ? '0 min' : fmtDur(x.v)), h('span', { class: 'zp' }, `${x.pct} %`)))),
      unused.length > 0 && h('p', { class: 'note' }, unused.length === 1 ? `Zóna ${unused[0]} bez času.` : `Zóny ${unused.join(' a ').replace(/ a (?=.* a )/g, ', ')} bez času.`)));
  }
  if (exercises.length) {
    out.push(sectionHead('Cviky'), h('div', { class: 'list' }, exercises.map((e) => h('div', { class: 'row' },
      h('span', { class: 'r-main' }, h('span', { class: 'r-title' }, exName(e.category)), h('span', { class: 'r-sub' }, `${num(e.sets)} ${plural(e.sets, 'série', 'série', 'sérií')} · ${num(e.reps)} opakování`)),
      h('span', { class: 'r-val' }, e.max_weight_kg ? `${num(e.max_weight_kg, 1)} kg` : '', e.volume_kg ? h('span', { class: 'small muted' }, `objem ${num(e.volume_kg)} kg`) : null)))),
    h('p', { class: 'note', style: 'padding:0 4px;margin-top:-6px' }, 'Garmin dává jen souhrn za cvik, ne jednotlivé série.'));
  }
  return out;
}

/* ================= TRENDY ================= */
const TREND_RANGES = [[14, '2 týdny'], [30, 'Měsíc'], [90, '3 měs.'], [365, 'Rok'], [730, '2 roky']];
const LONGER = { 14: 30, 30: 90, 90: 365, 365: 730 };
const RANGE_TITLE = { 14: 'Za poslední 2 týdny', 30: 'Za poslední měsíc', 90: 'Za poslední 3 měsíce', 365: 'Za poslední rok' };
const RANGE_VS = { 30: 'měsíci', 90: '3 měsícům', 365: 'roku', 730: '2 letům' };
let trendDays = Number(store.get('sportify_trend_days')) || 30;
if (!TREND_RANGES.some(([d]) => d === trendDays)) trendDays = 30;
let trendMetric = store.get('sportify_trend_metric') || 'steps';
const TREND_METRICS = {
  steps: { label: 'Kroky', ...METRICS.steps },
  rhr: { label: 'Klidový tep', ...METRICS.rhr },
  sleep: { label: 'Spánek', ...METRICS.sleep },
  bb: { label: 'Body Battery', ...METRICS.bb },
  stress: { label: 'Stres', ...METRICS.stress },
  run: { label: 'Běh', weekly: 'running', per: 'za týden', fmt: (v) => `${num(v, 1)} km`, full: (v) => `${num(v, 1)} km`, hi: 'Nejvíc', lo: 'Nejmíň', better: 'up', tone: 'run', info: 'Kilometry běhu po týdnech.' },
  strength: { label: 'Síla', weekly: 'strength', per: 'za týden', fmt: (v) => `${num(v)} opak.`, full: (v) => `${num(v)} opak.`, hi: 'Nejvíc', lo: 'Nejmíň', better: 'up', tone: 'str', info: 'Opakování v silových trénincích po týdnech.' },
};
if (!TREND_METRICS[trendMetric]) trendMetric = 'steps';

const weekKey = (d) => {   // stejné jako strftime('%Y-W%W') v SQLite
  const yday = Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 86400000);
  return `${d.getFullYear()}-W${String(Math.floor((yday + 7 - ((d.getDay() + 6) % 7)) / 7)).padStart(2, '0')}`;
};
async function weeklySeries(m, days) {
  const weeks = Math.max(2, Math.ceil(days / 7));
  const rows = await get(`/api/${m.weekly === 'running' ? 'running/weekly' : 'strength/volume'}?weeks=${weeks}`);
  const by = {};
  rows.forEach((r) => { by[r.week] = (by[r.week] || 0) + (m.weekly === 'running' ? r.km : r.reps); });
  const keys = [];
  for (let i = weeks - 1; i >= 0; i--) { const k = weekKey(new Date(Date.now() - i * 7 * 86400000)); if (!keys.includes(k)) keys.push(k); }
  return keys.map((k) => ({ label: `T${k.split('W')[1]}`, value: by[k] || 0, tip: `týden ${k.split('W')[1]}` }));
}

function periodStats(P, daily, sleep, acts) {
  const cut = isoDaysAgo(P), today = todayIso();
  const d = daily.filter((r) => r.date > cut), sl = sleep.filter((r) => r.date > cut), ac = acts.filter((a) => a.start_time.slice(0, 10) > cut);
  const runs = ac.filter((a) => isRun(a.type_key)), wk = P / 7;
  const runKm = runs.reduce((x, a) => x + (a.distance_m || 0) / 1000, 0), runMin = runs.reduce((x, a) => x + (a.duration_s || 0) / 60, 0);
  return {
    rhr: mean(d.map((r) => r.resting_hr)), sleep: mean(sl.map((r) => r.sleep_seconds)), bb: mean(d.map((r) => r.body_battery_at_wake)),
    stress: mean(d.map((r) => (r.avg_stress >= 0 ? r.avg_stress : null))), steps: mean(d.filter((r) => r.date !== today).map((r) => r.steps)),
    acts: ac.length / wk, runKm: runKm / wk, runPace: runKm > 0 ? runMin / runKm : null,
    strength: ac.filter((a) => a.type_key === 'strength_training').length / wk, hours: ac.reduce((x, a) => x + (a.duration_s || 0), 0) / 3600 / wk,
  };
}
const AVG_ROWS = [
  ['Klidový tep', 'rhr', 'down', (v) => num(v, 1)],
  ['Spánek za noc', 'sleep', 'up', (v) => fmtDur(v)],
  ['Kroky za den', 'steps', 'up', (v) => num(v)],
  ['Body Battery ráno', 'bb', 'up', (v) => num(v)],
  ['Stres', 'stress', 'down', (v) => num(v)],
  ['Běh za týden', 'runKm', 'up', (v) => `${num(v, 1)} km`],
  ['Tempo běhu', 'runPace', 'down', (v) => fmtPace(v)],
  ['Aktivit za týden', 'acts', 'up', (v) => num(v, 1)],
  ['Pohybu za týden', 'hours', 'up', (v) => `${num(v, 1)} h`],
  ['Síla za týden', 'strength', 'up', (v) => `${num(v, 1)}×`],
];

async function viewTrends() {
  setTitle('Trendy');
  const days = trendDays, m = TREND_METRICS[trendMetric], longer = LONGER[days];
  const [daily, sleep, acts] = await Promise.all([get('/api/daily?days=730'), get('/api/sleep?days=730'), get('/api/activities?limit=500')]);
  let avg, base = null, chartDraw, tableRows, vals;
  if (m.weekly) {
    const data = await weeklySeries(m, days);
    vals = data.map((x) => x.value);
    avg = mean(vals);
    if (longer) base = mean((await weeklySeries(m, longer)).map((x) => x.value));
    chartDraw = (p, ro) => drawBars(p, ro, { aria: `${m.label} po týdnech`, fmt: m.fmt, data, quiet: true });
    tableRows = { cols: ['Týden', m.label], rows: data.slice().reverse().map((x) => [x.label, m.fmt(x.value)]) };
  } else {
    const rows = m.src === 'sleep' ? sleep : daily;
    const sel = rows.filter((r) => r.date > isoDaysAgo(days)).map((r) => ({ day: r.date, value: m.val(r) }));
    const valsOf = (P) => rows.filter((r) => r.date > isoDaysAgo(P) && !(m.bars && r.date === todayIso())).map(m.val).filter((v) => v != null);
    vals = valsOf(days);
    avg = mean(vals);
    if (longer) base = mean(valsOf(longer));
    chartDraw = m.bars
      ? (p, ro) => drawBars(p, ro, { aria: m.label, fmt: m.fmt, quiet: true, data: sel.map((q) => ({ label: dayLabel(q.day), value: q.value || 0, tip: dayLong(q.day) })) })
      : (p, ro) => drawLine(p, ro, { aria: m.label, fmt: m.fmt, quiet: true, points: sel, min: m.min, max: m.max });
    tableRows = { cols: ['Datum', m.label], rows: sel.slice().reverse().map((q) => [dayLong(q.day), q.value == null ? '–' : num(q.value, 1)]) };
  }
  const trend = base != null && avg != null ? trendBadge(avg, base, m.better) : null;

  // graf s tabulkou v jedné kartě
  const readout = h('div', { class: 'readout' });
  const plot = h('div', { class: `plot ${m.tone || ''}` });
  const tbl = h('div', { class: 'tbl', hidden: true }, makeTable(tableRows));
  const toggle = h('button', { type: 'button', class: 'chart-toggle' }, 'Tabulka');
  toggle.addEventListener('click', () => { const show = tbl.hidden; tbl.hidden = !show; plot.hidden = show; readout.hidden = show; toggle.textContent = show ? 'Graf' : 'Tabulka'; if (!show) chartDraw(plot, readout); });
  let lastW = 0;
  new ResizeObserver(() => { if (!plot.hidden && plot.clientWidth !== lastW) { lastW = plot.clientWidth; chartDraw(plot, readout); } }).observe(plot);
  const mini = (l, v) => h('div', { class: 'mini' }, h('span', { class: 'ml' }, l), h('span', { class: 'mv' }, v));

  const metricPills = h('div', { class: 'pills wrap', role: 'group', 'aria-label': 'Ukazatel' }, Object.entries(TREND_METRICS).map(([k, x]) =>
    h('button', { type: 'button', class: 'pill', 'aria-pressed': String(k === trendMetric), onclick: () => { trendMetric = k; store.set('sportify_trend_metric', k); render(); } }, x.label)));
  const card = h('section', { class: 'card stack' },
    seg(TREND_RANGES, trendDays, (v) => { trendDays = v; store.set('sportify_trend_days', String(v)); render(); }, 'Období'),
    h('div', { class: 'card-h', style: 'align-items:flex-start' },
      h('div', { class: 'big-readout' }, h('span', { class: 'bl' }, `Průměr ${m.per}`),
        h('div', { class: 'bv' }, h('b', {}, avg == null ? '–' : m.full(avg)), trend && [trend, h('span', { class: 'hint' }, `proti ${RANGE_VS[longer]}`)])),
      toggle),
    readout, plot, tbl,
    vals.length > 0 && h('div', { class: 'minis' }, mini(m.hi, m.full(Math.max(...vals))), mini(m.lo, m.full(Math.min(...vals))), mini(m.weekly ? 'Týdnů' : 'Dní s daty', num(vals.length))),
    h('p', { class: 'note' }, m.info));

  const out = [largeTitle('Trendy'), metricPills, card];
  if (longer) {
    const cur = periodStats(days, daily, sleep, acts), cmp = periodStats(longer, daily, sleep, acts);
    out.push(sectionHead(RANGE_TITLE[days], h('span', { class: 'aside' }, `proti ${RANGE_VS[longer]}`)),
      h('div', { class: 'list' }, AVG_ROWS.map(([name, key, better, fmt]) => h('div', { class: 'row' },
        h('span', { class: 'r-main' }, h('span', { class: 'r-title plain' }, name)),
        h('span', { class: 'r-val', style: 'flex-direction:row;align-items:center;gap:10px' }, cur[key] == null ? '–' : fmt(cur[key]), trendBadge(cur[key], cmp[key], better) || h('span', { class: 'trend flat' }, '–'))))),
      h('p', { class: 'note', style: 'padding:0 4px;margin-top:-6px' }, 'Zelená je zlepšení, červená zhoršení. U tepu, stresu a tempa je lepší nižší hodnota.'));
  }
  return out;
}

/* ================= PROFIL ================= */
const STATUS_TONE = { good: 'good', ok: 'warn', low: 'crit', info: '', nodata: '' };
const DIM_META = { movement: [['steps', 'intensity', 'strength'], 'kroků za den'], sleep: [['sleep_hours', 'regularity'], 'průměr za noc'],
  recovery: [['rhr', 'stress', 'body_battery'], 'klidový tep'], training: [['sessions', 'consistency'], 'tréninků týdně'] };
const BASIS_WORD = { guideline: 'oficiální doporučení', consensus: 'shoda odborníků', heuristic: 'orientační pravidlo' };
const SEX_WORD = { male: 'muž', female: 'žena' };
const statusChip = (status, label) => h('span', { class: `chip ${STATUS_TONE[status] || ''}` }, label);

function metricDetails(d) {
  sheet(d.title, d.summary && h('p', { class: 'sheet-text' }, d.summary),
    h('section', { class: 'card' }, h('ul', { class: 'mlist' }, d.metrics.map((m) => {
      const basis = m.basis_label ? (m.source ? `${m.basis_label}: ${m.source}` : m.basis_label) : m.source;
      return h('li', {}, h('div', { class: 'mt' }, h('span', {}, m.label), h('span', { class: 'num' }, m.display)),
        h('div', { class: 'ms' }, statusChip(m.status, m.status_label), m.target && h('span', {}, `cíl: ${m.target}`)),
        basis && h('p', { class: 'mn' }, basis), m.note && h('p', { class: 'mn' }, m.note));
    }))));
}

function areaTile(d) {
  const [keys, unit] = DIM_META[d.key] || [[], ''];
  const m = keys.map((k) => d.metrics.find((x) => x.key === k)).find((x) => x && x.value != null) || d.metrics[0];
  return h('button', { type: 'button', class: 'tile area-tile', onclick: () => metricDetails(d) },
    h('span', {}, statusChip(d.rating, d.rating_label)),
    h('span', { class: 'at-title' }, d.title),
    h('span', { class: 'tv' }, m ? m.display : '–'),
    h('span', { class: 'td' }, m ? (keys[0] === m.key ? unit : m.label.toLowerCase()) : ''));
}

function recItems(items, start = 0) {
  return items.map((r, i) => h('div', { class: 'rec-item' }, h('span', { class: 'rec-num' }, String(start + i + 1)),
    h('div', { class: 'rec-body' }, h('span', { class: 'rt' }, r.title), h('p', {}, r.detail),
      h('button', { type: 'button', class: 'why-link', onclick: () => sheet(r.title, h('p', { class: 'sheet-text' }, r.why), r.evidence && h('p', { class: 'note' }, `Zdroj: ${r.evidence}.`), h('span', { class: 'chip', style: 'align-self:flex-start' }, r.area)) }, 'Proč ›'))));
}

function personalCard(pc) {
  if (!pc) return null;
  const facts = [pc.age != null && `${pc.age} let`, pc.sex && SEX_WORD[pc.sex], pc.bmi != null && `BMI ${num(pc.bmi, 1)} (${pc.bmi_label})`].filter(Boolean);
  return h('section', { class: 'card stack' },
    h('div', { class: 'card-h' }, h('h2', { class: 'h2' }, pc.goal_label ? `Cíl: ${pc.goal_label.toLowerCase()}` : 'Tvoje údaje'), h('button', { type: 'button', class: 'link', onclick: openSettings }, 'Upravit')),
    facts.length > 0 && h('p', { class: 'lead' }, facts.join(' · ')),
    pc.warnings.map((w) => h('p', { class: 'warn-note' }, icon('warn', 16), h('span', {}, w))),
    pc.missing.length > 0 && h('p', { class: 'note' }, `Doplň ${pc.missing.join(' a ')}, ať můžu čísla spočítat přesněji.`),
    pc.items.length > 0 && h('ul', { class: 'mlist' }, pc.items.map((x) => h('li', {},
      h('div', { class: 'mt' }, x.title), h('p', { class: 'mn', style: 'color:var(--ink-2);font-size:15px' }, x.detail),
      h('p', { class: 'mn' }, `${x.source} · ${BASIS_WORD[x.basis] || x.basis}`)))),
    pc.notes.length > 0 && h('div', {}, pc.notes.map((x) => h('p', { class: 'note' }, x))));
}

async function openSettings() {
  let data;
  try { data = await get('/api/profile/settings'); } catch { toast('Nastavení se nepodařilo načíst.'); return; }
  const { user, goals, sexes } = data;
  const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'fl' }, label), control, hint && h('span', { class: 'fh' }, hint));
  const numIn = (v, props) => h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: v ?? '', ...props });
  const opts = (map, current, none) => [h('option', { value: '' }, none), ...Object.entries(map).map(([k, l]) => h('option', { value: k, selected: k === current }, l))];
  const year = numIn(user.birth_year, { inputmode: 'numeric', placeholder: 'např. 1990', 'aria-label': 'Rok narození' });
  const sex = h('select', { 'aria-label': 'Pohlaví' }, opts(sexes, user.sex, 'Neuvádět'));
  const height = numIn(user.height_cm, { placeholder: 'cm', 'aria-label': 'Výška v centimetrech' });
  const weight = numIn(user.weight_kg, { placeholder: 'kg', 'aria-label': 'Váha v kilogramech' });
  const goal = h('select', { 'aria-label': 'Cíl' }, opts(goals, user.goal, 'Bez konkrétního cíle'));
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const saveBtn = h('button', { type: 'submit', class: 'btn primary block' }, 'Uložit');
  const val = (el) => (el.value === '' ? null : el.value);
  const form = h('form', { class: 'form' },
    h('section', { class: 'card form' },
      h('div', { class: 'form-grid' }, field('Rok narození', year), field('Pohlaví', sex), field('Výška (cm)', height), field('Váha (kg)', weight)),
      field('Cíl', goal, 'Podle cíle se mění doporučení.')),
    err, saveBtn,
    h('button', { type: 'button', class: 'btn danger block', onclick: () => submit({ birth_year: null, sex: null, height_cm: null, weight_kg: null, goal: null }) }, 'Smazat údaje'),
    h('p', { class: 'note' }, 'Nic není povinné. Věk slouží k odhadu maximálního tepu a normám, pohlaví jen k normám VO2max, výška a váha k BMI a bílkovinám. Doporučení se po uložení přepočítá do pár minut.'));
  const { close } = sheet('Osobní údaje', form);
  async function submit(body) {
    saveBtn.disabled = true; err.hidden = true;
    try { await send('/api/profile/settings', 'PUT', body); close(); toast('Uloženo. Doporučení se přepočítá do pár minut.'); render(); }
    catch (x) { err.textContent = x instanceof UserError ? x.message : 'Uložení se nepodařilo. Zkontroluj připojení.'; err.hidden = false; saveBtn.disabled = false; }
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit({ birth_year: val(year) && Number(val(year)), sex: val(sex), height_cm: val(height) && Number(String(val(height)).replace(',', '.')),
      weight_kg: val(weight) && Number(String(val(weight)).replace(',', '.')), goal: val(goal) });
  });
}

async function downloadCsv(kind) {
  try {
    const blob = await api(`/api/export/${kind}`, { blob: true });
    const file = new File([blob], `sportify-${kind}.csv`, { type: 'text/csv' });
    // na iPhonu nabídne sdílení (Uložit do Souborů, poslat), jinde klasické stažení
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return; }
    const a = h('a', { href: URL.createObjectURL(blob), download: file.name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { if (e.name !== 'AbortError') toast('Export se nepodařil.'); }
}
const exportSheet = () => sheet('Export dat', h('p', { class: 'note' }, 'Tabulka CSV, otevře se v Excelu. Na iPhonu ji uložíš do Souborů.'),
  h('div', { class: 'list' }, [['daily', 'Denní data', 'steps'], ['sleep', 'Spánek', 'moon'], ['activities', 'Aktivity', 'list']].map(([k, l, ic]) =>
    h('button', { type: 'button', class: 'row', onclick: () => downloadCsv(k) }, h('span', { class: 'r-ico sm' }, icon(ic, 16)), h('span', { class: 'r-main' }, h('span', { class: 'r-title plain' }, l)), icon('download', 18, 'chev')))));

const listRow = (title, { sub, val, onClick, danger } = {}) => h('button', { type: 'button', class: `row${danger ? ' danger' : ''}`, onclick: onClick },
  h('span', { class: 'r-main' }, h('span', { class: 'r-title plain' }, title), sub && h('span', { class: 'r-sub' }, sub)),
  val && h('span', { class: 'r-val small muted', style: 'font-family:var(--font);font-weight:400' }, val), !danger && icon('chevron', 16, 'chev'));

async function viewProfile() {
  setTitle('Profil');
  const [p, st] = await Promise.all([get('/api/profile'), get('/api/sync/status').catch(() => null)]);
  const settingsBtn = h('button', { type: 'button', class: 'icon-btn round', 'aria-label': 'Osobní údaje a cíl', onclick: openSettings }, icon('user', 20));
  const out = [largeTitle('Profil', { right: settingsBtn })];
  if (p.empty) out.push(h('section', { class: 'card' }, h('p', { class: 'lead' }, p.message)));
  else {
    const a = p.archetype, f = a.facts, cov = p.coverage;
    const mv = (p.dimensions.find((d) => d.key === 'movement') || { metrics: [] }).metrics;
    const intensity = (mv.find((m) => m.key === 'intensity') || {}).value;
    const strengthDays = (mv.find((m) => m.key === 'strength') || {}).value;
    const factsSheet = () => sheet('Čísla za 3 měsíce',
      h('div', { class: 'tiles' },
        tile({ label: 'Tréninků týdně', value: num(f.sessions_per_week, 1), ic: 'list' }),
        tile({ label: 'Hodin týdně', value: num(f.hours_per_week, 1), ic: 'clock' }),
        tile({ label: 'Intenzivní min.', value: num(f.intensity_per_week), ic: 'flame', detail: 'za týden, podle Garminu' }),
        tile({ label: 'Kroky za den', value: num(f.steps_per_day), ic: 'steps' }),
        f.share && tile({ label: 'Běh / síla', value: `${f.share.run} / ${f.share.strength}`, unit: '%', ic: 'pulse', wide: true })),
      h('p', { class: 'note' }, 'Garmin měří pohyb po svém, jeho intenzivní minuty se nemusí přesně shodovat s doporučením WHO.'),
      a.framework_note && h('p', { class: 'note' }, a.framework_note),
      cov && h('p', { class: 'note' }, `Spolehlivost: ${cov.confidence}. ${cov.reasons.join(' ')}`));
    const bars = [];
    if (typeof intensity === 'number') bars.push(meter({ name: 'Intenzivní minuty týdně', value: intensity, max: 150, text: `${num(intensity)} / 150` }));
    if (typeof strengthDays === 'number') bars.push(meter({ name: 'Silové dny týdně', value: strengthDays, max: 2, text: `${num(strengthDays, 1)} / 2` }));
    out.push(h('section', { class: 'hero' },
      h('div', { style: 'display:flex;flex-direction:column;gap:6px' },
        h('span', { class: 'eyebrow' }, 'Tvůj typ podle posledních 3 měsíců'),
        h('h2', { class: 'plan-title' }, a.label),
        h('p', { class: 'lead' }, a.mix ? `${a.description} Zaměření: ${a.mix}.` : a.description)),
      bars.length > 0 && h('div', { class: 'hero-bars' }, bars),
      cov && cov.reasons.length > 0 && h('p', { style: 'display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.4;color:#F5C88A' }, icon('warn', 16), h('span', {}, `Data nemusí být spolehlivá. ${cov.reasons.join(' ')}`)),
      h('button', { type: 'button', class: 'hero-link', style: 'margin-top:-6px;color:var(--hero-accent)', onclick: factsSheet }, 'Čísla a vysvětlení ›')));
    out.push(personalCard(p.personal));
    out.push(h('div', { class: 'tiles' }, p.dimensions.map(areaTile)));
    if (p.recommendations.length) {
      const top = p.recommendations.slice(0, 2), rest = p.recommendations.slice(2);
      out.push(sectionHead('Na čem zapracovat'), h('section', { class: 'card flush' }, h('div', { style: 'padding:4px 18px' }, recItems(top)),
        rest.length > 0 && h('button', { type: 'button', class: 'card-more', onclick: () => sheet('Na čem zapracovat', h('section', { class: 'card', style: 'padding:4px 18px' }, recItems(p.recommendations))) }, `Všechna doporučení (${p.recommendations.length})`)));
    }
    if (p.strengths.length) out.push(sectionHead('Co ti jde'), h('section', { class: 'card' }, h('ul', { class: 'checks' }, p.strengths.map((x) => h('li', {}, icon('check', 18), h('span', {}, x))))));
  }
  const fb = p.feedback;
  const ago = st && st.finished_at ? Math.round((Date.now() - new Date(st.finished_at)) / 60000) : null;
  const agoText = ago == null ? 'zatím ne' : ago < 60 ? `před ${ago} min` : ago < 48 * 60 ? `před ${Math.round(ago / 60)} h` : whenOf(st.finished_at);
  out.push(h('div', { class: 'list' },
    listRow('Osobní údaje a cíl', { onClick: openSettings }),
    !p.empty && listRow('Obecné tipy a poznámky', { onClick: () => sheet('Tipy a poznámky',
      h('section', { class: 'card' }, h('ul', { class: 'plain-list' }, p.general_tips.map((x) => h('li', {}, x)))), p.notes.map((x) => h('p', { class: 'note' }, x))) }),
    listRow('Synchronizace', { val: agoText, onClick: () => sheet('Synchronizace',
      h('p', { class: 'sheet-text' }, 'Data z Garminu se stahují samy každou hodinu na GitHubu. Ručně je stáhneš ikonou vpravo nahoře, trvá to 1 až 3 minuty.'),
      st && st.latest_day && h('p', { class: 'note' }, `Nejnovější denní data: ${dayLong(st.latest_day)}.`),
      st && st.message && h('section', { class: 'card' }, h('p', { class: 'note' }, `Poslední výsledek: ${st.message}`))) }),
    listRow('Export dat do CSV', { onClick: exportSheet }),
    listRow('Odhlásit', { onClick: logout, danger: true })));
  if (fb && fb.total > 0) out.push(h('p', { class: 'foot' }, `Doporučení ti za 90 dní sedělo ${fb.helpful} z ${fb.total} hodnocených dnů.`));
  out.push(h('p', { class: 'foot' }, 'Data jsou v tvé databázi Supabase a vidí je jen tvůj účet. Jednou týdně se zálohují. Sportify není zdravotnický prostředek a nenahrazuje lékaře.'));
  return out;
}

/* ================= navigace ================= */
const view = $('#view');
const TABS = { today: viewToday, activities: viewActivities, trends: viewTrends, profile: viewProfile };
const scrollPos = {};
let renderId = 0, currentRoute = null, cameFromApp = false;

function route() {
  const hash = (location.hash || '#today').slice(1);
  const m = hash.match(/^activity\/(\d+)$/);
  if (m) return { key: hash, tab: 'activities', fn: () => viewActivity(m[1]) };
  const tab = TABS[hash] ? hash : 'today';
  return { key: tab, tab, fn: TABS[tab] };
}
function setTitle(text, back = false) {
  $('#topTitle').textContent = text;
  document.title = `${text} · Sportify`;
  $('#topLeft').replaceChildren(back
    ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zpět na aktivity', onclick: () => (cameFromApp && history.length > 1 ? history.back() : (location.hash = '#activities')) }, icon('back', 22), h('span', {}, 'Aktivity'))
    : '');
}

async function render() {
  const r = route();
  if (currentRoute && currentRoute !== r.key) scrollPos[currentRoute] = window.scrollY;
  const sameRoute = currentRoute === r.key;
  currentRoute = r.key;
  document.querySelectorAll('.tabbar a').forEach((a) => (a.dataset.tab === r.tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const mine = ++renderId;
  const screen = view.firstElementChild;
  if (screen) screen.classList.add('loading');
  try {
    const content = await r.fn();
    if (mine !== renderId) return;
    view.replaceChildren(h('div', { class: 'screen' }, content));
    window.scrollTo(0, sameRoute ? window.scrollY : (scrollPos[r.key] || 0));
    $('#live').textContent = `Načteno: ${document.title}`;
  } catch (e) {
    if (mine !== renderId) return;
    view.replaceChildren(h('div', { class: 'screen' }, largeTitle('Sportify'),
      h('div', { class: 'error-box' }, h('p', {}, `Data se nepodařilo načíst. ${e.message}`), h('button', { type: 'button', class: 'btn tinted', style: 'margin-top:12px', onclick: () => { invalidate(); render(); } }, 'Zkusit znovu'))));
  }
  onScroll();
}

window.addEventListener('hashchange', () => { cameFromApp = true; render(); });
function onScroll() { $('#topbar').classList.toggle('scrolled', window.scrollY > 36); }
window.addEventListener('scroll', onScroll, { passive: true });

document.querySelectorAll('.tabbar a').forEach((a) => {
  const label = a.textContent.trim();
  a.replaceChildren(icon({ today: 'home', activities: 'list', trends: 'chart', profile: 'user' }[a.dataset.tab], 24), h('span', {}, label));
  a.addEventListener('click', (e) => {
    if (a.getAttribute('aria-current') === 'page' && location.hash.slice(1) === a.dataset.tab) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });
});

/* ---------- stažení dolů pro obnovení ---------- */
(function pullToRefresh() {
  const ptr = $('#ptr');
  ptr.append(icon('sync', 20));
  let startY = null, dy = 0, busy = false;
  const LIMIT = 72;
  window.addEventListener('touchstart', (e) => {
    if (busy || window.scrollY > 0 || document.querySelector('dialog[open]')) { startY = null; return; }
    startY = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    if (dy <= 0) return;
    const p = Math.min(1, dy / LIMIT);
    ptr.style.opacity = String(p);
    ptr.style.transform = `translateY(${Math.min(dy, LIMIT) * 0.6 - 30}px) rotate(${p * 270}deg)`;
  }, { passive: true });
  window.addEventListener('touchend', async () => {
    if (startY == null) return;
    startY = null;
    if (dy < LIMIT) { ptr.style.opacity = '0'; ptr.style.transform = ''; return; }
    busy = true;
    ptr.firstChild.classList.add('spin');
    invalidate();
    await render();
    ptr.firstChild.classList.remove('spin');
    ptr.style.opacity = '0'; ptr.style.transform = '';
    busy = false;
  });
})();

/* ---------- ruční synchronizace s Garminem (běží na GitHubu) ---------- */
let syncNote = null;
const syncBtn = $('#syncBtn');
const setSyncIcon = (spinning) => syncBtn.replaceChildren(icon('sync', 20, spinning ? 'spin' : ''));
setSyncIcon(false);
syncBtn.addEventListener('click', async () => {
  syncBtn.disabled = true; setSyncIcon(true);
  try {
    const before = (await api('/api/sync/status').catch(() => null))?.finished_at;
    try { await api('/api/sync?days=7', { method: 'POST' }); } catch (e) { toast(e.message, 5000); return; }
    toast('Stahuji data z Garminu. Trvá to 1 až 3 minuty, aplikaci můžeš dál používat.', 4500);
    let done = null;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const st = await api('/api/sync/status').catch(() => null);
      if (st && st.finished_at && st.finished_at !== before) { done = st; break; }
    }
    if (!done) { toast('Synchronizace pořád běží. Data se objeví, až doběhne.', 4500); return; }
    syncNote = done.latest_day && done.latest_day < todayIso() && done.ok
      ? { level: 'info', text: `Synchronizace proběhla, ale Garmin zatím nemá data za dnešek (poslední jsou z ${relDay(done.latest_day).toLowerCase()}). Otevři Garmin Connect, nech hodinky synchronizovat a zkus to znovu.` }
      : null;
    toast(done.ok ? 'Hotovo, data jsou aktuální.' : 'Synchronizace skončila s chybou.');
    invalidate();
    await render();
  } finally { syncBtn.disabled = false; setSyncIcon(false); }
});

render();
