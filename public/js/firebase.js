// Conexión opcional con Firebase: inicio de sesión con Google, lista de invitados del piloto
// y respaldo del progreso en Firestore (users/{uid}).
import { FIREBASE_CONFIG, FIREBASE_SDK_VERSION, PILOT_REQUIRE_LOGIN } from './config.js';
import { getState, replaceState, onChange } from './state.js';

const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
let fb = null;

export function firebaseEnabled() {
  return Boolean(FIREBASE_CONFIG);
}

export function loginRequired() {
  return firebaseEnabled() && PILOT_REQUIRE_LOGIN;
}

async function init() {
  if (fb) return fb;
  const [{ initializeApp }, auth, store] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`)
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  fb = { auth, store, authInstance: auth.getAuth(app), db: store.getFirestore(app) };
  return fb;
}

// Espera a saber si hay una sesión abierta. Devuelve el usuario o null.
export async function currentUser() {
  const { auth, authInstance } = await init();
  return new Promise(resolve => {
    const stop = auth.onAuthStateChanged(authInstance, user => {
      stop();
      resolve(user);
    });
  });
}

export async function signInWithGoogle() {
  const { auth, authInstance } = await init();
  const provider = new auth.GoogleAuthProvider();
  const result = await auth.signInWithPopup(authInstance, provider);
  return result.user;
}

export async function signOut() {
  const { auth, authInstance } = await init();
  await auth.signOut(authInstance);
}

// ¿Está este correo invitado al piloto? (lo valida también la regla de seguridad)
export async function isInvited(user) {
  const { store, db } = await init();
  try {
    const snap = await store.getDoc(store.doc(db, 'pilotAllowlist', user.email.toLowerCase()));
    return snap.exists();
  } catch {
    return false;
  }
}

// ¿Es una cuenta del equipo (colección "admins")? Las reglas solo dejan leer el documento propio.
export async function isCreator(user) {
  const { store, db } = await init();
  try {
    const snap = await store.getDoc(store.doc(db, 'admins', user.email.toLowerCase()));
    return snap.exists();
  } catch {
    return false;
  }
}

let saveTimer = null;
let activeUser = null;
const SYNC_EVERY_MS = 30000;

export function signedInUser() {
  return activeUser;
}

// Trae el progreso guardado en la nube y, desde ahí, respalda cada cambio (con un pequeño retraso).
export async function startSync(user) {
  activeUser = user;
  const { store, db } = await init();
  const ref = store.doc(db, 'users', user.uid);
  const snap = await store.getDoc(ref);
  const local = getState();
  if (snap.exists()) {
    const remote = snap.data().progress;
    if (remote && (remote.xp || 0) >= (local.xp || 0)) replaceState(remote);
  }
  let pending = false;
  const push = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    pending = false;
    return store.setDoc(ref, {
      email: user.email,
      name: getState().name || user.displayName || '',
      updatedAt: store.serverTimestamp(),
      progress: getState()
    }, { merge: true }).catch(err => console.warn('No se pudo respaldar el progreso', err));
  };
  // Para no gastar escrituras: los logros se respaldan al momento; lo demás, como máximo cada 30 s.
  // El avance siempre queda primero en el aparato, así que nada se pierde si la página se cierra.
  onChange((_, urgent) => {
    pending = true;
    if (urgent) return push();
    if (!saveTimer) saveTimer = setTimeout(push, SYNC_EVERY_MS);
  });
  const flush = () => { if (pending) push(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
  push();
}

// Comentarios del piloto: se guardan en la colección "feedback" (solo los lee el administrador).
export async function sendFeedback(data) {
  if (!activeUser) return false;
  const { store, db } = await init();
  await store.addDoc(store.collection(db, 'feedback'), {
    uid: activeUser.uid,
    email: activeUser.email,
    rating: data.rating,
    recommend: data.recommend,
    pay: data.pay,
    plan: data.plan ?? null,
    period: data.period ?? null,
    comment: data.comment,
    context: data.context,
    createdAt: store.serverTimestamp()
  });
  return true;
}

// Panel del administrador: trae todo lo del piloto. Las reglas solo lo permiten a correos en "admins".
export async function loadPilotData() {
  const { store, db } = await init();
  const all = async name => (await store.getDocs(store.collection(db, name))).docs.map(d => ({ id: d.id, ...d.data() }));
  const [users, feedback, usage, invited] = await Promise.all([all('users'), all('feedback'), all('usage'), all('pilotAllowlist')]);
  return { users, feedback, usage, invited };
}
