// StudySentry 1.6: the child's side of messages with the parent.
const $ = id => document.getElementById(id);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));
const QUICK = ['👍 OK', 'Coming!', 'I need help with my work', 'Can I have 10 more minutes?', 'Done ✅'];
let replyTo = new URLSearchParams(location.search).get('reply') || null;
let state = null;

function fmt(t) {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return (today ? '' : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function render(st) {
  state = st;
  $('title').textContent = `Messages 💬`;
  $('sub').textContent = `Messages between you (${st.childName}) and ${st.parentName}. They arrive on ${st.parentName}'s Telegram.`;
  $('off').classList.toggle('hidden', !!st.enabled);
  $('composer').classList.toggle('hidden', !st.enabled);
  const log = $('log');
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.textContent = '';
  if (!st.log.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = `No messages yet. Write to ${st.parentName} below.`;
    log.append(p);
  }
  for (const m of st.log) {
    const b = document.createElement('div');
    b.className = 'bubble ' + m.dir + (m.dir === 'in' && !m.acked ? ' new' : '');
    b.textContent = m.text;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = (m.dir === 'in' ? st.parentName : 'You') + ' · ' + fmt(m.t);
    b.append(meta);
    if (m.dir === 'in' && !m.acked) {
      const ok = document.createElement('button');
      ok.className = 'ghost';
      ok.style.cssText = 'margin-top:6px;padding:5px 10px;font-size:13px';
      ok.textContent = '👍 Got it';
      ok.onclick = async () => { await send({ type: 'chatAck', id: m.id }); refresh(); };
      b.append(document.createElement('br'), ok);
    }
    log.append(b);
  }
  if (atBottom || !render.done) log.scrollTop = log.scrollHeight;
  render.done = true;
  const target = replyTo && st.log.find(m => m.id === replyTo && m.dir === 'in');
  $('replying').classList.toggle('hidden', !target);
  if (target) $('replying').textContent = `Answering: “${target.text.slice(0, 80)}${target.text.length > 80 ? '…' : ''}”`;
  const unseen = st.log.filter(m => m.dir === 'in' && !m.seen).map(m => m.id);
  if (unseen.length && document.visibilityState === 'visible') send({ type: 'chatSeen', ids: unseen });
}

async function refresh(check) {
  render(await send({ type: check ? 'chatCheck' : 'chatGet' }));
}

async function doSend(text) {
  $('msg').textContent = 'Sending…'; $('msg').className = 'msg';
  $('sendBtn').disabled = true;
  const r = await send({ type: 'chatSend', text, replyTo });
  $('sendBtn').disabled = false;
  if (!r.ok) { $('msg').textContent = r.error || 'Could not send'; $('msg').className = 'msg err'; return; }
  $('msg').textContent = `Sent to ${state ? state.parentName : 'your parent'} ✔`; $('msg').className = 'msg ok';
  $('text').value = '';
  replyTo = null;
  refresh();
}

for (const q of QUICK) {
  const b = document.createElement('button');
  b.className = 'ghost';
  b.textContent = q;
  b.onclick = () => doSend(q);
  $('quick').append(b);
}
$('sendBtn').onclick = () => doSend($('text').value);
$('text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend($('text').value); } });
chrome.runtime.onMessage.addListener(msg => { if (msg && msg.type === 'parentMessage') refresh(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
refresh(true);
setInterval(() => refresh(true), 15000);
