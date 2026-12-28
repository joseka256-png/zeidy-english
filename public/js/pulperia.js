// La Pulpería de Zeidy: vocabulario y verbos, siempre abierta.
// Cada estante tiene tandas: primero tarjetas con audio y después práctica (mismo motor que las lecciones).
import { h, mount, zeidySays, shuffle } from './ui.js';
import { speak } from './audio.js';
import * as S from './state.js';

let deps = null; // { topbar, runPractice, showMap, data, creator, exercise, zoneWords }

export function initPulperia(d) {
  deps = d;
}

const key = batch => `lesson:${batch.id}`;

function shelfOpen(shelf) {
  if (deps.creator() || !shelf.unlockZone) return true;
  return Boolean(S.getState().zones[shelf.unlockZone]);
}

function batchOpen(shelf, index) {
  if (deps.creator() || index === 0) return true;
  return S.isLessonDone(shelf.batches[index - 1].id);
}

function doneCount(shelf) {
  return shelf.batches.filter(b => S.isLessonDone(b.id)).length;
}

// ---------- Tarjeta en el mapa ----------
export function pulperiaCard() {
  const data = deps.data();
  if (!data) return null;
  const total = data.shelves.reduce((n, s) => n + s.batches.length, 0);
  const done = data.shelves.reduce((n, s) => n + doneCount(s), 0);
  return h('div', { class: 'card pulperia-card' },
    h('div', { class: 'row' },
      h('span', { class: 'game-icon', 'aria-hidden': 'true' }, '🏪'),
      h('div', { style: { flex: '1' } },
        h('b', {}, 'La Pulpería de Zeidy'),
        h('p', { class: 'muted small' }, `Vocabulario y verbos, cuando querás · ${done} de ${total} tandas`)),
      h('button', { class: 'btn sun', style: { width: 'auto' }, onclick: showPulperia }, 'Entrar')));
}

// ---------- Estantes ----------
export function showPulperia() {
  const data = deps.data();
  const shelves = data.shelves.map(shelf => {
    const open = shelfOpen(shelf);
    const done = doneCount(shelf);
    const paid = open && shelf.batches.every((_, i) => deps.locked(shelf, i));
    return h('button', {
      class: `lesson-item shelf ${open && !paid ? '' : 'locked'}`,
      disabled: !open,
      onclick: () => (paid ? deps.showPlans() : showShelf(shelf))
    },
      h('span', { class: 'num', 'aria-hidden': 'true' }, shelf.icon),
      h('span', { class: 'meta', style: { flex: '1' } },
        h('b', {}, shelf.name), h('br'),
        h('small', { class: 'muted' }, open ? shelf.desc : shelf.lockedText), h('br'),
        paid ? h('small', { class: 'gate-note' }, '💎 Con un plan')
          : open ? h('small', { class: done === shelf.batches.length ? 'done-note' : 'small' }, `${done} de ${shelf.batches.length} tandas`) : null),
      h('span', {}, paid ? '💎' : open ? '›' : '🔒'));
  });

  const words = deps.zoneWords();
  const mistakes = myList();
  const extras = [
    h('button', { class: 'lesson-item shelf', disabled: words.length < 4, onclick: () => showCards({ title: 'Palabras de tus zonas', cards: shuffle(words).slice(0, 20), back: showPulperia }) },
      h('span', { class: 'num', 'aria-hidden': 'true' }, '🗺️'),
      h('span', { class: 'meta', style: { flex: '1' } }, h('b', {}, 'Palabras de tus zonas'), h('br'),
        h('small', { class: 'muted' }, words.length >= 4 ? `Tarjetas con ${words.length} palabras de las lecciones que ya hiciste.` : 'Completá una lección para llenar este estante.')),
      h('span', {}, '›')),
    h('button', { class: 'lesson-item shelf', disabled: mistakes.length === 0, onclick: showMyList },
      h('span', { class: 'num', 'aria-hidden': 'true' }, '📝'),
      h('span', { class: 'meta', style: { flex: '1' } }, h('b', {}, 'Mi lista'), h('br'),
        h('small', { class: 'muted' }, mistakes.length ? `Lo que más te ha costado: ${mistakes.length} ejercicios para practicar.` : 'Aquí van a aparecer los ejercicios que más fallés.')),
      h('span', {}, '›'))
  ];

  mount(
    deps.topbar({ back: deps.showMap }),
    h('div', { class: 'stack' },
      h('h2', {}, '🏪 La Pulpería de Zeidy'),
      zeidySays('¡Pase adelante! Como en la pulpería del barrio, aquí hay de todo: verbos, palabras y phrasal verbs. Agarrá una tanda cuando tengás un ratito.'),
      ...shelves,
      h('h3', { style: { marginTop: '8px' } }, 'Solo para vos'),
      ...extras)
  );
}

function showShelf(shelf) {
  const items = shelf.batches.map((batch, i) => {
    const done = S.isLessonDone(batch.id);
    const paid = deps.locked(shelf, i);
    const open = batchOpen(shelf, i) && !paid;
    const paused = S.getPractice(key(batch));
    return h('button', {
      class: `lesson-item ${done ? 'done' : ''} ${open ? '' : 'locked'}`,
      disabled: !open && !paid,
      onclick: () => (paid ? deps.showPlans() : showBatch(shelf, batch))
    },
      h('span', { class: 'num' }, done ? '✓' : String(i + 1)),
      h('span', { class: 'meta', style: { flex: '1' } },
        h('b', {}, batch.title), h('br'),
        paused
          ? h('small', { class: 'paused-note' }, `Vas por ${paused.doneCount} de ${paused.total} · tocá para seguir`)
          : h('small', { class: 'muted' }, paid ? `💎 Con un plan · ${batch.subtitle}` : batch.subtitle)),
      h('span', {}, open ? '›' : paid ? '💎' : '🔒'));
  });
  mount(
    deps.topbar({ back: showPulperia }),
    h('div', { class: 'stack' },
      h('h2', {}, `${shelf.icon} ${shelf.name}`),
      h('p', { class: 'muted' }, shelf.desc),
      ...items)
  );
}

// ---------- Tarjetas ----------
function showBatch(shelf, batch) {
  const paused = S.getPractice(key(batch));
  if (paused) {
    // Si dejó la práctica a medias, se ofrece seguir sin volver a pasar las tarjetas.
    mount(
      deps.topbar({ back: () => showShelf(shelf) }),
      h('div', { class: 'stack' },
        h('h2', {}, batch.title),
        zeidySays(`Te quedaste por el ejercicio ${paused.doneCount} de ${paused.total}. ¿Seguimos?`),
        h('button', { class: 'btn sun', onclick: () => runBatch(shelf, batch) }, `Seguir donde quedé (${paused.doneCount} de ${paused.total})`),
        h('button', { class: 'btn ghost', onclick: () => showCards({ title: batch.title, cards: batch.cards, back: () => showShelf(shelf), then: () => runBatch(shelf, batch) }) }, 'Ver las tarjetas otra vez'),
        h('button', { class: 'btn ghost', onclick: () => { S.clearPractice(key(batch)); runBatch(shelf, batch); } }, 'Empezar la práctica de nuevo')));
    return;
  }
  S.logEvent('lesson_start', { lessonId: batch.id });
  showCards({ title: batch.title, cards: batch.cards, back: () => showShelf(shelf), then: () => runBatch(shelf, batch) });
}

function showCards({ title, cards, back, then }) {
  let i = 0;
  let flipped = false;
  const counter = h('span', { class: 'pill' });
  const card = h('div', { class: 'flashcard', role: 'button', tabindex: '0', 'aria-live': 'polite' });
  const nextBtn = h('button', { class: 'btn sun' });
  const skip = then ? h('button', { class: 'btn ghost', onclick: then }, 'Saltar a practicar') : null;

  function render() {
    const c = cards[i];
    counter.textContent = `${i + 1} de ${cards.length}`;
    card.classList.toggle('flipped', flipped);
    if (!flipped) {
      card.replaceChildren(
        h('p', { class: 'muted small' }, '¿Cómo se dice en inglés?'),
        h('p', { class: 'flash-es' }, c.es),
        h('p', { class: 'muted small' }, 'Tocá la tarjeta para ver la respuesta'));
      nextBtn.textContent = 'Ver la respuesta';
    } else {
      card.replaceChildren(...[
        h('p', { class: 'flash-en' }, c.en),
        c.forms ? h('p', { class: 'flash-forms' }, c.forms.join(' – ')) : null,
        c.example ? h('p', { class: 'flash-example' }, c.example) : null,
        c.note ? h('p', { class: 'muted small' }, c.note) : null,
        h('p', { class: 'muted small' }, c.es),
        h('button', { class: 'speak', 'aria-label': `Escuchar ${c.en}`, onclick: e => { e.stopPropagation(); speak(c.say || c.en, 0.85); } }, '🔊 Escuchar')
      ].filter(Boolean));
      speak(c.say || c.en, 0.85);
      nextBtn.textContent = i < cards.length - 1 ? 'Siguiente' : (then ? '¡A practicar!' : 'Terminar');
    }
  }

  function advance() {
    if (!flipped) {
      flipped = true;
      return render();
    }
    if (i < cards.length - 1) {
      i += 1;
      flipped = false;
      return render();
    }
    return then ? then() : back();
  }

  card.addEventListener('click', () => { if (!flipped) advance(); });
  card.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !flipped) { e.preventDefault(); advance(); } });
  nextBtn.addEventListener('click', advance);

  mount(
    deps.topbar({ back }),
    h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('h2', { style: { flex: '1' } }, title), counter),
      card,
      nextBtn,
      skip)
  );
  render();
}

// ---------- Práctica de una tanda ----------
function runBatch(shelf, batch) {
  deps.runPractice({
    exercises: batch.exercises,
    kind: 'la tanda',
    saveKey: key(batch),
    onExit: () => showShelf(shelf),
    onFirstTry: (ex, correct) => {
      if (!correct) {
        S.recordMistake(ex.id);
        S.scheduleReview(ex.id);
      }
    },
    onFinish: ({ score, right }) => {
      const xp = 8 + right * 2;
      const coins = score === 100 ? 10 : 5;
      S.completeLesson(batch.id, { score, xp, coins });
      const index = shelf.batches.indexOf(batch);
      const next = shelf.batches[index + 1];
      mount(
        h('section', { class: 'result' },
          h('div', { class: 'big' }, score === 100 ? '🏆' : '🧺'),
          h('h1', {}, '¡Tanda completada!'),
          h('div', { class: 'stats' },
            h('span', { class: 'pill' }, `✅ ${score}% a la primera`),
            h('span', { class: 'pill' }, `⭐ +${xp}`),
            h('span', { class: 'pill' }, `🪙 +${coins}`)),
          zeidySays(score === 100 ? '¡Ni un error! Very good!' : 'Lo que fallaste vuelve en el repaso del día. ¡Así se aprende!'),
          next ? h('button', { class: 'btn sun', onclick: () => showBatch(shelf, next) }, `Siguiente: ${next.title}`) : null,
          h('button', { class: `btn ${next ? 'ghost' : ''}`, onclick: () => showShelf(shelf) }, 'Volver al estante')));
    }
  });
}

// ---------- Mi lista: lo que más ha fallado ----------
function myList() {
  const mistakes = S.getState().mistakes || {};
  return Object.entries(mistakes)
    .filter(([id]) => deps.exercise(id) && S.inMyList(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id]) => deps.exercise(id));
}

function showMyList() {
  const items = myList();
  deps.runPractice({
    exercises: items.map(m => ({ ...m.ex, context: `${m.zoneName} · ${m.lessonTitle}` })),
    kind: 'mi lista',
    onExit: showPulperia,
    onFirstTry: (ex, correct) => {
      if (correct) S.clearFromMyList(ex.id);
      else { S.recordMistake(ex.id); S.scheduleReview(ex.id); }
    },
    onFinish: ({ right, total }) => {
      S.logEvent('mylist_complete', { right, total });
      mount(
        h('section', { class: 'result' },
          h('div', { class: 'big' }, '📝'),
          h('h1', {}, 'Mi lista practicada'),
          zeidySays(`Acertaste ${right} de ${total} a la primera. Lo que todavía cuesta vuelve en el repaso del día.`),
          h('button', { class: 'btn', onclick: showPulperia }, 'Volver a La Pulpería')));
    }
  });
}
