# Prueba de la pestaña Juegos: Lluvia de palabras, Contrarreloj, tienda y protector de racha.
# Uso: python3 tests/arcade.py   (CHROME=/ruta/a/chrome para usar otro navegador)
import json, os, re, subprocess, sys, time
from datetime import date, timedelta
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', 'public')
SHOTS = os.path.join(HERE, 'shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = 8766
LOCAL_CONFIG = "export const FIREBASE_CONFIG = null; export const PILOT_REQUIRE_LOGIN = false; export const FIREBASE_SDK_VERSION = '0';"

world = json.load(open(os.path.join(ROOT, 'content', 'world.json')))
first_meta = [z for a in world['acts'] for z in a['zones'] if z.get('available') and not z.get('special')][0]
first = json.load(open(os.path.join(ROOT, first_meta['file'])))
done = first['lessons'][:3]
WORDS = {en: es for l in done for en, es in l['teach']['vocab']}
QUESTIONS = {e['id']: e for l in done for e in l['exercises'] if e['type'] == 'choice'}


def exact(text):
    return re.compile('^\\s*' + re.escape(text) + '\\s*$')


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
            pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            pg.route('**/js/config.js', lambda r, req=None: r.fulfill(body=LOCAL_CONFIG, content_type='text/javascript'))

            # Jugador con 3 lecciones hechas, 40 monedas y racha de 4 días que terminó anteayer.
            before_yesterday = (date.today() - timedelta(days=2)).isoformat()
            state = {
                'version': 1, 'name': 'Prueba', 'xp': 100, 'coins': 40,
                'streak': {'count': 4, 'lastDay': before_yesterday, 'best': 4},
                'lessons': {l['id']: {'done': True, 'bestScore': 100} for l in done},
                'zones': {}, 'events': [], 'feedback': [], 'review': {}, 'reviewDays': [], 'activeDays': []
            }
            pg.goto(f'http://localhost:{PORT}/')
            pg.evaluate(f"localStorage.setItem('zeidy-english-v1', {json.dumps(json.dumps(state))})")
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('.zone')
            pg.click('.tabbar >> text=Juegos')
            pg.wait_for_selector('text=Lluvia de palabras')
            assert pg.is_disabled('text=Comprar por 🪙 50'), 'Con 40 monedas no debe poder comprar'
            pg.screenshot(path=f'{SHOTS}/juegos.png', full_page=True)

            # Lluvia: 4 aciertos y después dejar que caigan 3 palabras
            pg.locator('.game-card', has_text='Lluvia').get_by_text('Jugar').click()
            caught = 0
            while caught < 4:
                pg.wait_for_selector('.rain-word:not(.caught)')
                en = pg.get_attribute('.rain-word', 'data-en')
                pg.locator('.rain-options .option').filter(has_text=exact(WORDS[en])).click()
                caught += 1
                time.sleep(0.5)
            pg.screenshot(path=f'{SHOTS}/juego-lluvia.png')
            for _ in range(3):  # tocar una respuesta equivocada pierde una vida
                pg.wait_for_selector('.rain-word:not(.caught)')
                en = pg.get_attribute('.rain-word', 'data-en')
                pg.locator('.rain-options .option').filter(has_not_text=exact(WORDS[en])).first.click()
                time.sleep(1.2)
            pg.wait_for_selector('text=Volver a Juegos')
            text = pg.inner_text('#app')
            assert '4 puntos' in text and '+2' in text, text
            print('Lluvia: 4 puntos, +2 monedas, récord')
            pg.screenshot(path=f'{SHOTS}/juego-resultado.png', full_page=True)

            # Contrarreloj: 12 aciertos seguidos (desde el 5.º valen doble) y esperar el final
            pg.click('text=Volver a Juegos')
            pg.locator('.game-card', has_text='Contrarreloj').get_by_text('Jugar').click()
            for _ in range(12):
                pg.wait_for_selector('.ex-prompt[data-q]')
                q = QUESTIONS[pg.get_attribute('.ex-prompt', 'data-q')]
                pg.locator('.option').filter(has_text=exact(q['options'][q['answer']])).first.click()
                time.sleep(0.35)
            pg.screenshot(path=f'{SHOTS}/juego-contrarreloj.png')
            pg.wait_for_selector('text=Volver a Juegos', timeout=70000)
            text = pg.inner_text('#app')
            assert '20 puntos' in text, text  # 4 sencillos + 8 dobles
            print('Contrarreloj: 20 puntos')

            st = pg.evaluate("JSON.parse(localStorage.getItem('zeidy-english-v1'))")
            assert st['coins'] == 40 + 2 + 10, st['coins']
            # Comprar protector y comprobar que salva la racha (anteayer fue el último día)
            pg.click('text=Volver a Juegos')
            pg.click('text=Comprar por 🪙 50')
            pg.wait_for_selector('text=Tenés 1 de 2')
            st = pg.evaluate("JSON.parse(localStorage.getItem('zeidy-english-v1'))")
            assert st['coins'] == 2 and st['freezes'] == 1, (st['coins'], st['freezes'])
            # La racha de anteayer se reinició al entrar hoy (todavía no tenía protector): simular de nuevo
            st['streak'] = {'count': 4, 'lastDay': before_yesterday, 'best': 4}
            pg.evaluate(f"localStorage.setItem('zeidy-english-v1', {json.dumps(json.dumps(st))})")
            pg.goto(f'http://localhost:{PORT}/')
            pg.wait_for_selector('.zone')
            st = pg.evaluate("JSON.parse(localStorage.getItem('zeidy-english-v1'))")
            assert st['streak']['count'] == 5 and st['freezes'] == 0, (st['streak'], st['freezes'])
            print('Protector: salvó la racha (4 → 5) y se gastó')
            b.close()
    finally:
        srv.terminate()
    print('ERRORES:', errors or 'ninguno')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
