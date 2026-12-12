const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));

let selected = null;
let progressData = null;
let splitDecided = false;
let rejectedGoals = 0;
let usedTemplate = '';
let lastAutoFill = '';
let maxTimeChanges = 0;

// ---------- goal templates ----------
async function loadTemplates() {
  const r = await send({ type: 'getTemplates', subject: $('subject').value });
  maxTimeChanges = r.maxTimeChanges || 0;
  if (r.maxMinutes) {
    [...$('minutes').options].forEach(o => { o.disabled = Number(o.value) > r.maxMinutes; });
    if ($('minutes').selectedOptions[0] && $('minutes').selectedOptions[0].disabled) $('minutes').value = '45';
  }
  if (!maxTimeChanges) $('timeHint').textContent = '⏱ The timer only counts real study time (a study video playing, or you working on a study page).';
  const list = (r.templates || []).slice(0, 8);
  const box = $('templates');
  box.innerHTML = '';
  $('tplBox').classList.toggle('hidden', !list.length);
  for (const t of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t.text;
    if (t.specific) b.className = 'mine';
    b.onclick = () => useTemplate(t.text);
    box.append(b);
  }
  // An empty goal box gets the first idea for this subject, so he only fills the blanks
  const g = $('goal');
  if (list.length && !g.disabled && (!g.value.trim() || g.value === lastAutoFill)) {
    g.value = list[0].text;
    lastAutoFill = g.value;
    usedTemplate = list[0].text;
  }
}

function useTemplate(text) {
  const g = $('goal');
  g.value = text;
  usedTemplate = text;
  lastAutoFill = '';
  g.focus();
  const i = text.indexOf('___');
  if (i >= 0) g.setSelectionRange(i, i + 3);
}

// Tab jumps to the next ___ blank
$('goal').addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.shiftKey) return;
  const g = $('goal');
  const i = g.value.indexOf('___');
  if (i >= 0) { e.preventDefault(); g.setSelectionRange(i, i + 3); }
});
$('goal').addEventListener('input', () => { lastAutoFill = ''; });
$('subject').addEventListener('change', loadTemplates);

function show(view) {
  $('startView').classList.toggle('hidden', view !== 'start');
  $('endView').classList.toggle('hidden', view !== 'end');
}

function goBack(r) {
  const back = (r && r.returnUrl) || params.get('return');
  location.href = back && /^https?:/.test(back) ? back : 'https://www.google.com';
}

// ---------- stats + today's plan ----------
async function loadProgress() {
  progressData = await send({ type: 'getProgress' });
  const p = progressData.progress || { points: 0, streak: {} };
  const lvl = progressData.level || { level: 1, name: 'Starter' };
  const chips = $('chips');
  chips.innerHTML = '';
  const chip = (text, cls) => { const c = document.createElement('span'); c.className = 'chip ' + (cls || ''); c.textContent = text; chips.append(c); };
  chip(`⭐ ${p.points} points${progressData.money ? ` ≈ ${progressData.money}` : ''}`);
  chip(`Level ${lvl.level} · ${lvl.name}`, 'green');
  if (p.streak && p.streak.count) chip(`🔥 ${p.streak.count}-day streak`, 'orange');

  const items = progressData.today || [];
  $('planCard').classList.toggle('hidden', !items.length);
  const list = $('planList');
  list.innerHTML = '';
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'planrow';
    const t = document.createElement('div');
    t.className = 't';
    const k = document.createElement('span');
    k.className = 'k ' + it.kind;
    k.textContent = it.kind === 'review' ? `Review #${it.review}` : it.kind === 'final' ? 'Final revision' : 'Learn';
    t.append(k, `${it.title} · ${it.minutes} min`);
    const start = document.createElement('button');
    start.className = 'primary';
    start.textContent = 'Start';
    start.onclick = () => startPlanItem(it);
    const later = document.createElement('button');
    later.className = 'ghost';
    later.textContent = 'Tomorrow';
    later.onclick = async () => { await send({ type: 'postponeItem', id: it.id }); loadProgress(); };
    row.append(t, start, later);
    list.append(row);
  }
  if (progressData.tip) { $('tip').textContent = progressData.tip; $('tip').classList.remove('hidden'); }
}

async function startPlanItem(it) {
  const r = await send({ type: 'startSession', goal: it.title, subject: it.subject || 'Other', minutes: it.minutes, planItemId: it.id, returnUrl: params.get('return') || '' });
  if (r.ok) goBack(r);
}

// ---------- big goals: suggest splitting ----------
function looksBig(goal, minutes) {
  const g = goal.toLowerCase();
  return minutes >= 90 ||
    /\b(full|whole|complete|entire|all)\b.{0,25}\b(chapter|chapters|book|syllabus|unit|units|portion|lesson|lessons)\b/.test(g) ||
    /\b(chapters?|ch|units?|lessons?)\s*\d+\s*(-|to|–|and|&|,)\s*\d+/.test(g) ||
    /\b(revise|revision|study|learn|finish)\b.{0,40}\b(and|&)\b.{0,40}\b(chapter|ch)\b/.test(g);
}

async function startNormal(goal) {
  const extraSites = $('extra').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean);
  const r = await send({ type: 'startSession', goal, subject: $('subject').value, minutes: $('minutes').value, extraSites,
    template: usedTemplate, rejectedGoals, returnUrl: params.get('return') || '' });
  if (!r.ok) {
    $('startMsg').className = 'msg err';
    $('startMsg').textContent = r.reason ? r.error : 'Could not start: ' + (r.error || 'unknown error');
    if (r.reason) rejectedGoals++;
    return;
  }
  $('startMsg').className = 'msg ok';
  $('startMsg').textContent = 'Session started. Good luck! 🚀';
  setTimeout(() => goBack(r), 600);
}

$('startBtn').addEventListener('click', async () => {
  const goal = $('goal').value.trim();
  const msg = $('startMsg');
  msg.className = 'msg err';
  const chk = await send({ type: 'checkGoal', goal });
  if (chk && chk.ok === false) {
    msg.textContent = chk.message;
    rejectedGoals++;
    const g = $('goal');
    g.focus();
    const i = g.value.indexOf('___');
    if (i >= 0) g.setSelectionRange(i, i + 3);
    return;
  }
  if (!splitDecided && looksBig(goal, Number($('minutes').value))) {
    $('suggestText').textContent = '📚 This looks like a big goal. Big topics are remembered much better in 2 shorter sessions, ' +
      'with a quick review tomorrow (that\'s called spaced repetition). Do Part 1 now (up to 45 min) and Part 2 later today?';
    $('suggest').classList.remove('hidden');
    msg.textContent = '';
    return;
  }
  startNormal(goal);
});

$('splitBtn').onclick = async () => {
  splitDecided = true;
  const r = await send({ type: 'quickSplit', goal: $('goal').value.trim(), subject: $('subject').value, minutes: $('minutes').value });
  if (r.ok) startPlanItem(r.item);
};
$('keepBtn').onclick = () => { splitDecided = true; $('suggest').classList.add('hidden'); startNormal($('goal').value.trim()); };

// ---------- end of session: report + reward ----------
$('choices').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  selected = b.dataset.v;
  [...$('choices').children].forEach(x => x.classList.toggle('sel', x === b));
});

function spinWheel(finalText) {
  return new Promise(resolve => {
    const list = (progressData && progressData.rewards && progressData.rewards.length) ? progressData.rewards : ['🎁'];
    const box = $('wheelBox');
    let i = 0, delay = 60;
    const step = () => {
      box.textContent = list[i++ % list.length];
      box.classList.toggle('spin');
      delay *= 1.12;
      if (delay < 420) setTimeout(step, delay);
      else { box.textContent = '🎁 ' + finalText; box.classList.remove('spin'); resolve(); }
    };
    step();
  });
}

let pollTimer = null;
async function showOutcome(state, info) {
  $('reportArea').classList.add('hidden');
  $('rewardArea').classList.remove('hidden');
  const reward = info && info.reward;
  const set = (id, t) => { $(id).textContent = t || ''; };

  if (state === 'points' || !reward) {
    $('wheelBox').textContent = '💪 Good effort!';
    set('rewardText', 'Finish your whole goal next time to win a surprise reward 🎁');
    set('pointsText', `+${info.points} points · balance ${info.balance}`);
    set('badgeText', (info.badges || []).map(b => b.name).join('  '));
    return;
  }
  if (!$('wheelBox').dataset.spun) { $('wheelBox').dataset.spun = '1'; await spinWheel(reward.text); }
  else $('wheelBox').textContent = '🎁 ' + reward.text;

  if (state === 'pending') {
    set('rewardText', '⏳ Waiting for your parent to confirm you finished… (they got a message)');
    set('pointsText', `Worth +${info.points} points`);
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      const r = await send({ type: 'rewardStatus' });
      if (r.state && r.state !== 'pending') { clearInterval(pollTimer); showOutcome(r.state, r.info); }
    }, 3000);
    return;
  }
  if (state === 'rejected') {
    $('wheelBox').textContent = '🙂 Not this time';
    set('rewardText', 'Your parent says the goal isn\'t finished yet, so this session doesn\'t count. Finish it next session to win the reward!');
    set('pointsText', `No points this time · balance ${info.balance}`);
    return;
  }
  // granted
  set('pointsText', `🎉 +${info.points} points · balance ${info.balance}` + (info.levelUp ? `  ·  ⬆️ Level ${info.levelUp.level} ${info.levelUp.name}!` : ''));
  set('badgeText', (info.badges || []).length ? 'New badge: ' + info.badges.map(b => b.name).join('  ') : '');
  if (reward.type === 'free') {
    set('rewardText', `Your ${reward.minutes} minutes of free time have started. Browse whatever you like!`);
    $('freeBtn').classList.remove('hidden');
  } else if (reward.type === 'bonus') {
    set('rewardText', `Bonus points added! ⭐`);
  } else {
    set('rewardText', 'Go and enjoy it now — you earned it! 🙌');
  }
  loadProgress();
}

$('reportBtn').addEventListener('click', async () => {
  if (!selected) { $('endMsg').className = 'msg err'; $('endMsg').textContent = 'Pick one: Finished, Partly or Not yet.'; return; }
  $('endMsg').textContent = '';
  const r = await send({ type: 'selfReport', result: selected, note: $('note').value.trim() });
  if (r.ok) showOutcome(r.state, r.info || {});
});

$('freeBtn').onclick = () => { location.href = 'https://www.youtube.com/'; };
$('nextBtn').onclick = () => { clearInterval(pollTimer); $('goal').value = ''; rejectedGoals = 0; usedTemplate = ''; show('start'); loadProgress(); loadTemplates(); };

$('unlockBtn').addEventListener('click', async () => {
  const r = await send({ type: 'parentUnlock', pin: $('pin').value, minutes: $('unlockMin').value });
  const m = $('unlockMsg');
  $('pin').value = '';
  if (r.ok) {
    m.className = 'msg ok';
    m.textContent = 'Unlocked.';
    const back = params.get('return');
    if (back && /^https?:/.test(back)) setTimeout(() => location.href = back, 500);
  } else {
    m.className = 'msg err';
    m.textContent = r.error || 'Wrong PIN';
  }
});

// ---------- start ----------
(async () => {
  const st = await send({ type: 'getStatus' });
  await loadProgress();
  const s = st.session;
  if (st.childName && st.childName !== 'Student') $('hello').textContent = `Hi ${st.childName}! What will you study now? 📚`;

  const running = !!st.running;
  if (params.get('mode') === 'end' && s && !running) {
    $('endGoal').textContent = s.goal || '';
    if (s.endedEarly) $('endTitle').textContent = 'Session ended early';
    show('end');
    if (s.selfReport) showOutcome(s.rewardState, s.rewardInfo || {});
    return;
  }
  show('start');
  if (running) {
    $('goal').value = s.goal;
    ['goal', 'subject', 'minutes', 'extra', 'startBtn'].forEach(id => $(id).disabled = true);
    $('startMsg').className = 'msg ok';
    $('startMsg').textContent = `A session is already running — ${Math.ceil(((st.study && st.study.remainingMs) || 0) / 60000)} min of study left. Keep going!`;
    return;
  }
  loadTemplates();
})();
