import re
# Prueba de punta a punta: juega todas las zonas disponibles en un navegador sin ventana.
# Corre en modo local (sin Firebase): la prueba reemplaza js/config.js al vuelo.
# Requiere: pip install playwright && playwright install chromium
# Uso: python3 tests/play.py   (CHROME=/ruta/a/chrome para usar otro navegador)
import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', 'public')
SHOTS = os.path.join(HERE, 'shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = 8765

world = json.load(open(os.path.join(ROOT, 'content', 'world.json')))
zones = [z for a in world['acts'] for z in a['zones'] if z.get('available') and not z.get('special')]

ALL_LESSONS = [l for z in zones for l in json.load(open(os.path.join(ROOT, z['file'])))['lessons']]


BY_ID = {e['id']: e for l in ALL_LESSONS for e in l['exercises']}


def find_any(prompt, body, ex_id=None):
    if ex_id in BY_ID:
        return BY_ID[ex_id]
    for lesson in ALL_LESSONS:
        try:
            return find_exercise(lesson, prompt, body)
        except AssertionError:
            pass
    raise AssertionError(f'Ejercicio no encontrado en ninguna lección: {prompt}')


LOCAL_CONFIG = "export const FIREBASE_CONFIG = null; export const PILOT_REQUIRE_LOGIN = false; export const FIREBASE_SDK_VERSION = '0';"


def find_exercise(lesson, prompt, body):
    for e in lesson['exercises']:
        if e['prompt'] != prompt:
            continue
        t = e['type']
        if t in ('choice', 'listen') and all(o in body for o in e['options']):
            return e
        if t == 'build' and all(w in body for w in e['answer'].split()):
            return e
        if t == 'error' and all(w in body for w in e['words']):
            return e
        if t == 'match' and all(a in body for a, _ in e['pairs']):
            return e
    raise AssertionError(f'Ejercicio no encontrado: {prompt}')


def answer(pg, ex, wrong=False):
    t = ex['type']
    if t in ('choice', 'listen'):
        target = ex['options'][1 if wrong else ex['answer']]
        pg.locator('.option').filter(has_text=re.compile('^\\s*' + re.escape(target) + '\\s*$')).first.click()
        pg.click('text=Comprobar')
    elif t == 'build':
        for w in ex['answer'].split():
            pg.locator('.bank .chip:not(.used)').get_by_text(w, exact=True).first.click()
        pg.click('text=Comprobar')
    elif t == 'error':
        pg.locator('.bank .chip').nth(ex['wrong']).click()
        pg.click('text=Comprobar')
    elif t == 'match':
        for en, es in ex['pairs']:
            pg.locator('.match .chip:not(.gone)').get_by_text(en, exact=True).first.click()
            pg.locator('.match .chip:not(.gone)').get_by_text(es, exact=True).first.click()


def main():
    errors = []
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        with sync_playwright() as p:
            kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
            b = p.chromium.launch(args=['--no-sandbox'], **kw)
            pg = b.new_page(viewport={'width': 390, 'height': 844})
            pg.route('**/js/config.js', lambda r: r.fulfill(body=LOCAL_CONFIG, content_type='text/javascript'))
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('.hero')
            pg.fill('input', 'José')
            pg.click('text=¡Empezar el viaje!')
            pg.wait_for_selector('.zone')

            for zi, zmeta in enumerate(zones):
                zone = json.load(open(os.path.join(ROOT, zmeta['file'])))
                if zi + 1 < len(zones):
                    nxt = pg.locator('.zone', has=pg.get_by_text(zones[zi + 1]['name'], exact=True))
                    assert nxt.is_disabled(), 'La zona siguiente debería estar bloqueada'
                pg.locator('.zone', has=pg.get_by_text(zmeta['name'], exact=True)).click()
                pg.wait_for_selector('.lesson-item')
                pg.screenshot(path=f"{SHOTS}/{zone['id']}-0-zona.png", full_page=True)
                made_mistake = False
                for li, lesson in enumerate(zone['lessons']):
                    pg.locator('.lesson-item', has_text=lesson['title']).click()
                    pg.wait_for_selector('text=Practicar')
                    pg.click('text=Practicar')
                    steps = 0
                    while True:
                        pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                        if pg.query_selector('.result'):
                            break
                        ex = find_exercise(lesson, pg.inner_text('.ex-prompt'), pg.inner_text('.ex-body'))
                        wrong = not made_mistake and ex['type'] == 'choice'
                        answer(pg, ex, wrong)
                        pg.wait_for_selector('.feedback')
                        if wrong:
                            made_mistake = True
                            assert 'Casi' in pg.inner_text('.feedback')
                        pg.click('.feedback button')
                        steps += 1
                        assert steps < 40
                    print(f"  {lesson['id']}: {steps} pasos · {pg.inner_text('.stats').splitlines()[0]}")
                    pg.click('text=Seguir')
                    pg.wait_for_selector('.lesson-item')
                pg.locator('.lesson-item.boss').click()
                for i, turn in enumerate(zone['boss']['turns']):
                    pg.wait_for_selector('.footer .option', timeout=5000)
                    if i == len(zone['boss']['turns']) - 1:
                        pg.locator('.footer .option', has_text=turn['options'][1]).click()
                        pg.wait_for_selector('.feedback')
                        pg.click('text=Intentar de nuevo')
                    pg.locator('.footer .option', has_text=turn['options'][turn['answer']]).first.click()
                    time.sleep(0.9)
                pg.wait_for_selector('.stamp', timeout=5000)
                time.sleep(0.6)
                pg.screenshot(path=f"{SHOTS}/{zone['id']}-1-sello.png", full_page=True)
                print(f"Zona {zone['name']}: completada")
                pg.click('text=Volver al mapa')
                pg.wait_for_selector('.zone')

            pg.screenshot(path=f'{SHOTS}/mapa-final.png', full_page=True)
            # Repaso del día: forzar que todo lo agendado toque hoy y jugarlo
            pg.evaluate("""() => { const k = 'zeidy-english-v1'; const st = JSON.parse(localStorage.getItem(k));
              const today = new Date().toLocaleDateString('en-CA');
              for (const r of Object.values(st.review)) r.due = today; localStorage.setItem(k, JSON.stringify(st)); }""")
            pg.reload(); pg.wait_for_selector('.review-card')
            pg.screenshot(path=f'{SHOTS}/repaso-mapa.png')
            due_before = pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('zeidy-english-v1')).review).length")
            pg.locator('.review-card button').click()
            pg.locator('button', has_text='Empezar (').click()
            steps = 0
            while True:
                pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                if pg.query_selector('.result'):
                    break
                ex = find_any(pg.inner_text('.ex-prompt'), pg.inner_text('.ex-body'), pg.get_attribute('.ex-prompt', 'data-ex'))
                answer(pg, ex)
                pg.wait_for_selector('.feedback')
                if steps == 0:
                    pg.screenshot(path=f'{SHOTS}/repaso-ejercicio.png')
                pg.click('.feedback button')
                steps += 1
                assert steps < 30
            assert 'Repaso completado' in pg.inner_text('.result')
            boxes = pg.evaluate("Object.values(JSON.parse(localStorage.getItem('zeidy-english-v1')).review).map(r => r.box)")
            print(f'Repaso: {steps} ejercicios · {due_before} agendados · cajas después: {boxes}')
            assert sum(b >= 2 for b in boxes) == min(10, due_before), 'Los repasados (máximo 10 por día) deben subir de caja'
            pg.click('text=Volver al mapa')
            pg.wait_for_selector('text=Repaso de hoy completado')
            # Encuesta del piloto
            pg.click('text=💬 Opinar')
            pg.wait_for_selector('text=Tu opinión')
            pg.click('text=😍')
            pg.locator('.card', has_text='recomiendes').get_by_text('9', exact=True).click()
            pg.get_by_text('Plus (con tutor IA)', exact=True).click()
            assert pg.is_disabled('text=Enviar mi opinión'), 'Debe pedir el periodo'
            pg.get_by_text('6 meses', exact=True).click()
            pg.fill('#fb-comment', 'Muy bonito')
            pg.screenshot(path=f'{SHOTS}/encuesta.png', full_page=True)
            pg.click('text=Enviar mi opinión')
            pg.wait_for_selector('text=¡Gracias!')
            pg.click('text=Volver al mapa')
            # Salir de una lección a medias con el aviso propio
            pg.locator('.zone', has=pg.get_by_text(zones[0]['name'], exact=True)).click()
            pg.locator('.lesson-item').first.click()
            pg.click('text=Practicar')
            pg.wait_for_selector('.ex-prompt')
            first = json.load(open(os.path.join(ROOT, zones[0]['file'])))['lessons'][0]
            answer(pg, find_exercise(first, pg.inner_text('.ex-prompt'), pg.inner_text('.ex-body')))
            pg.wait_for_selector('.feedback')
            pg.click('.feedback button')
            pg.click('[aria-label="Salir de la lección"]')
            pg.wait_for_selector('.exit-ask')
            pg.click('text=Sí, salir')
            pg.wait_for_selector('.lesson-item')
            st = pg.evaluate("JSON.parse(localStorage.getItem('zeidy-english-v1'))")
            fb = st['feedback'][-1]; assert fb['plan'] == 'plus' and fb['period'] == '6' and fb['pay'] == 'si', fb
            print('XP', st['xp'], '· monedas', st['coins'], '· sellos', list(st['zones']), '· eventos', len(st['events']), '· opiniones', len(st['feedback']))
            pg.goto(f'http://localhost:{PORT}/privacidad.html')
            pg.wait_for_selector('text=Política de privacidad')
            b.close()
    finally:
        srv.terminate()
    print('ERRORES:', errors or 'ninguno')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
