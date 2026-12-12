const $ = id => document.getElementById(id);
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, x => { void chrome.runtime.lastError; r(x || {}); }));
const label = { done: '✅ Finished', partly: '🟡 Partly', no: '❌ Not yet', notconfirmed: '⏸ Not confirmed', rejected: '🚫 Parent said not finished (no points)', redeemed: '💰 Redeemed', added: '➕ Added by parent', restored: '♻️ Restored from backup' };

(async () => {
  const d = await send({ type: 'getProgress' });
  const p = d.progress;
  if (d.childName && d.childName !== 'Student') $('title').textContent = `${d.childName}'s progress 🏆`;
  $('points').textContent = p.points;
  $('money').textContent = d.money ? ` ≈ ${d.money}` : '';
  $('streak').textContent = p.streak.count || 0;
  $('goals').textContent = p.history.filter(h => h.result === 'done').length;
  $('levelText').textContent = `Level ${d.level.level} — ${d.level.name}`;
  $('levelBar').style.width = Math.round(100 * d.level.into / d.level.need) + '%';
  if (d.sync && d.sync.enabled) {
    const sy = document.getElementById('syncLine');
    if (sy) sy.textContent = d.sync.ok ? '🔗 Points are shared with your other browsers on this laptop.' : '';
  }
  $('levelHint').textContent = `${d.level.need - d.level.into} more points to level ${d.level.level + 1}`;

  const b = $('badges');
  if (!p.badges.length) b.textContent = 'Finish your first goal to earn your first badge!';
  for (const x of p.badges) { const s = document.createElement('span'); s.className = 'badge'; s.textContent = x.name; b.append(s); }

  const up = $('upcoming');
  const items = [...(d.today || []), ...(d.upcoming || [])].slice(0, 15);
  if (!items.length) up.textContent = 'Nothing planned. Use "Plan for an exam" to make a study plan with spaced reviews.';
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'planrow';
    const k = document.createElement('span');
    k.className = 'k ' + it.kind;
    k.textContent = it.kind === 'review' ? `Review #${it.review}` : it.kind === 'final' ? 'Final' : 'Learn';
    const t = document.createElement('div');
    t.className = 't';
    t.append(k, `${it.due} · ${it.title}`);
    row.append(t);
    up.append(row);
  }

  const tb = $('hist');
  for (const h of [...p.history].reverse().slice(0, 50)) {
    const tr = document.createElement('tr');
    [new Date(h.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), h.goal + (h.reward ? `  🎁 ${h.reward}` : ''), label[h.result] || h.result, (h.points > 0 ? '+' : '') + h.points]
      .forEach(v => { const td = document.createElement('td'); td.textContent = v; tr.append(td); });
    tb.append(tr);
  }
})();
