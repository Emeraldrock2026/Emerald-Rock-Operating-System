import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Download, FileText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { ACK_LABEL, ackState, kindLabel, myDocumentActions, stampGB, type AckState, type MyHrDocument } from "@/lib/domain/hr-documents";
import type { SpaceSection } from "@/lib/domain/my-space";
import { acknowledgeHrDocument, myHrDocumentsQuery } from "@/lib/hr-documents-data";
import { downloadEmployeeDocument } from "@/lib/my-space-data";
import { CARD, Empty, HINT, Load, useSpaceWrite, type Viewer } from "./shared";

export const ACK_TONE: Record<AckState, string> = {
  acknowledged: "bg-success-surface text-foreground",
  overdue: "bg-destructive/10 text-destructive",
  pending: "bg-warning-surface text-warning-foreground",
  superseded: "bg-muted text-muted-foreground",
};
export const AckBadge = ({ state }: { state: AckState }) => <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${ACK_TONE[state]}`}>{ACK_LABEL[state]}</span>;

export async function openIssuedPdf(d: { bucket: string; path: string | null; file_name: string }) {
  if (!d.path) { toast.error("This document's file has been withdrawn, so it can't be opened."); return; }
  try { await downloadEmployeeDocument(d.path, d.file_name, d.bucket); } catch (e) { toast.error(friendlyError(e)); }
}

/** On the My Space summary: only shown when something issued to the person still needs acknowledging. */
export function DocumentActionsCard({ v, onSelect }: { v: Viewer; onSelect: (s: SpaceSection) => void }) {
  const q = useQuery(myHrDocumentsQuery(v.tenantId, v.employee.id));
  const actions = q.data ? myDocumentActions(q.data, v.today) : [];
  if (actions.length === 0) return null;
  const late = actions.filter((a) => a.state === "overdue").length;
  return (
    <section aria-label="Documents to acknowledge" className={`${CARD} grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-primary/60`}>
      <div className="min-w-0">
        <h3 className="font-display text-lg font-bold text-foreground">{actions.length} {actions.length === 1 ? "Document" : "Documents"} To Acknowledge{late ? ` · ${late} Overdue` : ""}</h3>
        <p className="truncate text-sm text-muted-foreground">{actions.map((a) => `${a.item.title} (${a.item.version_label})`).join(", ")}</p>
      </div>
      <Button type="button" onClick={() => onSelect("documents")}><FileText className="size-4" aria-hidden /> Open Documents</Button>
    </section>
  );
}

/** Documents issued to this person. Only the person can acknowledge, for the exact version shown, and only by their own action. */
export function IssuedDocumentsSection({ v }: { v: Viewer }) {
  const q = useQuery(myHrDocumentsQuery(v.tenantId, v.employee.id));
  const [ticked, setTicked] = useState<string | null>(null);
  const ack = useSpaceWrite(v, async (d: MyHrDocument) => acknowledgeHrDocument(v.tenantId, d.assignment_id, d.version_id), "Acknowledgement recorded.", () => setTicked(null));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Policies, handbooks and contracts issued to {v.isSelf ? "you" : v.employee.full_name}. {v.isSelf ? "Open each one, then acknowledge that you have received that version." : `Only ${v.employee.full_name} can acknowledge them; nobody can do it on their behalf.`} An acknowledgement records receipt of one exact version. It is not a signature, and a new version needs acknowledging again.
      </p>
      <Load q={q} what="Documents">{(items) => {
        if (items.length === 0) return <Empty>No documents have been issued{v.isSelf ? " to you" : ""} yet.</Empty>;
        const actions = new Set(myDocumentActions(items, v.today).map((a) => a.item.assignment_id));
        const ordered = [...items].sort((a, b) => Number(actions.has(b.assignment_id)) - Number(actions.has(a.assignment_id)));
        return (
          <ul aria-label="Issued documents" className="space-y-3">
            {ordered.map((d) => {
              const state = ackState(d, d.acknowledged_at, v.today);
              const can = v.isSelf && actions.has(d.assignment_id);
              const cb = `ack-${d.assignment_id}`;
              return (
                <li key={d.assignment_id} className={CARD}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-base font-semibold text-foreground">{d.title} <span className="font-normal text-muted-foreground">· {kindLabel(d.kind)} · version {d.version_label}</span></p>
                      <p className={HINT}>
                        Issued <span className="font-mono">{stampGB(d.issued_at)}</span>
                        {d.acknowledge_by ? <> · acknowledge by <span className="font-mono">{formatDateGB(d.acknowledge_by)}</span></> : null}
                        {d.review_on ? <> · expiry or review <span className="font-mono">{formatDateGB(d.review_on)}</span></> : null}
                      </p>
                      {d.acknowledged_at ? <p className="mt-1 inline-flex items-center gap-1 text-sm text-foreground"><CheckCircle2 className="size-4 text-primary" aria-hidden /> Acknowledged <span className="font-mono">{stampGB(d.acknowledged_at)}</span></p> : null}
                      {!d.latest && !d.acknowledged_at ? <p className="mt-1 text-sm text-muted-foreground">A newer version has replaced this one, so it no longer needs acknowledging.</p> : null}
                      {!d.path ? <p className="mt-1 text-sm text-destructive">This file has been withdrawn.</p> : null}
                    </div>
                    <AckBadge state={state} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button type="button" variant="outline" size="sm" disabled={!d.path} onClick={() => void openIssuedPdf(d)}><Download className="size-4" aria-hidden /> Open PDF</Button>
                    {can ? (
                      <>
                        <span className="flex min-w-0 items-start gap-2">
                          <Checkbox id={cb} className="mt-0.5" checked={ticked === d.assignment_id} onCheckedChange={(c) => setTicked(c === true ? d.assignment_id : null)} />
                          <Label htmlFor={cb} className="text-sm font-normal leading-snug">I have received {d.title}, version {d.version_label}</Label>
                        </span>
                        <Button type="button" size="sm" disabled={ticked !== d.assignment_id || ack.isPending} onClick={() => ack.mutate(d)}>{ack.isPending && ticked === d.assignment_id ? "Saving…" : "Acknowledge Receipt"}</Button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        );
      }}</Load>
    </div>
  );
}
