# Prueba del nivel especial «El viaje de Doña Zeidy»: abierto desde el inicio, se juega completo,
# su voz suena dentro del nivel y no fuera de él.
import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play  # noqa: E402  (reutiliza answer)

ROOT = play.ROOT
PORT = 8771
CFG = "export const FIREBASE_CONFIG = null; export const PILOT_REQUIRE_LOGIN = false; export const FIREBASE_SDK_VERSION = '0';"
SPY = "window.__played=[]; HTMLMediaElement.prototype.play=function(){ window.__played.push(this.src.split('/').pop()); return Promise.resolve(); };"
zone = json.load(open(os.path.join(ROOT, 'content', 'zones', 'viaje-dona-zeidy.json')))
BY_ID = {e['id']: e for l in zone['lessons'] for e in l['exercises']}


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
            pg.add_init_script(SPY)
            pg.route('**/js/config.js', lambda r, req=None: r.fulfill(body=CFG, content_type='text/javascript'))
            pg.goto(f'http://localhost:{PORT}/')
            pg.fill('input', 'Prueba')
            pg.click('text=¡Empezar el viaje!')
            pg.wait_for_selector('.zone')
            special = pg.locator('.zone.special')
            assert special.is_enabled(), 'El nivel especial está abierto desde el inicio'
            special.click()
            pg.wait_for_selector('.lesson-item')
            pg.screenshot(path=f'{play.SHOTS}/dona-zeidy.png', full_page=True)
            for n, lesson in enumerate(zone['lessons']):
                pg.locator('.lesson-item').nth(n).click()
                pg.get_by_role('button', name='Practicar', exact=True).click()
                while True:
                    try:
                        pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                    except Exception:
                        pg.screenshot(path='/tmp/dz-fail.png')
                        print('Trabado en la lección', lesson['id'], '·', pg.inner_text('#app')[:300].replace('\n', ' | '))
                        raise
                    if pg.query_selector('.result'):
                        break
                    ex = BY_ID[pg.get_attribute('.ex-prompt', 'data-ex')]
                    play.answer(pg, ex)
                    pg.wait_for_selector('.feedback')
                    time.sleep(0.4)
                    pg.click('.feedback button')
                pg.click('text=Seguir')
                pg.wait_for_selector('.lesson-item')
            played = pg.evaluate('window.__played')
            print('En las lecciones sonó su voz:', sorted(set(played)))
            for word in ('coffee.mp3', 'sugar.mp3', 'banana.mp3', 'apple.mp3', 'very-good.mp3'):
                assert word in played, word
            # Jefe final
            pg.locator('.lesson-item.boss').click()
            for turn in zone['boss']['turns']:
                pg.wait_for_selector('.footer .option', timeout=5000)
                pg.locator('.footer .option', has_text=turn['options'][turn['answer']]).first.click()
                time.sleep(0.3)
            pg.wait_for_selector('text=¡Zona completada!', timeout=8000)
            pg.evaluate('window.__played=[]')
            time.sleep(1.6)
            assert pg.evaluate('window.__played') == ['very-good.mp3'], pg.evaluate('window.__played')
            pg.screenshot(path=f'{play.SHOTS}/dona-zeidy-sello.png')
            print('Sello ganado y sonó su «very good»')
            # Fuera del nivel: el Acto 1 no usa su voz
            pg.click('text=Ver mi pasaporte')
            pg.click('.tabbar >> text=Mapa')
            pg.locator('.zone').first.click()
            pg.locator('.lesson-item').first.click()
            pg.click('text=Practicar')
            pg.evaluate('window.__played=[]')
            ex = play.find_any(pg.inner_text('.ex-prompt'), pg.inner_text('.ex-body'), pg.get_attribute('.ex-prompt', 'data-ex'))
            play.answer(pg, ex)
            pg.wait_for_selector('.feedback')
            time.sleep(1)
            assert pg.evaluate('window.__played') == [], 'En el Acto 1 no suena su voz'
            print('En el Acto 1 no suena su voz')
            b.close()
    finally:
        srv.terminate()
    print('ERRORES:', errors or 'ninguno')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
