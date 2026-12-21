// Cálculo de los 7 criterios del piloto (metas aprobadas en el documento del proyecto).
// Funciones puras: reciben los datos y la fecha de hoy, sin tocar Firebase.

export const FIRST_ZONE = 'aeropuerto-sjo';
export const PRICE_PER_MTOK = { input: 0.10, output: 0.50 }; // USD, modelo económico del tutor

export const GOALS = {
  completion: 70,   // % que completa la primera zona
  nextDay: 60,      // % que vuelve al día siguiente
  week3: 40,        // % activo 3+ días en la semana 3
  pay: 40,          // % que escoge un plan de pago (Viajero o Plus)
  recommend: 8,     // promedio de recomendación 0–10
  aiCost: 1         // USD al mes por usuario activo
};

const DAY_MS = 86400000;

export function localDay(value) {
  return new Date(value).toLocaleDateString('en-CA');
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + n).toLocaleDateString('en-CA');
}

function daysBetween(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((new Date(yb, mb - 1, db) - new Date(ya, ma - 1, da)) / DAY_MS);
}

function pct(part, total) {
  return total ? Math.round((part / total) * 100) : null;
}

// Última respuesta de cada persona.
function latestFeedback(feedback, users) {
  const byUser = new Map();
  const stamp = f => (typeof f.createdAt?.seconds === 'number' ? f.createdAt.seconds * 1000 : f.at ? Date.parse(f.at) : 0);
  const all = [
    ...feedback,
    ...users.flatMap(u => (u.progress?.feedback || []).map(f => ({ ...f, uid: u.id })))
  ];
  for (const f of all) {
    const prev = byUser.get(f.uid);
    if (!prev || stamp(f) >= stamp(prev)) byUser.set(f.uid, f);
  }
  return [...byUser.values()];
}

export function computeMetrics({ users = [], feedback = [], usage = [] }, today = localDay(Date.now()), contentOk = false) {
  const players = users.filter(u => u.progress && u.progress.createdAt);
  const rows = players.map(u => {
    const p = u.progress;
    const signup = localDay(p.createdAt);
    const active = new Set(p.activeDays || []);
    const age = daysBetween(signup, today);
    const week3Days = [...active].filter(d => { const k = daysBetween(signup, d); return k >= 14 && k <= 20; }).length;
    const lastActive = [...active].sort().at(-1) || signup;
    return {
      id: u.id,
      name: u.name || p.name || '',
      email: u.email || '',
      signup,
      age,
      activeDays: active.size,
      lastActive,
      completedFirst: Boolean(p.zones?.[FIRST_ZONE]),
      stamps: Object.keys(p.zones || {}).length,
      lessons: Object.keys(p.lessons || {}).length,
      nextDay: age >= 2 ? active.has(addDays(signup, 1)) : null,
      week3: age >= 21 ? week3Days >= 3 : null
    };
  });

  const answers = latestFeedback(feedback, users);
  const tokensIn = usage.reduce((s, u) => s + (u.inputTokens || 0), 0);
  const tokensOut = usage.reduce((s, u) => s + (u.outputTokens || 0), 0);
  const aiTotal = (tokensIn * PRICE_PER_MTOK.input + tokensOut * PRICE_PER_MTOK.output) / 1e6;
  const activeLast30 = rows.filter(r => daysBetween(r.lastActive, today) <= 30).length;

  const evalNext = rows.filter(r => r.nextDay !== null);
  const evalWeek3 = rows.filter(r => r.week3 !== null);
  const recommendVals = answers.map(a => a.recommend).filter(v => typeof v === 'number');

  const criteria = [
    { key: 'completion', label: 'Completan la primera zona', goal: `${GOALS.completion} % o más`, value: pct(rows.filter(r => r.completedFirst).length, rows.length), unit: '%', n: rows.length, min: GOALS.completion },
    { key: 'nextDay', label: 'Vuelven al día siguiente', goal: `${GOALS.nextDay} % o más`, value: pct(evalNext.filter(r => r.nextDay).length, evalNext.length), unit: '%', n: evalNext.length, min: GOALS.nextDay },
    { key: 'week3', label: 'Activos la semana 3 (3+ días)', goal: `${GOALS.week3} % o más · obligatorio`, value: pct(evalWeek3.filter(r => r.week3).length, evalWeek3.length), unit: '%', n: evalWeek3.length, min: GOALS.week3, required: true },
    { key: 'pay', label: 'Escogen un plan de pago', goal: `${GOALS.pay} % o más (Viajero o Plus)`, value: pct(answers.filter(a => a.pay === 'si').length, answers.length), unit: '%', n: answers.length, min: GOALS.pay },
    { key: 'recommend', label: 'Lo recomendarían (0 a 10)', goal: `Promedio ${GOALS.recommend} o más`, value: recommendVals.length ? Math.round((recommendVals.reduce((a, b) => a + b, 0) / recommendVals.length) * 10) / 10 : null, unit: '', n: recommendVals.length, min: GOALS.recommend },
    { key: 'content', label: 'Errores graves de contenido', goal: '0 abiertos · revisión manual', value: contentOk ? 0 : null, unit: '', n: null, manual: true },
    { key: 'aiCost', label: 'Costo de IA por usuario activo', goal: `$${GOALS.aiCost} al mes o menos`, value: activeLast30 ? Math.round((aiTotal / activeLast30) * 100) / 100 : null, unit: 'USD', n: activeLast30, max: GOALS.aiCost }
  ];

  for (const c of criteria) {
    if (c.value === null) c.status = 'pending';
    else if (c.manual) c.status = contentOk ? 'ok' : 'pending';
    else if (c.max !== undefined) c.status = c.value <= c.max ? 'ok' : 'no';
    else c.status = c.value >= c.min ? 'ok' : 'no';
  }

  const met = criteria.filter(c => c.status === 'ok').length;
  const week3 = criteria.find(c => c.key === 'week3');
  const pending = criteria.filter(c => c.status === 'pending').length;
  let verdict;
  if (met >= 5 && week3.status === 'ok') verdict = 'pass';
  else if (met + pending >= 5 && week3.status !== 'no') verdict = 'open';
  else verdict = 'fail';

  return { rows, criteria, met, verdict, answers, tokensIn, tokensOut, aiTotal };
}

// Ejercicios más fallados por todo el grupo.
// Cuántas personas escogieron cada plan y cada periodo.
export function planSummary(answers) {
  const count = (key, value) => answers.filter(a => a[key] === value).length;
  return {
    viajero: count('plan', 'viajero'),
    plus: count('plan', 'plus'),
    ninguno: answers.filter(a => a.plan === 'ninguno' || (!a.plan && a.pay === 'no')).length,
    p3: count('period', '3'),
    p6: count('period', '6'),
    p12: count('period', '12')
  };
}

export function topMistakes(users, limit = 10) {
  const total = new Map();
  for (const u of users) {
    for (const [id, n] of Object.entries(u.progress?.mistakes || {})) total.set(id, (total.get(id) || 0) + n);
  }
  return [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}
