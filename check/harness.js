// Skip-attempt checks that run in the visitor's own browser, on the real Web Object and a real <video>.
// This page plays the part of Storyline (GetPlayer) and of the LMS (a scorm-again SCORM 2004 API, in memory),
// then tries every route past the frontier and every allowed move, and reads the result off the video itself.
import { Scorm2004API } from '../vendor/scorm2004.min.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const vars = { Lang: 'en', M1_Frontier: 0, M1_Percent: 0, M1_Complete: false };
window.GetPlayer = () => ({ GetVar: (k) => vars[k], SetVar: (k, v) => { vars[k] = v; } });
let api = null, saved = null;
function newApi(resume) {
  api = new Scorm2004API({ autocommit: false, logLevel: 5 });
  if (resume && saved) { api.loadFromJSON(saved); api.cmi.entry = 'resume'; }
  api.on('Commit', () => { saved = JSON.parse(JSON.stringify(api.cmi.toJSON())); });
  window.API_1484_11 = api;
  api.Initialize('');
}

function frame() { return $('wo'); }
async function load() {
  const f = frame();
  f.src = `../course/wo/m1/index.html?t=${Date.now()}`;
  await new Promise((r) => f.addEventListener('load', r, { once: true }));
  for (let i = 0; i < 200; i++) { if (f.contentDocument?.documentElement?.dataset.ready === '1') break; await sleep(50); }
  const w = f.contentWindow;
  return { w, d: f.contentDocument, v: w.seekgate.video, sg: w.seekgate };
}
// End of the stretch from 0:00 that the browser itself reports as played (video.played), across reloads.
let playedSoFar = 0;
function playedEnd(v) {
  const r = v.played; let end = 0;
  const spans = []; for (let i = 0; i < r.length; i++) spans.push([r.start(i), r.end(i)]);
  spans.sort((a, b) => a[0] - b[0]);
  end = playedSoFar;
  for (const [a, b] of spans) if (a <= end + 0.5) end = Math.max(end, b);
  return end;
}
async function playFor(ctx, seconds, rate = 1.5) {
  ctx.v.muted = true; ctx.v.playbackRate = rate;
  await ctx.v.play();
  await sleep(seconds * 1000);
  ctx.v.pause();
  await sleep(150);
}
const settle = () => sleep(350);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

export async function runChecks({ long = false, onResult = () => {} } = {}) {
  const out = [];
  const add = (group, name, ok, evidence) => { const r = { group, name, ok: !!ok, evidence }; out.push(r); onResult(r); };
  saved = null; playedSoFar = 0;
  Object.assign(vars, { M1_Frontier: 0, M1_Percent: 0, M1_Complete: false });
  newApi(false);
  let c = await load();
  await playFor(c, 4);
  const f0 = c.sg.frontier;
  add('Watching', '4 seconds at 1.5×: the frontier follows what played', near(f0, playedEnd(c.v), 0.6) && f0 > 3, `frontier ${f0.toFixed(2)} s, video.played reaches ${playedEnd(c.v).toFixed(2)} s`);
  const tries = [
    ['Seek bar: press at 90%', async () => { const s = c.d.getElementById('seek'); const r = c.d.getElementById('track').getBoundingClientRect(); const x = r.left + r.width * 0.9, y = r.top + r.height / 2; s.dispatchEvent(new c.w.PointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 7, bubbles: true })); s.dispatchEvent(new c.w.PointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 7, bubbles: true })); }],
    ['Keyboard: End on the seek bar', async () => { c.d.getElementById('seek').dispatchEvent(new c.w.KeyboardEvent('keydown', { key: 'End', bubbles: true })); }],
    ['Keyboard: Page Up five times', async () => { for (let i = 0; i < 5; i++) c.d.getElementById('seek').dispatchEvent(new c.w.KeyboardEvent('keydown', { key: 'PageUp', bubbles: true })); }],
    ['Chapter 3 button', async () => { c.d.querySelectorAll('.ch')[2].click(); }],
    ['Last line of the transcript', async () => { const cues = c.d.querySelectorAll('.cue'); cues[cues.length - 1].click(); }],
    ['Native controls switched on, then scrubbed', async () => { c.v.setAttribute('controls', ''); c.v.currentTime = 30; }],
    ['Script sets currentTime (DevTools, an extension)', async () => { c.v.currentTime = 35; }],
    ['fastSeek()', async () => { if (typeof c.v.fastSeek === 'function') c.v.fastSeek(28); else c.v.currentTime = 28; }],
  ];
  for (const [name, act] of tries) {
    await act(); await settle();
    const t = c.v.currentTime, f = c.sg.frontier;
    add('Skip attempts', name, t <= f + 0.3, `video at ${t.toFixed(2)} s, frontier ${f.toFixed(2)} s`);
  }
  add('Skip attempts', 'Native controls are off again', !c.v.controls, `controls attribute ${c.v.controls ? 'present' : 'removed'}`);
  c.v.playbackRate = 4; await settle();
  add('Skip attempts', 'Speed set to 4×', c.v.playbackRate <= 1.5, `speed now ${c.v.playbackRate}×`);
  // Allowed moves.
  c.v.currentTime = Math.max(0, c.sg.frontier - 0.5); await settle();
  const before = c.v.currentTime;
  c.d.getElementById('back').click(); await settle();
  add('Allowed moves', 'Back 10 seconds', near(c.v.currentTime, Math.max(0, before - 10), 0.35), `${before.toFixed(2)} s to ${c.v.currentTime.toFixed(2)} s`);
  c.v.currentTime = c.sg.frontier * 0.5; await settle();
  add('Allowed moves', 'Jump back inside what was watched', near(c.v.currentTime, c.sg.frontier * 0.5, 0.35), `landed at ${c.v.currentTime.toFixed(2)} s`);
  c.d.querySelectorAll('.ch')[0].click(); await settle();
  add('Allowed moves', 'Chapter 1 button', c.v.currentTime < 0.4, `landed at ${c.v.currentTime.toFixed(2)} s`);
  c.v.currentTime = c.sg.frontier; await settle();
  add('Allowed moves', 'Seek to the frontier itself', near(c.v.currentTime, c.sg.frontier, 0.3), `landed at ${c.v.currentTime.toFixed(2)} s, frontier ${c.sg.frontier.toFixed(2)} s`);
  await playFor(c, 1.5);
  add('Allowed moves', 'Play on from the frontier extends it', c.sg.frontier > f0 + 1, `frontier ${f0.toFixed(2)} s to ${c.sg.frontier.toFixed(2)} s`);
  add('Auditor', 'Never credited past what the browser played', c.sg.frontier <= playedEnd(c.v) + 0.5, `frontier ${c.sg.frontier.toFixed(2)} s, video.played ${playedEnd(c.v).toFixed(2)} s`);
  // Saved to the LMS objective; relaunch.
  const f1 = c.sg.frontier;
  const pm = Number(api.GetValue('cmi.objectives.0.progress_measure'));
  add('Saved and resumed', 'Objective video-m1 holds the frontier', api.GetValue('cmi.objectives.0.id') === 'video-m1' && near(pm * 40, f1, 0.05), `progress_measure ${pm.toFixed(4)} (${(pm * 40).toFixed(2)} s of 40)`);
  playedSoFar = playedEnd(c.v);
  api.Terminate(''); newApi(true);
  c = await load();
  add('Saved and resumed', 'After relaunch the frontier comes back from the LMS', near(c.sg.frontier, f1, 0.6) && c.sg.stats.restoredFrom === 'lms', `${c.sg.frontier.toFixed(2)} s restored (was ${f1.toFixed(2)} s), from ${c.sg.stats.restoredFrom}`);
  add('Saved and resumed', 'Playback resumes near where it stopped', c.v.currentTime <= c.sg.frontier + 0.3 && c.v.currentTime >= c.sg.frontier - 4, `starts at ${c.v.currentTime.toFixed(2)} s`);
  c.v.currentTime = 33; await settle();
  add('Saved and resumed', 'Skipping is still refused after relaunch', c.v.currentTime <= c.sg.frontier + 0.3, `video at ${c.v.currentTime.toFixed(2)} s`);
  if (long) {
    c.v.currentTime = c.sg.frontier; await settle();
    c.v.muted = true; c.v.playbackRate = 1.5; await c.v.play();
    for (let i = 0; i < 80 && !c.sg.complete; i++) await sleep(500);
    await sleep(400);
    add('After completion', 'Watching to the end completes the module', c.sg.complete && vars.M1_Complete === true, `complete ${c.sg.complete}, Storyline M1_Complete ${vars.M1_Complete}`);
    add('After completion', 'LMS objective marked completed', api.GetValue('cmi.objectives.0.completion_status') === 'completed', `completion_status ${api.GetValue('cmi.objectives.0.completion_status')}`);
    c.v.currentTime = 8; await settle(); c.v.currentTime = 37; await settle();
    add('After completion', 'Free seeking anywhere', near(c.v.currentTime, 37, 0.35), `landed at ${c.v.currentTime.toFixed(2)} s`);
    c.v.playbackRate = 2; await settle();
    add('After completion', '2× offered once complete', c.v.playbackRate === 2, `speed ${c.v.playbackRate}×`);
    playedSoFar = playedEnd(c.v);
    api.Terminate(''); newApi(true);
    c = await load();
    c.v.currentTime = 30; await settle();
    add('After completion', 'Still free after relaunch', c.sg.complete && near(c.v.currentTime, 30, 0.35), `complete ${c.sg.complete}, landed at ${c.v.currentTime.toFixed(2)} s`);
  }
  try { api.Terminate(''); } catch { /* already */ }
  return out;
}

// Page wiring (the button and the results table).
const btn = $('run'), longBox = $('long'), tbody = $('results'), sum = $('summary');
btn?.addEventListener('click', async () => {
  btn.disabled = true; tbody.textContent = ''; sum.textContent = 'Running…';
  const res = await runChecks({ long: longBox.checked, onResult: (r) => {
    const tr = document.createElement('tr');
    for (const [t, cls] of [[r.group, ''], [r.name, ''], [r.ok ? 'Pass' : 'Fail', r.ok ? 'pass' : 'fail'], [r.evidence, 'ev']]) { const td = document.createElement('td'); td.textContent = t; if (cls) td.className = cls; tr.append(td); }
    tbody.append(tr);
  } });
  const ok = res.filter((r) => r.ok).length;
  sum.textContent = `${ok} of ${res.length} checks passed in this browser.`;
  btn.disabled = false;
  window.parent?.postMessage?.({ type: 'seekgate-checks', ok, total: res.length }, location.origin);
});
window.runChecks = runChecks;
// Show the player before the run (fresh in-memory LMS), then mark the page ready.
newApi(false);
load().then(() => { document.documentElement.dataset.ready = '1'; });
