// Stand-in for the Storyline 360 course around the Web Objects: landing, menu, module slides and conclusion.
// It offers what the published Storyline player offers a Web Object (GetPlayer with GetVar/SetVar, and the
// newer getVar/setVar), reacts to variables the way Storyline triggers would, and saves its own resume data
// to the LMS after each slide, as Storyline does. In the real build these are Storyline slides and triggers.
import { findAPI, wrap } from './progress.mjs';
import { moduleStatus, courseComplete, STATUS_TEXT } from './course.mjs';
import { clock } from './captions.mjs';
import C from './course-data.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// ---- Storyline-style variables and triggers -----------------------------------------------------------------
const vars = { Lang: 'en', CourseComplete: false };
C.modules.forEach((m, i) => Object.assign(vars, { [`M${i + 1}_Frontier`]: 0, [`M${i + 1}_Percent`]: 0, [`M${i + 1}_Complete`]: false }));
const player = {
  GetVar: (k) => vars[k],
  SetVar: (k, v) => { if (!(k in vars) || vars[k] === v) return; vars[k] = v; onVar(k, v); },
};
window.GetPlayer = () => player;
window.getVar = player.GetVar;
window.setVar = player.SetVar;

// ---- LMS: the course is the SCO; it initialises, saves resume data per slide and reports completion -----------
const lms = wrap(findAPI(window));
const K = lms && lms.version === '1.2'
  ? { status: 'cmi.core.lesson_status', location: 'cmi.core.lesson_location', exit: 'cmi.core.exit', entry: 'cmi.core.entry', suspend: 'cmi.suspend_data' }
  : { status: 'cmi.completion_status', location: 'cmi.location', exit: 'cmi.exit', entry: 'cmi.entry', suspend: 'cmi.suspend_data' };
let terminated = false;
function lmsInit() {
  if (!lms) return;
  const api = findAPI(window).api;
  if (lms.version === '2004') api.Initialize(''); else api.LMSInitialize('');
  const entry = lms.get(K.entry);
  const data = lms.get(K.suspend);
  if ((entry === 'resume' || data) && data) {
    try { const s = JSON.parse(data); Object.assign(vars, s.v || {}); resumeSlide = s.s || null; } catch { /* unreadable: start fresh */ }
  }
  if (!lms.get(K.status) || lms.get(K.status) === 'not attempted' || lms.get(K.status) === 'unknown') { lms.set(K.status, 'incomplete'); lms.commit(); }
}
function saveSlideState(slideId) {
  // Storyline sends its resume data after each slide; the same happens here, and only here.
  if (!lms || terminated) return;
  lms.set(K.location, slideId);
  lms.set(K.suspend, JSON.stringify({ s: slideId, v: vars }));
  lms.commit();
}
function lmsExit() {
  if (!lms || terminated) return;
  // No resume data here: Storyline sends it after each slide, so a mid-slide exit keeps what the slide started with.
  lms.set(K.exit, vars.CourseComplete ? (lms.version === '2004' ? 'normal' : '') : 'suspend');
  const api = findAPI(window).api;
  if (lms.version === '2004') api.Terminate(''); else api.LMSFinish('');
  terminated = true;
}
window.addEventListener('pagehide', lmsExit);

// What the triggers do: unlock the next module, enable Next, complete the course when all four are complete.
function onVar(k) {
  if (/_Complete$/.test(k)) {
    const all = C.modules.map((m, i) => vars[`M${i + 1}_Complete`]);
    if (courseComplete(all) && !vars.CourseComplete) {
      vars.CourseComplete = true;
      if (lms) { lms.set(K.status, 'completed'); lms.commit(); }
    }
    say(L().saved);
    if (current.startsWith('m')) refreshNav();
  }
}

// ---- text --------------------------------------------------------------------------------------------------
const TX = {
  en: {
    menu: 'Course menu', start: 'Start the course', resume: 'Resume', about: 'Four short modules for leaders who have to carry a change through a large organisation.',
    learn: 'In this course', demoNote: 'Demo videos are 40-second whiteboard stand-ins.',
    modN: (i, n) => `Module ${i} of ${n}`, next: 'Next module', finish: 'Finish the course', toMenu: 'Course menu', locked: 'Complete the previous module to open this one.',
    open: { done: 'Review', ready: 'Start', started: 'Continue' }, watched: (p) => `${p}% watched`,
    endH: 'You have completed Leading Through Change', endP: 'Your completion has been sent to your learning system.',
    take: ['Changes stall quietly in the middle: look for the signs early.', 'Give people one sentence they can repeat, backed by three proofs.', 'Ask what will be harder before you explain.', 'Retire the old way on a named date, and share two measures each week.'],
    takeH: 'Four things to keep', dl: 'Download the transcript (PDF)', dlFr: 'Télécharger la transcription (PDF, français)', review: 'Review a module', exit: 'Exit the course', exited: 'You have left the course. Your progress is saved; you can close this window.',
    saved: 'Progress saved.', player: (i) => `Module ${i} video player`,
  },
  fr: {
    menu: 'Menu du cours', start: 'Commencer le cours', resume: 'Reprendre', about: 'Quatre modules courts pour les dirigeants qui doivent mener un changement dans une grande organisation.',
    learn: 'Dans ce cours', demoNote: 'Les vidéos de démonstration sont des tableaux blancs de 40 secondes.',
    modN: (i, n) => `Module ${i} sur ${n}`, next: 'Module suivant', finish: 'Terminer le cours', toMenu: 'Menu du cours', locked: 'Terminez le module précédent pour ouvrir celui-ci.',
    open: { done: 'Revoir', ready: 'Commencer', started: 'Continuer' }, watched: (p) => `${p} % vu`,
    endH: 'Vous avez terminé Conduire le changement', endP: 'Votre réussite a été transmise à votre plateforme de formation.',
    take: ['Les changements calent en silence, au milieu : guettez les signes tôt.', 'Donnez une phrase que chacun peut répéter, appuyée sur trois preuves.', 'Demandez ce qui sera plus difficile avant d’expliquer.', 'Retirez l’ancienne méthode à une date fixée, et partagez deux indicateurs chaque semaine.'],
    takeH: 'Quatre idées à garder', dl: 'Télécharger la transcription (PDF)', dlFr: 'Download the transcript (PDF, English)', review: 'Revoir un module', exit: 'Quitter le cours', exited: 'Vous avez quitté le cours. Votre progression est enregistrée ; vous pouvez fermer cette fenêtre.',
    saved: 'Progression enregistrée.', player: (i) => `Lecteur vidéo du module ${i}`,
  },
};
const L = () => TX[vars.Lang];
const title = (m) => (vars.Lang === 'fr' ? m.title_fr : m.title);
const say = (msg) => { $('announce').textContent = ''; setTimeout(() => { $('announce').textContent = msg; }, 30); };

// ---- slides ------------------------------------------------------------------------------------------------
let current = 'landing', resumeSlide = null;
const completeFlags = () => C.modules.map((m, i) => vars[`M${i + 1}_Complete`]);
const percent = (i) => vars[`M${i + 1}_Percent`];

function go(id, { focus = true } = {}) {
  if (current !== id) saveSlideState(id);
  current = id;
  document.body.dataset.slide = id;
  const s = $('slide'); s.textContent = '';
  if (id === 'landing') landing(s);
  else if (id === 'menu') menu(s);
  else if (id === 'end') end(s);
  else moduleSlide(s, Number(id.slice(1)) - 1);
  $('menuBtn').hidden = id === 'menu';
  if (focus) s.focus();
}

function landing(s) {
  s.className = 'slide s-landing';
  const hero = el('div', 'hero');
  const img = el('img'); img.src = './posters/m1.jpg'; img.alt = ''; img.width = 480; img.height = 270;
  const txt = el('div', 'herotext');
  txt.append(el('p', 'kicker', C.brand), el('h1', null, vars.Lang === 'fr' ? C.title_fr : C.title), el('p', 'lede', L().about));
  const btn = el('button', 'cta', resumeSlide && resumeSlide !== 'landing' ? `${L().resume}: ${slideName(resumeSlide)}` : L().start);
  btn.type = 'button'; btn.id = 'startBtn';
  btn.addEventListener('click', () => go(resumeSlide && resumeSlide !== 'landing' ? resumeSlide : 'menu'));
  txt.append(btn);
  hero.append(txt, img);
  const list = el('section', 'learn'); list.setAttribute('aria-labelledby', 'learnH');
  const h = el('h2', null, L().learn); h.id = 'learnH';
  const ol = el('ol', 'learnlist');
  C.modules.forEach((m, i) => { const li = el('li'); li.append(el('span', 'num', String(i + 1)), el('span', 'lt', title(m)), el('span', 'ld', clock(m.duration))); ol.append(li); });
  list.append(h, ol, el('p', 'note', L().demoNote));
  s.append(hero, list);
}
const slideName = (id) => (id === 'menu' ? L().menu : id === 'end' ? L().finish : id.startsWith('m') ? `${L().modN(Number(id.slice(1)), C.modules.length)}` : id);

function menu(s) {
  s.className = 'slide s-menu';
  const h = el('h1', null, L().menu);
  const grid = el('ol', 'cards');
  const done = completeFlags();
  C.modules.forEach((m, i) => {
    const st = moduleStatus(i, done, C.modules.map((x, j) => percent(j) > 0));
    const li = el('li', `card st-${st}`);
    const top = el('div', 'cardtop');
    const img = el('img'); img.src = `./posters/${m.id}.jpg`; img.alt = ''; img.width = 240; img.height = 135;
    top.append(img);
    const body = el('div', 'cardbody');
    body.append(el('p', 'cnum', L().modN(i + 1, C.modules.length)), el('h2', null, title(m)));
    const pill = el('p', `pill p-${st}`);
    const icon = el('span', 'pi'); icon.setAttribute('aria-hidden', 'true'); icon.textContent = { done: '✓', ready: '○', started: '◐', locked: '×' }[st];
    pill.append(icon, el('span', null, STATUS_TEXT[vars.Lang][st]));
    body.append(pill);
    const meter = el('div', 'meter'); meter.setAttribute('aria-hidden', 'true');
    const fill = el('div', 'fill'); fill.style.width = `${st === 'done' ? 100 : percent(i)}%`; meter.append(fill);
    body.append(meter, el('p', 'pct', st === 'locked' ? L().locked : L().watched(st === 'done' ? 100 : percent(i))));
    const b = el('button', 'open', st === 'locked' ? L().open.ready : L().open[st]);
    b.type = 'button'; b.id = `open-${m.id}`;
    b.setAttribute('aria-label', `${b.textContent}: ${title(m)}`);
    if (st === 'locked') { b.setAttribute('aria-disabled', 'true'); b.addEventListener('click', () => say(L().locked)); }
    else b.addEventListener('click', () => go(m.id));
    body.append(b);
    li.append(top, body);
    grid.append(li);
  });
  s.append(h, grid);
  if (vars.CourseComplete) { const f = el('button', 'cta ghost', L().finish); f.type = 'button'; f.addEventListener('click', () => go('end')); s.append(f); }
}

function moduleSlide(s, i) {
  s.className = 'slide s-module';
  const m = C.modules[i];
  const head = el('div', 'modhead');
  head.append(el('p', 'cnum', L().modN(i + 1, C.modules.length)), el('h1', null, title(m)));
  const frame = el('iframe', 'wo'); frame.src = `./wo/${m.id}/index.html`; frame.title = L().player(i + 1); frame.setAttribute('allow', 'fullscreen; autoplay'); frame.id = 'woFrame';
  const nav = el('div', 'modnav');
  const back = el('button', 'ghostbtn', L().toMenu); back.type = 'button'; back.addEventListener('click', () => go('menu'));
  const last = i === C.modules.length - 1;
  const next = el('button', 'cta', last ? L().finish : L().next); next.type = 'button'; next.id = 'nextBtn';
  next.addEventListener('click', () => { if (next.getAttribute('aria-disabled') === 'true') { say(L().locked); return; } go(last ? 'end' : C.modules[i + 1].id); });
  nav.append(back, next);
  s.append(head, frame, nav);
  refreshNav();
}
function refreshNav() {
  const n = $('nextBtn'); if (!n) return;
  const i = Number(current.slice(1)) - 1;
  const ok = !!vars[`M${i + 1}_Complete`];
  if (ok) n.removeAttribute('aria-disabled'); else n.setAttribute('aria-disabled', 'true');
}

function end(s) {
  s.className = 'slide s-end';
  const h = el('h1', null, L().endH);
  const p = el('p', 'lede', L().endP);
  const sec = el('section', 'takeaways'); sec.setAttribute('aria-labelledby', 'takeH');
  const th = el('h2', null, L().takeH); th.id = 'takeH';
  const ol = el('ol'); L().take.forEach((t) => ol.append(el('li', null, t)));
  sec.append(th, ol);
  const acts = el('div', 'acts');
  const a1 = el('a', 'cta', L().dl); a1.href = vars.Lang === 'fr' ? './transcript-fr.pdf' : './transcript-en.pdf'; a1.setAttribute('download', ''); a1.id = 'dlTranscript';
  const a2 = el('a', 'ghostbtn', L().dlFr); a2.href = vars.Lang === 'fr' ? './transcript-en.pdf' : './transcript-fr.pdf'; a2.setAttribute('download', ''); a2.lang = vars.Lang === 'fr' ? 'en' : 'fr';
  const r = el('button', 'ghostbtn', L().review); r.type = 'button'; r.addEventListener('click', () => go('menu'));
  const x = el('button', 'ghostbtn', L().exit); x.type = 'button'; x.id = 'exitBtn';
  x.addEventListener('click', () => { lmsExit(); s.textContent = ''; s.append(el('h1', null, L().exit), el('p', 'lede', L().exited)); });
  acts.append(a1, a2, r, x);
  s.append(h, p, sec, acts);
}

// ---- header ------------------------------------------------------------------------------------------------
function setLang(l) {
  vars.Lang = l;
  document.documentElement.lang = l;
  $('langEn').setAttribute('aria-pressed', String(l === 'en'));
  $('langFr').setAttribute('aria-pressed', String(l === 'fr'));
  $('courseTitle').textContent = l === 'fr' ? C.title_fr : C.title;
  $('menuBtn').textContent = L().menu;
  go(current, { focus: false });
}
$('langEn').addEventListener('click', () => setLang('en'));
$('langFr').addEventListener('click', () => setLang('fr'));
$('menuBtn').addEventListener('click', () => go('menu'));

lmsInit();
setLang(vars.Lang);
document.documentElement.dataset.ready = '1';
window.courseShell = Object.freeze({ vars, go: (id) => go(id), get slide() { return current; }, exit: lmsExit });
