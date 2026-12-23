// Juegos de Zeidy: usan solo palabras y preguntas de las lecciones que la persona ya completó,
// así que jugar también es repasar. Dan monedas (con tope diario) que se gastan en la tienda.
import { h, mount, zeidySays, shuffle } from './ui.js';
import { speak, playCorrect, playWrong, playStamp } from './audio.js';
import * as S from './state.js';

let deps = null; // { topbar, tabbar, pools }

export function initArcade(d) {
  deps = d;
}

const GAMES = [
  {
    id: 'rain',
    icon: '🌧️',
    name: 'Lluvia de palabras',
    how: 'Caen palabras en inglés. Tocá la traducción antes de que lleguen al suelo. Tenés 3 vidas.',
    needs: 6,
    pool: () => deps.pools().words,
    lockedText: 'Completá tu primera lección para tener palabras.',
    play: playRain
  },
  {
    id: 'clock',
    icon: '⏱️',
    name: 'Contrarreloj',
    how: '60 segundos para responder todo lo que podás. Cada error te quita 3 segundos.',
    needs: 8,
    pool: () => deps.pools().questions,
    lockedText: 'Completá dos lecciones para tener preguntas.',
    play: playClock
  }
];

// ---------- Pantalla principal de Juegos ----------
export function showArcade() {
  const st = S.getState();
  const left = S.gameCoinsLeftToday();
  const cards = GAMES.map(game => {
    const pool = game.pool();
    const ready = pool.length >= game.needs;
    const { best, plays } = S.gameStats(game.id);
    return h('div', { class: 'card game-card' },
      h('div', { class: 'row' },
        h('span', { class: 'game-icon', 'aria-hidden': 'true' }, game.icon),
        h('div', { style: { flex: '1' } },
          h('b', {}, game.name),
          h('p', { class: 'muted small' }, game.how),
          h('p', { class: 'small' }, plays ? `🏆 Tu récord: ${best}` : 'Todavía no jugaste'))),
      ready
        ? h('button', { class: 'btn sun', onclick: () => game.play(game) }, 'Jugar')
        : h('p', { class: 'muted small' }, `🔒 ${game.lockedText}`));
  });

  const freezes = st.freezes || 0;
  const canBuy = st.coins >= S.FREEZE_PRICE && freezes < S.FREEZE_MAX;
  const shop = h('div', { class: 'card shop-card' },
    h('h3', {}, '🛒 La tiendita'),
    h('div', { class: 'row' },
      h('span', { class: 'game-icon', 'aria-hidden': 'true' }, '🧊'),
      h('div', { style: { flex: '1' } },
        h('b', {}, 'Protector de racha'),
        h('p', { class: 'muted small' }, 'Si un día no jugás, el protector salva tu racha 🔥. Podés tener hasta 2.'),
        h('p', { class: 'small' }, `Tenés ${freezes} de ${S.FREEZE_MAX}`))),
    h('button', {
      class: 'btn',
      disabled: !canBuy,
      onclick: () => {
        if (S.buyFreeze()) {
          playStamp();
          showArcade();
        }
      }
    }, freezes >= S.FREEZE_MAX ? 'Ya tenés el máximo' : `Comprar por 🪙 ${S.FREEZE_PRICE}`),
    st.coins < S.FREEZE_PRICE && freezes < S.FREEZE_MAX
      ? h('p', { class: 'muted small' }, `Te faltan ${S.FREEZE_PRICE - st.coins} monedas. Ganalas en lecciones y juegos.`)
      : null);

  mount(
    deps.topbar(),
    zeidySays(left > 0
      ? `¡A jugar! Aquí repasás lo que ya aprendiste. Hoy todavía podés ganar ${left} monedas jugando.`
      : '¡Ya ganaste todas las monedas de juegos de hoy! Podés seguir jugando para batir tu récord.'),
    h('div', { class: 'stack', style: { marginTop: '12px' } }, ...cards, shop),
    deps.tabbar('games')
  );
}

// ---------- Resultado común ----------
function showResult(game, score, detail) {
  const coinsWanted = Math.ceil(score / 2);
  const { coins, isRecord, best, capReached } = S.finishGame(game.id, score, coinsWanted);
  if (isRecord && score > 0) playStamp();
  const msg = score === 0
    ? '¡No pasa nada! Cada partida es repaso. Probá otra vez.'
    : isRecord ? `¡Nuevo récord! ${score} puntos. Very good!` : `¡Bien jugado! Tu récord sigue siendo ${best}.`;
  mount(
    deps.topbar(),
    h('div', { class: 'result stack' },
      h('h2', {}, `${game.icon} ${game.name}`),
      zeidySays(msg),
      h('div', { class: 'stats' },
        h('span', { class: 'pill' }, `⭐ ${score} puntos`),
        h('span', { class: 'pill' }, `🪙 +${coins}`),
        isRecord && score > 0 ? h('span', { class: 'pill record' }, '🏆 Récord') : null),
      detail ? h('p', { class: 'muted small' }, detail) : null,
      capReached ? h('p', { class: 'muted small' }, 'Llegaste al tope de 30 monedas de juegos por hoy. Mañana hay más.') : null,
      h('button', { class: 'btn sun', onclick: () => game.play(game) }, 'Jugar otra vez'),
      h('button', { class: 'btn ghost', onclick: showArcade }, 'Volver a Juegos'))
  );
}

function gameTop(game, onQuit, ...extra) {
  return h('div', { class: 'game-top' },
    h('button', { class: 'icon-btn', 'aria-label': 'Salir del juego', onclick: onQuit }, '✕'),
    h('b', { style: { flex: '1' } }, `${game.icon} ${game.name}`),
    ...extra);
}

// ---------- Lluvia de palabras ----------
function playRain(game) {
  const words = shuffle(game.pool());
  let lives = 3;
  let score = 0;
  let index = 0;
  let duration = 7000; // ms que tarda en caer; baja con cada acierto
  let alive = true;
  let frame = null;

  const livesEl = h('span', { class: 'pill', 'aria-label': 'Vidas' }, '❤️❤️❤️');
  const scoreEl = h('span', { class: 'pill', 'aria-label': 'Puntos' }, '⭐ 0');
  const arena = h('div', { class: 'rain-arena', 'aria-live': 'polite' });
  const options = h('div', { class: 'rain-options' });

  function quit() {
    alive = false;
    cancelAnimationFrame(frame);
    showArcade();
  }

  function lose(correct) {
    lives -= 1;
    livesEl.textContent = '❤️'.repeat(lives) + '🤍'.repeat(3 - lives);
    playWrong();
    arena.append(h('div', { class: 'rain-hint' }, `Era: ${correct}`));
  }

  function next() {
    if (!alive) return;
    if (lives <= 0) {
      alive = false;
      return showResult(game, score, `Atrapaste ${score} palabras.`);
    }
    if (index >= words.length) {
      index = 0;
      words.splice(0, words.length, ...shuffle(words));
    }
    const word = words[index++];
    const others = shuffle(game.pool().filter(w => w.es !== word.es)).slice(0, 2).map(w => w.es);
    const drop = h('div', { class: 'rain-word', 'data-en': word.en }, word.en);
    drop.style.left = `${8 + Math.random() * 50}%`;
    arena.replaceChildren(drop);
    let answered = false;

    options.replaceChildren(...shuffle([word.es, ...others]).map(text =>
      h('button', {
        class: 'option',
        onclick: () => {
          if (answered || !alive) return;
          answered = true;
          cancelAnimationFrame(frame);
          if (text === word.es) {
            score += 1;
            scoreEl.textContent = `⭐ ${score}`;
            duration = Math.max(2800, duration * 0.94);
            drop.classList.add('caught');
            playCorrect({ voice: false });
            speak(word.en);
            setTimeout(next, 450);
          } else {
            lose(word.es);
            setTimeout(next, 1100);
          }
        }
      }, text)));

    const start = performance.now();
    const fall = now => {
      if (!alive || answered) return;
      const t = (now - start) / duration;
      const limit = arena.clientHeight - drop.offsetHeight;
      drop.style.transform = `translateY(${Math.min(t, 1) * limit}px)`;
      if (t >= 1) {
        answered = true;
        lose(word.es);
        setTimeout(next, 1100);
        return;
      }
      frame = requestAnimationFrame(fall);
    };
    frame = requestAnimationFrame(fall);
  }

  mount(
    gameTop(game, quit, livesEl, scoreEl),
    arena,
    options
  );
  next();
}

// ---------- Contrarreloj ----------
function playClock(game) {
  const TOTAL = 60;
  const questions = shuffle(game.pool());
  let index = 0;
  let score = 0;
  let streak = 0;
  let endAt = Date.now() + TOTAL * 1000;
  let alive = true;
  let locked = false;

  const timeEl = h('span', { class: 'pill', 'aria-label': 'Tiempo' }, `⏱️ ${TOTAL}`);
  const scoreEl = h('span', { class: 'pill', 'aria-label': 'Puntos' }, '⭐ 0');
  const bar = h('div', { class: 'clock-bar', role: 'progressbar', 'aria-label': 'Tiempo restante' }, h('div', { style: { width: '100%' } }));
  const prompt = h('p', { class: 'ex-prompt' });
  const options = h('div', { class: 'stack' });
  const flash = h('p', { class: 'clock-flash', 'aria-live': 'polite' });

  const timer = setInterval(() => {
    if (!alive) return clearInterval(timer);
    const left = Math.max(0, endAt - Date.now());
    timeEl.textContent = `⏱️ ${Math.ceil(left / 1000)}`;
    bar.firstChild.style.width = `${(left / (TOTAL * 1000)) * 100}%`;
    if (left <= 0) {
      alive = false;
      clearInterval(timer);
      showResult(game, score, `Respondiste bien ${score} preguntas en un minuto.`);
    }
  }, 100);

  function quit() {
    alive = false;
    clearInterval(timer);
    showArcade();
  }

  function next() {
    if (!alive) return;
    if (index >= questions.length) {
      index = 0;
      questions.splice(0, questions.length, ...shuffle(questions));
    }
    const q = questions[index++];
    const correct = q.options[q.answer];
    prompt.textContent = q.prompt;
    prompt.dataset.q = q.id;
    locked = false;
    options.replaceChildren(...shuffle(q.options).map(text =>
      h('button', {
        class: 'option',
        onclick: e => {
          if (locked || !alive) return;
          locked = true;
          if (text === correct) {
            streak += 1;
            score += streak >= 5 ? 2 : 1; // racha de 5 aciertos: valen doble
            scoreEl.textContent = `⭐ ${score}`;
            flash.textContent = streak >= 5 ? `🔥 ¡Racha de ${streak}! Valen doble` : '✓';
            e.currentTarget.classList.add('right');
            playCorrect({ voice: false });
            setTimeout(next, 250);
          } else {
            streak = 0;
            endAt -= 3000;
            flash.textContent = `✗ −3 s · Era: ${correct}`;
            e.currentTarget.classList.add('wrong');
            playWrong();
            setTimeout(next, 900);
          }
        }
      }, text)));
  }

  mount(
    gameTop(game, quit, timeEl, scoreEl),
    bar,
    h('div', { class: 'stack', style: { marginTop: '16px' } }, prompt, options, flash)
  );
  next();
}
