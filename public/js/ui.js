// Utilidades pequeñas para crear la interfaz sin frameworks.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function mount(...nodes) {
  const app = document.getElementById('app');
  app.replaceChildren(...nodes.flat().filter(n => n !== null && n !== undefined && n !== false));
  window.scrollTo(0, 0);
  return app;
}

export function zeidySays(text) {
  return h('div', { class: 'zeidy' },
    h('img', { src: 'img/zeidy.svg', alt: 'Zeidy' }),
    h('div', { class: 'bubble' }, text)
  );
}

export function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Normaliza una respuesta para comparar sin depender de mayúsculas ni puntuación final.
export function normalize(text) {
  return text.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[.,!?¿¡]/g, '').replace(/\s+/g, ' ').trim();
}

// Montos como se escriben en Costa Rica: ₡46.800
export function colones(n) {
  return `₡${String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}
