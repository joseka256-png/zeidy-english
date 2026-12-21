// Armar la oración tocando palabras en orden.
import { h, shuffle, normalize } from '../ui.js';
import { speak } from '../audio.js';

export function createBuild(ex, ctx) {
  const words = ex.answer.split(' ');
  const tokens = shuffle([...words, ...(ex.extra || [])].map((text, id) => ({ text, id })));
  const picked = [];

  const line = h('div', { class: 'answer-line', 'aria-label': 'Tu respuesta' });
  const bank = h('div', { class: 'bank' });
  const bankChips = new Map();

  function refresh() {
    line.replaceChildren(...picked.map(tok => h('button', {
      class: 'chip picked',
      onclick: () => {
        picked.splice(picked.indexOf(tok), 1);
        bankChips.get(tok.id).classList.remove('used');
        refresh();
      }
    }, tok.text)));
    ctx.setReady(picked.length > 0);
  }

  for (const tok of tokens) {
    const chip = h('button', {
      class: 'chip',
      onclick: () => {
        if (chip.classList.contains('used')) return;
        chip.classList.add('used');
        picked.push(tok);
        refresh();
      }
    }, tok.text);
    bankChips.set(tok.id, chip);
    bank.append(chip);
  }

  return {
    el: h('div', { class: 'ex-body' },
      h('p', { class: 'muted small' }, 'Tocá las palabras en orden para escribirlo en inglés.'),
      line, bank),
    check() {
      const attempt = picked.map(t => t.text).join(' ');
      const correct = normalize(attempt) === normalize(ex.answer);
      line.querySelectorAll('.chip').forEach(c => c.classList.add(correct ? 'right' : 'wrong'));
      bank.querySelectorAll('button').forEach(b => (b.disabled = true));
      line.querySelectorAll('button').forEach(b => (b.disabled = true));
      speak(ex.answer);
      return { correct, solution: ex.answer, explain: ex.explain };
    }
  };
}
