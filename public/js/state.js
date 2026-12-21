// Progreso del jugador. Se guarda en el navegador y, si Firebase está activo, también en Firestore.

const KEY = 'zeidy-english-v1';
const listeners = new Set();

function today() {
  return new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD en hora local
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

function fresh() {
  return {
    version: 1,
    name: '',
    createdAt: new Date().toISOString(),
    xp: 0,
    coins: 0,
    streak: { count: 0, lastDay: null, best: 0 },
    activeDays: [],
    lessons: {},      // lessonId -> { done, bestScore, completedAt }
    zones: {},        // zoneId -> { stampAt }
    mistakes: {},     // exerciseId -> veces fallado
    feedback: [],     // respuestas a la encuesta del piloto
    events: []        // métricas del piloto (últimos 300)
  };
}

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...fresh(), ...JSON.parse(raw) } : fresh();
  } catch {
    return fresh();
  }
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* almacenamiento no disponible: el progreso vive solo en memoria */
  }
  listeners.forEach(fn => fn(state));
}

export function getState() {
  return state;
}

export function replaceState(next) {
  state = { ...fresh(), ...next };
  persist();
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setName(name) {
  state.name = name.trim().slice(0, 30);
  logEvent('signup');
  persist();
}

export function logEvent(type, data = {}) {
  state.events.push({ type, at: new Date().toISOString(), ...data });
  if (state.events.length > 300) state.events = state.events.slice(-300);
}

// Marca el día como activo y actualiza la racha.
export function touchDay() {
  const d = today();
  if (state.streak.lastDay === d) return;
  const gap = state.streak.lastDay ? daysBetween(state.streak.lastDay, d) : null;
  state.streak.count = gap === 1 ? state.streak.count + 1 : 1;
  state.streak.best = Math.max(state.streak.best, state.streak.count);
  state.streak.lastDay = d;
  if (!state.activeDays.includes(d)) state.activeDays.push(d);
  logEvent('day_active', { day: d, streak: state.streak.count });
  persist();
}

export function currentStreak() {
  const s = state.streak;
  if (!s.lastDay) return 0;
  return daysBetween(s.lastDay, today()) <= 1 ? s.count : 0;
}

export function recordMistake(exerciseId) {
  state.mistakes[exerciseId] = (state.mistakes[exerciseId] || 0) + 1;
}

export function completeLesson(lessonId, { score, xp, coins }) {
  const prev = state.lessons[lessonId];
  state.lessons[lessonId] = {
    done: true,
    bestScore: Math.max(prev?.bestScore || 0, score),
    completedAt: prev?.completedAt || new Date().toISOString()
  };
  state.xp += xp;
  state.coins += coins;
  logEvent('lesson_complete', { lessonId, score });
  persist();
}

export function completeZone(zoneId) {
  const first = !state.zones[zoneId];
  if (first) {
    state.zones[zoneId] = { stampAt: new Date().toISOString() };
    state.coins += 20;
    state.xp += 50;
  }
  logEvent('zone_complete', { zoneId, first });
  persist();
  return first;
}

export function isLessonDone(id) {
  return Boolean(state.lessons[id]?.done);
}

export function hasStamp(zoneId) {
  return Boolean(state.zones[zoneId]);
}

export function addFeedback(entry) {
  state.feedback = [...(state.feedback || []), { ...entry, at: new Date().toISOString() }].slice(-20);
  logEvent('feedback', { rating: entry.rating, recommend: entry.recommend, pay: entry.pay, plan: entry.plan, period: entry.period });
  persist();
}

export function resetProgress() {
  state = fresh();
  persist();
}

export function save() {
  persist();
}
