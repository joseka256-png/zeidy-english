// Opción múltiple. También sirve para "listen" (escuchar y elegir).
import { h, shuffle } from '../ui.js';
import { speak, canSpeak } from '../audio.js';

export function createChoice(ex, ctx) {
  const options = shuffle(ex.options.map((text, index) => ({ text, index })));
  let selected = null;
  const buttons = [];

  const body = h('div', { class: 'ex-body' });

  if (ex.type === 'listen') {
    const play = h('button', { class: 'play', 'aria-label': 'Escuchar de nuevo', onclick: () => speak(ex.say) }, '🔊');
    body.append(play);
    if (!canSpeak()) body.append(h('p', { class: 'muted small' }, `Tu navegador no tiene voz. Texto: «${ex.say}»`));
    setTimeout(() => speak(ex.say), 350);
  }

  for (const opt of options) {
    const btn = h('button', {
      class: 'option',
      onclick: () => {
        selected = opt.index;
        buttons.forEach(b => b.classList.toggle('selected', b === btn));
        if (ex.type !== 'listen' && /^[A-Za-z"'¡¿]/.test(opt.text) && /[a-z]/i.test(opt.text) && !/[áéíóúñ¿¡]/i.test(opt.text)) speak(opt.text);
        ctx.setReady(true);
      }
    }, opt.text);
    btn.dataset.index = opt.index;
    buttons.push(btn);
    body.append(btn);
  }

  return {
    el: body,
    check() {
      const correct = selected === ex.answer;
      for (const b of buttons) {
        b.disabled = true;
        const idx = Number(b.dataset.index);
        if (idx === ex.answer) b.classList.add('right');
        else if (idx === selected) b.classList.add('wrong');
      }
      return { correct, solution: ex.options[ex.answer], explain: ex.explain };
    }
  };
}
