import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { financeKey } from "@/lib/finance-data";

export const gbp = (n: number) => formatGBP(n).replace("-", "−");
export const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";
export const CHECK_FORM = "CHECK_FORM";

export function TextField({ id, label, value, onChange, error, hint, type = "text", inputMode, max, maxLength }: {
  id: string; label: string; value: string; onChange: (v: string) => void; error?: string | undefined; hint?: string;
  type?: "text" | "date"; inputMode?: "decimal"; max?: string; maxLength?: number;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error}
        {...(inputMode ? { inputMode } : {})} {...(max ? { max } : {})} {...(maxLength ? { maxLength } : {})} {...(error || hint ? { "aria-describedby": `${id}-hint` } : {})} />
      {error || hint ? <p id={`${id}-hint`} className={`text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error ?? hint}</p> : null}
    </div>
  );
}

/** Runs one cash action, says what happened, and re-reads every Finance figure so nothing stale stays on screen. */
export function useCashAction(tenantId: string, run: () => Promise<void>, done: string, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => { toast.success(done); onDone(); },
    onError: (e) => { if (!(e instanceof Error && e.message === CHECK_FORM)) toast.error(friendlyError(e)); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });
}

export function FormDialog({ title, description, submit, pending, destructive, onClose, onSubmit, children }: {
  title: string; description: string; submit: string; pending: boolean; destructive?: boolean; onClose: () => void; onSubmit: () => void; children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>{pending ? "Saving…" : submit}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
