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

/* ---------- společné části obrazovek ---------- */
function largeTitle(title, sub, right) {
  return h('div', { class: 'large-title' }, h('div', {}, h('h1', {}, title), sub && h('p', { class: 'sub' }, sub)), right);
}
function sectionLabel(text, right) {
  return h('h3', { class: `section-label${right ? ' with-link' : ''}` }, text, right);
}
function banner(health) {
  if (!health || health.level === 'ok') return null;
  const cls = health.level === 'error' ? 'error' : health.level === 'info' ? 'info' : '';
  return h('div', { class: `banner ${cls}`, role: 'status' }, icon(health.level === 'error' ? 'warn' : health.level === 'info' ? 'info' : 'sync', 18), h('span', {}, health.text));
}
const disclaimer = () => h('p', { class: 'foot' }, 'Orientační informace z tvých dat, ne lékařská rada. Při bolesti, nemoci nebo neobvyklých hodnotách se poraď s lékařem.');
const longDate = () => { const t = new Date().toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1); };
const timeOf = (iso) => new Date(iso).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
const whenOf = (iso) => new Date(iso).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

/* ================= DNES ================= */
const PART_LABELS = { sleep: 'Spánek', body_battery: 'Body Battery', resting_hr: 'Klidový tep', hrv: 'HRV' };
const PART_ICON = { sleep: 'moon', body_battery: 'battery', resting_hr: 'heart', hrv: 'pulse' };
const scoreTone = (v) => (v >= 75 ? 'good' : v >= 50 ? 'warn' : 'crit');
const scoreLabel = (v) => (v >= 75 ? 'Připraven' : v >= 50 ? 'Střední připravenost' : 'Nízká připravenost');

function readinessSheet(r) {
  const mark = { good: 'good', ok: '', bad: 'crit' };
  sheet(r.headline || 'Proč tohle skóre',
    h('section', { class: 'card' }, h('div', { class: 'meters' }, Object.entries(r.parts).map(([k, v]) => {
      const info = (r.parts_info || []).find((x) => x.key === k);
      return meter({ name: PART_LABELS[k] || k, value: v, ic: PART_ICON[k], tone: scoreTone(v), desc: info ? [info.verdict, info.reason].filter(Boolean).join(' ') : null });
    }))),
    (r.reasons || []).length > 0 && h('section', { class: 'card' }, h('ul', { class: 'strengths' }, r.reasons.map((x) =>
      h('li', {}, h('span', { class: `dot ${mark[x.tone] || ''}`, style: 'margin-top:6px' }), h('span', {}, x.text))))),
    h('p', { class: 'note' }, 'Skóre je průměr dostupných složek, každá 0 až 100. Spánek a HRV se berou jen z dneška a včerejška.'));
}

function recSheet(rec) {
  const parts = [];
  if (rec.choice) parts.push(h('p', { class: 'sheet-text' }, rec.choice));
  if (rec.detail) parts.push(h('p', { class: 'sheet-text' }, rec.detail));
  if ((rec.tips || []).length) parts.push(sectionLabel('Tipy'), h('section', { class: 'card' }, h('ul', { class: 'plain-list' }, rec.tips.map((x) => h('li', {}, x)))));
  if ((rec.reasons || []).length) parts.push(sectionLabel('Proč právě tohle'), h('section', { class: 'card' }, h('ul', { class: 'plain-list' }, rec.reasons.map((x) => h('li', {}, x)))));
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
    items.push(chip([h('span', { class: 'ibars', role: 'img', 'aria-label': `Intenzita ${level} ze 4` }, [1, 2, 3, 4].map((i) => h('i', { class: i <= level ? 'on' : '' }))), label],
      'Proč právě tahle intenzita', why.intensity || help));
  }
  return items.length ? h('div', { class: 'plan' }, items) : null;
}

function recActions(t) {
  const fb = t.feedback || {};
  const act = async (btn, path, body, msg) => {
    btn.disabled = true;
    try { await send(path, 'POST', body); toast(msg); render(); } catch (e) { toast('Nepodařilo se uložit. Zkontroluj připojení.'); btn.disabled = false; }
  };
  const b = (label, pressed, path, body, msg) => {
    const el = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(pressed) }, label);
    el.addEventListener('click', () => act(el, path, body, msg));
    return el;
  };
  return h('div', { class: 'btn-row' },
    b('Sedí mi', fb.today === true, '/api/feedback', { helpful: true, kind: t.recommendation?.kind }, 'Díky, zapsáno.'),
    b('Nesedí mi', fb.today === false, '/api/feedback', { helpful: false, kind: t.recommendation?.kind }, 'Díky, zapsáno.'),
    b(t.unwell ? 'Už je mi dobře' : 'Necítím se', t.unwell, '/api/unwell', { on: !t.unwell }, t.unwell ? 'Doporučení je zase podle dat.' : 'Dnes odpočívej. Doporučení je změněné na odpočinek.'));
}

function heroCard(t) {
  const r = t.readiness, rec = t.recommendation;
  const card = h('section', { class: 'card hero' });
  if (r.score == null) card.append(h('p', { class: 'lead' }, r.advice));
  else {
    const tone = scoreTone(r.score);
    card.append(h('button', { type: 'button', class: 'ready', onclick: () => readinessSheet(r), 'aria-label': `Připravenost ${r.score}. Zobrazit proč` },
      ring(r.score, tone, 'skóre'),
      h('span', { class: 'ready-txt' },
        h('span', {}, h('span', { class: `chip ${tone}` }, scoreLabel(r.score))),
        r.headline && h('span', { class: 'headline' }, r.headline),
        h('span', { class: 'more' }, 'Proč tohle skóre ›'))));
  }
  if (rec) {
    card.append(h('div', { class: 'rec' },
      h('p', { class: 'eyebrow' }, icon('sparkle', 14), 'Doporučení na dnes'),
      h('h2', { class: 'rec-title' }, rec.title),
      planChips(rec.plan),
      h('button', { type: 'button', class: 'btn tinted block', onclick: () => recSheet(rec) }, 'Jak na to a proč'),
      recActions(t)));
  } else if (r.score != null) card.append(h('p', { class: 'lead' }, r.advice));
  return card;
}

// Dlaždice dnešních hodnot. Klepnutí otevře panel s historií a grafem.
const METRICS = {
  steps: { title: 'Kroky', ic: 'steps', info: 'Kolik kroků jsi každý den udělal.', bars: true, src: 'daily', val: (r) => r.steps || 0,
    fmt: (v) => (v >= 10000 ? `${num(v / 1000, 1)} tis.` : num(v)), full: (v) => num(v), hi: 'Nejvíc', lo: 'Nejmíň',
    extra: (r) => [r.calories != null && ['Kalorie za den', `${num(r.calories)} kcal`]] },
  rhr: { title: 'Klidový tep', ic: 'heart', info: 'Nižší klidový tep bývá známkou odpočatého těla.', src: 'daily', val: (r) => r.resting_hr,
    fmt: (v) => num(v), full: (v) => `${num(v, 1)} tepů/min`, hi: 'Nejvyšší', lo: 'Nejnižší' },
  sleep: { title: 'Spánek', ic: 'moon', info: 'Kolik hodin jsi spal každou noc.', src: 'sleep', val: (r) => (r.sleep_seconds == null ? null : r.sleep_seconds / 3600),
    fmt: (v) => `${num(v, 1)} h`, full: (v) => fmtDur(v * 3600), hi: 'Nejdéle', lo: 'Nejkratší',
    extra: (r) => [['Hluboký', fmtDur(r.deep_seconds)], ['Lehký', fmtDur(r.light_seconds)], ['REM', fmtDur(r.rem_seconds)], ['Vzhůru', fmtDur(r.awake_seconds)], r.sleep_score != null && ['Skóre spánku', num(r.sleep_score)]] },
  bb: { title: 'Body Battery', ic: 'battery', info: 'Jak dobře ses přes noc nabil (0 až 100), hodnota při probuzení.', src: 'daily', val: (r) => r.body_battery_at_wake,
    fmt: (v) => num(v), full: (v) => num(v), min: 0, max: 100, hi: 'Nejvyšší', lo: 'Nejnižší',
    extra: (r) => [['Po probuzení', num(r.body_battery_at_wake)], ['Nejvyšší za den', num(r.body_battery_high)], ['Nejnižší za den', num(r.body_battery_low)]] },
  stress: { title: 'Stres', ic: 'stress', info: 'Průměrný stres, který ti hodinky během dne naměřily (0 až 100).', src: 'daily', val: (r) => (r.avg_stress == null || r.avg_stress < 0 ? null : r.avg_stress),
    fmt: (v) => num(v), full: (v) => num(v), hi: 'Nejvyšší', lo: 'Nejnižší' },
};
const METRIC_PERIODS = [[1, 'Dnes'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok']];

function metricSheet(key) {
  const m = METRICS[key];
  let period = Number(store.get('sportify_metric_period')) || 30;
  if (!METRIC_PERIODS.some(([d]) => d === period)) period = 30;
  const area = h('div', { class: 'screen' }, h('p', { class: 'muted' }, 'Načítám…'));
  const { body } = sheet(m.title, seg(METRIC_PERIODS, period, (v) => { period = v; store.set('sportify_metric_period', String(v)); paint(); }, 'Období'), area, h('p', { class: 'note' }, m.info));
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
      const usual = known.filter((q) => q.day !== last.day && q.day > isoDaysAgo(30)).map((q) => q.value);
      const avg30 = mean(usual);
      const stats = [mini(last.day === todayIso() ? 'Dnes' : relDay(last.day), m.full(last.value))];
      if (avg30 != null) {
        stats.push(mini('Obvykle (30 dní)', m.full(avg30)));
        const pct = avg30 ? Math.round(((last.value - avg30) / avg30) * 100) : 0;
        stats.push(mini('Oproti obvyklému', m.bars && last.day === todayIso() ? 'den ještě běží' : Math.abs(pct) < 3 ? 'zhruba stejně' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`));
      }
      (m.extra ? m.extra(r) : []).filter((x) => x && x[1] !== '–').forEach(([l, v]) => stats.push(mini(l, v)));
      area.replaceChildren(h('div', { class: 'minis' }, stats));
      return;
    }
    const sel = pts.filter((p) => p.day > isoDaysAgo(period));
    const vals = sel.filter((p) => p.value != null).map((p) => p.value);
    const parts = [];
    if (vals.length) parts.push(h('div', { class: 'minis' }, mini('Průměr', m.full(mean(vals))), mini(m.hi, m.full(Math.max(...vals))), mini(m.lo, m.full(Math.min(...vals))), mini('Dní s daty', num(vals.length))));
    const aria = `${m.title}, ${period} dní`;
    parts.push(m.bars
      ? chartCard({ title: m.title, ic: m.ic, draw: (p, ro) => drawBars(p, ro, { aria, fmt: m.fmt, data: sel.map((q) => ({ label: dayLabel(q.day), value: q.value || 0, tip: dayLong(q.day) })) }),
          table: { cols: ['Datum', m.title], rows: sel.slice().reverse().map((q) => [dayLong(q.day), num(q.value)]) } })
      : chartCard({ title: m.title, ic: m.ic, draw: (p, ro) => drawLine(p, ro, { aria, fmt: m.fmt, points: sel, min: m.min, max: m.max }),
          table: { cols: ['Datum', m.title], rows: sel.slice().reverse().map((q) => [dayLong(q.day), q.value == null ? '–' : num(q.value, 1)]) } }));
    area.replaceChildren(...parts);
  }
  paint();
  return body;
}

function todayTiles(t) {
  const { daily, sleep, readiness: r } = t;
  if (!daily) return null;
  const bb = daily.body_battery_at_wake ?? daily.body_battery_high;
  const open = (k) => () => metricSheet(k);
  return h('div', { class: 'tiles' },
    tile({ label: 'Kroky', value: num(daily.steps), ic: 'steps', detail: daily.date === todayIso() ? 'zatím dnes' : relDay(daily.date), onClick: open('steps') }),
    tile({ label: 'Klidový tep', value: num(daily.resting_hr), unit: 'tepů/min', ic: 'heart', detail: r.rhr_baseline_30d ? `obvykle ${num(r.rhr_baseline_30d, 1)}` : null, onClick: open('rhr') }),
    tile({ label: 'Spánek', value: sleep ? fmtDur(sleep.sleep_seconds) : '–', ic: 'moon', detail: sleep ? (sleep.sleep_score != null ? `skóre ${num(sleep.sleep_score)}` : null) : 'za poslední noc nic', onClick: open('sleep') }),
    tile({ label: 'Body Battery', value: num(bb), ic: 'battery', detail: daily.body_battery_low != null ? `nejníž ${daily.body_battery_low}` : null, onClick: open('bb') }),
    tile({ label: 'Stres', value: daily.avg_stress != null && daily.avg_stress >= 0 ? num(daily.avg_stress) : '–', ic: 'stress', detail: 'průměr dne', onClick: open('stress'), wide: true }));
}

const GOAL_LABELS = { sessions: 'Tréninků týdně', run_km: 'Kilometrů běhu týdně', strength: 'Silových tréninků týdně' };
const GOAL_UNITS = { sessions: '', run_km: ' km', strength: '' };
const GOAL_LIMITS_UI = { sessions: [1, 14], run_km: [1, 300], strength: [1, 14] };

function goalsSheet(goals) {
  const current = Object.fromEntries(goals.map((g) => [g.key, g.target]));
  const inputs = {};
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const lines = Object.entries(GOAL_LABELS).map(([k, label]) => {
    const [lo, hi] = GOAL_LIMITS_UI[k];
    inputs[k] = h('input', { type: 'number', inputmode: 'decimal', min: lo, max: hi, step: 'any', value: current[k] ?? '', placeholder: 'bez cíle', 'aria-label': label });
    return h('div', { class: 'goal-line' }, h('label', {}, label), inputs[k],
      h('button', { type: 'button', class: 'info-btn', 'aria-label': `Smazat cíl ${label}`, onclick: () => { inputs[k].value = ''; } }, icon('close', 16)));
  });
  const save = h('button', { type: 'button', class: 'btn primary block' }, 'Uložit cíle');
  const { close } = sheet('Týdenní cíle', h('section', { class: 'card goal-edit' }, lines), err, save,
    h('p', { class: 'note' }, 'Prázdné pole cíl smaže. Týden začíná v pondělí, chůze a jóga se do tréninků nepočítají.'));
  save.addEventListener('click', async () => {
    save.disabled = true; err.hidden = true;
    try {
      for (const k of Object.keys(GOAL_LABELS)) {
        const raw = String(inputs[k].value).replace(',', '.').trim();
        const target = raw === '' ? null : Number(raw);
        if (target === (current[k] ?? null)) continue;
        await api(`/api/goals/${k}`, { method: 'PUT', body: JSON.stringify({ target }) });
      }
      invalidate(); close(); toast('Cíle uložené.'); render();
    } catch (e) { err.textContent = e instanceof UserError ? `${e.message}.` : 'Uložení se nepodařilo.'; err.hidden = false; save.disabled = false; }
  });
}

function weekCard(w) {
  const a = w.this, b = w.previous;
  const tiles = h('div', { class: 'tiles in-card' },
    tile({ label: 'Tréninky', value: num(a.sessions), detail: `minule ${num(b.sessions)}` }),
    tile({ label: 'Aktivní čas', value: fmtDur0(a.active_seconds), detail: `minule ${fmtDur0(b.active_seconds)}` }),
    tile({ label: 'Běh', value: num(a.run_km, 1), unit: 'km', detail: `minule ${num(b.run_km, 1)} km` }),
    tile({ label: 'Síla', value: num(a.strength), detail: `minule ${num(b.strength)}` }));
  const goals = w.goals.length ? h('div', { class: 'meters', style: 'margin-top:14px' }, w.goals.map((g) => meter({
    name: GOAL_LABELS[g.key], value: g.value, max: g.target, tone: g.value >= g.target ? 'good' : '',
    text: `${num(g.value, 1)} / ${num(g.target, 1)}${GOAL_UNITS[g.key]}` }))) : null;
  return h('section', { class: 'card' },
    h('div', { class: 'card-h' }, h('h2', {}, icon('target', 18), 'Tento týden'),
      h('button', { type: 'button', class: 'link', onclick: () => goalsSheet(w.goals) }, w.goals.length ? 'Cíle' : 'Nastavit cíl')),
    tiles, goals);
}

function activityRow(a) {
  const dist = a.distance_m > 50 ? `${num(a.distance_m / 1000, a.distance_m >= 10000 ? 1 : 2)} km` : null;
  return row({
    ic: typeIcon(a.type_key), tone: typeTone(a.type_key), href: `#activity/${a.id}`,
    title: a.name || typeLabel(a.type_key),
    sub: [relDay(a.start_time), a.start_time.slice(11, 16)].filter(Boolean).join(' · '),
    val: [h('span', {}, dist || fmtDur(a.duration_s)), dist && h('span', { class: 'small muted' }, fmtDur(a.duration_s))],
  });
}

async function viewToday() {
  const [t, acts, week] = await Promise.all([get('/api/today'), get('/api/activities?limit=5'), get('/api/week').catch(() => null)]);
  setTitle('Dnes');
  const sub = t.computed_at ? `${longDate()} · přepočteno ${timeOf(t.computed_at)}` : longDate();
  const out = [largeTitle('Dnes', sub), banner(syncNote || t.sync_health), heroCard(t)];
  if (t.daily) {
    out.push(sectionLabel('Hodnoty'), todayTiles(t));
    if (t.daily.date !== todayIso()) out.push(h('p', { class: 'note', style: 'padding:0 4px' }, `Poslední data jsou z ${relDay(t.daily.date).toLowerCase()}. Nech hodinky synchronizovat v Garmin Connect a pak tu stáhni nová data.`));
  }
  if (week) out.push(weekCard(week));
  out.push(sectionLabel('Poslední aktivity', h('a', { href: '#activities', class: 'small', style: 'color:var(--accent);text-transform:none;letter-spacing:0;text-decoration:none' }, 'Vše')));
  out.push(acts.length ? h('div', { class: 'list' }, acts.map(activityRow)) : h('div', { class: 'list' }, h('p', { class: 'empty' }, 'Zatím žádné aktivity.')));
  out.push(disclaimer());
  return out;
}

/* ================= AKTIVITY ================= */
const ACT_PERIODS = [[7, '7 dní'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok']];
const ACT_CATS = {
  all: { label: 'Vše', test: () => true },
  run: { label: 'Běh', test: (a) => isRun(a.type_key) },
  strength: { label: 'Síla', test: (a) => a.type_key === 'strength_training' },
  other: { label: 'Ostatní', test: (a) => !isRun(a.type_key) && a.type_key !== 'strength_training' },
};
const ACT_PAGE = 20;
const actState = { period: Number(store.get('sportify_act_period')) || 30, cat: 'all', shown: ACT_PAGE };
if (!ACT_PERIODS.some(([d]) => d === actState.period)) actState.period = 30;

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
  return h('section', { class: 'card flush' },
    h('div', { class: 'card-h', style: 'padding:16px 16px 0' }, h('h2', {}, icon('strength', 18), 'Silový pokrok',
      infoBtn('Silový pokrok', 'Opakování za poslední 4 týdny. Procenta porovnávají s předchozími 4 týdny. U cviků s vlastní vahou se váha neukazuje.'))),
    h('div', {}, list.map(([name, e]) => row({
      title: exName(name), sub: [e.cur.max ? `max ${num(e.cur.max, 1)} kg` : null, e.cur.vol ? `objem ${num(e.cur.vol)} kg` : null].filter(Boolean).join(' · ') || 'vlastní váha',
      val: [h('span', {}, `${num(e.cur.reps)} opak.`), trendBadge(e.cur.reps, e.prev.reps)] }))));
}

async function viewActivities() {
  const [all, strengthRows] = await Promise.all([get('/api/activities?limit=500'), get('/api/strength/volume?weeks=12').catch(() => [])]);
  setTitle('Aktivity');
  const root = h('div', { class: 'screen', style: 'padding:0' });
  const day = (a) => a.start_time.slice(0, 10);
  const stats = (list) => ({ count: list.length, secs: list.reduce((x, a) => x + (a.duration_s || 0), 0), days: new Set(list.map(day)).size,
    km: list.filter((a) => isRun(a.type_key)).reduce((x, a) => x + (a.distance_m || 0) / 1000, 0) });

  function paint() {
    const { period, cat } = actState;
    const cut = isoDaysAgo(period), prevCut = isoDaysAgo(period * 2);
    const cur = all.filter((a) => day(a) > cut), prev = all.filter((a) => day(a) > prevCut && day(a) <= cut);
    const sc = stats(cur), sp = stats(prev);
    const tiles = h('div', { class: 'tiles' },
      tile({ label: 'Aktivity', value: num(sc.count), ic: 'list', trend: trendBadge(sc.count, sp.count), detail: 'oproti předchozímu období' }),
      tile({ label: 'Aktivní čas', value: fmtDur0(sc.secs), ic: 'clock', trend: trendBadge(sc.secs, sp.secs) }),
      tile({ label: 'Dny s pohybem', value: `${sc.days}`, unit: `z ${period}`, ic: 'steps', trend: trendBadge(sc.days, sp.days) }),
      tile({ label: 'Běh', value: num(sc.km, 1), unit: 'km', ic: 'run', trend: trendBadge(sc.km, sp.km) }));
    const pills = h('div', { class: 'pills', role: 'group', 'aria-label': 'Druh aktivity' }, Object.entries(ACT_CATS).map(([key, c]) =>
      h('button', { type: 'button', class: 'pill', 'aria-pressed': String(cat === key), onclick: () => { actState.cat = key; actState.shown = ACT_PAGE; paint(); } },
        c.label, h('span', { class: 'count' }, String(cur.filter(c.test).length)))));
    const items = cur.filter(ACT_CATS[cat].test);
    // seznam po měsících
    const groups = [];
    items.slice(0, actState.shown).forEach((a) => {
      const label = parseDay(a.start_time).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
      if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
      groups[groups.length - 1].items.push(a);
    });
    const list = items.length
      ? groups.map((g, i) => [sectionLabel(g.label.charAt(0).toUpperCase() + g.label.slice(1)),
          h('div', { class: 'list' }, g.items.map(activityRow),
            i === groups.length - 1 && items.length > actState.shown && h('button', { type: 'button', class: 'list-more', onclick: () => { actState.shown += ACT_PAGE; paint(); } }, `Zobrazit další (${items.length - actState.shown})`))])
      : h('div', { class: 'list' }, h('p', { class: 'empty' }, `V tomto období tu nic není. Zkus delší období.`));
    root.replaceChildren(...[tiles, pills, cat === 'strength' && strengthProgressCard(strengthRows), list].flat(Infinity).filter(Boolean));
  }
  paint();
  return [largeTitle('Aktivity'),
    h('div', { class: 'sticky-seg' }, seg(ACT_PERIODS, actState.period, (v) => { actState.period = v; actState.shown = ACT_PAGE; store.set('sportify_act_period', String(v)); paint(); }, 'Období')),
    root];
}

/* ---------- detail aktivity ---------- */
function activityCharts(a) {
  const host = h('div', { class: 'screen', style: 'padding:0' }, h('p', { class: 'muted small', style: 'padding:0 4px' }, 'Načítám průběh…'));
  get(`/api/activities/${a.id}/series`).then((sr) => {
    const mk = (key, title, ic, fmt, extra = {}) => {
      const pts = sr[key].map(([t, v]) => ({ t, value: v }));
      return chartCard({ title, ic,
        draw: (p, ro) => drawLine(p, ro, { points: pts, numeric: true, xlabel: (q) => `${Math.round(q.t / 60)} min`, tipLabel: (q) => `${fmtClock(q.t)} od začátku`, fmt, aria: title, ...extra }),
        table: { cols: ['Čas', title], rows: pts.map((q) => [fmtClock(q.t), fmt(q.value)]) } });
    };
    const cards = [];
    if (isRun(a.type_key) && sr.pace.length >= 2) cards.push(mk('pace', 'Tempo', 'run', fmtPaceShort, { invert: true }));
    if (sr.hr.length >= 2) cards.push(mk('hr', 'Tep', 'heart', (v) => num(v)));
    host.replaceChildren(...(cards.length ? cards : [h('p', { class: 'note', style: 'padding:0 4px' }, 'Hodinky pro tuto aktivitu neuložily průběh tepu ani tempa.')]));
  }).catch((e) => host.replaceChildren(h('p', { class: 'note', style: 'padding:0 4px' }, e instanceof UserError ? e.message : `Průběh se nepodařilo načíst. ${e.message}`)));
  return host;
}

async function viewActivity(id) {
  const { activity: a, exercises } = await get(`/api/activities/${id}`);
  setTitle(a.name || typeLabel(a.type_key), true);
  const start = new Date(a.start_time.replace(' ', 'T'));
  const when = `${start.toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' })}, ${a.start_time.slice(11, 16)}`;
  const t = [tile({ label: 'Délka', value: fmtDur(a.duration_s), ic: 'clock' })];
  if (a.distance_m > 50) {
    t.push(tile({ label: 'Vzdálenost', value: num(a.distance_m / 1000, 2), unit: 'km', ic: 'route' }));
    if (isRun(a.type_key)) t.push(tile({ label: 'Tempo', value: fmtPace(a.duration_s / 60 / (a.distance_m / 1000)).replace(' /km', ''), unit: '/km', ic: 'run' }));
  }
  if (a.avg_hr) t.push(tile({ label: 'Tep', value: num(a.avg_hr), unit: 'tepů/min', ic: 'heart', detail: a.max_hr ? `maximum ${a.max_hr}` : null }));
  if (a.calories) t.push(tile({ label: 'Kalorie', value: num(a.calories), unit: 'kcal', ic: 'flame' }));
  if (a.training_load) t.push(tile({ label: 'Zátěž', value: num(a.training_load), ic: 'pulse', detail: a.training_effect_label ? a.training_effect_label.replace(/_/g, ' ').toLowerCase() : null }));
  if (a.vo2max) t.push(tile({ label: 'VO2max', value: num(a.vo2max, 1), ic: 'heart' }));
  if (a.elevation_gain_m) t.push(tile({ label: 'Nastoupáno', value: num(a.elevation_gain_m), unit: 'm', ic: 'mountain' }));
  if (a.total_sets != null) t.push(tile({ label: 'Série / opak.', value: `${num(a.active_sets ?? a.total_sets)} / ${num(a.total_reps)}`, ic: 'strength' }));
  if (t.length % 2) t[t.length - 1].classList.add('wide');   // lichá dlaždice přes celou šířku
  const out = [
    h('div', { class: 'detail-head' }, h('span', { class: `r-ico ${typeTone(a.type_key)}` }, icon(typeIcon(a.type_key), 26)),
      h('div', {}, h('h1', {}, a.name || typeLabel(a.type_key)), h('p', { class: 'sub' }, `${typeLabel(a.type_key)} · ${when}`))),
    h('div', { class: 'tiles' }, t),
    activityCharts(a),
  ];
  const zones = [a.hr_zone1_s, a.hr_zone2_s, a.hr_zone3_s, a.hr_zone4_s, a.hr_zone5_s];
  const total = zones.reduce((x, v) => x + (v || 0), 0);
  if (total > 0) {
    out.push(h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, icon('heart', 18), 'Tepové zóny')),
      h('div', { class: 'meters' }, zones.map((v, i) => meter({ name: `Zóna ${i + 1}`, value: v || 0, max: total, text: `${fmtDur(v) === '–' ? '0 min' : fmtDur(v)} · ${Math.round(((v || 0) / total) * 100)} %`,
        tone: ['', '', 'good', 'warn', 'crit'][i] })))));
  }
  if (exercises.length) {
    out.push(sectionLabel('Cviky'), h('div', { class: 'list' }, exercises.map((e) => row({
      title: exName(e.category), sub: `${num(e.sets)} ${plural(e.sets, 'série', 'série', 'sérií')} · ${num(e.reps)} opakování`,
      val: [e.max_weight_kg ? h('span', {}, `${num(e.max_weight_kg, 1)} kg`) : null, e.volume_kg ? h('span', { class: 'small muted' }, `objem ${num(e.volume_kg)} kg`) : null] }))),
    h('p', { class: 'note', style: 'padding:0 4px' }, 'Garmin dává jen souhrn za cvik, ne jednotlivé série.'));
  }
  return out;
}

/* ================= TRENDY ================= */
const AVG_PERIODS = [[7, '7 dní'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok']];
const TREND_RANGES = [[14, '14 d'], [30, '30 d'], [90, '90 d'], [180, '6 m'], [365, '1 r'], [730, '2 r']];
let trendDays = Number(store.get('sportify_trend_days')) || 30;
if (!TREND_RANGES.some(([d]) => d === trendDays)) trendDays = 30;
let avgPeriod = 30;

function periodStats(P, daily, sleep, acts) {
  const cut = isoDaysAgo(P), today = todayIso();
  const d = daily.filter((r) => r.date > cut), sl = sleep.filter((r) => r.date > cut), ac = acts.filter((a) => a.start_time.slice(0, 10) > cut);
  const runs = ac.filter((a) => isRun(a.type_key)), wk = P / 7;
  const runKm = runs.reduce((x, a) => x + (a.distance_m || 0) / 1000, 0), runMin = runs.reduce((x, a) => x + (a.duration_s || 0) / 60, 0);
  return {
    rhr: mean(d.map((r) => r.resting_hr)), sleep: mean(sl.map((r) => r.sleep_seconds)), bb: mean(d.map((r) => r.body_battery_at_wake)),
    stress: mean(d.map((r) => (r.avg_stress >= 0 ? r.avg_stress : null))), steps: mean(d.filter((r) => r.date !== today).map((r) => r.steps)),
    acts: ac.length / wk, runKm: runKm / wk, runPace: runKm > 0 ? runMin / runKm : null, runs: runs.length / wk,
    strength: ac.filter((a) => a.type_key === 'strength_training').length / wk, hours: ac.reduce((x, a) => x + (a.duration_s || 0), 0) / 3600 / wk,
  };
}
const AVG_ROWS = [
  ['Klidový tep', 'rhr', 'down', (v) => `${num(v, 1)} tepů/min`, 'heart'],
  ['Spánek za noc', 'sleep', 'up', (v) => fmtDur(v), 'moon'],
  ['Kroky za den', 'steps', 'up', (v) => num(v), 'steps'],
  ['Běh za týden', 'runKm', 'up', (v) => `${num(v, 1)} km`, 'run'],
  ['Body Battery ráno', 'bb', 'up', (v) => num(v), 'battery'],
  ['Stres', 'stress', 'down', (v) => num(v), 'stress'],
  ['Aktivit za týden', 'acts', 'up', (v) => num(v, 1), 'list'],
  ['Pohybu za týden', 'hours', 'up', (v) => `${num(v, 1)} h`, 'clock'],
  ['Běhů za týden', 'runs', 'up', (v) => num(v, 1), 'run'],
  ['Tempo běhu', 'runPace', 'down', (v) => fmtPace(v), 'run'],
  ['Síla za týden', 'strength', 'up', (v) => num(v, 1), 'strength'],
];

function averagesCard(daily, sleep, acts) {
  const listEl = h('div', {});
  let expanded = store.get('sportify_avg_open') === '1';
  const more = h('button', { type: 'button', class: 'list-more' });
  const paint = () => {
    const i = AVG_PERIODS.findIndex(([d]) => d === avgPeriod);
    const cur = periodStats(avgPeriod, daily, sleep, acts);
    const next = AVG_PERIODS[i + 1] ? periodStats(AVG_PERIODS[i + 1][0], daily, sleep, acts) : null;
    const rows = AVG_ROWS.slice(0, expanded ? AVG_ROWS.length : 5).map(([name, key, better, fmt, ic]) => row({
      ic, title: name, val: [h('span', {}, cur[key] == null ? '–' : fmt(cur[key])), next && trendBadge(cur[key], next[key], better)] }));
    listEl.replaceChildren(...rows);
    more.textContent = expanded ? 'Méně' : `Všechny ukazatele (${AVG_ROWS.length})`;
  };
  more.addEventListener('click', () => { expanded = !expanded; store.set('sportify_avg_open', expanded ? '1' : '0'); paint(); });
  paint();
  return [
    sectionLabel('Průměry', null),
    h('section', { class: 'card', style: 'padding:12px' }, seg(AVG_PERIODS, avgPeriod, (v) => { avgPeriod = v; paint(); }, 'Období průměrů'),
      h('p', { class: 'note', style: 'margin-top:8px' }, 'Procenta porovnávají s delším obdobím (7 dní s 30, 30 s 90, 90 s rokem). Zelená je zlepšení.')),
    h('div', { class: 'list' }, listEl, more),
  ];
}

async function viewTrends() {
  setTitle('Trendy');
  const days = trendDays, weeks = Math.max(2, Math.ceil(days / 7));
  const [daily, sleep, run, str, acts] = await Promise.all([
    get('/api/daily?days=730'), get('/api/sleep?days=730'),
    get(`/api/running/weekly?weeks=${weeks}`), get(`/api/strength/volume?weeks=${weeks}`), get('/api/activities?limit=500'),
  ]);
  const cut = isoDaysAgo(days);
  const dSel = daily.filter((r) => r.date > cut), sSel = sleep.filter((r) => r.date > cut);
  const wk = (w) => `T${w.split('W')[1]}`;
  const weekKey = (d) => {   // stejné jako strftime('%Y-W%W') v SQLite
    const yday = Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 86400000);
    return `${d.getFullYear()}-W${String(Math.floor((yday + 7 - ((d.getDay() + 6) % 7)) / 7)).padStart(2, '0')}`;
  };
  const weekKeys = [];
  for (let i = weeks - 1; i >= 0; i--) { const k = weekKey(new Date(Date.now() - i * 7 * 86400000)); if (!weekKeys.includes(k)) weekKeys.push(k); }
  const runBy = Object.fromEntries(run.map((r) => [r.week, r]));
  const repsBy = {};
  str.forEach((r) => { repsBy[r.week] = (repsBy[r.week] || 0) + r.reps; });
  const series = (rows, key, conv = (v) => v) => rows.map((r) => ({ day: r.date, value: r[key] == null ? null : conv(r[key]) }));
  const lineTable = (pts, unit) => ({ cols: ['Datum', unit], rows: pts.slice().reverse().map((p) => [dayLong(p.day), p.value == null ? '–' : num(p.value, 1)]) });
  const rhr = series(dSel, 'resting_hr'), bb = series(dSel, 'body_battery_at_wake'), sl = series(sSel, 'sleep_seconds', (v) => v / 3600);

  const charts = [
    chartCard({ title: 'Běh po týdnech', ic: 'run', info: 'Kolik kilometrů jsi každý týden naběhal.',
      draw: (p, ro) => drawBars(p, ro, { aria: 'Týdenní kilometry v běhu', fmt: (v) => `${num(v, 1)} km`, avgLabel: 'průměr za týden',
        data: weekKeys.map((w) => { const r = runBy[w]; return { label: wk(w), value: r ? r.km : 0, tip: r ? `týden ${w.split('W')[1]} · ${r.runs}× · ${fmtPace(r.pace_min_per_km)}` : `týden ${w.split('W')[1]} · bez běhu` }; }) }),
      table: { cols: ['Týden', 'Běhů', 'Km', 'Tempo'], rows: weekKeys.slice().reverse().map((w) => { const r = runBy[w]; return r ? [wk(w), r.runs, num(r.km, 1), fmtPace(r.pace_min_per_km)] : [wk(w), 0, '–', '–']; }) } }),
    chartCard({ title: 'Síla po týdnech', ic: 'strength', info: 'Kolik opakování jsi každý týden odcvičil.',
      draw: (p, ro) => drawBars(p, ro, { aria: 'Týdenní opakování', fmt: (v) => num(v), avgLabel: 'průměr opakování za týden',
        data: weekKeys.map((w) => ({ label: wk(w), value: repsBy[w] || 0, tip: `týden ${w.split('W')[1]}${repsBy[w] ? ' · opakování' : ' · bez síly'}` })) }),
      table: { text: [0, 1], cols: ['Týden', 'Cvik', 'Opak.', 'Objem'], rows: str.slice().reverse().map((r) => [wk(r.week), exName(r.exercise), num(r.reps), r.volume_kg ? `${num(r.volume_kg)} kg` : '–']) } }),
    chartCard({ title: 'Klidový tep', ic: 'heart', info: 'Nižší klidový tep bývá známkou odpočatého těla.',
      draw: (p, ro) => drawLine(p, ro, { points: rhr, aria: 'Klidový tep po dnech', fmt: (v) => num(v) }), table: lineTable(rhr, 'Tepů/min') }),
    chartCard({ title: 'Spánek', ic: 'moon', info: 'Kolik hodin jsi spal každou noc.',
      draw: (p, ro) => drawLine(p, ro, { points: sl, aria: 'Délka spánku po nocích', fmt: (v) => `${num(v, 1)} h` }), table: lineTable(sl, 'Hodin') }),
    chartCard({ title: 'Body Battery ráno', ic: 'battery', info: 'Jak dobře ses přes noc nabil (0 až 100).',
      draw: (p, ro) => drawLine(p, ro, { points: bb, aria: 'Body Battery při probuzení', fmt: (v) => num(v), min: 0, max: 100 }), table: lineTable(bb, 'Body Battery') }),
    chartCard({ title: 'Kroky', ic: 'steps', info: 'Kolik kroků jsi každý den udělal.',
      draw: (p, ro) => drawBars(p, ro, { aria: 'Kroky po dnech', fmt: (v) => (v >= 10000 ? `${num(v / 1000, 1)} tis.` : num(v)), data: dSel.map((r) => ({ label: dayLabel(r.date), value: r.steps || 0, tip: dayLong(r.date) })) }),
      table: { cols: ['Datum', 'Kroky'], rows: dSel.slice().reverse().map((r) => [dayLong(r.date), num(r.steps)]) } }),
  ];
  const year = isoDaysAgo(365);
  return [largeTitle('Trendy'), averagesCard(daily.filter((r) => r.date > year), sleep.filter((r) => r.date > year), acts),
    sectionLabel('Grafy'),
    h('div', { class: 'sticky-seg' }, seg(TREND_RANGES, trendDays, (v) => { trendDays = v; store.set('sportify_trend_days', String(v)); render(); }, 'Období grafů')),
    charts];
}

/* ================= PROFIL ================= */
const STATUS_TONE = { good: 'good', ok: 'warn', low: 'crit', info: '', nodata: '' };
const DIM_META = { movement: ['run', ['intensity', 'strength', 'steps']], sleep: ['moon', ['sleep_hours', 'regularity']],
  recovery: ['heart', ['rhr', 'stress', 'body_battery']], training: ['strength', ['sessions', 'consistency']] };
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

function dimensionCard(d) {
  const [ic, keys] = DIM_META[d.key] || ['pulse', []];
  const quick = keys.map((k) => d.metrics.find((m) => m.key === k)).filter(Boolean);
  return h('section', { class: 'card' },
    h('div', { class: 'dim-head' }, h('span', { class: 'r-ico' }, icon(ic, 20)), h('h2', {}, d.title), statusChip(d.rating, d.rating_label)),
    d.summary && h('p', { class: 'dim-sum' }, d.summary),
    quick.map((m) => h('div', { class: 'qrow' }, h('span', { class: 'ql' }, m.label), h('span', { class: 'qv' }, m.display, h('span', { class: `dot ${STATUS_TONE[m.status] || ''}`, role: 'img', 'aria-label': m.status_label })))),
    h('button', { type: 'button', class: 'btn block sub-btn', onclick: () => metricDetails(d) }, `Podrobnosti (${d.metrics.length})`));
}

function recList(items, start = 0) {
  return h('ol', { class: 'recs', style: `counter-reset: rec ${start}` }, items.map((r) => h('li', {},
    h('div', { class: 'rt' }, r.title), h('p', {}, r.detail),
    h('button', { type: 'button', class: 'why-link', onclick: () => sheet(r.title, h('p', { class: 'sheet-text' }, r.why), r.evidence && h('p', { class: 'note' }, `Zdroj: ${r.evidence}.`), h('span', { class: 'chip' }, r.area)) }, 'Proč ›'))));
}

function personalCard(pc) {
  if (!pc) return null;
  const facts = [pc.age != null && `${pc.age} let`, pc.sex && SEX_WORD[pc.sex], pc.bmi != null && `BMI ${num(pc.bmi, 1)} (${pc.bmi_label})`].filter(Boolean);
  return h('section', { class: 'card' },
    h('div', { class: 'card-h' }, h('h2', {}, icon('target', 18), pc.goal_label ? `Cíl: ${pc.goal_label.toLowerCase()}` : 'Tvoje údaje'),
      h('button', { type: 'button', class: 'link', onclick: openSettings }, 'Upravit')),
    facts.length > 0 && h('p', { class: 'lead' }, facts.join(' · ')),
    pc.warnings.map((w) => h('p', { class: 'warn-note', style: 'margin-top:10px' }, icon('warn', 16), h('span', {}, w))),
    pc.missing.length > 0 && h('p', { class: 'note', style: 'margin-top:8px' }, `Doplň ${pc.missing.join(' a ')}, ať můžu čísla spočítat přesněji.`),
    pc.items.length > 0 && h('ul', { class: 'mlist', style: 'margin-top:12px' }, pc.items.map((x) => h('li', {},
      h('div', { class: 'mt' }, x.title), h('p', { class: 'mn', style: 'color:var(--ink-2);font-size:15px' }, x.detail),
      h('p', { class: 'mn' }, `${x.source} · ${BASIS_WORD[x.basis] || x.basis}`)))),
    pc.notes.length > 0 && h('div', { style: 'margin-top:8px' }, pc.notes.map((x) => h('p', { class: 'note' }, x))));
}

async function openSettings() {
  let data;
  try { data = await get('/api/profile/settings'); } catch (e) { toast('Nastavení se nepodařilo načíst.'); return; }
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

async function viewProfile() {
  setTitle('Profil');
  const [p, st] = await Promise.all([get('/api/profile'), get('/api/sync/status').catch(() => null)]);
  const settingsBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Osobní údaje', onclick: openSettings }, icon('settings', 22));
  const out = [largeTitle('Profil', null, settingsBtn)];
  if (p.empty) out.push(h('section', { class: 'card' }, h('p', { class: 'lead' }, p.message)));
  else {
    const a = p.archetype, f = a.facts, cov = p.coverage;
    const factsSheet = () => sheet('Čísla za 3 měsíce',
      h('div', { class: 'tiles' },
        tile({ label: 'Tréninků týdně', value: num(f.sessions_per_week, 1), ic: 'list' }),
        tile({ label: 'Hodin týdně', value: num(f.hours_per_week, 1), ic: 'clock' }),
        tile({ label: 'Intenzivní min.', value: num(f.intensity_per_week), ic: 'flame', detail: 'za týden, podle Garminu' }),
        tile({ label: 'Kroky za den', value: num(f.steps_per_day), ic: 'steps' }),
        f.share && tile({ label: 'Běh / síla', value: `${f.share.run} / ${f.share.strength}`, unit: '%', ic: 'pulse', wide: true })),
      h('p', { class: 'note' }, 'Štítky nahoře ukazují poslední 4 týdny. Garmin měří pohyb po svém, jeho minuty se nemusí přesně shodovat s doporučením WHO.'),
      a.framework_note && h('p', { class: 'note' }, a.framework_note),
      cov && h('p', { class: 'note' }, `Spolehlivost: ${cov.confidence}. ${cov.reasons.join(' ')}`));
    const who = (label, ok) => (ok == null ? statusChip('nodata', `${label}: málo dat`) : statusChip(ok ? 'good' : 'ok', `${label}: ${ok ? 'ano' : 'zatím ne'}`));
    out.push(h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, icon('user', 14), 'Tvůj profil pohybu'),
      h('h2', { class: 'hero-title' }, a.label),
      h('p', { class: 'lead' }, a.mix ? `${a.description} Zaměření: ${a.mix}.` : a.description),
      h('div', { class: 'chips', style: 'margin-top:12px' }, who('150 min týdně', a.who.aerobic), who('2× síla týdně', a.who.strength)),
      cov && cov.reasons.length > 0 && h('p', { class: 'warn-note', style: 'margin-top:12px' }, icon('warn', 16), h('span', {}, `Data nemusí být spolehlivá. ${cov.reasons.join(' ')}`)),
      h('button', { type: 'button', class: 'btn block sub-btn', style: 'margin-top:12px', onclick: factsSheet }, 'Čísla a vysvětlení')));
    out.push(personalCard(p.personal));
    out.push(sectionLabel('Hodnocení'), p.dimensions.map(dimensionCard));
    if (p.recommendations.length) {
      const top = p.recommendations.slice(0, 3), rest = p.recommendations.slice(3);
      out.push(sectionLabel('Na čem zapracovat'), h('section', { class: 'card' }, recList(top),
        rest.length > 0 && h('button', { type: 'button', class: 'btn block sub-btn', onclick: () => sheet('Další doporučení', h('section', { class: 'card' }, recList(rest, 3))) }, `Další doporučení (${rest.length})`)));
    }
    if (p.strengths.length) out.push(sectionLabel('Co ti jde'), h('section', { class: 'card' }, h('ul', { class: 'strengths' }, p.strengths.map((x) => h('li', {}, icon('check', 18), h('span', {}, x))))));
  }
  const fb = p.feedback;
  out.push(sectionLabel('Nastavení a data'), h('div', { class: 'list' },
    row({ ic: 'user', title: 'Osobní údaje a cíl', onClick: openSettings }),
    !p.empty && row({ ic: 'info', title: 'Obecné tipy a poznámky', onClick: () => sheet('Tipy a poznámky',
      h('section', { class: 'card' }, h('ul', { class: 'plain-list' }, p.general_tips.map((x) => h('li', {}, x)))), p.notes.map((x) => h('p', { class: 'note' }, x))) }),
    row({ ic: 'sync', title: 'Synchronizace', sub: st && st.finished_at ? `${st.ok ? 'Naposledy' : 'S chybou'} ${whenOf(st.finished_at)}` : 'Zatím neproběhla', val: st && st.latest_day ? h('span', { class: 'small muted' }, `data do ${dayLabel(st.latest_day)}`) : null,
      onClick: () => sheet('Synchronizace', h('p', { class: 'sheet-text' }, 'Data z Garminu se stahují samy každou hodinu na GitHubu. Ručně je stáhneš ikonou vpravo nahoře, trvá to 1 až 3 minuty.'),
        st && st.message && h('section', { class: 'card' }, h('p', { class: 'note' }, `Poslední výsledek: ${st.message}`))) }),
    ...[['daily', 'Denní data'], ['sleep', 'Spánek'], ['activities', 'Aktivity']].map(([k, l]) => row({ ic: 'download', title: `Export: ${l}`, sub: 'CSV pro Excel', onClick: () => downloadCsv(k), chevron: false })),
    row({ ic: 'logout', title: 'Odhlásit', cls: 'danger', onClick: logout, chevron: false })));
  if (fb && fb.total > 0) out.push(h('p', { class: 'foot' }, `Doporučení ti za 90 dní sedělo ${fb.helpful} z ${fb.total} hodnocených dnů.`));
  out.push(h('p', { class: 'foot' }, 'Data jsou v tvé databázi Supabase a vidí je jen tvůj účet. Jednou týdně se zálohují. Sportify není zdravotnický prostředek a nenahrazuje lékaře.'));
  return out;
}

/* ================= navigace ================= */
const view = $('#view');
const TABS = { today: viewToday, activities: viewActivities, trends: viewTrends, profile: viewProfile };
const scrollPos = {};
let renderId = 0, currentRoute = null;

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
    ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zpět', onclick: () => (history.length > 1 && cameFromApp ? history.back() : (location.hash = '#activities')) }, icon('back', 22), h('span', {}, 'Zpět'))
    : '');
}
let cameFromApp = false;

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
// Kompaktní nadpis v horní liště se ukáže, až velký nadpis odjede nahoru.
function onScroll() { $('#topbar').classList.toggle('scrolled', window.scrollY > 36); }
window.addEventListener('scroll', onScroll, { passive: true });

// ikony ve spodní liště
document.querySelectorAll('.tabbar a').forEach((a) => {
  const label = a.textContent.trim();
  a.replaceChildren(icon({ today: 'home', activities: 'list', trends: 'chart', profile: 'user' }[a.dataset.tab], 24), h('span', {}, label));
  // klepnutí na aktivní záložku vyjede nahoru (a z detailu se vrátí na seznam)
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
const setSyncIcon = (spinning) => syncBtn.replaceChildren(icon('sync', 22, spinning ? 'spin' : ''));
setSyncIcon(false);
syncBtn.addEventListener('click', async () => {
  syncBtn.disabled = true; setSyncIcon(true);
  try {
    const before = (await api('/api/sync/status').catch(() => null))?.finished_at;
    try { await api('/api/sync?days=7', { method: 'POST' }); } catch (e) { toast(e.message, 5000); return; }
    toast('Stahuji data z Garminu. Trvá to 1 až 3 minuty, aplikaci můžeš dál používat.', 4500);
    let done = null;
    for (let i = 0; i < 60; i++) {                 // nejdéle 5 minut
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
