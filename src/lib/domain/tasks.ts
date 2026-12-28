/** Personal to-do list rules: filters, order and the small Today/Overdue shortcut. Tasks are private to their owner in the database. */
export const TASK_FILTERS = ["today", "upcoming", "overdue", "all", "completed"] as const;
export type TaskFilter = (typeof TASK_FILTERS)[number];
export const TASK_FILTER_LABEL: Record<TaskFilter, string> = { today: "Today", upcoming: "Upcoming", overdue: "Overdue", all: "All", completed: "Completed" };
export const PRIORITIES = ["high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", normal: "Normal", low: "Low" };
export interface Task { id: string; title: string; notes: string; due_on: string | null; priority: Priority; project_id: string | null; done_at: string | null; created_at: string }
export const TASK_LIMITS = { title: 200, notes: 2000 } as const;

const isPriority = (v: unknown): v is Priority => (PRIORITIES as readonly unknown[]).includes(v);
export function parseTasks(raw: unknown): Task[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): Task[] => {
    if (!r || typeof r !== "object") return [];
    const x = r as Record<string, unknown>;
    if (typeof x["id"] !== "string" || typeof x["title"] !== "string") return [];
    return [{ id: x["id"], title: x["title"], notes: typeof x["notes"] === "string" ? x["notes"] : "", due_on: typeof x["due_on"] === "string" ? x["due_on"] : null, priority: isPriority(x["priority"]) ? x["priority"] : "normal",
      project_id: typeof x["project_id"] === "string" ? x["project_id"] : null, done_at: typeof x["done_at"] === "string" ? x["done_at"] : null, created_at: typeof x["created_at"] === "string" ? x["created_at"] : "" }];
  });
}

export type TaskState = "done" | "overdue" | "today" | "upcoming" | "undated";
/** Dates are YYYY-MM-DD strings compared as text, so no timezone can move a task to another day. */
export function taskState(t: Pick<Task, "done_at" | "due_on">, today: string): TaskState {
  if (t.done_at) return "done";
  if (!t.due_on) return "undated";
  return t.due_on < today ? "overdue" : t.due_on === today ? "today" : "upcoming";
}
const rank: Record<Priority, number> = { high: 0, normal: 1, low: 2 };
/** Open before done; then due date (undated last), priority, and oldest first, with the id as the final tie-break. */
export function sortTasks(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || (a.done_at && b.done_at ? b.done_at.localeCompare(a.done_at) : 0)
    || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || rank[a.priority] - rank[b.priority] || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}
export function filterTasks(tasks: readonly Task[], filter: TaskFilter, today: string): Task[] {
  return sortTasks(tasks.filter((t) => {
    const s = taskState(t, today);
    return filter === "all" ? true : filter === "completed" ? s === "done" : s === filter;
  }));
}
export function taskCounts(tasks: readonly Task[], today: string): Record<TaskFilter, number> {
  const n: Record<TaskFilter, number> = { today: 0, upcoming: 0, overdue: 0, all: tasks.length, completed: 0 };
  for (const t of tasks) { const s = taskState(t, today); if (s === "done") n.completed++; else if (s !== "undated") n[s]++; }
  return n;
}
export function checkTask(title: string, notes: string): string | null {
  if (!title.trim()) return "Enter what needs doing.";
  if (title.trim().length > TASK_LIMITS.title) return `Keep the task to ${TASK_LIMITS.title} characters.`;
  if (notes.length > TASK_LIMITS.notes) return `Keep the notes to ${TASK_LIMITS.notes} characters.`;
  return null;
}

/** Offboarding checklist: four fixed items. Ticking one records it; it never changes anyone's access. */
export const OFFBOARDING_ITEMS = [
  { key: "handover", label: "Work Handover", about: "Live projects, bookings and client contacts passed to a named colleague." },
  { key: "assets", label: "Equipment And Assets Returned", about: "Laptop, phone, passes, cards and any client-issued kit." },
  { key: "access", label: "Access Removed", about: "Remove sign-in and system access yourself in Settings > Users and in each outside system. Ticking this does not remove anything." },
  { key: "knowledge", label: "Knowledge Transfer", about: "Notes, files and working methods saved where the team can find them." },
] as const;
export interface Offboarding { id: string; leaving_on: string; status: "open" | "completed" | "cancelled"; items: { key: string; done_at: string | null; note: string }[]; version: number }
export function parseOffboarding(raw: unknown): Offboarding | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Record<string, unknown>;
  const status = x["status"];
  if (typeof x["id"] !== "string" || (status !== "open" && status !== "completed" && status !== "cancelled")) return null;
  const items = Array.isArray(x["items"]) ? x["items"].flatMap((i) => { const r = i as Record<string, unknown> | null; return r && typeof r["key"] === "string" ? [{ key: r["key"], done_at: typeof r["done_at"] === "string" ? r["done_at"] : null, note: typeof r["note"] === "string" ? r["note"] : "" }] : []; }) : [];
  return { id: x["id"], leaving_on: typeof x["leaving_on"] === "string" ? x["leaving_on"] : "", status, items, version: typeof x["version"] === "number" ? x["version"] : 1 };
}
