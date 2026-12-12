// StudySentry — points, rewards, streaks, badges and the exam planner.
// Loaded into the background service worker by background.js (importScripts).

const DEFAULT_REWARDS = [
  '10 min free time — watch or scroll whatever you like',
  '15 min free time — your choice!',
  '20 min free time — you earned it',
  'Go outside and play for 20 minutes ⚽',
  'Cycle ride or a walk for 15 minutes 🚲',
  'Ask for your favourite snack 🍪',
  '5-minute dance or stretch break 🕺',
  'Play a board game or card game with family 🎲',
  'Bonus +25 points ⭐',
  'Call or play with a friend for 15 minutes 📞'
];

const STUDY_TIPS = [
  '🧠 Active recall: close the book and write down everything you remember. Then check. It beats re-reading.',
  '🔁 Spaced repetition: reviewing after 1, 3, 7 and 14 days makes things stick for months.',
  '🗣️ Feynman trick: explain the topic out loud as if teaching a younger kid. Gaps show up fast.',
  '🍅 Pomodoro: 25 minutes of focus, then a 5-minute break. Repeat.',
  '✍️ Practice questions first: try questions before reading the answers. Struggling a bit helps memory.',
  '🔀 Mix it up: alternate between types of problems instead of doing 20 of the same.',
  '🗺️ Mind map: draw the chapter as a map of connected ideas on one page.',
  '😴 Sleep locks in memory. A review before bed + a quick recap in the morning works great.',
  '📵 Phone in another room = more focus. Out of sight, out of mind.',
  '🎯 Small goals win: "Finish Q1–Q10" is better than "Study maths".'
];

const REVIEW_DAYS = [1, 3, 7, 14, 30];
const LEVEL_POINTS = 500;
const LEVEL_NAMES = ['Starter', 'Learner', 'Focused', 'Scholar', 'Expert', 'Master', 'Champion', 'Legend'];

// ---------- dates (local calendar days as "YYYY-MM-DD") ----------
function dayStr(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return dayStr(new Date(y, m - 1, d + n).getTime());
}
function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}
function makeId() { return Math.random().toString(36).slice(2, 10); }

// ---------- progress storage ----------
async function getProgress() {
  const { progress } = await chrome.storage.local.get('progress');
  return { points: 0, earned: 0, redeemed: 0, history: [], streak: { count: 0, lastDay: '' }, badges: [], lastRewardIdx: -1, pending: null, ...(progress || {}) };
}
async function saveProgress(p) {
  p.history = (p.history || []).slice(-300);
  await chrome.storage.local.set({ progress: p });
  if (typeof scheduleSync === 'function') scheduleSync();   // share with the other browsers (bg-sync.js)
}

function levelInfo(points) {
  const level = Math.floor(points / LEVEL_POINTS) + 1;
  return { level, name: LEVEL_NAMES[Math.min(level - 1, LEVEL_NAMES.length - 1)], into: points % LEVEL_POINTS, need: LEVEL_POINTS };
}
function moneyText(settings, points) {
  const per = Number(settings.moneyPer100) || 0;
  if (!per) return '';
  const v = Math.floor(points * per / 100);
  return `${settings.currency || '₹'}${v}`;
}

// ---------- rewards ----------
function parseReward(text) {
  const free = text.match(/(\d+)\s*min(?:ute)?s?\s+(?:of\s+)?free\s*time/i);
  if (free) return { type: 'free', minutes: Number(free[1]), text };
  const bonus = text.match(/bonus\s*\+?\s*(\d+)\s*points?/i);
  if (bonus) return { type: 'bonus', points: Number(bonus[1]), text };
  return { type: 'offline', text };
}
function pickReward(list, lastIdx) {
  list = (list || []).filter(x => x && x.trim());
  if (!list.length) return null;
  let i;
  do { i = Math.floor(Math.random() * list.length); } while (list.length > 1 && i === lastIdx);
  return { idx: i, ...parseReward(list[i].trim()) };
}

// ---------- points ----------
function streakAfter(streak, today) {
  if (streak.lastDay === today) return Math.max(1, streak.count || 0);
  if (streak.lastDay === addDays(today, -1)) return (streak.count || 0) + 1;
  return 1;
}
// activity = counted study time (bg-activity.js). Without it (old sessions) the clock time is used.
function sessionSnap(session, activity) {
  const ev = session.events || [];
  const end = session.endedAt || Date.now();
  const counted = activity && activity.sessionStart === session.startedAt
    ? activity.activeMs / 60000
    : (end - session.startedAt) / 60000;
  return {
    startedAt: session.startedAt, goal: session.goal, subject: session.subject, minutes: session.minutes,
    actual: Math.max(0, Math.min(session.minutes, Math.round(counted))),
    clock: Math.max(0, Math.round((end - session.startedAt) / 60000)),
    warnings: ev.filter(e => e.type === 'warned').length,
    blocked: ev.filter(e => e.type === 'blocked').length,
    wentBack: ev.filter(e => e.type === 'wentBack').length,
    planItemId: session.planItemId || null, planItemKind: session.planItemKind || null
  };
}
function calcPoints(snap, result, streakCount) {
  const parts = [];
  parts.push(['study minutes', snap.actual]);
  if (result === 'done') parts.push(['goal finished', 50]);
  else if (result === 'partly') parts.push(['goal partly done', 20]);
  if (snap.actual >= 10) {
    if (snap.warnings === 0) parts.push(['no distractions', 20]);
    else if (snap.warnings <= 2) parts.push(['few distractions', 10]);
  }
  if (snap.wentBack) parts.push(['went back to studying by himself', Math.min(snap.wentBack, 3) * 3]);
  if (snap.blocked) parts.push(['pages blocked', -5 * snap.blocked]);
  if (result === 'done' && snap.planItemKind === 'review') parts.push(['spaced review done', 10]);
  if (result === 'done' && streakCount > 1) parts.push([`${streakCount}-day streak`, Math.min(50, 5 * streakCount)]);
  const total = Math.max(0, parts.reduce((a, [, v]) => a + v, 0));
  return { total, parts };
}
function breakdownText(parts) {
  return parts.map(([n, v]) => `${v >= 0 ? '+' : ''}${v} ${n}`).join(', ');
}

function newBadges(prog, snap, result) {
  const have = new Set((prog.badges || []).map(b => b.id));
  const out = [];
  const add = (id, name) => { if (!have.has(id)) { out.push({ id, name, at: Date.now() }); have.add(id); } };
  const done = prog.history.filter(h => h.result === 'done').length;
  if (done >= 1) add('first', '🥇 First goal finished');
  if (done >= 10) add('ten', '🔟 10 goals finished');
  if (done >= 25) add('twentyfive', '🏅 25 goals finished');
  if (done >= 50) add('fifty', '🏆 50 goals finished');
  if (prog.streak.count >= 3) add('streak3', '🔥 3-day streak');
  if (prog.streak.count >= 7) add('streak7', '🔥 7-day streak');
  if (prog.streak.count >= 30) add('streak30', '🌟 30-day streak');
  if (result === 'done' && snap.warnings === 0 && snap.actual >= 20) add('clean', '🧘 Zero-distraction session');
  if (result === 'done' && snap.planItemKind === 'review') add('review', '🧠 First spaced review');
  if (Math.floor(prog.earned / LEVEL_POINTS) >= 1) add('level2', '⬆️ Reached level 2');
  return out;
}

// Adds points/history/streak/badges, starts free time, ticks off the plan item.
async function grantResult({ snap, result, points, reward }) {
  const prog = await getProgress();
  const today = dayStr(Date.now());
  if (result === 'done') prog.streak = { count: streakAfter(prog.streak, today), lastDay: today };
  let total = points;
  if (reward && reward.type === 'bonus') total += reward.points;
  const levelBefore = levelInfo(prog.earned).level;
  prog.points += total;
  prog.earned += total;
  // A goal the parent said is not finished earns nothing and its minutes don't count.
  const minutes = result === 'rejected' ? 0 : snap.actual;
  prog.history.push({ id: makeId(), t: Date.now(), goal: snap.goal, subject: snap.subject, result, points: total, minutes, reward: reward ? reward.text : '' });
  const badges = newBadges(prog, snap, result);
  prog.badges = [...(prog.badges || []), ...badges];
  prog.pending = null;
  await saveProgress(prog);
  if (reward && reward.type === 'free') {
    await chrome.storage.local.set({ unlockUntil: Date.now() + reward.minutes * 60000, unlockKind: 'reward' });
  }
  if (result === 'done' && snap.planItemId) await completePlanItem(snap.planItemId);
  const levelAfter = levelInfo(prog.earned).level;
  return { total, badges, balance: prog.points, levelUp: levelAfter > levelBefore ? levelInfo(prog.earned) : null };
}

// ---------- exam planner ----------
async function getPlan() {
  const { plan } = await chrome.storage.local.get('plan');
  return { exams: [], items: [], ...(plan || {}) };
}
async function savePlan(p) {
  p.items = (p.items || []).slice(-800);
  await chrome.storage.local.set({ plan: p });
}
function partsFor(size) { return { small: 1, medium: 2, large: 3 }[size] || 1; }
function partTitles(topic, n) {
  if (n === 1) return [`Learn ${topic}: read it, make short notes, then try 5 questions`];
  if (n === 2) return [
    `${topic} — Part 1/2: read and make short notes`,
    `${topic} — Part 2/2: practice questions, then test yourself without notes`
  ];
  return [
    `${topic} — Part 1/3: read the first half and make notes`,
    `${topic} — Part 2/3: read the second half and make notes`,
    `${topic} — Part 3/3: practice questions, then test yourself without notes`
  ];
}

// topics: [{ name, size: 'small'|'medium'|'large' }]
function buildPlan({ examName, subject, examDate, topics, perDay, minutes, today }) {
  const exam = { id: makeId(), name: examName, subject, date: examDate, created: Date.now() };
  const learn = [];
  for (const t of topics) {
    const n = partsFor(t.size);
    partTitles(t.name, n).forEach((title, i) => learn.push({ topic: t.name, title, part: i + 1, parts: n }));
  }
  perDay = Math.max(1, Number(perDay) || 2);
  // Normally learning ends 2 days before the exam; if time is very short, use the day before too.
  let daysAvail = Math.max(1, daysBetween(today, addDays(examDate, -2)) + 1);
  if (Math.ceil(learn.length / daysAvail) > perDay) daysAvail = Math.max(1, daysBetween(today, addDays(examDate, -1)) + 1);
  const per = Math.max(perDay, Math.ceil(learn.length / daysAvail));
  // Spread learning over ~60% of the days so spaced reviews fit in before the exam.
  const learnDays = Math.min(daysAvail, Math.max(Math.ceil(learn.length / per), Math.ceil(daysAvail * 0.6)));
  const items = learn.map((l, i) => ({
    id: makeId(), examId: exam.id, subject, topic: l.topic, title: l.title, kind: 'learn',
    part: l.part, parts: l.parts, due: addDays(today, Math.floor(i * learnDays / learn.length)), minutes: Number(minutes) || 45, done: false
  }));
  const finalDay = addDays(examDate, -1) < today ? today : addDays(examDate, -1);
  for (const t of topics) {
    items.push({ id: makeId(), examId: exam.id, subject, topic: t.name, kind: 'final', due: finalDay, minutes: 20, done: false,
      title: `Final revision: ${t.name} — quick self-test, then fix your weak spots` });
  }
  const warning = per > perDay ? `There isn't enough time for ${perDay} session(s) a day, so the plan uses ${per} a day.` : '';
  return { exam, items, warning, learnCount: learn.length, per, daysAvail };
}

async function completePlanItem(id) {
  const plan = await getPlan();
  const it = plan.items.find(x => x.id === id);
  if (!it || it.done) return;
  it.done = true;
  it.doneAt = Date.now();
  const today = dayStr(Date.now());
  const exam = plan.exams.find(e => e.id === it.examId);
  const scheduleReview = n => {
    const due = addDays(today, REVIEW_DAYS[n - 1]);
    if (exam && exam.date && due >= exam.date) return;   // the final revision covers it
    plan.items.push({
      id: makeId(), examId: it.examId, subject: it.subject, topic: it.topic, kind: 'review', review: n, due,
      minutes: n <= 2 ? 20 : 15, done: false,
      title: `Review #${n}: ${it.topic} — close your notes, write or say everything you remember, then check what you missed`
    });
  };
  if (it.kind === 'learn' && it.part === it.parts) scheduleReview(1);
  if (it.kind === 'review' && it.review < REVIEW_DAYS.length) scheduleReview(it.review + 1);
  await savePlan(plan);
}

function itemsForToday(plan, today) {
  const order = { review: 0, final: 1, learn: 2 };
  return plan.items
    .filter(i => !i.done && i.due <= today)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : (order[a.kind] - order[b.kind])));
}

// "This goal is big" → split into two parts, Part 2 later today, reviews after Part 2.
async function quickSplit({ goal, subject, minutes }) {
  const plan = await getPlan();
  const today = dayStr(Date.now());
  const m = Math.min(Number(minutes) || 45, 45);
  const p1 = { id: makeId(), examId: null, subject, topic: goal, kind: 'learn', part: 1, parts: 2, due: today, minutes: m, done: false,
    title: `Part 1/2: ${goal} — first half: read and make notes` };
  const p2 = { id: makeId(), examId: null, subject, topic: goal, kind: 'learn', part: 2, parts: 2, due: today, minutes: m, done: false,
    title: `Part 2/2: ${goal} — second half + practice questions` };
  plan.items.push(p1, p2);
  await savePlan(plan);
  return p1;
}

if (typeof module !== 'undefined') module.exports = { buildPlan, addDays, daysBetween, dayStr, calcPoints, parseReward, pickReward, streakAfter, levelInfo, itemsForToday, REVIEW_DAYS };

// ---------- 1.5.1: parent adds or restores points, backup and restore ----------
// Points the parent adds (for example, points lost when the extension was re-installed).
async function addParentPoints({ points, reason, countLevel, streakDays }) {
  const n = Math.round(Number(points) || 0);
  const days = streakDays === '' || streakDays == null ? null : Math.round(Number(streakDays));
  if (!(n >= 1 && n <= 100000) && days === null) return { ok: false, error: 'Enter between 1 and 100000 points.' };
  if (days !== null && !(days >= 0 && days <= 3650)) return { ok: false, error: 'Streak must be between 0 and 3650 days.' };
  const prog = await getProgress();
  const levelBefore = levelInfo(prog.earned).level;
  if (n >= 1 && n <= 100000) {
    prog.points += n;
    if (countLevel !== false) prog.earned += n;
    const goal = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Points added by parent';
    prog.history.push({ id: makeId(), t: Date.now(), goal, result: 'added', points: n, minutes: 0 });
  }
  if (days !== null) {
    const today = dayStr(Date.now());
    // Studying today should carry the streak on, so it counts as if the last study day was yesterday,
    // unless he already studied today.
    prog.streak = { count: days, lastDay: days === 0 ? '' : (prog.streak && prog.streak.lastDay === today ? today : addDays(today, -1)) };
  }
  await saveProgress(prog);
  return { ok: true, added: n >= 1 ? n : 0, balance: prog.points, earned: prog.earned, streak: prog.streak.count, levelUp: levelInfo(prog.earned).level > levelBefore };
}

function backupFile(prog, version) {
  return { app: 'StudySentry', kind: 'progress-backup', v: 1, version: version || '', exportedAt: new Date(Date.now()).toISOString(), progress: prog };
}

// Checks a backup file and keeps only fields StudySentry knows, with sane values.
function readBackup(data) {
  if (!data || typeof data !== 'object' || data.app !== 'StudySentry' || data.kind !== 'progress-backup' || !data.progress || typeof data.progress !== 'object')
    return { ok: false, error: 'This is not a StudySentry backup file.' };
  const p = data.progress;
  const num = (v, max) => { const x = Math.round(Number(v) || 0); return Math.min(max, Math.max(0, x)); };
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);
  const history = (Array.isArray(p.history) ? p.history : []).filter(h => h && typeof h === 'object').slice(-300).map(h => ({
    id: str(h.id, 20) || makeId(), t: num(h.t, 8.64e15), goal: str(h.goal, 200), subject: str(h.subject, 40), result: str(h.result, 20),
    points: Math.max(-1e7, Math.min(1e7, Math.round(Number(h.points) || 0))), minutes: num(h.minutes, 100000), reward: str(h.reward, 200)
  }));
  const badges = (Array.isArray(p.badges) ? p.badges : []).filter(b => b && typeof b === 'object' && b.id).slice(0, 200)
    .map(b => ({ id: str(b.id, 40), name: str(b.name, 80), at: num(b.at, 8.64e15) }));
  const st = p.streak && typeof p.streak === 'object' ? p.streak : {};
  const progress = {
    points: num(p.points, 1e7), earned: num(p.earned, 1e7), redeemed: num(p.redeemed, 1e7), history, badges,
    streak: { count: num(st.count, 3650), lastDay: /^\d{4}-\d{2}-\d{2}$/.test(st.lastDay || '') ? st.lastDay : '' },
    lastRewardIdx: Math.round(Number(p.lastRewardIdx)) >= 0 ? Math.round(Number(p.lastRewardIdx)) : -1, pending: null
  };
  return { ok: true, progress, exportedAt: str(data.exportedAt, 40) };
}
