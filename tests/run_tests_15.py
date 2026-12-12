"""StudySentry 1.5 browser tests: goal ideas + random-text check, real study time, time changes with parent undo,
"Still studying?" check, and the points-sharing status in Parent settings.
Run after prepare.sh:  python run_tests_15.py"""
import sys, time, json, os, shutil, traceback
from playwright.sync_api import sync_playwright
from harness import TG, start_tg, Browser

EXT = os.path.join(os.path.dirname(os.path.abspath(__file__)), sys.argv[1] if len(sys.argv) > 1 else 'ext')
PROFILE = '/tmp/fg-profile-15'
shutil.rmtree(PROFILE, ignore_errors=True)
results = []

def record(sid, name, ok, detail=''):
    results.append((sid, name, bool(ok), detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {sid} {name} {('— ' + str(detail)) if detail else ''}", flush=True)

def wait(fn, timeout=8.0, step=0.25):
    end = time.time() + timeout
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception:
            pass
        time.sleep(step)
    return None

start_tg()
with sync_playwright() as pw:
    b = Browser(pw, EXT, PROFILE)
    time.sleep(1.5)
    bg = b.bg
    bg("""() => handleMessage({type:'saveSettings', pin:'', newPin:'2468', consent:true,
         settings:{childName:'Aarav', tgToken:'TEST', tgChatId:'555', warnSeconds:6, notifyNewLinks:false,
                   presenceReadMinutes: 1, presenceVideoMinutes: 1}}, {})""")
    storage = b.storage

    def nav(url):
        np_ = b.ctx.new_page()
        bg("() => chrome.tabs.query({}).then(ts => { const mx = Math.max(...ts.map(t => t.id)); ts.filter(t => t.id !== mx).forEach(t => chrome.tabs.remove(t.id)); })")
        time.sleep(0.3)
        np_.goto(url)
        return np_

    # ---------- V1 goal ideas and the random-text check ----------
    try:
        p = nav(b.ext('session.html')); time.sleep(1.2)
        chips = p.locator('#templates button').count()
        filled = p.input_value('#goal')
        record('V1', 'Goal page shows ready-made goal ideas and fills in the first one', chips >= 5 and '___' in filled, f'{chips} ideas, goal box: {filled[:60]!r}')
        p.click('#startBtn'); time.sleep(0.6)
        record('V1', 'Starting with the ___ blanks still empty is refused', 'blank' in p.inner_text('#startMsg').lower(), p.inner_text('#startMsg')[:80])
        p.fill('#goal', 'asdf jkl qwerty sdfgh'); p.click('#startBtn'); time.sleep(0.6)
        record('V1', 'Random letters are refused', not storage().get('session', {}).get('active') and p.inner_text('#startMsg') != '', p.inner_text('#startMsg')[:80])
        p.select_option('#subject', 'Science'); time.sleep(0.6)
        p.locator('#templates button').first.click(); time.sleep(0.2)
        goal = p.input_value('#goal').replace('___', '6', 1).replace('___', 'light', 1).replace('___', '10')
        p.fill('#goal', goal)
        p.select_option('#minutes', '20')
        p.click('#startBtn')
        started = wait(lambda: storage()['session']['active'], 6)
        sm = next((m for m in TG.messages() if 'started studying' in m.get('text', '')), None)
        record('V1', 'A filled-in idea starts the session; parent sees it came from the list and that 1+ goals were refused',
               bool(started) and sm and 'goal list' in sm['text'] and 'refused' in sm['text'], (sm['text'].replace('\n', ' | ')[:160] if sm else None))
    except Exception:
        record('V1', 'templates', False, traceback.format_exc(limit=1))

    # ---------- V2 real study time ----------
    try:
        p = nav('https://www.khanacademy.org/science'); time.sleep(12)
        a = storage().get('activity', {})
        record('V2', 'Time on a visible study page is counted', a.get('activeMs', 0) >= 5000, f"{a.get('activeMs', 0) / 1000:.0f}s counted")
        p2 = nav('https://www.google.com/'); before = storage()['activity']['activeMs']
        p2.evaluate("() => { Object.defineProperty(document, 'visibilityState', {get: () => 'hidden'}); }")
        time.sleep(11)
        after = storage()['activity']['activeMs']
        record('V2', 'A hidden tab does not count', after - before <= 5000, f'+{(after - before) / 1000:.0f}s while hidden')
    except Exception:
        record('V2', 'active time', False, traceback.format_exc(limit=1))

    # ---------- V3 time changes ----------
    try:
        p = nav(b.ext('popup.html')); time.sleep(1)
        m0 = storage()['session']['minutes']
        p.click('button[data-delta="10"]'); time.sleep(1)
        m1 = storage()['session']['minutes']
        tm = next((m for m in reversed(TG.messages()) if "changed this session's time" in m.get('text', '')), None)
        record('V3', 'He can add 10 minutes from the toolbar popup; parent gets a message with Undo', m1 == m0 + 10 and tm and 'Undo' in json.dumps(tm.get('reply_markup', {})), f'{m0} → {m1} min')
        did = [d for d in storage()['decisions'] if d.get('kind') == 'timechange'][-1]['id']
        TG.tap(did, 'u')
        back = wait(lambda: storage()['session']['minutes'] == m0, 45, 1)
        record('V3', 'Parent taps Undo → the time goes back', bool(back), f"now {storage()['session']['minutes']} min")
        p = nav('https://www.khanacademy.org/math'); time.sleep(2)
        p.locator('text=left').first.click(); time.sleep(0.4)
        btn = p.locator('text=+5 min')
        record('V3', 'The floating timer has time-change buttons too', btn.count() > 0)
    except Exception:
        record('V3', 'time change', False, traceback.format_exc(limit=1))

    # ---------- V4 "Still studying?" ----------
    try:
        # The computer reports "idle"; the page gets no mouse/keyboard input after it loads.
        bg("() => { try { chrome.idle.queryState = async () => 'idle'; } catch (e) {} }")
        p = nav('https://www.khanacademy.org/biology')
        # 15 s of "recently loaded" + 1 min limit (set above) before the question
        asked = wait(lambda: p.locator('text=Still studying?').count() > 0, 110, 2)
        record('V4', 'With no mouse/keyboard for a while, "Still studying?" appears', bool(asked))
        if asked:
            p.locator("text=I'm here").click(); time.sleep(1)
            record('V4', '"I\'m here" closes it and keeps the time', p.locator('text=Still studying?').count() == 0)
    except Exception:
        record('V4', 'presence', False, traceback.format_exc(limit=1))

    # ---------- V5 points sharing status ----------
    try:
        op = nav(b.ext('options.html')); op.fill('#gatePin', '2468'); op.click('#gateBtn'); time.sleep(1.5)
        sync = op.inner_text('#syncState'); ext_id = op.inner_text('#extId')
        record('V5', 'Parent settings show the sharing status (helper not installed here) and the extension ID', 'Not set up' in sync and len(ext_id) == 32, f'{sync[:60]!r} id={ext_id}')
        record('V5', 'Goal ideas can be edited by the parent', len(op.input_value('#goalTemplates').splitlines()) >= 10)
    except Exception:
        record('V5', 'sync status', False, traceback.format_exc(limit=1))

    b.close()

json.dump(results, open('results_15.json', 'w'), indent=1)
print(f"\n{sum(1 for r in results if r[2])}/{len(results)} passed")
