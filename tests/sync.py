# Prueba del respaldo en la nube con un Firebase simulado: cuenta cuántas escrituras hace una lección.
# Meta: los logros se guardan al momento y lo demás como máximo cada 30 s (no una escritura por respuesta).
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play  # noqa: E402  (reutiliza find_any y answer)

ROOT = play.ROOT
PORT = 8768
CONFIG = "export const FIREBASE_CONFIG = { apiKey: 'x', projectId: 'test' }; export const PILOT_REQUIRE_LOGIN = true; export const FIREBASE_SDK_VERSION = 'test';"
FAKE = {
    'firebase-app.js': "export const initializeApp = () => ({});",
    'firebase-auth.js': """
export const getAuth = () => ({});
const user = { uid: 'u1', email: 'tester@example.com', displayName: 'Tester' };
export const onAuthStateChanged = (a, cb) => { setTimeout(() => cb(user)); return () => {}; };
export class GoogleAuthProvider {}
export const signInWithPopup = async () => ({ user });
export const signOut = async () => {};
""",
    'firebase-firestore.js': """
window.__writes = [];
export const getFirestore = () => ({});
export const doc = (db, ...path) => path.join('/');
export const collection = (db, name) => name;
export const serverTimestamp = () => 'now';
export const getDoc = async ref => ({ exists: () => ref.startsWith('pilotAllowlist'), data: () => ({}) });
export const setDoc = async (ref, data) => { window.__writes.push({ ref, at: Date.now(), xp: data.progress?.xp }); };
export const addDoc = async () => ({});
export const getDocs = async () => ({ docs: [] });
"""
}


def main():
    errors = []
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
            pg = b.new_page(viewport={'width': 390, 'height': 844})
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.route('**/js/config.js', lambda r, req=None: r.fulfill(body=CONFIG, content_type='text/javascript'))
            for name, body in FAKE.items():
                pg.route(f'**/firebasejs/test/{name}', lambda r, req=None, body=body: r.fulfill(body=body, content_type='text/javascript',
                                                                                         headers={'Access-Control-Allow-Origin': '*'}))
            pg.goto(f'http://localhost:{PORT}/')
            if pg.query_selector('input'):
                pg.fill('input', 'Tester')
                pg.click('text=¡Empezar el viaje!')
            pg.wait_for_selector('.zone')
            time.sleep(0.5)
            start = len(pg.evaluate('window.__writes'))
            pg.locator('.zone').first.click()
            pg.locator('.lesson-item').first.click()
            pg.click('text=Practicar')
            answers = 0
            while True:
                pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                if pg.query_selector('.result'):
                    break
                ex = play.find_any(pg.inner_text('.ex-prompt'), pg.inner_text('.ex-body'), pg.get_attribute('.ex-prompt', 'data-ex'))
                play.answer(pg, ex)
                pg.wait_for_selector('.feedback')
                pg.click('.feedback button')
                answers += 1
            time.sleep(0.3)
            during = len(pg.evaluate('window.__writes')) - start
            print(f'Lección de {answers} respuestas: {during} escrituras (antes era una por respuesta)')
            assert during <= 2, during
            last = pg.evaluate('window.__writes.at(-1)')
            assert last['xp'] > 0, 'El logro (XP de la lección) se respaldó al momento'
            # Un cambio menor queda pendiente y se guarda al esconder la página
            pg.click('text=Seguir')
            pg.wait_for_selector('.lesson-item')
            pg.locator('.lesson-item').nth(1).click()
            pg.click('text=Practicar')
            pg.wait_for_selector('.ex-prompt')
            ex = play.find_any(pg.inner_text('.ex-prompt'), pg.inner_text('.ex-body'), pg.get_attribute('.ex-prompt', 'data-ex'))
            play.answer(pg, ex)
            pg.wait_for_selector('.feedback')
            pg.click('.feedback button')
            time.sleep(0.3)
            before = len(pg.evaluate('window.__writes'))
            pg.evaluate("Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange'))")
            time.sleep(0.3)
            after = len(pg.evaluate('window.__writes'))
            print(f'Al esconder la página: {after - before} escritura de lo pendiente')
            assert after - before == 1, 'Lo pendiente se guarda al esconder la página'
            b.close()
    finally:
        srv.terminate()
    print('ERRORES:', errors or 'ninguno')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
