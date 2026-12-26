import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { createHandover, handoversQuery, revokeHandover } from "@/lib/commission-data";
import { friendlyError } from "@/lib/db-errors";
import { formatTimestamp } from "@/lib/domain/dates";

/** A human explicitly creates and shares this link. Only the saved handover selection is exposed; the link does not send an email or claim it was sent. */
export function HandoverPanel({ tenantId, projectId, saved, dirty }: { tenantId: string; projectId: string; saved: number; dirty: boolean }) {
  const q = useQuery(handoversQuery(tenantId, projectId, true)), qc = useQueryClient();
  const [making, setMaking] = useState(false), [name, setName] = useState(""), [days, setDays] = useState("14"), [ask, setAsk] = useState(true), [confirmed, setConfirmed] = useState(false);
  const [link, setLink] = useState<{ token: string; expiresAt: string } | null>(null), [problem, setProblem] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const create = useMutation({ mutationFn: () => createHandover(tenantId, projectId, { name: name.trim(), days: Number(days), askFeedback: ask }), onSuccess: (l) => { setLink(l); setMaking(false); void refresh(); }, onError: (e) => setProblem(friendlyError(e)) });
  const revoke = useMutation({ mutationFn: (v: { id: string; reason: string }) => revokeHandover(tenantId, v.id, v.reason), onSuccess: () => { toast.success("Handover link withdrawn."); setLink(null); void refresh(); }, onError: (e) => toast.error(friendlyError(e)) });
  const url = link ? `${window.location.origin}/handover/${link.token}` : "";
  return <section className="rounded-lg border bg-card p-4" aria-label="Client handover link">
    <h3 className="font-display text-base font-bold">Client Handover And Feedback</h3>
    <p className="mt-1 text-sm text-muted-foreground">Make a private link to only the file versions ticked above and saved in the close-out. Share it yourself; nothing is sent. A new link cancels any earlier link.</p>
    <Button size="sm" className="mt-3" disabled={!saved || dirty} onClick={() => { setMaking(true); setProblem(""); }}>Create Client Handover Link</Button>
    {dirty ? <p className="mt-1 text-xs text-muted-foreground">Save the close-out selection before making the link.</p> : !saved ? <p className="mt-1 text-xs text-muted-foreground">Select the handover files and save the close-out first.</p> : null}
    {link ? <div className="mt-3 space-y-2 rounded-md border p-3" role="group" aria-label="Share handover link">
      <p className="text-sm">Copy this link now. It is only shown once and expires {formatTimestamp(link.expiresAt, "Europe/London")}. It has not been sent.</p>
      <Input aria-label="Client handover link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(url); toast.success("Link copied. Nothing sent."); } catch { toast.error("Select the link and copy it yourself."); } }}>Copy Handover Link</Button>
      <Button asChild variant="outline" size="sm"><a href={url} target="_blank" rel="noopener noreferrer">Preview Client Handover</a></Button>
    </div> : null}
    {q.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(q.error)}</p> : null}
    <ul className="mt-3 space-y-2 text-sm" aria-label="Handover links">{(q.data ?? []).map((h) => <li key={h.id} className="rounded-md border p-3">
      <p className="font-medium">{h.recipient_name} · {h.status === "revoked" ? "Withdrawn" : new Date(h.expires_at).getTime() < Date.now() ? "Expired" : "Link available"}</p>
      <p className="text-muted-foreground">{h.files.length} selected versions · expires {formatTimestamp(h.expires_at, "Europe/London")} · {h.opened_at ? "Opened" : "Not opened"} · {h.downloads} downloads</p>
      {h.feedback ? <p className="mt-1 whitespace-pre-wrap">Feedback from {h.feedback.name}{h.feedback.rating ? ` · ${h.feedback.rating}/5` : ""}: {h.feedback.comments}<span className="block">Testimonial consent: {h.feedback.testimonial === "yes" ? "Client consented" : h.feedback.testimonial === "no" ? "Declined" : "Not given"}. {h.feedback.testimonial_text}</span></p> : h.ask_feedback ? <p className="text-muted-foreground">Feedback form available · no response yet.</p> : null}
      {h.status === "open" ? <Button size="sm" variant="outline" disabled={revoke.isPending} onClick={() => { const reason = window.prompt("Why withdraw this handover link?"); if (reason?.trim()) revoke.mutate({ id: h.id, reason: reason.trim() }); }}>Revoke Handover Link</Button> : <p className="text-muted-foreground">{h.revoke_reason}</p>}
    </li>)}</ul>
    {making ? <FormDialog title="Create Client Handover Link" description="Only the saved file versions selected for handover are shared. Nothing is sent. Anyone with this link may read those files until it expires or you revoke it." submit="Create Link" pending={create.isPending} onClose={() => setMaking(false)} onSubmit={() => {
      if (!confirmed || name.trim().length < 2 || !/^\d{1,2}$/.test(days) || Number(days) < 1 || Number(days) > 30) { setProblem("Enter who it is for, 1 to 30 days and confirm the selection."); return; } create.mutate();
    }}><TextField id="ho-recipient" label="Who is this for?" value={name} onChange={setName} maxLength={120} /><TextField id="ho-days" label="Link Valid For (Days)" value={days} onChange={setDays} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} />Include a feedback form and ask for testimonial consent</label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I have checked that these exact file versions are suitable to share with the client.</label>
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}</FormDialog> : null}
  </section>;
}
