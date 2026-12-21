// Panel del piloto: solo para correos que estén en la colección "admins" de Firestore.
import { h, mount } from './ui.js';
import { firebaseEnabled, currentUser, signInWithGoogle, signOut, loadPilotData } from './firebase.js';
import { computeMetrics, topMistakes, planSummary, GOALS, PRICE_PER_MTOK } from './metrics.js';

const CONTENT_KEY = 'zeidy-admin-content-ok';

function readContentOk() {
  try { return localStorage.getItem(CONTENT_KEY) === '1'; } catch { return false; }
}
function writeContentOk(v) {
  try { localStorage.setItem(CONTENT_KEY, v ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

async function exercisePrompts() {
  const prompts = new Map();
  try {
    const world = await (await fetch('content/world.json')).json();
    const files = world.acts.flatMap(a => a.zones).filter(z => z.file);
    for (const z of files) {
      const zone = await (await fetch(z.file)).json();
      for (const l of zone.lessons) for (const e of l.exercises) prompts.set(e.id, `${zone.name} · ${l.title}: ${e.prompt}`);
    }
  } catch { /* sin nombres de ejercicios */ }
  return prompts;
}

function login(message) {
  mount(h('div', { class: 'stack', style: { marginTop: '40px' } },
    h('h1', {}, 'Panel del piloto'),
    h('p', { class: 'muted' }, message || 'Entrá con la cuenta de administrador.'),
    h('button', {
      class: 'btn', onclick: async () => {
        try { await signInWithGoogle(); start(); } catch (e) { console.error(e); login('No se pudo iniciar sesión.'); }
      }
    }, 'Entrar con Google')));
}

const statusLabel = { ok: ['ok', '✔ Cumple'], no: ['no', '✖ No cumple'], pending: ['wait', '… Pendiente'] };

function fmt(c) {
  if (c.value === null) return '—';
  if (c.unit === '%') return `${c.value} %`;
  if (c.unit === 'USD') return `$${c.value.toFixed(2)}`;
  return String(c.value);
}

function render(data, prompts, user) {
  const contentOk = readContentOk();
  const m = computeMetrics(data, undefined, contentOk);
  const verdictText = {
    pass: '✔ Se cumple la regla: se puede pasar a la fase 3 (pagos y lanzamiento).',
    open: 'El piloto sigue en curso: todavía se puede cumplir la regla de 5 de 7 con la semana 3.',
    fail: '✖ Con los datos actuales no se cumple la regla: conviene ajustar y hacer otra ronda.'
  }[m.verdict];

  const contentBox = h('input', { type: 'checkbox', id: 'content-ok', checked: contentOk || null });
  contentBox.addEventListener('change', () => { writeContentOk(contentBox.checked); render(data, prompts, user); });

  const mistakes = topMistakes(data.users);
  const plans = planSummary(m.answers);
  const comments = m.answers.filter(a => a.comment);

  mount(
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('img', { src: 'img/zeidy.svg', alt: '' }), 'Panel del piloto'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'muted small' }, user.email),
      h('button', { class: 'icon-btn small', onclick: async () => { await signOut(); location.reload(); } }, 'Salir')),

    h('div', { class: 'kpis' },
      h('div', { class: 'card' }, h('b', {}, String(data.invited.length)), 'invitados'),
      h('div', { class: 'card' }, h('b', {}, String(m.rows.length)), 'han jugado'),
      h('div', { class: 'card' }, h('b', {}, `${m.met} de 7`), 'criterios cumplidos'),
      h('div', { class: 'card' }, h('b', {}, `$${m.aiTotal.toFixed(2)}`), 'gasto total en IA')),

    h('section', {},
      h('h2', {}, 'Criterios para pasar a la fase 3'),
      h('p', { class: 'verdict', style: { margin: '8px 0' } }, verdictText),
      h('p', { class: 'muted small' }, 'Regla: 5 de 7 criterios, siempre incluyendo el de la semana 3. «n» es cuántas personas cuentan para cada dato.'),
      m.rows.length < 10 ? h('p', { class: 'small no' }, `Ojo: solo ${m.rows.length} persona(s) han jugado. Con menos de 10 los porcentajes cambian mucho.`) : null,
      h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Criterio'), h('th', {}, 'Meta'), h('th', {}, 'Resultado'), h('th', {}, 'n'), h('th', {}, 'Estado'))),
        h('tbody', {}, m.criteria.map(c => {
          const [cls, label] = statusLabel[c.status];
          return h('tr', {},
            h('td', {}, c.label),
            h('td', { class: 'muted' }, c.goal),
            h('td', {}, c.manual
              ? h('label', { class: 'row' }, contentBox, 'Revisado: sin errores graves abiertos')
              : fmt(c)),
            h('td', { class: 'muted' }, c.n === null ? '' : String(c.n)),
            h('td', { class: cls }, label));
        }))))),

    h('section', {},
      h('h2', {}, 'Qué plan escogerían'),
      h('div', { class: 'kpis' },
        h('div', { class: 'card' }, h('b', {}, String(plans.viajero)), 'Viajero'),
        h('div', { class: 'card' }, h('b', {}, String(plans.plus)), 'Plus (con tutor IA)'),
        h('div', { class: 'card' }, h('b', {}, String(plans.ninguno)), 'ninguno')),
      h('p', { class: 'muted small', style: { marginTop: '8px' } }, `Periodo preferido: 3 meses (${plans.p3}) · 6 meses (${plans.p6}) · 1 año (${plans.p12})`)),

    h('section', {},
      h('h2', {}, 'Jugadores'),
      h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Nombre', 'Correo', 'Empezó', 'Días activo', 'Lecciones', 'Sellos', 'Volvió al día 2', 'Semana 3'].map(t => h('th', {}, t)))),
        h('tbody', {}, m.rows.map(r => h('tr', {},
          h('td', {}, r.name), h('td', { class: 'muted' }, r.email), h('td', {}, r.signup),
          h('td', {}, String(r.activeDays)), h('td', {}, String(r.lessons)), h('td', {}, String(r.stamps)),
          h('td', {}, r.nextDay === null ? '…' : r.nextDay ? '✔' : '✖'),
          h('td', {}, r.week3 === null ? '…' : r.week3 ? '✔' : '✖'))))))),

    h('section', {},
      h('h2', {}, 'Ejercicios más fallados'),
      h('p', { class: 'muted small' }, 'Si un ejercicio lo falla casi todo el mundo, puede estar mal explicado o tener un error de contenido.'),
      mistakes.length
        ? h('div', { class: 'scroll' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Ejercicio'), h('th', {}, 'Veces fallado'))),
          h('tbody', {}, mistakes.map(([id, n]) => h('tr', {}, h('td', {}, prompts.get(id) || id), h('td', {}, String(n)))))))
        : h('p', { class: 'muted' }, 'Todavía no hay datos.')),

    h('section', {},
      h('h2', {}, 'Comentarios'),
      comments.length
        ? h('div', { class: 'stack' }, comments.map(a => h('div', { class: 'card' },
          h('p', {}, a.comment),
          h('p', { class: 'muted small' }, `${a.email || ''} · nota ${a.rating ?? '—'}/5 · recomienda ${a.recommend ?? '—'}/10 · plan: ${({ viajero: 'Viajero', plus: 'Plus', ninguno: 'ninguno' })[a.plan] ?? ({ si: 'sí', 'tal-vez': 'tal vez', no: 'no' })[a.pay] ?? '—'}${a.period ? ` · ${a.period} meses` : ''}`))))
        : h('p', { class: 'muted' }, 'Todavía no hay comentarios.')),

    h('p', { class: 'muted small', style: { marginTop: '24px' } },
      `Costo de IA estimado con $${PRICE_PER_MTOK.input.toFixed(2)} por millón de tokens de entrada y $${PRICE_PER_MTOK.output.toFixed(2)} por millón de salida. Meta: $${GOALS.aiCost} al mes por usuario activo.`)
  );
}

async function start() {
  if (!firebaseEnabled()) {
    mount(h('p', {}, 'Firebase no está configurado (js/config.js).'));
    return;
  }
  const user = await currentUser();
  if (!user) return login();
  mount(h('p', { class: 'muted' }, 'Cargando datos del piloto…'));
  try {
    const [data, prompts] = await Promise.all([loadPilotData(), exercisePrompts()]);
    render(data, prompts, user);
  } catch (err) {
    console.error(err);
    login(`La cuenta ${user.email} no tiene permiso de administrador, o no hay conexión.`);
  }
}

start();
