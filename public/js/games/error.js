// Cazar el error: tocar la palabra que está mal.
import { h } from '../ui.js';
import { speak } from '../audio.js';

export function createError(ex, ctx) {
  let selected = null;
  const chips = ex.words.map((word, index) => {
    const chip = h('button', {
      class: 'chip',
      onclick: () => {
        selected = index;
        chips.forEach(c => c.classList.toggle('picked', c === chip));
        ctx.setReady(true);
      }
    }, word);
    return chip;
  });

  const fixed = ex.words.map((w, i) => (i === ex.wrong ? ex.fix : w)).join(' ');

  return {
    el: h('div', { class: 'ex-body' },
      h('p', { class: 'muted small' }, 'Una palabra está mal. Tocála.'),
      h('div', { class: 'bank' }, chips)),
    check() {
      const correct = selected === ex.wrong;
      chips.forEach((c, i) => {
        c.disabled = true;
        if (i === ex.wrong) c.classList.add(correct ? 'right' : 'wrong');
        else if (i === selected) c.classList.add('wrong');
      });
      speak(fixed);
      return { correct, solution: `«${ex.words[ex.wrong]}» → «${ex.fix}»: ${fixed}`, explain: ex.explain };
    }
  };
}
