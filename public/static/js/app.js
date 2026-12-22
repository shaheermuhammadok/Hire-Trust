const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const list = s => s.split(',').map(x => x.trim()).filter(Boolean);
const api = async (u, o) => {
  let r, d = {};
  try { r = await fetch(u, o); } catch { throw new Error('Could not reach the server. Is "python app.py" still running?'); }
  try { d = await r.json(); } catch {}
  if (!r.ok) throw new Error(d.error || (r.status == 413 ? 'That file is larger than 5 MB.' : `Server error (${r.status}). Check the terminal for details.`));
  return d;
};
const post = (u, b) => api(u, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)});
let jobs = [], rank = [], picked = [], mine = null, d3 = false;
const V = {spin: .7, tilt: 1};
const job = id => jobs.find(j => j.id == id);

/* ---------- Canvas radar chart (2D, or 3D with perspective) ---------- */
function radar(cv, j, who) {
  cv._a = [j, who];
  const g = cv.getContext('2d'), css = getComputedStyle(cv), col = n => css.getPropertyValue(n).trim();
  g.clearRect(0, 0, cv.width, cv.height);
  if (!j || !who.length) return;
  const k = [...new Set([...j.mandatory, ...j.optional])], N = k.length, cx = 280, cy = 215, R = 150;
  const T = (x, h, z) => {
    if (!d3) return [cx + x, cy + z];
    const x1 = x * Math.cos(V.spin) + z * Math.sin(V.spin), z1 = -x * Math.sin(V.spin) + z * Math.cos(V.spin);
    const y2 = h * Math.cos(V.tilt) - z1 * Math.sin(V.tilt), z2 = h * Math.sin(V.tilt) + z1 * Math.cos(V.tilt), f = 700 / (700 + z2);
    return [cx + x1 * f, cy - y2 * f];
  };
  const pt = (i, r, h = 0) => { const a = i / N * 2 * Math.PI - Math.PI / 2; return T(r * R * Math.cos(a), h, r * R * Math.sin(a)); };
  const poly = (vals, h = 0) => { g.beginPath(); vals.forEach((v, i) => g.lineTo(...pt(i, v, h))); g.closePath(); };
  g.lineWidth = 1; g.strokeStyle = col('--line');
  [.33, .66, 1].forEach(r => { poly(k.map(() => r)); g.stroke(); });
  g.font = '18px Verdana';
  k.forEach((s, i) => {
    g.beginPath(); g.moveTo(...T(0, 0, 0)); g.lineTo(...pt(i, 1)); g.stroke();
    const [x, y] = pt(i, 1.17), has = who[0].skills.includes(s);
    g.textAlign = x < cx - 20 ? 'right' : x > cx + 20 ? 'left' : 'center';
    g.fillStyle = col(has ? '--ok' : '--bad'); g.fillText((has ? '✓ ' : '✗ ') + s, x, y);
  });
  who.forEach((p, n) => {
    const h = d3 ? (n ? 35 : 70) : 0, v = k.map(s => p.skills.includes(s) ? (j.mandatory.includes(s) ? 1 : .66) : .08);
    g.strokeStyle = g.fillStyle = col(n ? '--bad' : '--main'); g.lineWidth = 1;
    if (d3) v.forEach((r, i) => { g.beginPath(); g.moveTo(...pt(i, r, 0)); g.lineTo(...pt(i, r, h)); g.stroke(); });
    poly(v, h); g.setLineDash(n ? [8, 6] : []); g.lineWidth = 3; g.stroke();
    g.globalAlpha = .2; g.fill(); g.globalAlpha = 1; g.setLineDash([]);
  });
}
['radar', 'cmp'].forEach(id => {
  const c = $(id), turn = (a, b) => { V.spin += a; V.tilt = Math.min(1.5, Math.max(.2, V.tilt + b)); if (c._a) radar(c, ...c._a); };
  c.onpointermove = e => { if (d3 && e.buttons) turn(e.movementX * .01, e.movementY * .01); };
  c.onkeydown = e => { const m = {ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1]}[e.key]; if (d3 && m) { e.preventDefault(); turn(...m); } };
});

/* ---------- Applicant ---------- */
function fill(d) {
  step(2);
  ['name', 'email', 'phone', 'education', 'experience'].forEach(k => $(k).value = d[k] || '');
  $('skills').value = d.skills.join(', ');
}
async function parseFile(f) {
  if (!f) return;
  $('msg').textContent = `Reading ${f.name}…`;
  const fd = new FormData(); fd.append('file', f);
  try { fill(await api('/api/parse', {method: 'POST', body: fd})); $('msg').textContent = 'Details extracted. Check and correct them before you apply.'; }
  catch (e) { $('msg').textContent = e.message; }
}
function step(n) { [1, 2, 3].forEach(i => $('s' + i).className = i == n ? 'on' : i < n ? 'done' : ''); }
function showResult(m) {
  step(3);
  const chip = (l, c) => l.length ? l.map(s => `<span class="chip ${c}">${c == 'ok' ? '✓' : '✗'} ${esc(s)}</span>`).join('') : '<span class="chip">none</span>';
  const j = job($('job').value);
  $('result').innerHTML = `<div class="scorewrap"><div class="score">${m.score}%</div><div>match for <b>${esc(j.title)}</b><br><small>Skills ${m.skill}% × 70% + text similarity ${m.similarity}% × 30%</small></div></div>` +
    `<h3>Matched skills</h3><p>${chip(m.matched, 'ok')}</p><h3>Missing skills</h3><p>${chip(m.missing, 'bad')}</p><p class="tip">${esc(m.advice)}</p>`;
  radar($('radar'), j, [mine]);
}
async function apply() {
  try {
    const d = await post('/api/apply', {name: $('name').value, email: $('email').value, phone: $('phone').value, skills: list($('skills').value),
      education: $('education').value, experience: $('experience').value, job_id: +$('job').value});
    mine = d.candidate; $('msg').textContent = 'Saved. You now appear in the recruiter ranking.'; showResult(d.match);
  } catch (e) { $('msg').textContent = e.message; }
}
$('pick').onclick = () => $('file').click();
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; parseFile(f); };
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('over'); };
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = e => { e.preventDefault(); $('drop').classList.remove('over'); parseFile(e.dataTransfer.files[0]); };
$('sample').onclick = () => { fill({name: 'Sara Ahmed', email: 'sara@example.com', phone: '+92 300 0000000', skills: ['html', 'css', 'javascript', 'git', 'python', 'teamwork'], education: 'BSCS, third semester', experience: 'Built a responsive web portfolio with HTML and CSS'}); $('msg').textContent = 'Sample loaded. Select Save and apply.'; };
$('apply').onclick = apply;
$('job').onchange = () => mine && apply();

/* ---------- Recruiter ---------- */
async function loadJobs(sel) {
  jobs = await api('/api/jobs');
  ['job', 'rjob'].forEach(id => { const v = $(id).value || jobs[0].id; $(id).innerHTML = jobs.map(j => `<option value="${j.id}">${esc(j.title)}</option>`).join(''); $(id).value = v; });
  if (sel) $('rjob').value = sel;
}
async function loadRank() { rank = await api(`/api/jobs/${$('rjob').value}/ranking`); picked = []; drawRank(); }
function drawRank() {
  const min = +$('min').value; $('mv').textContent = min;
  const sc = rank.map(c => c.score), avg = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : 0;
  const shown = rank.filter(c => c.score >= min), j = job($('rjob').value), need = [...j.mandatory, ...j.optional];
  $('stats').innerHTML = [['Candidates', rank.length], ['Top score', (sc[0] ?? 0) + '%'], ['Average score', avg + '%'], ['Above minimum', shown.length]].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  $('board').innerHTML = shown.map((c, i) => `<li><label><input type="checkbox" value="${c.id}" ${picked.includes(c.id) ? 'checked' : ''}><span class="rk">${i + 1}</span><span>${esc(c.name)}<small>${esc(c.skills.filter(s => need.includes(s)).join(', ') || 'no matching skills')}</small></span><span class="meter"><i style="width:${c.score}%"></i></span><b>${c.score}%</b></label></li>`).join('') || '<li class="empty">No candidate reaches this score. Lower the minimum.</li>';
  const p = picked.map(id => rank.find(c => c.id == id));
  radar($('cmp'), j, p);
  $('ct').textContent = p.map((c, i) => `${i ? 'Dashed' : 'Solid'} line: ${c.name}`).join('. ');
  curve();
}
function curve() {
  const cv = $('curve'), g = cv.getContext('2d'), css = getComputedStyle(document.documentElement), bins = [0, 0, 0, 0, 0];
  rank.forEach(c => bins[Math.min(4, c.score / 20 | 0)]++);
  const top = Math.max(...bins, 1), X = i => 60 + i * 110, Y = n => 210 - n / top * 170;
  g.clearRect(0, 0, 560, 260); g.font = '16px Verdana'; g.textAlign = 'center';
  g.strokeStyle = css.getPropertyValue('--main'); g.fillStyle = css.getPropertyValue('--ink'); g.lineWidth = 3;
  g.beginPath(); g.moveTo(X(0), Y(bins[0]));
  for (let i = 1; i < 5; i++) { const m = X(i) - 55; g.bezierCurveTo(m, Y(bins[i - 1]), m, Y(bins[i]), X(i), Y(bins[i])); }
  g.stroke();
  bins.forEach((n, i) => { g.fillText(n, X(i), Y(n) - 10); g.fillText(`${i * 20}–${i * 20 + 20}%`, X(i), 245); });
  cv.setAttribute('aria-label', 'Candidates per score band: ' + bins.join(', '));
}
$('post').onclick = async () => {
  try {
    const j = await post('/api/jobs', {title: $('jt').value, description: $('jd').value, mandatory: list($('jm').value), optional: list($('jo').value)});
    await loadJobs(j.id); $('pm').textContent = 'Job posted.'; await loadRank();
  } catch (e) { $('pm').textContent = e.message; }
};
$('rjob').onchange = loadRank;
$('min').oninput = drawRank;
$('board').onchange = e => { const id = +e.target.value; picked = e.target.checked ? [...picked, id].slice(-2) : picked.filter(x => x != id); drawRank(); };

/* ---------- Navigation history (back / forward) and display options ---------- */
const hist = ['H']; let pos = 0;
function show(v) {
  ['H', 'A', 'R'].forEach(x => $(x).hidden = x != v);
  if (v == 'R') loadRank(); else if (v == "A" && mine) apply();
  window.scrollTo(0, 0); $('bk').disabled = pos < 1; $('fw').disabled = pos >= hist.length - 1;
}
function go(v) { if (v == hist[pos]) return; hist.length = pos + 1; hist.push(v); pos++; show(v); }
$('bk').onclick = () => { if (pos > 0) show(hist[--pos]); };
$('fw').onclick = () => { if (pos < hist.length - 1) show(hist[++pos]); };
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
$('d3').onclick = () => { d3 = !d3; $('d3').setAttribute('aria-pressed', d3); ['radar', 'cmp'].forEach(id => $(id)._a && radar($(id), ...$(id)._a)); };
$('hc').onclick = () => {
  const on = document.documentElement.classList.toggle('hc');
  $('hc').setAttribute('aria-pressed', on); $('hc').textContent = on ? '☀️' : '🌙';
  ['radar', 'cmp'].forEach(id => $(id)._a && radar($(id), ...$(id)._a)); curve(); heroDraw(performance.now());
};
/* ---------- Landing chart: slowly turning 3D example ---------- */
const heroJob = {mandatory: ['html', 'css', 'javascript'], optional: ['react', 'git', 'accessibility']};
const heroWho = [{skills: ['html', 'css', 'javascript', 'react']}, {skills: ['html', 'css', 'git']}];
const still = matchMedia('(prefers-reduced-motion: reduce)');
function heroDraw(t) {
  if ($('H').hidden) return;
  const o = [d3, V.spin, V.tilt]; d3 = true; V.spin = .5 + (still.matches ? 0 : t / 4000); V.tilt = .95;
  radar($('hero'), heroJob, heroWho); [d3, V.spin, V.tilt] = o;
}
function loop(t) { heroDraw(t); if (!still.matches) requestAnimationFrame(loop); }
function notice(t) { const d = document.createElement('div'); d.className = 'notice'; d.setAttribute('role', 'alert'); d.textContent = t; $('main').prepend(d); }
loadJobs().catch(() => notice(location.protocol == 'file:'
  ? 'You opened this page as a file, so uploads, saving and ranking are off. Run "python app.py" and open http://127.0.0.1:5000 instead.'
  : 'Could not reach the server. Check that "python app.py" is still running.')).finally(() => { show('H'); loop(0); });
