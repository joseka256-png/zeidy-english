// Emparejar inglés con español. Termina solo cuando se unen todos los pares.
import { h, shuffle } from '../ui.js';
import { speak, playWrong } from '../audio.js';

export function createMatch(ex, ctx) {
  const left = shuffle(ex.pairs.map(([en], i) => ({ text: en, i })));
  const right = shuffle(ex.pairs.map(([, es], i) => ({ text: es, i })));
  let pick = null; // { side, i, el }
  let matched = 0;
  let misses = 0;

  const grid = h('div', { class: 'match' });

  function choose(side, item, el) {
    if (side === 'en') speak(item.text);
    if (!pick || pick.side === side) {
      if (pick) pick.el.classList.remove('selected');
      pick = { side, i: item.i, el };
      el.classList.add('selected');
      return;
    }
    if (pick.i === item.i) {
      pick.el.classList.remove('selected');
      pick.el.classList.add('gone');
      el.classList.add('gone');
      matched++;
      pick = null;
      if (matched === ex.pairs.length) {
        setTimeout(() => ctx.finish({ correct: true, solution: null, explain: misses ? `Lo completaste con ${misses} intento(s) fallido(s).` : '¡Sin errores!' }), 250);
      }
    } else {
      misses++;
      playWrong();
      const a = pick.el;
      a.classList.remove('selected');
      [a, el].forEach(node => {
        node.classList.add('shake');
        setTimeout(() => node.classList.remove('shake'), 400);
      });
      pick = null;
    }
  }

  for (let row = 0; row < ex.pairs.length; row++) {
    const l = left[row];
    const r = right[row];
    const lb = h('button', { class: 'chip', onclick: () => choose('en', l, lb) }, l.text);
    const rb = h('button', { class: 'chip', onclick: () => choose('es', r, rb) }, r.text);
    grid.append(lb, rb);
  }

  return {
    el: h('div', { class: 'ex-body' }, grid),
    selfChecking: true
  };
}
