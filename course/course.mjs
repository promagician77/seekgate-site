// Course rules: modules unlock in order; the course is complete when every module is.
export function moduleStatus(i, complete, inProgress = []) {
  if (complete[i]) return 'done';
  const open = i === 0 || complete.slice(0, i).every(Boolean);
  if (!open) return 'locked';
  return inProgress[i] ? 'started' : 'ready';
}
export function nextModule(complete) { const i = complete.findIndex((c) => !c); return i < 0 ? null : i; }
export function courseComplete(complete) { return complete.length > 0 && complete.every(Boolean); }
export const STATUS_TEXT = {
  en: { done: 'Completed', ready: 'Ready to start', started: 'In progress', locked: 'Locked' },
  fr: { done: 'Terminé', ready: 'Prêt à commencer', started: 'En cours', locked: 'Verrouillé' },
};
