# Prueba de los planes con un Firebase simulado (los datos viven en localStorage para compartirlos entre páginas).
# Flujo: persona nueva → ve lo gratis y los candados → escoge el anual → llena la solicitud → ve cómo pagar
# → el administrador manda datos y activa → la persona vuelve con todo abierto → aviso cuando faltan pocos días.
# Los datos de pago de esta prueba son inventados.
import json, os, re, subprocess, sys, time
from datetime import date, timedelta
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play  # noqa: E402

ROOT = play.ROOT
PORT = 8772
CONFIG = "export const FIREBASE_CONFIG = { apiKey: 'x', projectId: 'test' }; export const PILOT_REQUIRE_LOGIN = true; export const FIREBASE_SDK_VERSION = 'test';"
FAKE = {
    'firebase-app.js': "export const initializeApp = () => ({});",
    'firebase-auth.js': """
export const getAuth = () => ({});
const user = () => JSON.parse(localStorage.getItem('fakeUser'));
export const onAuthStateChanged = (a, cb) => { setTimeout(() => cb(user())); return () => {}; };
export class GoogleAuthProvider {}
export const signInWithPopup = async () => ({ user: user() });
export const signOut = async () => {};
""",
    'firebase-firestore.js': """
const load = () => JSON.parse(localStorage.getItem('fakeDb') || '{}');
const save = db => localStorage.setItem('fakeDb', JSON.stringify(db));
export const getFirestore = () => ({});
export const doc = (db, ...path) => path.join('/');
export const collection = (db, name) => name;
export const where = (field, op, value) => ({ field, value });
export const query = (coll, ...filters) => ({ coll, filters });
export const serverTimestamp = () => ({ seconds: Math.floor(Date.now() / 1000) });
export const getDoc = async ref => { const d = load()[ref]; return { exists: () => Boolean(d), data: () => d }; };
export const setDoc = async (ref, data, opts) => { const db = load(); db[ref] = opts?.merge ? { ...(db[ref] || {}), ...data } : data; save(db); };
export const addDoc = async (coll, data) => { const db = load(); const id = 'req' + Math.random().toString(36).slice(2, 9); db[`${coll}/${id}`] = data; save(db); return { id }; };
export const getDocs = async q => {
  const coll = typeof q === 'string' ? q : q.coll;
  const filters = typeof q === 'string' ? [] : q.filters;
  const db = load();
  const docs = Object.entries(db).filter(([k]) => k.startsWith(coll + '/') && k.split('/').length === 2)
    .filter(([, v]) => filters.every(f => v[f.field] === f.value))
    .map(([k, v]) => ({ id: k.split('/')[1], data: () => v }));
  return { docs };
};
"""
}
PLAYER = {'uid': 'u-nuevo', 'email': 'nueva@example.com', 'displayName': 'Ana Prueba'}
ADMIN = {'uid': 'u-admin', 'email': 'admin@example.com', 'displayName': 'Admin'}


def set_user(pg, user):
    pg.evaluate(f"localStorage.setItem('fakeUser', {json.dumps(json.dumps(user))})")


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
            pg.on('dialog', lambda d: (errors.append('dialog: ' + d.message), d.dismiss()))
            pg.route('**/js/config.js', lambda r, req=None: r.fulfill(body=CONFIG, content_type='text/javascript'))
            for name, body in FAKE.items():
                pg.route(f'**/firebasejs/test/{name}', lambda r, req=None, body=body: r.fulfill(
                    body=body, content_type='text/javascript', headers={'Access-Control-Allow-Origin': '*'}))
            pg.goto(f'http://localhost:{PORT}/privacidad.html')
            pg.evaluate("localStorage.clear()")
            db = {'admins/admin@example.com': {'rol': 'administrador'},
                  'config/pago': {'sinpe': '8888-0000', 'titular': 'Persona de Prueba', 'whatsapp': '8888-0000', 'banco': 'Banco de Prueba', 'iban': 'CR00000000000000000000'}}
            pg.evaluate(f"localStorage.setItem('fakeDb', {json.dumps(json.dumps(db))})")
            set_user(pg, PLAYER)

            # 1) Persona nueva: entra (ya no la saca por no estar invitada) y ve lo gratis
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('.zone')
            assert pg.locator('.plans-card', has_text='Desbloqueá').count() == 1
            assert pg.locator('.zone.paid').count() >= 13, pg.locator('.zone.paid').count()
            assert pg.locator('.zone.special').is_enabled()
            assert pg.locator('.zone', has_text='Aeropuerto SJO').is_enabled()
            pg.screenshot(path=f'{play.SHOTS}/planes-mapa.png')
            print('Gratis: Aeropuerto SJO y Doña Zeidy abiertos;', pg.locator('.zone.paid').count(), 'zonas con 💎')

            # La Pulpería: lo básico abierto, lo demás con 💎
            pg.locator('.pulperia-card').get_by_text('Entrar').click()
            assert pg.locator('.lesson-item.shelf', has_text='Verbos regulares').locator('text=💎').count() == 0
            pg.locator('.lesson-item', has_text='Verbos irregulares').click()
            assert pg.locator('.lesson-item', has_text='Tanda 4').locator('text=💎').count() >= 1
            assert pg.locator('.lesson-item', has_text='Tanda 3').locator('text=💎').count() == 0
            pg.locator('.lesson-item', has_text='Tanda 4').click()

            # 2) Pantalla de planes (se llegó tocando una tanda con 💎)
            pg.wait_for_selector('.card.plan')
            text = pg.inner_text('#app')
            for expected in ['₡5.500', '₡4.500', '₡4.300', '₡3.900', '₡13.500', '₡25.800', '₡46.800', 'El más conveniente', 'Ahorrás 29 %', 'IVA incluido']:
                assert expected in text, expected
            pg.screenshot(path=f'{play.SHOTS}/planes.png', full_page=True)
            pg.locator('.card.plan.popular').get_by_text('Escoger').click()

            # Formulario: valida el WhatsApp y la factura
            pg.wait_for_selector('text=Enviar solicitud')
            pg.locator('.field', has_text='WhatsApp').locator('input').fill('123')
            pg.click('text=Enviar solicitud')
            assert '8 dígitos' in pg.inner_text('.form-error')
            pg.locator('.field', has_text='WhatsApp').locator('input').fill('8777-6655')
            pg.get_by_text('Necesito factura electrónica').click()
            pg.click('text=Enviar solicitud')
            assert 'factura' in pg.inner_text('.form-error')
            pg.locator('.field', has_text='Número de identificación').locator('input').fill('1-2345-6789')
            pg.locator('.field', has_text='A nombre de').locator('input').fill('Ana Prueba')
            pg.screenshot(path=f'{play.SHOTS}/planes-formulario.png', full_page=True)
            pg.click('text=Enviar solicitud')
            pg.wait_for_selector('text=¡Solicitud enviada!')
            text = pg.inner_text('#app')
            assert '₡46.800' in text and '8888-0000' in text and 'Persona de Prueba' in text and re.search(r'ZE-[A-Z0-9]{5}', text), text
            href = pg.get_attribute('a.btn.sun', 'href')
            assert href.startswith('https://wa.me/50688880000'), href
            pg.screenshot(path=f'{play.SHOTS}/planes-pagar.png', full_page=True)
            dbnow = pg.evaluate("JSON.parse(localStorage.getItem('fakeDb'))")
            req = [v for k, v in dbnow.items() if k.startswith('solicitudes/')][0]
            assert req['status'] == 'pendiente' and req['planId'] == 'anual' and req['total'] == 46800 and req['phone'] == '87776655', req
            assert req['invoice'] == {'type': 'fisica', 'number': '123456789', 'name': 'Ana Prueba'}, req['invoice']
            print('Solicitud enviada: anual ₡46.800, con factura, y se muestran los datos de pago')

            # La solicitud pendiente aparece al volver a los planes
            pg.click('text=Volver al mapa')
            pg.locator('.plans-card').get_by_text('Ver planes').click()
            pg.wait_for_selector('text=Tenés una solicitud pendiente')

            # 3) Panel del administrador: activa el plan y edita los datos de pago
            set_user(pg, ADMIN)
            pg.goto(f'http://localhost:{PORT}/admin.html')
            pg.wait_for_selector('text=Solicitudes de planes')
            assert 'Ana Prueba · 1 año · ₡46.800' in pg.inner_text('#app')
            wa = pg.locator('a', has_text='Mandar datos de pago').get_attribute('href')
            assert wa.startswith('https://wa.me/50687776655') and '46.800' in wa, wa
            pg.screenshot(path=f'{play.SHOTS}/panel-solicitudes.png', full_page=True)
            pg.click('text=Activar 1 año')
            pg.wait_for_selector('text=Miembros (1 activos)', timeout=5000)
            dbnow = pg.evaluate("JSON.parse(localStorage.getItem('fakeDb'))")
            member = dbnow['members/nueva@example.com']
            expected = date.today().replace(year=date.today().year + 1).isoformat()
            assert member['hasta'] == expected and member['plan'] == 'anual', member
            print('Panel: activado hasta', member['hasta'])
            pg.locator('.field', has_text='Nota para el cliente').locator('input').fill('Confirmamos pagos de 8 a. m. a 6 p. m.')
            pg.click('text=Guardar datos de pago')
            pg.wait_for_selector('text=Guardado ✔')

            # 4) La persona vuelve: todo abierto y su plan en el pie de página
            set_user(pg, PLAYER)
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('.zone')
            assert pg.locator('.zone.paid').count() == 0
            assert pg.locator('.plans-card').count() == 0
            assert 'Plan activo hasta' in pg.inner_text('#app')
            print('Miembro: todas las zonas abiertas y sin tarjeta de planes')

            # Cuando faltan 3 días aparece el aviso para renovar
            dbnow['members/nueva@example.com']['hasta'] = (date.today() + timedelta(days=3)).isoformat()
            pg.evaluate(f"localStorage.setItem('fakeDb', {json.dumps(json.dumps(dbnow))})")
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('text=Tu plan vence en 3 días')
            pg.screenshot(path=f'{play.SHOTS}/planes-vence.png')
            # Y si ya venció, vuelve a lo gratis sin perder el progreso
            dbnow['members/nueva@example.com']['hasta'] = (date.today() - timedelta(days=1)).isoformat()
            pg.evaluate(f"localStorage.setItem('fakeDb', {json.dumps(json.dumps(dbnow))})")
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('.zone')
            assert pg.locator('.zone.paid').count() >= 13
            print('Aviso a 3 días y vuelta a lo gratis al vencer')
            b.close()
    finally:
        srv.terminate()
    print('ERRORES:', errors or 'ninguno')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
