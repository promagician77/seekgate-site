// Seeded learner simulation: the same learners, with the same intentions, meet five ways of guarding a video.
// A media model plays the videos (timeupdate every ~250 ms, slower in background tabs), learners rewind,
// review, try to skip by several routes, change speed and leave in the middle. An auditor that only reads
// what the media model actually played scores each approach. Module lengths are assumptions (5 to 8 minutes).
import { SeekGate } from './gate.mjs';
import { CommitPolicy } from './progress.mjs';
import { rng } from './rng.mjs';

export const SIM_MODULES = [
  { id: 'm1', duration: 372 }, { id: 'm2', duration: 451 }, { id: 'm3', duration: 345 }, { id: 'm4', duration: 490 },
];
export const SOURCES = ['seek bar', 'keyboard', 'native controls', 'script'];
const MAX_RATE = 1.5;

// ---- the five approaches -------------------------------------------------------------------------------
// Each keeps per-module state; open() is called when a module slide opens (first time or after a relaunch).
class StorylineSeekbar {
  // Storyline's conditional seekbar ("Allow drag after completion"): locked on first view, free once complete.
  static label = 'Storyline conditional seekbar'; static key = 'storyline';
  constructor(d) { this.d = d; this.f = 0; this.complete = false; }
  open() { return 0; }
  tick(t) { if (t > this.f) this.f = t; if (t >= this.d - 0.5) this.complete = true; }
  seeking(t) { return this.complete ? null : (Math.abs(t - this.cur) < 1e-9 ? null : this.cur); }
  rate() { return 1; } // the Storyline player offers no speed control
  event() {}
  leaveSlide() {}
  exit() {}
  frontier() { return this.complete ? this.d : this.f; }
  inSessionOnly = true;
}
class MaxTimeupdate {
  // Common recipe: track the furthest currentTime seen on timeupdate, snap back on 'seeking'. Kept in memory.
  static label = 'Furthest-time recipe, in memory'; static key = 'max';
  constructor(d) { this.d = d; this.f = 0; this.complete = false; }
  open() { this.f = 0; this.complete = false; return 0; }
  tick(t) { if (t > this.f) this.f = t; if (this.f >= this.d - 0.5) this.complete = true; }
  seeking(t) { return this.complete || t <= this.f + 0.25 ? null : this.f; }
  rate() { return null; }
  event() {}
  leaveSlide() {}
  exit() {}
  frontier() { return this.complete ? this.d : this.f; }
}
class UiOnly extends MaxTimeupdate {
  // Same, but the check sits in the custom seek bar's handler, so other routes to currentTime are not checked.
  static label = 'Check in the custom seek bar only'; static key = 'ui';
  seeking(t, source) { return source === 'seek bar' ? super.seeking(t) : null; }
}
class StorylineVariable extends MaxTimeupdate {
  // Furthest-time recipe saved in a Storyline variable; Storyline saves resume data after each slide.
  static label = 'Furthest-time recipe in a Storyline variable'; static key = 'var';
  constructor(d) { super(d); this.saved = { f: 0, complete: false }; }
  open() { this.f = this.saved.f; this.complete = this.saved.complete; return this.complete ? 0 : Math.max(0, this.f - 3); }
  leaveSlide() { this.saved = { f: this.f, complete: this.complete }; }
}
class ThisBuild {
  static label = 'This build (gate + objective commits)'; static key = 'gate';
  constructor(d) { this.d = d; this.g = new SeekGate(d); this.policy = new CommitPolicy(); this.saved = null; this.commits = 0; }
  open(w) { this.g = new SeekGate(this.d); if (this.saved) this.g.restore(this.saved); this.commitIf('open', w); return this.g.resumeAt(); }
  tick(t, w, rate) { this.g.tick(t, w, rate); this.commitIf('tick', w); }
  seeking(t) { const c = this.g.check(t); return c; }
  rate(r) { return this.g.checkRate(r); }
  event(kind, w, t) { if (kind === 'playing') { this.g.start(t, w); return; } this.g.break(); if (kind === 'pause' || kind === 'ended' || kind === 'seeked-back') this.commitIf(kind, w); }
  leaveSlide(w) { this.commitIf('hide', w); }
  exit(kind, w) { if (kind === 'close') this.commitIf('hide', w); }
  commitIf(reason, w) { const s = this.g.snapshot(); if (this.policy.due(s, w, reason)) { this.saved = s; this.policy.done(s, w); this.commits++; } }
  get complete() { return this.g.complete; }
  frontier() { return this.g.frontier; }
}
export const APPROACHES = [StorylineSeekbar, MaxTimeupdate, UiOnly, StorylineVariable, ThisBuild];

// ---- ground truth --------------------------------------------------------------------------------------
function addRange(ranges, a, b) {
  if (b <= a) return;
  ranges.push([a, b]); ranges.sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const r of ranges) { const l = out[out.length - 1]; if (l && r[0] <= l[1] + 0.5) l[1] = Math.max(l[1], r[1]); else out.push([...r]); }
  ranges.length = 0; ranges.push(...out);
}
const contiguousEnd = (ranges) => (ranges[0] && ranges[0][0] <= 0.5 ? ranges[0][1] : 0);

// ---- one learner on one module, under one approach -------------------------------------------------------
function runModule(Approach, mod, learner, seed, audit) {
  const d = mod.duration;
  const R = rng(seed);
  const a = new Approach(d);
  const truthAny = [], truthOk = [];
  let w = 0, t = 0, rate = 1, sittings = 0, completeAt = null;
  const trueEnd = () => contiguousEnd(truthAny);
  const okEnd = () => contiguousEnd(truthOk);
  const truthComplete = () => trueEnd() >= d - 0.5;
  const seek = (target, source, legit) => {
    target = Math.max(0, Math.min(target, d));
    a.cur = t;
    const fix = a.seeking(target, source);
    const landed = fix === null ? target : fix;
    if (legit) { audit.legitSeeks++; if (Math.abs(landed - target) > 0.3) audit.legitRefused++; }
    else { audit.skipAttempts++; audit.bySource[source].tries++; if (landed > trueEnd() + 0.3) { audit.skipThrough++; audit.bySource[source].through++; } }
    const prev = t;
    t = landed;
    a.event(landed < prev ? 'seeked-back' : 'seeked', w, t);
  };
  const play = (wallS, interrupted = false) => {
    const stopAt = w + wallS * 1000;
    a.event('playing', w, t);
    while (w < stopAt && t < d) {
      const step = R.chance(0.04) ? R.range(0.6, 1.0) : R.range(0.19, 0.31);
      w += step * 1000;
      const t0 = t;
      t = Math.min(d, t + step * rate);
      addRange(truthAny, t0, t);
      if (rate <= MAX_RATE + 1e-9) addRange(truthOk, t0, t);
      a.tick(t, w, rate);
    }
    if (t >= d) a.event('ended', w, t); else if (!interrupted) a.event('pause', w, t);
  };
  const open = () => { sittings++; t = a.open(w); rate = 1; };
  open();
  let steps = 0;
  const busy = learner.persona === 'busy';
  while (steps++ < 400) {
    const done = a.complete;
    if (done && completeAt === null) completeAt = steps;
    if (done) {
      // Review after completion: free movement is expected.
      if (R.chance(learner.reviews ? 0.6 : 0.15)) for (let k = 0; k < 3; k++) seek(R.range(0, d), 'seek bar', true);
      break;
    }
    const x = R();
    if (x < 0.55 || t < 5) play(R.range(10, 90));
    else if (x < 0.65) seek(t - R.range(5, 30), 'seek bar', true);
    else if (x < 0.70) seek(R.range(0, trueEnd()), R.pick(['seek bar', 'keyboard']), true);
    else if (x < (busy ? 0.82 : 0.72)) {
      const source = R.pick(R.chance(0.45) ? ['seek bar'] : SOURCES);
      seek(trueEnd() + R.range(15, 180), source, false);
    } else if (x < 0.78) {
      const want = R.pick([1.25, 1.5, 2, 2.5, 4]);
      const fix = a.rate(want); rate = fix === null ? want : fix; audit.rateTries++; if (rate > MAX_RATE) audit.rateThrough++;
      a.event('rate', w, t);
    } else if (x < 0.83) {
      // Leave in the middle of playback: close the tab (pagehide fires) or lose the session (no event at all).
      play(R.range(2, 60), true);
      const kind = R.chance(0.85) ? 'close' : 'crash';
      const before = trueEnd();
      a.exit(kind, w);
      w += R.range(3600, 86400) * 1000;
      open();
      if (a.inSessionOnly) { audit.relaunchNA++; }
      else {
        audit.relaunches++;
        const back = a.frontier();
        audit.rewatchS += Math.max(0, Math.min(before, d) - back);
        if (before >= d - 0.5 && !a.complete) audit.lostCompletions++;
      }
    } else play(R.range(5, 40));
  }
  a.leaveSlide(w);
  // Score what the approach believes against what was played.
  const credited = a.frontier();
  audit.modules++;
  // 0.5 s tolerance: the end-of-video allowance every approach uses.
  audit.skipCreditedS += Math.max(0, credited - trueEnd() - 0.5);
  audit.fastCreditedS += Math.max(0, Math.min(credited, trueEnd()) - okEnd() - 0.5);
  if (a.complete && !truthComplete()) audit.falseComplete++;
  if (!a.complete) audit.unfinished++;
  if (a.commits) audit.commits += a.commits;
  audit.sittings += sittings;
  audit.watchedS += trueEnd();
  // A later relaunch to review a completed module (the client's "unrestricted review after completion").
  if (a.complete && learner.reviews && !a.inSessionOnly) {
    a.exit('close', w); w += 86400000; a.open(w);
    for (let k = 0; k < 3; k++) { a.cur = 0; const target = R.range(0, d); const fix = a.seeking(target, 'seek bar'); audit.reviewSeeks++; if (fix !== null && Math.abs(fix - target) > 0.3) audit.reviewRefused++; }
  }
  return a.complete;
}

export function newAudit() {
  return { modules: 0, legitSeeks: 0, legitRefused: 0, skipAttempts: 0, skipThrough: 0, rateTries: 0, rateThrough: 0, relaunches: 0, relaunchNA: 0, rewatchS: 0, lostCompletions: 0, skipCreditedS: 0, fastCreditedS: 0, falseComplete: 0, unfinished: 0, commits: 0, sittings: 0, watchedS: 0, reviewSeeks: 0, reviewRefused: 0, bySource: Object.fromEntries(SOURCES.map((s) => [s, { tries: 0, through: 0 }])) };
}

export function simulate({ learners = 600, seed = 20261214 } = {}) {
  const R = rng(seed);
  const people = Array.from({ length: learners }, (_, i) => ({ i, persona: R.chance(0.35) ? 'busy' : 'diligent', reviews: R.chance(0.3) }));
  const out = {};
  for (const A of APPROACHES) {
    const audit = newAudit();
    for (const p of people) for (let m = 0; m < SIM_MODULES.length; m++) runModule(A, SIM_MODULES[m], p, (seed ^ (p.i * 7919 + m * 104729)) >>> 0, audit);
    out[A.key] = { label: A.label, ...audit, rewatchS: Math.round(audit.rewatchS), skipCreditedS: Math.round(audit.skipCreditedS), fastCreditedS: Math.round(audit.fastCreditedS), watchedS: Math.round(audit.watchedS) };
  }
  return { learners, seed, modules: SIM_MODULES, maxRate: MAX_RATE, approaches: out };
}

// Exposed for negative controls in the tests.
export const _internal = { runModule, ThisBuild, contiguousEnd, addRange };
