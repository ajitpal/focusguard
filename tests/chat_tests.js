// StudySentry 1.6 tests: two-way messages between the parent (Telegram) and the child (browser).
//   node tests/chat_tests.js
// Runs the real background scripts in Node. Several fake computers share ONE fake Telegram bot,
// which keeps updates until a computer confirms them with getUpdates?offset=…, like the real one.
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
const clock = { t: Date.UTC(2026, 11, 13, 12, 0, 0) };
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(clock.t); }
  static now() { return clock.t; }
}
const PARENT_CHAT = 42;

// ---------- one fake Telegram bot ----------
function makeBot() {
  const bot = { updates: [], confirmed: 0, nextUpdate: 1, nextMsg: 1000, sent: [], reactions: [], calls: [] };
  bot.handle = (computer, method, body, query) => {
    bot.calls.push({ computer, method, ...body });
    if (method === 'getUpdates') {
      const off = Number(query.get('offset') || 0);
      if (off > bot.confirmed) bot.confirmed = off;
      return { ok: true, result: JSON.parse(JSON.stringify(bot.updates.filter(u => u.update_id >= bot.confirmed))) };
    }
    if (method === 'sendMessage') {
      const m = { message_id: ++bot.nextMsg, computer, from: { id: 1, is_bot: true }, ...body };
      bot.sent.push(m);
      return { ok: true, result: { message_id: m.message_id } };
    }
    if (method === 'setMessageReaction') { bot.reactions.push({ computer, id: body.message_id, emoji: body.reaction[0].emoji }); return { ok: true, result: true }; }
    return { ok: true, result: true };
  };
  // The parent writes in the bot chat. replyTo: a message the bot sent (from bot.sent) or a plain {message_id, text, from}.
  bot.parent = (text, { replyTo, chat = PARENT_CHAT, at } = {}) => {
    const m = { message_id: ++bot.nextMsg, date: Math.floor((at || clock.t) / 1000), chat: { id: chat, type: 'private' }, from: { id: chat, is_bot: false }, text };
    if (replyTo) m.reply_to_message = { message_id: replyTo.message_id, from: replyTo.from || { id: 1, is_bot: true }, text: replyTo.text };
    bot.updates.push({ update_id: bot.nextUpdate++, message: m });
    return m;
  };
  bot.tap = (decisionId, act) => bot.updates.push({ update_id: bot.nextUpdate++, callback_query: { id: 'cq' + bot.nextUpdate, data: `fg:${decisionId}:${act}`, message: { chat: { id: PARENT_CHAT } } } });
  return bot;
}

// ---------- one fake browser on one computer ----------
function makeBrowser(name, bot, { childName = 'Arjun', activeUrl = 'https://www.khanacademy.org/math', settings = {} } = {}) {
  const store = {}, alarms = {};
  const listeners = { alarm: [], message: [], tabUpdated: [], installed: [], startup: [], windowCreated: [], tabRemoved: [], activated: [] };
  const tabs = activeUrl ? [{ id: 1, url: activeUrl, active: true }] : [];
  const b = { name, store, alarms, tabs, cards: [], pageBroadcasts: [] };
  const ev = list => ({ addListener: fn => listeners[list].push(fn), removeListener() {}, hasListener: () => false });
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const chrome = {
    runtime: {
      id: 'abcdefghijklmnopabcdefghijklmnop', lastError: undefined,
      getURL: p => 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/' + p,
      onMessage: ev('message'), onInstalled: ev('installed'), onStartup: ev('startup'),
      sendMessage: (m, cb) => { b.pageBroadcasts.push(clone(m)); if (cb) cb(); },
      sendNativeMessage: (h, m, cb) => setTimeout(() => { chrome.runtime.lastError = { message: 'Specified native messaging host not found.' }; cb(undefined); chrome.runtime.lastError = undefined; }, 1)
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
      get: async n => alarms[n], onAlarm: ev('alarm')
    },
    tabs: {
      create: async o => { tabs.forEach(t => { t.active = false; }); const t = { id: tabs.length + 1, url: o.url, active: true }; tabs.push(t); return t; },
      query: async q => tabs.filter(t => !q || !q.active || t.active).map(t => ({ ...t })),
      update: async (id, o) => { const t = tabs.find(x => x.id === id); if (t) Object.assign(t, o); return t; },
      remove: async () => {}, get: async id => tabs.find(x => x.id === id),
      // The content script on a web page shows the card.
      sendMessage: async (id, m) => {
        const t = tabs.find(x => x.id === id);
        if (!t || !/^https?:/.test(t.url)) throw new Error('Could not establish connection. Receiving end does not exist.');
        if (m.type === 'parentMessage') { b.cards.push(clone(m.message)); return { shown: true }; }
        return {};
      },
      onUpdated: ev('tabUpdated'), onRemoved: ev('tabRemoved'), onActivated: ev('activated')
    },
    windows: { onCreated: ev('windowCreated'), getAll: async () => [] },
    idle: { queryState: async () => 'active', setDetectionInterval() {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} }
  };
  const fetchFake = async (url, opts) => {
    const u = new URL(url);
    const method = u.pathname.split('/').pop();
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    const r = bot.handle(name, method, body, u.searchParams);
    return { json: async () => r };
  };
  const ctx = {
    chrome, fetch: fetchFake, console, setTimeout, clearTimeout, setInterval, clearInterval,
    crypto: webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams, Date: FakeDate,
    navigator: { userAgent: 'Mozilla/5.0 Chrome/131', userAgentData: { brands: [{ brand: 'Google Chrome' }] } }
  };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ctx.importScripts = (...files) => { for (const f of files) vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx, { filename: f }); };
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  b.fn = n => vm.runInContext(n, ctx);
  b.msg = (m, sender) => b.fn('handleMessage')(m, sender || { tab: { id: 1, active: true } });
  b.alarm = async n => { for (const l of listeners.alarm) await l({ name: n }); };
  b.setup = async () => {
    const pinHash = await b.fn('sha256')('1234');
    store.settings = { consentAt: 1, pinHash, childName, tgToken: 'T', tgChatId: String(PARENT_CHAT), notifyNewLinks: false, ...settings };
  };
  b.poll = async () => { clock.t += 13000; await b.fn('pollTelegram')(); await wait(5); };
  b.inbox = () => ((store.chat || {}).log || []).filter(e => e.dir === 'in').map(e => e.text);
  return b;
}

(async () => {
  // ================= routing rules (pure) =================
  const R = {};
  vm.createContext(R);
  vm.runInContext(fs.readFileSync(path.join(EXT, 'bg-chat.js'), 'utf8'), R);
  const parse = vm.runInContext('parseAddress', R);
  const route = vm.runInContext('routeParentMessage', R);
  const pa = t => JSON.parse(JSON.stringify(parse(t)));
  ok(JSON.stringify(pa('@Aarav come down')) === JSON.stringify({ to: 'Aarav', body: 'come down' }), 'P1 "@Name text" is addressed', pa('@Aarav come down'));
  ok(pa('@Aarav: come down').body === 'come down' && pa('@aarav, come down').to === 'aarav', 'P2 "@Name:" and "@name," work too');
  ok(pa('/to Diya dinner').to === 'Diya' && pa('/to@StudyBot Diya: dinner').body === 'dinner', 'P3 "/to Name" works, also with the bot\'s name');
  ok(pa('@all lunch!').to === 'all' && pa('/all lunch').to === 'all' && pa('@everyone hi').to === 'all' && pa('/to both hi').to === 'all', 'P4 @all, /all, @everyone and /to both go to everyone');
  ok(pa('Dinner is ready').to === null, 'P5 a plain message is not addressed');
  const ctx = (n, ids) => ({ childName: n, sentIds: new Set(ids || []) });
  ok(route({ text: '@Siddharth hi' }, ctx('Siddhārth Pal')).mine && !route({ text: '@Siddharth hi' }, ctx('Diya')).mine, 'P6 names match without accents and by first name');
  ok(!route({ text: '/start' }, ctx('Aarav')).mine && !route({ text: '@Aarav' }, ctx('Aarav')).mine, 'P7 bot commands and empty messages are ignored');
  ok(route({ text: 'ok', reply_to_message: { message_id: 5, from: { is_bot: true }, text: '🔗 Diya opened x.com' } }, ctx('Diya')).mine &&
     !route({ text: 'ok', reply_to_message: { message_id: 5, from: { is_bot: true }, text: '🔗 Diya opened x.com' } }, ctx('Aarav')).mine, 'P8 a reply to an older alert goes to the child named in it');
  ok(!route({ text: 'ok', reply_to_message: { message_id: 5, from: { is_bot: true }, text: 'Alien video' } }, ctx('Ali')).mine, 'P9 a name inside another word does not count');
  ok(route({ text: 'ok', reply_to_message: { message_id: 7, from: { is_bot: false }, text: 'my own note' } }, ctx('Aarav')).mine, 'P10 a reply to your own message counts as a plain message (everyone)');

  // ================= one child =================
  {
    const bot = makeBot();
    const A = makeBrowser('Chrome', bot, { childName: 'Arjun' });
    await A.setup();
    bot.parent('/start', { at: clock.t - 3600000 });            // from setting up the bot, long ago
    await A.poll();
    ok(A.store.chat && A.store.chat.since && !A.inbox().length, 'C1 old messages from before messages were switched on are not delivered', A.inbox());
    ok('tgPoll' in A.alarms, 'C2 the bot is checked even when no button is waiting');

    // First message from the child: teaches you how to answer.
    let r = await A.msg({ type: 'chatSend', text: 'Can I watch one cricket video?' });
    const first = bot.sent[bot.sent.length - 1];
    ok(r.ok && first.text.startsWith('💬 Arjun: Can I watch one cricket video?') && /Reply to this message to answer Arjun/.test(first.text), 'C3 child message reaches Telegram with his name and a how-to-answer line', first.text);

    const pm = bot.parent('After you finish maths. 20 min left!', { replyTo: first });
    await A.poll();
    ok(A.inbox().join() === 'After you finish maths. 20 min left!', 'C4 your reply reaches him', A.inbox());
    ok(A.cards.length === 1 && A.cards[0].text === 'After you finish maths. 20 min left!', 'C5 it pops up as a card on the page he is looking at');
    await A.poll(); await A.poll();
    ok(A.inbox().length === 1 && A.cards.length === 1, 'C6 seen again by the next polls, but delivered only once', A.inbox().length);

    r = await A.msg({ type: 'chatPending' });
    ok(r.pending && r.pending.text.startsWith('After you finish') && r.parentName === 'Parent', 'C7 every page he opens shows it until he taps "Got it"');
    await A.msg({ type: 'chatSeen', ids: [r.pending.id] }); await wait(10);
    ok(bot.reactions.some(x => x.id === pm.message_id && x.emoji === '👀'), 'C8 you see 👀 when he has seen it', bot.reactions);
    await A.msg({ type: 'chatSeen', ids: [r.pending.id] }); await wait(10);
    ok(bot.reactions.filter(x => x.emoji === '👀').length === 1, 'C9 👀 is sent once');
    await A.msg({ type: 'chatAck', id: r.pending.id }); await wait(10);
    ok(bot.reactions.some(x => x.id === pm.message_id && x.emoji === '👍') && !(await A.msg({ type: 'chatPending' })).pending, 'C10 "Got it" sends 👍 and the card stops showing');

    r = await A.msg({ type: 'chatSend', text: 'OK 👍' });
    const second = bot.sent[bot.sent.length - 1];
    ok(r.ok && second.reply_to_message_id === pm.message_id && !/Reply to this message/.test(second.text), 'C11 his answer is threaded under your message, without the how-to line', second);

    // A plain message (no reply, no @name) goes to the only child.
    bot.parent('Dinner in 10 minutes');
    await A.poll();
    ok(A.inbox().includes('Dinner in 10 minutes'), 'C12 a plain message reaches the only child');

    // Not from your chat, or from a bot: ignored.
    bot.parent('hello from a stranger', { chat: 999 });
    await A.poll();
    ok(!A.inbox().includes('hello from a stranger'), 'C13 messages from any other chat are ignored');

    // Limits on what he can send.
    r = await A.msg({ type: 'chatSend', text: '   ' });
    ok(!r.ok, 'C14 an empty message is refused');
    r = await A.msg({ type: 'chatSend', text: 'x'.repeat(501) });
    ok(!r.ok && /too long/.test(r.error), 'C15 a very long message is refused');
    let sent = 2;
    for (let i = 0; i < 10; i++) { r = await A.msg({ type: 'chatSend', text: 'please ' + i }); if (r.ok) sent++; }
    ok(sent === 8 && !r.ok && /wait a few minutes/.test(r.error), 'C16 at most 8 messages in 10 minutes', sent);
    clock.t += 11 * 60000;
    r = await A.msg({ type: 'chatSend', text: 'ok now?' });
    ok(r.ok, 'C17 he can write again after 10 minutes');

    // He is on a page with no card (browser settings page): the Messages page opens instead.
    A.tabs.length = 0; A.tabs.push({ id: 1, url: 'chrome://settings', active: true });
    bot.parent('Phone call for you');
    await A.poll();
    ok(A.tabs.some(t => t.url.endsWith('messages.html') && t.active), 'C18 when no card can show, the Messages page opens', A.tabs);
    bot.parent('Second note');
    await A.poll();
    ok(A.tabs.filter(t => t.url.endsWith('messages.html')).length === 1, 'C19 and it does not open twice');

    // Status for the popup.
    const st = await A.msg({ type: 'getStatus' });
    ok(st.chatOn && st.chatUnread >= 2, 'C20 the popup shows how many new messages there are', { on: st.chatOn, n: st.chatUnread });
    const log = await A.msg({ type: 'chatGet' });
    ok(log.ok && log.log.length >= 6 && log.log.every(m => !('tgId' in m)), 'C21 the Messages page gets the history', log.log.length);

    // Switched off.
    await A.msg({ type: 'saveSettings', pin: '1234', settings: { parentChat: false } });
    bot.parent('are you there?');
    await A.poll();
    r = await A.msg({ type: 'chatSend', text: 'hi' });
    ok(!A.inbox().includes('are you there?') && !r.ok && !('tgPoll' in A.alarms), 'C22 with messages off nothing is delivered or sent, and the bot is not checked', { alarm: 'tgPoll' in A.alarms, r });
  }

  // ================= two children on two computers, one bot =================
  {
    const bot = makeBot();
    const A = makeBrowser('Aarav-PC', bot, { childName: 'Aarav' });
    const D = makeBrowser('Diya-PC', bot, { childName: 'Diya' });
    await A.setup(); await D.setup();
    const both = async () => { await A.poll(); await D.poll(); };
    await both();

    await A.msg({ type: 'chatSend', text: 'I finished maths' });
    const fromA = bot.sent[bot.sent.length - 1];
    await D.msg({ type: 'chatSend', text: 'Can I go to Riya\'s house?' });
    const fromD = bot.sent[bot.sent.length - 1];

    bot.parent('Well done! Now science.', { replyTo: fromA });
    bot.parent('Yes, back by 6.', { replyTo: fromD });
    await both();
    ok(A.inbox().join('|') === 'Well done! Now science.' && D.inbox().join('|') === 'Yes, back by 6.', 'K1 a reply to a child\'s message reaches only that child', { A: A.inbox(), D: D.inbox() });
    ok(A.cards.length === 1 && D.cards.length === 1, 'K2 each child gets only their own card');

    bot.parent('@Diya please come downstairs');
    bot.parent('/to Aarav: switch off the fan');
    await both();
    ok(D.inbox().includes('please come downstairs') && !A.inbox().some(t => /downstairs/.test(t)), 'K3 "@Diya …" reaches only Diya, without the @Diya', { A: A.inbox(), D: D.inbox() });
    ok(A.inbox().includes('switch off the fan') && !D.inbox().some(t => /fan/.test(t)), 'K4 "/to Aarav …" reaches only Aarav');

    bot.parent('@all lunch is ready');
    bot.parent('Lights off at 10 tonight');
    await both();
    ok(A.inbox().includes('lunch is ready') && D.inbox().includes('lunch is ready'), 'K5 "@all …" reaches both');
    ok(A.inbox().includes('Lights off at 10 tonight') && D.inbox().includes('Lights off at 10 tonight'), 'K6 a plain message reaches both');

    // A reply to an alert one computer sent (not a chat message).
    await A.fn('sendTelegram')('🔗 Aarav opened wikipedia.org');
    const alertA = bot.sent[bot.sent.length - 1];
    bot.parent('Good, keep reading', { replyTo: alertA });
    await both();
    ok(A.inbox().includes('Good, keep reading') && !D.inbox().includes('Good, keep reading'), 'K7 a reply to an alert goes to the computer that sent the alert');

    // A reply to an alert sent before this update (no record of it): goes by the name in it.
    bot.parent('No games now', { replyTo: { message_id: 7, text: '⚠️ Diya is trying to open poki.com' } });
    await both();
    ok(D.inbox().includes('No games now') && !A.inbox().includes('No games now'), 'K8 a reply to an older alert goes to the child named in it');

    // Diya answers; the thread goes under your message to her.
    const lastToD = D.store.chat.log.filter(e => e.dir === 'in').pop();
    await D.msg({ type: 'chatSend', text: 'OK 👍', replyTo: lastToD.id });
    ok(bot.sent[bot.sent.length - 1].text === '💬 Diya: OK 👍' && bot.sent[bot.sent.length - 1].reply_to_message_id === lastToD.tgId, 'K9 Diya\'s answer comes back with her name, under your message');

    // Allow / Block buttons still work next to messages: a tap only affects the computer that asked.
    for (const B of [A, D]) {
      B.store.session = { active: true, startedAt: clock.t, goal: 'Science chapter 6 light', minutes: 30, allowedItems: [], blockedItems: [], events: [], videos: [] };
    }
    const dec = await A.fn('askParent')({ key: 'poki.com', url: 'https://poki.com/', headline: '⚠️ Aarav is trying to open poki.com' });
    bot.tap(dec.id, 'b');
    await both();
    ok(A.store.session.blockedItems.includes('poki.com') && !(D.store.session.blockedItems || []).includes('poki.com'), 'K10 a Block tap still works, on the right computer only');

    // Both computers keep seeing updates until they are 10 minutes old, then confirm them.
    const before = bot.confirmed;
    clock.t += 11 * 60000;
    await both(); await both();
    ok(bot.confirmed > before && bot.updates.filter(u => u.update_id >= bot.confirmed).length === 0, 'K11 updates are confirmed to Telegram only after 10 minutes', { before, after: bot.confirmed });
    const counts = [A.inbox().length, D.inbox().length];
    await both();
    ok(A.inbox().length === counts[0] && D.inbox().length === counts[1], 'K12 nothing is delivered twice', counts);
  }

  // ================= same child, three browsers on one computer =================
  {
    const bot = makeBot();
    const C = makeBrowser('Chrome', bot, { childName: 'Aarav' });
    const E = makeBrowser('Edge', bot, { childName: 'Aarav', activeUrl: null });
    await C.setup(); await E.setup();
    await C.poll(); await E.poll();
    bot.parent('@Aarav tea time');
    await C.poll(); await E.poll();
    ok(C.inbox().includes('tea time') && E.inbox().includes('tea time') && C.cards.length === 1 && E.tabs.length === 0, 'B1 with several browsers he sees it in each; a browser with no window open waits quietly');
  }

  console.log(results.join('\n'));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log(results.join('\n')); console.error(e); process.exit(1); });
