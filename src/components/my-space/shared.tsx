import { useMutation, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { friendlyError, StaleRecordError } from "@/lib/db-errors";

/** Who is looking at whose space. isSelf and isAdmin only shape the screen; the database decides what is allowed. */
export interface Viewer {
  tenantId: string;
  today: string;
  employee: { id: string; full_name: string; job_title: string; email: string | null; active: boolean; user_id: string | null };
  isSelf: boolean;
  isAdmin: boolean;
}

export const CARD = "rounded-lg border border-border bg-card p-5 shadow-card";
export const H3 = "text-sm font-semibold text-foreground";
export const HINT = "text-xs text-muted-foreground";

export function Load<T>({ q, what, children }: { q: UseQueryResult<T>; what: string; children: (data: T) => ReactNode }) {
  if (q.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
        <span>{what} didn't load. Nothing has been changed.</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
      </div>
    );
  }
  if (q.data === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return <>{children(q.data)}</>;
}

export function Field({ id, label, hint, children, className }: { id: string; label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 space-y-1.5 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className={HINT}>{hint}</p> : null}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">{children}</p>;

/** Throws when a write was refused or the record changed underneath (no row came back). */
export function checked(res: { data: unknown[] | null; error: unknown }) {
  if (res.error) throw res.error;
  if (!res.data?.length) throw new StaleRecordError();
}
export function sent(res: { error: unknown }) { if (res.error) throw res.error; }

/** A write to this person's space: plain message on success or refusal, then everything for this person is re-read. */
export function useSpaceWrite<A = void>(v: Viewer, fn: (arg: A) => Promise<unknown>, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { toast.success(done); after?.(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["tenant", v.tenantId, "space", v.employee.id] });
      // Approving or cancelling leave changes who is available in the plan.
      void qc.invalidateQueries({ queryKey: ["tenant", v.tenantId, "calendar"] });
      void qc.invalidateQueries({ queryKey: ["tenant", v.tenantId, "leave-native"] });
      void qc.invalidateQueries({ queryKey: ["tenant", v.tenantId, "approvals"] });
      void qc.invalidateQueries({ queryKey: ["tenant", v.tenantId, "leave-reports"] });
    },
  });
}

export const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
export const dateOrNull = (f: FormData, name: string) => text(f, name) || null;
