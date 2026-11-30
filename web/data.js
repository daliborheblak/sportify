'use strict';
/* Datová vrstva: místo dřívějšího serveru čte a zapisuje přímo do Supabase.
   Funkce api(cesta) zachovává původní cesty /api/..., aby se zbytek aplikace nemusel měnit.
   Data vidí jen přihlášený účet zapsaný v tabulce owners (Row Level Security v databázi). */

// Vše je uvnitř funkce, aby se názvy nepletly s app.js. Ven jde jen to, co app.js používá.
const SportifyData = (() => {
  const CFG = window.SPORTIFY_CONFIG || {};
  const sb = window.supabase && CFG.supabaseUrl && CFG.supabaseKey
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } })
    : null;

  const PAGE = 1000;
  const STALE_AFTER_HOURS = 6;
  const GOAL_LIMITS = { sessions: [1, 14], run_km: [1, 300], strength: [1, 14] };
  const USER_GOALS = { build_muscle: 'Nabrat svaly', lose_fat: 'Shodit tuk', gain_weight: 'Přibrat na váze', lose_weight: 'Zhubnout' };
  const MULTISPORT_LIMIT = 4;   // studentská karta: 4 vstupy za kalendářní měsíc (stejné číslo hlídá i databáze)
  const USER_SEXES ={ male: 'Muž', female: 'Žena' };
  const USER_LIMITS = { height_cm: [120, 230], weight_kg: [30, 250] };
  const USER_KEYS = ['birth_year', 'sex', 'height_cm', 'weight_kg', 'goal'];
  const COLS = {
    daily: 'date, steps, resting_hr, avg_stress, body_battery_high, body_battery_low, body_battery_at_wake, calories',
    sleep: 'date, sleep_seconds, deep_seconds, light_seconds, rem_seconds, awake_seconds, sleep_score',
    hrv: 'date, last_night_avg, weekly_avg, status',
    activities: 'id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, calories, avg_speed_mps, elevation_gain_m, aerobic_te, anaerobic_te, training_effect_label, training_load, vo2max, total_sets, active_sets, total_reps',
    activityDetail: 'id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, calories, avg_speed_mps, elevation_gain_m, aerobic_te, anaerobic_te, training_effect_label, training_load, vo2max, total_sets, active_sets, total_reps, hr_zone1_s, hr_zone2_s, hr_zone3_s, hr_zone4_s, hr_zone5_s',
    exercises: 'category, sub_category, sets, reps, volume_kg, max_weight_kg, duration_s',
  };
  const TABLE = { daily: 'daily_summary', sleep: 'sleep', hrv: 'hrv' };
  const EXPORTS = {
    daily: ['daily_summary', 'date, steps, resting_hr, avg_stress, body_battery_high, body_battery_low, body_battery_at_wake, calories', 'date'],
    sleep: ['sleep', 'date, sleep_seconds, deep_seconds, light_seconds, rem_seconds, awake_seconds, sleep_score', 'date'],
    activities: ['activities', 'id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, calories, elevation_gain_m, training_load, vo2max, total_sets, total_reps', 'start_time'],
  };

  class UserError extends Error {}

  /* ---------- pomocné ---------- */
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const localToday = () => isoDay(new Date());
  const sinceDays = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return isoDay(d); };

  async function run(q) {
    const { data, error } = await q;
    if (error) {
      if (error.code === 'PGRST301' || /JWT/i.test(error.message || '')) { await requireLogin(true); }
      throw new Error(error.message || 'Chyba databáze');
    }
    return data;
  }
  // Supabase vrací nejvýš 1000 řádků na dotaz, delší řady se čtou po stránkách.
  async function fetchAll(build) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const rows = await run(build().range(from, from + PAGE - 1));
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }
  async function snapshot(key) {
    const rows = await run(sb.from('snapshots').select('data, computed_at').eq('key', key).limit(1));
    return rows[0] || null;
  }
  // Týdenní souhrny jsou spočítané pro pevná období. Vezme se nejbližší delší a ořízne.
  async function weeklySnapshot(prefix, weeks) {
    const sizes = [2, 5, 12, 13, 26, 53, 105];
    const size = sizes.find((s) => s >= weeks) || sizes[sizes.length - 1];
    const snap = await snapshot(`${prefix}_${size}`);
    return snap ? snap.data : [];
  }

  /* ---------- stav synchronizace (stejná pravidla jako app/state.py) ---------- */
  function syncHealth(last) {
    if (!last) return { level: 'never', text: 'Zatím se nic nestáhlo. Klikni na Synchronizovat.' };
    const message = last.message || '';
    if (!last.ok) {
      if (message.startsWith('Částečně')) return { level: 'warn', text: 'Část dat se z Garminu nestáhla. Zbytek je v pořádku.', detail: message };
      const keyProblem = ['API klíč', 'GARMIN_PERSONAL_API_KEY', 'Přístup odepřen'].some((w) => message.includes(w));
      return {
        level: 'error', detail: message,
        text: keyProblem
          ? 'Garmin klíč nejspíš vypršel nebo je neplatný. Vygeneruj nový v Garmin Connect a vlož ho do GitHub Secrets (GARMIN_PERSONAL_API_KEY).'
          : 'Poslední synchronizace s Garminem selhala. Data nemusí být aktuální.',
      };
    }
    const at = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(last.finished_at) ? last.finished_at : last.finished_at + 'Z');
    const hours = (Date.now() - at.getTime()) / 3600000;
    if (hours > STALE_AFTER_HOURS) {
      const ago = hours >= 48 ? `${Math.floor(hours / 24)} dny` : `${Math.floor(hours)} h`;
      return { level: 'stale', text: `Data se naposledy stahovala před ${ago}. Plánovaná synchronizace na GitHubu asi neběží, klikni na Synchronizovat.` };
    }
    return { level: 'ok', text: '' };
  }
  async function lastFinishedSync() {
    const rows = await run(sb.from('sync_log').select('*').not('finished_at', 'is', null).order('id', { ascending: false }).limit(1));
    return rows[0] || null;
  }

  async function feedbackInfo() {
    const today = localToday();
    const rows = await run(sb.from('feedback').select('day, helpful').gte('day', sinceDays(90)));
    const t = rows.find((r) => r.day === today);
    return { today: t ? Boolean(t.helpful) : null, total: rows.length, helpful: rows.reduce((s, r) => s + (r.helpful ? 1 : 0), 0) };
  }

  /* ---------- osobní údaje (stejná kontrola jako app/user_profile.py) ---------- */
  async function loadUser() {
    const out = { birth_year: null, sex: null, height_cm: null, weight_kg: null, goal: null };
    for (const r of await run(sb.from('user_profile').select('key, value'))) {
      if (r.key === 'birth_year') out.birth_year = parseInt(r.value, 10);
      else if (r.key === 'height_cm' || r.key === 'weight_kg') out[r.key] = parseFloat(r.value);
      else if (r.key in out) out[r.key] = r.value;
    }
    return out;
  }
  function validateUser(data) {
    const year = new Date().getFullYear();
    const clean = {};
    for (const key of USER_KEYS) {
      if (!(key in data)) continue;
      const v = data[key];
      if (v == null || v === '') { clean[key] = null; continue; }
      if (key === 'birth_year') {
        const n = parseInt(v, 10);
        if (!(n >= year - 100 && n <= year - 14)) throw new UserError(`Rok narození musí být mezi ${year - 100} a ${year - 14}.`);
        clean[key] = n;
      } else if (key === 'sex') {
        if (!(v in USER_SEXES)) throw new UserError('Pohlaví může být muž, žena, nebo nevyplněné.');
        clean[key] = v;
      } else if (key === 'goal') {
        if (!(v in USER_GOALS)) throw new UserError('Neznámý cíl.');
        clean[key] = v;
      } else {
        const n = Number(v), [lo, hi] = USER_LIMITS[key];
        if (!(n >= lo && n <= hi)) throw new UserError(`Hodnota musí být mezi ${lo} a ${hi}.`);
        clean[key] = n;
      }
    }
    return clean;
  }

  /* ---------- CSV (stejný tvar jako dřívější export: středníky, BOM kvůli Excelu) ---------- */
  function toCsv(cols, rows) {
    const cell = (v) => {
      if (v == null) return '';
      const s = String(v);
      return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return '\ufeff' + [cols.join(';'), ...rows.map((r) => cols.map((c) => cell(r[c])).join(';'))].join('\r\n') + '\r\n';
  }

  /* ---------- přepočet a synchronizace přes GitHub Actions ---------- */
  async function triggerSync(days = 7) {
    const { error } = await sb.functions.invoke('sync', { body: { days } });
    if (error) {
      let detail = error.message;
      try { detail = (await error.context.json()).error || detail; } catch { /* odpověď bez JSON */ }
      throw new Error(`Synchronizaci se nepodařilo spustit: ${detail}`);
    }
  }
  // Multisport: srozumitelné chyby pro chybějící tabulku a pro pojistku limitu v databázi.
  async function multisport(query) {
    try { return await run(query); } catch (e) {
      if (/multisport_limit/.test(e.message)) throw new UserError(`V tomto měsíci jsou už všechny ${MULTISPORT_LIMIT} vstupy využité.`);
      if (/multisport/.test(e.message) && /(schema cache|does not exist)/.test(e.message)) {
        throw new UserError('V Supabase zatím chybí tabulka pro Multisport. Spusť v SQL Editoru soubor supabase/multisport.sql.');
      }
      throw e;
    }
  }
  const nextMonth = (month) => { const [y, mo] = month.split('-').map(Number); return isoDay(new Date(y, mo, 1)); };

  // Po změně profilu se doporučení přepočítá při synchronizaci. Selhání nevadí, proběhne do hodiny i tak.
  const recompute = () => triggerSync(2).catch(() => {});

  /* ---------- směrovač původních cest /api/... ---------- */
  async function api(path, opts = {}) {
    if (!sb) throw new Error('Chybí nastavení Supabase (config.js).');
    await requireLogin();
    const url = new URL(path, location.origin);
    const p = url.pathname, q = url.searchParams;
    const method = (opts.method || 'GET').toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : null;
    let m;

    if (p === '/api/today') {
      const [snap, unwellRows, feedback, last] = await Promise.all([
        snapshot('today'), run(sb.from('unwell').select('day').eq('day', localToday())), feedbackInfo(), lastFinishedSync()]);
      if (!snap) throw new Error('Výpočty zatím nejsou. Klikni na Synchronizovat.');
      const t = snap.data, unwell = unwellRows.length > 0;
      return { ...t, unwell, recommendation: unwell ? t.recommendation_unwell : t.recommendation, feedback, sync_health: syncHealth(last), computed_at: snap.computed_at };
    }
    if (p === '/api/week') {
      const [snap, goals] = await Promise.all([snapshot('week'), run(sb.from('goals').select('key, target'))]);
      if (!snap) throw new Error('Výpočty zatím nejsou.');
      const w = snap.data;
      return { ...w, goals: goals.filter((g) => g.key in w.this).map((g) => ({ key: g.key, target: g.target, value: w.this[g.key] })) };
    }
    if (p === '/api/profile') {
      const [snap, feedback] = await Promise.all([snapshot('profile'), feedbackInfo()]);
      if (!snap) throw new Error('Výpočty zatím nejsou. Klikni na Synchronizovat.');
      return { ...snap.data, feedback };
    }
    if (p === '/api/profile/settings') {
      if (method === 'PUT') {
        const clean = validateUser(body);
        const del = Object.keys(clean).filter((k) => clean[k] == null);
        const put = Object.keys(clean).filter((k) => clean[k] != null).map((k) => ({ key: k, value: String(clean[k]) }));
        if (del.length) await run(sb.from('user_profile').delete().in('key', del));
        if (put.length) await run(sb.from('user_profile').upsert(put));
        recompute();
        return { user: await loadUser() };
      }
      return { user: await loadUser(), goals: USER_GOALS, sexes: USER_SEXES };
    }
    if (p === '/api/feedback' && method === 'POST') {
      await run(sb.from('feedback').upsert({ day: localToday(), rec_kind: body.kind ?? null, helpful: body.helpful ? 1 : 0, created_at: new Date().toISOString() }));
      return null;
    }
    if (p === '/api/unwell' && method === 'POST') {
      await run(body.on ? sb.from('unwell').upsert({ day: localToday() }) : sb.from('unwell').delete().eq('day', localToday()));
      return null;
    }
    if ((m = p.match(/^\/api\/goals\/(\w+)$/)) && method === 'PUT') {
      const key = m[1], target = body.target;
      if (!(key in GOAL_LIMITS)) throw new UserError('Neznámý cíl');
      if (target == null) await run(sb.from('goals').delete().eq('key', key));
      else {
        const [lo, hi] = GOAL_LIMITS[key];
        if (!(target >= lo && target <= hi)) throw new UserError(`Cíl musí být mezi ${lo} a ${hi}`);
        await run(sb.from('goals').upsert({ key, target }));
      }
      return null;
    }
    if (p === '/api/multisport') {
      if (method === 'POST') {
        const day = body && body.day;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || day > localToday()) throw new UserError('Vyber den, který už proběhl.');
        const month = day.slice(0, 7);
        const used = await multisport(sb.from('multisport').select('id').gte('day', `${month}-01`).lt('day', nextMonth(month)));
        if (used.length >= MULTISPORT_LIMIT) throw new UserError(`V tomto měsíci jsou už všechny ${MULTISPORT_LIMIT} vstupy využité.`);
        await multisport(sb.from('multisport').insert({ day }));
        return null;
      }
      const month = /^\d{4}-\d{2}$/.test(q.get('month') || '') ? q.get('month') : localToday().slice(0, 7);
      const visits = await multisport(sb.from('multisport').select('id, day, created_at')
        .gte('day', `${month}-01`).lt('day', nextMonth(month)).order('day').order('created_at'));
      return { month, limit: MULTISPORT_LIMIT, visits };
    }
    if ((m = p.match(/^\/api\/multisport\/(\d+)$/)) && method === 'DELETE') {
      await multisport(sb.from('multisport').delete().eq('id', Number(m[1])));
      return null;
    }
    if ((m = p.match(/^\/api\/(daily|sleep|hrv)$/))) {
      const days = Math.min(3650, Math.max(1, Number(q.get('days')) || 30));
      return fetchAll(() => sb.from(TABLE[m[1]]).select(COLS[m[1]]).gte('date', sinceDays(days)).order('date'));
    }
    if (p === '/api/activities') {
      const limit = Math.min(500, Math.max(1, Number(q.get('limit')) || 50));
      let query = sb.from('activities').select(COLS.activities);
      if (q.get('type')) query = query.eq('type_key', q.get('type'));
      return run(query.order('start_time', { ascending: false }).limit(limit));
    }
    if ((m = p.match(/^\/api\/activities\/(\d+)$/))) {
      const id = Number(m[1]);
      const [act, exercises] = await Promise.all([
        run(sb.from('activities').select(COLS.activityDetail).eq('id', id).limit(1)),
        run(sb.from('exercise_summaries').select(COLS.exercises).eq('activity_id', id).order('idx')),
      ]);
      if (!act.length) throw new Error('Aktivita nenalezena');
      return { activity: act[0], exercises };
    }
    if ((m = p.match(/^\/api\/activities\/(\d+)\/series$/))) {
      const rows = await run(sb.from('activity_series').select('series_json').eq('activity_id', Number(m[1])).limit(1));
      if (!rows.length) throw new UserError('Průběh se stáhne z Garminu při některé z příštích synchronizací.');
      return JSON.parse(rows[0].series_json);
    }
    if (p === '/api/running/weekly') return weeklySnapshot('running_weekly', Number(q.get('weeks')) || 12);
    if (p === '/api/strength/volume') return weeklySnapshot('strength_volume', Number(q.get('weeks')) || 12);
    if ((m = p.match(/^\/api\/export\/(\w+)$/))) {
      const exp = EXPORTS[m[1]];
      if (!exp) throw new Error('Neznámý export');
      const [table, cols, order] = exp;
      const rows = await fetchAll(() => sb.from(table).select(cols).order(order));
      return new Blob([toCsv(cols.split(', '), rows)], { type: 'text/csv;charset=utf-8' });
    }
    if (p === '/api/sync/status') {
      const [rows, latest, last] = await Promise.all([
        run(sb.from('sync_log').select('*').order('id', { ascending: false }).limit(1)),
        run(sb.from('daily_summary').select('date').or('steps.not.is.null,resting_hr.not.is.null').order('date', { ascending: false }).limit(1)),
        lastFinishedSync(),
      ]);
      const out = rows[0] ? { ...rows[0] } : { status: 'never' };
      out.health = syncHealth(last);
      out.latest_day = latest[0] ? latest[0].date : null;
      return out;
    }
    if (p === '/api/sync' && method === 'POST') {
      await triggerSync(Number(q.get('days')) || 7);
      return { status: 'started' };
    }
    throw new Error(`Neznámá cesta ${p}`);
  }

  /* ---------- přihlášení ---------- */
  let loginPromise = null;
  async function requireLogin(force = false) {
    if (!force) {
      const { data } = await sb.auth.getSession();
      if (data.session) return data.session;
    }
    if (!loginPromise) loginPromise = showLogin().finally(() => { loginPromise = null; });
    return loginPromise;
  }
  function showLogin() {
    return new Promise((resolve) => {
      const dlg = document.getElementById('loginDlg'), err = document.getElementById('loginErr');
      const form = document.getElementById('loginForm');
      err.hidden = true;
      dlg.addEventListener('cancel', (e) => e.preventDefault());   // bez přihlášení aplikace nic neukáže
      form.onsubmit = async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button');
        btn.disabled = true;
        try {
          const { data, error } = await sb.auth.signInWithPassword({
            email: document.getElementById('loginEmail').value.trim(),
            password: document.getElementById('loginPassword').value,
          });
          if (error) throw new UserError('E-mail nebo heslo nesedí.');
          const owner = await sb.from('owners').select('user_id').limit(1);
          if (owner.error || !owner.data.length) {
            await sb.auth.signOut();
            throw new UserError('Účet nemá přístup k datům. Zapiš ho do tabulky owners (viz README).');
          }
          document.getElementById('loginPassword').value = '';
          dlg.close();
          resolve(data.session);
        } catch (x) {
          err.textContent = x instanceof UserError ? x.message : 'Přihlášení se nepodařilo. Zkontroluj připojení.';
          err.hidden = false;
        } finally { btn.disabled = false; }
      };
      if (!dlg.open) dlg.showModal();
    });
  }
  async function logout() {
    await sb.auth.signOut();
    location.reload();
  }

  return { api, logout, UserError, syncHealth, toCsv };
})();
const { api, logout, UserError } = SportifyData;
