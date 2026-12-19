import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB } from "@/lib/domain/dates";
import { dueState, isOpenStage, STAGE_LABEL, type KeyDate, type Stage } from "@/lib/domain/opportunities";

export const CHECK_FORM = "CHECK_FORM";
export const money = (n: number) => formatGBP(n);
export const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring";

/** Runs one business development action, says what happened and re-reads the business's lists so nothing stale stays on screen. */
export function useBdAction<T = void>(tenantId: string, run: () => Promise<T>, done: string, onDone: (result: T) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (r) => { toast.success(done); onDone(r); },
    onError: (e) => { if (!(e instanceof Error && e.message === CHECK_FORM)) toast.error(friendlyError(e)); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["tenant", tenantId] }),
  });
}

export function SelectField({ id, label, value, onChange, error, hint, children }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string | undefined; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={SELECT} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} {...(error || hint ? { "aria-describedby": `${id}-hint` } : {})}>{children}</select>
      {error || hint ? <p id={`${id}-hint`} className={`text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error ?? hint}</p> : null}
    </div>
  );
}

export function AreaField({ id, label, value, onChange, error, maxLength, rows = 3 }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string | undefined; maxLength: number; rows?: number }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={rows} value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} {...(error ? { "aria-describedby": `${id}-hint` } : {})} />
      {error ? <p id={`${id}-hint`} className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function StageBadge({ stage }: { stage: Stage }) {
  return <StatusBadge tone={stage === "won" ? "ok" : isOpenStage(stage) ? "pending" : "off"}>{STAGE_LABEL[stage]}</StatusBadge>;
}

/** A date someone must act on, in words as well as colour. */
export function DueBadge({ due, today }: { due: KeyDate; today: string }) {
  const state = dueState(due.date, today);
  const what = due.kind === "submission" ? "Tender" : "Action";
  if (state === "overdue") return <StatusBadge tone="paused">{`${what} overdue ${formatDateGB(due.date)}`}</StatusBadge>;
  return <StatusBadge tone="pending">{`${what} ${state === "week" ? "due" : "on"} ${formatDateGB(due.date)}`}</StatusBadge>;
}
