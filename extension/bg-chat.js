// StudySentry 1.6: messages between the parent (on Telegram) and the child (in the browser).
//
// Several computers can share one Telegram bot (one per child), and each computer decides on
// its own whether a parent message is for its child:
//   1. "/to Name …" or "@Name …"            → only that child.   "@all" / "/all" → every child.
//   2. A reply to one of the bot's messages → the computer that sent that message
//                                             (or, for older messages, the child named in it).
//   3. Anything else                        → every child (with one child, that's simply him or her).
// Loaded by background.js with importScripts; the routing helpers have no browser dependencies.

const CHAT_LOG_MAX = 200;           // messages kept on this computer
const CHAT_TEXT_MAX = 500;          // longest message the child can send
const CHAT_RATE = { n: 8, ms: 10 * 60000 };   // at most 8 child messages in 10 minutes
const CHAT_TOAST_MS = 2 * 3600000;  // a parent message still pops up on pages for 2 hours until he taps "Got it"
const CHAT_MAX_AGE_MS = 12 * 3600000; // older parent messages are not delivered
const SENT_KEEP_MS = 3 * 24 * 3600000;
const ALL_WORDS = new Set(['all', 'everyone', 'everybody', 'kids', 'both', 'children']);

// ---------- routing (pure) ----------
function chatNorm(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
}
function chatNameKeys(childName) {
  const words = String(childName || '').trim().split(/\s+/).filter(Boolean);
  return new Set([chatNorm(childName), chatNorm(words[0])].filter(Boolean));
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function mentionsName(text, childName) {
  const first = String(childName || '').trim().split(/\s+/)[0];
  if (!first || !text) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(first)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

// "/to Aarav come down", "@Aarav: come down", "@all dinner!", "/all dinner" → { to, body }
function parseAddress(text) {
  const t = String(text || '').trim();
  let m = t.match(/^\/to(?:@\w+)?\s+([^\s:,]+)[\s:,-]*([\s\S]*)$/i);
  if (m) return { to: ALL_WORDS.has(chatNorm(m[1])) ? 'all' : m[1], body: m[2].trim() };
  m = t.match(/^\/all(?:@\w+)?(?:\s+|$)([\s\S]*)$/i);
  if (m) return { to: 'all', body: m[1].trim() };
  m = t.match(/^@([^\s:,]+)[\s:,-]*([\s\S]*)$/);
  if (m) return { to: ALL_WORDS.has(chatNorm(m[1])) ? 'all' : m[1], body: m[2].trim() };
  return { to: null, body: t };
}

// m: a Telegram message from the parent's chat. ctx: { childName, sentIds: Set of message ids this computer sent }
// → { mine, body, why }
function routeParentMessage(m, ctx) {
  const text = (m && (m.text || m.caption)) || '';
  if (!text.trim()) return { mine: false, why: 'no-text' };
  const addr = parseAddress(text);
  if (!addr.to && text.trim().startsWith('/')) return { mine: false, why: 'command' };
  if (addr.to === 'all') return addr.body ? { mine: true, body: addr.body, why: 'all' } : { mine: false, why: 'empty' };
  if (addr.to) {
    const keys = chatNameKeys(ctx.childName);
    const mine = keys.has(chatNorm(addr.to));
    return mine && addr.body ? { mine: true, body: addr.body, why: 'named' } : { mine: false, why: mine ? 'empty' : 'named-other' };
  }
  const r = m.reply_to_message;
  if (r && r.from && r.from.is_bot) {
    if (ctx.sentIds && ctx.sentIds.has(Number(r.message_id))) return { mine: true, body: addr.body, why: 'reply' };
    if (mentionsName(r.text || r.caption || '', ctx.childName)) return { mine: true, body: addr.body, why: 'reply-name' };
    return { mine: false, why: 'reply-other' };
  }
  return { mine: true, body: addr.body, why: 'everyone' };
}

function chatEnabled(settings) {
  return !!(settings && settings.consentAt && settings.tgToken && settings.tgChatId && settings.parentChat !== false);
}

// ---------- state on this computer ----------
let chatQueue = Promise.resolve();
function withChat(fn) {
  const run = chatQueue.then(fn);
  chatQueue = run.catch(() => {});
  return run;
}
async function getChat() {
  const { chat } = await chrome.storage.local.get('chat');
  return { log: [], sent: {}, childTimes: [], ...(chat || {}) };
}
async function saveChat(c) {
  c.log = c.log.slice(-CHAT_LOG_MAX);
  const now = Date.now();
  for (const [id, t] of Object.entries(c.sent)) if (now - t > SENT_KEEP_MS) delete c.sent[id];
  c.childTimes = c.childTimes.filter(t => now - t < CHAT_RATE.ms);
  await chrome.storage.local.set({ chat: c });
}

// Messages you sent before messages were switched on here are not delivered.
function initChat() {
  return withChat(async () => {
    const c = await getChat();
    if (!c.since) { c.since = Date.now(); await saveChat(c); }
  });
}

// Every message this computer sends to Telegram is remembered, so a reply to it comes back here.
function rememberSent(messageId) {
  if (!messageId) return;
  return withChat(async () => {
    const c = await getChat();
    c.sent[messageId] = Date.now();
    await saveChat(c);
  });
}

function chatView(e) {
  return { id: e.id, dir: e.dir, text: e.text, t: e.t, seen: !!e.seen, acked: !!e.acked, replyTo: e.replyTo || null };
}

// One parent message from getUpdates. Returns the stored entry when it is for this child.
async function receiveParentMessage(m, settings) {
  if (!m || !m.chat || String(m.chat.id) !== String(settings.tgChatId)) return null;
  if (m.from && m.from.is_bot) return null;
  const sentAt = (m.date || 0) * 1000;
  const entry = await withChat(async () => {
    const c = await getChat();
    if (!c.since) { c.since = Date.now(); await saveChat(c); }
    if (sentAt < c.since - 5000 || Date.now() - sentAt > CHAT_MAX_AGE_MS) return null;
    if (c.log.some(e => e.dir === 'in' && e.tgId === m.message_id)) return null;
    const route = routeParentMessage(m, { childName: settings.childName, sentIds: new Set(Object.keys(c.sent).map(Number)) });
    if (!route.mine) return null;
    const e = { id: 'p' + m.message_id, dir: 'in', tgId: m.message_id, text: String(route.body).slice(0, 2000), t: sentAt || Date.now(), why: route.why };
    c.log.push(e);
    await saveChat(c);
    return e;
  });
  if (entry) showParentMessage(entry);
  return entry;
}

// Put the message in front of him: a card on the page he's looking at, or the Messages page.
async function showParentMessage(entry) {
  const msg = { type: 'parentMessage', message: chatView(entry) };
  try { chrome.runtime.sendMessage(msg, () => void chrome.runtime.lastError); } catch (e) {}
  if (Date.now() - entry.t > 30 * 60000) return;   // old news: waits in Messages
  let tab = null;
  try { [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); } catch (e) {}
  const url = (tab && (tab.url || tab.pendingUrl)) || '';
  if (tab && /^https?:/.test(url)) {
    try { const r = await chrome.tabs.sendMessage(tab.id, msg); if (r && r.shown) return; } catch (e) {}
  }
  if (url.startsWith(chrome.runtime.getURL('messages.html'))) return;
  if (!tab) return;   // no browser window open: the card shows on the next page he opens
  const all = await chrome.tabs.query({});
  const open = all.find(t => (t.url || t.pendingUrl || '').startsWith(chrome.runtime.getURL('messages.html')));
  if (open) chrome.tabs.update(open.id, { active: true });
  else chrome.tabs.create({ url: chrome.runtime.getURL('messages.html') });
}

function react(tgId, emoji) {
  return tgApi('setMessageReaction', { message_id: tgId, reaction: [{ type: 'emoji', emoji }] });
}

// He has seen these parent messages (card shown or Messages page open) → 👀 for you.
async function markSeen(ids) {
  const newly = await withChat(async () => {
    const c = await getChat();
    const out = [];
    for (const e of c.log) if (e.dir === 'in' && !e.seen && (!ids || ids.includes(e.id))) { e.seen = Date.now(); out.push(e); }
    if (out.length) await saveChat(c);
    return out;
  });
  for (const e of newly) if (!e.acked) react(e.tgId, '👀');
  return newly.length;
}

// He tapped "Got it" → 👍 for you.
async function ackMessage(id) {
  const e = await withChat(async () => {
    const c = await getChat();
    const x = c.log.find(y => y.dir === 'in' && y.id === id);
    if (!x || x.acked) return null;
    x.acked = Date.now(); x.seen = x.seen || x.acked;
    await saveChat(c);
    return x;
  });
  if (e) react(e.tgId, '👍');
  return !!e;
}

async function sendChildMessage(text, replyToId, settings) {
  text = String(text || '').replace(/\s+$/g, '').trim();
  if (!chatEnabled(settings)) return { ok: false, error: 'Messages are not switched on. A parent can turn them on in Parent settings.' };
  if (!text) return { ok: false, error: 'Type a message first.' };
  if (text.length > CHAT_TEXT_MAX) return { ok: false, error: `That's too long — please keep it under ${CHAT_TEXT_MAX} characters.` };
  const prep = await withChat(async () => {
    const c = await getChat();
    const now = Date.now();
    c.childTimes = c.childTimes.filter(t => now - t < CHAT_RATE.ms);
    if (c.childTimes.length >= CHAT_RATE.n) return { error: 'You sent a lot of messages just now. Please wait a few minutes.' };
    c.childTimes.push(now);
    await saveChat(c);
    // Answer the parent message he picked, or the latest one from the last 6 hours.
    const ins = c.log.filter(e => e.dir === 'in');
    const target = (replyToId && ins.find(e => e.id === replyToId)) || ins.filter(e => now - e.t < 6 * 3600000).pop() || null;
    return { target, firstTime: !ins.length };
  });
  if (prep.error) return { ok: false, error: prep.error };
  const hint = prep.firstTime ? `\n\n↩️ Reply to this message to answer ${settings.childName}.` : '';
  const r = await sendTelegram(`💬 ${settings.childName}: ${text}${hint}`, prep.target ? { reply_to_message_id: prep.target.tgId, allow_sending_without_reply: true } : undefined);
  if (!r.ok) {
    await withChat(async () => { const c = await getChat(); c.childTimes.pop(); await saveChat(c); });
    return { ok: false, error: 'Could not send: ' + (r.error || 'Telegram error') };
  }
  const entry = await withChat(async () => {
    const c = await getChat();
    const e = { id: 'c' + r.result.message_id, dir: 'out', tgId: r.result.message_id, text, t: Date.now(), replyTo: prep.target ? prep.target.id : null };
    c.log.push(e);
    await saveChat(c);
    return e;
  });
  if (prep.target) await markSeen([prep.target.id]);
  return { ok: true, message: chatView(entry) };
}

async function chatStatus(settings) {
  const c = await getChat();
  const now = Date.now();
  const unread = c.log.filter(e => e.dir === 'in' && !e.acked && !e.seen).length;
  const pending = c.log.filter(e => e.dir === 'in' && !e.acked && now - e.t < CHAT_TOAST_MS).pop() || null;
  return {
    ok: true, enabled: chatEnabled(settings), childName: settings.childName, parentName: settings.parentName || 'Parent',
    unread, pending: pending ? chatView(pending) : null, log: c.log.map(chatView)
  };
}

if (typeof module !== 'undefined') module.exports = { parseAddress, routeParentMessage, mentionsName, chatNorm };
