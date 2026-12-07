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

  // ---------- floating timer: time left for the goal (or free time) ----------
  let timerHost = null, timerText = null, timerGoal = null, timerState = null, timerOpen = false;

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
      .time { font-weight: 700; font-variant-numeric: tabular-nums; }
      .goal { display: none; margin-top: 6px; font-size: 12.5px; line-height: 1.35; white-space: pre-line; opacity: .95; }
      .open .goal { display: block; }
      .pill.open { border-radius: 14px; }`;
    const pill = document.createElement('div');
    pill.className = 'pill';
    timerText = document.createElement('span');
    timerGoal = document.createElement('div');
    timerGoal.className = 'goal';
    pill.append(timerText, timerGoal);
    pill.addEventListener('click', () => { timerOpen = !timerOpen; pill.classList.toggle('open', timerOpen); });
    root.append(style, pill);
    timerHost._pill = pill;
  }

  async function refreshTimerState() {
    const st = await send({ type: 'getStatus' });
    if (!st) return;
    const now = Date.now();
    const had = timerState;
    if (st.session && st.session.active && st.session.endsAt > now) {
      timerState = { kind: 'study', end: st.session.endsAt, goal: st.session.goal, points: st.points, streak: st.streak };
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

  function tickTimer() {
    if (!timerState) { if (timerHost) timerHost.remove(); return; }
    if (!timerHost) buildTimer();
    if (!timerHost.isConnected && document.documentElement) (document.body || document.documentElement).append(timerHost);
    const left = timerState.end - Date.now();
    const pill = timerHost._pill;
    pill.classList.toggle('free', timerState.kind !== 'study');
    pill.classList.toggle('low', timerState.kind === 'study' && left < 5 * 60000);
    if (timerState.kind === 'study') {
      timerText.innerHTML = '';
      timerText.append('⏱ ', Object.assign(document.createElement('span'), { className: 'time', textContent: fmt(left) }), ' left');
      timerGoal.textContent = `🎯 ${timerState.goal}` + (timerState.points ? `\n⭐ ${timerState.points} points` : '') +
        (timerState.streak && timerState.streak.count > 1 ? ` · 🔥 ${timerState.streak.count}-day streak` : '');
    } else {
      timerText.innerHTML = '';
      timerText.append(timerState.kind === 'reward' ? '🎉 Free time ' : '🔓 Free browsing ',
        Object.assign(document.createElement('span'), { className: 'time', textContent: fmt(left) }));
      timerGoal.textContent = timerState.kind === 'reward' ? 'You earned this — enjoy! A new goal is asked when it ends.' : 'Unlocked by your parent.';
    }
    if (left <= 0) {
      timerState = null;
      timerHost.remove();
      lastHref = null;      // re-check this page: the gate comes back after time is up
      check();
    }
  }

  refreshTimerState().then(tickTimer);
  setInterval(tickTimer, 1000);
  setInterval(() => refreshTimerState(), 20000);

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
})();
