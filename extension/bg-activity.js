// StudySentry — counts real study time.
// Loaded into the background service worker by background.js (importScripts).
//
// Every visible web page sends a "tick" every few seconds with what it sees (is a video
// playing, is the page focused, is a warning up). The background adds the time only when
// the page is a study page AND he is really there:
//   • he used the mouse or keyboard recently (chrome.idle, system-wide), or
//   • a video is playing and he answered "Still studying?" when he had been still for a while.
// Time counted while nobody touched the computer is "unconfirmed": it is kept once he moves
// the mouse or taps "I'm here", and taken off again if the check goes unanswered.
// Activity is kept in its own storage key so the frequent ticks never overwrite the session.

const TICK_MS = 5000;
const PRESENCE_ANSWER_MS = 60000;
const IDLE_DETECT_SECONDS = 15;

function targetMs(session) { return (Number(session && session.minutes) || 30) * 60000; }

function freshActivity(session) {
  return {
    sessionStart: session.startedAt, activeMs: 0, unconfirmedMs: 0, lastCountAt: 0, lastActiveAt: session.startedAt,
    presenceAskedAt: 0, presenceFailedAt: 0, awayMisses: 0, awayLostMs: 0, removedMs: 0,
    timeByKey: {}, unconfirmedByKey: {}, lastTick: null
  };
}
async function getActivity(session) {
  if (!session) return null;
  const { activity } = await chrome.storage.local.get('activity');
  if (activity && activity.sessionStart === session.startedAt) return activity;
  // A session started before 1.5 (no activity record): carry on from the clock time so far.
  const a = freshActivity(session);
  a.activeMs = Math.max(0, Math.min(targetMs(session), Date.now() - session.startedAt));
  a.legacy = true;
  return a;
}
async function saveActivity(a) { await chrome.storage.local.set({ activity: a }); }

function countedMs(session, activity) {
  if (activity && activity.sessionStart === session.startedAt) return activity.activeMs;
  return Math.max(0, Math.min(targetMs(session), Date.now() - session.startedAt));
}
function remainingMs(session, activity) { return Math.max(0, targetMs(session) - countedMs(session, activity)); }
function sessionIsOver(session, activity, now) {
  if (!session || !session.active) return false;
  if (activity && activity.sessionStart === session.startedAt) return activity.activeMs >= targetMs(session);
  if (session.countsActive) return false;      // 1.5 session: only counted time ends it (checked where activity is known)
  return session.endsAt <= (now || Date.now());
}
function sessionRunning(session, activity, now) { return !!(session && session.active && !sessionIsOver(session, activity, now)); }
function isCounting(activity, now) {
  if (!activity || !activity.lastCountAt) return false;
  const t = now || Date.now();
  // The latest report from the page says whether time is counting right now.
  if (activity.lastTick && t - activity.lastTick.at < TICK_MS + 3000) return !!activity.lastTick.counted;
  return t - activity.lastCountAt < TICK_MS + 3000;
}

// Keys the time is recorded under, so time on something the parent later blocks can be taken off.
function activityKeys(urlStr) {
  let u; try { u = new URL(urlStr); } catch { return []; }
  const host = normHost(u.hostname);
  const keys = [host];
  if (hostMatches(host, ['youtube.com']) && u.pathname === '/watch' && u.searchParams.get('v')) keys.unshift('yt:' + u.searchParams.get('v'));
  const sk = searchKey(u);
  if (sk) keys.unshift(sk);
  return keys;
}

function addByKey(map, keys, ms) {
  for (const k of keys || []) map[k] = (map[k] || 0) + ms;
}

// The core rule. Mutates `a`; returns what happened. Pure apart from `a`, so it is easy to test.
// t = { allowedPage, visible, focused, playing, overlay, systemState: 'active'|'idle'|'locked', pageInputAgoMs, keys }
function evaluateTick(a, t, settings, now) {
  a.unconfirmedByKey = a.unconfirmedByKey || {};
  a.timeByKey = a.timeByKey || {};
  const locked = t.systemState === 'locked';
  const activeNow = !locked && (t.systemState === 'active' || (typeof t.pageInputAgoMs === 'number' && t.pageInputAgoMs < IDLE_DETECT_SECONDS * 1000));
  if (activeNow) {
    a.lastActiveAt = now;
    a.unconfirmedMs = 0;              // he is here: what was counted while he sat still is kept
    a.unconfirmedByKey = {};
    a.presenceAskedAt = 0;
    a.presenceFailedAt = 0;
  }
  const idleMs = now - (a.lastActiveAt || a.sessionStart || now);
  const eligible = t.allowedPage && t.visible && !t.overlay && !locked;
  let counted = false, presence = 'ok', reason = '', pauseMedia = false, lostMs = 0;

  if (!eligible) {
    reason = locked ? 'locked' : !t.allowedPage ? 'notStudyPage' : t.overlay ? 'warning' : 'hidden';
  } else if (activeNow) {
    if (t.focused || t.playing) counted = true;
    else reason = 'otherApp';
  } else if (a.presenceFailedAt) {
    presence = 'failed'; reason = 'away';
  } else if (!t.playing && !t.focused) {
    reason = 'otherApp';
  } else {
    const limit = (Number(t.playing ? settings.presenceVideoMinutes : settings.presenceReadMinutes) || 3) * 60000;
    if (idleMs < limit) {
      counted = true;
    } else if (!a.presenceAskedAt || now - a.presenceAskedAt < PRESENCE_ANSWER_MS) {
      if (!a.presenceAskedAt) a.presenceAskedAt = now;
      presence = 'check'; counted = true;
    } else {
      // Nobody answered "Still studying?": take off the time counted while he sat still.
      lostMs = Math.min(a.unconfirmedMs || 0, a.activeMs);
      a.activeMs -= lostMs;
      for (const [k, ms] of Object.entries(a.unconfirmedByKey)) a.timeByKey[k] = Math.max(0, (a.timeByKey[k] || 0) - ms);
      a.unconfirmedMs = 0;
      a.unconfirmedByKey = {};
      a.presenceFailedAt = now;
      a.presenceAskedAt = 0;
      a.awayMisses = (a.awayMisses || 0) + 1;
      a.awayLostMs = (a.awayLostMs || 0) + lostMs;
      presence = 'failed'; reason = 'away'; pauseMedia = true;
    }
  }

  let delta = 0;
  if (counted) {
    delta = a.lastCountAt ? Math.min(Math.max(0, now - a.lastCountAt), TICK_MS) : TICK_MS;
    a.activeMs += delta;
    a.lastCountAt = now;
    addByKey(a.timeByKey, t.keys, delta);
    if (!activeNow) {
      a.unconfirmedMs = (a.unconfirmedMs || 0) + delta;
      addByKey(a.unconfirmedByKey, t.keys, delta);
    }
  }
  a.lastTick = { at: now, counted, reason, presence, playing: !!t.playing };
  return { counted, delta, presence, reason, pauseMedia, lostMs };
}

// Takes time off for something the parent blocked (a video, a site).
function removeKeyTime(a, key) {
  const ms = Math.min((a.timeByKey || {})[key] || 0, a.activeMs);
  if (!ms) return 0;
  a.activeMs -= ms;
  a.removedMs = (a.removedMs || 0) + ms;
  // Anything recorded under the same visit (its host / search) shrinks too, so it isn't removed twice.
  a.timeByKey[key] = 0;
  return ms;
}

function pauseReasonText(reason) {
  return {
    away: 'Paused — you seemed to be away',
    otherApp: 'Paused — this page isn\'t in use',
    warning: 'Paused while the warning is up',
    notStudyPage: 'Paused — not a study page',
    hidden: 'Paused',
    locked: 'Paused — computer locked',
    '': 'Paused'
  }[reason || ''] || 'Paused';
}

function fmtMin(ms) { return Math.round((ms || 0) / 60000); }

if (typeof module !== 'undefined') module.exports = { evaluateTick, freshActivity, removeKeyTime, remainingMs, sessionIsOver, TICK_MS, PRESENCE_ANSWER_MS };
