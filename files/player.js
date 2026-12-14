// Storyline Web Object: one module video with rewind-but-no-skip, captions, chapters, transcript and resume.
// Talks to Storyline through parent.GetPlayer() (variables M1_Frontier, M1_Percent, M1_Complete, Lang) and to the
// LMS through the SCORM API it finds above it (objective "video-m1"), committed while the learner watches.
import { SeekGate } from './gate.mjs';
import { findAPI, wrap, load, save, CommitPolicy, storylineVars } from './progress.mjs';
import { parseVTT, clock, spoken, cueAt } from './captions.mjs';
import M from './module.js';

const TEXT = {
  en: {
    play: 'Play', pause: 'Pause', resume: (t) => `Resume at ${t}`, replay: 'Replay', start: 'Play module',
    back: 'Back 10 seconds', speed: (r) => `Speed ${r} times`, cc: 'Captions', tr: 'Transcript', fs: 'Full screen', fsExit: 'Exit full screen',
    pos: 'Video position', of: 'of', watched: 'watched up to', done: 'module complete',
    blocked: 'That part opens as you watch. You can replay anything you have already seen.',
    lockedAt: (t) => `Opens at ${t}`, speedCap: 'Up to 1.5× until the module is complete.',
    complete: 'Module complete. You can now move freely through this video.',
    hint: 'You can pause, rewind and replay anything you have watched. New parts open as you watch them.',
    chapters: 'Chapters', locked: 'not watched yet',
  },
  fr: {
    play: 'Lecture', pause: 'Pause', resume: (t) => `Reprendre à ${t}`, replay: 'Revoir', start: 'Lancer le module',
    back: 'Reculer de 10 secondes', speed: (r) => `Vitesse ${r} fois`, cc: 'Sous-titres', tr: 'Transcription', fs: 'Plein écran', fsExit: 'Quitter le plein écran',
    pos: 'Position de la vidéo', of: 'sur', watched: 'vu jusqu’à', done: 'module terminé',
    blocked: 'Cette partie s’ouvre au fil du visionnage. Vous pouvez revoir tout ce que vous avez déjà vu.',
    lockedAt: (t) => `S’ouvre à ${t}`, speedCap: 'Jusqu’à 1,5× tant que le module n’est pas terminé.',
    complete: 'Module terminé. Vous pouvez maintenant naviguer librement dans cette vidéo.',
    hint: 'Vous pouvez mettre en pause, reculer et revoir tout ce que vous avez vu. La suite s’ouvre au fil du visionnage.',
    chapters: 'Chapitres', locked: 'pas encore vu',
  },
};
const SPEEDS_FIRST = [1, 1.25, 1.5];
const SPEEDS_DONE = [1, 1.25, 1.5, 2];

const $ = (id) => document.getElementById(id);
const v = $('v'), stage = $('stage'), seek = $('seek'), track = $('track');
const now = () => performance.now();

// ---- Storyline bridge -------------------------------------------------------------------------------------
function storylinePlayer() {
  try { if (window.parent !== window && typeof window.parent.GetPlayer === 'function') return window.parent.GetPlayer(); } catch { /* not Storyline, or another origin */ }
  return null;
}
const SL = storylinePlayer();
const getVar = (k) => { try { return SL ? SL.GetVar(k) : undefined; } catch { return undefined; } };
const setVar = (k, val) => { try { if (SL) SL.SetVar(k, val); } catch { /* ignore */ } };

const lang = getVar('Lang') === 'fr' ? 'fr' : 'en';
const T = TEXT[lang];
document.documentElement.lang = lang;

// ---- LMS ----------------------------------------------------------------------------------------------------
const lms = wrap(findAPI(window));
const policy = new CommitPolicy();
const stats = { commits: 0, blocked: 0, rateBlocked: 0, errors: [], restoredFrom: 'new', lms: lms ? lms.version : null };

let duration = M.duration;
let gate = new SeekGate(duration);
let cues = [], wasComplete = false, ready = false, toastTimer = null, lastToast = 0, dragging = null;

function restore() {
  let fromLms = null;
  try { fromLms = lms ? load(lms, M.objective, duration) : null; } catch { fromLms = null; }
  const f = Number(getVar(`${M.prefix}_Frontier`)) || 0, c = getVar(`${M.prefix}_Complete`) === true;
  const fromVars = (f > 0 || c) ? { frontier: f, pos: Math.max(0, f - 3), complete: c } : null;
  let s = fromLms;
  if (fromVars && (!s || fromVars.frontier > s.frontier || (fromVars.complete && !s.complete))) s = { ...fromVars, pos: s ? Math.max(s.pos, fromVars.pos) : fromVars.pos };
  gate = new SeekGate(duration);
  if (s) gate.restore(s);
  stats.restoredFrom = fromLms ? 'lms' : fromVars ? 'storyline' : 'new';
  wasComplete = gate.complete;
}

function persist(reason) {
  const snap = gate.snapshot();
  if (!policy.due(snap, now(), reason)) return;
  if (lms) { try { stats.errors.push(...save(lms, M.objective, snap, duration)); } catch (e) { stats.errors.push(String(e && e.message || e)); } }
  for (const [k, val] of Object.entries(storylineVars(M.prefix, snap, duration))) setVar(k, val);
  policy.done(snap, now());
  stats.commits++;
}

// ---- messages -----------------------------------------------------------------------------------------------
function toast(msg) {
  const el = $('toast');
  if (msg === el.textContent && now() - lastToast < 2500) return;
  el.textContent = msg; lastToast = now(); el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.classList.remove('on'); el.textContent = ''; }, 4200);
}

// ---- seeking through the gate ---------------------------------------------------------------------------------
function go(t) {
  t = Math.max(0, Math.min(t, duration));
  if (!gate.allows(t)) { toast(T.blocked); t = gate.frontier; }
  v.currentTime = t;
  render();
}

v.addEventListener('seeking', () => {
  const fix = gate.check(v.currentTime);
  if (fix !== null) { stats.blocked++; v.currentTime = fix; toast(T.blocked); }
});
let beforeSeek = 0;
v.addEventListener('seeked', () => {
  if (!v.paused) gate.start(v.currentTime, now());
  if (v.currentTime < beforeSeek - 1) persist('seeked-back');
  beforeSeek = v.currentTime;
  render();
});
v.addEventListener('playing', () => { gate.start(v.currentTime, now()); render(); });
v.addEventListener('timeupdate', () => {
  if (!v.paused && !v.seeking) gate.tick(v.currentTime, now(), v.playbackRate);
  if (!v.seeking) beforeSeek = v.currentTime;
  if (gate.complete && !wasComplete) { wasComplete = true; persist('complete'); toast(T.complete); buildChapters(); buildCues(); }
  else persist('tick');
  render();
});
v.addEventListener('pause', () => { if (!v.seeking) gate.tick(v.currentTime, now(), v.playbackRate); gate.break(); persist('pause'); render(); });
v.addEventListener('waiting', () => gate.break());
v.addEventListener('ended', () => { gate.tick(v.currentTime, now(), v.playbackRate); gate.break(); if (gate.complete && !wasComplete) { wasComplete = true; toast(T.complete); buildChapters(); buildCues(); } persist('ended'); render(); });
v.addEventListener('ratechange', () => {
  const fix = gate.checkRate(v.playbackRate);
  if (fix !== null) { stats.rateBlocked++; v.playbackRate = fix; toast(T.speedCap); }
  else if (!v.paused) gate.start(v.currentTime, now());
  renderSpeed();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persist('hide'); });
// Closing the tab: beforeunload reaches every frame before any of them unloads, so the commit lands while the
// course's SCORM session is still open; pagehide and visibilitychange are the fallbacks.
window.addEventListener('beforeunload', () => persist('hide'));
window.addEventListener('pagehide', () => persist('hide'));

// No native controls: no right-click "Show controls", no Picture-in-Picture, no casting. The 'seeking'
// check above holds even if they are switched on some other way.
for (const el of [v, stage]) el.addEventListener('contextmenu', (e) => e.preventDefault());
new MutationObserver(() => { if (v.controls) v.controls = false; }).observe(v, { attributes: true, attributeFilter: ['controls'] });
if ('mediaSession' in navigator) {
  try {
    navigator.mediaSession.setActionHandler('seekto', (d) => go(d.seekTime));
    navigator.mediaSession.setActionHandler('seekforward', () => go(v.currentTime + 10));
    navigator.mediaSession.setActionHandler('seekbackward', () => go(v.currentTime - 10));
  } catch { /* not supported */ }
}

// ---- controls -----------------------------------------------------------------------------------------------
const toggle = () => { if (v.paused || v.ended) v.play().catch(() => {}); else v.pause(); };
$('play').addEventListener('click', toggle);
$('bigplay').addEventListener('click', () => v.play().catch(() => {}));
$('back').addEventListener('click', () => go(v.currentTime - 10));
$('speed').addEventListener('click', () => {
  const list = gate.complete ? SPEEDS_DONE : SPEEDS_FIRST;
  const i = list.indexOf(v.playbackRate);
  v.playbackRate = list[(i + 1) % list.length];
});
$('cc').addEventListener('click', () => { const on = $('cc').getAttribute('aria-pressed') !== 'true'; $('cc').setAttribute('aria-pressed', String(on)); renderCaption(); });
$('tr').addEventListener('click', () => { const open = $('tr').getAttribute('aria-expanded') !== 'true'; $('tr').setAttribute('aria-expanded', String(open)); $('transcript').hidden = !open; });
const canFs = document.fullscreenEnabled && stage.requestFullscreen;
if (!canFs) $('fs').hidden = true;
$('fs').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else $('wo').requestFullscreen().catch(() => {}); });
document.addEventListener('fullscreenchange', () => $('fs').setAttribute('aria-label', document.fullscreenElement ? T.fsExit : T.fs));
$('wo').addEventListener('keydown', (e) => {
  if (e.target.closest('button, [role="slider"], a, select, input')) return;
  if (e.key === ' ' || e.key === 'k' || e.key === 'K') { e.preventDefault(); toggle(); }
});

// Seek bar: pointer and keyboard. Nothing past the frontier is reachable; the thumb stops at it.
const timeAt = (clientX) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration; };
seek.addEventListener('pointerdown', (e) => { try { seek.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } dragging = timeAt(e.clientX); render(); });
seek.addEventListener('pointermove', (e) => { if (dragging !== null) { dragging = timeAt(e.clientX); render(); } });
const endDrag = () => { if (dragging === null) return; const t = dragging; dragging = null; go(t); };
seek.addEventListener('pointerup', endDrag);
seek.addEventListener('pointercancel', () => { dragging = null; render(); });
seek.addEventListener('keydown', (e) => {
  const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: duration / 10, PageDown: -duration / 10 }[e.key];
  if (step !== undefined) { e.preventDefault(); go(v.currentTime + step); return; }
  if (e.key === 'Home') { e.preventDefault(); go(0); }
  if (e.key === 'End') { e.preventDefault(); go(gate.complete ? duration : gate.frontier); }
});

// ---- chapters and transcript --------------------------------------------------------------------------------
const chapterNames = lang === 'fr' ? M.chapters_fr : M.chapters;
function buildChapters() {
  const ol = $('chapters'); ol.textContent = '';
  M.chapterStarts.forEach((start, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ch'; b.dataset.i = i;
    const open = gate.allows(start);
    const n = document.createElement('span'); n.className = 'chn'; n.textContent = String(i + 1);
    const name = document.createElement('span'); name.className = 'chname'; name.textContent = chapterNames[i];
    const when = document.createElement('span'); when.className = 'chtime'; when.textContent = open ? clock(start) : T.lockedAt(clock(start));
    b.append(n, name, when);
    if (!open) { b.setAttribute('aria-disabled', 'true'); b.classList.add('lock'); }
    b.addEventListener('click', () => { if (gate.allows(start)) go(start); else toast(T.blocked); });
    li.append(b); ol.append(li);
  });
}
function buildCues() {
  const ol = $('cues'); ol.textContent = '';
  for (const c of cues) {
    const li = document.createElement('li');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'cue';
    const tm = document.createElement('span'); tm.className = 'ct'; tm.textContent = clock(c.start);
    const tx = document.createElement('span'); tx.textContent = c.text;
    b.append(tm, tx);
    if (!gate.allows(c.start)) { b.setAttribute('aria-disabled', 'true'); b.classList.add('lock'); }
    b.addEventListener('click', () => { if (gate.allows(c.start)) go(c.start); else toast(T.blocked); });
    c.el = b; li.append(b); ol.append(li);
  }
}

// ---- rendering ----------------------------------------------------------------------------------------------
let lastOpen = -1;
function renderCaption() {
  const on = $('cc').getAttribute('aria-pressed') === 'true';
  const started = !(v.paused && v.currentTime < 0.05);
  const c = on && started ? cueAt(cues, v.currentTime) : null;
  const el = $('cap');
  if ((c ? c.text : '') !== el.textContent) el.textContent = c ? c.text : '';
  el.classList.toggle('on', !!c);
}
function renderSpeed() {
  const r = v.playbackRate;
  $('speed').textContent = `${String(r).replace('.', lang === 'fr' ? ',' : '.')}×`;
  $('speed').setAttribute('aria-label', T.speed(String(r).replace('.', lang === 'fr' ? ',' : '.')));
}
function render() {
  const f = gate.frontier, cur = dragging !== null ? Math.min(dragging, gate.complete ? duration : f) : v.currentTime;
  const pct = (x) => `${Math.max(0, Math.min(100, (x / duration) * 100))}%`;
  $('watched').style.width = pct(f);
  $('played').style.width = pct(cur);
  $('thumb').style.left = pct(cur);
  $('flag').style.left = pct(f);
  $('flag').hidden = gate.complete;
  seek.classList.toggle('done', gate.complete);
  seek.setAttribute('aria-valuemax', String(Math.round(duration)));
  seek.setAttribute('aria-valuenow', String(Math.round(cur)));
  seek.setAttribute('aria-valuetext', `${spoken(cur)} ${T.of} ${spoken(duration)}, ${gate.complete ? T.done : `${T.watched} ${spoken(f)}`}`);
  $('time').textContent = `${clock(cur)} / ${clock(duration)}`;
  const playing = !v.paused && !v.ended;
  $('play').classList.toggle('is-playing', playing);
  $('play').setAttribute('aria-label', playing ? T.pause : T.play);
  $('bigplay').hidden = playing || v.seeking && !v.paused || !ready;
  if (!playing) $('bigLabel').textContent = v.ended ? T.replay : v.currentTime > 0.5 ? T.resume(clock(v.currentTime)) : T.start;
  const open = M.chapterStarts.filter((s) => gate.allows(s)).length + cues.filter((c) => gate.allows(c.start)).length;
  if (open !== lastOpen) { lastOpen = open; buildChapters(); buildCues(); }
  const cue = cueAt(cues, v.currentTime);
  for (const c of cues) if (c.el) { if (c === cue) c.el.setAttribute('aria-current', 'true'); else c.el.removeAttribute('aria-current'); }
  renderCaption();
}
function frame() { if (!v.paused) render(); requestAnimationFrame(frame); }

// ---- start --------------------------------------------------------------------------------------------------
for (const [id, key] of [['back', 'back'], ['fs', 'fs']]) $(id).setAttribute('aria-label', T[key]);
$('cc').textContent = lang === 'fr' ? 'ST' : 'CC'; $('cc').setAttribute('aria-label', `${lang === 'fr' ? 'ST' : 'CC'}: ${T.cc}`);
$('tr').textContent = T.tr; $('trTitle').textContent = T.tr; $('chTitle').textContent = T.chapters;
$('woHint').textContent = T.hint; seek.setAttribute('aria-label', T.pos);
for (const t of v.textTracks) t.mode = 'disabled';

async function init() {
  try { cues = parseVTT(await (await fetch(`./captions.${lang}.vtt`)).text()); } catch { cues = []; }
  if (Number.isFinite(v.duration) && Math.abs(v.duration - duration) > 0.5) duration = v.duration;
  restore();
  if (lms) persist('open');
  for (const [k, val] of Object.entries(storylineVars(M.prefix, gate.snapshot(), duration))) setVar(k, val);
  const at = gate.complete && gate.pos >= duration - 1 ? 0 : gate.resumeAt();
  if (at > 0.5) v.currentTime = at;
  ready = true;
  buildChapters(); buildCues(); renderSpeed(); render();
  document.documentElement.dataset.ready = '1';
  requestAnimationFrame(frame);
}
if (v.readyState >= 1) init(); else v.addEventListener('loadedmetadata', init, { once: true });

// Read-only view for the page's checks and for debugging in the LMS.
window.seekgate = Object.freeze({ module: M.id, get frontier() { return gate.frontier; }, get complete() { return gate.complete; }, get snapshot() { return gate.snapshot(); }, stats, video: v });
