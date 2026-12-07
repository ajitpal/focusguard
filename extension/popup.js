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
  const running = s && s.active && s.endsAt > Date.now();
  const chips = $('chips');
  const chip = (t, c) => { const e = document.createElement('span'); e.className = 'chip ' + (c || ''); e.textContent = t; chips.append(e); };
  chip(`⭐ ${st.points || 0}${st.money ? ` ≈ ${st.money}` : ''}`);
  if (st.level) chip(`Lv ${st.level.level}`, 'green');
  if (st.streak && st.streak.count) chip(`🔥 ${st.streak.count}`, 'orange');
  if (running) {
    $('running').classList.remove('hidden');
    $('goal').textContent = s.goal;
    $('left').textContent = Math.max(0, Math.round((s.endsAt - Date.now()) / 60000));
    const ev = s.events || [];
    const w = ev.filter(e => e.type === 'warned').length;
    $('stats').textContent = `${w} distraction warning(s) so far · ${(s.videos || []).length} video(s)`;
  } else {
    $('idle').classList.remove('hidden');
    if (st.unlockUntil > Date.now()) {
      $('idleText').textContent = `Free browsing (parent unlock) until ${new Date(st.unlockUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
    }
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
  $('progressBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('progress.html') }); window.close(); };
  $('planBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('planner.html') }); window.close(); };
  $('settingsBtn').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
})();
