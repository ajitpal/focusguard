// StudySentry content script: asks the background whether this page is on-topic,
// shows the warning overlay with a countdown, and the "is this video for your goal?" check.
(() => {
  if (window.top !== window) return;

  let lastHref = null;
  let overlay = null;
  let pauseTimer = null;
  let countdownTimer = null;
  let lastVideoId = null;
  let lastSentTitle = '';
  let lastInput = Date.now();

  // Mouse / keyboard on this page (the background also uses the system-wide idle state).
  ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(t =>
    window.addEventListener(t, () => { lastInput = Date.now(); }, { capture: true, passive: true }));

  function send(msg) {
    return new Promise(resolve => {
      try {
        chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; resolve(r || null); });
      } catch (e) { resolve(null); }
    });
  }

  // ---------- page checks ----------
  async function check() {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
    removeOverlay();
    const r = await send({ type: 'check', url: href });
    if (!r || location.href !== href) return;
    if (r.action === 'warn') showWarning(r, href);
    else if (r.youtubeWatch) watchYouTubeTitle();
  }

  setInterval(check, 700);
  // While this tab is in front, check every 5 s whether the parent tapped Block on Telegram.
  setInterval(() => {
    if (document.visibilityState === 'visible' && !overlay) send({ type: 'pollDecision', url: location.href });
  }, 5000);
  document.addEventListener('yt-navigate-finish', check);
  window.addEventListener('popstate', check);
  check();

  // ---------- overlay helpers ----------
  function pauseMedia() {
    document.querySelectorAll('video, audio').forEach(m => { try { m.pause(); } catch (e) {} });
  }

  // While the overlay is up, swallow keyboard shortcuts aimed at the page
  // (e.g. arrow keys that would scroll to the next Short and reset the countdown).
  function blockKeys(e) {
    if (overlay && e.target !== overlay) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }
  ['keydown', 'keypress', 'keyup'].forEach(t => window.addEventListener(t, blockKeys, true));

  function removeOverlay() {
    if (overlay) overlay.remove();
    overlay = null;
    clearInterval(pauseTimer);
    clearInterval(countdownTimer);
  }

  function el(tag, attrs, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const c of children) e.append(c && c.nodeType ? c : document.createTextNode(c ?? ''));
    return e;
  }

  const STYLE = `
    :host { all: initial; }
    .bg { position: fixed; inset: 0; background: rgba(15, 23, 42, .92); z-index: 2147483647;
          display: flex; align-items: center; justify-content: center;
          font-family: "Segoe UI", system-ui, sans-serif; }
    .card { background: #fff; color: #0f172a; border-radius: 18px; padding: 32px 36px; max-width: 520px; width: calc(100% - 48px);
            box-shadow: 0 20px 60px rgba(0,0,0,.4); text-align: center; }
    .emoji { font-size: 44px; line-height: 1; }
    h1 { font-size: 22px; margin: 12px 0 6px; }
    p { font-size: 15px; color: #334155; margin: 6px 0; line-height: 1.45; }
    .goal { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; border-radius: 12px; padding: 12px 14px; margin: 16px 0; font-size: 16px; font-weight: 600; }
    .timer { font-size: 13px; color: #b91c1c; margin-top: 10px; }
    .count { font-weight: 700; }
    .row { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 18px; }
    button { font: inherit; font-size: 15px; border: 0; border-radius: 10px; padding: 11px 18px; cursor: pointer; }
    .primary { background: #2563eb; color: #fff; font-weight: 600; }
    .primary:hover { background: #1d4ed8; }
    .ghost { background: #f1f5f9; color: #334155; }
    .ghost:hover { background: #e2e8f0; }
    textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 14px; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; margin-top: 12px; min-height: 70px; }
    .small { font-size: 12px; color: #64748b; }
    .status { font-size: 13px; color: #0f766e; margin-top: 14px; }
    .vtitle { font-style: italic; color: #0f172a; }
  `;

  function mount(card) {
    removeOverlay();
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    root.append(el('style', {}, STYLE), el('div', { class: 'bg' }, card));
    (document.body || document.documentElement).append(host);
    overlay = host;
    pauseMedia();
    pauseTimer = setInterval(() => {
      pauseMedia();
      // Re-attach if the page tries to remove us
      if (overlay && !overlay.isConnected) (document.body || document.documentElement).append(overlay);
    }, 400);
  }

  function goBack(host) {
    send({ type: 'wentBack', host });
    removeOverlay();
    if (history.length > 1) history.back();
    else send({ type: 'closeTab' });
  }

  // ---------- off-topic warning with countdown + live parent decision ----------
  let decisionTimer = null;

  function showWarning(r, href) {
    const isDistraction = r.reason === 'distraction';
    const isApproval = r.reason === 'approval';
    let secondsLeft = Number(r.warnSeconds) || 45;
    let extended = false;
    let finished = false;

    const countEl = el('span', { class: 'count' }, String(secondsLeft));
    const statusEl = el('p', { class: 'status' }, '📲 Your parent has been sent a message and can allow it.');
    const reasonBox = el('textarea', { placeholder: 'How does this help with your goal? (your parent will see this)' });
    const reasonWrap = el('div', { style: 'display:none' },
      reasonBox,
      el('div', { class: 'row' },
        el('button', { class: 'primary', onclick: async () => {
          const reason = reasonBox.value.trim();
          if (reason.length < 8) { reasonBox.focus(); reasonBox.style.borderColor = '#dc2626'; return; }
          const res = await send({ type: 'neededForStudy', url: href, reason });
          if (res && res.waiting) {
            reasonWrap.style.display = 'none';
            statusEl.textContent = isApproval
              ? '🙋 Your parent has your reason — waiting for their answer…'
              : '🙋 You have used your self-unlocks for this session. Your parent has your reason — waiting for their answer…';
            return;
          }
          finished = true;
          removeOverlay();
          watchParentDecision(href);
        } }, 'Continue — it\'s for study')
      )
    );

    const title = isApproval
      ? 'This video needs your parent\'s approval'
      : isDistraction
        ? `${cap(r.label)} is off during study time`
        : `${r.label} isn't on your study list`;
    if (isApproval) {
      statusEl.textContent = '📲 Your parent has been sent this video. It starts by itself if they approve.';
      watchYouTubeTitle();
    }

    const card = el('div', { class: 'card' },
      el('div', { class: 'emoji' }, isApproval ? '⏳' : isDistraction ? '📵' : '🧭'),
      el('h1', {}, title),
      el('p', {}, 'You set this goal for yourself:'),
      el('div', { class: 'goal' }, r.goal || ''),
      el('p', {}, `${r.minutesLeft} minute(s) left in this session. You can do it! 💪`),
      el('div', { class: 'row' },
        el('button', { class: 'primary', onclick: () => { finished = true; goBack(r.label); } }, '← Back to studying'),
        el('button', { class: 'ghost', onclick: () => {
          reasonWrap.style.display = 'block';
          reasonBox.focus();
          if (!extended) { secondsLeft += 30; extended = true; }
        } }, isApproval ? 'Tell my parent why' : 'I need this for study')
      ),
      reasonWrap,
      statusEl,
      el('div', { class: 'timer' }, isApproval ? 'Closes in ' : 'Blocked in ', countEl, ' s unless your parent allows it')
    );

    mount(card);

    countdownTimer = setInterval(() => {
      secondsLeft -= 1;
      countEl.textContent = String(Math.max(0, secondsLeft));
      if (secondsLeft <= 0 && !finished) {
        finished = true;
        clearInterval(countdownTimer);
        send({ type: 'warnTimeout', url: href, reason: r.reason }).then(res => { if (res && res.allowed) removeOverlay(); });
      }
    }, 1000);

    // Ask every 3 s whether the parent tapped Allow or Block on Telegram
    clearInterval(decisionTimer);
    decisionTimer = setInterval(async () => {
      if (!overlay || finished || location.href !== href) { clearInterval(decisionTimer); return; }
      const d = await send({ type: 'pollDecision', url: href });
      if (!d || finished) return;
      if (d.status === 'allowed') {
        finished = true;
        clearInterval(decisionTimer);
        statusEl.textContent = '✅ Your parent allowed this.';
        setTimeout(removeOverlay, 1200);
      } else if (d.status === 'blocked') {
        finished = true;
        clearInterval(decisionTimer);
        statusEl.textContent = '⛔ Your parent blocked this.';
      }
    }, 3000);
  }

  // After he opened something himself, keep checking for a parent Block for 10 minutes.
  let watchTimer = null;
  function watchParentDecision(url) {
    clearInterval(watchTimer);
    const until = Date.now() + 10 * 60000;
    watchTimer = setInterval(() => {
      if (location.href !== url || Date.now() > until) { clearInterval(watchTimer); return; }
      send({ type: 'pollDecision', url });   // the background closes the page if the parent tapped Block
    }, 4000);
  }

  function cap(t) { t = t || ''; return t.charAt(0).toUpperCase() + t.slice(1); }

  // ---------- floating timer: real study time left (or free time) ----------
  // The study timer only runs while time is counted (video playing / he is active on a study page).
  let timerHost = null, timerText = null, timerGoal = null, timerState = null, timerOpen = false;
  let timerSub = null, timerCtl = null, timerNote = null, fitBtn = null;

  function mediaPlaying() {
    return [...document.querySelectorAll('video, audio')].some(m => !m.paused && !m.ended && m.readyState > 2);
  }
  function youtubeVideo() {
    if (!/(^|\.)youtube\.com$/.test(location.hostname) || location.pathname !== '/watch') return null;
    const v = document.querySelector('video');
    if (!v || !isFinite(v.duration) || v.duration <= 0) return null;
    return v;
  }

  function buildTimer() {
    timerHost = document.createElement('div');
    const root = timerHost.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .pill { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; font-family: "Segoe UI", system-ui, sans-serif;
              background: #1e3a8a; color: #fff; border-radius: 999px; padding: 8px 14px; box-shadow: 0 6px 20px rgba(0,0,0,.25);
              font-size: 14px; cursor: pointer; max-width: 340px; user-select: none; opacity: .93; }
      .pill.free { background: #15803d; }
      .pill.low { background: #b45309; }
      .pill.paused { background: #475569; }
      .time { font-weight: 700; font-variant-numeric: tabular-nums; }
      .sub { display: block; font-size: 12px; opacity: .9; margin-top: 2px; }
      .sub:empty { display: none; }
      .goal, .ctl { display: none; margin-top: 6px; font-size: 12.5px; line-height: 1.35; white-space: pre-line; opacity: .95; }
      .open .goal, .open .ctl { display: block; }
      .pill.open { border-radius: 14px; }
      .ctl button { font: inherit; font-size: 12.5px; border: 0; border-radius: 8px; padding: 5px 9px; margin: 4px 4px 0 0; cursor: pointer;
                    background: rgba(255,255,255,.18); color: #fff; }
      .ctl button:hover { background: rgba(255,255,255,.3); }
      .ctl button.fit { background: #fbbf24; color: #1e293b; font-weight: 600; }
      .note { display: block; margin-top: 4px; font-size: 12px; }`;
    const pill = document.createElement('div');
    pill.className = 'pill';
    timerText = document.createElement('span');
    timerSub = document.createElement('span');
    timerSub.className = 'sub';
    timerGoal = document.createElement('div');
    timerGoal.className = 'goal';
    timerCtl = document.createElement('div');
    timerCtl.className = 'ctl';
    const label = document.createElement('div');
    label.textContent = 'Change the time:';
    timerCtl.append(label);
    for (const d of [-5, 5, 10, 15]) {
      const b = document.createElement('button');
      b.textContent = (d > 0 ? '+' : '−') + Math.abs(d) + ' min';
      b.dataset.delta = String(d);
      b.addEventListener('click', e => { e.stopPropagation(); askChange({ delta: d }); });
      timerCtl.append(b);
    }
    fitBtn = document.createElement('button');
    fitBtn.className = 'fit';
    fitBtn.style.display = 'none';
    fitBtn.addEventListener('click', e => { e.stopPropagation(); if (fitBtn._minutes) askChange({ minutes: fitBtn._minutes, reason: fitBtn._reason }); });
    timerCtl.append(fitBtn);
    timerNote = document.createElement('span');
    timerNote.className = 'note';
    timerCtl.append(timerNote);
    pill.append(timerText, timerSub, timerGoal, timerCtl);
    pill.addEventListener('click', () => { timerOpen = !timerOpen; pill.classList.toggle('open', timerOpen); });
    root.append(style, pill);
    timerHost._pill = pill;
  }

  async function askChange(change) {
    timerNote.textContent = '…';
    const r = await send({ type: 'changeTime', ...change });
    if (!r) { timerNote.textContent = ''; return; }
    if (!r.ok) { timerNote.textContent = '⚠ ' + (r.error || 'Could not change the time'); return; }
    applyStudy(r);
    timerNote.textContent = `✔ Now ${r.minutes} min · ${r.changesLeft} change(s) left · your parent was told`;
  }

  function applyStudy(st, extra) {
    timerState = { kind: 'study', remaining: st.remainingMs, counting: !!st.counting, at: Date.now(),
      minutes: st.minutes, countedMs: st.countedMs, pausedText: st.pausedText || '', changesLeft: st.changesLeft, maxMinutes: st.maxMinutes,
      ...(timerState && timerState.kind === 'study' ? { goal: timerState.goal, points: timerState.points, streak: timerState.streak } : {}),
      ...(extra || {}) };
  }

  async function refreshTimerState() {
    const st = await send({ type: 'getStatus' });
    if (!st) return;
    const now = Date.now();
    const had = timerState;
    if (st.running && st.study) {
      applyStudy(st.study, { goal: st.session.goal, points: st.points, streak: st.streak });
    } else if (st.unlockUntil > now) {
      timerState = { kind: st.unlockKind === 'reward' ? 'reward' : 'free', end: st.unlockUntil, points: st.points };
    } else {
      timerState = null;
      // Free time or the session just ended: check this page again (the goal gate comes back)
      if (had) { lastHref = null; check(); }
    }
  }

  function fmt(ms) {
    const t = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
  }

  function studyLeft() {
    if (!timerState || timerState.kind !== 'study') return 0;
    return timerState.counting ? timerState.remaining - Math.min(Date.now() - timerState.at, 6000) : timerState.remaining;
  }

  function tickTimer() {
    if (!timerState) { if (timerHost) timerHost.remove(); return; }
    if (!timerHost) buildTimer();
    if (!timerHost.isConnected && document.documentElement) (document.body || document.documentElement).append(timerHost);
    const pill = timerHost._pill;
    const study = timerState.kind === 'study';
    const left = study ? studyLeft() : timerState.end - Date.now();
    pill.classList.toggle('free', !study);
    pill.classList.toggle('paused', study && !timerState.counting);
    pill.classList.toggle('low', study && timerState.counting && left < 5 * 60000);
    timerText.innerHTML = '';
    if (study) {
      timerText.append(timerState.counting ? '⏱ ' : '⏸ ', Object.assign(document.createElement('span'), { className: 'time', textContent: fmt(left) }), ' left');
      timerSub.textContent = timerState.counting ? '' : (timerState.pausedText || 'Paused');
      timerGoal.textContent = `🎯 ${timerState.goal || ''}` + (timerState.points ? `\n⭐ ${timerState.points} points` : '') +
        (timerState.streak && timerState.streak.count > 1 ? ` · 🔥 ${timerState.streak.count}-day streak` : '') +
        `\nThe timer only runs while you study: video playing or you using this page.`;
      timerCtl.style.display = '';
      const v = youtubeVideo();
      if (v && timerState.changesLeft > 0) {
        const videoLeft = Math.ceil((v.duration - v.currentTime) / 60);
        const need = Math.min(timerState.maxMinutes || 120, Math.ceil((timerState.countedMs || 0) / 60000) + videoLeft + 2);
        if (need > timerState.minutes) {
          fitBtn._minutes = need;
          fitBtn._reason = `to finish the video (${videoLeft} min left in it)`;
          fitBtn.textContent = `🎬 Fit this video → ${need} min`;
          fitBtn.style.display = '';
        } else fitBtn.style.display = 'none';
      } else fitBtn.style.display = 'none';
      if (timerState.changesLeft === 0 && !timerNote.textContent) timerNote.textContent = 'No time changes left this session.';
    } else {
      timerText.append(timerState.kind === 'reward' ? '🎉 Free time ' : '🔓 Free browsing ',
        Object.assign(document.createElement('span'), { className: 'time', textContent: fmt(left) }));
      timerSub.textContent = '';
      timerCtl.style.display = 'none';
      timerGoal.textContent = timerState.kind === 'reward' ? 'You earned this — enjoy! A new goal is asked when it ends.' : 'Unlocked by your parent.';
      if (left <= 0) {
        timerState = null;
        timerHost.remove();
        lastHref = null;      // re-check this page: the gate comes back after time is up
        check();
      }
    }
  }

  // ---------- study heartbeat: tells the background what this page is doing ----------
  async function heartbeat() {
    if (document.visibilityState !== 'visible') return;
    const r = await send({
      type: 'tick', url: location.href, visible: true, focused: document.hasFocus(),
      playing: mediaPlaying(), overlay: !!overlay, inputAgoMs: Date.now() - lastInput
    });
    if (!r) return;
    if (r.over) { timerState = null; lastHref = null; check(); hidePresence(); return; }
    if (!r.study) { hidePresence(); return; }
    applyStudy(r, timerState && timerState.kind === 'study' ? {} : { goal: r.goal });
    if (r.pauseMedia) pauseMedia();
    if (r.presence === 'check') showPresence('check');
    else if (r.presence === 'failed') showPresence('failed');
    else hidePresence();
  }

  // ---------- "Still studying?" ----------
  let presenceHost = null, presenceMode = '', presenceCount = null, presenceTimer = null;
  function showPresence(mode) {
    if (presenceHost && presenceMode === mode) return;
    hidePresence();
    presenceMode = mode;
    presenceHost = document.createElement('div');
    const root = presenceHost.attachShadow({ mode: 'closed' });
    const style = el('style', {}, `
      :host { all: initial; }
      .box { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 2147483646; background: #fff; color: #0f172a;
             font-family: "Segoe UI", system-ui, sans-serif; border-radius: 16px; padding: 18px 22px; box-shadow: 0 12px 40px rgba(0,0,0,.35);
             border: 3px solid #f59e0b; max-width: 420px; text-align: center; }
      h2 { font-size: 19px; margin: 0 0 6px; }
      p { font-size: 14px; color: #334155; margin: 4px 0 12px; line-height: 1.4; }
      button { font: inherit; font-size: 15px; font-weight: 600; border: 0; border-radius: 10px; padding: 10px 20px; cursor: pointer; background: #2563eb; color: #fff; }`);
    presenceCount = el('b', {}, '60');
    const box = mode === 'check'
      ? el('div', { class: 'box' }, el('h2', {}, '👋 Still studying?'),
          el('p', {}, 'You haven\'t touched the mouse or keyboard for a while. Tap the button, or the timer stops in ', presenceCount, ' s.'),
          el('button', { onclick: () => { send({ type: 'presenceHere' }); hidePresence(); } }, 'I\'m here ✋'))
      : el('div', { class: 'box' }, el('h2', {}, '⏸ Timer stopped'),
          el('p', {}, 'You seemed to be away, so the time while nobody was here doesn\'t count. Tap the button or press play to carry on.'),
          el('button', { onclick: () => { send({ type: 'presenceHere' }); hidePresence(); } }, 'I\'m back'));
    root.append(style, box);
    (document.body || document.documentElement).append(presenceHost);
    if (mode === 'check') {
      let n = 60;
      presenceTimer = setInterval(() => { n = Math.max(0, n - 1); presenceCount.textContent = String(n); }, 1000);
    }
  }
  function hidePresence() {
    clearInterval(presenceTimer);
    if (presenceHost) presenceHost.remove();
    presenceHost = null; presenceMode = '';
  }

  refreshTimerState().then(tickTimer);
  setInterval(tickTimer, 1000);
  setInterval(() => refreshTimerState(), 20000);
  setInterval(heartbeat, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') heartbeat(); });
  setTimeout(heartbeat, 1500);

  // ---------- YouTube: record titles and ask when off-goal ----------
  function currentVideoTitle() {
    const h = document.querySelector('ytd-watch-metadata h1, h1.ytd-watch-metadata, h1.title');
    const t = (h && h.textContent || '').trim();
    if (t) return t;
    return document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube\s*$/, '').trim();
  }

  function watchYouTubeTitle() {
    let vid;
    try { vid = new URL(location.href).searchParams.get('v'); } catch (e) { return; }
    if (!vid || vid === lastVideoId) return;
    lastVideoId = vid;
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      if (new URL(location.href).searchParams.get('v') !== vid) { clearInterval(timer); return; }
      const title = currentVideoTitle();
      const fresh = title && title !== 'YouTube' && title !== lastSentTitle;
      if (!(fresh && tries >= 2) && tries < 10) return;
      clearInterval(timer);
      if (!title) return;
      lastSentTitle = title;
      const r = await send({ type: 'videoTitle', videoId: vid, title, url: location.href });
      if (r && r.ask && new URL(location.href).searchParams.get('v') === vid) showRelevanceCheck(vid, title, r.goal);
    }, 1000);
  }

  function showRelevanceCheck(videoId, title, goal) {
    const card = el('div', { class: 'card' },
      el('div', { class: 'emoji' }, '👀'),
      el('h1', {}, 'Quick check'),
      el('p', {}, 'Is this video for your goal?'),
      el('div', { class: 'goal' }, goal || ''),
      el('p', { class: 'vtitle' }, '“' + title + '”'),
      el('div', { class: 'row' },
        el('button', { class: 'primary', onclick: () => { send({ type: 'relevanceAnswer', videoId, answer: 'yes' }); removeOverlay(); watchParentDecision(location.href); } }, 'Yes, it\'s for study'),
        el('button', { class: 'ghost', onclick: () => { send({ type: 'relevanceAnswer', videoId, answer: 'no' }); goBack('youtube.com'); } }, 'No, take me back')
      ),
      el('p', { class: 'small' }, 'Video titles from this session are shared with your parent.')
    );
    mount(card);
  }
  // ---------- 1.6: a message from the parent ----------
  let msgHost = null, msgShownId = '';
  function showParentMessage(m, parentName) {
    if (!m || m.dir !== 'in' || m.acked) return false;
    if (msgHost && msgShownId === m.id) return true;
    hideParentMessage();
    msgShownId = m.id;
    msgHost = document.createElement('div');
    const root = msgHost.attachShadow({ mode: 'closed' });
    const style = el('style', {}, `
      :host { all: initial; }
      .box { position: fixed; right: 20px; top: 20px; z-index: 2147483646; background: #fff; color: #0f172a; width: 340px; max-width: calc(100vw - 40px);
             font-family: "Segoe UI", system-ui, sans-serif; border-radius: 16px; padding: 16px 18px; box-shadow: 0 12px 40px rgba(0,0,0,.35);
             border: 3px solid #2563eb; }
      .who { font-size: 13px; font-weight: 700; color: #1d4ed8; margin: 0 0 6px; }
      .text { font-size: 16px; line-height: 1.4; margin: 0 0 12px; white-space: pre-wrap; word-wrap: break-word; max-height: 40vh; overflow: auto; }
      .row { display: flex; gap: 8px; }
      button { font: inherit; font-size: 14px; font-weight: 600; border: 0; border-radius: 10px; padding: 9px 14px; cursor: pointer; flex: 1; }
      .primary { background: #2563eb; color: #fff; }
      .ghost { background: #f1f5f9; color: #334155; }`);
    const when = new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const box = el('div', { class: 'box', role: 'alert' },
      el('p', { class: 'who' }, `💬 Message from ${parentName || 'Parent'} · ${when}`),
      el('p', { class: 'text' }, m.text),
      el('div', { class: 'row' },
        el('button', { class: 'primary', onclick: () => { send({ type: 'chatAck', id: m.id }); hideParentMessage(); } }, '👍 Got it'),
        el('button', { class: 'ghost', onclick: () => { send({ type: 'openMessages', reply: m.id }); hideParentMessage(); } }, '✍️ Reply')));
    root.append(style, box);
    (document.body || document.documentElement).append(msgHost);
    send({ type: 'chatSeen', ids: [m.id] });
    return true;
  }
  function hideParentMessage() {
    if (msgHost) msgHost.remove();
    msgHost = null; msgShownId = '';
  }
  // New messages are pushed by the background; on page load we also ask for one not yet answered with "Got it".
  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.type !== 'parentMessage') return;
      if (document.visibilityState !== 'visible') { sendResponse({ shown: false }); return; }
      send({ type: 'chatPending' }).then(st => sendResponse({ shown: showParentMessage(msg.message, st && st.parentName) }));
      return true;
    });
  } catch (e) {}
  function checkPendingMessage() {
    if (document.visibilityState !== 'visible') return;
    send({ type: 'chatPending' }).then(st => {
      if (st && st.pending) showParentMessage(st.pending, st.parentName);
      else if (msgHost && st && !st.pending) hideParentMessage();
    });
  }
  setTimeout(checkPendingMessage, 1200);
  document.addEventListener('visibilitychange', checkPendingMessage);
})();
