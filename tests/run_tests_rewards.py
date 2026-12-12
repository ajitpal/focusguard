"""StudySentry tests (1.4 features, updated for 1.5): goal timer, points, random rewards, streaks, exam planner, spaced repetition."""
import sys, time, json, os, shutil, traceback
from playwright.sync_api import sync_playwright
from harness import TG, start_tg, Browser

EXT = os.path.join(os.path.dirname(os.path.abspath(__file__)), sys.argv[1] if len(sys.argv) > 1 else 'ext')
PROFILE = '/tmp/fg-profile-rw'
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

def btns(m):
    return [x['text'] for row in m.get('reply_markup', {}).get('inline_keyboard', []) for x in row]

start_tg()
with sync_playwright() as pw:
    b = Browser(pw, EXT, PROFILE)
    time.sleep(1.5)
    bg = b.bg
    bg("""() => handleMessage({type:'saveSettings', pin:'', newPin:'2468', consent:true,
         settings:{childName:'Aarav', tgToken:'TEST', tgChatId:'555', warnSeconds:6, notifyNewLinks:false,
                   rewards:['15 min free time — enjoy!'], moneyPer100: 10, currency: '₹'}}, {})""")

    def nav(url):
        np_ = b.ctx.new_page()
        bg("() => chrome.tabs.query({}).then(ts => { const mx = Math.max(...ts.map(t => t.id)); ts.filter(t => t.id !== mx).forEach(t => chrome.tabs.remove(t.id)); })")
        time.sleep(0.3)
        np_.goto(url)
        return np_
    def U():
        return bg("() => chrome.tabs.query({}).then(ts => { const t = ts.sort((a,b)=>b.id-a.id)[0]; return t ? (t.pendingUrl || t.url) : '' })")
    def storage():
        return b.storage()
    def end_session_soon(ms=1500):
        # 1.5: the session ends when enough real study time is counted, so mark the time as studied
        bg(f"""async () => {{ const {{session, activity}} = await chrome.storage.local.get(['session', 'activity']);
                session.endsAt = Date.now() + {ms}; await chrome.storage.local.set({{session}});
                if (activity && activity.sessionStart === session.startedAt) {{
                  activity.activeMs = session.minutes * 60000; await chrome.storage.local.set({{activity}}); }}
                chrome.alarms.create('sessionEnd', {{when: Date.now() + {ms}}}); }}""")
        wait(lambda: not storage()['session']['active'], 40, 0.5)
    def report(result, note=''):
        p = nav(b.ext('session.html?mode=end')); time.sleep(1)
        p.locator(f'#choices button[data-v="{result}"]').click()
        if note: p.fill('#note', note)
        p.click('#reportBtn')
        return p

    # ---------- T1/T2 timer ----------
    try:
        p = nav(b.ext('session.html'))
        p.fill('#goal', 'Finish Science chapter 5 respiration exercise Q1 to Q8')
        p.select_option('#minutes', '30')
        p.click('#startBtn')
        wait(lambda: U().startswith('https://www.google.com'), 6)
        p = nav('https://www.khanacademy.org/science'); time.sleep(2.5)
        pill = p.locator('text=left').first
        t1 = pill.inner_text() if pill.count() else ''
        time.sleep(2.2)
        t2 = pill.inner_text() if pill.count() else ''
        record('T1', 'A countdown for the goal floats on every web page', '⏱' in t1 and t1 != t2, f'"{t1}" → "{t2}"')
        pill.click(); time.sleep(0.3)
        expanded = p.locator('text=Finish Science chapter 5').count() > 0
        record('T1', 'Clicking the timer shows the goal', expanded)
        badge = bg("() => chrome.action.getBadgeText({})")
        record('T2', 'Toolbar icon shows minutes left', badge in ('30', '29'), f'badge "{badge}"')
    except Exception:
        record('T1', 'timer', False, traceback.format_exc(limit=1))

    # ---------- T4 finished → random reward → parent confirms → free time ----------
    try:
        end_session_soon()
        n0 = len(TG.messages())
        p = report('done', 'All 8 done')
        spun = wait(lambda: '15 min free time' in p.inner_text('#wheelBox'), 8)
        waiting = wait(lambda: 'Waiting for your parent' in p.inner_text('#rewardText'), 8)
        rmsg = wait(lambda: next((m for m in TG.messages()[n0:] if 'FINISHED' in m.get('text', '')), None), 4)
        record('T4', 'He taps Finished → reward wheel spins and lands on a reward', bool(spun))
        record('T4', 'Reward waits for the parent; parent gets "says he FINISHED" with Yes / Not finished buttons',
               bool(waiting and rmsg) and 'Yes, give the reward' in str(btns(rmsg)), (rmsg['text'].replace('\n', ' | ') if rmsg else ''))
        pts_before = storage().get('progress', {}).get('points', 0)
        did = [d for d in storage()['decisions'] if d.get('kind') == 'reward'][-1]['id']
        TG.tap(did, 'r')
        granted = wait(lambda: 'points' in p.inner_text('#pointsText') and 'balance' in p.inner_text('#pointsText'), 10)
        prog = storage()['progress']
        record('T4', 'Parent taps Yes → his screen shows points + reward, points are saved',
               bool(granted) and prog['points'] > pts_before, p.inner_text('#pointsText'))
        free = storage().get('unlockUntil', 0) > time.time() * 1000 and p.locator('#freeBtn').is_visible()
        record('T4', 'Free-time reward unlocks browsing ("Start my free time")', free)
        edited = any('Reward given' in m.get('text', '') for m in TG.messages('editMessageText'))
        record('T4', 'Parent\'s message updated with points + balance in ₹', edited and '₹' in [m['text'] for m in TG.messages('editMessageText') if 'Reward given' in m.get('text','')][-1])
        q = nav('https://poki.com/'); time.sleep(2.5)
        ok_free = q.locator('text=Back to studying').count() == 0 and 'session.html' not in U()
        ftxt = q.locator('text=Free time').first.inner_text() if q.locator('text=Free time').count() else ''
        record('T4', 'During free time any site opens and the timer shows "Free time"', ok_free and 'Free time' in ftxt, ftxt)
        bg("() => chrome.storage.local.set({unlockUntil: Date.now() + 2500})")
        time.sleep(21)  # timer refreshes its state every 20 s
        gated = wait(lambda: 'session.html' in U(), 8)
        record('T4', 'When free time runs out, the page goes back to "set a goal"', bool(gated))
        record('T4', 'Badge earned for first finished goal', any(x['id'] == 'first' for x in storage()['progress']['badges']))
    except Exception:
        record('T4', 'reward flow', False, traceback.format_exc(limit=1))

    # ---------- T5 parent says not finished ----------
    try:
        bg("() => handleMessage({type:'startSession', goal:'Maths chapter 3 exercise 3.2 all questions', subject:'Maths', minutes:20}, {})")
        end_session_soon()
        p = report('done')
        wait(lambda: 'Waiting' in p.inner_text('#rewardText'), 8)
        pts0 = storage()['progress']['points']
        did = [d for d in storage()['decisions'] if d.get('kind') == 'reward'][-1]['id']
        TG.tap(did, 'x')
        shown = wait(lambda: 'Not this time' in p.inner_text('#wheelBox'), 10)
        gained = storage()['progress']['points'] - pts0
        last = storage()['progress']['history'][-1]
        record('T5', 'Parent taps "Not finished yet" → no reward, no points, its minutes don\'t count (1.5)',
               bool(shown) and gained == 0 and last.get('result') == 'rejected' and last.get('minutes') == 0 and storage().get('unlockUntil', 0) < time.time() * 1000,
               f'+{gained} points, history={last.get("result")}/{last.get("minutes")} min')
    except Exception:
        record('T5', 'reject', False, traceback.format_exc(limit=1))

    # ---------- T6 partly ----------
    try:
        bg("() => handleMessage({type:'startSession', goal:'English grammar tenses worksheet page 4', subject:'English', minutes:20}, {})")
        end_session_soon()
        n0 = len(TG.messages())
        p = report('partly', 'Half done')
        txt = wait(lambda: p.inner_text('#pointsText'), 5)
        msg = wait(lambda: next((m for m in TG.messages()[n0:] if 'Partly' in m.get('text', '')), None), 4)
        record('T6', '"Partly" → points straight away (no reward), parent gets the report with points', bool(txt) and bool(msg) and not btns(msg), (txt or '') + ' | ' + (msg['text'].splitlines()[-1] if msg else ''))
    except Exception:
        record('T6', 'partly', False, traceback.format_exc(limit=1))

    # ---------- T7 random rewards ----------
    try:
        bg("""() => handleMessage({type:'saveSettings', pin:'2468', settings:{rewardNeedsApproval:false,
              rewards:['10 min free time', 'Go outside and play for 20 minutes', 'Bonus +25 points', 'Ask for your favourite snack']}}, {})""")
        got = []
        for i in range(8):
            r = bg("""async () => { await handleMessage({type:'startSession', goal:'Quick practice set number ' + Math.random(), subject:'Maths', minutes:20}, {});
                     await handleMessage({type:'endEarly'}, {});
                     const r = await handleMessage({type:'selfReport', result:'done'}, {});
                     await chrome.storage.local.set({unlockUntil: 0});
                     return r.info.reward.text; }""")
            got.append(r)
        repeats = sum(1 for a, c in zip(got, got[1:]) if a == c)
        record('T7', 'Rewards are random and never the same twice in a row', len(set(got)) >= 3 and repeats == 0, ' → '.join(x.split(' ')[0] + '…' for x in got))
    except Exception:
        record('T7', 'random', False, traceback.format_exc(limit=1))

    # ---------- T8 streak ----------
    try:
        bg("""async () => { const {progress} = await chrome.storage.local.get('progress');
               const d = new Date(Date.now() - 86400000); const y = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
               progress.streak = {count: 4, lastDay: y}; await chrome.storage.local.set({progress}); }""")
        r = bg("""async () => { await handleMessage({type:'startSession', goal:'Hindi poem summary and questions', subject:'Hindi', minutes:20}, {});
                 await handleMessage({type:'endEarly'}, {}); return handleMessage({type:'selfReport', result:'done'}, {}); }""")
        st = storage()['progress']['streak']
        parts = [p for p in r['info']['parts'] if 'streak' in p[0]]
        record('T8', 'Studying on consecutive days grows the streak and adds a streak bonus', st['count'] == 5 and parts, f"streak {st['count']}, bonus {parts}")
    except Exception:
        record('T8', 'streak', False, traceback.format_exc(limit=1))

    # ---------- T3 big goal → split ----------
    try:
        bg("() => handleMessage({type:'saveSettings', pin:'2468', settings:{rewardNeedsApproval:true}}, {})")
        bg("() => chrome.storage.local.set({unlockUntil: 0})")
        p = nav(b.ext('session.html'))
        p.fill('#goal', 'Revise the full chapter 6 life processes for the test')
        p.click('#startBtn'); time.sleep(0.5)
        sug = p.locator('#suggest').is_visible()
        record('T3', 'Big goal ("full chapter…") → suggests splitting into 2 sessions + review', sug, p.inner_text('#suggestText')[:90] + '…' if sug else '')
        p.click('#splitBtn')
        started = wait(lambda: storage()['session']['active'] and storage()['session']['goal'].startswith('Part 1/2'), 5)
        plan = storage()['plan']
        p2 = [i for i in plan['items'] if i['title'].startswith('Part 2/2') and 'life processes' in i['title']]
        record('T3', 'Part 1 starts now and Part 2 is added to today\'s plan', bool(started) and len(p2) == 1, storage()['session']['goal'][:60])
        p = nav(b.ext('session.html?mode=end'))  # small goal stays unsplit
        bg("() => handleMessage({type:'endEarly'}, {})")
        p = nav(b.ext('session.html'))
        p.fill('#goal', 'Learn 10 new English words with meanings')
        p.click('#startBtn'); time.sleep(1)
        record('T3', 'A normal-size goal starts without the suggestion', not p.locator('#suggest').is_visible() and storage()['session']['active'])
        bg("() => handleMessage({type:'endEarly'}, {})")
    except Exception:
        record('T3', 'split', False, traceback.format_exc(limit=1))

    # ---------- T9/T10 exam planner + spaced repetition ----------
    try:
        p = nav(b.ext('planner.html')); time.sleep(0.8)
        p.fill('#examName', 'Science mid-term')
        p.select_option('#examSubject', 'Science')
        names = p.locator('.tname'); sizes = p.locator('.tsize')
        for i, (n, s) in enumerate([('Photosynthesis', 'large'), ('Respiration', 'medium'), ('Cell structure', 'small')]):
            names.nth(i).fill(n); sizes.nth(i).select_option(s)
        p.click('#previewBtn'); time.sleep(0.8)
        prev = p.inner_text('#preview')
        record('T9', 'Planner preview splits topics by size (Large = 3 parts, Medium = 2, Small = 1)',
               'Part 3/3' in prev and 'Respiration — Part 2/2' in prev and 'Learn Cell structure' in prev and 'Final revision' in prev, prev.splitlines()[0][:110])
        n0 = len(TG.messages())
        p.click('#createBtn'); time.sleep(1)
        pm = next((m for m in TG.messages()[n0:] if 'study plan' in m.get('text', '')), None)
        record('T9', 'Creating the plan tells the parent on Telegram', bool(pm), pm['text'].splitlines()[0] if pm else '')
        p = nav(b.ext('session.html')); time.sleep(1)
        rows = p.locator('#planList .planrow')
        listed = p.inner_text('#planList')
        record('T9', 'Goal page shows "Today\'s plan" with Start buttons', rows.count() >= 2 and 'Photosynthesis — Part 1/3' in listed, f'{rows.count()} items today')
        n0 = len(TG.messages())
        p.locator('#planList .planrow', has_text='Photosynthesis — Part 1/3').locator('text=Start').click()
        wait(lambda: storage()['session']['active'], 5)
        sm = next((m for m in TG.messages()[n0:] if 'started studying' in m.get('text', '')), None)
        record('T9', 'Starting a plan item uses it as the goal; parent sees it\'s from the plan',
               storage()['session']['goal'].startswith('Photosynthesis — Part 1/3') and sm and 'From his study plan' in sm['text'],
               f"goal={storage()['session']['goal'][:40]!r} msg={(sm['text'].replace(chr(10),' | ') if sm else None)!r}")
        # finish Part 1..3 of Photosynthesis (parent approves each) → Review #1 tomorrow
        bg("() => handleMessage({type:'saveSettings', pin:'2468', settings:{rewardNeedsApproval:false}}, {})")
        bg("() => handleMessage({type:'endEarly'}, {})")
        bg("() => handleMessage({type:'selfReport', result:'done'}, {})")
        for part in ('Part 2/3', 'Part 3/3'):
            bg(f"""async () => {{ const {{plan}} = await chrome.storage.local.get('plan');
                    const it = plan.items.find(i => i.title.includes('Photosynthesis — {part}'));
                    await handleMessage({{type:'startSession', goal: it.title, subject:'Science', minutes:45, planItemId: it.id}}, {{}});
                    await handleMessage({{type:'endEarly'}}, {{}}); await handleMessage({{type:'selfReport', result:'done'}}, {{}});
                    await chrome.storage.local.set({{unlockUntil: 0}}); }}""")
        plan = storage()['plan']
        rv = [i for i in plan['items'] if i['kind'] == 'review' and i['topic'] == 'Photosynthesis']
        from datetime import date, timedelta
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        record('T10', 'After the last part of a topic, Review #1 is scheduled for tomorrow', len(rv) == 1 and rv[0]['due'] == tomorrow, (rv[0]['due'] + ' · ' + rv[0]['title'][:60]) if rv else '')
        # pretend it's tomorrow: make the review due today, do it → Review #2 three days later
        bg("""async () => { const {plan} = await chrome.storage.local.get('plan');
               const it = plan.items.find(i => i.kind === 'review' && i.topic === 'Photosynthesis');
               const t = new Date(); it.due = t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');
               await chrome.storage.local.set({plan}); }""")
        p = nav(b.ext('session.html')); time.sleep(1)
        has_review = 'Review #1' in p.inner_text('#planList')
        p.locator('#planList .planrow', has_text='Review #1').locator('text=Start').click()
        wait(lambda: storage()['session']['active'], 5)
        bg("() => handleMessage({type:'endEarly'}, {})")
        r = bg("() => handleMessage({type:'selfReport', result:'done'}, {})")
        plan = storage()['plan']
        rv2 = [i for i in plan['items'] if i['kind'] == 'review' and i['topic'] == 'Photosynthesis' and i.get('review') == 2]
        in3 = (date.today() + timedelta(days=3)).isoformat()
        record('T10', 'Due reviews show first on the goal page; doing Review #1 schedules Review #2 three days later (spaced repetition)',
               has_review and len(rv2) == 1 and rv2[0]['due'] == in3, rv2[0]['due'] if rv2 else '')
        record('T10', 'A spaced review earns extra points and a badge',
               any('spaced review' in x[0] for x in r['info']['parts']) and any(b_['id'] == 'review' for b_ in storage()['progress']['badges']))
        bg("() => chrome.storage.local.set({unlockUntil: 0})")
    except Exception:
        record('T9', 'planner', False, traceback.format_exc(limit=1))

    # ---------- T11 progress page, T12 redeem ----------
    try:
        p = nav(b.ext('progress.html')); time.sleep(1)
        pts = p.inner_text('#points'); money = p.inner_text('#money')
        hist_rows = p.locator('#hist tr').count()
        record('T11', 'Progress page shows points (₹ value), streak, level bar, badges and history',
               int(pts) > 0 and '₹' in money and hist_rows >= 5 and p.locator('#badges .badge').count() >= 2, f'{pts} points{money}, {hist_rows} history rows, {p.locator("#badges .badge").count()} badges')
        before = storage()['progress']['points']
        op = nav(b.ext('options.html')); op.fill('#gatePin', '2468'); op.click('#gateBtn'); time.sleep(1.5)
        bal = op.inner_text('#balanceText')
        op.fill('#redeemPts', '100'); op.click('#redeemBtn'); time.sleep(1)
        after = storage()['progress']['points']
        rm = any('redeemed 100' in m.get('text', '') for m in TG.messages())
        record('T12', 'Parent redeems 100 points in settings → balance drops, Telegram confirms', before - after == 100 and rm, bal)
        p = nav(b.ext('session.html')); time.sleep(1)
        chips = p.inner_text('#chips')
        record('T12', 'Goal page shows points, ₹ value, level and streak', '⭐' in chips and '₹' in chips and 'Level' in chips and 'streak' in chips, chips.replace('\n', ' | '))
    except Exception:
        record('T11', 'progress', False, traceback.format_exc(limit=1))

    b.close()

json.dump(results, open('results_rewards.json', 'w'), indent=1)
print(f"\n{sum(1 for r in results if r[2])}/{len(results)} passed")
