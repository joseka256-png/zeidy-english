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
    review: {},       // exerciseId -> { box: 1..5, due: AAAA-MM-DD } (repaso diario)
    reviewDays: [],   // días en que se completó el repaso
    paused: {},       // práctica a medias: 'lesson:id' | 'review:AAAA-MM-DD' | 'boss:zona' -> avance
    games: {},        // gameId -> { best, plays }
    gameCoins: { day: null, earned: 0 }, // monedas ganadas jugando hoy (con tope diario)
    freezes: 0,       // protectores de racha comprados con monedas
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

// urgent = un logro (lección, jefe, repaso, juego, compra, encuesta): se respalda en la nube de inmediato.
function persist(urgent = false) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* almacenamiento no disponible: el progreso vive solo en memoria */
  }
  listeners.forEach(fn => fn(state, urgent));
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
  const missed = gap ? gap - 1 : 0;
  if (gap === 1) {
    state.streak.count += 1;
  } else if (missed > 0 && missed <= (state.freezes || 0)) {
    // Los protectores cubren los días que no jugó y la racha sigue.
    state.freezes -= missed;
    state.streak.count += 1;
    logEvent('freeze_used', { missed });
  } else {
    state.streak.count = 1;
  }
  state.streak.best = Math.max(state.streak.best, state.streak.count);
  state.streak.lastDay = d;
  if (!state.activeDays.includes(d)) state.activeDays.push(d);
  logEvent('day_active', { day: d, streak: state.streak.count });
  persist();
}

export function currentStreak() {
  const s = state.streak;
  if (!s.lastDay) return 0;
  return daysBetween(s.lastDay, today()) <= 1 + (state.freezes || 0) ? s.count : 0;
}

export function recordMistake(exerciseId) {
  state.mistakes[exerciseId] = (state.mistakes[exerciseId] || 0) + 1;
  if (state.myListCleared) delete state.myListCleared[exerciseId];
}

// «Mi lista» en La Pulpería: lo acertado sale de la lista (el conteo de errores se guarda para el piloto).
export function clearFromMyList(exerciseId) {
  state.myListCleared = state.myListCleared || {};
  state.myListCleared[exerciseId] = true;
  persist();
}

export function inMyList(exerciseId) {
  return !state.myListCleared?.[exerciseId];
}

// ---------- Repaso diario: 5 cajas con intervalos crecientes ----------
// Caja 1: vuelve mañana · 2: en 3 días · 3: en 7 · 4: en 14 · 5 (dominado): en 30.
const BOX_DAYS = [0, 1, 3, 7, 14, 30];

function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + n).toLocaleDateString('en-CA');
}

export function todayKey() {
  return today();
}

// Un error en una lección manda el ejercicio a la caja 1.
export function scheduleReview(exerciseId) {
  state.review = state.review || {};
  state.review[exerciseId] = { box: 1, due: addDays(today(), BOX_DAYS[1]) };
}

// Resultado en el repaso: acierto sube una caja; fallo vuelve a la caja 1.
export function reviewResult(exerciseId, correct) {
  state.review = state.review || {};
  const current = state.review[exerciseId];
  if (!current && correct) return; // extra al azar acertado: no se agenda
  const box = !current ? 1 : correct ? Math.min(current.box + 1, 5) : 1;
  state.review[exerciseId] = { box, due: addDays(today(), BOX_DAYS[box]) };
}

export function dueReviews() {
  const d = today();
  return Object.entries(state.review || {})
    .filter(([, r]) => r.due <= d)
    .sort((a, b) => a[1].box - b[1].box || a[1].due.localeCompare(b[1].due))
    .map(([id]) => id);
}

export function reviewDoneToday() {
  return (state.reviewDays || []).includes(today());
}

export function completeReview({ total, right }) {
  state.reviewDays = [...new Set([...(state.reviewDays || []), today()])].slice(-120);
  const xp = 5 + right * 2;
  state.xp += xp;
  state.coins += 5;
  logEvent('review_complete', { total, right });
  persist(true);
  return xp;
}

export function reviewStats() {
  const boxes = [0, 0, 0, 0, 0, 0];
  for (const r of Object.values(state.review || {})) boxes[r.box]++;
  return { boxes, mastered: boxes[5], learning: boxes[1] + boxes[2] + boxes[3] + boxes[4] };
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
  persist(true);
}

export function completeZone(zoneId) {
  const first = !state.zones[zoneId];
  if (first) {
    state.zones[zoneId] = { stampAt: new Date().toISOString() };
    state.coins += 20;
    state.xp += 50;
  }
  logEvent('zone_complete', { zoneId, first });
  persist(true);
  return first;
}

// ---------- Práctica a medias: se guarda tras cada respuesta para seguir a ratitos ----------
export function savePractice(key, snapshot) {
  state.paused = state.paused || {};
  state.paused[key] = { ...snapshot, at: new Date().toISOString() };
  persist();
}

export function getPractice(key) {
  return state.paused?.[key] || null;
}

export function clearPractice(key) {
  if (!state.paused?.[key]) return;
  delete state.paused[key];
  persist();
}

// El repaso guardado de otro día ya no sirve: la misión cambia cada día.
export function dropOldReviews() {
  const keep = `review:${todayKey()}`;
  let changed = false;
  for (const key of Object.keys(state.paused || {})) {
    if (key.startsWith('review:') && key !== keep) { delete state.paused[key]; changed = true; }
  }
  if (changed) persist();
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
  persist(true);
}

export function resetProgress() {
  state = fresh();
  persist();
}

export function save() {
  persist();
}

// ---------- Juegos y tienda ----------
export const GAME_COIN_CAP = 30;   // monedas máximas por día jugando
export const FREEZE_PRICE = 50;
export const FREEZE_MAX = 2;

export function gameStats(id) {
  state.games = state.games || {};
  return state.games[id] || { best: 0, plays: 0 };
}

export function finishGame(id, score, coinsEarned) {
  const prev = gameStats(id);
  const isRecord = score > prev.best;
  state.games[id] = { best: Math.max(prev.best, score), plays: prev.plays + 1 };
  const day = today();
  if (state.gameCoins?.day !== day) state.gameCoins = { day, earned: 0 };
  const coins = Math.max(0, Math.min(coinsEarned, GAME_COIN_CAP - state.gameCoins.earned));
  state.gameCoins.earned += coins;
  state.coins += coins;
  logEvent('game_play', { game: id, score, coins });
  persist(true);
  return { coins, isRecord, best: state.games[id].best, capReached: state.gameCoins.earned >= GAME_COIN_CAP };
}

export function gameCoinsLeftToday() {
  return state.gameCoins?.day === today() ? GAME_COIN_CAP - state.gameCoins.earned : GAME_COIN_CAP;
}

export function buyFreeze() {
  if (state.coins < FREEZE_PRICE || (state.freezes || 0) >= FREEZE_MAX) return false;
  state.coins -= FREEZE_PRICE;
  state.freezes = (state.freezes || 0) + 1;
  logEvent('buy_freeze');
  persist(true);
  return true;
}
