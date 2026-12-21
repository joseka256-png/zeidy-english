// Configuración de la app.
//
// FIREBASE_CONFIG: pegá aquí la configuración web de tu proyecto de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → SDK de Firebase → Config).
// Mientras sea null, el juego funciona en modo local: el progreso se guarda solo en este navegador.
export const FIREBASE_CONFIG = null;

// Piloto cerrado: si es true y Firebase está configurado, se pide iniciar sesión con Google
// y solo entran los correos que estén en la colección "pilotAllowlist" de Firestore.
export const PILOT_REQUIRE_LOGIN = true;

// Versión del SDK web de Firebase que se carga desde gstatic.
export const FIREBASE_SDK_VERSION = '13.5.1';
