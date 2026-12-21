// Voz en inglés (síntesis del navegador) y sonidos de acierto.

let veryGoodSrc = null;
let englishVoice = null;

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

export function setVeryGoodAudio(src) {
  veryGoodSrc = src;
}

export function canSpeak() {
  return 'speechSynthesis' in window;
}

export function speak(text, rate = 0.9) {
  if (!canSpeak()) return;
  speechSynthesis.cancel();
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

// Acierto: si existe la grabación de Doña Zeidy diciendo "Very good!", se usa; si no, un sonido alegre.
export function playCorrect() {
  if (veryGoodSrc) {
    const audio = new Audio(veryGoodSrc);
    audio.play().catch(() => chime([[660, 0, 0.15], [880, 0.12, 0.25]]));
    return;
  }
  chime([[660, 0, 0.15], [880, 0.12, 0.25]]);
}

export function playWrong() {
  chime([[330, 0, 0.18], [262, 0.14, 0.25]]);
}

export function playStamp() {
  chime([[523, 0, 0.15], [659, 0.12, 0.15], [784, 0.24, 0.15], [1047, 0.36, 0.4]]);
}
