// Rewind-but-no-skip gate for one video.
// The learner may pause, rewind and move anywhere inside what they have already watched,
// never past it. "Watched" means the contiguous stretch from 0:00 that was actually played.
// Runs unchanged in the Storyline Web Object, in Node tests and in the seeded simulation.

export const GATE_DEFAULTS = Object.freeze({
  joinGap: 0.5,    // s: played pieces closer than this count as one stretch (timeupdate fires about 4 times a second)
  seekSlack: 0.25, // s: a seek may land this far past the frontier (decoders round to frames)
  stepSlack: 0.4,  // s: media time a tick may add beyond wall-clock time x speed (clock jitter)
  endSlack: 0.5,   // s: a frontier this close to the end counts as the end
  maxRate: 1.5,    // fastest speed offered before a module is complete
});

const r3 = (x) => Math.round(x * 1000) / 1000;

export class SeekGate {
  constructor(duration, opts = {}) {
    if (!(duration > 0)) throw new Error('duration must be positive');
    this.duration = duration;
    this.o = { ...GATE_DEFAULTS, ...opts };
    this.ranges = [];
    this.complete = false;
    this.pos = 0;
    this.anchor = null;
    this.stats = { blocked: 0, rateBlocked: 0, ticks: 0, credited: 0, ignoredJumps: 0 };
  }

  // End of the watched stretch that starts at 0:00 (the whole video once complete).
  get frontier() {
    if (this.complete) return this.duration;
    const r = this.ranges[0];
    return r && r[0] <= this.o.joinGap ? Math.min(r[1], this.duration) : 0;
  }

  allows(t) { return this.complete || t <= this.frontier + this.o.seekSlack; }

  // A playback tick (timeupdate or animation frame) at media time t, wall time w in ms, current speed.
  // Credits [previous tick, t] only when the step is what continuous playback could produce.
  tick(t, w, rate = 1) {
    this.stats.ticks++;
    const a = this.anchor;
    if (a) {
      const dt = t - a.t, dw = (w - a.w) / 1000;
      const speed = Math.min(Math.max(rate, 0), this.o.maxRate);
      if (dt > 0 && dt <= dw * speed + this.o.stepSlack && this.allows(a.t)) this.credit(a.t, t);
      else if (dt > 0) this.stats.ignoredJumps++;
    }
    this.anchor = { t, w };
    this.pos = t;
    if (!this.complete && this.frontier >= this.duration - this.o.endSlack) this.complete = true;
  }

  // Playback (re)started at media time t: 'playing', or 'seeked' while playing. Ticks are measured from here.
  start(t, w) { this.anchor = this.allows(t) ? { t, w } : null; this.pos = t; }

  // Playback stopped being continuous: pause, seeking, waiting, speed change, page hidden.
  break() { this.anchor = null; }

  // On 'seeking': null if the target is allowed, otherwise the time to put the video back to.
  check(t) {
    this.anchor = null;
    if (this.allows(t)) return null;
    this.stats.blocked++;
    return this.frontier;
  }

  // On 'ratechange': null if allowed, otherwise the speed to set back.
  checkRate(r) {
    this.anchor = null;
    if (this.complete || r <= this.o.maxRate + 1e-9) return null;
    this.stats.rateBlocked++;
    return this.o.maxRate;
  }

  credit(a, b) {
    if (b <= a) return;
    const before = this.frontier;
    const g = this.o.joinGap;
    const out = [];
    let cur = [a, b];
    for (const r of this.ranges) {
      if (r[1] + g < cur[0]) out.push(r);
      else if (cur[1] + g < r[0]) { out.push(cur); cur = r; }
      else cur = [Math.min(r[0], cur[0]), Math.max(r[1], cur[1])];
    }
    out.push(cur);
    out.sort((x, y) => x[0] - y[0]);
    this.ranges = out;
    this.stats.credited += Math.max(0, this.frontier - before);
  }

  // What gets saved to the LMS: the frontier, the last position and whether the module is complete.
  snapshot() { return { frontier: r3(this.frontier), pos: r3(Math.min(this.pos, this.frontier)), complete: this.complete }; }

  restore(s) {
    this.ranges = [];
    this.complete = !!(s && s.complete);
    const f = Math.max(0, Math.min(Number(s && s.frontier) || 0, this.duration));
    if (f > 0) this.ranges = [[0, f]];
    if (!this.complete && f >= this.duration - this.o.endSlack) this.complete = true;
    this.pos = Math.max(0, Math.min(Number(s && s.pos) || 0, this.frontier));
    this.anchor = null;
    return this;
  }

  // Where playback should start when the module opens again: the last position, never past the frontier.
  resumeAt() { return this.complete ? Math.min(this.pos, this.duration) : Math.min(this.pos, this.frontier); }
}
