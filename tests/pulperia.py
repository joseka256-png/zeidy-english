# Prueba de La Pulpería: estantes, tarjetas, práctica con dictado, seguir a ratitos y Mi lista.
# Uso: python3 tests/pulperia.py   (CHROME=/ruta/a/chrome para usar otro navegador)
import json, os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', 'public')
SHOTS = os.path.join(HERE, 'shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = 8767
LOCAL_CONFIG = "export const FIREBASE_CONFIG = null; export const PILOT_REQUIRE_LOGIN = false; export const FIREBASE_SDK_VERSION = '0';"

data = json.load(open(os.path.join(ROOT, 'content', 'pulperia.json')))
BY_ID = {e['id']: e for s in data['shelves'] for b in s['batches'] for e in b['exercises']}
SHELF = {s['id']: s for s in data['shelves']}


def exact(text):
    return re.compile('^\\s*' + re.escape(text) + '\\s*$')


def answer(pg, ex, wrong=False):
    t = ex['type']
    if t in ('choice', 'listen'):
        target = ex['options'][(ex['answer'] + 1) % 3 if wrong else ex['answer']]
        pg.locator('.option').filter(has_text=exact(target)).first.click()
        pg.click('text=Comprobar')
    elif t == 'write':
        pg.fill('.write-input', 'zzz' if wrong else ex['answer'].upper() + '  ')  # mayúsculas y espacios se aceptan
        pg.click('text=Comprobar')
    elif t == 'match':
        for en, es in ex['pairs']:
            pg.locator('.match .chip:not(.gone)').get_by_text(en, exact=True).first.click()
            pg.locator('.match .chip:not(.gone)').get_by_text(es, exact=True).first.click()


def play_one(pg, wrong=False):
    pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
    if pg.query_selector('.result'):
        return False
    ex = BY_ID[pg.get_attribute('.ex-prompt', 'data-ex')]
    if wrong and ex['type'] == 'match':
        wrong = False
    answer(pg, ex, wrong)
    pg.wait_for_selector('.feedback')
    pg.click('.feedback button')
    return True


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
            pg.goto(f'http://localhost:{PORT}/')
            pg.fill('input', 'Prueba')
            pg.click('text=¡Empezar el viaje!')
            pg.wait_for_selector('.pulperia-card')
            pg.screenshot(path=f'{SHOTS}/pulperia-mapa.png')
            pg.locator('.pulperia-card').get_by_text('Entrar').click()
            pg.wait_for_selector('text=Verbos irregulares')
            assert pg.locator('.lesson-item.shelf.locked', has_text='B1').count() == 1, 'B1 debe estar cerrado'
            pg.screenshot(path=f'{SHOTS}/pulperia-estantes.png', full_page=True)

            # Tanda 1 de irregulares: 10 tarjetas y práctica
            pg.locator('.lesson-item', has_text='Verbos irregulares').click()
            assert pg.locator('.lesson-item.locked').count() == 9, 'Solo la tanda 1 abierta'
            pg.locator('.lesson-item').first.click()
            pg.wait_for_selector('.flashcard')
            pg.click('.flashcard')
            pg.wait_for_selector('.flash-forms')
            assert 'be – was / were – been' in pg.inner_text('.flash-forms')
            assert 'null' not in pg.inner_text('.flashcard'), 'No debe aparecer «null» en la tarjeta'
            pg.screenshot(path=f'{SHOTS}/pulperia-tarjeta.png')
            for _ in range(19):
                pg.click('.btn.sun')
            pg.wait_for_selector('.ex-prompt')
            for _ in range(2):
                play_one(pg)
            pg.click('[aria-label^="Salir"]')
            pg.wait_for_selector('text=Vas por 2 de')
            pg.locator('.lesson-item').first.click()
            pg.click('text=Seguir donde quedé')
            steps = 0
            saw_write = False
            while True:
                pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                assert 'null' not in pg.inner_text('#app'), 'No debe aparecer «null»'
                if pg.query_selector('.write-input') and not saw_write:
                    saw_write = True
                    pg.screenshot(path=f'{SHOTS}/pulperia-dictado.png')
                if not play_one(pg):
                    break
                steps += 1
            assert steps == len(SHELF['irregulares']['batches'][0]['exercises']) - 2, steps
            assert saw_write, 'Debe haber dictado'
            assert 'Siguiente: Tanda 2' in pg.inner_text('.result')
            print(f'Irregulares tanda 1: retomada y terminada ({steps} pasos más), dictado incluido')
            pg.click('text=Volver al estante')
            assert pg.locator('.lesson-item.locked').count() == 8, 'Ahora la tanda 2 abierta'

            # Vocabulario: una tanda con dos errores para llenar Mi lista
            pg.click('[aria-label="Volver"]')
            pg.locator('.lesson-item', has_text='Vocabulario por temas').click()
            pg.locator('.lesson-item').first.click()
            pg.click('text=Saltar a practicar')
            wrongs = 0
            while True:
                pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                if pg.query_selector('.result'):
                    break
                ex = BY_ID[pg.get_attribute('.ex-prompt', 'data-ex')]
                miss = wrongs < 2 and ex['type'] != 'match' and pg.evaluate("!document.querySelector('.feedback')")
                answer(pg, ex, wrong=miss)
                pg.wait_for_selector('.feedback')
                if miss:
                    wrongs += 1
                pg.click('.feedback button')
            pg.click('text=Volver al estante')
            pg.click('[aria-label="Volver"]')
            pg.wait_for_selector('text=ejercicios para practicar')
            pg.locator('.lesson-item', has_text='Mi lista').click()
            n = 0
            while play_one(pg):
                n += 1
            assert 'Mi lista practicada' in pg.inner_text('.result')
            pg.click('text=Volver a La Pulpería')
            pg.wait_for_selector('text=Aquí van a aparecer')
            print(f'Mi lista: {wrongs} fallados, practicados y fuera de la lista')

            # Los juegos ya tienen material de La Pulpería
            pg.click('[aria-label="Volver"]')
            pg.click('.tabbar >> text=Juegos')
            assert pg.locator('.game-card', has_text='Lluvia').get_by_text('Jugar').count() == 1
            print('Juegos: Lluvia de palabras abierta con palabras de La Pulpería')
            b.close()
    finally:
        srv.terminate()
    print('ERRORES:', errors or 'ninguno')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
