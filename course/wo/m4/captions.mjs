// WebVTT reading for captions, chapters and the downloadable transcript (one source, so they never drift apart).
export function toSeconds(ts) {
  const p = ts.trim().split(':').map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
}
export function parseVTT(text) {
  const cues = [];
  const blocks = String(text).replace(/\r/g, '').split(/\n\n+/);
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.length);
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, z] = lines[ti].split('-->');
    cues.push({ id: ti > 0 ? lines[0] : null, start: toSeconds(a), end: toSeconds(z.trim().split(/\s+/)[0]), text: lines.slice(ti + 1).join('\n') });
  }
  return cues;
}
export function clock(s) {
  s = Math.max(0, Math.floor(s + 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export function spoken(s) {
  s = Math.max(0, Math.floor(s + 1e-6));
  const m = Math.floor(s / 60), r = s % 60;
  const mm = m ? `${m} minute${m === 1 ? '' : 's'}` : '';
  const ss = `${r} second${r === 1 ? '' : 's'}`;
  return m ? (r ? `${mm} ${ss}` : mm) : ss;
}
export function cueAt(cues, t) { return cues.find((c) => t >= c.start && t < c.end) || null; }
