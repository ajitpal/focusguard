import sys, time, json, os, shutil, traceback
from playwright.sync_api import sync_playwright
from harness import TG, start_tg, Browser

EXT = os.path.join(os.path.dirname(os.path.abspath(__file__)), sys.argv[1] if len(sys.argv) > 1 else 'ext')
PROFILE = '/tmp/fg-profile'
shutil.rmtree(PROFILE, ignore_errors=True)
results = []

def record(sid, name, ok, detail=''):
    results.append((sid, name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL' if ok is False else 'GAP '}] {sid} {name} {('— ' + detail) if detail else ''}", flush=True)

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

def overlay(p):
    try:
        return p.locator('text=Back to studying').count() > 0
    except Exception:
        return False

def quick_check(p):
    try:
        return p.locator('text=Quick check').count() > 0
    except Exception:
        return False

def _btns(m):
    return [x['text'] for row in m.get('reply_markup', {}).get('inline_keyboard', []) for x in row]

def tg_decisions():
    # requests = messages with Allow buttons
    return [m for m in TG.messages() if any('Allow' in x for x in _btns(m))]

def tg_notices():
    return [m for m in TG.messages() if _btns(m) and not any('Allow' in x for x in _btns(m))]

def did_for(b, key):
    return [d for d in b.storage()['decisions'] if d['key'] == key][-1]['id']

def last_decision_id(b):
    return [d for d in b.storage()['decisions'] if d.get('kind') == 'request'][-1]['id']

start_tg()
with sync_playwright() as pw:
    b = Browser(pw, EXT, PROFILE)
    time.sleep(1.5)
    # C1 — before the parent agrees to the data notice, StudySentry does nothing
    try:
        _p = b.ctx.new_page(); _p.goto('https://poki.com/'); time.sleep(2.5)
        _tabs = b.bg("() => chrome.tabs.query({}).then(t => t.map(x => x.pendingUrl || x.url))")
        record('C1', 'Before a parent agrees to the data notice, nothing is blocked, redirected or sent',
               not any('session.html' in u or 'blocked.html' in u for u in _tabs) and not TG.sent and _p.locator('text=Back to studying').count() == 0)
        _p.close()
    except Exception as e:
        record('C1', 'no consent', False, str(e))
    b.bg("""() => handleMessage({type:'saveSettings', pin:'', newPin:'2468', consent:true,
             settings:{childName:'Aarav', tgToken:'TEST', tgChatId:'555', warnSeconds:6}}, {})""")
    for pg in b.ctx.pages:
        if 'options.html' in pg.url: pg.close()
    p = b.ctx.pages[0] if b.ctx.pages else b.ctx.new_page()
    def nav(url):
        np_ = b.ctx.new_page()
        b.bg("() => chrome.tabs.query({}).then(ts => { const mx = Math.max(...ts.map(t => t.id)); ts.filter(t => t.id !== mx).forEach(t => chrome.tabs.remove(t.id)); })")
        time.sleep(0.3)
        np_.goto(url)
        return np_
    def U():
        return b.bg("() => chrome.tabs.query({}).then(ts => { const t = ts.sort((a,b)=>b.id-a.id)[0]; return t ? (t.pendingUrl || t.url) : '' })")

    # S1 — no browsing without a goal
    try:
        p = nav('https://www.google.com/')
        ok = wait(lambda: 'session.html' in U(), 6)
        record('S1', 'Opening any site before setting a goal → goal page', bool(ok), U().split('/')[-1][:40])
    except Exception as e:
        record('S1', 'goal gate', False, str(e))

    # S2 — weak goal rejected, real goal accepted
    try:
        p = nav(b.ext('session.html?return=' + 'https%3A%2F%2Fwww.google.com%2F'))
        p.fill('#goal', 'study')
        p.click('#startBtn')
        weak = 'clear goal' in p.inner_text('#startMsg')
        p.fill('#goal', 'Finish Science chapter 4 photosynthesis exercise Q1 to Q10')
        p.select_option('#subject', 'Science')
        p.select_option('#minutes', '30')
        p.click('#startBtn')
        back = wait(lambda: U().startswith('https://www.google.com'), 6)
        started = wait(lambda: any('started studying' in m['text'] for m in TG.messages()), 4)
        record('S2', 'Vague goal "study" is rejected', weak)
        record('S2', 'Real goal starts session, returns to page, parent gets "started" message', bool(back and started))
    except Exception as e:
        record('S2', 'start session', False, str(e))

    # S3 — study sites work normally
    try:
        before = len(tg_decisions())
        bad = []
        for url in ['https://www.khanacademy.org/science', 'https://en.wikipedia.org/wiki/Photosynthesis',
                    'https://www.youtube.com/watch?v=sci', 'https://classroom.google.com/']:
            p = nav(url); time.sleep(2.5)
            if overlay(p) or quick_check(p): bad.append(url)
        playing = not p.evaluate("document.getElementById('media') ? document.getElementById('media').paused : true") if False else None
        record('S3', 'Study sites (Khan, Wikipedia, on-topic YouTube video, Classroom) open with no interruption',
               not bad and len(tg_decisions()) == before, ', '.join(bad))
    except Exception as e:
        record('S3', 'study sites', False, str(e))

    # S4 — Shorts: warning, media paused, instant Telegram with buttons, then blocked
    try:
        p = nav('https://www.youtube.com/watch?v=sci'); time.sleep(1.5)
        playing_before = not p.evaluate("document.getElementById('media').paused")
        n0 = len(tg_decisions())
        t0 = time.time()
        p = nav('https://www.youtube.com/shorts/abc')
        shown = wait(lambda: overlay(p), 4)
        t_overlay = time.time() - t0
        msg = wait(lambda: len(tg_decisions()) > n0 and tg_decisions()[-1], 4)
        t_msg = time.time() - t0
        paused = p.evaluate("document.getElementById('media').paused")
        record('S4', 'Opening a Short shows the full-screen goal reminder', bool(shown), f'{t_overlay:.1f}s')
        record('S4', 'Video behind the warning is paused', paused and playing_before, f'playing on study video before: {playing_before}')
        record('S4', 'Parent gets Telegram at warning time with Allow/Block buttons', bool(msg) and 'YouTube Short' in msg['text'],
               f'{t_msg:.1f}s after opening: "{msg["text"].splitlines()[0] if msg else ""}"')

        # S7 — can't skip with keyboard
        p.keyboard.press('ArrowDown'); p.keyboard.press('j')
        keys = p.evaluate('window.__keys')
        record('S7', 'Arrow keys / shortcuts can\'t scroll to next Short behind the warning', keys == [], f'page received {keys}')

        # S8 — removing the overlay with a page script
        p.evaluate("[...document.querySelectorAll('div')].filter(d => d.shadowRoot).forEach(d => d.remove())")
        time.sleep(1.0)
        record('S8', 'If the warning is removed from the page, it comes back', overlay(p))

        blocked = wait(lambda: 'blocked.html' in U(), 9)
        edited = wait(lambda: any('No answer' in m.get('text', '') for m in TG.messages('editMessageText')), 4)
        record('S4', 'Ignoring the warning → page blocked when countdown ends', bool(blocked))
        record('S4', 'Parent\'s message updated "No answer → blocked, you can still Allow"', bool(edited))

        # S5 — parent taps Allow afterwards → page reopens
        TG.tap(did_for(b, 'youtube.com/shorts/abc'), 'a')
        reopened = wait(lambda: '/shorts/abc' in U() and 'blocked' not in U(), 10)
        time.sleep(2)
        record('S5', 'Parent taps Allow later → blocked page reopens the Short by itself', bool(reopened) and not overlay(p))
        p = nav('https://www.youtube.com/watch?v=sci'); time.sleep(1.5)
        p.goto('https://www.youtube.com/shorts/xyz')
        record('S5', 'Allow is for that one Short only — the next Short is warned again', bool(wait(lambda: overlay(p), 4)))

        # S9 — going back voluntarily
        p.locator('text=Back to studying').click()
        went = wait(lambda: 'v=sci' in U(), 4)
        time.sleep(0.5)
        ev = [e['type'] for e in b.storage()['session']['events']]
        record('S9', '"Back to studying" goes back and is logged (not reported as bad)', bool(went) and 'wentBack' in ev)
    except Exception as e:
        record('S4', 'shorts flow', False, traceback.format_exc(limit=1))

    # S14 + S6 — Shorts/Playables hidden on home; Playables via in-page navigation; parent Block
    try:
        p = nav('https://www.youtube.com/'); time.sleep(1.5)
        hidden = p.evaluate("""['shelf','playguide','shortitem'].map(id => getComputedStyle(document.getElementById(id)).display)""")
        record('S14', 'Shorts shelf, Shorts items and Playables menu hidden on YouTube home', all(h == 'none' for h in hidden), str(hidden))
        n0 = len(tg_decisions())
        p.evaluate("history.pushState({}, '', '/playables/UgkxGame1')")
        shown = wait(lambda: overlay(p), 4)
        msg = wait(lambda: len(tg_decisions()) > n0 and tg_decisions()[-1], 4)
        record('S6', 'Playables opened inside YouTube (no page reload) → warning', bool(shown))
        record('S6', 'Parent message names it "YouTube Playables game"', bool(msg) and 'Playables' in msg['text'])
        TG.tap(did_for(b, 'youtube.com/playables/UgkxGame1'), 'b')
        blk = wait(lambda: 'blocked.html' in U() and 'parent' in U(), 8)
        answered = any(x.get('callback_query_id') for x in TG.messages('answerCallbackQuery'))
        record('S6', 'Parent taps Block during the warning → blocked immediately (before countdown)', bool(blk))
        record('S6', 'Parent\'s tap is confirmed in Telegram', answered)
    except Exception as e:
        record('S6', 'playables flow', False, traceback.format_exc(limit=1))

    # S10 — "I need this for study" with reason
    try:
        p = nav('https://www.instagram.com/')
        wait(lambda: overlay(p), 4)
        p.locator('text=I need this for study').click()
        p.fill('textarea', 'abc'); p.locator("text=Continue — it's for study").click()
        still = overlay(p)
        n0 = len(TG.messages())
        p.fill('textarea', 'Need the class group post with homework photo')
        p.locator("text=Continue — it's for study").click()
        gone = wait(lambda: not overlay(p), 3)
        note = wait(lambda: any('homework photo' in m.get('text', '') for m in TG.messages()[n0:]), 4)
        time.sleep(7)
        record('S10', 'Too-short reason ("abc") is not accepted', still)
        record('S10', 'Real reason opens the page and parent gets the reason with buttons', bool(gone and note) and 'blocked' not in U())
        did = [d for d in b.storage()['decisions'] if d['key'] == 'instagram.com'][-1]['id']
        TG.tap(did, 'b')
        record('S10', 'Parent disagrees and taps Block → page closes on his screen', bool(wait(lambda: 'blocked.html' in U(), 8)))
    except Exception as e:
        record('S10', 'reason flow', False, traceback.format_exc(limit=1))

    # S11 — off-goal YouTube videos
    try:
        p = nav('https://www.youtube.com/watch?v=sci'); time.sleep(1.5)
        p.goto('https://www.youtube.com/watch?v=fun')
        asked = wait(lambda: quick_check(p), 6)
        record('S11', 'Off-goal video ("Funny cats…") → "Is this video for your goal?"', bool(asked))
        p.locator('text=No, take me back').click()
        record('S11', '"No, take me back" returns to the study video', bool(wait(lambda: 'v=sci' in U(), 4)))
        n0 = len(tg_decisions())
        p = nav('https://www.youtube.com/watch?v=fun2')
        wait(lambda: quick_check(p), 6)
        p.locator("text=Yes, it's for study").click()
        msg = wait(lambda: len(tg_decisions()) > n0 and tg_decisions()[-1], 4)
        record('S11', 'He says "Yes" → parent gets the video title with Allow/Block', bool(msg) and 'Minecraft' in msg['text'])
        TG.tap(did_for(b, 'yt:fun2'), 'b')
        record('S11', 'Parent taps Block → video closes', bool(wait(lambda: 'blocked.html' in U(), 8)))
        p = nav('https://www.youtube.com/watch?v=fun2')
        record('S11', 'Same blocked video can\'t be reopened this session', bool(wait(lambda: 'blocked.html' in U(), 4)))
    except Exception as e:
        record('S11', 'video check', False, traceback.format_exc(limit=1))

    # S20 — no spam for repeat visits
    try:
        n0 = len([m for m in tg_decisions() if 'poki.com' in m['text']])
        for _ in range(3):
            p = nav('https://www.google.com/'); time.sleep(1)
            p.goto('https://poki.com/'); wait(lambda: overlay(p), 4)
        n1 = len([m for m in tg_decisions() if 'poki.com' in m['text']])
        record('S20', 'Visiting the same game site 3 times sends only one decision message', n1 - n0 == 1, f'{n1 - n0} messages')
        p.locator('text=Back to studying').click(); time.sleep(1)
    except Exception as e:
        record('S20', 'dedupe', False, str(e))

    # S12 / S13 / S19 / S21 — ways around it
    try:
        p = nav('https://www.youtube.com/embed/abcDEF12345')
        moved = wait(lambda: 'watch?v=abcDEF12345' in U(), 5)
        p = b.ctx.pages[-1]
        asked = wait(lambda: any(quick_check(x) for x in b.ctx.pages), 8)
        record('S12', 'A Short opened through the embed player is turned into a normal video and checked',
               bool(moved), 'moved to watch page' + (' + "Is this for your goal?" asked' if asked else ''))
        p = nav('https://www.youtube-nocookie.com/embed/abc'); time.sleep(2.5)
        record('S12', 'Video via youtube-nocookie.com', overlay(p), 'warned' if overlay(p) else 'NOT caught')
        p = nav('https://www.google.com/search?q=snake+game'); time.sleep(2.5)
        record('S13', 'Google built-in game (search "snake game") → warning', overlay(p))
        p = nav('https://www.youtube.com/results?search_query=minecraft+funny'); time.sleep(2.5)
        record('S13', 'YouTube search "minecraft funny" → warning', overlay(p))
        p = nav('https://www.google.com/search?q=photosynthesis+diagram+class+10'); time.sleep(2.5)
        p2 = nav('https://www.youtube.com/results?search_query=light+reaction+explained'); time.sleep(2.5)
        record('S21', 'Normal study searches ("photosynthesis diagram", "light reaction explained") are NOT interrupted',
               not overlay(p) and not overlay(p2))
        opened, waiting = 0, 0
        for i, site in enumerate(['https://www.reddit.com/', 'https://discord.com/', 'https://www.netflix.com/', 'https://www.roblox.com/']):
            p = nav(site); wait(lambda: overlay(p), 4)
            p.locator('text=I need this for study').click()
            p.fill('textarea', 'for my school project research')
            p.locator("text=Continue — it's for study").click()
            if wait(lambda: not overlay(p), 2.5): opened += 1
            elif p.locator('text=waiting for their answer').count(): waiting += 1
        record('S19', 'Same excuse for 4 non-study sites: only his remaining self-unlock opens, the rest wait for the parent',
               opened == 1 and waiting == 3, f'{opened} opened, {waiting} waiting for parent (1 of his 2 self-unlocks was already used on Instagram earlier)')
        asked_msg = wait(lambda: any('self-unlocks' in m['text'] for m in tg_decisions()), 3)
        did = [d for d in b.storage()['decisions'] if d['key'] == 'roblox.com'][-1]['id']
        TG.tap(did, 'a')
        record('S19', 'Parent gets "asking to open" and taps Allow → page opens on his screen', bool(asked_msg) and bool(wait(lambda: not overlay(p), 8)))
    except Exception as e:
        record('S12', 'loopholes', False, traceback.format_exc(limit=1))

    # S17 — parent unlock
    try:
        p = nav(b.ext('session.html'))
        p.locator('text=Parent: unlock free browsing').click()
        p.fill('#pin', '1111'); p.click('#unlockBtn')
        wrong = 'Wrong' in p.inner_text('#unlockMsg')
        p.fill('#pin', '2468'); p.click('#unlockBtn'); time.sleep(0.8)
        p = nav('https://www.twitch.tv/'); time.sleep(2.5)
        record('S17', 'Wrong PIN is refused; correct PIN gives free browsing (no warnings)', wrong and not overlay(p))
        b.bg("() => chrome.storage.local.set({unlockUntil: 0})")
    except Exception as e:
        record('S17', 'unlock', False, str(e))

    # S15 / S16 — session end
    try:
        # 1.5: the session ends when enough real study time is counted
        b.bg("""async () => { const {session, activity} = await chrome.storage.local.get(['session', 'activity']);
                 session.endsAt = Date.now() + 2000; await chrome.storage.local.set({session});
                 if (activity && activity.sessionStart === session.startedAt) {
                   activity.activeMs = session.minutes * 60000; await chrome.storage.local.set({activity}); }
                 chrome.alarms.create('sessionEnd', {when: Date.now() + 2000}); }""")
        summary = wait(lambda: next((m['text'] for m in TG.messages() if 'Session time over' in m['text']), None), 40, 0.5)
        record('S15', 'When time is up, parent gets a summary', bool(summary))
        if summary:
            print('\n--- summary message ---\n' + summary + '\n-----------------------')
        endtab = wait(lambda: any('mode=end' in u for u in b.bg("() => chrome.tabs.query({}).then(t => t.map(x => x.pendingUrl || x.url))")), 8)
        record('S15', 'End page opens asking "Did you finish?"', bool(endtab))
        endp = nav(b.ext('session.html?mode=end')); time.sleep(1)
        endp.locator('text=🟡 Partly').click(); endp.fill('#note', 'Q7 was hard'); endp.click('#reportBtn')
        record('S16', 'His own report reaches the parent', bool(wait(lambda: any('Partly' in m['text'] for m in TG.messages()), 4)))
        p = nav('https://www.youtube.com/watch?v=sci')
        record('S15', 'After time is up, browsing needs a new goal', bool(wait(lambda: 'session.html' in U(), 5)))
    except Exception as e:
        record('S15', 'session end', False, traceback.format_exc(limit=1))

    # S18 — new browser window without a session → goal page
    try:
        p = nav('about:blank'); time.sleep(0.5)
        before = b.bg("() => chrome.tabs.query({}).then(t => t.map(x => x.pendingUrl || x.url))")
        assert not any('session.html' in u for u in before), before
        b.bg("() => chrome.windows.create({url: 'about:blank'})")
        got = wait(lambda: sum('session.html' in u for u in b.bg("() => chrome.tabs.query({}).then(t => t.map(x => x.pendingUrl || x.url))")) >= 1, 6)
        record('S18', 'Opening a new browser window asks for the goal first', bool(got))
    except Exception as e:
        record('S18', 'new window', False, str(e))

    # ================= v1.3: every new link reported, lasting blocks, approvals =================
    def start_session():
        b.bg("""() => handleMessage({type:'startSession', goal:'Science chapter 5 respiration notes', subject:'Science', minutes:45}, {})""")
        time.sleep(0.5)
    try:
        start_session()
        n0 = len(tg_notices())
        p = nav('https://www.khanacademy.org/science/respiration'); time.sleep(2.5)
        msg = wait(lambda: next((m for m in tg_notices()[n0:] if 'opened khanacademy.org' in m['text']), None), 4)
        record('N1', 'Opening a study site → parent message "opened khanacademy.org" with a Block button', bool(msg),
               (msg['text'].replace('\n', ' | ') + '  ' + str(_btns(msg))) if msg else '')
        p.goto('https://www.khanacademy.org/science/other'); time.sleep(2)
        again = len([m for m in tg_notices()[n0:] if 'opened khanacademy.org' in m['text']])
        record('N1', 'Other pages on the same site don\'t send more messages', again == 1, f'{again} message(s)')
        p = nav('https://www.google.com/search?q=respiration+diagram'); time.sleep(2.5)
        record('N2', 'A search → "searched: respiration diagram" message', bool(wait(lambda: any('searched: "respiration diagram"' in m['text'] for m in tg_notices()), 4)))
        p = nav('https://www.youtube.com/watch?v=sci'); time.sleep(3)
        vmsg = wait(lambda: next((m for m in tg_notices() if 'is watching' in m['text'] and 'Photosynthesis' in m['text']), None), 6)
        record('N3', 'Opening a video → message with the video title and a "Block this video" button', bool(vmsg) and 'Block this video' in str(_btns(vmsg)),
               vmsg['text'].splitlines()[0] if vmsg else '')

        # N4 — parent blocks a video from the notice → closes now, and stays blocked
        TG.tap(did_for(b, 'yt:sci'), 'b')
        closed = wait(lambda: 'blocked.html' in U(), 8)
        record('N4', 'Parent taps "Block this video" → the video closes on his screen', bool(closed))
        p = nav('https://www.youtube.com/watch?v=sci')
        record('N4', 'He tries to reopen the blocked video → blocked page', bool(wait(lambda: 'blocked.html' in U(), 4)))

        # N5 — blocked in an earlier session stays blocked; he asks for approval; parent allows
        p = nav('https://www.youtube.com/watch?v=fun2')   # blocked in the first session
        lasting = wait(lambda: 'blocked.html' in U() and 'parent' in U(), 4)
        record('N5', 'Video the parent blocked in an EARLIER session is still blocked today', bool(lasting))
        bp = nav(U()); time.sleep(1)
        has_ask = bp.locator('#askBox').is_visible()
        bp.fill('#reason', 'Teacher asked us to watch it for a project'); bp.click('#askBtn')
        req = wait(lambda: next((m for m in TG.messages() if 'asks to open' in m.get('text', '') or 'Teacher asked' in m.get('text', '')), None), 4)
        btns = _btns(req) if req else []
        record('N5', 'Blocked page has "Ask for approval"; request reaches parent with Allow now / Always allow / Block',
               has_ask and 'Allow now' in str(btns) and 'Always allow' in str(btns), str(btns))
        TG.tap(did_for(b, 'yt:fun2'), 'a')
        record('N5', 'Parent taps "Allow now" → video opens on his screen by itself', bool(wait(lambda: 'watch?v=fun2' in U() and 'blocked' not in U(), 10)))

        # N6 — he asks, parent says no
        p = nav('https://www.youtube.com/watch?v=sci')
        wait(lambda: 'blocked.html' in U(), 4)
        bp = nav(U()); time.sleep(1)
        bp.fill('#reason', 'I really need this one please'); bp.click('#askBtn'); time.sleep(1)
        TG.tap(did_for(b, 'yt:sci'), 'b')
        record('N6', 'He asks again, parent taps Block → he sees "Your parent said no"', bool(wait(lambda: 'said no' in bp.inner_text('#status'), 10)))

        st_ = b.storage()
        # N7 — unblock from Parent settings
        op = nav(b.ext('options.html')); op.fill('#gatePin', '2468'); op.click('#gateBtn'); time.sleep(1.5)
        listed = 'Photosynthesis' in op.inner_text('#blockedList')
        op.locator('#blockedList >> text=Unblock').first.click(); time.sleep(1)
        record('N7', 'Blocked links are listed in Parent settings', listed, op.inner_text('#blockedList').replace('\n', ' | ')[:160])
        p = nav('https://www.youtube.com/watch?v=sci'); time.sleep(2.5)
        record('N7', 'After "Unblock" in settings, the video opens again', 'blocked' not in U())

        # N8 — strict mode: every new video waits for approval
        b.bg("() => handleMessage({type:'saveSettings', pin:'2468', settings:{videoApproval:'approve'}}, {})")
        n0 = len(tg_decisions())
        p = nav('https://www.youtube.com/watch?v=fun3')
        held = wait(lambda: p.locator("text=needs your parent's approval").count() > 0, 5)
        record('N8', 'Strict mode: a new video is held with "needs your parent\'s approval"', bool(held))
        titled = wait(lambda: any('GTA 6 trailer' in m.get('text', '') for m in TG.messages('editMessageText')), 6)
        record('N8', 'Parent\'s approval request shows the video title', bool(titled))
        TG.tap(did_for(b, 'yt:fun3'), 'A')
        record('N8', 'Parent taps "Always allow" → video starts', bool(wait(lambda: p.locator("text=needs your parent's approval").count() == 0, 8)))
        p = nav('https://www.youtube.com/watch?v=fun')
        record('N8', 'A different new video is held again', bool(wait(lambda: p.locator("text=needs your parent's approval").count() > 0, 5)))
        blk = wait(lambda: 'blocked.html' in U(), 10)
        bp = nav(U()) if blk else None; time.sleep(1)
        TG.tap(did_for(b, 'yt:fun'), 'a')
        record('N8', 'Nobody answers → closes after countdown; parent allows later → it opens by itself',
               bool(blk) and bool(wait(lambda: 'watch?v=fun' in U() and 'blocked' not in U(), 10)))
        b.bg("() => handleMessage({type:'endEarly'}, {})")
        start_session()
        p = nav('https://www.youtube.com/watch?v=fun3'); time.sleep(3)
        record('N8', '"Always allow" lasts: next session the video plays without asking',
               p.locator("text=needs your parent's approval").count() == 0 and 'blocked' not in U())
        b.bg("() => handleMessage({type:'saveSettings', pin:'2468', settings:{videoApproval:'notify'}}, {})")
    except Exception as e:
        record('N', 'v1.3 flows', False, traceback.format_exc(limit=2))

    b.close()

json.dump(results, open('results.json', 'w'), indent=1)
print(f"\n{sum(1 for r in results if r[2])}/{len(results)} passed")
