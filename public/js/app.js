// Zeidy English: pantallas y flujo del juego.
import { h, mount, zeidySays, shuffle, colones } from './ui.js';
import { speak, playCorrect, playWrong, playStamp, setRecordings, setDonaZeidyVoice } from './audio.js';
import * as S from './state.js';
import { createChoice } from './games/choice.js';
import { createBuild } from './games/build.js';
import { createError } from './games/error.js';
import { createMatch } from './games/match.js';
import { initArcade, showArcade } from './arcade.js';
import { createWrite } from './games/write.js';
import { initPulperia, pulperiaCard } from './pulperia.js';
import { firebaseEnabled, loginRequired, currentUser, signInWithGoogle, signOut, isInvited, isCreator, startSync, sendFeedback, getMembership, membershipActive } from './firebase.js';
import { initPlans, showPlans, plansCard } from './plans.js';

let world = null;
// Modo creador: las cuentas en la colección "admins" ven todas las zonas y lecciones desbloqueadas.
let creatorMode = false;
// Acceso: 'full' = invitados del piloto, administradores y planes activos (y el modo local); 'free' = lo gratis.
let access = 'full';
let membership = null;
let account = null;
let plansData = null;

// Lo gratis: las zonas que dice content/planes.json (nivel de Doña Zeidy y la primera zona).
function lockedByPlan(zoneMeta) {
  if (access === 'full' || !plansData) return false;
  return !zoneMeta.special && !plansData.gratis.zonas.includes(zoneMeta.id);
}

function pulperiaLocked(shelf, index) {
  if (access === 'full' || !plansData) return false;
  const rule = plansData.gratis.pulperia[shelf.id];
  if (rule === 'todo') return false;
  if (typeof rule === 'number') return index >= rule;
  if (typeof rule === 'string') return shelf.batches[index]?.level !== rule;
  return true;
}
const zoneCache = new Map();
// Todos los ejercicios de las zonas disponibles: id -> { ex, zoneName, lessonTitle, lessonId }.
const exerciseIndex = new Map();

async function loadJSON(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`No se pudo cargar ${path}`);
  return res.json();
}

async function loadZone(zoneMeta) {
  if (!zoneCache.has(zoneMeta.id)) zoneCache.set(zoneMeta.id, await loadJSON(zoneMeta.file));
  return zoneCache.get(zoneMeta.id);
}

function allZones() {
  return world.acts.flatMap(a => a.zones);
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// ---------- Barra superior ----------
function topbar({ back } = {}) {
  const st = S.getState();
  return h('header', { class: 'topbar' },
    back
      ? h('button', { class: 'icon-btn', 'aria-label': 'Volver', onclick: back }, '←')
      : h('div', { class: 'brand' }, h('img', { src: 'img/zeidy.svg', alt: 'Zeidy English' }), h('span', { class: 'brand-name' }, 'Zeidy English')),
    h('div', { class: 'spacer' }),
    h('span', { class: 'pill', title: 'Días seguidos' }, '🔥 ', String(S.currentStreak())),
    h('span', { class: 'pill', title: 'Monedas' }, '🪙 ', String(st.coins)),
    h('span', { class: 'pill', title: 'Experiencia' }, '⭐ ', String(st.xp))
  );
}

function tabbar(active) {
  const tab = (id, icon, label, onclick) =>
    h('button', { class: `btn ${active === id ? '' : 'ghost'}`, onclick, 'aria-current': active === id ? 'page' : null },
      h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, icon), h('span', {}, label));
  return h('nav', { class: 'tabbar' },
    tab('map', '🗺️', 'Mapa', showMap),
    tab('games', '🎮', 'Juegos', showArcade),
    tab('passport', '🛂', 'Pasaporte', showPassport),
    tab('feedback', '💬', 'Opinar', () => showFeedbackForm('menu'))
  );
}

// ---------- Bienvenida ----------
function showWelcome() {
  const input = h('input', { class: 'input', placeholder: 'Tu nombre', maxlength: '30', autocomplete: 'given-name', 'aria-label': 'Tu nombre' });
  const go = h('button', { class: 'btn sun', disabled: true, onclick: start }, '¡Empezar el viaje!');
  input.addEventListener('input', () => (go.disabled = input.value.trim().length < 2));
  input.addEventListener('keydown', e => e.key === 'Enter' && !go.disabled && start());
  function start() {
    S.setName(input.value);
    S.touchDay();
    showMap();
  }
  mount(
    h('section', { class: 'hero stack' },
      h('img', { src: 'img/zeidy.svg', alt: 'Zeidy' }),
      h('h1', {}, 'Zeidy English'),
      h('p', { class: 'muted' }, 'Aprendé inglés viajando: primero Costa Rica, después el mundo.')
    ),
    privacyNote(),
    h('div', { class: 'stack', style: { marginTop: '20px' } },
      zeidySays('¡Pura vida! Soy Zeidy y voy a ser tu guía. ¿Cómo te llamás?'),
      input,
      go
    )
  );
  input.focus();
}

// ---------- Mapa ----------
// Las zonas se desbloquean en orden: cada zona disponible pide el sello de la anterior.
// Devuelve la zona que falta completar, o null si ya se puede jugar.
function zoneGate(zone) {
  if (creatorMode || zone.special) return null;
  const playable = allZones().filter(z => z.available && !z.special);
  const index = playable.findIndex(z => z.id === zone.id);
  if (index <= 0) return null;
  const previous = playable.at(index - 1);
  return S.hasStamp(previous.id) ? null : previous;
}

function showMap() {
  setDonaZeidyVoice(false);
  S.touchDay();
  S.dropOldReviews();
  const st = S.getState();
  const acts = world.acts.map(act =>
    h('section', { class: 'act' },
      h('div', { class: 'act-head' }, h('h2', {}, act.name), h('span', {}, act.level)),
      h('div', { class: 'zone-list' }, act.zones.map((z, i) => {
        const done = S.hasStamp(z.id);
        const gate = zoneGate(z);
        const paid = z.available && lockedByPlan(z);
        const open = z.available && !gate && !paid;
        const cls = ['zone', done && 'done', !open && 'locked', z.special && 'special', paid && 'paid'].filter(Boolean).join(' ');
        const note = !z.available ? (creatorMode ? 'En construcción: todavía sin lecciones' : 'Próximamente') : paid ? '💎 Con un plan' : gate ? `Completá ${gate.name} primero` : null;
        return h('button', {
          class: cls,
          disabled: !open && !paid,
          onclick: () => (paid ? showPlans() : open && showZone(z))
        },
          h('span', { class: 'badge' }, done ? '✓' : z.special ? '♥' : String(i + 1)),
          h('span', { class: 'meta' }, h('b', {}, z.name),
            h('small', {}, z.situation),
            z.situationEn ? h('small', { class: 'en-sub', lang: 'en' }, z.situationEn) : null,
            note ? h('small', { class: 'gate-note' }, note) : null),
          h('span', { 'aria-hidden': 'true' }, open ? '›' : paid ? '💎' : !z.available && creatorMode ? '🚧' : '🔒')
        );
      }))
    )
  );
  const greet = st.xp === 0
    ? `¡Hola, ${st.name}! Tu primer trabajo es en el aeropuerto. Tocá «Aeropuerto SJO» para empezar.`
    : `¡Hola de nuevo, ${st.name}! Little by little se llega lejos.`;
  mount(topbar(), zeidySays(greet), plansCard(), reviewCard(), pulperiaCard(), ...acts, tabbar('map'), accountFooter());
}

function privacyNote() {
  return h('p', { class: 'muted small', style: { textAlign: 'center', marginTop: '12px' } },
    'Al jugar aceptás nuestra ', h('a', { href: 'privacidad.html', target: '_blank', rel: 'noopener' }, 'política de privacidad'), '.');
}

function accountFooter() {
  if (!firebaseEnabled()) return h('p', { class: 'muted small', style: { textAlign: 'center', marginTop: '16px' } }, 'Modo local: tu progreso se guarda en este dispositivo.');
  return h('p', { class: 'muted small', style: { textAlign: 'center', marginTop: '16px' } },
    creatorMode ? h('b', {}, '🛠️ Modo creador: todo desbloqueado · ') : null,
    membershipActive(membership) ? h('span', {}, `💎 Plan activo hasta el ${membership.hasta.split('-').reverse().join('/')} · `) : null,
    'Progreso respaldado en la nube · ',
    h('button', { class: 'icon-btn small', onclick: async () => { await signOut(); location.reload(); } }, 'Cerrar sesión'));
}

// ---------- Zona ----------
async function showZone(zoneMeta) {
  setDonaZeidyVoice(Boolean(zoneMeta.special));
  const zone = await loadZone(zoneMeta);
  S.logEvent('zone_open', { zoneId: zone.id });
  let unlocked = true;
  const items = zone.lessons.map((lesson, i) => {
    const done = S.isLessonDone(lesson.id);
    const open = creatorMode || unlocked;
    if (!done) unlocked = false;
    const paused = S.getPractice(lessonKey(lesson));
    return h('button', {
      class: `lesson-item ${done ? 'done' : ''} ${open ? '' : 'locked'}`,
      disabled: !open,
      onclick: () => showTeach(zone, lesson)
    },
      h('span', { class: 'num' }, done ? '✓' : String(i + 1)),
      h('span', { class: 'meta', style: { flex: '1' } }, h('b', {}, lesson.title), h('br'),
        paused ? h('small', { class: 'paused-note' }, `Vas por ${paused.doneCount} de ${paused.total} · tocá para seguir`) : h('small', { class: 'muted' }, lesson.goal),
        lesson.goalEn ? h('small', { class: 'en-sub', lang: 'en' }, lesson.goalEn) : null),
      h('span', {}, open ? '›' : '🔒')
    );
  });
  const bossOpen = creatorMode || unlocked;
  const bossPaused = S.getPractice(`boss:${zone.id}`);
  items.push(h('button', {
    class: `lesson-item boss ${S.hasStamp(zone.id) ? 'done' : ''} ${bossOpen ? '' : 'locked'}`,
    disabled: !bossOpen,
    onclick: () => showBoss(zone)
  },
    h('span', { class: 'num' }, '★'),
    h('span', { class: 'meta', style: { flex: '1' } }, h('b', {}, zone.boss.title), h('br'),
      bossPaused ? h('small', { class: 'paused-note' }, `Vas por ${bossPaused.turn} de ${bossPaused.total} · tocá para seguir`) : h('small', { class: 'muted' }, 'Conversación con tu turista')),
    h('span', {}, bossOpen ? '›' : '🔒')
  ));
  mount(
    topbar({ back: showMap }),
    h('div', { class: 'stack' },
      h('div', {}, h('h1', {}, zone.name), h('p', { class: 'muted' }, `${zone.place} · Nivel ${zone.level}`)),
      zeidySays(zone.intro),
      ...items
    )
  );
}

// ---------- Enseñanza ----------
function practiceButtons(zone, lesson) {
  const paused = S.getPractice(lessonKey(lesson));
  if (!paused) return [h('button', { class: 'btn sun', onclick: () => runLesson(zone, lesson) }, 'Practicar')];
  return [
    h('button', { class: 'btn sun', onclick: () => runLesson(zone, lesson) }, `Seguir donde quedé (${paused.doneCount} de ${paused.total})`),
    h('button', { class: 'btn ghost', onclick: () => { S.clearPractice(lessonKey(lesson)); runLesson(zone, lesson); } }, 'Empezar de nuevo')
  ];
}

function showTeach(zone, lesson) {
  const t = lesson.teach;
  S.logEvent('lesson_start', { lessonId: lesson.id });
  mount(
    topbar({ back: () => showZone(zoneMetaOf(zone)) }),
    h('div', { class: 'stack' },
      h('h2', {}, lesson.title),
      zeidySays(t.zeidy),
      h('div', { class: 'card stack' },
        h('h3', {}, 'Lo importante'),
        h('ul', { class: 'points' }, t.points.map(p => h('li', {}, p)))
      ),
      h('div', { class: 'card stack' },
        h('h3', {}, 'Frases útiles'),
        h('table', { class: 'vocab' }, h('tbody', {}, t.vocab.map(([en, es]) =>
          h('tr', {},
            h('td', {}, en),
            h('td', { class: 'muted' }, es),
            h('td', { style: { textAlign: 'right' } }, h('button', { class: 'speak', 'aria-label': `Escuchar ${en}`, onclick: () => speak(en.replace('…', '')) }, '🔊'))
          )
        )))
      ),
      ...practiceButtons(zone, lesson)
    )
  );
}

function zoneMetaOf(zone) {
  return allZones().find(z => z.id === zone.id);
}

const builders = { choice: createChoice, listen: createChoice, build: createBuild, error: createError, match: createMatch, write: createWrite };

// ---------- Sesión de ejercicios (lecciones y repaso) ----------
// Lo que se falla vuelve al final de la sesión. onFirstTry recibe el resultado del primer intento de cada ejercicio.
// saveKey guarda el avance tras cada respuesta; si ya había avance guardado, se retoma desde ahí.
function runPractice({ exercises, kind, saveKey, onExit, onFirstTry, onFinish }) {
  const byId = new Map(exercises.map(e => [e.id, e]));
  const saved = saveKey ? S.getPractice(saveKey) : null;
  const queue = saved ? saved.queue.map(id => byId.get(id)).filter(Boolean) : [...exercises];
  const total = exercises.length;
  const firstTry = new Map(saved ? Object.entries(saved.firstTry || {}) : []);
  let doneCount = saved ? Math.min(saved.doneCount || 0, total) : 0;
  if (saved && !queue.length) queue.push(...exercises.filter(e => !firstTry.has(e.id)));

  function snapshot() {
    if (!saveKey) return;
    S.savePractice(saveKey, { ...S.getPractice(saveKey), queue: queue.map(e => e.id), firstTry: Object.fromEntries(firstTry), doneCount, total });
  }

  function next() {
    if (!queue.length) {
      const right = [...firstTry.values()].filter(Boolean).length;
      if (saveKey) S.clearPractice(saveKey);
      return onFinish({ total, right, score: Math.round((right / total) * 100) });
    }
    renderExercise(queue.shift());
  }

  function renderExercise(ex) {
    const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(doneCount) },
      h('div', { style: { width: `${(doneCount / total) * 100}%` } }));
    const checkBtn = h('button', { class: 'btn check-btn', disabled: true }, 'Comprobar');
    const footer = h('div', { class: 'footer' }, checkBtn);
    const ctx = {
      setReady: ready => (checkBtn.disabled = !ready),
      finish: result => showFeedback(result)
    };
    const game = builders[ex.type](ex, ctx);
    if (game.selfChecking) checkBtn.hidden = true;
    checkBtn.addEventListener('click', () => {
      checkBtn.hidden = true;
      showFeedback(game.check());
    });

    function showFeedback(result) {
      if (!firstTry.has(ex.id)) {
        firstTry.set(ex.id, result.correct);
        onFirstTry?.(ex, result.correct);
      }
      if (result.correct) {
        doneCount++;
        playCorrect();
      } else {
        playWrong();
        queue.push(ex);
      }
      const box = h('div', { class: `feedback ${result.correct ? 'ok' : 'bad'}` },
        h('h3', {}, result.correct ? '¡Very good! 🎉' : 'Casi… vamos de nuevo'),
        !result.correct && result.solution ? h('p', {}, h('b', {}, 'Respuesta: '), result.solution) : null,
        result.explain ? h('p', {}, result.explain) : null,
        !result.correct ? h('p', { class: 'small' }, 'Este ejercicio vuelve al final para practicarlo otra vez.') : null,
        h('button', { class: `btn ${result.correct ? '' : 'coral'}`, onclick: next }, 'Continuar')
      );
      footer.replaceChildren(box);
      box.querySelector('button').focus();
      bar.firstChild.style.width = `${(doneCount / total) * 100}%`;
      snapshot();
    }

    mount(
      h('div', { class: 'row' },
        h('button', { class: 'icon-btn', 'aria-label': 'Salir (tu avance queda guardado)', onclick: onExit }, '✕'),
        bar),
      ex.context ? h('p', { class: 'muted small', style: { margin: '8px 0 0' } }, ex.context) : null,
      h('p', { class: 'ex-prompt', 'data-ex': ex.id }, ex.prompt),
      game.el,
      footer
    );
  }

  next();
}

function lessonKey(lesson) {
  return `lesson:${lesson.id}`;
}

function runLesson(zone, lesson) {
  runPractice({
    exercises: lesson.exercises,
    kind: 'la lección',
    saveKey: lessonKey(lesson),
    onExit: () => showZone(zoneMetaOf(zone)),
    onFirstTry: (ex, correct) => {
      if (!correct) {
        S.recordMistake(ex.id);
        S.scheduleReview(ex.id);
      }
    },
    onFinish: ({ score, right }) => {
      const xp = 10 + right * 2;
      const coins = score === 100 ? 10 : 5;
      S.completeLesson(lesson.id, { score, xp, coins });
      const msg = score === 100
        ? '¡Perfecto! Ni un solo error. Very good!'
        : score >= 70 ? '¡Muy bien! Lo que fallaste vuelve mañana en el repaso del día.'
          : 'Lo terminaste, y eso es lo importante. Lo que costó lo repasamos mañana. Little by little.';
      mount(
        h('section', { class: 'result' },
          h('div', { class: 'big' }, score === 100 ? '🏆' : '🎉'),
          h('h1', {}, '¡Lección completada!'),
          h('div', { class: 'stats' },
            h('span', { class: 'pill' }, `✅ ${score}% a la primera`),
            h('span', { class: 'pill' }, `⭐ +${xp}`),
            h('span', { class: 'pill' }, `🪙 +${coins}`)),
          zeidySays(msg),
          h('button', { class: 'btn', onclick: () => showZone(zoneMetaOf(zone)) }, 'Seguir')
        )
      );
    }
  });
}

// ---------- Repaso diario ----------
// Hasta 10 ejercicios que "tocan" hoy, más 2 de lecciones ya vistas para no olvidarlas.
function reviewKey() {
  return `review:${S.todayKey()}`;
}

function buildMission() {
  const saved = S.getPractice(reviewKey());
  if (saved?.ids) return saved.ids.map(id => exerciseIndex.get(id)).filter(Boolean);
  const due = S.dueReviews().filter(id => exerciseIndex.has(id)).slice(0, 10);
  const seen = new Set(due);
  const pool = [...exerciseIndex.values()].filter(e => S.isLessonDone(e.lessonId) && !seen.has(e.ex.id));
  const extra = shuffle(pool).slice(0, due.length ? 2 : 6).map(e => e.ex.id);
  return [...due, ...extra].map(id => exerciseIndex.get(id));
}

function reviewCard() {
  const anyLesson = [...exerciseIndex.values()].some(e => S.isLessonDone(e.lessonId));
  if (!anyLesson) return null;
  if (S.reviewDoneToday()) {
    return h('div', { class: 'card review-card done' },
      h('b', {}, '✅ Repaso de hoy completado'),
      h('p', { class: 'muted small' }, 'Mañana Zeidy te tiene otra misión.'));
  }
  const due = S.dueReviews().filter(id => exerciseIndex.has(id)).length;
  const paused = S.getPractice(reviewKey());
  if (paused) {
    return h('div', { class: 'card review-card' },
      h('div', { class: 'row' },
        h('div', { style: { flex: '1' } },
          h('b', {}, '🔁 Repaso a medias'),
          h('p', { class: 'muted small' }, `Vas por ${paused.doneCount} de ${paused.total}. Seguí cuando tengás un ratito.`)),
        h('button', { class: 'btn sun', style: { width: 'auto' }, onclick: showReview }, 'Seguir')));
  }
  return h('div', { class: 'card review-card' },
    h('div', { class: 'row' },
      h('div', { style: { flex: '1' } },
        h('b', {}, '🔁 Repaso del día'),
        h('p', { class: 'muted small' }, due
          ? `${due} ejercicio${due === 1 ? '' : 's'} que te costaron, más un par de sorpresa · 5 a 10 minutos`
          : 'Unos ejercicios de lo que ya aprendiste, para que no se olvide')),
      h('button', { class: 'btn sun', style: { width: 'auto' }, onclick: showReview }, 'Empezar')));
}

function showReview() {
  const mission = buildMission();
  if (!mission.length) return showMap();
  const topics = [...new Set(mission.map(m => m.lessonTitle))].slice(0, 2).join(' y ');
  S.logEvent('review_start', { total: mission.length });
  mount(
    topbar({ back: showMap }),
    h('div', { class: 'stack' },
      h('h2', {}, 'Repaso del día'),
      zeidySays(`Hoy repasamos ${topics}. Lo que fallás vuelve pronto; lo que acertás se espacia más. Así se queda en la memoria.`),
      h('button', {
        class: 'btn sun',
        onclick: () => {
          if (!S.getPractice(reviewKey())) {
            const ids = mission.map(m => m.ex.id);
            S.savePractice(reviewKey(), { ids, queue: ids, firstTry: {}, doneCount: 0, total: ids.length });
          }
          runPractice({
          exercises: mission.map(m => ({ ...m.ex, context: `${m.zoneName} · ${m.lessonTitle}` })),
          kind: 'el repaso',
          saveKey: reviewKey(),
          onExit: showMap,
          onFirstTry: (ex, correct) => S.reviewResult(ex.id, correct),
          onFinish: ({ total, right, score }) => {
            const xp = S.completeReview({ total, right });
            const st = S.reviewStats();
            mount(h('section', { class: 'result' },
              h('div', { class: 'big' }, '🔁'),
              h('h1', {}, '¡Repaso completado!'),
              h('div', { class: 'stats' },
                h('span', { class: 'pill' }, `✅ ${score}% a la primera`),
                h('span', { class: 'pill' }, `⭐ +${xp}`),
                h('span', { class: 'pill' }, `🏅 ${st.mastered} dominados`)),
              zeidySays(score >= 80 ? '¡Very good! Se nota que lo estás aprendiendo de verdad.' : 'Bien hecho. Lo que costó vuelve mañana; así es como se aprende.'),
              h('button', { class: 'btn', onclick: showMap }, 'Volver al mapa')));
          }
          });
        }
      }, S.getPractice(reviewKey()) ? 'Seguir el repaso' : `Empezar (${mission.length} ejercicios)`)
    )
  );
}

// ---------- Jefe final (conversación) ----------
function showBoss(zone) {
  const boss = zone.boss;
  const chat = h('div', { class: 'chat' });
  const footer = h('div', { class: 'footer' });
  const bossKey = `boss:${zone.id}`;
  const saved = S.getPractice(bossKey);
  let turn = Math.min(saved?.turn || 0, boss.turns.length - 1);
  let mistakes = saved?.mistakes || 0;
  S.logEvent(saved ? 'boss_resume' : 'boss_start', { zoneId: zone.id, turn });

  function them(text, quiet = false) {
    chat.append(h('div', { class: 'msg them' }, h('span', { class: 'who' }, boss.character), text,
      ' ', h('button', { class: 'speak', 'aria-label': 'Escuchar', onclick: () => speak(text) }, '🔊')));
    if (!quiet) speak(text);
  }
  function me(text) {
    chat.append(h('div', { class: 'msg me' }, h('span', { class: 'who' }, 'Vos'), text));
  }

  function ask() {
    const t = boss.turns[turn];
    them(t.say);
    renderOptions(t);
  }

  function renderOptions(t) {
    const opts = shuffle(t.options.map((text, i) => ({ text, i })));
    footer.replaceChildren(h('div', { class: 'stack' }, opts.map(o =>
      h('button', { class: 'option', onclick: () => answer(t, o) }, o.text))));
    chat.lastChild?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function answer(t, o) {
    if (o.i === t.answer) {
      playCorrect({ voice: false });
      me(o.text);
      turn++;
      if (turn < boss.turns.length) {
        S.savePractice(bossKey, { turn, mistakes, total: boss.turns.length });
        footer.replaceChildren();
        setTimeout(ask, 700);
      } else {
        S.clearPractice(bossKey);
        footer.replaceChildren();
        setTimeout(() => zoneComplete(zone, mistakes), 900);
      }
    } else {
      playWrong();
      mistakes++;
      footer.replaceChildren(h('div', { class: 'feedback bad' },
        h('h3', {}, 'Mmm… el turista no te entendió bien'),
        h('p', {}, `Elegiste: «${o.text}»`),
        h('p', {}, t.explain),
        h('button', { class: 'btn coral', onclick: () => renderOptions(t) }, 'Intentar de nuevo')));
    }
  }

  // Si volvés a mitad de la conversación, se muestra lo que ya se habló.
  for (const t of boss.turns.slice(0, turn)) {
    them(t.say, true);
    me(t.options[t.answer]);
  }
  mount(
    topbar({ back: () => showZone(zoneMetaOf(zone)) }),
    h('div', { class: 'stack', style: { marginBottom: '12px' } }, h('h2', {}, boss.title),
      zeidySays(turn ? `¡Seguimos donde quedamos! Ya llevás ${turn} de ${boss.turns.length} respuestas.` : boss.intro)),
    chat,
    footer
  );
  setTimeout(ask, 500);
}

function zoneComplete(zone, mistakes) {
  const first = S.completeZone(zone.id);
  S.logEvent('boss_complete', { zoneId: zone.id, mistakes });
  playStamp();
  if (zoneMetaOf(zone)?.special) setTimeout(() => speak('very good'), 1200); // el «Very good!» de Doña Zeidy
  mount(
    h('section', { class: 'result' },
      h('h1', {}, '¡Zona completada!'),
      h('div', { class: 'stamp' }, h('div', {}, h('b', {}, zone.stamp.name), h('small', {}, zone.stamp.label), h('small', {}, new Date().toLocaleDateString('es-CR')))),
      first ? h('div', { class: 'stats' }, h('span', { class: 'pill' }, '⭐ +50'), h('span', { class: 'pill' }, '🪙 +20')) : null,
      zeidySays(zone.stamp.zeidy),
      h('button', { class: 'btn sun', onclick: showPassport }, 'Ver mi pasaporte'),
      first && !(S.getState().feedback || []).length
        ? h('button', { class: 'btn ghost', onclick: () => showFeedbackForm(`zona:${zone.id}`) }, '💬 Contanos qué te pareció')
        : null,
      h('button', { class: 'btn ghost', onclick: showMap }, 'Volver al mapa')
    )
  );
}

// ---------- Pasaporte ----------
function showPassport() {
  const st = S.getState();
  const slots = allZones().map(z => {
    const on = S.hasStamp(z.id);
    return h('div', { class: `slot ${on ? 'on' : ''}`, title: z.name },
      on ? h('div', {}, h('b', {}, '✓'), z.name) : z.name);
  });
  mount(
    topbar(),
    h('div', { class: 'passport' },
      h('h2', {}, 'PASAPORTE'),
      h('p', {}, h('b', {}, st.name || 'Viajero')),
      h('p', { class: 'small', style: { opacity: '.8' } }, `Racha: ${plural(S.currentStreak(), 'día', 'días')} · Mejor racha: ${plural(st.streak.best, 'día', 'días')} · Lecciones: ${Object.keys(st.lessons).length}`),
      h('div', { class: 'stamps' }, slots)
    ),
    tabbar('passport')
  );
}

// ---------- Opinión del piloto ----------
function showFeedbackForm(context) {
  const answers = { rating: null, recommend: null, plan: null, period: null };
  const send = h('button', { class: 'btn sun', disabled: true }, 'Enviar mi opinión');
  const comment = h('textarea', { class: 'input', id: 'fb-comment', rows: '4', maxlength: '1000', placeholder: 'Lo que te gustó, lo que te costó, lo que cambiarías…' });

  function group(key, values, labels) {
    const buttons = values.map((v, i) => {
      const b = h('button', {
        class: 'chip', type: 'button', 'aria-pressed': 'false',
        onclick: () => {
          answers[key] = v;
          buttons.forEach(x => { x.classList.toggle('picked', x === b); x.setAttribute('aria-pressed', String(x === b)); });
          send.disabled = answers.rating === null || answers.recommend === null || answers.plan === null;
        }
      }, labels ? labels[i] : String(v));
      return b;
    });
    return h('div', { class: 'bank', style: { justifyContent: 'flex-start' } }, buttons);
  }

  const planes = plansData?.planes || [];
  const planLabel = p => (p.months === 1 ? `Mensual · ${colones(p.perMonth)}` : `${p.name} · ${colones(p.perMonth)} al mes`);

  send.addEventListener('click', async () => {
    send.disabled = true;
    send.textContent = 'Enviando…';
    const entry = {
      ...answers,
      period: answers.plan === 'ninguno' ? null : String(planes.find(p => p.id === answers.plan)?.months ?? ''),
      pay: answers.plan && answers.plan !== 'ninguno' ? 'si' : 'no',
      comment: comment.value.trim().slice(0, 1000),
      context
    };
    S.addFeedback(entry);
    try { await sendFeedback(entry); } catch (err) { console.warn('No se pudo enviar el comentario', err); }
    mount(topbar(), h('section', { class: 'result' },
      h('div', { class: 'big' }, '💛'),
      h('h1', {}, '¡Gracias!'),
      zeidySays('Tu opinión nos ayuda muchísimo a mejorar el juego. Little by little lo vamos haciendo mejor.'),
      h('button', { class: 'btn', onclick: showMap }, 'Volver al mapa')));
  });

  mount(
    topbar({ back: showMap }),
    h('div', { class: 'stack' },
      h('h2', {}, 'Tu opinión'),
      zeidySays('Estás en el grupo de prueba de Zeidy English. Contanos con toda sinceridad qué te parece.'),
      h('div', { class: 'card stack' },
        h('h3', {}, '¿Qué te parece el juego hasta ahora?'),
        group('rating', [1, 2, 3, 4, 5], ['😞', '😕', '😐', '🙂', '😍'])),
      h('div', { class: 'card stack' },
        h('h3', {}, 'Del 0 al 10, ¿qué tan probable es que se lo recomiendes a un amigo?'),
        group('recommend', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])),
      h('div', { class: 'card stack' },
        h('h3', {}, 'Si el juego completo fuera de pago, ¿cuál plan escogerías?'),
        h('p', { class: 'muted small' }, 'Todas las zonas de Costa Rica y Estados Unidos, La Pulpería completa y los juegos. Precios con IVA incluido.'),
        group('plan', [...planes.map(p => p.id), 'ninguno'], [...planes.map(planLabel), 'Ninguno'])),
      h('div', { class: 'card stack' },
        h('h3', {}, '¿Qué mejorarías o qué te gustó? (opcional)'),
        comment),
      send
    )
  );
}

// ---------- Inicio de sesión del piloto ----------
function showLogin(message) {
  mount(
    h('section', { class: 'hero stack' },
      h('img', { src: 'img/zeidy.svg', alt: 'Zeidy' }),
      h('h1', {}, 'Zeidy English'),
      h('p', { class: 'muted' }, 'Piloto privado')
    ),
    h('div', { class: 'stack', style: { marginTop: '20px' } },
      zeidySays(message || 'Este piloto es solo por invitación. Entrá con la cuenta de Google que te registramos.'),
      h('button', {
        class: 'btn', onclick: async () => {
          try {
            const user = await signInWithGoogle();
            await enter(user);
          } catch (err) {
            console.error(err);
            showLogin('No se pudo iniciar sesión. Intentá de nuevo.');
          }
        }
      }, 'Entrar con Google'),
      privacyNote()
    )
  );
}

async function enter(user) {
  account = user;
  const [invited, creator, member] = await Promise.all([isInvited(user), isCreator(user), getMembership(user)]);
  creatorMode = creator;
  membership = member;
  access = invited || creator || membershipActive(member) ? 'full' : 'free';
  await startSync(user);
  if (!S.getState().name) S.setName((user.displayName || '').split(' ')[0] || 'Viajero');
  showMap();
}

// ---------- Material para los juegos: solo de lecciones completadas ----------
const lessonMaterial = new Map(); // lessonId -> { words, questions }

function gamePools() {
  const words = [];
  const questions = [];
  const seen = new Set();
  for (const [id, m] of lessonMaterial) {
    if (!creatorMode && !S.isLessonDone(id)) continue;
    for (const w of m.words) {
      if (seen.has(w.en)) continue;
      seen.add(w.en);
      words.push(w);
    }
    questions.push(...m.questions);
  }
  return { words, questions };
}

initArcade({ topbar: () => topbar(), tabbar: active => tabbar(active), pools: gamePools });

let pulperiaData = null;

// Palabras de las lecciones de zonas ya hechas, como tarjetas para La Pulpería.
function zoneWords() {
  const cards = [];
  const seen = new Set();
  for (const [id, m] of lessonMaterial) {
    if (m.pulperia || !(creatorMode || S.isLessonDone(id))) continue;
    for (const w of m.words) {
      if (seen.has(w.en)) continue;
      seen.add(w.en);
      cards.push({ en: w.en, es: w.es, say: w.en.replace('…', '') });
    }
  }
  return cards;
}

initPlans({
  topbar: opts => topbar(opts),
  showMap: () => showMap(),
  data: () => plansData,
  user: () => account,
  membership: () => membership,
  access: () => access
});

initPulperia({
  topbar: opts => topbar(opts),
  runPractice: opts => runPractice(opts),
  showMap: () => showMap(),
  data: () => pulperiaData,
  creator: () => creatorMode,
  exercise: id => exerciseIndex.get(id),
  zoneWords,
  locked: pulperiaLocked,
  showPlans: () => showPlans()
});

// ---------- Arranque ----------
async function boot() {
  try {
    world = await loadJSON('content/world.json');
    setRecordings(world.recordings);
    for (const z of allZones().filter(z => z.available && z.file)) {
      const zone = await loadZone(z);
      for (const lesson of zone.lessons) {
        for (const ex of lesson.exercises) exerciseIndex.set(ex.id, { ex, zoneName: zone.name, lessonTitle: lesson.title, lessonId: lesson.id });
        lessonMaterial.set(lesson.id, {
          words: (lesson.teach?.vocab || []).map(([en, es]) => ({ en, es })),
          questions: lesson.exercises.filter(ex => ex.type === 'choice')
        });
      }
    }
    pulperiaData = await loadJSON('content/pulperia.json');
    plansData = await loadJSON('content/planes.json');
    for (const shelf of pulperiaData.shelves) {
      for (const batch of shelf.batches) {
        for (const ex of batch.exercises) exerciseIndex.set(ex.id, { ex, zoneName: 'La Pulpería', lessonTitle: `${shelf.name} · ${batch.title}`, lessonId: batch.id });
        lessonMaterial.set(batch.id, {
          words: batch.cards.map(c => ({ en: c.en, es: c.es })),
          questions: batch.exercises.filter(ex => ex.type === 'choice'),
          pulperia: true
        });
      }
    }
  } catch (err) {
    mount(h('div', { class: 'card' }, 'No se pudo cargar el juego. Revisá tu conexión y recargá la página.'));
    return;
  }
  if (loginRequired()) {
    try {
      const user = await currentUser();
      return user ? enter(user) : showLogin();
    } catch (err) {
      console.error(err);
      mount(h('div', { class: 'card stack' },
        h('p', {}, 'No se pudo conectar con el servidor del juego. Revisá tu conexión a internet.'),
        h('button', { class: 'btn', onclick: () => location.reload() }, 'Reintentar')));
      return;
    }
  }
  if (!S.getState().name) showWelcome();
  else showMap();
}

boot();
