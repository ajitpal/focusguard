// StudySentry — shares points, levels, streak, badges and history between Chrome, Edge and
// Brave on the same Windows account.
// Loaded into the background service worker by background.js (importScripts).
//
// Browsers can't read each other's extension storage, so a tiny helper on the PC (a "native
// messaging host", installed once with windows/install-sync.ps1) keeps one shared file:
//   %LOCALAPPDATA%\StudySentry\shared.json
// The file has a revision number. Each browser keeps the copy it last synced ("base"); when
// both sides changed, the changes are merged (points added together, history and badges joined),
// so nothing earned in one browser is lost. The file is signed with the parent PIN, so editing it
// by hand is noticed and reported to the parent. Without the helper, each browser just keeps its own points.

const SYNC_HOST = 'com.studysentry.shared';

function emptyProgress() {
  return { points: 0, earned: 0, redeemed: 0, history: [], streak: { count: 0, lastDay: '' }, badges: [], lastRewardIdx: -1, pending: null };
}
function normProgress(p) { return { ...emptyProgress(), ...(p || {}) }; }
function histKey(h) { return h.id || `${h.t}|${h.goal}|${h.points}`; }
function progressJson(p) {
  p = normProgress(p);
  return JSON.stringify([p.points, p.earned, p.redeemed, p.history.map(histKey), p.streak, (p.badges || []).map(b => b.id), p.pending, p.lastRewardIdx]);
}

// Three-way merge: base B (last synced), local L, remote R.
function mergeProgress(B, L, R) {
  B = normProgress(B); L = normProgress(L); R = normProgress(R);
  const out = { ...R };
  for (const f of ['points', 'earned', 'redeemed']) out[f] = Math.max(0, (Number(R[f]) || 0) + (Number(L[f]) || 0) - (Number(B[f]) || 0));
  const baseKeys = new Set(B.history.map(histKey));
  const remoteKeys = new Set(R.history.map(histKey));
  const extra = L.history.filter(h => !baseKeys.has(histKey(h)) && !remoteKeys.has(histKey(h)));
  out.history = [...R.history, ...extra].sort((a, b) => (a.t || 0) - (b.t || 0)).slice(-300);
  const badgeIds = new Set((R.badges || []).map(b => b.id));
  out.badges = [...(R.badges || []), ...(L.badges || []).filter(b => !badgeIds.has(b.id))];
  const sl = L.streak || {}, sr = R.streak || {};
  out.streak = (sl.lastDay || '') > (sr.lastDay || '') ? sl : (sr.lastDay || '') > (sl.lastDay || '') ? sr : ((sl.count || 0) >= (sr.count || 0) ? sl : sr);
  out.lastRewardIdx = L.lastRewardIdx;
  out.pending = JSON.stringify(L.pending) !== JSON.stringify(B.pending) ? L.pending : R.pending;
  return out;
}

function nativeCall(msg) {
  return new Promise(resolve => {
    try {
      if (!chrome.runtime.sendNativeMessage) return resolve({ ok: false, error: 'Native messaging is not available in this browser', unavailable: true });
      chrome.runtime.sendNativeMessage(SYNC_HOST, msg, r => {
        const err = chrome.runtime.lastError;
        if (err) resolve({ ok: false, error: err.message || String(err) });
        else resolve(r || { ok: false, error: 'No reply from the sharing helper' });
      });
    } catch (e) { resolve({ ok: false, error: String(e) }); }
  });
}

async function hmacHex(key, text) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode('studysentry-share:' + key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function browserName() {
  try {
    if (typeof navigator !== 'undefined') {
      if (navigator.brave) return 'Brave';
      const brands = ((navigator.userAgentData && navigator.userAgentData.brands) || []).map(b => b.brand);
      if (brands.some(b => /Edge/i.test(b))) return 'Edge';
      if (brands.some(b => /Brave/i.test(b))) return 'Brave';
      if (/Edg\//.test(navigator.userAgent || '')) return 'Edge';
    }
  } catch (e) {}
  return 'Chrome';
}

async function getSyncState() {
  const { syncState } = await chrome.storage.local.get('syncState');
  return { rev: 0, base: null, lastOkAt: 0, lastFailAt: 0, lastError: '', everOk: false, alertedAt: 0, tamperAlertAt: 0, ...(syncState || {}) };
}
async function saveSyncState(s) { await chrome.storage.local.set({ syncState: s }); }

let syncChain = Promise.resolve();
let syncTimer = null;
function syncProgress() {
  const run = syncChain.then(doSync).catch(e => ({ ok: false, error: String(e) }));
  syncChain = run.then(() => {});
  return run;
}
// Called after points change (debounced).
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncProgress(); }, 400);
}
// Sync now if the last good sync is older than maxAgeMs; never wait longer than waitMs.
async function syncIfStale(maxAgeMs, waitMs) {
  const settings = await getSettings();
  if (settings.sharedSync === false) return;
  const st = await getSyncState();
  if (Date.now() - Math.max(st.lastOkAt || 0, st.lastFailAt || 0) < maxAgeMs) return;
  await Promise.race([syncProgress(), new Promise(r => setTimeout(r, waitMs || 1500))]);
}

async function doSync() {
  const settings = await getSettings();
  if (settings.sharedSync === false) return { ok: false, off: true };
  const key = settings.pinHash || 'no-pin';
  const by = browserName();
  for (let attempt = 0; attempt < 4; attempt++) {
    const st = await getSyncState();
    const remote = await nativeCall({ op: 'get' });
    if (!remote || !remote.ok) return syncFailed(st, settings, (remote && remote.error) || 'No reply');

    const { progress } = await chrome.storage.local.get('progress');
    const local = normProgress(progress);
    let R = null, tampered = false;
    if (remote.rev && remote.blob) {
      if (remote.sig && remote.sig === await hmacHex(key, remote.blob)) {
        try { R = normProgress(JSON.parse(remote.blob).progress); } catch (e) { tampered = true; }
      } else tampered = true;
    }
    const B = st.base ? normProgress(st.base) : emptyProgress();
    const localChanged = progressJson(local) !== progressJson(B);

    let write = null;
    if (!R) write = local;
    else if (remote.rev === st.rev) write = localChanged ? local : null;
    else if (!localChanged) {
      // Another browser changed it, nothing new here: take theirs.
      await chrome.storage.local.set({ progress: R });
      await saveSyncState({ ...st, rev: remote.rev, base: R, lastOkAt: Date.now(), lastError: '', everOk: true, peer: remote.by || '' });
      return { ok: true, adopted: true, rev: remote.rev };
    } else write = mergeProgress(B, local, R);

    if (tampered) await tamperAlert(st, settings);
    if (!write) {
      await saveSyncState({ ...st, lastOkAt: Date.now(), lastError: '', everOk: true });
      return { ok: true, unchanged: true, rev: remote.rev };
    }
    const blob = JSON.stringify({ v: 1, progress: write });
    const put = await nativeCall({ op: 'put', baseRev: remote.rev || 0, by, blob, sig: await hmacHex(key, blob) });
    if (put && put.ok) {
      const latest = (await chrome.storage.local.get('progress')).progress;
      // If points changed while we were writing, keep those too (they sync on the next round).
      const keep = progressJson(latest) === progressJson(local) ? write : mergeProgress(local, latest, write);
      await chrome.storage.local.set({ progress: keep });
      const st2 = await getSyncState();
      await saveSyncState({ ...st2, rev: put.rev, base: write, lastOkAt: Date.now(), lastError: '', everOk: true });
      if (keep !== write) scheduleSync();
      return { ok: true, wrote: true, rev: put.rev, merged: !!R && write !== local };
    }
    if (!(put && put.conflict)) return syncFailed(await getSyncState(), settings, (put && put.error) || 'Could not write the shared file');
    // Someone wrote in between: go round again with the newer file.
  }
  return { ok: false, error: 'Too many conflicts' };
}

async function syncFailed(st, settings, error) {
  const now = Date.now();
  const next = { ...st, lastFailAt: now, lastError: String(error || 'error').slice(0, 200) };
  // Tell the parent once a day if sharing worked before and has stopped (e.g. the helper was removed).
  if (st.everOk && now - (st.alertedAt || 0) > 24 * 3600000 && now - (st.lastOkAt || 0) > 10 * 60000) {
    next.alertedAt = now;
    sendTelegram(`⚠️ Points sharing between browsers stopped working in ${browserName()} (${next.lastError}). Points still count in this browser. If you didn't remove the helper, run windows\\install-sync.ps1 again.`);
  }
  await saveSyncState(next);
  return { ok: false, error: next.lastError };
}

async function tamperAlert(st, settings) {
  const now = Date.now();
  if (now - (st.tamperAlertAt || 0) < 6 * 3600000) return;
  await saveSyncState({ ...(await getSyncState()), tamperAlertAt: now });
  sendTelegram(`⚠️ The shared points file on the PC was changed outside StudySentry (or another browser uses a different parent PIN). ${browserName()} replaced it with its own points. Use the same parent PIN in all browsers.`);
}

async function syncStatus() {
  const settings = await getSettings();
  const st = await getSyncState();
  return {
    enabled: settings.sharedSync !== false, browser: browserName(),
    ok: !!st.lastOkAt && st.lastOkAt >= (st.lastFailAt || 0), lastOkAt: st.lastOkAt, lastFailAt: st.lastFailAt,
    lastError: st.lastError, everOk: st.everOk, peer: st.peer || ''
  };
}

if (typeof module !== 'undefined') module.exports = { mergeProgress, emptyProgress, progressJson };
