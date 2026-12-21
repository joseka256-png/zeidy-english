# Prueba de punta a punta: juega toda la Zona 1 en un navegador sin ventana.
# Requiere: pip install playwright && playwright install chromium
# Uso: python3 tests/play.py
import json, sys, subprocess, time
from playwright.sync_api import sync_playwright

import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
zone = json.load(open(f'{ROOT}/content/zones/aeropuerto-sjo.json'))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
errors = []
shots = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots')
import os; os.makedirs(shots, exist_ok=True)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 390, 'height': 844})
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.goto('http://localhost:8765/')
        pg.wait_for_selector('.hero'); pg.screenshot(path=f'{shots}/01-welcome.png')
        pg.fill('input', 'José'); pg.click('text=¡Empezar el viaje!')
        pg.wait_for_selector('.zone'); pg.screenshot(path=f'{shots}/02-map.png', full_page=True)
        pg.locator('.zone', has_text='Aeropuerto SJO').click()
        pg.wait_for_selector('.lesson-item'); pg.screenshot(path=f'{shots}/03-zone.png', full_page=True)
        exs = {e['prompt']: e for l in zone['lessons'] for e in l['exercises']}
        made_mistake = False
        for li, lesson in enumerate(zone['lessons']):
            pg.locator('.lesson-item', has_text=lesson['title']).click()
            pg.wait_for_selector('text=Practicar')
            if li == 0: pg.screenshot(path=f'{shots}/04-teach.png', full_page=True)
            pg.click('text=Practicar')
            count = 0
            while True:
                pg.wait_for_selector('.ex-prompt, .result', timeout=5000)
                if pg.query_selector('.result'): break
                prompt = pg.inner_text('.ex-prompt')
                cands = [e for e in lesson['exercises'] if e['prompt'] == prompt]
                # several exercises share prompts; disambiguate by visible content
                body = pg.inner_text('.ex-body')
                ex = None
                for e in cands:
                    t = e['type']
                    if t in ('choice','listen') and all(o in body for o in e['options']): ex = e
                    elif t == 'build' and all(w in body for w in e['answer'].split()): ex = e
                    elif t == 'error' and all(w in body for w in e['words']): ex = e
                    elif t == 'match' and all(a in body for a,_ in e['pairs']): ex = e
                    if ex: break
                assert ex, f'no match for {prompt}'
                t = ex['type']
                wrong_now = (not made_mistake and t == 'choice')
                if t in ('choice','listen'):
                    target = ex['options'][1 if wrong_now else ex['answer']]
                    pg.locator('.option', has_text=target).first.click()
                    pg.click('text=Comprobar')
                elif t == 'build':
                    for w in ex['answer'].split():
                        pg.locator('.bank .chip:not(.used)', has_text=w).filter(has_text=w).first.click() if False else pg.locator('.bank .chip:not(.used)').get_by_text(w, exact=True).first.click()
                    if count == 0 and li == 1: pg.screenshot(path=f'{shots}/05b-build.png')
                    pg.click('text=Comprobar')
                elif t == 'error':
                    pg.locator('.bank .chip').nth(ex['wrong']).click()
                    pg.click('text=Comprobar')
                elif t == 'match':
                    for en, es in ex['pairs']:
                        pg.locator('.match .chip:not(.gone)').get_by_text(en, exact=True).first.click()
                        pg.locator('.match .chip:not(.gone)').get_by_text(es, exact=True).first.click()
                pg.wait_for_selector('.feedback')
                if wrong_now:
                    made_mistake = True
                    pg.screenshot(path=f'{shots}/05-wrong.png', full_page=True)
                    assert 'Casi' in pg.inner_text('.feedback')
                elif count == 1 and li == 0:
                    pg.screenshot(path=f'{shots}/06-right.png', full_page=True)
                pg.click('.feedback button')
                count += 1
                assert count < 40
            pg.screenshot(path=f'{shots}/07-result-{li}.png', full_page=True)
            print('lesson', lesson['id'], 'steps', count, pg.inner_text('.stats'))
            pg.click('text=Seguir')
            pg.wait_for_selector('.lesson-item')
        pg.locator('.lesson-item.boss').click()
        for i, turn in enumerate(zone['boss']['turns']):
            pg.wait_for_selector('.footer .option', timeout=5000)
            if i == 5:
                pg.locator('.footer .option', has_text=turn['options'][1]).click()
                pg.wait_for_selector('.feedback'); pg.screenshot(path=f'{shots}/08-boss-wrong.png', full_page=True)
                pg.click('text=Intentar de nuevo')
            pg.locator('.footer .option', has_text=turn['options'][turn['answer']]).first.click()
            time.sleep(0.9)
        pg.wait_for_selector('.stamp', timeout=5000); time.sleep(0.6)
        pg.screenshot(path=f'{shots}/09-stamp.png', full_page=True)
        pg.click('text=Ver mi pasaporte'); pg.wait_for_selector('.passport')
        pg.screenshot(path=f'{shots}/10-passport.png', full_page=True)
        st = pg.evaluate("JSON.parse(localStorage.getItem('zeidy-english-v1'))")
        print('xp', st['xp'], 'coins', st['coins'], 'streak', st['streak'], 'zones', list(st['zones']), 'events', len(st['events']), 'mistakes', st['mistakes'])
        pg.reload(); pg.wait_for_selector('.zone'); print('reload ok, map shown')
        b.close()
finally:
    srv.terminate()
print('ERRORS:', errors)
