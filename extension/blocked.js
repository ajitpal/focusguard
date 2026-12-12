const params = new URLSearchParams(location.search);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));
const $ = id => document.getElementById(id);

const reason = params.get('reason');
const host = params.get('host') || 'This page';
const original = params.get('url');
const canReopen = original && /^https?:/.test(original);
let askedAt = 0;
let parentBlocked = reason === 'parent';

function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

function showParentBlocked() {
  parentBlocked = true;
  $('icon').textContent = '🔒';
  $('title').textContent = `Your parent blocked ${host}`;
  $('sub').textContent = 'You need your parent\'s approval to open it. Meanwhile, back to your goal:';
  if (canReopen && !askedAt) $('askBox').classList.remove('hidden');
}

(async () => {
  if (reason === 'parent') showParentBlocked();
  else if (reason === 'approval') {
    $('icon').textContent = '⏳';
    $('title').textContent = 'This video needs your parent\'s approval';
    $('sub').textContent = 'Your parent has been sent the video. It opens by itself if they approve. Meanwhile, your goal:';
  } else {
    $('title').textContent = `${cap(host)} is blocked during study time`;
  }

  const st = await send({ type: 'getStatus' });
  const s = st.session;
  if (s && s.active && st.running) {
    $('goal').textContent = s.goal;
    $('left').textContent = `${Math.max(0, Math.ceil(st.study.remainingMs / 60000))} minute(s) of study left in this session (the timer is paused on this page).`;
    $('google').onclick = () => { location.href = 'https://www.google.com/search?q=' + encodeURIComponent(s.goal); };
  } else {
    $('goal').textContent = 'No session running.';
    $('google').onclick = () => { location.href = 'session.html'; };
  }
  $('close').onclick = () => chrome.tabs.getCurrent(t => t && chrome.tabs.remove(t.id));

  $('askBtn').onclick = async () => {
    const why = $('reason').value.trim();
    if (why.length < 8) { $('reason').focus(); $('reason').style.borderColor = '#dc2626'; return; }
    const r = await send({ type: 'requestApproval', url: original, reason: why });
    if (r.allowed) { location.href = original; return; }
    askedAt = Date.now();
    $('askBox').classList.add('hidden');
    $('status').textContent = '🙋 Asked your parent. This page opens by itself if they approve.';
  };

  if (!canReopen) return;
  if (reason !== 'parent') $('status').textContent = '📲 Your parent can still allow this from their phone. It opens by itself if they do.';

  // Wait for the parent's tap on Telegram.
  const timer = setInterval(async () => {
    const d = await send({ type: 'pollDecision', url: original, onBlockedPage: true });
    if (d.status === 'allowed') {
      clearInterval(timer);
      $('status').textContent = '✅ Your parent allowed it. Opening…';
      setTimeout(() => { location.href = original; }, 800);
    } else if (d.status === 'blocked') {
      if (!parentBlocked) { showParentBlocked(); $('status').textContent = ''; }
      if (askedAt && d.decidedAt > askedAt) {
        $('status').textContent = '❌ Your parent said no this time.';
        askedAt = 0;
        $('askBox').classList.remove('hidden');
      }
    }
  }, 3000);
  setTimeout(() => clearInterval(timer), 60 * 60000);
})();
