// Tutor con IA de Zeidy English (todavía no está conectado a la interfaz).
//
// La llave de la API vive solo aquí, como secreto de Firebase:
//   firebase functions:secrets:set ANTHROPIC_API_KEY
// Requiere el plan Blaze. Configurá alertas de presupuesto y tope de gasto antes de desplegar.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import Anthropic from '@anthropic-ai/sdk';

initializeApp();
const db = getFirestore();
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

// Ajustables según el plan del usuario y el presupuesto.
const MODEL = 'claude-haiku-5-5';
const DAILY_LIMIT = 50;        // mensajes al día por persona durante el piloto
const MAX_INPUT_CHARS = 400;   // largo máximo de cada mensaje del alumno
const MAX_HISTORY = 8;         // turnos previos que se envían como contexto

const SYSTEM_PROMPT = `Sos Zeidy, una guía de turismo costarricense joven y amable que enseña inglés a hispanohablantes de Costa Rica (nivel A1–A2).
Reglas:
- Hacés de personaje en la situación indicada (por ejemplo, un turista en el aeropuerto) y respondés en inglés sencillo, en 1 a 3 oraciones cortas.
- Si el alumno comete un error, después de tu respuesta agregás una línea que empieza con "💡" y explica el error en español, en una oración, con la forma correcta.
- Si no hay errores, no agregás la línea 💡.
- Nunca usás vocabulario por encima del nivel del alumno. Nada de temas fuera de la práctica de inglés.`;

function todayKey() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' });
}

export const tutor = onCall({ secrets: [ANTHROPIC_API_KEY], region: 'us-central1', maxInstances: 5 }, async request => {
  const auth = request.auth;
  if (!auth?.token?.email) throw new HttpsError('unauthenticated', 'Iniciá sesión para usar el tutor.');

  const email = auth.token.email.toLowerCase();
  const invited = await db.doc(`pilotAllowlist/${email}`).get();
  if (!invited.exists) throw new HttpsError('permission-denied', 'Tu cuenta no está invitada al piloto.');

  const { situation = 'A tourist arriving at Juan Santamaría airport', message = '', history = [] } = request.data || {};
  const text = String(message).trim().slice(0, MAX_INPUT_CHARS);
  if (!text) throw new HttpsError('invalid-argument', 'Escribí un mensaje.');

  // Límite diario por persona, con transacción para que no se pueda saltar.
  const usageRef = db.doc(`usage/${auth.uid}`);
  const day = todayKey();
  await db.runTransaction(async tx => {
    const snap = await tx.get(usageRef);
    const data = snap.exists ? snap.data() : {};
    const count = data.day === day ? data.count || 0 : 0;
    if (count >= DAILY_LIMIT) throw new HttpsError('resource-exhausted', 'Llegaste al límite de mensajes de hoy. ¡Mañana seguimos!');
    tx.set(usageRef, { day, count: count + 1 }, { merge: true });
  });

  const messages = [
    ...history.slice(-MAX_HISTORY).map(m => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content).slice(0, MAX_INPUT_CHARS)
    })),
    { role: 'user', content: text }
  ];

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 300,
    system: `${SYSTEM_PROMPT}\nSituación: ${String(situation).slice(0, 200)}`,
    messages
  });

  const reply = response.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
  const { input_tokens = 0, output_tokens = 0 } = response.usage || {};

  // Registro de tokens por persona para conocer el costo real del piloto.
  await usageRef.set({
    inputTokens: FieldValue.increment(input_tokens),
    outputTokens: FieldValue.increment(output_tokens),
    messages: FieldValue.increment(1)
  }, { merge: true });

  return { reply };
});
