// StudySentry background service worker
if (typeof importScripts === 'function') importScripts('bg-progress.js', 'goals.js', 'bg-activity.js', 'bg-sync.js', 'bg-chat.js');
// Keeps the study session, decides what is on-topic, sends Telegram alerts with
// Allow / Block buttons, and applies the parent's decision.

const DEFAULT_SETTINGS = {
  childName: 'Student',
  pinHash: '',
  tgToken: '',
  tgChatId: '',
  warnSeconds: 45,
  shortsMode: 'warn',        // distractions: 'warn' = warn then block, 'block' = block immediately
  relevanceCheck: true,      // ask "is this video for your goal?" when the title doesn't match
  maxSelfAllows: 2,
  notifyNewLinks: true,      // Telegram message (with a Block button) for every new site, video and search
  videoApproval: 'notify',
  rewards: null,             // null = use DEFAULT_REWARDS
  rewardNeedsApproval: true, // you confirm "finished" goals on Telegram before the reward is given
  moneyPer100: 0,            // pocket-money value of 100 points (0 = off)
  currency: '₹',
  // ----- 1.5 -----
  maxSessionMinutes: 120,    // he can change the session time up to this
  maxTimeChanges: 3,         // how many time changes per session
  presenceVideoMinutes: 5,   // video playing, no mouse/keyboard for this long → "Still studying?"
  presenceReadMinutes: 3,    // reading a page, no mouse/keyboard for this long → "Still studying?"
  idleEndMinutes: 30,        // no study counted for this long → the session closes
  goalTemplates: null,       // null = DEFAULT_GOAL_TEMPLATES (goals.js)
  sharedSync: true,          // share points with the other browsers when the helper is installed
  // ----- 1.6 -----
  parentChat: true,          // two-way messages: you write to the bot, he reads and answers in the browser
  parentName: 'Parent',      // what he calls you; shown on your messages
  // Searches on Google / YouTube containing these words are treated as distractions
  blockedSearchWords: [
    'game', 'games', 'gaming', 'snake game', 'pacman', 'pac-man', 'solitaire', 'minesweeper', 'tic tac toe',
    'poki', 'crazygames', 'friv', 'roblox', 'minecraft', 'fortnite', 'free fire', 'bgmi', 'pubg', 'gta',
    'meme', 'memes', 'prank', 'pranks', 'funny', 'shorts', 'reels', 'mrbeast'
  ],
  // Distractions are caught even on allowed sites. Format: "site" or "site/path".
  blockedPatterns: [
    'youtube.com/shorts',
    'youtube.com/playables',
    'youtube.com/gaming',
    'youtube.com/feed/trending',
    'youtube.com/feed/explore',
    'youtube.com/feed/storefront',
    'music.youtube.com',
    'google.com/doodles',
    'google.com/fbx'
  ],
  allowlist: [
    'youtube.com', 'youtu.be',
    'google.com', 'google.co.in',
    'wikipedia.org', 'wikimedia.org',
    'khanacademy.org', 'ncert.nic.in', 'cbseacademic.nic.in', 'diksha.gov.in',
    'byjus.com', 'vedantu.com', 'toppr.com', 'physicswallah.live', 'pw.live',
    'wolframalpha.com', 'desmos.com', 'geogebra.org',
    'britannica.com', 'mathsisfun.com', 'brilliant.org', 'coursera.org', 'edx.org',
    'w3schools.com', 'developer.mozilla.org', 'stackoverflow.com', 'github.com',
    'microsoft.com', 'office.com', 'live.com', 'zoom.us'
  ]
};

const STOPWORDS = new Set((
  'the and for with from that this what how why are was you your about into class chapter ' +
  'video lecture lectures study learn learning notes full part new best easy one shot oneshot ' +
  'complete explained explanation lesson tutorial revision today finish make some will have ' +
  'doing practice question questions'
).split(/\s+/));

// ---------- storage helpers ----------
async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  if (!s.rewards || !s.rewards.length) s.rewards = DEFAULT_REWARDS;
  if (!s.goalTemplates || !s.goalTemplates.length) s.goalTemplates = DEFAULT_GOAL_TEMPLATES;
  return s;
}
async function saveSettings(patch) {
  const s = await getSettings();
  await chrome.storage.local.set({ settings: { ...s, ...patch } });
}
async function getSession() {
  const { session } = await chrome.storage.local.get('session');
  return session || null;
}
async function saveSession(session) {
  await chrome.storage.local.set({ session });
}
async function getUnlockUntil() {
  const { unlockUntil } = await chrome.storage.local.get('unlockUntil');
  return unlockUntil || 0;
}
// Parent's lasting lists (survive across sessions)
async function getLists() {
  const { blockedLinks, alwaysAllowed } = await chrome.storage.local.get(['blockedLinks', 'alwaysAllowed']);
  return { blocked: (blockedLinks || []).map(b => b.key), always: alwaysAllowed || [] };
}

async function getDecisions() {
  const { decisions } = await chrome.storage.local.get('decisions');
  return decisions || [];
}
async function saveDecisions(decisions) {
  await chrome.storage.local.set({ decisions: decisions.slice(-60) });
}

// ---------- helpers ----------
function normHost(h) {
  return (h || '').toLowerCase().trim()
    .replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').replace(/^m\./, '');
}
function hostMatches(host, list) {
  host = normHost(host);
  return (list || []).some(d => {
    d = normHost(d);
    return d && (host === d || host.endsWith('.' + d));
  });
}
function patternMatches(u, pattern) {
  pattern = (pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (!pattern) return false;
  const slash = pattern.indexOf('/');
  const pHost = slash < 0 ? pattern : pattern.slice(0, slash);
  const pPath = slash < 0 ? '' : pattern.slice(slash).replace(/\/+$/, '');
  if (!hostMatches(u.hostname, [pHost])) return false;
  if (!pPath) return true;
  const path = u.pathname.toLowerCase().replace(/\/+$/, '');
  return path === pPath || path.startsWith(pPath + '/');
}
function pathKey(u) {
  return normHost(u.hostname) + u.pathname.replace(/\/+$/, '');
}
function searchQuery(u) {
  const host = normHost(u.hostname);
  if (hostMatches(host, ['youtube.com']) && u.pathname === '/results') return u.searchParams.get('search_query') || '';
  if (/^google\.[a-z.]+$/.test(host) && u.pathname === '/search') return u.searchParams.get('q') || '';
  return null;
}
function searchKey(u) {
  const q = searchQuery(u);
  return q === null ? null : normHost(u.hostname) + '/search?q=' + q.toLowerCase().trim().replace(/\s+/g, ' ');
}
function searchIsDistraction(q, words) {
  const text = ' ' + (q || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
  return (words || []).some(w => {
    const ww = (w || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return ww && text.includes(' ' + ww + ' ');
  });
}

function describe(u) {
  const host = normHost(u.hostname);
  const p = u.pathname.toLowerCase();
  if (host.endsWith('youtube.com')) {
    if (host.startsWith('music.')) return 'YouTube Music';
    if (p.startsWith('/shorts')) return 'a YouTube Short';
    if (p.startsWith('/playables')) return 'a YouTube Playables game';
    if (p.startsWith('/gaming')) return 'YouTube Gaming';
    if (p.startsWith('/feed/trending') || p.startsWith('/feed/explore')) return 'YouTube Trending/Explore';
  }
  const q = searchQuery(u);
  if (q !== null && q) return `a search for "${q}"`;
  if (host.endsWith('youtube.com') && p === '/watch') return 'a YouTube video';
  if (host.endsWith('google.com') && (p.startsWith('/doodles') || p.startsWith('/fbx'))) return 'a Google Doodle game';
  return host;
}
function tokens(text) {
  return (text || '').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length >= 3 && !STOPWORDS.has(w));
}
function titleMatchesGoal(title, session) {
  const goalWords = tokens([session.goal, session.subject].join(' '));
  const titleWords = tokens(title);
  if (!goalWords.length) return true;
  return goalWords.some(g => titleWords.some(t =>
    t === g || (g.length >= 5 && t.startsWith(g.slice(0, 5))) || (t.length >= 5 && g.startsWith(t.slice(0, 5)))
  ));
}
function minutesLeft(session, activity) {
  return Math.max(0, Math.round(remainingMs(session, activity) / 60000));
}
function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function extUrl(page, params) {
  const q = new URLSearchParams(params || {}).toString();
  return chrome.runtime.getURL(page) + (q ? '?' + q : '');
}
function keyMatchesUrl(key, url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false;
  if (key.startsWith('yt:')) return hostMatches(u.hostname, ['youtube.com']) && u.searchParams.get('v') === key.slice(3);
  if (key.includes('/search?q=')) return searchKey(u) === key;
  return key === normHost(u.hostname) || key === pathKey(u);
}

// ---------- Telegram ----------
async function tgApi(method, body) {
  const s = await getSettings();
  if (!s.tgToken || !s.tgChatId) {
    await chrome.storage.local.set({ tgStatus: { ok: false, error: 'Telegram is not set up (token or chat ID missing)', at: Date.now() } });
    return { ok: false, error: 'Telegram not configured' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${s.tgToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: s.tgChatId, ...body })
    });
    const data = await res.json();
    if (method === 'sendMessage') {
      if (data.ok && data.result) rememberSent(data.result.message_id);
      await chrome.storage.local.set({ tgStatus: data.ok ? { ok: true, at: Date.now() } : { ok: false, error: data.description || 'Telegram error', at: Date.now() } });
    }
    return data.ok ? { ok: true, result: data.result } : { ok: false, error: data.description || 'Telegram error' };
  } catch (e) {
    if (method === 'sendMessage') await chrome.storage.local.set({ tgStatus: { ok: false, error: 'Network: ' + String(e), at: Date.now() } });
    return { ok: false, error: String(e) };
  }
}
function sendTelegram(text, extra) {
  return tgApi('sendMessage', { text, disable_web_page_preview: true, ...(extra || {}) });
}
function decisionButtons(id, kind, key) {
  if (kind === 'notice') {
    const what = (key || '').startsWith('yt:') ? 'video' : (key || '').includes('/search?q=') ? 'search' : 'site';
    return { inline_keyboard: [[{ text: `⛔ Block this ${what}`, callback_data: `fg:${id}:b` }]] };
  }
  return { inline_keyboard: [
    [{ text: '✅ Allow now', callback_data: `fg:${id}:a` }, { text: '✅ Always allow', callback_data: `fg:${id}:A` }],
    [{ text: '⛔ Block', callback_data: `fg:${id}:b` }]
  ] };
}

// Message the parent with buttons. kind 'request' = Allow / Always / Block, kind 'notice' = Block only.
async function askParent({ key, url, headline, note, kind = 'request', label, brief }) {
  const session = await getSession();
  if (!session) return null;
  const decisions = await getDecisions();
  const open = decisions.find(d => d.key === key && d.sessionStart === session.startedAt && d.status === 'pending');
  if (open) {
    if (note || (kind === 'request' && open.kind === 'notice')) {
      await sendTelegram(`📝 ${note || headline}`, { reply_to_message_id: open.msgId, reply_markup: decisionButtons(open.id, kind, key) });
      if (kind === 'request' && open.kind !== 'request') {
        const fresh = await getDecisions();
        const f = fresh.find(x => x.id === open.id);
        if (f) { f.kind = 'request'; await saveDecisions(fresh); }
      }
    }
    return open;
  }
  const id = Math.random().toString(36).slice(2, 10);
  const text = brief
    ? `${headline}\n${url}`
    : `${headline}\n${url}\nGoal: ${session.goal} · ${minutesLeft(session, await getActivity(session))} min left` + (note ? `\n📝 ${note}` : '');
  const r = await tgApi('sendMessage', { text, reply_markup: decisionButtons(id, kind, key), disable_web_page_preview: kind === 'notice' && !key.startsWith('yt:') });
  const d = { id, key, url, kind, label: labelFor(key, label, session), text, sessionStart: session.startedAt, createdAt: Date.now(), status: 'pending', msgId: r.ok ? r.result.message_id : null };
  const fresh = await getDecisions();
  fresh.push(d);
  await saveDecisions(fresh);
  chrome.alarms.create('tgPoll', { periodInMinutes: 0.5 });
  return d;
}

// A readable name for a key: videos get their title when we know it.
function labelFor(key, fallback, session) {
  if (key && key.startsWith('yt:') && session) {
    const v = (session.videos || []).find(x => 'yt:' + x.id === key);
    if (v && v.title) return `video "${v.title}"`;
  }
  return fallback || key;
}

function isHostKey(key) {
  return key && !key.startsWith('yt:') && !key.includes('/');
}

// action: 'allowed' (this session) | 'always' | 'blocked'. Returns the decision's new status/kind.
async function applyDecision(d, action) {
  const session = await getSession();
  const settings = await getSettings();
  if (session && session.startedAt === d.sessionStart) {
    session.allowedItems = (session.allowedItems || []).filter(k => k !== d.key);
    session.blockedItems = (session.blockedItems || []).filter(k => k !== d.key);
    if (action === 'blocked') {
      session.blockedItems.push(d.key);
      session.extraSites = (session.extraSites || []).filter(h => h !== d.key);
    } else {
      session.allowedItems.push(d.key);
    }
    session.events = session.events || [];
    session.events.push({ t: Date.now(), type: action === 'blocked' ? 'parentBlocked' : 'parentAllowed', host: d.label || d.key });
    await saveSession(session);
    if (action === 'blocked') {
      // Time he spent on what you blocked doesn't count toward his goal.
      const removed = await withActivity(async () => {
        const a = await getActivity(session);
        const ms = removeKeyTime(a, d.key);
        if (ms) await saveActivity(a);
        return ms;
      });
      if (removed >= 30000) d.removedMin = Math.round(removed / 60000);
    }
  }

  // Lasting lists
  const store = await chrome.storage.local.get(['blockedLinks', 'alwaysAllowed']);
  let blockedLinks = store.blockedLinks || [];
  let alwaysAllowed = store.alwaysAllowed || [];
  // "Allow now" is for this session only: a lasting block stays for next time.
  if (action !== 'allowed') {
    blockedLinks = blockedLinks.filter(b => b.key !== d.key);
    alwaysAllowed = alwaysAllowed.filter(k => k !== d.key);
  }
  if (action === 'blocked') {
    const old = (store.blockedLinks || []).find(b => b.key === d.key);
    const niceLabel = labelFor(d.key, d.label, session);
    blockedLinks.push({ key: d.key, label: niceLabel.startsWith('video "') || !old ? niceLabel : old.label, url: d.url, at: Date.now() });
  } else if (action === 'always') {
    if (isHostKey(d.key)) {
      if (!hostMatches(d.key, settings.allowlist)) await saveSettings({ allowlist: [...settings.allowlist, d.key] });
    } else {
      alwaysAllowed.push(d.key);
    }
  }
  await chrome.storage.local.set({ blockedLinks: blockedLinks.slice(-500), alwaysAllowed: alwaysAllowed.slice(-500) });

  const result = {
    allowed: '✅ You allowed this for this session.',
    always: '✅ You always allow this now.',
    blocked: '⛔ You blocked this. He has to ask you before he can open it again.' +
      (d.removedMin ? ` The ${d.removedMin} min he spent on it no longer count.` : '')
  }[action];
  // After an Allow, keep a Block button so you can change your mind later.
  const next = action === 'blocked' ? { status: 'blocked', kind: d.kind } : { status: 'pending', kind: 'notice' };
  if (d.msgId) {
    tgApi('editMessageText', {
      message_id: d.msgId,
      text: d.text + `\n\n${result} (${fmtTime(Date.now())})`,
      disable_web_page_preview: true,
      ...(next.status === 'pending' ? { reply_markup: decisionButtons(d.id, 'notice', d.key) } : {})
    });
  }
  if (action === 'blocked') {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      if (t.url && keyMatchesUrl(d.key, t.url)) {
        chrome.tabs.update(t.id, { url: extUrl('blocked.html', { reason: 'parent', host: d.label || d.key, url: t.url }) });
      }
    }
  }
  return next;
}

// Read button taps. Several browsers can share one bot, so updates are only
// confirmed to Telegram after 10 minutes — that gives every browser a chance to see them.
let pollInFlight = null;
function pollTelegram() {
  if (!pollInFlight) pollInFlight = doPoll().catch(() => {}).finally(() => { pollInFlight = null; });
  return pollInFlight;
}
let lastChatPoll = 0;
async function doPoll() {
  const settings = await getSettings();
  if (!settings.tgToken) return;
  const decisions = await getDecisions();
  const open = decisions.filter(d => d.status === 'pending' && Date.now() - d.createdAt < 6 * 3600000);
  // 1.6: with messages on, keep listening for the parent even when no button is waiting.
  const chatOn = chatEnabled(settings);
  if (!open.length && !chatOn) { chrome.alarms.clear('tgPoll'); return; }
  if (!open.length && Date.now() - lastChatPoll < 12000) return;   // pages ask every 5 s; messages alone don't need that
  lastChatPoll = Date.now();
  if (chatOn) await initChat();

  const store = await chrome.storage.local.get(['tgOffset', 'tgSeen', 'tgDone']);
  let offset = store.tgOffset || 0;
  const seen = store.tgSeen || {};
  const done = store.tgDone || {};
  const res = await fetch(`https://api.telegram.org/bot${settings.tgToken}/getUpdates?offset=${offset}&timeout=0&allowed_updates=${encodeURIComponent('["message","callback_query"]')}`);
  const data = await res.json();
  if (!data.ok) return;

  const now = Date.now();
  const changed = {};
  const ACTIONS = { a: 'allowed', A: 'always', b: 'blocked', r: 'rewardOk', x: 'rewardNo', u: 'undoTime' };
  const KIND_ACTS = { reward: 'rx', timechange: 'u' };
  for (const upd of data.result || []) {
    if (!seen[upd.update_id]) seen[upd.update_id] = now;
    if (upd.message && chatOn) {
      const mk = 'm' + upd.message.message_id;
      if (!done[mk]) { done[mk] = now; await receiveParentMessage(upd.message, settings); }
      continue;
    }
    const cq = upd.callback_query;
    if (!cq || !cq.data || !cq.data.startsWith('fg:') || done[cq.id]) continue;
    const [, id, act] = cq.data.split(':');
    const d = open.find(x => x.id === id);
    if (!d || changed[id] || !ACTIONS[act]) continue;
    if (!(KIND_ACTS[d.kind] || 'aAb').includes(act)) continue;
    if (String(cq.message && cq.message.chat && cq.message.chat.id) !== String(settings.tgChatId)) continue;
    done[cq.id] = now;
    changed[id] = d.kind === 'reward' ? await applyReward(d, act === 'r')
      : d.kind === 'timechange' ? await applyTimeUndo(d)
      : await applyDecision(d, ACTIONS[act]);
    tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: { allowed: 'Allowed for this session ✅', always: 'Always allowed ✅', blocked: 'Blocked ⛔', rewardOk: 'Reward given 🎁', rewardNo: 'OK — no reward this time', undoTime: 'Time change undone ↩️' }[ACTIONS[act]] });
  }

  let maxOld = -1;
  for (const [uid, t] of Object.entries(seen)) {
    if (now - t > 10 * 60000) { maxOld = Math.max(maxOld, Number(uid)); delete seen[uid]; }
  }
  if (maxOld >= offset) offset = maxOld + 1;
  for (const uid of Object.keys(seen)) if (Number(uid) < offset) delete seen[uid];
  for (const [cid, t] of Object.entries(done)) if (now - t > 30 * 60000) delete done[cid];
  await chrome.storage.local.set({ tgOffset: offset, tgSeen: seen, tgDone: done });

  if (Object.keys(changed).length) {
    const fresh = await getDecisions();
    for (const d of fresh) if (changed[d.id]) { d.status = changed[d.id].status; d.kind = changed[d.id].kind; d.decidedAt = now; }
    await saveDecisions(fresh);
  }
}

async function logEvent(ev) {
  const session = await getSession();
  if (!session) return;
  session.events = session.events || [];
  session.events.push({ t: Date.now(), ...ev });
  if (session.events.length > 300) session.events = session.events.slice(-300);
  await saveSession(session);
}

// ---------- the decision ----------
function matchKey(list, k) {
  for (const key of list || []) {
    if (!key) continue;
    if (key.startsWith('yt:')) { if (k.videoKey === key) return key; continue; }
    if (key.includes('/search?q=')) { if (k.skey === key) return key; continue; }
    if (key.includes('/')) { if (k.pkey === key || k.pkey.startsWith(key + '/')) return key; continue; }
    if (hostMatches(k.host, [key])) return key;
  }
  return null;
}

function classify(urlStr, settings, session, unlockUntil, lists, activity) {
  lists = lists || { blocked: [], always: [] };
  let u;
  try { u = new URL(urlStr); } catch { return { action: 'allow' }; }
  if (!/^https?:$/.test(u.protocol)) return { action: 'allow' };
  const host = normHost(u.hostname);
  const now = Date.now();

  if (unlockUntil > now) return { action: 'allow', unlocked: true };
  if (!session || !session.active) return { action: 'needSession' };
  if (sessionIsOver(session, activity, now)) return { action: 'sessionOver' };

  const isYouTube = hostMatches(host, ['youtube.com', 'youtu.be']);
  // A video opened directly through the embed player gets the same checks as a normal video
  const embed = isYouTube && u.pathname.match(/^\/embed\/([\w-]{6,})/);
  if (embed) return { action: 'redirect', to: `https://www.youtube.com/watch?v=${embed[1]}` };

  const keys = {
    host,
    pkey: pathKey(u),
    skey: searchKey(u),
    videoKey: isYouTube && u.pathname === '/watch' && u.searchParams.get('v') ? 'yt:' + u.searchParams.get('v') : null
  };
  const label = describe(u);
  const watch = !!keys.videoKey;
  const isPattern = (settings.blockedPatterns || []).some(p => patternMatches(u, p));
  const isBadSearch = keys.skey && searchIsDistraction(searchQuery(u), settings.blockedSearchWords);

  // 1. Allowed by the parent (or by his reason) for this session
  const sAllowed = matchKey(session.allowedItems, keys);
  if (sAllowed && !(isHostKey(sAllowed) && (isPattern || isBadSearch))) return { action: 'allow', youtubeWatch: watch };
  // 2. Blocked by the parent (this session or for good) → he must ask for approval
  const blk = matchKey(session.blockedItems, keys) || matchKey(lists.blocked, keys);
  if (blk) return { action: 'block', reason: 'parent', host, key: blk, label };
  // 3. Always allowed by the parent
  if (matchKey(lists.always, keys)) return { action: 'allow', youtubeWatch: watch };
  // 4. Distractions (Shorts, Playables, game searches…)
  const distractionAction = settings.shortsMode === 'block' ? 'block' : 'warn';
  if (isBadSearch) return { action: distractionAction, reason: 'distraction', host, key: keys.skey, label };
  if (isPattern) return { action: distractionAction, reason: 'distraction', host, key: keys.pkey, label };
  // 5. Study sites
  if (hostMatches(host, settings.allowlist) || hostMatches(host, session.extraSites)) {
    if (watch && settings.videoApproval === 'approve') return { action: 'warn', reason: 'approval', host, key: keys.videoKey, label: 'a new YouTube video' };
    return { action: 'allow', youtubeWatch: watch };
  }
  return { action: 'warn', reason: 'offlist', host, key: host, label: host };
}

// ---------- session lifecycle ----------
async function startSession({ goal, subject, minutes, extraSites, returnUrl, planItemId, template, rejectedGoals }) {
  const settings = await getSettings();
  const now = Date.now();
  const check = checkGoal(goal);
  if (!check.ok && !planItemId) return { ok: false, error: check.message, reason: check.reason };
  const mins = Math.max(5, Math.min(Number(settings.maxSessionMinutes) || 120, Number(minutes) || 30));
  const session = {
    active: true,
    countsActive: true,          // 1.5: only real study time counts (bg-activity.js)
    goal: (goal || '').trim(),
    subject: subject || '',
    minutes: mins,
    startedAt: now,
    endsAt: now + mins * 60000,  // first guess; the real end moves when the timer pauses
    template: template ? String(template).slice(0, 120) : '',
    timeChanges: [],
    extraSites: (extraSites || []).map(normHost).filter(Boolean),
    allowedItems: [],
    blockedItems: [],
    noticed: [],
    events: [],
    videos: [],
    summarySent: false
  };
  let planNote = '';
  if (planItemId) {
    const plan = await getPlan();
    const it = plan.items.find(x => x.id === planItemId);
    if (it) {
      session.planItemId = it.id;
      session.planItemKind = it.kind;
      const exam = plan.exams.find(e => e.id === it.examId);
      planNote = `\n📅 From his study plan${exam ? ` for ${exam.name}` : ''} (${it.kind === 'review' ? `spaced review #${it.review}` : it.kind === 'final' ? 'final revision' : `part ${it.part}/${it.parts}`})`;
    }
  }
  await chrome.storage.local.set({ unlockUntil: 0 });
  await saveSession(session);
  await saveActivity(freshActivity(session));
  updateBadge();
  await chrome.alarms.clear('sessionEnd');
  chrome.alarms.create('activity', { periodInMinutes: 1 });

  let msg = `▶️ ${settings.childName} started studying (${fmtTime(now)})\n` +
    `Goal: ${session.goal}\nSubject: ${session.subject}\nPlanned: ${session.minutes} min of real study time (the timer pauses when the video stops or he's away)`;
  if (session.template) msg += `\nPicked from the goal list: "${session.template}"`;
  if (Number(rejectedGoals) > 0) msg += `\n(${rejectedGoals} unclear goal(s) were refused before this one)`;
  if (session.extraSites.length) msg += `\nExtra sites he asked for: ${session.extraSites.join(', ')}`;
  sendTelegram(msg + planNote);
  return { ok: true, returnUrl: returnUrl || '' };
}

function buildSummary(settings, session, early, activity) {
  const ev = session.events || [];
  const count = type => ev.filter(e => e.type === type).length;
  const needed = ev.filter(e => e.type === 'neededForStudy' || e.type === 'askedParent');
  const clock = Math.round((Date.now() - session.startedAt) / 60000);
  const a = activity && activity.sessionStart === session.startedAt ? activity : null;
  const counted = a ? fmtMin(a.activeMs) : clock;
  const head = session.endedIdle ? `⏸️ Session closed — no study for ${settings.idleEndMinutes} min` : early ? '⏹️ Session ended EARLY' : '✅ Session time over';

  let msg = `${head} — ${settings.childName}\n` +
    `Goal: ${session.goal}\nSubject: ${session.subject}\n` +
    `Planned ${session.minutes} min · Real study time ${counted} min · On the clock ${clock} min\n`;
  if (a) {
    const paused = Math.max(0, clock - counted);
    if (paused) msg += `Timer paused for ${paused} min (video stopped, other tab/app, or away)\n`;
    if (a.awayMisses) msg += `🚶 Didn't answer "Still studying?" ${a.awayMisses} time(s) → ${fmtMin(a.awayLostMs)} min taken off\n`;
    if (a.removedMs) msg += `⛔ ${fmtMin(a.removedMs)} min taken off for things you blocked\n`;
  }
  const tc = session.timeChanges || [];
  if (tc.length) msg += `Time changed: ${tc.map(c => `${c.from}→${c.to} min${c.undone ? ' (you undid it)' : ''}`).join(', ')}\n`;
  msg +=
    `Distractions: ${count('warned')} warning(s), ${count('wentBack')} went back by himself, ${count('blocked')} blocked\n` +
    `Your decisions: ${count('parentAllowed')} allowed, ${count('parentBlocked')} blocked\n` +
    `New links he opened: ${(session.noticed || []).length}`;
  if (needed.length) {
    msg += `\nThings he said he needed:\n` + needed.slice(0, 10).map(n => ` • ${n.host} — "${n.reason}"${n.type === 'askedParent' ? ' (asked you)' : ''}`).join('\n');
  }
  const vids = session.videos || [];
  if (vids.length) {
    const byKey = (a && a.timeByKey) || {};
    msg += `\nYouTube videos (${vids.length}):\n` + vids.slice(0, 15).map(v => {
      const tag = v.match ? '✓' : (v.answer === 'yes' ? '? said for study' : v.answer === 'no' ? '✗ went back' : '? off-goal');
      const m = byKey['yt:' + v.id] ? ` · ${Math.max(1, fmtMin(byKey['yt:' + v.id]))} min counted` : '';
      return ` • ${v.title} [${tag}]${m}`;
    }).join('\n');
    if (vids.length > 15) msg += `\n …and ${vids.length - 15} more`;
  }
  return msg;
}

async function finishSession(early, opts) {
  const session = await getSession();
  if (!session || !session.active) return;
  const settings = await getSettings();
  const activity = await getActivity(session);
  if (opts && opts.idle) session.endedIdle = true;
  if (!session.summarySent) {
    await sendTelegram(buildSummary(settings, session, early, activity));
    session.summarySent = true;
  }
  session.active = false;
  session.endedAt = Date.now();
  session.endedEarly = !!early;
  await saveSession(session);
  await chrome.alarms.clear('sessionEnd');
  await chrome.alarms.clear('activity');
  const decisions = await getDecisions();
  let closed = false;
  for (const d of decisions) if (d.kind === 'timechange' && d.status === 'pending' && d.sessionStart === session.startedAt) { d.status = 'closed'; closed = true; }
  if (closed) await saveDecisions(decisions);
  updateBadge();
}

// ---------- toolbar badge: minutes left ----------
async function updateBadge() {
  try {
    const { session, unlockUntil, unlockKind } = await chrome.storage.local.get(['session', 'unlockUntil', 'unlockKind']);
    const now = Date.now();
    const activity = session ? await getActivity(session) : null;
    if (sessionRunning(session, activity, now)) {
      // Blue while time counts, grey while the timer is paused
      chrome.action.setBadgeBackgroundColor({ color: isCounting(activity, now) ? '#2563eb' : '#94a3b8' });
      chrome.action.setBadgeText({ text: String(Math.max(1, Math.ceil(remainingMs(session, activity) / 60000))) });
    } else if (unlockUntil > now) {
      chrome.action.setBadgeBackgroundColor({ color: unlockKind === 'reward' ? '#16a34a' : '#64748b' });
      chrome.action.setBadgeText({ text: String(Math.max(1, Math.ceil((unlockUntil - now) / 60000))) });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch (e) {}
}
chrome.alarms.create('badge', { periodInMinutes: 1 });
// 1.6: listen for parent messages while the browser runs (doPoll stops this again when messages are off).
chrome.alarms.get('tgPoll').then(a => { if (!a) chrome.alarms.create('tgPoll', { periodInMinutes: 0.5 }); }).catch(() => {});

// ---------- rewards confirmed by the parent ----------
async function askReward(settings, session, snap, points, parts, reward, note) {
  const id = Math.random().toString(36).slice(2, 10);
  const text = `🎯 ${settings.childName} says he FINISHED his goal:\n"${session.goal}"${note ? `\nHis note: ${note}` : ''}\n` +
    `Studied ${snap.actual} of ${snap.minutes} min · ${snap.warnings} distraction warning(s)\n` +
    `If you agree, he gets +${points} points${reward ? ` and the reward: ${reward.text}` : ''}.`;
  const r = await tgApi('sendMessage', {
    text, disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: '✅ Yes, give the reward', callback_data: `fg:${id}:r` }], [{ text: '❌ Not finished yet', callback_data: `fg:${id}:x` }]] }
  });
  const decisions = await getDecisions();
  decisions.push({ id, key: 'reward:' + session.startedAt, kind: 'reward', url: '', label: 'reward', text, sessionStart: session.startedAt,
    createdAt: Date.now(), status: 'pending', msgId: r.ok ? r.result.message_id : null, snap, points, reward, studyPoints: snap.actual });
  await saveDecisions(decisions);
  chrome.alarms.create('tgPoll', { periodInMinutes: 0.5 });
}

async function applyReward(d, ok) {
  const settings = await getSettings();
  const prog = await getProgress();
  if (!prog.pending || prog.pending.sessionStart !== d.sessionStart) return { status: ok ? 'confirmed' : 'rejected', kind: 'reward' };
  let g, line;
  if (ok) {
    g = await grantResult({ snap: d.snap, result: 'done', points: d.points, reward: d.reward });
    line = `✅ Reward given: +${g.total} points${d.reward ? ` and "${d.reward.text}"` : ''}. Balance ${g.balance} points${moneyText(settings, g.balance) ? ` (≈ ${moneyText(settings, g.balance)})` : ''}.`;
  } else {
    // 1.5: a goal you say isn't finished earns no points, and its minutes don't count.
    g = await grantResult({ snap: d.snap, result: 'rejected', points: 0, reward: null });
    line = `❌ You said it's not finished. No points and no study minutes for this session. Balance stays ${g.balance} points.`;
  }
  if (g.badges.length) line += `\nNew badge: ${g.badges.map(b => b.name).join(', ')}`;
  if (g.levelUp) line += `\n⬆️ Level ${g.levelUp.level} — ${g.levelUp.name}!`;
  if (d.msgId) tgApi('editMessageText', { message_id: d.msgId, text: d.text + `\n\n${line}`, disable_web_page_preview: true });
  const session = await getSession();
  if (session && session.startedAt === d.sessionStart) {
    session.rewardState = ok ? 'granted' : 'rejected';
    session.rewardInfo = { ...(session.rewardInfo || {}), points: g.total, badges: g.badges, balance: g.balance, levelUp: g.levelUp };
    await saveSession(session);
  }
  updateBadge();
  return { status: ok ? 'confirmed' : 'rejected', kind: 'reward' };
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'tgPoll') { pollTelegram(); return; }
  if (alarm.name === 'badge') { updateBadge(); return; }
  if (alarm.name === 'sync') { syncProgress(); return; }
  if (alarm.name !== 'sessionEnd' && alarm.name !== 'activity') return;
  const session = await getSession();
  if (!session || !session.active) { chrome.alarms.clear('activity'); return; }
  const activity = await getActivity(session);
  if (sessionIsOver(session, activity)) { await endAndShowReport(false); return; }
  // No study counted for a long time (he left the PC): close the session.
  const settings = await getSettings();
  const lastStudy = Math.max(activity.lastCountAt || 0, session.startedAt);
  if (session.countsActive && Date.now() - lastStudy > (Number(settings.idleEndMinutes) || 30) * 60000) {
    await endAndShowReport(false, { idle: true });
  }
});
chrome.alarms.create('sync', { periodInMinutes: 1 });

let ending = null;
function endAndShowReport(early, opts) {
  if (!ending) ending = (async () => {
    const s = await getSession();
    if (!s || !s.active) return;
    await finishSession(early, opts);
    chrome.tabs.create({ url: extUrl('session.html', { mode: 'end' }) });
  })().finally(() => { ending = null; });
  return ending;
}

// ---------- real study time (1.5) ----------
// All changes to the activity record go through one queue, so ticks from several tabs never clash.
let activityQueue = Promise.resolve();
function withActivity(fn) {
  const run = activityQueue.then(fn);
  activityQueue = run.catch(() => {});
  return run;
}

async function idleState() {
  try {
    if (chrome.idle && chrome.idle.queryState) return await chrome.idle.queryState(IDLE_DETECT_SECONDS);
  } catch (e) {}
  return 'unknown';
}

async function studyStatus(session, activity, settings) {
  const now = Date.now();
  const t = activity && activity.lastTick;
  const counting = isCounting(activity, now);
  const changesUsed = (session.timeChanges || []).filter(c => !c.byParent).length;
  return {
    remainingMs: remainingMs(session, activity),
    countedMs: countedMs(session, activity),
    minutes: session.minutes,
    counting,
    presence: t && now - t.at < 15000 ? t.presence : 'ok',
    reason: counting ? '' : (t && now - t.at < 15000 ? t.reason : ''),
    pausedText: counting ? '' : pauseReasonText(t && now - t.at < 15000 ? t.reason : ''),
    changesLeft: Math.max(0, (Number(settings.maxTimeChanges) || 0) - changesUsed),
    maxMinutes: Number(settings.maxSessionMinutes) || 120
  };
}

async function handleTick(msg, sender, settings) {
  const session = await getSession();
  if (!settings.consentAt || !session || !session.active) return { study: false };
  const now = Date.now();
  const [unlockUntil, lists, systemState] = await Promise.all([getUnlockUntil(), getLists(), idleState()]);
  const result = await withActivity(async () => {
    const a = await getActivity(session);
    if (sessionIsOver(session, a, now)) return { over: true, a };
    const v = classify(msg.url, settings, session, 0, lists, a);
    const tabActive = !sender.tab || sender.tab.active !== false;
    const prev = !!(a.lastTick && a.lastTick.counted);
    const r = evaluateTick(a, {
      allowedPage: v.action === 'allow' && unlockUntil <= now,
      visible: !!msg.visible && tabActive, focused: !!msg.focused, playing: !!msg.playing, overlay: !!msg.overlay,
      systemState, pageInputAgoMs: msg.inputAgoMs, keys: activityKeys(msg.url)
    }, settings, now);
    await saveActivity(a);
    return { ...r, prev, a, over: sessionIsOver(session, a, now) };
  });
  if (result.pauseMedia) {
    sendTelegram(`🚶 ${settings.childName} didn't answer "Still studying?" — ${result.lostMs >= 30000 ? `${Math.round(result.lostMs / 60000)} min taken off his study time and ` : ''}the timer stopped until he's back.\nGoal: ${session.goal}`);
    const s2 = await getSession();
    if (s2 && s2.startedAt === session.startedAt) {
      s2.events = s2.events || [];
      s2.events.push({ t: now, type: 'awayDetected', lostMs: result.lostMs });
      await saveSession(s2);
    }
  }
  if (result.over) {
    endAndShowReport(false);
    return { study: false, over: true };
  }
  if (result.counted !== result.prev) updateBadge();
  return { study: true, ...(await studyStatus(session, result.a, settings)), pauseMedia: !!result.pauseMedia, goal: session.goal };
}

// He changes the session length (he didn't know how long the video was).
async function changeTime(msg, settings) {
  const session = await getSession();
  if (!session || !session.active) return { ok: false, error: 'No session running.' };
  const activity = await getActivity(session);
  if (sessionIsOver(session, activity)) return { ok: false, error: 'This session is already over.' };
  const used = (session.timeChanges || []).filter(c => !c.byParent).length;   // an undone change still counts
  const maxChanges = Number(settings.maxTimeChanges) || 0;
  if (used >= maxChanges) return { ok: false, error: maxChanges ? `You have used all ${maxChanges} time changes for this session.` : 'Your parent has switched time changes off.' };
  const maxMin = Number(settings.maxSessionMinutes) || 120;
  const countedMin = Math.ceil(countedMs(session, activity) / 60000);
  const minMin = Math.max(5, countedMin + 1);
  let to = msg.minutes != null ? Math.round(Number(msg.minutes)) : session.minutes + Math.round(Number(msg.delta) || 0);
  if (!Number.isFinite(to)) return { ok: false, error: 'Pick a time.' };
  to = Math.max(minMin, Math.min(maxMin, to));
  const from = session.minutes;
  if (to === from) return { ok: false, error: to >= maxMin ? `${maxMin} min is the longest a session can be.` : `It can't be shorter than ${minMin} min (you've already studied ${countedMin} min).` };
  const reason = String(msg.reason || '').trim().slice(0, 160);
  session.minutes = to;
  session.timeChanges = [...(session.timeChanges || []), { t: Date.now(), from, to, reason }];
  session.endsAt = Date.now() + remainingMs(session, activity);
  await saveSession(session);
  updateBadge();
  const left = maxChanges - used - 1;
  const id = Math.random().toString(36).slice(2, 10);
  const text = `⏱ ${settings.childName} changed this session's time: ${from} → ${to} min` +
    `${reason ? `\nWhy: ${reason}` : ''}\nGoal: ${session.goal}\nStudied so far: ${countedMin} min · ${left} change(s) left`;
  const r = await tgApi('sendMessage', { text, disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: `↩️ Undo (back to ${from} min)`, callback_data: `fg:${id}:u` }]] } });
  const decisions = await getDecisions();
  decisions.push({ id, key: 'time:' + session.startedAt + ':' + session.timeChanges.length, kind: 'timechange', url: '', label: 'time change', text,
    sessionStart: session.startedAt, createdAt: Date.now(), status: 'pending', msgId: r.ok ? r.result.message_id : null, from, to, idx: session.timeChanges.length - 1 });
  await saveDecisions(decisions);
  if (r.ok) chrome.alarms.create('tgPoll', { periodInMinutes: 0.5 });
  return { ...(await studyStatus(session, activity, settings)), ok: true, minutes: to, changesLeft: left };
}

async function applyTimeUndo(d) {
  const session = await getSession();
  let line;
  if (session && session.active && session.startedAt === d.sessionStart && session.minutes === d.to) {
    const activity = await getActivity(session);
    const countedMin = Math.ceil(countedMs(session, activity) / 60000);
    session.minutes = Math.max(d.from, countedMin + 1);
    const c = (session.timeChanges || [])[d.idx];
    if (c) c.undone = true;
    session.timeChanges.push({ t: Date.now(), from: d.to, to: session.minutes, reason: 'parent undid the change', byParent: true, undone: true });
    session.endsAt = Date.now() + remainingMs(session, activity);
    await saveSession(session);
    updateBadge();
    line = `↩️ You undid it: the session is ${session.minutes} min again.`;
  } else {
    line = '↩️ Too late to undo — the session has ended or the time changed again.';
  }
  if (d.msgId) tgApi('editMessageText', { message_id: d.msgId, text: d.text + `\n\n${line}`, disable_web_page_preview: true });
  return { status: 'done', kind: 'timechange' };
}

// ---------- tab handling ----------
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  await handleUrl(tabId, info.url);
});

// The tab listener and the content script can both report the same navigation.
const recent = new Map();
function handleUrl(tabId, url) {
  const key = tabId + '|' + url;
  const last = recent.get(key);
  if (last && Date.now() - last.t < 2000) return last.promise;
  const entry = { t: Date.now(), promise: handleUrlInner(tabId, url) };
  recent.set(key, entry);
  if (recent.size > 200) recent.clear();
  return entry.promise;
}

async function handleUrlInner(tabId, url) {
  const [settings, session, unlockUntil] = await Promise.all([getSettings(), getSession(), getUnlockUntil()]);
  // Nothing happens until a parent has read the data notice and agreed (Parent settings).
  if (!settings.consentAt) return { action: 'allow', noConsent: true };
  const activity = session ? await getActivity(session) : null;
  if (sessionIsOver(session, activity)) {
    await finishSession(false);
    chrome.tabs.update(tabId, { url: extUrl('session.html', { mode: 'end' }) });
    return { action: 'redirected' };
  }
  const verdict = classify(url, settings, session, unlockUntil, await getLists(), activity);
  if (verdict.action === 'redirect') {
    chrome.tabs.update(tabId, { url: verdict.to });
    return { action: 'redirected' };
  }
  if (verdict.action === 'needSession') {
    chrome.tabs.update(tabId, { url: extUrl('session.html', { return: url }) });
    return { action: 'redirected' };
  }
  if (verdict.action === 'sessionOver') {
    chrome.tabs.update(tabId, { url: extUrl('session.html', { mode: 'end' }) });
    return { action: 'redirected' };
  }
  if (verdict.action === 'block') {
    await logEvent({ type: 'blocked', reason: verdict.reason, host: verdict.label, url });
    if (verdict.reason !== 'parent') {
      askParent({ key: verdict.key, url, headline: `⛔ ${settings.childName} opened ${verdict.label} — blocked. Tap Allow if it's OK.` });
    }
    chrome.tabs.update(tabId, { url: extUrl('blocked.html', { reason: verdict.reason, host: verdict.label, url }) });
    return { action: 'redirected' };
  }
  return verdict;
}

// ---------- "he opened a new link" messages ----------
const noticedNow = new Set();
async function noticeNewLink(url) {
  let u; try { u = new URL(url); } catch { return; }
  const host = normHost(u.hostname);
  const isYouTube = hostMatches(host, ['youtube.com', 'youtu.be']);
  if (isYouTube && u.pathname === '/watch') return;          // videos are reported with their title (videoTitle)
  const skey = searchKey(u);
  const q = searchQuery(u);
  const key = skey && q ? skey : (isYouTube || skey !== null ? null : host);
  if (!key) return;
  const session = await getSession();
  if (!session || !session.active) return;
  const mem = session.startedAt + '|' + key;
  if (noticedNow.has(mem) || (session.noticed || []).includes(key)) return;
  noticedNow.add(mem);
  session.noticed = [...(session.noticed || []), key];
  await saveSession(session);
  const settings = await getSettings();
  askParent({
    key, url, kind: 'notice', brief: true, label: skey ? `search "${q}"` : host,
    headline: skey ? `🔎 ${settings.childName} searched: "${q}"` : `🔗 ${settings.childName} opened ${host}`
  });
}

// ---------- messages from pages ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender).then(sendResponse).catch(e => sendResponse({ ok: false, error: String(e) }));
  return true;
});

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('focusguard:' + text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function pinOk(settings, pin) {
  return !settings.pinHash || (await sha256(pin || '')) === settings.pinHash;
}

async function handleMessage(msg, sender) {
  const tabId = sender.tab && sender.tab.id;
  const settings = await getSettings();

  switch (msg.type) {
    case 'tick':
      return handleTick(msg, sender, settings);

    case 'presenceHere': {
      // He tapped "I'm here" on the "Still studying?" card.
      const session = await getSession();
      if (!session || !session.active) return { ok: false };
      await withActivity(async () => {
        const a = await getActivity(session);
        a.lastActiveAt = Date.now();
        a.unconfirmedMs = 0; a.unconfirmedByKey = {};
        a.presenceAskedAt = 0; a.presenceFailedAt = 0;
        await saveActivity(a);
      });
      return { ok: true };
    }

    case 'changeTime':
      return changeTime(msg, settings);

    case 'getTemplates':
      return { ok: true, templates: parseTemplates(settings.goalTemplates, msg.subject), maxMinutes: Number(settings.maxSessionMinutes) || 120, maxTimeChanges: Number(settings.maxTimeChanges) || 0 };

    case 'checkGoal':
      return checkGoal(msg.goal);

    case 'syncStatus':
      return { ok: true, ...(await syncStatus()) };

    case 'syncNow': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      const r = await syncProgress();
      return { ...r, status: await syncStatus() };
    }

    case 'check': {
      const verdict = await handleUrl(tabId, msg.url);
      if (verdict.action === 'warn') {
        const session = await getSession();
        await logEvent({ type: 'warned', reason: verdict.reason, host: verdict.label, url: msg.url });
        // Tell the parent right away, with Allow / Block buttons (not awaited so the warning shows instantly)
        askParent({
          key: verdict.key, url: msg.url, label: verdict.label,
          headline: verdict.reason === 'approval'
            ? `🎬 ${settings.childName} wants to watch a new video — it's waiting for your approval.`
            : `⚠️ ${settings.childName} is trying to open ${verdict.label}\n(He sees a ${settings.warnSeconds}s warning, then it's blocked unless you allow it.)`
        });
        return { ...verdict, warnSeconds: settings.warnSeconds, goal: session.goal, minutesLeft: minutesLeft(session, await getActivity(session)) };
      }
      if (verdict.action === 'allow' && !verdict.unlocked && !verdict.noConsent && settings.notifyNewLinks) noticeNewLink(msg.url);
      return verdict;
    }

    case 'pollDecision': {
      // Called every few seconds by the warning overlay and the blocked page.
      await pollTelegram();
      const [session, unlockUntil] = await Promise.all([getSession(), getUnlockUntil()]);
      const v = classify(msg.url, settings, session, unlockUntil, await getLists());
      if (v.action === 'allow') return { status: 'allowed' };
      if (v.action === 'block' && v.reason === 'parent') {
        if (msg.onBlockedPage) {
          const ds = (await getDecisions()).filter(d => d.key === v.key && session && d.sessionStart === session.startedAt);
          const last = ds[ds.length - 1];
          return { status: 'blocked', decidedAt: last && last.status === 'blocked' ? (last.decidedAt || last.createdAt) : 0 };
        }
        if (!msg.onBlockedPage && tabId) chrome.tabs.update(tabId, { url: extUrl('blocked.html', { reason: 'parent', host: v.label, url: msg.url }) });
        return { status: 'blocked' };
      }
      return { status: 'pending' };
    }

    case 'warnTimeout': {
      const session = await getSession();
      const v = classify(msg.url, settings, session, await getUnlockUntil(), await getLists());
      if (v.action === 'allow') return { ok: true, allowed: true };
      await logEvent({ type: 'blocked', reason: msg.reason, host: v.label || msg.url, url: msg.url });
      const decisions = await getDecisions();
      const d = decisions.find(x => x.key === v.key && session && x.sessionStart === session.startedAt && x.status === 'pending');
      if (d && d.msgId) {
        tgApi('editMessageText', {
          message_id: d.msgId,
          text: d.text + `\n\n⏱️ No answer in ${settings.warnSeconds}s → page blocked (${fmtTime(Date.now())}). You can still tap Allow.`,
          reply_markup: decisionButtons(d.id), disable_web_page_preview: true
        });
      }
      if (tabId) chrome.tabs.update(tabId, { url: extUrl('blocked.html', { reason: msg.reason, host: v.label || '', url: msg.url }) });
      return { ok: true };
    }

    case 'wentBack': {
      await logEvent({ type: 'wentBack', host: msg.host });
      return { ok: true };
    }

    case 'closeTab': {
      if (tabId) chrome.tabs.remove(tabId);
      return { ok: true };
    }

    case 'neededForStudy': {
      // He gave a reason: open it for him now, and let the parent Allow or Block.
      const session = await getSession();
      if (!session || !session.active) return { ok: false };
      const v = classify(msg.url, settings, session, 0, await getLists());
      if (!v.key) return { ok: true };
      const used = (session.events || []).filter(e => e.type === 'neededForStudy').length;
      if (v.reason === 'approval' || used >= (Number(settings.maxSelfAllows) || 0)) {
        await logEvent({ type: 'askedParent', host: v.label, reason: msg.reason });
        await askParent({
          key: v.key, url: msg.url,
          headline: `🙋 ${settings.childName} is asking to open ${v.label}`,
          note: v.reason === 'approval'
            ? `His reason: "${msg.reason}"`
            : `His reason: "${msg.reason}" (he has used up his ${settings.maxSelfAllows} self-unlocks this session, so it stays closed until you tap Allow)`
        });
        return { ok: true, waiting: true };
      }
      session.allowedItems = [...new Set([...(session.allowedItems || []), v.key])];
      await saveSession(session);
      await logEvent({ type: 'neededForStudy', host: v.label, reason: msg.reason });
      await askParent({
        key: v.key, url: msg.url,
        headline: `📝 ${settings.childName} opened ${v.label} saying it's for study`,
        note: `His reason: "${msg.reason}" — it's open for him now. Tap Block to stop it.`
      });
      return { ok: true };
    }

    case 'videoTitle': {
      const session = await getSession();
      if (!session || !session.active) return { ask: false };
      session.videos = session.videos || [];
      let v = session.videos.find(x => x.id === msg.videoId);
      if (!v) {
        v = { id: msg.videoId, title: (msg.title || '').slice(0, 120), t: Date.now(), match: titleMatchesGoal(msg.title, session) };
        session.videos.push(v);
        if (session.videos.length > 100) session.videos = session.videos.slice(-100);
        await saveSession(session);
      }
      const vkey = 'yt:' + v.id;
      const decisions = await getDecisions();
      const pending = decisions.find(d => d.key === vkey && d.sessionStart === session.startedAt && d.status === 'pending' && d.kind === 'request');
      if (pending && !pending.titled) {
        pending.titled = true;
        pending.label = `video "${v.title}"`;
        pending.text = pending.text.replace('\n', `\n"${v.title}"${v.match ? '' : ' (title doesn\'t match his goal)'}\n`);
        await saveDecisions(decisions);
        if (pending.msgId) tgApi('editMessageText', { message_id: pending.msgId, text: pending.text, reply_markup: decisionButtons(pending.id, 'request', vkey) });
        return { ask: false };
      }
      if (settings.notifyNewLinks && !(session.noticed || []).includes(vkey) && !noticedNow.has(session.startedAt + '|' + vkey)) {
        noticedNow.add(session.startedAt + '|' + vkey);
        const s2 = await getSession();
        s2.noticed = [...(s2.noticed || []), vkey];
        await saveSession(s2);
        askParent({
          key: vkey, url: `https://www.youtube.com/watch?v=${v.id}`, kind: 'notice', brief: true, label: `video "${v.title}"`,
          headline: `🎬 ${settings.childName} is watching: "${v.title}"${v.match ? '' : '\n(title doesn\'t match his goal)'}`
        });
      }
      return { ask: settings.relevanceCheck && !v.match && !v.answer, goal: session.goal };
    }

    case 'relevanceAnswer': {
      const session = await getSession();
      if (!session) return { ok: false };
      const v = (session.videos || []).find(x => x.id === msg.videoId);
      if (v) v.answer = msg.answer;
      await saveSession(session);
      if (v && msg.answer === 'yes') {
        askParent({
          key: 'yt:' + v.id, url: `https://www.youtube.com/watch?v=${v.id}`, label: `video "${v.title}"`,
          headline: `🎬 ${settings.childName} says this video is for study (title doesn't match his goal):\n"${v.title}"\nIt keeps playing unless you tap Block.`
        });
      }
      return { ok: true };
    }

    case 'requestApproval': {
      // From the blocked page: he asks to open something the parent blocked.
      const session = await getSession();
      if (!session || !session.active) return { ok: false };
      const v = classify(msg.url, settings, session, 0, await getLists());
      if (v.action !== 'block' || !v.key) return { ok: true, allowed: v.action === 'allow' };
      await logEvent({ type: 'askedParent', host: v.label, reason: msg.reason });
      await askParent({
        key: v.key, url: msg.url, label: v.label,
        headline: `🙋 ${settings.childName} asks to open ${v.label} (you blocked it)`,
        note: `His reason: "${msg.reason}"`
      });
      return { ok: true };
    }

    case 'getLists': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false };
      const store = await chrome.storage.local.get(['blockedLinks', 'alwaysAllowed']);
      return { ok: true, blockedLinks: store.blockedLinks || [], alwaysAllowed: store.alwaysAllowed || [] };
    }

    case 'removeFromList': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false };
      const store = await chrome.storage.local.get(['blockedLinks', 'alwaysAllowed']);
      const blockedLinks = (store.blockedLinks || []).filter(b => !(msg.list === 'blocked' && b.key === msg.key));
      const alwaysAllowed = (store.alwaysAllowed || []).filter(k => !(msg.list === 'always' && k === msg.key));
      await chrome.storage.local.set({ blockedLinks, alwaysAllowed });
      const session = await getSession();
      if (session && msg.list === 'blocked') {
        session.blockedItems = (session.blockedItems || []).filter(k => k !== msg.key);
        await saveSession(session);
      }
      return { ok: true };
    }

    case 'startSession':
      return startSession(msg);

    case 'endEarly': {
      await finishSession(true);
      return { ok: true };
    }

    case 'selfReport': {
      const session = await getSession();
      if (!session) return { ok: false };
      if (session.selfReport) return { ok: true, state: session.rewardState, info: session.rewardInfo };
      session.selfReport = { result: msg.result, note: msg.note };
      const snap = sessionSnap(session, await getActivity(session));
      const prog = await getProgress();
      const streakCount = msg.result === 'done' ? streakAfter(prog.streak, dayStr(Date.now())) : prog.streak.count;
      const { total, parts } = calcPoints(snap, msg.result, streakCount);
      const label = { done: 'Finished ✅', partly: 'Partly done 🟡', no: 'Not finished ❌' }[msg.result] || msg.result;
      const money = b => moneyText(settings, b) ? ` (≈ ${moneyText(settings, b)})` : '';

      if (msg.result === 'done') {
        const reward = pickReward(settings.rewards, prog.lastRewardIdx);
        prog.lastRewardIdx = reward ? reward.idx : -1;
        session.rewardInfo = { points: total, parts, reward };
        if (settings.rewardNeedsApproval && settings.tgToken && settings.tgChatId) {
          prog.pending = { sessionStart: session.startedAt, points: total, reward };
          await saveProgress(prog);
          session.rewardState = 'pending';
          await saveSession(session);
          await askReward(settings, session, snap, total, parts, reward, msg.note);
          return { ok: true, state: 'pending', info: session.rewardInfo };
        }
        await saveProgress(prog);
        const g = await grantResult({ snap, result: 'done', points: total, reward });
        session.rewardState = 'granted';
        session.rewardInfo = { ...session.rewardInfo, points: g.total, badges: g.badges, balance: g.balance, levelUp: g.levelUp };
        await saveSession(session);
        sendTelegram(`🏆 ${settings.childName} finished "${session.goal}"${msg.note ? `\nNote: ${msg.note}` : ''}\n+${g.total} points (${breakdownText(parts)})${reward ? `\nReward: ${reward.text}` : ''}\nBalance: ${g.balance} points${money(g.balance)}`);
        updateBadge();
        return { ok: true, state: 'granted', info: session.rewardInfo };
      }

      const g = await grantResult({ snap, result: msg.result, points: total, reward: null });
      session.rewardState = 'points';
      session.rewardInfo = { points: g.total, parts, badges: g.badges, balance: g.balance, levelUp: g.levelUp };
      await saveSession(session);
      sendTelegram(`🗒️ ${settings.childName}'s own report on "${session.goal}": ${label}${msg.note ? `\nNote: ${msg.note}` : ''}\n+${g.total} points (${breakdownText(parts)}). Balance: ${g.balance} points${money(g.balance)}`);
      return { ok: true, state: 'points', info: session.rewardInfo };
    }

    case 'rewardStatus': {
      await pollTelegram();
      const store = await chrome.storage.local.get(['session', 'unlockUntil', 'unlockKind']);
      const s2 = store.session || {};
      return { state: s2.rewardState, info: s2.rewardInfo, unlockUntil: store.unlockUntil || 0, unlockKind: store.unlockKind || '' };
    }

    case 'getProgress': {
      await syncIfStale(10000, 1500);     // show points earned in the other browsers too
      const prog = await getProgress();
      const plan = await getPlan();
      const today = dayStr(Date.now());
      return {
        ok: true, progress: prog, level: levelInfo(prog.earned), money: moneyText(settings, prog.points),
        childName: settings.childName, today: itemsForToday(plan, today),
        upcoming: plan.items.filter(i => !i.done && i.due > today).sort((a, b) => a.due < b.due ? -1 : 1).slice(0, 15),
        exams: plan.exams.filter(e => !e.date || e.date >= today), tip: STUDY_TIPS[Math.floor(Math.random() * STUDY_TIPS.length)],
        rewards: settings.rewards, needsApproval: !!(settings.rewardNeedsApproval && settings.tgToken && settings.tgChatId),
        sync: await syncStatus()
      };
    }

    case 'createPlan': {
      const today = dayStr(Date.now());
      if (!msg.examDate || msg.examDate <= today) return { ok: false, error: 'Pick an exam date after today.' };
      const topics = (msg.topics || []).filter(t => t.name && t.name.trim()).map(t => ({ name: t.name.trim().slice(0, 80), size: t.size }));
      if (!topics.length) return { ok: false, error: 'Add at least one topic.' };
      const built = buildPlan({ examName: (msg.examName || 'Exam').trim(), subject: msg.subject || '', examDate: msg.examDate, topics, perDay: msg.perDay, minutes: msg.minutes, today });
      if (msg.preview) return { ok: true, preview: built };
      const plan = await getPlan();
      plan.exams.push(built.exam);
      plan.items.push(...built.items);
      await savePlan(plan);
      sendTelegram(`📅 ${settings.childName} made a study plan for ${built.exam.name} (${built.exam.subject}) on ${built.exam.date}:\n` +
        `${topics.length} topic(s) → ${built.learnCount} study session(s), up to ${built.per} a day, plus spaced reviews and a final revision.\n` +
        topics.map(t => ` • ${t.name} (${t.size})`).join('\n'));
      return { ok: true, plan: built };
    }

    case 'deleteExam': {
      const plan = await getPlan();
      plan.exams = plan.exams.filter(e => e.id !== msg.examId);
      plan.items = plan.items.filter(i => i.examId !== msg.examId);
      await savePlan(plan);
      return { ok: true };
    }

    case 'postponeItem': {
      const plan = await getPlan();
      const it = plan.items.find(i => i.id === msg.id);
      if (it) { it.due = addDays(dayStr(Date.now()), 1); await savePlan(plan); }
      return { ok: true };
    }

    case 'quickSplit':
      return { ok: true, item: await quickSplit(msg) };

    case 'redeemPoints': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      const prog = await getProgress();
      const n = Math.min(prog.points, Math.max(0, Number(msg.points) || 0));
      prog.points -= n;
      prog.redeemed = (prog.redeemed || 0) + n;
      prog.history.push({ id: makeId(), t: Date.now(), goal: 'Points redeemed', result: 'redeemed', points: -n });
      await saveProgress(prog);
      sendTelegram(`💰 You redeemed ${n} of ${settings.childName}'s points${moneyText(settings, n) ? ` (≈ ${moneyText(settings, n)})` : ''}. Balance now ${prog.points}.`);
      return { ok: true, balance: prog.points };
    }

    // 1.5.1: the parent adds or restores points (e.g. points lost when the extension was re-installed).
    case 'addPoints': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      const r = await addParentPoints(msg);
      if (r.ok) {
        const bits = [];
        if (r.added) bits.push(`added ${r.added} points to ${settings.childName}'s balance${msg.countLevel === false ? ' (not counted toward his level)' : ''}`);
        if (msg.streakDays !== '' && msg.streakDays != null) bits.push(`set his streak to ${r.streak} days`);
        sendTelegram(`➕ You ${bits.join(' and ')}. Balance now ${r.balance} points${moneyText(settings, r.balance) ? ` (≈ ${moneyText(settings, r.balance)})` : ''}.`);
      }
      return r;
    }

    case 'exportProgress': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      await syncIfStale(0, 1500);    // include points from the other browsers when sharing is on
      return { ok: true, file: backupFile(await getProgress(), (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '')) };
    }

    case 'importProgress': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      const b = readBackup(msg.data);
      if (!b.ok) return b;
      const prog = b.progress;
      prog.history.push({ id: makeId(), t: Date.now(), goal: 'Restored from a backup' + (b.exportedAt ? ` saved ${b.exportedAt.slice(0, 10)}` : ''), result: 'restored', points: 0, minutes: 0 });
      await saveProgress(prog);
      sendTelegram(`♻️ You restored ${settings.childName}'s points from a backup. Balance now ${prog.points} points, streak ${prog.streak.count} days.`);
      return { ok: true, balance: prog.points, earned: prog.earned, streak: prog.streak.count, goals: prog.history.filter(h => h.result === 'done').length };
    }

    case 'getStatus': {
      if (!settings.consentAt) return { session: null, unlockUntil: 0, noConsent: true, childName: settings.childName, points: 0, pinSet: !!settings.pinHash };
      syncIfStale(60000, 0);
      const store = await chrome.storage.local.get(['session', 'unlockUntil', 'unlockKind', 'tgStatus']);
      const prog = await getProgress();
      const sess = store.session || null;
      const act = sess ? await getActivity(sess) : null;
      const running = sessionRunning(sess, act);
      return {
        session: sess, running, study: running ? await studyStatus(sess, act, settings) : null,
        unlockUntil: store.unlockUntil || 0, unlockKind: store.unlockKind || '', tgStatus: store.tgStatus || null,
        points: prog.points, streak: prog.streak, level: levelInfo(prog.earned), money: moneyText(settings, prog.points),
        childName: settings.childName, pinSet: !!settings.pinHash, telegramSet: !!(settings.tgToken && settings.tgChatId),
        chatOn: chatEnabled(settings), chatUnread: (await chatStatus(settings)).unread, parentName: settings.parentName || 'Parent'
      };
    }

    // ----- 1.6: messages between parent and child -----
    case 'chatGet':
      return chatStatus(settings);

    case 'chatSend':
      return sendChildMessage(msg.text, msg.replyTo, settings);

    case 'chatSeen':
      return { ok: true, n: await markSeen(Array.isArray(msg.ids) ? msg.ids.map(String) : null) };

    case 'chatAck':
      return { ok: await ackMessage(String(msg.id || '')) };

    case 'chatPending': {
      const st = await chatStatus(settings);
      return { ok: true, pending: st.enabled ? st.pending : null, parentName: st.parentName };
    }

    case 'openMessages':
      chrome.tabs.create({ url: extUrl('messages.html', msg.reply ? { reply: String(msg.reply) } : {}) });
      return { ok: true };

    case 'chatCheck':
      // Messages page: look for new parent messages now.
      await pollTelegram();
      return chatStatus(settings);

    // ----- parent-only actions (PIN required) -----
    case 'verifyPin': {
      if (!settings.pinHash) return { ok: true, firstRun: true };
      return { ok: (await sha256(msg.pin || '')) === settings.pinHash };
    }

    case 'parentUnlock': {
      if ((await sha256(msg.pin || '')) !== settings.pinHash) return { ok: false, error: 'Wrong PIN' };
      const minutes = Number(msg.minutes) || 30;
      await chrome.storage.local.set({ unlockUntil: Date.now() + minutes * 60000, unlockKind: 'parent' });
      updateBadge();
      sendTelegram(`🔓 Free browsing unlocked with your PIN for ${minutes} min (until ${fmtTime(Date.now() + minutes * 60000)}).`);
      return { ok: true };
    }

    case 'parentLock': {
      await chrome.storage.local.set({ unlockUntil: 0 });
      return { ok: true };
    }

    case 'getSettings': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false };
      const { pinHash, ...rest } = settings;
      const { tgStatus } = await chrome.storage.local.get('tgStatus');
      return { ok: true, settings: rest, tgStatus: tgStatus || null };
    }

    case 'saveSettings': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      const patch = { ...msg.settings };
      delete patch.pinHash;
      if (msg.newPin) patch.pinHash = await sha256(msg.newPin);
      if (patch.allowlist) patch.allowlist = patch.allowlist.map(normHost).filter(Boolean);
      if (patch.blockedPatterns) patch.blockedPatterns = patch.blockedPatterns.map(p => p.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '')).filter(Boolean);
      if (msg.consent === true && !settings.consentAt) patch.consentAt = Date.now();
      if (msg.consent === false) patch.consentAt = 0;
      if (patch.rewards) patch.rewards = patch.rewards.map(r => r.trim()).filter(Boolean);
      if (patch.blockedSearchWords) patch.blockedSearchWords = patch.blockedSearchWords.map(w => w.trim().toLowerCase()).filter(Boolean);
      if ('parentName' in patch) patch.parentName = String(patch.parentName || '').trim().slice(0, 30) || 'Parent';
      if ('childName' in patch) patch.childName = String(patch.childName || '').trim().slice(0, 40) || 'Student';
      if (patch.goalTemplates) patch.goalTemplates = patch.goalTemplates.map(t => String(t).trim()).filter(Boolean).slice(0, 80);
      for (const k of ['maxSessionMinutes', 'maxTimeChanges', 'presenceVideoMinutes', 'presenceReadMinutes', 'idleEndMinutes']) {
        const min = { maxSessionMinutes: 15, maxTimeChanges: 0, presenceVideoMinutes: 1, presenceReadMinutes: 1, idleEndMinutes: 5 }[k];
        if (k in patch) patch[k] = Math.max(min, Number(patch[k]) || min);
      }
      await saveSettings(patch);
      return { ok: true };
    }

    case 'testTelegram': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      return sendTelegram(`👋 StudySentry is connected. You'll get study alerts for ${settings.childName} here, with Allow / Block buttons when he drifts.`);
    }

    case 'findChatId': {
      if (!(await pinOk(settings, msg.pin))) return { ok: false, error: 'Wrong PIN' };
      try {
        const res = await fetch(`https://api.telegram.org/bot${msg.token}/getUpdates`);
        const data = await res.json();
        if (!data.ok) return { ok: false, error: data.description || 'Invalid token' };
        const chats = [];
        for (const u of data.result || []) {
          const m = u.message || u.channel_post || u.my_chat_member;
          if (m && m.chat && !chats.find(c => c.id === m.chat.id)) {
            chats.push({ id: m.chat.id, name: m.chat.title || [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || '' });
          }
        }
        return { ok: true, chats };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    }
  }
  return { ok: false, error: 'unknown message' };
}

// ---------- first run & startup ----------
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
});

chrome.runtime.onStartup.addListener(async () => {
  if (!(await getSettings()).consentAt) return;
  const session = await getSession();
  if (sessionIsOver(session, session ? await getActivity(session) : null)) await finishSession(false);
  if (session && session.active) chrome.alarms.create('activity', { periodInMinutes: 1 });
  const s = await getSession();
  const unlockUntil = await getUnlockUntil();
  if ((!s || !s.active) && unlockUntil < Date.now()) {
    const tabs = await chrome.tabs.query({});
    if (!tabs.some(t => (t.pendingUrl || t.url || '').startsWith(chrome.runtime.getURL('session.html')))) {
      chrome.tabs.create({ url: extUrl('session.html') });
    }
  }
});

// New browser window: ask for the goal first if no session is running.
chrome.windows.onCreated.addListener(async (win) => {
  if (win.type && win.type !== 'normal') return;
  if (!(await getSettings()).consentAt) return;
  const [session, unlockUntil] = await Promise.all([getSession(), getUnlockUntil()]);
  if (sessionRunning(session, session ? await getActivity(session) : null) || unlockUntil > Date.now()) return;
  const tabs = await chrome.tabs.query({});
  if (tabs.some(t => (t.pendingUrl || t.url || '').startsWith(chrome.runtime.getURL('session.html')))) return;
  chrome.tabs.create({ windowId: win.id, url: extUrl('session.html') });
});

if (typeof module !== 'undefined') module.exports = { searchIsDistraction, classify, hostMatches, patternMatches, titleMatchesGoal, keyMatchesUrl, describe, DEFAULT_SETTINGS, handleMessage };
