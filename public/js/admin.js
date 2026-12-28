// Panel del piloto: solo para correos que estén en la colección "admins" de Firestore.
import { h, mount, colones } from './ui.js';
import { firebaseEnabled, currentUser, signInWithGoogle, signOut, loadPilotData, loadMembershipData, activateRequest, setRequestStatus, savePaymentInfo } from './firebase.js';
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

// ---------- Planes: solicitudes, miembros y datos de pago ----------
const dmy = key => (key ? key.split('-').reverse().join('/') : '—');
const when = ts => (ts?.seconds ? new Date(ts.seconds * 1000).toLocaleString('es-CR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const METHOD = { sinpe: 'SINPE Móvil', transferencia: 'Transferencia', tarjeta: 'Link de tarjeta' };
const ID_TYPE = { fisica: 'Cédula física', juridica: 'Cédula jurídica', dimex: 'DIMEX' };

function daysUntil(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - new Date(new Date().toDateString())) / 86400000);
}

// Mensaje listo para mandar por WhatsApp con el monto y los datos de pago.
function paymentMessage(r, pago) {
  const ref = `ZE-${r.id.slice(0, 5).toUpperCase()}`;
  const lines = [`Hola ${r.name.split(' ')[0]}, gracias por escoger el plan ${r.planName} de Zeidy English. El total es ${colones(r.total)} (IVA incluido).`];
  if (r.method === 'sinpe' && pago?.sinpe) lines.push(`Podés pagar por SINPE Móvil al ${pago.sinpe}${pago.titular ? ` a nombre de ${pago.titular}` : ''}. En la descripción poné: ${ref}.`);
  else if (r.method === 'transferencia' && (pago?.iban || pago?.cuenta)) lines.push(`Podés pagar por transferencia${pago.banco ? ` a ${pago.banco}` : ''}${pago.titular ? `, a nombre de ${pago.titular}` : ''}: ${pago.iban ? `IBAN ${pago.iban}` : `cuenta ${pago.cuenta}`}. En la descripción poné: ${ref}.`);
  else if (r.method === 'tarjeta') lines.push('Aquí está tu link de pago con tarjeta: ');
  lines.push('Apenas nos llegue el pago activamos tu plan. ¡Gracias!');
  return lines.join('\n');
}

function membershipSections(mdata, plans, reload) {
  if (mdata.error) {
    return [h('section', {}, h('h2', {}, 'Planes'), h('p', { class: 'no' }, 'No se pudieron leer las solicitudes. Revisá que las reglas nuevas de Firestore estén publicadas.'))];
  }
  const { requests, members, pago } = mdata;
  const planById = Object.fromEntries(plans.planes.map(p => [p.id, p]));
  const pending = requests.filter(r => r.status === 'pendiente');
  const others = requests.filter(r => r.status !== 'pendiente').slice(0, 20);

  const requestRow = raw => {
    const plan = planById[raw.planId];
    // El monto siempre sale de planes.json, no de lo que mandó el navegador.
    const r = plan ? { ...raw, planName: plan.name, total: plan.total } : raw;
    const mismatch = plan && raw.total !== plan.total;
    const wa = `https://wa.me/506${r.phone}?text=${encodeURIComponent(paymentMessage(r, pago))}`;
    const activate = h('button', { class: 'btn sun', style: { width: 'auto' } }, `Activar ${r.planName}`);
    activate.addEventListener('click', async () => {
      if (!plan) return alert('Ese plan ya no existe en planes.json.');
      activate.disabled = true;
      activate.textContent = 'Activando…';
      try {
        const hasta = await activateRequest(r, plan);
        activate.textContent = `Activado hasta el ${dmy(hasta)}`;
        setTimeout(reload, 900);
      } catch (err) {
        console.error(err);
        activate.disabled = false;
        activate.textContent = 'No se pudo: reintentar';
      }
    });
    const discard = h('button', { class: 'btn ghost', style: { width: 'auto' } }, 'Descartar');
    discard.addEventListener('click', async () => {
      discard.disabled = true;
      await setRequestStatus(r.id, 'descartada');
      reload();
    });
    return h('div', { class: 'card stack' },
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px' } },
        h('b', { style: { flex: '1' } }, `${r.name} · ${r.planName} · ${colones(r.total)}`),
        h('span', { class: 'muted small' }, `${when(r.createdAt)} · ZE-${r.id.slice(0, 5).toUpperCase()}`)),
      mismatch ? h('p', { class: 'small no' }, `⚠️ La solicitud decía ${colones(raw.total)}; el precio oficial es ${colones(plan.total)}. Cobrá el oficial.`) : null,
      h('p', { class: 'small' }, `${r.email} · WhatsApp ${r.phone.replace(/(\d{4})(\d{4})/, '$1-$2')} · ${METHOD[r.method] || r.method}`),
      r.invoice ? h('p', { class: 'small' }, `🧾 Factura: ${ID_TYPE[r.invoice.type] || r.invoice.type} ${r.invoice.number} · ${r.invoice.name}`) : h('p', { class: 'muted small' }, 'Sin factura electrónica'),
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px' } },
        h('a', { class: 'btn ghost', style: { width: 'auto' }, href: wa, target: '_blank', rel: 'noopener' }, '💬 Mandar datos de pago'),
        activate, discard));
  };

  const memberRows = [...members].sort((a, b) => (a.hasta || '').localeCompare(b.hasta || '')).map(m => {
    const left = m.hasta ? daysUntil(m.hasta) : -1;
    const state = left < 0 ? ['no', 'Vencido'] : left <= 7 ? ['wait', `Vence en ${left} d`] : ['ok', 'Activo'];
    return h('tr', {},
      h('td', {}, m.name || '—'), h('td', { class: 'muted' }, m.email || m.id),
      h('td', {}, planById[m.plan]?.name || m.plan || '—'), h('td', {}, dmy(m.hasta)),
      h('td', { class: state[0] }, state[1]));
  });

  // Datos de pago: los escribe el administrador; se muestran solo a quien envió una solicitud.
  const inputs = {};
  const fields = [
    ['sinpe', 'Número de SINPE Móvil', '8888-8888'], ['titular', 'A nombre de', 'Nombre completo o razón social'],
    ['whatsapp', 'WhatsApp para avisar el pago', '8888-8888'], ['banco', 'Banco', 'Ej.: BAC Credomatic'],
    ['iban', 'Cuenta IBAN', 'CR…'], ['cuenta', 'Número de cuenta', ''], ['nota', 'Nota para el cliente (opcional)', 'Ej.: confirmamos pagos de 8 a. m. a 6 p. m.']
  ];
  const form = h('div', { class: 'stack' }, fields.map(([key, label, placeholder]) => {
    inputs[key] = h('input', { class: 'input', value: pago?.[key] || '', placeholder, autocomplete: 'off' });
    return h('label', { class: 'field' }, h('span', {}, label), inputs[key]);
  }));
  const saveMsg = h('span', { class: 'muted small' });
  const save = h('button', { class: 'btn', style: { width: 'auto' } }, 'Guardar datos de pago');
  save.addEventListener('click', async () => {
    const data = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]));
    save.disabled = true;
    try {
      await savePaymentInfo(data);
      saveMsg.textContent = 'Guardado ✔';
    } catch (err) {
      console.error(err);
      saveMsg.textContent = 'No se pudo guardar.';
    }
    save.disabled = false;
  });

  return [
    h('section', {},
      h('h2', {}, `Solicitudes de planes (${pending.length} pendiente${pending.length === 1 ? '' : 's'})`),
      h('p', { class: 'muted small' }, '1) Mandá los datos de pago por WhatsApp. 2) Cuando confirmés el pago en tu banco, tocá «Activar». 3) Emití la factura en Tico Factura si la pidieron.'),
      pending.length ? h('div', { class: 'stack' }, pending.map(requestRow)) : h('p', { class: 'muted' }, 'No hay solicitudes pendientes.'),
      others.length ? h('details', { style: { marginTop: '12px' } }, h('summary', {}, 'Ver solicitudes anteriores'),
        h('div', { class: 'scroll' }, h('table', {},
          h('thead', {}, h('tr', {}, ['Fecha', 'Nombre', 'Plan', 'Monto', 'Estado'].map(t => h('th', {}, t)))),
          h('tbody', {}, others.map(r => h('tr', {}, h('td', {}, when(r.createdAt)), h('td', {}, r.name), h('td', {}, r.planName), h('td', {}, colones(r.total)), h('td', {}, r.status === 'activada' ? `Activada hasta ${dmy(r.hasta)}` : r.status))))))) : null),
    h('section', {},
      h('h2', {}, `Miembros (${members.filter(m => m.hasta && daysUntil(m.hasta) >= 0).length} activos)`),
      members.length
        ? h('div', { class: 'scroll' }, h('table', {},
          h('thead', {}, h('tr', {}, ['Nombre', 'Correo', 'Plan', 'Vence', 'Estado'].map(t => h('th', {}, t)))),
          h('tbody', {}, memberRows)))
        : h('p', { class: 'muted' }, 'Todavía no hay miembros.')),
    h('section', {},
      h('h2', {}, 'Datos de pago'),
      h('p', { class: 'muted small' }, 'Se guardan en Firebase (no en el código público) y solo los ve quien ya envió una solicitud.'),
      h('div', { class: 'card stack' }, form, h('div', { class: 'row', style: { gap: '12px' } }, save, saveMsg)))
  ];
}

function render(data, prompts, user, mdata, plans, reload) {
  const contentOk = readContentOk();
  const m = computeMetrics(data, undefined, contentOk);
  const verdictText = {
    pass: '✔ Se cumple la regla: se puede pasar a la fase 3 (pagos y lanzamiento).',
    open: 'El piloto sigue en curso: todavía se puede cumplir la regla de 5 de 7 con la semana 3.',
    fail: '✖ Con los datos actuales no se cumple la regla: conviene ajustar y hacer otra ronda.'
  }[m.verdict];

  const contentBox = h('input', { type: 'checkbox', id: 'content-ok', checked: contentOk || null });
  contentBox.addEventListener('change', () => { writeContentOk(contentBox.checked); render(data, prompts, user, mdata, plans, reload); });

  const mistakes = topMistakes(data.users);
  const planChoice = planSummary(m.answers);
  const comments = m.answers.filter(a => a.comment);

  mount(
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('img', { src: 'img/zeidy.svg', alt: '' }), 'Panel del piloto'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'muted small' }, user.email),
      h('button', { class: 'icon-btn small', onclick: async () => { await signOut(); location.reload(); } }, 'Salir')),

    ...membershipSections(mdata, plans, reload),

    h('h2', { style: { marginTop: '32px' } }, 'Piloto'),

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
        h('div', { class: 'card' }, h('b', {}, String(planChoice.p1)), 'Mensual'),
        h('div', { class: 'card' }, h('b', {}, String(planChoice.p3)), '3 meses'),
        h('div', { class: 'card' }, h('b', {}, String(planChoice.p6)), '6 meses'),
        h('div', { class: 'card' }, h('b', {}, String(planChoice.p12)), '1 año'),
        h('div', { class: 'card' }, h('b', {}, String(planChoice.ninguno)), 'ninguno'))),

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
          h('p', { class: 'muted small' }, `${a.email || ''} · nota ${a.rating ?? '—'}/5 · recomienda ${a.recommend ?? '—'}/10 · plan: ${a.plan === 'ninguno' ? 'ninguno' : a.period ? `${a.period === '12' ? '1 año' : a.period === '1' ? 'mensual' : `${a.period} meses`}` : ({ si: 'sí', 'tal-vez': 'tal vez', no: 'no' })[a.pay] ?? '—'}`))))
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
    const reload = () => start();
    const [data, prompts, plans] = await Promise.all([loadPilotData(), exercisePrompts(), fetch('content/planes.json').then(r => r.json())]);
    const mdata = await loadMembershipData().catch(err => (console.error(err), { error: true }));
    render(data, prompts, user, mdata, plans, reload);
  } catch (err) {
    console.error(err);
    login(`La cuenta ${user.email} no tiene permiso de administrador, o no hay conexión.`);
  }
}

start();
