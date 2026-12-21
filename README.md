# Zeidy English

Juego web para aprender inglés viajando: primero Costa Rica, después Estados Unidos, con Zeidy como guía.
Hecho por ISCR Tech · Inventions Software Costa Rica.

**Piloto en línea:** https://joseka256-png.github.io/zeidy-english/ (se publica solo con cada cambio en `main`).

## Qué incluye esta versión (Fase 1)

- **Zona 1: Aeropuerto SJO** (A1): saludos, verbo *to be* y preguntas cortas; jefe final con Mr. Thompson.
- **Zona 2: San José** (A1): *there is / there are*, preposiciones de lugar y cómo dar direcciones; jefe final con Emma.
- **Zona 3: Cartago e Irazú** (A1–A2): pasado simple (*was/were*, verbos regulares e irregulares, *did/didn't*); jefe final con Sarah.
- **Zonas en orden:** cada zona se desbloquea con el sello de la anterior.
- **5 tipos de ejercicio:** opción múltiple, escuchar y elegir, armar la oración, cazar el error y emparejar.
- **Repaso automático:** lo que se falla vuelve al final de la lección.
- **Progreso:** experiencia, monedas, racha de días y pasaporte con sellos.
- **Encuesta del piloto:** botón «Opinar» (nota, recomendación 0–10, ¿pagaría ₡3.500?, comentario).
- **Panel del piloto (`admin.html`):** calcula los 7 criterios, lista jugadores, ejercicios más fallados y comentarios. Solo entra quien tenga un documento en la colección `admins`.
- **Política de privacidad:** `privacidad.html`, enlazada desde la bienvenida y el login.
- **Métricas del piloto:** eventos de uso guardados con el progreso (día activo, lecciones, jefe final, errores).
- **Firebase opcional:** inicio de sesión con Google, lista de invitados del piloto y respaldo en Firestore.
- **Tutor con IA (servidor):** función `tutor` lista en `functions/`, todavía sin conectar a la interfaz.

El juego no necesita compilación: es HTML, CSS y JavaScript (módulos ES).

## Estructura

```
public/                 Lo que se publica en Firebase Hosting
  index.html
  css/styles.css
  js/app.js             Pantallas y flujo del juego
  js/state.js           Progreso, racha y métricas
  js/firebase.js        Login, invitados y respaldo en Firestore
  js/config.js          ← aquí va la configuración de Firebase
  js/games/             Un archivo por tipo de ejercicio
  content/world.json    Mapa: actos y zonas
  content/zones/        Contenido de cada zona (lecciones y jefe final)
  audio/                Aquí va very-good.mp3 (la voz de Doña Zeidy)
functions/              Cloud Functions: tutor con IA
firestore.rules         Reglas de seguridad (piloto solo por invitación)
```

## Probarlo en tu computadora

```bash
npx serve public
# o: python3 -m http.server 8000 -d public
```

Abrí la dirección que muestra la terminal. Sin configurar Firebase, el progreso se guarda solo en ese navegador.

## Conectar Firebase (proyectos zeidy-dev y zeidy-prod)

1. En la consola de Firebase, con la cuenta del negocio, creá dos proyectos: `zeidy-dev` y `zeidy-prod`. Si los IDs quedan distintos, actualizá `.firebaserc`.
2. En cada proyecto, activá:
   - **Authentication → Google.**
   - **Firestore** (modo producción).
   - **Hosting.**
3. Registrá una app web y copiá su configuración en `public/js/config.js` (`FIREBASE_CONFIG`).
4. Publicá reglas y sitio:

   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use dev
   firebase deploy --only firestore:rules,hosting
   ```

5. **Invitar a alguien al piloto:** en Firestore, creá un documento en la colección `pilotAllowlist` cuyo ID sea su correo en minúsculas (por ejemplo `persona@gmail.com`). Puede llevar un campo `nombre`. Sin ese documento, la persona no puede entrar.

## Tutor con IA (cuando se active)

Cloud Functions requiere el **plan Blaze**. Antes de desplegar:

1. Configurá **alertas de presupuesto** y **tope de gasto** en Google Cloud.
2. Guardá la llave de la API como secreto (nunca en el código):

   ```bash
   firebase functions:secrets:set ANTHROPIC_API_KEY
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```

La función limita a 50 mensajes por persona al día y registra los tokens usados en `usage/{uid}`, para medir el costo real del piloto.

## La voz de Doña Zeidy

Grabá a Doña Zeidy diciendo "Very good!", guardalo como `public/audio/very-good.mp3` y en `public/content/world.json` cambiá:

```json
"veryGoodAudio": "audio/very-good.mp3"
```

Desde ese momento suena en cada acierto del juego.

## Agregar contenido

Cada zona es un archivo JSON en `public/content/zones/`. Para activarla, agregá `"file"` y `"available": true` en `content/world.json`.

Tipos de ejercicio:

| Tipo | Campos |
| --- | --- |
| `choice` | `prompt`, `options`, `answer` (índice), `explain` |
| `listen` | igual que `choice` + `say` (texto que se escucha) |
| `build` | `prompt` (en español), `answer` (oración en inglés), `extra` (palabras de más), `explain` |
| `error` | `prompt`, `words`, `wrong` (índice), `fix`, `explain` |
| `match` | `prompt`, `pairs` (`[inglés, español]`) |

Todo contenido nuevo pasa por el flujo del proyecto: Claude lo arma, José lo revisa, un profesor lo valida y el grupo piloto lo prueba.
