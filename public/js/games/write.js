// Dictado: escuchar y escribir. Acepta mayúsculas, tildes y espacios de más (normalize).
import { h, normalize } from '../ui.js';
import { speak, canSpeak } from '../audio.js';

export function createWrite(ex, ctx) {
  const input = h('input', {
    class: 'input write-input',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-label': 'Escribí lo que escuchaste',
    placeholder: 'Escribí aquí'
  });
  input.addEventListener('input', () => ctx.setReady(input.value.trim().length > 0));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && input.value.trim()) e.target.closest('main, body').querySelector('.check-btn')?.click();
  });

  const body = h('div', { class: 'ex-body stack' },
    h('button', { class: 'play', 'aria-label': 'Escuchar de nuevo', onclick: () => speak(ex.say, 0.8) }, '🔊'),
    canSpeak() ? null : h('p', { class: 'muted small' }, `Tu navegador no tiene voz. Texto: «${ex.say}»`),
    ex.hint ? h('p', { class: 'muted small' }, ex.hint) : null,
    input);
  setTimeout(() => { speak(ex.say, 0.8); input.focus(); }, 350);

  return {
    el: body,
    check() {
      const given = normalize(input.value);
      const accepted = [ex.answer, ...(ex.accept || [])].map(normalize);
      const correct = accepted.includes(given);
      input.disabled = true;
      input.classList.add(correct ? 'right' : 'wrong');
      return { correct, solution: ex.answer, explain: ex.explain };
    }
  };
}
