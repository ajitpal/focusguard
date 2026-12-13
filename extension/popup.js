const $ = id => document.getElementById(id);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));

(async () => {
  const st = await send({ type: 'getStatus' });
  const s = st.session;
  if (st.noConsent) {
    $('idle').classList.remove('hidden');
    $('idleText').textContent = 'StudySentry is not switched on yet. A parent needs to open Parent settings, read the data notice and agree.';
    $('startBtn').classList.add('hidden');
    $('settingsBtn').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
    return;
  }
  const running = !!st.running && !!st.study;
  const chips = $('chips');
  const chip = (t, c) => { const e = document.createElement('span'); e.className = 'chip ' + (c || ''); e.textContent = t; chips.append(e); };
  chip(`⭐ ${st.points || 0}${st.money ? ` ≈ ${st.money}` : ''}`);
  if (st.level) chip(`Lv ${st.level.level}`, 'green');
  if (st.streak && st.streak.count) chip(`🔥 ${st.streak.count}`, 'orange');
  if (running) {
    $('running').classList.remove('hidden');
    $('goal').textContent = s.goal;
    showStudy(st.study);
    const ev = s.events || [];
    const w = ev.filter(e => e.type === 'warned').length;
    $('stats').textContent = `${w} distraction warning(s) so far · ${(s.videos || []).length} video(s)`;
    document.querySelectorAll('[data-delta]').forEach(b => b.onclick = async () => {
      $('timeMsg').textContent = '…';
      const r = await send({ type: 'changeTime', delta: Number(b.dataset.delta) });
      if (!r.ok) { $('timeMsg').textContent = '⚠ ' + (r.error || 'Could not change the time'); return; }
      showStudy(r);
      $('timeMsg').textContent = `✔ Goal time is now ${r.minutes} min. Your parent was told.`;
    });
  } else {
    $('idle').classList.remove('hidden');
    if (st.unlockUntil > Date.now()) {
      $('idleText').textContent = `Free browsing (parent unlock) until ${new Date(st.unlockUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
    }
  }

  function showStudy(study) {
    $('left').textContent = Math.max(0, Math.ceil(study.remainingMs / 60000));
    $('total').textContent = `of ${study.minutes} min of real study`;
    $('paused').textContent = study.counting ? '' : '⏸ ' + (study.pausedText || 'Timer paused');
    $('changesLeft').textContent = study.changesLeft > 0 ? `(${study.changesLeft} change(s) left)` : '(no changes left)';
    document.querySelectorAll('[data-delta]').forEach(b => { b.disabled = !(study.changesLeft > 0); });
  }

  if (!st.telegramSet || (st.tgStatus && !st.tgStatus.ok)) {
    $('tgWarn').classList.remove('hidden');
    $('tgWarn').textContent = !st.telegramSet ? '⚠ Telegram alerts are not set up.' : '⚠ Telegram alerts failing: ' + st.tgStatus.error;
  }

  $('endBtn').onclick = async () => {
    if (!confirm('End the session early? Your parent will be told.')) return;
    await send({ type: 'endEarly' });
    chrome.tabs.create({ url: chrome.runtime.getURL('session.html?mode=end') });
    window.close();
  };
  $('startBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('session.html') }); window.close(); };
  if (st.chatOn) {
    $('chatRow').classList.remove('hidden');
    $('chatBtn').textContent = st.chatUnread ? `💬 Messages (${st.chatUnread} new from ${st.parentName})` : `💬 Message ${st.parentName}`;
    $('chatBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('messages.html') }); window.close(); };
  }
  $('progressBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('progress.html') }); window.close(); };
  $('planBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('planner.html') }); window.close(); };
  $('settingsBtn').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
})();
