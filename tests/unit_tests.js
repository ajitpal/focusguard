// StudySentry 1.5 unit tests: run the real background scripts in Node with a fake browser.
//   node tests/unit_tests.js
// Covers: goal templates and the random-text check, real-study-time counting, "Still studying?",
// time changes (limits + parent undo), rejected goals giving 0 points, blocked-video time removed,
// points sharing between several browsers through a fake native helper, and (1.5.1) parent-added points and backup/restore.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

const EXT = path.join(__dirname, '..', 'extension');
let passed = 0, failed = 0;
const results = [];
function ok(cond, name, extra) {
  if (cond) { passed++; results.push('PASS ' + name); }
  else { failed++; results.push('FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- shared fakes ----------
const clock = { t: Date.UTC(2026, 11, 12, 10, 0, 0) };
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(clock.t); }
  static now() { return clock.t; }
}

// One "laptop": the helper file shared by all browsers.
function makeHelper() {
  const h = { file: { rev: 0, by: '', blob: '', sig: '' }, installed: true, calls: 0 };
  h.handle = msg => {
    h.calls++;
    if (!h.installed) return { error: 'Specified native messaging host not found.' };
    if (msg.op === 'ping') return { ok: true, version: '1.5.0' };
    if (msg.op === 'get') return { ok: true, ...h.file };
    if (msg.op === 'put') {
      if (msg.baseRev !== h.file.rev) return { ok: false, conflict: true, ...h.file };
      h.file = { rev: h.file.rev + 1, by: msg.by, blob: msg.blob, sig: msg.sig };
      return { ok: true, rev: h.file.rev };
    }
    return { ok: false, error: 'Unknown op' };
  };
  return h;
}

function makeBrowser(name, helper) {
  const store = {};
  const alarms = {};
  const listeners = { alarm: [], message: [], tabUpdated: [], installed: [], startup: [], windowCreated: [], tabRemoved: [], activated: [] };
  const telegram = [];
  const tgUpdates = [];
  let msgId = 100;
  const tabs = [];
  const ev = list => ({ addListener: fn => listeners[list].push(fn), removeListener() {}, hasListener: () => false });
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const b = { name, store, alarms, telegram, tgUpdates, tabs, idleState: 'active' };
  const chrome = {
    runtime: {
      id: 'abcdefghijklmnopabcdefghijklmnop',
      lastError: undefined,
      getURL: p => 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/' + p,
      onMessage: ev('message'), onInstalled: ev('installed'), onStartup: ev('startup'),
      sendMessage: () => {},
      sendNativeMessage: (hostName, msg, cb) => {
        setTimeout(() => {
          const r = helper ? helper.handle(clone(msg)) : { error: 'Specified native messaging host not found.' };
          if (r.error && r.ok === undefined) { chrome.runtime.lastError = { message: r.error }; cb(undefined); chrome.runtime.lastError = undefined; }
          else cb(clone(r));
        }, 1);
      }
    },
    storage: {
      local: {
        get: async keys => {
          const out = {};
          const list = keys == null ? Object.keys(store) : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
          for (const k of list) if (k in store) out[k] = clone(store[k]);
          return out;
        },
        set: async obj => { for (const [k, v] of Object.entries(obj)) store[k] = clone(v); },
        remove: async keys => { for (const k of [].concat(keys)) delete store[k]; }
      },
      onChanged: { addListener() {} }
    },
    alarms: {
      create: (n, o) => { alarms[n] = o || {}; },
      clear: async n => { const had = n in alarms; delete alarms[n]; return had; },
      get: async n => alarms[n],
      onAlarm: ev('alarm')
    },
    tabs: {
      create: async o => { const t = { id: tabs.length + 1, url: o.url, active: true }; tabs.push(t); return t; },
      query: async () => tabs.slice(),
      update: async (id, o) => { const t = tabs.find(x => x.id === id); if (t) Object.assign(t, o); return t; },
      remove: async () => {}, get: async id => tabs.find(x => x.id === id), sendMessage: () => {},
      onUpdated: ev('tabUpdated'), onRemoved: ev('tabRemoved'), onActivated: ev('activated')
    },
    windows: { onCreated: ev('windowCreated'), getAll: async () => [] },
    idle: { queryState: async () => b.idleState, setDetectionInterval() {} },
    action: { setBadgeText: o => { b.badge = o.text; }, setBadgeBackgroundColor: o => { b.badgeColor = o.color; } }
  };
  const fetchFake = async (url, opts) => {
    const method = url.split('/').pop().split('?')[0];
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    if (method === 'getUpdates') return { json: async () => ({ ok: true, result: tgUpdates.splice(0) }) };
    telegram.push({ method, ...body });
    return { json: async () => ({ ok: true, result: { message_id: ++msgId } }) };
  };
  const ua = { Chrome: [{ brand: 'Google Chrome' }], Edge: [{ brand: 'Microsoft Edge' }], Brave: [{ brand: 'Brave' }] }[name] || [];
  const ctx = {
    chrome, fetch: fetchFake, console, setTimeout, clearTimeout, setInterval, clearInterval,
    crypto: webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams, Date: FakeDate,
    navigator: { userAgent: 'Mozilla/5.0 Chrome/131', userAgentData: { brands: ua }, ...(name === 'Brave' ? { brave: {} } : {}) }
  };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ctx.importScripts = (...files) => { for (const f of files) vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx, { filename: f }); };
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  b.ctx = ctx;
  b.fn = n => vm.runInContext(n, ctx);
  b.msg = (m, sender) => b.fn('handleMessage')(m, sender || { tab: { id: 1, active: true } });
  b.alarm = async n => { for (const l of listeners.alarm) await l({ name: n }); };
  b.tick = (o = {}) => b.msg({ type: 'tick', url: 'https://www.khanacademy.org/math/fractions', visible: true, focused: true, playing: false, overlay: false, inputAgoMs: 1000, ...o });
  b.activity = () => store.activity;
  b.setup = async (extra = {}) => {
    const pinHash = await b.fn('sha256')('1234');
    store.settings = { consentAt: 1, pinHash, childName: 'Arjun', tgToken: 'T', tgChatId: '42', rewardNeedsApproval: true, ...extra };
  };
  return b;
}

// Advance time in 5-second ticks, calling fn each step.
async function run(b, seconds, tickOpts, stepFn) {
  for (let s = 0; s < seconds; s += 5) {
    clock.t += 5000;
    if (stepFn) stepFn(s);
    await b.tick(typeof tickOpts === 'function' ? tickOpts(s) : tickOpts);
  }
}

(async () => {
  // ================= goals.js =================
  const G = {};
  vm.createContext(G);
  vm.runInContext(fs.readFileSync(path.join(EXT, 'goals.js'), 'utf8'), G);
  const checkGoal = vm.runInContext('checkGoal', G);
  const parseTemplates = vm.runInContext('parseTemplates', G);
  const DEF = vm.runInContext('DEFAULT_GOAL_TEMPLATES', G);
  ok(checkGoal('Finish Science chapter 4 exercise questions 1 to 10').ok, 'G1 real goal accepted');
  ok(checkGoal('asdf jkl qwer').reason === 'gibberish', 'G2 keyboard mash refused', checkGoal('asdf jkl qwer'));
  ok(checkGoal('abc abc abc abc').reason === 'gibberish', 'G3 repeated words refused');
  ok(checkGoal('dog cat sky blue').reason === 'offtopic', 'G4 random words refused', checkGoal('dog cat sky blue'));
  ok(checkGoal('study').reason === 'short', 'G5 too short refused');
  ok(/clear goal/.test(checkGoal('study').message), 'G6 short message unchanged (browser test S2 relies on it)');
  ok(checkGoal('Maths – practice exercises: Chapter ___, questions ___ to ___').reason === 'blanks', 'G7 unfilled template blanks refused');
  ok(checkGoal('Maths – practice exercises: Chapter 5, questions 1 to 12').ok, 'G8 filled template accepted');
  ok(checkGoal('Maths – practice exercises: Chapter sdkfj, questions 1 to 12').reason === 'gibberish', 'G9 mash typed into a blank refused');
  ok(checkGoal('हिंदी व्याकरण अध्याय 3 के प्रश्न हल करना').ok, 'G10 Hindi goal accepted');
  ok(checkGoal('Learn the strengths and rhythm of poems for English').ok, 'G11 normal English words not flagged');
  const tps = parseTemplates(DEF, 'Maths');
  ok(tps.length >= 5 && tps[0].specific && tps.every(t => !t.text.includes('{subject}')), 'G12 templates for Maths: specific first, subject filled', tps.slice(0, 2));
  ok(parseTemplates(['Physics | Derive ___', '{subject} notes on ___'], 'Maths').length === 1, 'G13 subject-only lines hidden for other subjects');

  // ================= sessions, real study time =================
  const helper = makeHelper();
  const A = makeBrowser('Chrome', helper);
  await A.setup();
  let r = await A.msg({ type: 'startSession', goal: 'asdf jkl qwer', subject: 'Maths', minutes: 30 });
  ok(!r.ok && r.reason === 'gibberish', 'S1 background refuses random goal text', r);
  r = await A.msg({ type: 'getTemplates', subject: 'Science' });
  ok(r.ok && r.templates.length && r.maxMinutes === 120 && r.maxTimeChanges === 3, 'S2 templates + limits sent to goal page', { n: r.templates && r.templates.length, max: r.maxMinutes });
  r = await A.msg({ type: 'startSession', goal: 'Maths – practice exercises: Chapter 5, questions 1 to 12', subject: 'Maths', minutes: 20, template: 'Maths – practice exercises', rejectedGoals: 2 });
  ok(r.ok, 'S3 good goal starts a session', r);
  await wait(20);
  const startMsg = A.telegram.find(m => /started studying/.test(m.text || ''));
  ok(startMsg && /real study time/.test(startMsg.text) && /2 unclear goal/.test(startMsg.text) && /goal list/.test(startMsg.text), 'S4 parent told: real study time, template, refused goals', startMsg && startMsg.text);

  // Active on a study page: counts.
  await run(A, 60, {});
  let act = A.activity();
  ok(Math.abs(act.activeMs - 60000) <= 5000, 'S5 one minute of active reading counts as ~1 min', act.activeMs);

  // Tab hidden: nothing counts.
  await run(A, 60, { visible: false });
  ok(Math.abs(A.activity().activeMs - act.activeMs) <= 5000, 'S6 hidden tab does not count', A.activity().activeMs);

  // Video playing, he is away (no input, system idle) → counts until the presence limit, then asks.
  act = A.activity();
  A.idleState = 'idle';
  let lastR;
  for (let s = 0; s < 5 * 60; s += 5) { clock.t += 5000; lastR = await A.tick({ playing: true, inputAgoMs: 999999 }); }
  ok(lastR.counting === true && lastR.presence !== 'failed', 'S7 video playing counts while idle up to 5 min', lastR);
  for (let s = 0; s < 20; s += 5) { clock.t += 5000; lastR = await A.tick({ playing: true, inputAgoMs: 999999 }); }
  ok(lastR.presence === 'check', 'S8 "Still studying?" asked after 5 min with no input', lastR.presence);
  const beforeFail = A.activity().activeMs;
  for (let s = 0; s < 70; s += 5) { clock.t += 5000; lastR = await A.tick({ playing: true, inputAgoMs: 999999 }); }
  act = A.activity();
  ok(lastR.presence === 'failed' && act.awayMisses === 1, 'S9 no answer → marked away', { p: lastR.presence, m: act.awayMisses });
  ok(act.activeMs < beforeFail && act.awayLostMs >= 60000, 'S10 unconfirmed time taken off', { before: beforeFail, after: act.activeMs, lost: act.awayLostMs });
  ok(A.telegram.some(m => /didn't answer "Still studying\?"/.test(m.text || '')), 'S11 parent told he was away');
  const afterFail = act.activeMs;
  for (let s = 0; s < 60; s += 5) { clock.t += 5000; await A.tick({ playing: true, inputAgoMs: 999999 }); }
  ok(A.activity().activeMs === afterFail, 'S12 timer stays stopped while he is still away', [afterFail, A.activity().activeMs]);
  // He comes back and presses play: counts again.
  A.idleState = 'active';
  await run(A, 30, { playing: true, inputAgoMs: 500 });
  ok(A.activity().activeMs > afterFail, 'S13 counting resumes when he is back');

  // "I'm here" keeps the unconfirmed time.
  A.idleState = 'idle';
  for (let s = 0; s < 5 * 60 + 20; s += 5) { clock.t += 5000; lastR = await A.tick({ playing: true, inputAgoMs: 999999 }); }
  ok(lastR.presence === 'check', 'S14 asked again');
  const beforeHere = A.activity().activeMs;
  await A.msg({ type: 'presenceHere' });
  clock.t += 5000;
  lastR = await A.tick({ playing: true, inputAgoMs: 999999 });
  ok(lastR.presence !== 'failed' && A.activity().activeMs >= beforeHere, 'S15 "I\'m here" keeps the time', { p: lastR.presence });
  A.idleState = 'active';

  // Overlay up (distraction warning) / blocked page: not counted.
  const c0 = A.activity().activeMs;
  await run(A, 30, { overlay: true });
  await run(A, 30, { url: 'https://www.instagram.com/' });
  ok(A.activity().activeMs === c0, 'S16 warning overlay and blocked sites do not count', [c0, A.activity().activeMs]);
  ok(A.badgeColor === '#94a3b8', 'S17 badge turns grey while paused', A.badgeColor);

  // ================= time changes =================
  r = await A.msg({ type: 'changeTime', delta: 10 });
  ok(r.ok && r.minutes === 30 && r.changesLeft === 2, 'T1 +10 min works', r);
  await wait(20);
  const tcMsg = A.telegram.filter(m => m.method === 'sendMessage' && /changed this session's time/i.test(m.text || '')).pop();
  ok(tcMsg && JSON.stringify(tcMsg.reply_markup || {}).includes(':u"'), 'T2 parent told, with Undo button', tcMsg && tcMsg.text);
  // Parent presses Undo.
  const dec = A.store.decisions.find(d => d.kind === 'timechange' && d.status === 'pending');
  A.tgUpdates.push({ update_id: 1, callback_query: { id: 'cq1', data: `fg:${dec.id}:u`, message: { chat: { id: 42 } } } });
  await A.fn('pollTelegram')();
  ok(A.store.session.minutes === 20, 'T3 parent undo puts the time back', A.store.session.minutes);
  r = await A.msg({ type: 'changeTime', minutes: 500 });
  ok(r.ok && r.minutes === 120 && r.changesLeft === 1, 'T4 asking for too much stops at the maximum (2 h)', r);
  r = await A.msg({ type: 'changeTime', delta: 5 });
  ok(!r.ok && /longest/.test(r.error), 'T5 can\'t go past the maximum', r);
  const studied = Math.ceil(A.activity().activeMs / 60000);
  r = await A.msg({ type: 'changeTime', minutes: 1 });
  ok(r.ok && r.minutes === Math.max(5, studied + 1) && r.changesLeft === 0, 'T6 can\'t go below the time already studied', { r, studied });
  r = await A.msg({ type: 'changeTime', delta: 5 });
  ok(!r.ok && /all 3/.test(r.error), 'T7 fourth change refused (an undone change still counts)', r);
  A.store.session.minutes = 20;

  // ================= blocked video time removed =================
  const vidUrl = 'https://www.youtube.com/watch?v=abcdefghijk';
  await run(A, 60, { url: vidUrl, playing: true });
  act = A.activity();
  const vidMs = (act.timeByKey || {})['yt:abcdefghijk'] || 0;
  ok(vidMs >= 55000, 'B1 time on the video is tracked', act.timeByKey);
  const before = act.activeMs;
  const decs = A.store.decisions || [];
  decs.push({ id: 'vid1', key: 'yt:abcdefghijk', kind: 'notice', url: vidUrl, label: 'video', text: 'video', createdAt: clock.t, status: 'pending', sessionStart: A.store.session.startedAt });
  A.store.decisions = decs;
  A.tgUpdates.push({ update_id: 2, callback_query: { id: 'cq2', data: 'fg:vid1:b', message: { chat: { id: 42 } } } });
  await A.fn('pollTelegram')();
  await wait(20);
  act = A.activity();
  ok(before - act.activeMs >= 55000 && act.removedMs >= 55000, 'B2 blocking the video removes its minutes', { before, after: act.activeMs, removed: act.removedMs });

  // ================= end + rejected reward =================
  act = A.activity();
  act.activeMs = A.store.session.minutes * 60000;
  A.store.activity = act;
  await A.alarm('activity');
  await wait(30);
  ok(A.store.session.active === false, 'E1 session ends when real study time reaches the goal');
  const summary = A.telegram.filter(m => /real study/i.test(m.text || '')).pop();
  ok(summary && /away|taken off/i.test(summary.text) && /blocked/i.test(summary.text), 'E2 summary shows away time and removed time', summary && summary.text);
  r = await A.msg({ type: 'selfReport', result: 'done', note: '' });
  ok(r.ok && r.state === 'pending', 'E3 finished → waits for parent', r);
  const pointsBefore = A.store.progress.points || 0;
  const rd = A.store.decisions.find(d => d.kind === 'reward' && d.status === 'pending');
  A.tgUpdates.push({ update_id: 3, callback_query: { id: 'cq3', data: `fg:${rd.id}:x`, message: { chat: { id: 42 } } } });
  await A.fn('pollTelegram')();
  const prog = A.store.progress;
  const last = prog.history[prog.history.length - 1];
  ok(prog.points === pointsBefore && last.result === 'rejected' && last.points === 0 && last.minutes === 0, 'E4 rejected goal: 0 points and 0 minutes', last);

  // Idle close: nothing counted for 30 min.
  r = await A.msg({ type: 'startSession', goal: 'Science – read the chapter on light and write 5 key points', subject: 'Science', minutes: 30 });
  clock.t += 31 * 60000;
  await A.alarm('activity');
  await wait(30);
  ok(A.store.session.active === false && A.store.session.idleClosed !== false, 'E5 session closes itself after 30 min with no study');

  // Legacy 1.4 session still ends by the clock.
  A.store.session = { active: true, goal: 'old goal from 1.4', minutes: 10, startedAt: clock.t, endsAt: clock.t + 600000, events: [], videos: [], noticed: [], allowedItems: [], blockedItems: [], extraSites: [] };
  delete A.store.activity;
  clock.t += 601000;
  await A.alarm('sessionEnd');
  await wait(30);
  ok(A.store.session.active === false, 'E6 a session started in 1.4 still ends on time');

  // ================= sharing points between browsers =================
  await wait(500);
  await A.fn('syncProgress')();
  ok(helper.file.rev >= 1 && helper.file.by === 'Chrome', 'X1 Chrome writes its points to the shared file', { rev: helper.file.rev, by: helper.file.by });
  const B = makeBrowser('Edge', helper);
  await B.setup();
  r = await B.msg({ type: 'getProgress' });
  ok(r.progress.history.length === A.store.progress.history.length && r.progress.points === A.store.progress.points, 'X2 Edge shows the same points and history', { a: A.store.progress.points, b: r.progress.points });
  // Both earn points at the same time without seeing each other.
  const addPts = async (br, n, goal) => {
    const p = br.store.progress;
    p.points += n; p.earned += n;
    p.history.push({ id: goal, t: clock.t, goal, result: 'done', points: n, minutes: 10 });
    br.store.progress = p;
  };
  const base = A.store.progress.points;
  await addPts(A, 30, 'goal-A');
  await addPts(B, 20, 'goal-B');
  await A.fn('syncProgress')();
  await B.fn('syncProgress')();
  await A.fn('syncProgress')();
  ok(A.store.progress.points === base + 50 && B.store.progress.points === base + 50, 'X3 points earned in both browsers add up', { a: A.store.progress.points, b: B.store.progress.points, want: base + 50 });
  ok(A.store.progress.history.some(h => h.id === 'goal-B') && B.store.progress.history.some(h => h.id === 'goal-A'), 'X4 histories merged');
  // Redeem in one browser is seen in the other.
  r = await B.msg({ type: 'redeemPoints', pin: '1234', points: 40 });
  await wait(500);
  await B.fn('syncProgress')();
  await A.fn('syncProgress')();
  ok(A.store.progress.points === base + 10, 'X5 redeemed points disappear in the other browser too', { a: A.store.progress.points, want: base + 10 });
  // Third browser (Brave) joins.
  const C = makeBrowser('Brave', helper);
  await C.setup();
  await C.fn('syncProgress')();
  ok(C.store.progress.points === base + 10, 'X6 Brave picks up the shared points', C.store.progress.points);
  // Someone edits the file by hand.
  const blob = JSON.parse(helper.file.blob);
  blob.progress.points = 99999;
  helper.file = { ...helper.file, rev: helper.file.rev + 1, blob: JSON.stringify(blob) };
  const nTg = A.telegram.length;
  await A.fn('syncProgress')();
  ok(A.store.progress.points === base + 10 && JSON.parse(helper.file.blob).progress.points === base + 10, 'X7 a hand-edited file is ignored and overwritten', { a: A.store.progress.points });
  ok(A.telegram.slice(nTg).some(m => /changed outside StudySentry/.test(m.text || '')), 'X8 parent told about the edit');
  // Helper removed: points still work, parent told once.
  helper.installed = false;
  clock.t += 20 * 60000;
  const nTg2 = A.telegram.length;
  r = await A.fn('syncProgress')();
  await A.fn('syncProgress')();
  ok(!r.ok && A.telegram.slice(nTg2).filter(m => /sharing between browsers stopped/.test(m.text || '')).length === 1, 'X9 helper removed → one alert, points kept', r);
  r = await A.msg({ type: 'syncStatus' });
  ok(r.enabled && !r.ok && r.everOk, 'X10 settings page shows sharing is not working', r);
  helper.installed = true;
  // Switched off by the parent.
  A.store.settings.sharedSync = false;
  const calls = helper.calls;
  await A.fn('syncProgress')();
  ok(helper.calls === calls, 'X11 sharing can be switched off');
  // Different PIN in one browser = treated as an edit (no silent mixing).
  const D = makeBrowser('Chrome', helper);
  await D.setup();
  D.store.settings.pinHash = await D.fn('sha256')('9999');
  await D.fn('syncProgress')();
  ok(D.telegram.some(m => /different parent PIN/.test(m.text || '')), 'X12 a browser with another PIN warns the parent');

  // ================= merge logic edge cases =================
  const merge = A.fn('mergeProgress');
  const empty = A.fn('emptyProgress')();
  const Bp = { ...empty, points: 100, earned: 100, history: [{ id: 'h1', t: 1, goal: 'g', result: 'done', points: 100 }] };
  const Lp = { ...Bp, points: 70, earned: 100, redeemed: 30 };
  const Rp = { ...Bp, points: 120, earned: 120, history: [...Bp.history, { id: 'h2', t: 2, goal: 'g2', result: 'done', points: 20 }] };
  const M = merge(Bp, Lp, Rp);
  ok(M.points === 90 && M.earned === 120 && M.history.length === 2, 'M1 3-way merge adds both sides\' changes', { points: M.points, earned: M.earned, h: M.history.length });
  const M2 = merge(Bp, { ...Bp, points: 0 }, { ...Bp, points: 0 });
  ok(M2.points >= 0, 'M2 points never go below zero');

  // ================= 1.5.1: add / restore points, backup =================
  {
    const h2 = makeHelper();
    const P = makeBrowser('Chrome', h2);
    await P.setup();
    const Q = makeBrowser('Edge', h2);
    await Q.setup();
    await P.fn('syncProgress')(); await Q.fn('syncProgress')();
    let x = await P.msg({ type: 'addPoints', pin: '0000', points: 100 });
    ok(!x.ok && !((P.store.progress || {}).points), 'R1 adding points needs the parent PIN', x);
    const tg0 = P.telegram.length;
    x = await P.msg({ type: 'addPoints', pin: '1234', points: 250, reason: 'Points from before the update', countLevel: true });
    await wait(20);
    const pp = P.store.progress;
    ok(x.ok && pp.points === 250 && pp.earned === 250 && pp.history.some(h => h.result === 'added' && h.points === 250 && h.goal === 'Points from before the update'), 'R2 added points go to balance, level and history', { x, p: pp.points, e: pp.earned });
    ok(P.telegram.slice(tg0).some(m => /added 250 points/.test(m.text || '')), 'R3 parent gets a Telegram note about added points');
    x = await P.msg({ type: 'addPoints', pin: '1234', points: 50, countLevel: false });
    ok(x.ok && P.store.progress.points === 300 && P.store.progress.earned === 250, 'R4 points can be added without counting toward the level', { p: P.store.progress.points, e: P.store.progress.earned });
    x = await P.msg({ type: 'addPoints', pin: '1234', streakDays: 6 });
    ok(x.ok && P.store.progress.streak.count === 6 && P.store.progress.streak.lastDay < P.fn('dayStr')(clock.t), 'R5 streak can be set on its own, and studying today carries it on', P.store.progress.streak);
    x = await P.msg({ type: 'addPoints', pin: '1234', points: -20 });
    ok(!x.ok && P.store.progress.points === 300, 'R6 negative or empty amounts are refused', x);
    await wait(500);
    await P.fn('syncProgress')(); await Q.fn('syncProgress')();
    ok(Q.store.progress.points === 300 && Q.store.progress.streak.count === 6, 'R7 added points reach the other browsers', { q: Q.store.progress.points });

    // Backup and restore into a fresh install with no helper.
    x = await P.msg({ type: 'exportProgress', pin: '1234' });
    ok(x.ok && x.file.app === 'StudySentry' && x.file.progress.points === 300, 'R8 backup file holds the points', x.file && x.file.progress && x.file.progress.points);
    const file = JSON.parse(JSON.stringify(x.file));
    const F = makeBrowser('Chrome', null);
    await F.setup();
    let y = await F.msg({ type: 'importProgress', pin: '0000', data: file });
    ok(!y.ok, 'R9 restoring needs the parent PIN');
    y = await F.msg({ type: 'importProgress', pin: '1234', data: file });
    ok(y.ok && F.store.progress.points === 300 && F.store.progress.earned === 250 && F.store.progress.streak.count === 6 && F.store.progress.history.some(h => h.result === 'restored'), 'R10 a backup restores points, level, streak and history', { y });
    y = await F.msg({ type: 'importProgress', pin: '1234', data: { hello: 1 } });
    ok(!y.ok && F.store.progress.points === 300, 'R11 a file that is not a backup is refused', y);
    const bad = JSON.parse(JSON.stringify(file)); bad.progress.points = -500; bad.progress.history.push({ goal: '<b>x</b>', points: 'abc' }); bad.progress.pending = { evil: 1 };
    y = await F.msg({ type: 'importProgress', pin: '1234', data: bad });
    ok(y.ok && F.store.progress.points === 0 && F.store.progress.pending === null && F.store.progress.history.every(h => typeof h.points === 'number'), 'R12 bad values in a backup are cleaned', F.store.progress.points);
  }

  // ================= settings =================
  r = await A.msg({ type: 'saveSettings', pin: '1234', settings: { presenceVideoMinutes: 0, maxSessionMinutes: 2, goalTemplates: ['  Maths | Do ___  ', ''] } });
  const s = A.store.settings;
  ok(r.ok && s.presenceVideoMinutes >= 1 && s.maxSessionMinutes >= 15 && s.goalTemplates.length === 1, 'O1 settings are sanitised', { p: s.presenceVideoMinutes, m: s.maxSessionMinutes, t: s.goalTemplates });

  console.log(results.join('\n'));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log(results.join('\n')); console.error(e); process.exit(1); });
