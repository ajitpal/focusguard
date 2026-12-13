const $ = id => document.getElementById(id);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));

let pin = '';
let firstRun = false;

function setMsg(id, text, ok) {
  const m = $(id);
  m.className = 'msg ' + (ok ? 'ok' : 'err');
  m.textContent = text;
}

function showTgStatus(t) {
  if (!t) { $('tgStatus').textContent = ''; return; }
  const when = new Date(t.at).toLocaleString();
  $('tgStatus').className = 'msg ' + (t.ok ? 'ok' : 'err');
  $('tgStatus').textContent = t.ok ? `Last Telegram message sent OK (${when}).` : `Last Telegram message FAILED (${when}): ${t.error}`;
}

function prettyKey(k) {
  if (k.startsWith('yt:')) return 'YouTube video ' + k.slice(3);
  return k;
}

async function loadLists() {
  const r = await send({ type: 'getLists', pin });
  if (!r.ok) return;
  const render = (box, items, list) => {
    box.innerHTML = '';
    if (!items.length) { box.textContent = 'Nothing here yet.'; return; }
    for (const it of items) {
      const key = typeof it === 'string' ? it : it.key;
      const label = typeof it === 'string' ? prettyKey(it) : (it.label || prettyKey(key));
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:10px;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #f1f5f9';
      const text = document.createElement('span');
      text.textContent = label + (it.at ? `  ·  ${new Date(it.at).toLocaleDateString()}` : '');
      text.style.cssText = 'color:#0f172a;font-size:14px;word-break:break-all';
      const btn = document.createElement('button');
      btn.className = 'ghost';
      btn.style.cssText = 'padding:6px 12px;font-size:13px;flex:none';
      btn.textContent = list === 'blocked' ? 'Unblock' : 'Remove';
      btn.onclick = async () => { await send({ type: 'removeFromList', pin, list, key }); loadLists(); };
      row.append(text, btn);
      box.append(row);
    }
  };
  render($('blockedList'), [...r.blockedLinks].reverse(), 'blocked');
  render($('alwaysList'), [...r.alwaysAllowed].reverse(), 'always');
}

async function loadBalance() {
  const d = await send({ type: 'getProgress' });
  if (!d.ok) return;
  $('balanceText').textContent = `Balance: ${d.progress.points} points${d.money ? ` (≈ ${d.money})` : ''} · earned in total: ${d.progress.earned} · redeemed: ${d.progress.redeemed || 0}`;
}

async function openForm() {
  const r = await send({ type: 'getSettings', pin });
  if (!r.ok) { setMsg('gateMsg', 'Wrong PIN'); return; }
  const s = r.settings;
  $('gate').classList.add('hidden');
  $('form').classList.remove('hidden');
  $('childName').value = s.childName || '';
  $('consent').checked = !!s.consentAt;
  $('consentDate').textContent = s.consentAt ? `You agreed on ${new Date(s.consentAt).toLocaleString()}.` : 'StudySentry stays switched off until you agree and save.';
  $('tgToken').value = s.tgToken || '';
  $('tgChatId').value = s.tgChatId || '';
  $('warnSeconds').value = String(s.warnSeconds || 45);
  $('shortsMode').value = s.shortsMode || 'warn';
  $('relevanceCheck').checked = !!s.relevanceCheck;
  $('blockedPatterns').value = (s.blockedPatterns || []).join('\n');
  $('blockedSearchWords').value = (s.blockedSearchWords || []).join('\n');
  $('maxSelfAllows').value = String(s.maxSelfAllows ?? 2);
  $('notifyNewLinks').checked = s.notifyNewLinks !== false;
  $('parentChat').checked = s.parentChat !== false;
  $('parentName').value = s.parentName || 'Parent';
  $('videoApproval').value = s.videoApproval || 'notify';
  loadLists();
  $('rewards').value = (s.rewards || []).join('\n');
  $('rewardNeedsApproval').checked = s.rewardNeedsApproval !== false;
  $('moneyPer100').value = s.moneyPer100 || 0;
  $('currency').value = s.currency || '₹';
  loadBalance();
  showTgStatus(r.tgStatus);
  $('allowlist').value = (s.allowlist || []).join('\n');
  const pick = (id, v, d) => { const e = $(id); e.value = String(v ?? d); if (e.value === '') { const o = document.createElement('option'); o.value = o.textContent = String(v); e.append(o); e.value = String(v); } };
  pick('presenceVideoMinutes', s.presenceVideoMinutes, 5);
  pick('presenceReadMinutes', s.presenceReadMinutes, 3);
  pick('maxSessionMinutes', s.maxSessionMinutes, 120);
  pick('maxTimeChanges', s.maxTimeChanges, 3);
  pick('idleEndMinutes', s.idleEndMinutes, 30);
  $('goalTemplates').value = (s.goalTemplates || []).join('\n');
  $('sharedSync').checked = s.sharedSync !== false;
  $('extId').textContent = chrome.runtime.id;
  showSync();
  if (firstRun) {
    $('firstRunText').textContent = 'First, create a parent PIN (at least 4 digits). Keep it secret from your child.';
    $('pinHint').textContent = '(required)';
  }
}

async function init() {
  const r = await send({ type: 'verifyPin', pin: '' });
  if (r.firstRun) { firstRun = true; openForm(); return; }
  $('gate').classList.remove('hidden');
  $('gatePin').focus();
}

$('gateBtn').onclick = async () => {
  pin = $('gatePin').value;
  const r = await send({ type: 'verifyPin', pin });
  if (r.ok) openForm(); else setMsg('gateMsg', 'Wrong PIN');
};
$('gatePin').addEventListener('keydown', e => { if (e.key === 'Enter') $('gateBtn').click(); });

$('saveBtn').onclick = async () => {
  const p1 = $('newPin').value, p2 = $('newPin2').value;
  if (!$('consent').checked) { setMsg('saveMsg', 'Please read the data notice at the top and tick the box to agree before saving.'); $('consentCard').scrollIntoView({ behavior: 'smooth' }); return; }
  if (firstRun && p1.length < 4) { setMsg('saveMsg', 'Please create a PIN with at least 4 digits.'); return; }
  if (p1 && p1 !== p2) { setMsg('saveMsg', 'The two PINs do not match.'); return; }
  if (p1 && p1.length < 4) { setMsg('saveMsg', 'PIN must be at least 4 characters.'); return; }
  const settings = {
    childName: $('childName').value.trim() || 'Student',
    tgToken: $('tgToken').value.trim(),
    tgChatId: $('tgChatId').value.trim(),
    warnSeconds: Number($('warnSeconds').value),
    shortsMode: $('shortsMode').value,
    relevanceCheck: $('relevanceCheck').checked,
    blockedSearchWords: $('blockedSearchWords').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean),
    maxSelfAllows: Number($('maxSelfAllows').value),
    notifyNewLinks: $('notifyNewLinks').checked,
    parentChat: $('parentChat').checked,
    parentName: $('parentName').value.trim() || 'Parent',
    rewards: $('rewards').value.split('\n').map(x => x.trim()).filter(Boolean),
    rewardNeedsApproval: $('rewardNeedsApproval').checked,
    moneyPer100: Number($('moneyPer100').value) || 0,
    currency: $('currency').value.trim() || '₹',
    videoApproval: $('videoApproval').value,
    blockedPatterns: $('blockedPatterns').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean),
    allowlist: $('allowlist').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean),
    presenceVideoMinutes: Number($('presenceVideoMinutes').value),
    presenceReadMinutes: Number($('presenceReadMinutes').value),
    maxSessionMinutes: Number($('maxSessionMinutes').value),
    maxTimeChanges: Number($('maxTimeChanges').value),
    idleEndMinutes: Number($('idleEndMinutes').value),
    goalTemplates: $('goalTemplates').value.split('\n').map(x => x.trim()).filter(Boolean),
    sharedSync: $('sharedSync').checked
  };
  const r = await send({ type: 'saveSettings', pin, newPin: p1 || '', settings, consent: $('consent').checked });
  if (!r.ok) { setMsg('saveMsg', r.error || 'Could not save'); return; }
  if (p1) { pin = p1; firstRun = false; $('pinHint').textContent = '(leave empty to keep)'; }
  $('newPin').value = $('newPin2').value = '';
  setMsg('saveMsg', 'Saved ✔', true);
};

$('findBtn').onclick = async () => {
  const token = $('tgToken').value.trim();
  if (!token) { setMsg('tgMsg', 'Paste the bot token first.'); return; }
  const r = await send({ type: 'findChatId', pin, token });
  if (!r.ok) { setMsg('tgMsg', r.error || 'Could not reach Telegram'); return; }
  if (!r.chats.length) { setMsg('tgMsg', 'No messages found. Open your bot in Telegram, press Start, send "hi", then try again.'); return; }
  const pick = $('chatPick');
  pick.innerHTML = '';
  r.chats.forEach(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = `${c.name} (${c.id})`; pick.append(o); });
  pick.classList.remove('hidden');
  $('tgChatId').value = r.chats[0].id;
  pick.onchange = () => { $('tgChatId').value = pick.value; };
  setMsg('tgMsg', 'Found it. Press "Save settings", then "Send test message".', true);
};

$('testBtn').onclick = async () => {
  const r = await send({ type: 'testTelegram', pin });
  const st = await send({ type: 'getStatus' });
  showTgStatus(st.tgStatus);
  if (r.ok) setMsg('tgMsg', 'Test message sent — check Telegram.', true);
  else setMsg('tgMsg', (r.error || 'Failed') + ' (did you save first?)');
};

$('redeemBtn').onclick = async () => {
  const n = Number($('redeemPts').value) || 0;
  if (n <= 0) { setMsg('redeemMsg', 'Enter how many points to redeem.'); return; }
  const r = await send({ type: 'redeemPoints', pin, points: n });
  if (r.ok) { setMsg('redeemMsg', `Done. Balance now ${r.balance}.`, true); $('redeemPts').value = ''; loadBalance(); }
  else setMsg('redeemMsg', r.error || 'Failed');
};

$('addBtn').onclick = async () => {
  const n = $('addPts').value.trim(), streak = $('addStreak').value.trim();
  if (!n && !streak) { setMsg('addMsg', 'Enter points to add, or a streak.'); return; }
  const r = await send({ type: 'addPoints', pin, points: n ? Number(n) : 0, reason: $('addReason').value, countLevel: $('addLevel').checked, streakDays: streak === '' ? null : Number(streak) });
  if (r.ok) {
    setMsg('addMsg', `Done. Balance now ${r.balance} points${streak !== '' ? `, streak ${r.streak} days` : ''}.`, true);
    $('addPts').value = ''; $('addReason').value = ''; $('addStreak').value = '';
    loadBalance();
  } else setMsg('addMsg', r.error || 'Failed');
};

$('exportBtn').onclick = async () => {
  const r = await send({ type: 'exportProgress', pin });
  if (!r.ok) { setMsg('backupMsg', r.error || 'Failed'); return; }
  const blob = new Blob([JSON.stringify(r.file, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `StudySentry-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  setMsg('backupMsg', `Backup saved to your Downloads folder (${r.file.progress.points} points).`, true);
};

$('importBtn').onclick = async () => {
  const f = $('importFile').files && $('importFile').files[0];
  if (!f) { setMsg('backupMsg', 'Choose a backup file first.'); return; }
  let data;
  try { data = JSON.parse(await f.text()); } catch (e) { setMsg('backupMsg', 'That file could not be read.'); return; }
  const pts = data && data.progress ? Number(data.progress.points) || 0 : 0;
  if (!confirm(`Restore this backup? His balance will become ${pts} points, and the current points, streak, badges and history will be replaced.`)) return;
  const r = await send({ type: 'importProgress', pin, data });
  if (r.ok) { setMsg('backupMsg', `Restored: ${r.balance} points, streak ${r.streak} days, ${r.goals} goals finished.`, true); $('importFile').value = ''; loadBalance(); }
  else setMsg('backupMsg', r.error || 'Failed');
};

$('lockBtn').onclick = async () => { await send({ type: 'parentLock' }); setMsg('saveMsg', 'Free browsing cancelled.', true); };
$('endBtn').onclick = async () => { await send({ type: 'endEarly' }); setMsg('saveMsg', 'Session ended (summary sent).', true); };

async function showSync() {
  const r = await send({ type: 'syncStatus' });
  const m = $('syncState');
  if (!r.enabled) { m.className = 'msg'; m.textContent = 'Sharing is switched off.'; return; }
  if (r.ok) { m.className = 'msg ok'; m.textContent = `Working — last shared ${new Date(r.lastOkAt).toLocaleString()}.`; return; }
  m.className = 'msg err';
  m.textContent = r.everOk ? `Not working right now: ${r.lastError || 'helper not reachable'}.` : 'Not set up yet: install the helper with windows\\install-sync.ps1, then press "Sync now".';
}

$('syncBtn').onclick = async () => {
  $('syncState').className = 'msg';
  $('syncState').textContent = 'Syncing…';
  await send({ type: 'syncNow', pin });
  showSync();
  loadBalance();
};

$('tplResetBtn').onclick = () => {
  $('goalTemplates').value = DEFAULT_GOAL_TEMPLATES.join('\n');
  setMsg('saveMsg', 'Default ideas restored — press "Save settings" to keep them.', true);
};

init();
