const $ = id => document.getElementById(id);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));

function addTopicRow(name = '', size = 'medium') {
  const row = document.createElement('div');
  row.className = 'row topic';
  row.style.marginBottom = '8px';
  const n = document.createElement('input');
  n.placeholder = 'Topic or chapter, e.g. Photosynthesis';
  n.value = name;
  n.className = 'tname';
  n.style.flex = '3';
  const s = document.createElement('select');
  s.className = 'tsize';
  [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']].forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; s.append(o); });
  s.value = size;
  const x = document.createElement('button');
  x.className = 'ghost';
  x.textContent = '✕';
  x.style.flex = '0 0 auto';
  x.style.minWidth = '0';
  x.onclick = () => row.remove();
  row.append(n, s, x);
  $('topics').append(row);
}

function formData(preview) {
  return {
    type: 'createPlan', preview,
    examName: $('examName').value, subject: $('examSubject').value, examDate: $('examDate').value,
    perDay: Number($('perDay').value), minutes: Number($('minutes').value),
    topics: [...document.querySelectorAll('.topic')].map(r => ({ name: r.querySelector('.tname').value, size: r.querySelector('.tsize').value }))
  };
}

function renderPreview(built) {
  const box = $('preview');
  box.innerHTML = '';
  const h = document.createElement('p');
  h.className = 'sub';
  h.style.margin = '16px 0 6px';
  h.textContent = `${built.learnCount} study session(s), up to ${built.per} a day, then spaced reviews are added as you finish each topic, plus a final revision the day before.` + (built.warning ? ' ⚠️ ' + built.warning : '');
  box.append(h);
  for (const it of built.items) {
    const row = document.createElement('div');
    row.className = 'planrow';
    const t = document.createElement('div');
    t.className = 't';
    const k = document.createElement('span');
    k.className = 'k ' + it.kind;
    k.textContent = it.kind === 'final' ? 'Final' : 'Learn';
    t.append(k, `${it.due} · ${it.title}`);
    row.append(t);
    box.append(row);
  }
}

async function loadExams() {
  const d = await send({ type: 'getProgress' });
  const box = $('exams');
  box.innerHTML = '';
  if (!d.exams.length) { box.textContent = 'No exam plans yet.'; return; }
  for (const e of d.exams) {
    const row = document.createElement('div');
    row.className = 'planrow';
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = `${e.name} · ${e.subject} · ${e.date}`;
    const del = document.createElement('button');
    del.className = 'ghost';
    del.textContent = 'Delete';
    del.onclick = async () => { if (confirm('Delete this plan?')) { await send({ type: 'deleteExam', examId: e.id }); loadExams(); } };
    row.append(t, del);
    box.append(row);
  }
}

$('addTopic').onclick = () => addTopicRow();
$('previewBtn').onclick = async () => {
  const r = await send(formData(true));
  $('msg').className = 'msg ' + (r.ok ? 'ok' : 'err');
  $('msg').textContent = r.ok ? '' : r.error;
  if (r.ok) renderPreview(r.preview);
};
$('createBtn').onclick = async () => {
  const r = await send(formData(false));
  $('msg').className = 'msg ' + (r.ok ? 'ok' : 'err');
  $('msg').textContent = r.ok ? '✅ Plan created! Today\'s sessions now show on the goal page.' : r.error;
  if (r.ok) { renderPreview(r.plan); loadExams(); }
};

const d = new Date(Date.now() + 14 * 86400000);
$('examDate').value = d.toISOString().slice(0, 10);
addTopicRow(); addTopicRow(); addTopicRow();
loadExams();
