/** Undo and redo for the editor: a bounded list of earlier documents. Typing in one box counts as one step. */
export interface History<T> { past: T[]; present: T; future: T[]; /** What the last step changed, so quick typing in the same box merges. */ tag: string | null; at: number }
export const HISTORY_LIMIT = 100;
const MERGE_MS = 1200;
export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], tag: null, at: 0 });
export function push<T>(h: History<T>, next: T, tag: string | null = null, now = Date.now()): History<T> {
  if (next === h.present) return h;
  if (tag && tag === h.tag && now - h.at < MERGE_MS) return { ...h, present: next, future: [], at: now };
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], tag, at: now };
}
export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  return prev === undefined ? h : { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], tag: null, at: 0 };
}
export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  return next === undefined ? h : { past: [...h.past, h.present], present: next, future: h.future.slice(1), tag: null, at: 0 };
}
