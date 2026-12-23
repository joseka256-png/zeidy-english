// Voz en inglés (síntesis del navegador) y sonidos de acierto.

let englishVoice = null;
// Grabaciones de Doña Zeidy: texto → archivo. Si una frase está grabada, suena su voz en vez de la automática.
// Por ahora su voz suena solo dentro del nivel especial «El viaje de Doña Zeidy».
const recordings = new Map();
let donaZeidyVoice = false;

export function setDonaZeidyVoice(on) {
  donaZeidyVoice = Boolean(on);
}

function pickVoice() {
  if (!('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices();
  englishVoice =
    voices.find(v => v.lang === 'en-US' && /female|samantha|jenny|aria|zira/i.test(v.name)) ||
    voices.find(v => v.lang === 'en-US') ||
    voices.find(v => v.lang.startsWith('en')) ||
    null;
}

if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}

const keyOf = text => String(text).toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

export function setRecordings(map) {
  for (const [text, src] of Object.entries(map || {})) {
    const audio = new Audio(src);
    audio.preload = 'auto';
    recordings.set(keyOf(text), audio);
  }
}

export function hasRecording(text) {
  return recordings.has(keyOf(text));
}

function playRecording(text) {
  if (!donaZeidyVoice) return false;
  const audio = recordings.get(keyOf(text));
  if (!audio) return false;
  try {
    audio.currentTime = 0;
    audio.play().catch(() => {});
  } catch {
    return false;
  }
  return true;
}

export function canSpeak() {
  return 'speechSynthesis' in window;
}

export function speak(text, rate = 0.9) {
  if (canSpeak()) speechSynthesis.cancel();
  if (playRecording(text)) return;
  if (!canSpeak()) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = rate;
  if (englishVoice) utterance.voice = englishVoice;
  speechSynthesis.speak(utterance);
}

let audioCtx = null;
function tone(freq, start, duration, type = 'sine', gain = 0.12) {
  const ctx = audioCtx;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  vol.gain.setValueAtTime(0, ctx.currentTime + start);
  vol.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.02);
  vol.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
  osc.connect(vol).connect(ctx.destination);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + duration + 0.05);
}

function chime(notes) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    notes.forEach(([f, s, d]) => tone(f, s, d));
  } catch {
    /* sin audio disponible */
  }
}

// Acierto: un sonido alegre y, si está grabada, la voz de Doña Zeidy («Very good!» y a veces «Good!»).
// En los juegos rápidos va sin voz ({ voice: false }) para que no se encimen.
export function playCorrect({ voice = true } = {}) {
  chime([[660, 0, 0.12], [880, 0.1, 0.2]]);
  if (!voice || !donaZeidyVoice) return;
  const phrase = hasRecording('good') && Math.random() < 0.3 ? 'good' : 'very good';
  // Si la voz automática está leyendo la respuesta, Doña Zeidy espera a que termine (máximo 6 s).
  let waited = 0;
  const tryPlay = () => {
    if (canSpeak() && (speechSynthesis.speaking || speechSynthesis.pending) && waited < 6000) {
      waited += 150;
      return setTimeout(tryPlay, 150);
    }
    playRecording(phrase);
  };
  setTimeout(tryPlay, 300);
}

export function playWrong() {
  chime([[330, 0, 0.18], [262, 0.14, 0.25]]);
}

export function playStamp() {
  chime([[523, 0, 0.15], [659, 0.12, 0.15], [784, 0.24, 0.15], [1047, 0.36, 0.4]]);
}
