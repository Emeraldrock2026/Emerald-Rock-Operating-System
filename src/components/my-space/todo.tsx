import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ListTodo, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { PRIORITIES, PRIORITY_LABEL, TASK_FILTERS, TASK_FILTER_LABEL, checkTask, filterTasks, taskCounts, taskState, type Priority, type Task, type TaskFilter } from "@/lib/domain/tasks";
import { addTask, removeTask, taskProjectsQuery, tasksKey, tasksQuery, updateTask, type TaskInput } from "@/lib/people-p103-data";
import { cn } from "@/lib/utils";
import { CARD } from "./shared";

const CHIP = "inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold";
const NO_PROJECT = "none";

function useTaskWrite(tenantId: string, userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { run: () => Promise<void>; done?: string | undefined; after?: (() => void) | undefined }) => { await a.run(); return a; },
    onSuccess: (a) => { if (a.done) toast.success(a.done); a.after?.(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: tasksKey(tenantId, userId) }),
  });
}

/** The person's own to-do list. Only they can read it: not their manager, not an Owner/Admin. */
export function TodoSection({ tenantId, userId, today }: { tenantId: string; userId: string; today: string }) {
  const q = useQuery(tasksQuery(tenantId, userId));
  const write = useTaskWrite(tenantId, userId);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const problem = checkTask(title, "");
    if (problem) return setError(problem);
    write.mutate({ run: () => addTask(tenantId, { title, notes: "", due_on: due || null, priority: "normal", project_id: null }), after: () => { setTitle(""); setDue(""); } });
  };
  if (q.error) return <p role="alert" className="text-sm text-destructive">Your to-do list didn't load. Nothing has been changed.</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">Loading your to-do list…</p>;
  const { tasks, projects } = q.data;
  const counts = taskCounts(tasks, today);
  const rows = filterTasks(tasks, filter, today);

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-muted-foreground">Private to you. Nobody else can see this list, including your line manager and Owner/Admins.</p>
      <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10.5rem_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="min-w-0 space-y-1.5"><Label htmlFor="todo-new">New Task</Label><Input id="todo-new" value={title} maxLength={200} placeholder="What needs doing?" onChange={(e) => { setTitle(e.target.value); setError(null); }} /></div>
        <div className="space-y-1.5"><Label htmlFor="todo-due">Due (Optional)</Label><Input id="todo-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <Button type="submit" disabled={write.isPending}><Plus className="size-4" aria-hidden /> Add</Button>
        {error ? <p role="alert" className="text-sm text-destructive sm:col-span-3">{error}</p> : null}
      </form>
      <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1.5">
        {TASK_FILTERS.map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={cn("rounded-full border px-3 py-1 text-sm font-medium outline-hidden focus-visible:ring-2 focus-visible:ring-ring", filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-accent")}>
            {TASK_FILTER_LABEL[f]} <span className="ml-0.5 text-xs opacity-80">{counts[f]}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">{tasks.length === 0 ? "Nothing on your list yet." : `Nothing under ${TASK_FILTER_LABEL[filter]}.`}</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card" aria-label="Tasks">
          {rows.map((t) => editing === t.id
            ? <li key={t.id} className="p-3"><TaskEditor tenantId={tenantId} task={t} busy={write.isPending} onCancel={() => setEditing(null)}
                onSave={(patch) => write.mutate({ run: () => updateTask(t.id, patch), done: "Task saved.", after: () => setEditing(null) })} /></li>
            : <TaskRow key={t.id} tenantId={tenantId} task={t} today={today} project={t.project_id ? projects[t.project_id] ?? null : undefined} busy={write.isPending}
                onToggle={() => write.mutate({ run: () => updateTask(t.id, { done_at: t.done_at ? null : new Date().toISOString() }) })}
                onEdit={() => setEditing(t.id)}
                onRemove={() => window.confirm(`Remove "${t.title}"? This can't be undone.`) && write.mutate({ run: () => removeTask(t.id), done: "Task removed." })} />)}
        </ul>
      )}
    </div>
  );
}

/** project: undefined when the task has no link, null when the linked project is no longer open to this person. */
function TaskRow({ tenantId, task: t, today, project, busy, onToggle, onEdit, onRemove }: { tenantId: string; task: Task; today: string; project: { reference: string; name: string } | null | undefined; busy: boolean; onToggle: () => void; onEdit: () => void; onRemove: () => void }) {
  const s = taskState(t, today);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-3">
      <Checkbox className="mt-1" checked={!!t.done_at} disabled={busy} aria-label={t.done_at ? `Reopen ${t.title}` : `Mark ${t.title} done`} onCheckedChange={onToggle} />
      <div className="min-w-0">
        <p className={cn("break-words text-[15px] font-medium", t.done_at && "text-muted-foreground line-through")}>{t.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {s === "overdue" ? <span className={cn(CHIP, "bg-destructive/10 text-destructive")}>Overdue · {formatDateGB(t.due_on!)}</span>
            : s === "today" ? <span className={cn(CHIP, "bg-warning-surface text-warning-foreground")}>Today</span>
            : t.due_on ? <span>Due {formatDateGB(t.due_on)}</span> : null}
          {t.priority !== "normal" ? <span className={cn(CHIP, t.priority === "high" ? "bg-accent text-accent-foreground" : "bg-muted")}>{PRIORITY_LABEL[t.priority]} Priority</span> : null}
          {project ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: t.project_id! }} className="font-medium text-primary underline-offset-4 hover:underline">{project.reference ? `${project.reference} · ` : ""}{project.name}</Link>
            : project === null ? <span>Linked project no longer available to you</span> : null}
        </p>
        {t.notes ? <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{t.notes}</p> : null}
      </div>
      <div className="flex gap-1">
        <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${t.title}`} onClick={onEdit}><Pencil className="size-4" aria-hidden /></Button>
        <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={`Remove ${t.title}`} onClick={onRemove}><Trash2 className="size-4" aria-hidden /></Button>
      </div>
    </li>
  );
}

function TaskEditor({ tenantId, task, busy, onSave, onCancel }: { tenantId: string; task: Task; busy: boolean; onSave: (patch: TaskInput) => void; onCancel: () => void }) {
  const projects = useQuery(taskProjectsQuery(tenantId));
  const [f, setF] = useState({ title: task.title, notes: task.notes, due_on: task.due_on ?? "", priority: task.priority, project_id: task.project_id ?? "" });
  const [error, setError] = useState<string | null>(null);
  const known = (projects.data ?? []).some((p) => p.id === f.project_id);
  return (
    <form className="grid gap-3 sm:grid-cols-2" aria-label={`Edit ${task.title}`} onSubmit={(e) => { e.preventDefault(); const problem = checkTask(f.title, f.notes); if (problem) return setError(problem);
      onSave({ title: f.title.trim(), notes: f.notes, due_on: f.due_on || null, priority: f.priority, project_id: f.project_id || null }); }}>
      <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="te-title">Task</Label><Input id="te-title" value={f.title} maxLength={200} onChange={(e) => { setF({ ...f, title: e.target.value }); setError(null); }} /></div>
      <div className="space-y-1.5"><Label htmlFor="te-due">Due Date (Optional)</Label><Input id="te-due" type="date" value={f.due_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></div>
      <div className="space-y-1.5"><Label htmlFor="te-pri">Priority</Label>
        <Select value={f.priority} onValueChange={(v) => setF({ ...f, priority: v as Priority })}><SelectTrigger id="te-pri" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{PRIORITIES.map((p) => <SelectItem key={p} value={p}>{PRIORITY_LABEL[p]}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="te-proj">Project (Optional)</Label>
        <Select value={f.project_id || NO_PROJECT} onValueChange={(v) => setF({ ...f, project_id: v === NO_PROJECT ? "" : v })}><SelectTrigger id="te-proj" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_PROJECT}>No Project</SelectItem>
            {f.project_id && !known ? <SelectItem value={f.project_id}>Linked project no longer available to you</SelectItem> : null}
            {(projects.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.reference ? `${p.reference} · ` : ""}{p.name}</SelectItem>)}
          </SelectContent></Select>
        <p className="text-xs text-muted-foreground">Only projects you can open are listed.</p></div>
      <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="te-notes">Notes</Label><Textarea id="te-notes" rows={3} value={f.notes} maxLength={2000} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2"><Button type="submit" size="sm" disabled={busy}>{busy ? "Saving…" : "Save Task"}</Button><Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}

/** The small Today and Overdue shortcut on the My Space overview. */
export function TodoShortcut({ tenantId, userId, today, onOpen }: { tenantId: string; userId: string; today: string; onOpen: () => void }) {
  const q = useQuery(tasksQuery(tenantId, userId));
  const write = useTaskWrite(tenantId, userId);
  const tasks = q.data?.tasks ?? [];
  const counts = taskCounts(tasks, today);
  const top = [...filterTasks(tasks, "overdue", today), ...filterTasks(tasks, "today", today)].slice(0, 4);
  return (
    <section aria-labelledby="todo-short" className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="todo-short" className="flex items-center gap-2 font-display text-xl font-bold text-foreground"><ListTodo className="size-5 text-primary" aria-hidden /> To Do</h3>
        <button type="button" onClick={onOpen} className="inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">Open To Do List <ArrowRight className="size-4" aria-hidden /></button>
      </div>
      {q.error ? <p role="alert" className="mt-2 text-sm text-destructive">Your to-do list didn't load.</p> : !q.data ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">{counts.today} due today · <span className={counts.overdue ? "font-semibold text-destructive" : undefined}>{counts.overdue} overdue</span></p>
          {top.length ? <ul className="mt-2 space-y-1" aria-label="Due today and overdue">{top.map((t) => (
            <li key={t.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-sm">
              <Checkbox checked={false} disabled={write.isPending} aria-label={`Mark ${t.title} done`} onCheckedChange={() => write.mutate({ run: () => updateTask(t.id, { done_at: new Date().toISOString() }) })} />
              <span className="truncate">{t.title}</span>
              <span className={cn("text-xs", taskState(t, today) === "overdue" ? "text-destructive" : "text-muted-foreground")}>{taskState(t, today) === "overdue" ? formatDateGB(t.due_on!) : "Today"}</span>
            </li>))}</ul> : null}
        </>
      )}
    </section>
  );
}
