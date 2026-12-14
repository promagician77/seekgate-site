// Page: tabs, the LMS host for the course stand-in, results tables and charts. No inline script or style.
import { Scorm2004API } from './vendor/scorm2004.min.js';
import { Scorm12API } from './vendor/scorm12.min.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: the record lives for this visit only */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

// ---- tabs ---------------------------------------------------------------------------------------------------
const tabs = [...document.querySelectorAll('[role="tab"]')];
function select(tab, focus = true) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (focus) tab.focus();
  if (tab.id === 'tab-tests' && !$('checkFrame').src) $('checkFrame').src = './check/index.html';
  try { history.replaceState(null, '', `#${tab.id.slice(4)}`); } catch { /* ignore */ }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => select(t));
  t.addEventListener('keydown', (e) => {
    const k = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (k === undefined) return;
    e.preventDefault(); select(tabs[(k + tabs.length) % tabs.length]);
  });
});
const start = tabs.find((t) => `#${t.id.slice(4)}` === location.hash);
if (start) select(start, false);

// ---- the LMS host ----------------------------------------------------------------------------------------------
let version = store.get('seekgate-version') === '1.2' ? '1.2' : '2004';
$('scormVersion').value = version;
let api = null, commits = 0, entry = '', calls = [];
const key = () => `seekgate-lms-${version}`;
function cmiJSON() { try { return JSON.parse(JSON.stringify(api.cmi.toJSON())); } catch { return {}; } }
function persist(exitVal) {
  const prev = store.get(key()) || {};
  const j = cmiJSON();
  const exit = exitVal !== undefined ? exitVal : prev.exit;
  store.set(key(), { cmi: j, exit });
  renderLms();
}
function launch() {
  const rec = store.get(key());
  delete window.API; delete window.API_1484_11;
  commits = 0; calls = [];
  api = version === '2004' ? new Scorm2004API({ logLevel: 5 }) : new Scorm12API({ logLevel: 5 });
  entry = 'ab-initio';
  if (rec && rec.cmi) {
    api.loadFromJSON(rec.cmi);
    if (rec.exit === 'suspend') { entry = 'resume'; if (version === '2004') api.cmi.entry = 'resume'; else api.cmi.core.entry = 'resume'; }
    else entry = '';
  }
  const ev = version === '2004' ? { init: 'Initialize', set: 'SetValue.cmi.*', commit: 'Commit', end: 'Terminate' } : { init: 'LMSInitialize', set: 'LMSSetValue.cmi.*', commit: 'LMSCommit', end: 'LMSFinish' };
  api.on(ev.init, () => { calls.push(['Initialize', '']); renderLms(); });
  api.on(ev.set, (k, v) => { calls.push([k, String(v)]); if (calls.length > 60) calls.shift(); });
  api.on(ev.commit, () => { commits++; calls.push(['Commit', '']); persist(); });
  api.on(ev.end, () => {
    const j = cmiJSON();
    const exit = version === '2004' ? j.exit : j.core && j.core.exit;
    calls.push(['Terminate', '']); persist(exit || '');
  });
  window[version === '2004' ? 'API_1484_11' : 'API'] = api;
  $('courseFrame').src = `./course/index.html?launch=${Date.now()}`;
  renderLms();
}
function relaunch() {
  try { $('courseFrame').contentWindow.courseShell?.exit(); } catch { /* not loaded */ }
  launch();
}
$('relaunch').addEventListener('click', relaunch);
$('newLearner').addEventListener('click', () => { try { $('courseFrame').contentWindow.courseShell?.exit(); } catch { /* ignore */ } store.del(key()); launch(); });
$('scormVersion').addEventListener('change', (e) => { try { $('courseFrame').contentWindow.courseShell?.exit(); } catch { /* ignore */ } version = e.target.value; store.set('seekgate-version', version); launch(); });

function renderLms() {
  if (!api) return;
  const j = cmiJSON();
  const is04 = version === '2004';
  const status = is04 ? j.completion_status : j.core && j.core.lesson_status;
  const loc = is04 ? j.location : j.core && j.core.lesson_location;
  const sd = j.suspend_data || '';
  const limit = is04 ? 64000 : 4096;
  const kv = $('lmsKv'); kv.textContent = '';
  for (const [k, v] of [
    [is04 ? 'cmi.completion_status' : 'cmi.core.lesson_status', status || 'not attempted'],
    [is04 ? 'cmi.location' : 'cmi.core.lesson_location', loc || '(empty)'],
    ['This launch', entry === 'resume' ? 'resume' : entry === 'ab-initio' ? 'first launch' : 'new attempt'],
    ['Storyline resume data', `${fmt(sd.length)} of ${fmt(limit)} characters`],
    ['Commits this launch', fmt(commits)],
  ]) { kv.append(el('dt', null, k), el('dd', null, v)); }
  const rows = $('objRows'); rows.textContent = '';
  const objs = Object.values(j.objectives || {}).filter((o) => o && o.id);
  if (!objs.length) { const tr = el('tr'); const td = el('td', 'muted', 'No video progress yet.'); td.colSpan = 3; tr.append(td); rows.append(tr); }
  for (const o of objs) {
    const pct = is04 ? Number(o.progress_measure || 0) * 100 : Number(o.score && o.score.raw || 0);
    const st = is04 ? o.completion_status : o.status;
    const tr = el('tr'); tr.append(el('td', null, o.id), el('td', null, `${fmt(pct, 1)}%`), el('td', st === 'completed' ? 'ok' : '', st || '')); rows.append(tr);
  }
  const log = $('lmsLog'); log.textContent = '';
  for (const [k, v] of calls.slice(-9).reverse()) { const li = el('li'); li.append(el('code', null, k)); if (v) li.append(el('span', null, ` = ${v.length > 48 ? `${v.slice(0, 48)}…` : v}`)); log.append(li); }
}
setInterval(renderLms, 1500);
launch();

// ---- results -----------------------------------------------------------------------------------------------
const R = await (await fetch('./data/results.json')).json();
const B = await (await fetch('./data/browser.json')).json().catch(() => null);

// Chrome results.
if (B) {
  $('browserIntro').textContent = B.intro;
  const tb = $('browserTable').querySelector('tbody');
  for (const r of B.checks) {
    const tr = el('tr');
    tr.append(el('td', null, r.group), el('td', null, r.name), el('td', r.ok ? 'ok' : 'bad', r.ok ? 'Pass' : 'Fail'), el('td', 'ev', r.evidence));
    tb.append(tr);
  }
}

// Simulation: small multiples, one bar per approach, this build in the accent colour, values labelled.
const order = ['storyline', 'max', 'ui', 'var', 'gate'];
const short = { storyline: 'Storyline conditional seekbar', max: 'Furthest time, in memory', ui: 'Seek-bar check only', var: 'Furthest time, in a variable', gate: 'This build' };
const A = R.sim.approaches;
const pct = (a, b) => (b ? (a / b) * 100 : 0);
const panels = [
  { title: 'Skip attempts that got through', unit: '%', get: (a) => pct(a.skipThrough, a.skipAttempts), label: (v) => `${fmt(v, 1)}%` },
  { title: 'Rewinds refused', unit: '%', get: (a) => pct(a.legitRefused, a.legitSeeks), label: (v) => `${fmt(v, 1)}%` },
  { title: 'Re-watching forced by relaunches', unit: 'h', get: (a, k) => (k === 'storyline' ? null : a.rewatchS / 3600), label: (v) => `${fmt(v, 1)} h` },
  { title: 'Reviews refused after a relaunch', unit: '%', get: (a, k) => (k === 'storyline' ? null : pct(a.reviewRefused, a.reviewSeeks)), label: (v) => `${fmt(v, 1)}%` },
];
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
for (const p of panels) {
  const fig = el('figure', 'chart');
  const cap = el('figcaption', null, p.title);
  const W = 560, rowH = 30, left = 232, H = order.length * rowH + 10;
  const vals = order.map((k) => p.get(A[k], k));
  const max = Math.max(...vals.filter((v) => v !== null), 1e-9);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${p.title}: ${order.map((k, i) => `${short[k]} ${vals[i] === null ? 'not modelled' : p.label(vals[i])}`).join('; ')}` });
  order.forEach((k, i) => {
    const y = 6 + i * rowH;
    svg.append(svgEl('text', { x: left - 8, y: y + 17, 'text-anchor': 'end', class: k === 'gate' ? 'lb strong' : 'lb' }, short[k]));
    if (vals[i] === null) { svg.append(svgEl('text', { x: left + 4, y: y + 17, class: 'val muted' }, 'not modelled')); return; }
    const w = Math.max(vals[i] > 0 ? 2 : 0, (vals[i] / max) * (W - left - 84));
    svg.append(svgEl('rect', { x: left, y: y + 5, width: w, height: 16, rx: 2, class: k === 'gate' ? 'bar me' : 'bar' }));
    svg.append(svgEl('text', { x: left + w + 6, y: y + 17, class: k === 'gate' ? 'val strong' : 'val' }, p.label(vals[i])));
  });
  svg.append(svgEl('line', { x1: left, x2: left, y1: 2, y2: H - 2, class: 'axis' }));
  fig.append(cap, svg);
  $('simCharts').append(fig);
}
{
  const thead = $('simTable').querySelector('thead'), tbody = $('simTable').querySelector('tbody');
  const cols = ['Approach', 'Skips through', 'Rewinds refused', 'Speed above 1.5× accepted', 'Credited but never played', 'Credited above 1.5×', 'False completions', 'Re-watching after relaunch', 'Reviews refused after relaunch'];
  const hr = el('tr'); for (const c of cols) { const th = el('th', null, c); th.scope = 'col'; hr.append(th); } thead.append(hr);
  for (const k of order) {
    const a = A[k], na = k === 'storyline';
    const tr = el('tr', k === 'gate' ? 'me' : '');
    const th = el('th', null, a.label); th.scope = 'row'; tr.append(th);
    for (const v of [
      `${fmt(a.skipThrough)} of ${fmt(a.skipAttempts)}`, `${fmt(a.legitRefused)} of ${fmt(a.legitSeeks)}`, na ? 'no speed control' : `${fmt(a.rateThrough)} of ${fmt(a.rateTries)}`,
      `${fmt(a.skipCreditedS / 60, 0)} min`, `${fmt(a.fastCreditedS / 60, 0)} min`, fmt(a.falseComplete),
      na ? 'not modelled' : `${fmt(a.rewatchS / 3600, 1)} h`, na ? 'not modelled' : `${fmt(a.reviewRefused)} of ${fmt(a.reviewSeeks)}`,
    ]) tr.append(el('td', null, v));
    tbody.append(tr);
  }
  $('simNote').textContent = `This build commits about ${fmt(R.sim.commitsPerHour)} times per hour of viewing (every 20 s while playing, plus pauses). Its one refused rewind and ${fmt(A.gate.rewatchS / 60, 0)} minutes of re-watching come from sessions lost with no warning, where the last up to 20 seconds had not been committed. The conditional seekbar's relaunch behaviour is not modelled because Articulate does not document it.`;
}

// Data budget.
{
  const tb = $('budgetTable').querySelector('tbody');
  const s = R.scorm;
  for (const [a, b, c] of [
    ['Objectives added', `${s.objectivesAdded} (one per module)`, 'SCORM 2004 LMSs must keep at least 100'],
    ['Longest objective description', `${s.descriptionMax} characters`, `${s.descriptionLimit} characters (SCORM 2004)`],
    ['Storyline resume data used by the player', `${s.suspendDataUsedByUs} characters`, `${fmt(s.suspend12Limit)} (SCORM 1.2), ${fmt(s.suspend2004Limit)} (2004 3rd and 4th Edition)`],
    ['Commit while a video plays', `every ${s.commitEveryS} s, plus pause, end and page close`, 'n/a'],
  ]) { const tr = el('tr'); tr.append(el('td', null, a), el('td', null, b), el('td', null, c)); tb.append(tr); }
}

// Assessment checklist.
const ASSESS = [
  ['Player and navigation', ['Seekbar setting, and per-slide overrides that fight it', 'Next and Previous restrictions per slide', '"When revisiting" on every video slide', 'Slide timeline length against video length (Next opening early or late)']],
  ['Video objects', ['Encoding: keyframe interval, bitrate, file size per module', 'Caption files attached, timing, line length', 'Storyline publish video quality setting', 'Where the videos should live: in the Web Object or as Storyline media']],
  ['Resume and data', ['Suspend data size per slide, read from the SCORM Cloud debug log', 'Variables already in use, to avoid name clashes', 'Review mode after completion', 'Mid-video exit and relaunch, measured']],
  ['Publishing and Workday', ['SCORM edition, reporting and tracking settings', 'Workday lesson settings: completion without exit, replay', 'Pop-up launch and window size', 'Package size against Workday limits']],
  ['Brand and layout', ['Brand fonts licensed for web embedding', 'Brand colours against contrast rules for text and controls', 'Landing, menu and conclusion slides against the guidelines', 'Video area: player frame, slide size, letterboxing']],
  ['Accessibility', ['Keyboard order across slide and Web Object', 'Names and states of every control for screen readers', 'Captions on by default, transcript download', 'Reduced motion and focus visibility']],
];
for (const [h, items] of ASSESS) {
  const box = el('section', 'acard'); box.append(el('h3', null, h));
  const ul = el('ul'); for (const i of items) ul.append(el('li', null, i)); box.append(ul);
  $('assessList').append(box);
}

// Files and notes.
const F = await (await fetch('./data/files.json')).json();
for (const f of F.files) {
  const li = el('li'); const a = el('a', null, f.name); a.href = `./files/${f.name}`;
  li.append(a, el('span', null, ` ${f.what}`)); $('fileList').append(li);
}
for (const m of F.measured) $('measuredList').append(el('li', null, m));
for (const m of F.notMeasured) $('notMeasuredList').append(el('li', null, m));
document.documentElement.dataset.ready = '1';
