// Planes de Zeidy English: escoger un plan, llenar la solicitud y ver cómo pagar.
// Mientras no haya pasarela, el pago se confirma a mano y el administrador activa el plan desde su panel.
import { h, mount, zeidySays, colones } from './ui.js';
import { firebaseEnabled, createRequest, myRequests, getPaymentInfo, membershipActive } from './firebase.js';

let deps = null; // { topbar, showMap, data, user, membership, access }

export function initPlans(d) {
  deps = d;
}


function fecha(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-CR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function daysLeft(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - new Date(new Date().toDateString())) / 86400000);
}

const savings = (plan, base) => Math.round((1 - plan.perMonth / base.perMonth) * 100);

// ---------- Tarjeta del mapa ----------
export function plansCard() {
  const data = deps.data();
  if (!data) return null;
  const member = deps.membership();
  if (membershipActive(member)) {
    const left = daysLeft(member.hasta);
    if (left > 7) return null;
    return h('div', { class: 'card plans-card warn' },
      h('div', { class: 'row' },
        h('span', { class: 'game-icon', 'aria-hidden': 'true' }, '⏳'),
        h('div', { style: { flex: '1' } },
          h('b', {}, left <= 0 ? 'Tu plan vence hoy' : `Tu plan vence en ${left} ${left === 1 ? 'día' : 'días'}`),
          h('p', { class: 'muted small' }, `Está activo hasta el ${fecha(member.hasta)}. Renová para no perder el acceso.`)),
        h('button', { class: 'btn sun', style: { width: 'auto' }, onclick: () => showPlans() }, 'Renovar')));
  }
  if (deps.access() === 'full') return null;
  const cheapest = Math.min(...data.planes.map(p => p.perMonth));
  return h('div', { class: 'card plans-card' },
    h('div', { class: 'row' },
      h('span', { class: 'game-icon', 'aria-hidden': 'true' }, '💎'),
      h('div', { style: { flex: '1' } },
        h('b', {}, 'Desbloqueá todo Zeidy English'),
        h('p', { class: 'muted small' }, `Costa Rica, Estados Unidos y La Pulpería completa, desde ${colones(cheapest)} al mes.`)),
      h('button', { class: 'btn sun', style: { width: 'auto' }, onclick: () => showPlans() }, 'Ver planes')));
}

// ---------- Pantalla de planes ----------
export async function showPlans() {
  const data = deps.data();
  const base = data.planes.find(p => p.months === 1) || data.planes[0];
  const member = deps.membership();
  const active = membershipActive(member);
  mount(deps.topbar({ back: deps.showMap }), h('p', { class: 'muted' }, 'Cargando planes…'));
  const requests = firebaseEnabled() && deps.user() ? await myRequests() : [];
  const pending = requests.find(r => r.status === 'pendiente');

  const cards = data.planes.map(plan => {
    const off = savings(plan, base);
    return h('div', { class: `card plan ${plan.popular ? 'popular' : ''}` },
      plan.popular ? h('span', { class: 'plan-badge' }, '⭐ El más conveniente') : null,
      h('div', { class: 'row' },
        h('div', { style: { flex: '1' } },
          h('b', { class: 'plan-name' }, plan.name),
          h('p', { class: 'plan-price' }, `${colones(plan.perMonth)} `, h('small', {}, 'al mes')),
          h('p', { class: 'muted small' }, plan.months === 1 ? 'Pagás mes a mes' : `Un solo pago de ${colones(plan.total)}`),
          off > 0 ? h('p', { class: 'plan-save' }, `Ahorrás ${off} %`) : null),
        h('button', { class: `btn ${plan.popular ? 'sun' : ''}`, style: { width: 'auto' }, onclick: () => showForm(plan) }, 'Escoger')));
  });

  mount(
    deps.topbar({ back: deps.showMap }),
    h('div', { class: 'stack' },
      h('h2', {}, '💎 Planes de Zeidy English'),
      active
        ? zeidySays(`¡Tu plan está activo hasta el ${fecha(member.hasta)}! Si renovás ahora, los meses nuevos se suman a partir de esa fecha.`)
        : zeidySays('Con un plan tenés todo el juego: las zonas de Costa Rica y Estados Unidos, La Pulpería completa, los juegos y el repaso diario.'),
      pending ? pendingCard(pending) : null,
      ...cards,
      h('p', { class: 'muted small' }, `Precios en colones${data.ivaIncluido ? ', con IVA incluido' : ''}. El plan no se renueva solo: te avisamos antes de que venza.`),
      h('div', { class: 'card' },
        h('b', {}, 'Siempre gratis'),
        h('p', { class: 'muted small' }, 'El nivel de Doña Zeidy, la primera zona (Aeropuerto SJO), los verbos y el vocabulario básicos de La Pulpería, los juegos y el repaso diario de lo que ya aprendiste.')))
  );
}

function pendingCard(req) {
  return h('div', { class: 'card plans-card warn' },
    h('b', {}, `Tenés una solicitud pendiente: plan ${req.planName}`),
    h('p', { class: 'muted small' }, `Total ${colones(req.total)}. Apenas confirmemos el pago activamos tu plan.`),
    h('button', { class: 'btn ghost', onclick: () => showInstructions(req) }, 'Ver cómo pagar'));
}

// ---------- Formulario ----------
function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
}

function showForm(plan) {
  const user = deps.user();
  const name = h('input', { class: 'input', autocomplete: 'name', value: user?.displayName || '', required: true });
  const phone = h('input', { class: 'input', type: 'tel', inputmode: 'numeric', autocomplete: 'tel', placeholder: '8888-8888', required: true });
  const email = h('input', { class: 'input', type: 'email', value: user?.email || '', readonly: Boolean(user) });
  const method = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': 'Forma de pago' },
    ...[['sinpe', 'SINPE Móvil'], ['transferencia', 'Transferencia bancaria'], ['tarjeta', 'Tarjeta (te enviamos un link de pago)']].map(([value, text], i) =>
      h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'method', value, checked: i === 0 || null }), text)));
  const wantsInvoice = h('input', { type: 'checkbox' });
  const idType = h('select', { class: 'input' }, h('option', { value: 'fisica' }, 'Cédula física'), h('option', { value: 'juridica' }, 'Cédula jurídica'), h('option', { value: 'dimex' }, 'DIMEX'));
  const idNumber = h('input', { class: 'input', inputmode: 'numeric', placeholder: 'Solo números' });
  const legalName = h('input', { class: 'input', placeholder: 'Nombre o razón social' });
  const invoiceBox = h('div', { class: 'stack invoice', hidden: true },
    field('Tipo de identificación', idType), field('Número de identificación', idNumber), field('A nombre de', legalName));
  wantsInvoice.addEventListener('change', () => { invoiceBox.hidden = !wantsInvoice.checked; });
  const error = h('p', { class: 'form-error', role: 'alert' });
  for (const el of [name, phone, idNumber, legalName]) el.addEventListener('input', () => { error.textContent = ''; });
  const send = h('button', { class: 'btn sun' }, `Enviar solicitud · ${colones(plan.total)}`);

  send.addEventListener('click', async () => {
    const digits = phone.value.replace(/\D/g, '');
    if (name.value.trim().length < 3) return void (error.textContent = 'Escribí tu nombre completo.');
    if (digits.length !== 8) return void (error.textContent = 'El WhatsApp debe tener 8 dígitos, por ejemplo 8888-8888.');
    if (wantsInvoice.checked && (idNumber.value.replace(/\D/g, '').length < 9 || legalName.value.trim().length < 3)) {
      return void (error.textContent = 'Para la factura electrónica falta el número de identificación o el nombre.');
    }
    if (!firebaseEnabled() || !deps.user()) {
      error.textContent = 'Las solicitudes funcionan en la versión en línea del juego, con tu cuenta de Google.';
      return;
    }
    error.textContent = '';
    send.disabled = true;
    send.textContent = 'Enviando…';
    const request = {
      planId: plan.id, planName: plan.name, months: plan.months, total: plan.total,
      name: name.value.trim(), phone: digits,
      method: method.querySelector('input:checked').value,
      invoice: wantsInvoice.checked ? { type: idType.value, number: idNumber.value.replace(/\D/g, ''), name: legalName.value.trim() } : null
    };
    try {
      const id = await createRequest(request);
      showInstructions({ ...request, id });
    } catch (err) {
      console.error(err);
      send.disabled = false;
      send.textContent = `Enviar solicitud · ${colones(plan.total)}`;
      error.textContent = 'No se pudo enviar. Revisá tu conexión e intentá de nuevo.';
    }
  });

  mount(
    deps.topbar({ back: () => showPlans() }),
    h('div', { class: 'stack' },
      h('h2', {}, `Plan ${plan.name}`),
      h('p', { class: 'muted' }, plan.months === 1 ? `${colones(plan.total)} por un mes` : `${colones(plan.total)} por ${plan.months} meses (${colones(plan.perMonth)} al mes)`),
      field('Nombre completo', name),
      field('WhatsApp', phone, 'Por aquí te confirmamos el pago y te avisamos antes de que venza.'),
      field('Correo de tu cuenta', email),
      h('div', { class: 'field' }, h('span', {}, '¿Cómo vas a pagar?'), method),
      h('label', { class: 'radio' }, wantsInvoice, 'Necesito factura electrónica'),
      invoiceBox,
      error,
      send)
  );
}

// ---------- Cómo pagar ----------
async function showInstructions(req) {
  const pago = firebaseEnabled() ? await getPaymentInfo() : null;
  const ref = `ZE-${req.id.slice(0, 5).toUpperCase()}`;
  const contact = (pago?.whatsapp || pago?.sinpe || '').replace(/\D/g, '');
  const msg = `Hola, ya pagué el plan ${req.planName} de Zeidy English (${colones(req.total)}). Referencia ${ref}. Mi correo: ${deps.user()?.email || ''}`;
  const steps = [];
  if (req.method === 'sinpe' && pago?.sinpe) {
    steps.push(h('p', {}, 'Pagá por ', h('b', {}, 'SINPE Móvil'), ' al ', h('b', {}, pago.sinpe), pago.titular ? ` a nombre de ${pago.titular}` : '', '.'));
  } else if (req.method === 'transferencia' && (pago?.iban || pago?.cuenta)) {
    steps.push(h('p', {}, 'Hacé una ', h('b', {}, 'transferencia'), pago.banco ? ` a ${pago.banco}` : '', pago.titular ? `, a nombre de ${pago.titular}` : '', ':'));
    if (pago.iban) steps.push(h('p', { class: 'pay-data' }, `IBAN: ${pago.iban}`));
    if (pago.cuenta) steps.push(h('p', { class: 'pay-data' }, `Cuenta: ${pago.cuenta}`));
  } else if (req.method === 'tarjeta') {
    steps.push(h('p', {}, `Te vamos a enviar el link de pago por WhatsApp al ${req.phone ? req.phone.replace(/(\d{4})(\d{4})/, '$1-$2') : 'número que nos diste'}.`));
  } else {
    steps.push(h('p', {}, 'Te vamos a enviar los datos de pago por WhatsApp.'));
  }
  if (req.method !== 'tarjeta') steps.push(h('p', {}, 'En la descripción del pago poné: ', h('b', {}, ref)));
  if (pago?.nota) steps.push(h('p', { class: 'muted small' }, pago.nota));

  mount(
    deps.topbar({ back: deps.showMap }),
    h('div', { class: 'stack' },
      h('h2', {}, '¡Solicitud enviada!'),
      zeidySays(`Escogiste el plan ${req.planName}. Apenas confirmemos tu pago activamos tu cuenta, normalmente el mismo día. Mientras tanto podés seguir jugando lo gratis.`),
      h('div', { class: 'card stack' },
        h('p', { class: 'plan-price' }, colones(req.total), h('small', {}, ' en total')),
        ...steps),
      contact && req.method !== 'tarjeta'
        ? h('a', { class: 'btn sun', href: `https://wa.me/506${contact}?text=${encodeURIComponent(msg)}`, target: '_blank', rel: 'noopener' }, 'Ya pagué: avisar por WhatsApp')
        : null,
      h('button', { class: 'btn ghost', onclick: deps.showMap }, 'Volver al mapa'))
  );
}
