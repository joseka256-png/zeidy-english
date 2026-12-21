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

let saveTimer = null;

// Trae el progreso guardado en la nube y, desde ahí, respalda cada cambio (con un pequeño retraso).
export async function startSync(user) {
  const { store, db } = await init();
  const ref = store.doc(db, 'users', user.uid);
  const snap = await store.getDoc(ref);
  const local = getState();
  if (snap.exists()) {
    const remote = snap.data().progress;
    if (remote && (remote.xp || 0) >= (local.xp || 0)) replaceState(remote);
  }
  const push = () =>
    store.setDoc(ref, {
      email: user.email,
      name: getState().name || user.displayName || '',
      updatedAt: store.serverTimestamp(),
      progress: getState()
    }, { merge: true }).catch(err => console.warn('No se pudo respaldar el progreso', err));
  onChange(() => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(push, 1500);
  });
  push();
}
