// Configuración de la app.
//
// FIREBASE_CONFIG: pegá aquí la configuración web de tu proyecto de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → SDK de Firebase → Config).
// Si se cambia a null, el juego funciona en modo local: el progreso se guarda solo en este navegador.
// Estos datos identifican el proyecto; no son secretos (la seguridad la dan las reglas de Firestore).
// Proyecto actual: zeidy-dev (pruebas y piloto).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBQZNClk93JcWlpFDsoP88yidJDKMFjlw8',
  authDomain: 'zeidy-dev.firebaseapp.com',
  projectId: 'zeidy-dev',
  storageBucket: 'zeidy-dev.firebasestorage.app',
  messagingSenderId: '1049320726175',
  appId: '1:1049320726175:web:cbf209adeac3612dc2ccaa'
};

// Piloto cerrado: si es true y Firebase está configurado, se pide iniciar sesión con Google
// y solo entran los correos que estén en la colección "pilotAllowlist" de Firestore.
export const PILOT_REQUIRE_LOGIN = true;

// Versión del SDK web de Firebase que se carga desde gstatic.
export const FIREBASE_SDK_VERSION = '13.5.1';
