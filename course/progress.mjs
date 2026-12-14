// Saving video progress to the LMS without touching Storyline's own resume data.
// Each module's progress lives in its own SCORM objective ("video-m1" ...), written by the Web Object:
//   SCORM 2004: progress_measure = frontier / duration, description = "f=..;p=..;d=..", completion_status.
//   SCORM 1.2:  score.raw = frontier as a percentage (2 decimals), status. No position: resume 3 s before the frontier.
// Storyline sends its suspend data after each slide (Articulate's stated behaviour), so a variable set in the
// middle of a long video slide is not saved until the learner leaves the slide. The objective is committed here.

export const SPM = Object.freeze({ s2004Description: 250, s2004Id: 4000, s12Id: 255, s12SuspendData: 4096, s2004SuspendData: 64000 });
export const COMMIT = Object.freeze({ everyS: 20 });

const n3 = (x) => (Math.round(x * 1000) / 1000).toString();

// ADL's API discovery: walk up the parents (at most 500), then the opener. Cross-origin frames are skipped.
export function findAPI(win) {
  const look = (w) => {
    let tries = 0;
    while (w && tries++ < 500) {
      try {
        if (w.API_1484_11) return { api: w.API_1484_11, version: '2004', where: tries - 1 };
        if (w.API) return { api: w.API, version: '1.2', where: tries - 1 };
      } catch { /* cross-origin parent */ }
      let p = null;
      try { p = w.parent; } catch { p = null; }
      if (!p || p === w) break;
      w = p;
    }
    return null;
  };
  let found = look(win);
  if (!found) { try { if (win && win.opener) found = look(win.opener); } catch { /* blocked */ } }
  return found;
}

// Uniform get/set/commit over both SCORM versions.
export function wrap(found) {
  if (!found) return null;
  const { api, version } = found;
  if (version === '2004') return { version, get: (k) => api.GetValue(k), set: (k, v) => api.SetValue(k, String(v)), commit: () => api.Commit(''), err: () => Number(api.GetLastError()) };
  return { version, get: (k) => api.LMSGetValue(k), set: (k, v) => api.LMSSetValue(k, String(v)), commit: () => api.LMSCommit(''), err: () => Number(api.LMSGetLastError()) };
}

export function objectiveIndex(lms, id) {
  const count = Number(lms.get('cmi.objectives._count')) || 0;
  for (let i = 0; i < count; i++) if (lms.get(`cmi.objectives.${i}.id`) === id) return { i, existed: true };
  return { i: count, existed: false };
}

export function encode(version, snap, duration) {
  const f = Math.max(0, Math.min(snap.frontier, duration));
  if (version === '2004') {
    return {
      progress_measure: (Math.round((f / duration) * 1e7) / 1e7).toFixed(7),
      description: `f=${n3(f)};p=${n3(Math.min(snap.pos, f))};d=${n3(duration)}`,
      completion_status: snap.complete ? 'completed' : 'incomplete',
    };
  }
  return { 'score.raw': (Math.floor((f / duration) * 10000) / 100).toFixed(2), 'score.min': '0', 'score.max': '100', status: snap.complete ? 'completed' : 'incomplete' };
}

export function decode(version, vals, duration) {
  if (version === '2004') {
    const kv = Object.fromEntries(String(vals.description || '').split(';').map((x) => x.split('=')).filter((x) => x.length === 2));
    const pm = Number(vals.progress_measure);
    let f = Number(kv.f);
    if (!Number.isFinite(f)) f = Number.isFinite(pm) ? pm * duration : 0;
    const d = Number(kv.d);
    const sameVideo = !Number.isFinite(d) || Math.abs(d - duration) <= 1;
    const complete = vals.completion_status === 'completed' && sameVideo;
    const frontier = Math.max(0, Math.min(f, duration));
    const pos = Number.isFinite(Number(kv.p)) ? Math.min(Number(kv.p), frontier) : Math.max(0, frontier - 3);
    return { frontier, pos, complete };
  }
  const raw = Number(vals['score.raw']);
  const frontier = Number.isFinite(raw) ? Math.max(0, Math.min((raw / 100) * duration, duration)) : 0;
  return { frontier, pos: Math.max(0, frontier - 3), complete: vals.status === 'completed' || vals.status === 'passed' };
}

const FIELDS = { '2004': ['progress_measure', 'description', 'completion_status'], '1.2': ['score.raw', 'status'] };

export function load(lms, id, duration) {
  const { i, existed } = objectiveIndex(lms, id);
  if (!existed) return null;
  const vals = {};
  for (const k of FIELDS[lms.version]) vals[k] = lms.get(`cmi.objectives.${i}.${k}`);
  return decode(lms.version, vals, duration);
}

// Writes the objective and commits. Returns the SCORM error codes met (empty when clean).
export function save(lms, id, snap, duration) {
  const errors = [];
  const { i, existed } = objectiveIndex(lms, id);
  if (!existed) { lms.set(`cmi.objectives.${i}.id`, id); if (lms.err()) errors.push(lms.err()); }
  const vals = encode(lms.version, snap, duration);
  for (const [k, v] of Object.entries(vals)) { lms.set(`cmi.objectives.${i}.${k}`, v); if (lms.err()) errors.push(lms.err()); }
  lms.commit(); if (lms.err()) errors.push(lms.err());
  return errors;
}

// Decides when to commit: on pause, end, completion and page hide, and every 20 s while playing.
export class CommitPolicy {
  constructor(o = {}) { this.o = { ...COMMIT, ...o }; this.lastWall = null; this.lastFrontier = 0; this.lastComplete = false; this.count = 0; }
  due(snap, wallMs, reason) {
    if (reason === 'pause' || reason === 'ended' || reason === 'hide' || reason === 'seeked-back' || reason === 'open') return true;
    if (snap.complete && !this.lastComplete) return true;
    if (this.lastWall === null) return true;
    return (wallMs - this.lastWall) / 1000 >= this.o.everyS;
  }
  done(snap, wallMs) { this.lastWall = wallMs; this.lastFrontier = snap.frontier; this.lastComplete = snap.complete; this.count++; }
}

// Storyline variables the Web Object keeps in step (names are per module: M1_Frontier, M1_Percent, M1_Complete).
export function storylineVars(prefix, snap, duration) {
  return { [`${prefix}_Frontier`]: Math.round(snap.frontier), [`${prefix}_Percent`]: Math.floor((snap.frontier / duration) * 100), [`${prefix}_Complete`]: !!snap.complete };
}
