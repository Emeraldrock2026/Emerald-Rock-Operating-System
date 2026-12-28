import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { ERC_LEAVE_POLICY, ERC_LEAVE_TENANT } from "@/lib/domain/erc-leave-policy";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { leaveDocsQuery, leaveRpc, type PolicyDoc } from "@/lib/leave-native-data";
import { downloadLeaveBlob, leavePolicyPdf } from "@/lib/leave-policy-pdf";

export function LeavePolicyDocument({ tenantId, admin }: { tenantId: string; admin: boolean }) {
  const q = useQuery(leaveDocsQuery(tenantId)); const qc = useQueryClient();
  const draft = q.data?.find((d) => d.status === "draft"); const current = q.data?.find((d) => d.status === "released"); const [edit, setEdit] = useState<{ title: string; body: string } | null>(null);
  const source = draft ?? current; const d = edit ?? { title: source?.title ?? (tenantId === ERC_LEAVE_TENANT ? "ERC Leave Policy" : "Leave Policy"), body: source?.body ?? (tenantId === ERC_LEAVE_TENANT ? ERC_LEAVE_POLICY : "") };
  const refresh = async () => { await qc.invalidateQueries({ queryKey: leaveDocsQuery(tenantId).queryKey }); };
  const save = useMutation({ mutationFn: () => leaveRpc("save_leave_policy_doc", { _tenant: tenantId, _title: d.title, _body: d.body, _version: draft?.version ?? 0 }), onSuccess: async () => { setEdit(null); await refresh(); toast.success("Leave policy draft saved. It is not released to staff."); }, onError: (e) => toast.error(friendlyError(e)) });
  const release = useMutation({ mutationFn: () => leaveRpc("release_leave_policy_doc", { _tenant: tenantId, _version: draft?.version }), onSuccess: async () => { await refresh(); toast.success("This version is now the current staff policy."); }, onError: (e) => toast.error(friendlyError(e)) });
  const upload = useMutation({ mutationFn: async (file: File) => {
    if (!draft) throw new Error("Save the draft before adding a PDF.");
    if (file.size <= 0 || file.size > 10 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".pdf") || new TextDecoder().decode(await file.slice(0,5).arrayBuffer()) !== "%PDF-") throw new Error("Choose a valid PDF, up to 10 MB.");
    const path = `${tenantId}/${crypto.randomUUID()}.pdf`;
    const r = await supabase.storage.from("leave-policies").upload(path, file, { contentType: "application/pdf", upsert: false }); if (r.error) throw r.error;
    try { await leaveRpc("set_leave_policy_pdf", { _tenant: tenantId, _path: path, _name: file.name.slice(0,200), _size: file.size, _version: draft.version }); }
    catch (e) { await supabase.storage.from("leave-policies").remove([path]); throw e; }
  }, onSuccess: async () => { await refresh(); toast.success("PDF attached to the draft. Staff still see only the released version."); }, onError: (e) => toast.error(friendlyError(e)) });
  const download = useMutation({ mutationFn: async (doc: PolicyDoc) => {
    if (doc.pdf_path) { const r = await supabase.storage.from("leave-policies").download(doc.pdf_path); if (r.error) throw r.error; downloadLeaveBlob(r.data, doc.pdf_name ?? "leave-policy.pdf"); }
    else downloadLeaveBlob(new Blob([new Uint8Array(await leavePolicyPdf(doc.title, doc.body, doc.version_no, doc.status))], { type: "application/pdf" }), `leave-policy-v${doc.version_no}.pdf`);
  }, onError: (e) => toast.error(friendlyError(e)) });
  return <section aria-label="Leave policy and documents" className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-4">
    <h3 className="font-display text-lg font-semibold">Leave Policy And Documents</h3><p className="text-sm text-muted-foreground">Wording and enforced settings are separate. Saving or uploading a draft does not release it, change an entitlement or publish the OS.</p>
    {q.error ? <div role="alert">The policy could not be read. <Button onClick={() => void q.refetch()}>Try Again</Button></div> : !q.data ? <p>Loading policy…</p> : <>
      {current ? <details><summary className="cursor-pointer font-medium">Current Staff Policy · Version {current.version_no} · {formatDateGB(current.released_at?.slice(0,10) ?? "")}</summary><p className="mt-3 whitespace-pre-wrap text-sm">{current.body || "The current policy is in the attached PDF."}</p><Button variant="outline" className="mt-3" disabled={download.isPending} onClick={() => download.mutate(current)}>Download Current Policy</Button></details> : <p className="text-sm">No policy has been released to staff yet.</p>}
      {admin ? <>
        <h4 className="font-semibold">{draft ? `Draft · Version ${draft.version_no} · Saved ${formatDateGB(draft.updated_at.slice(0,10))}` : "New Draft · Not Saved Or Released"}</h4>
        <form className="space-y-3" aria-label="Edit leave policy" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className="block text-sm">Policy Title<Input required maxLength={200} value={d.title} onChange={(e) => setEdit({ ...d, title: e.target.value })} /></label>
          <label className="block text-sm">Policy Wording<Textarea rows={14} maxLength={60000} value={d.body} onChange={(e) => setEdit({ ...d, body: e.target.value })} /></label>
          <p className="text-xs text-muted-foreground">{d.body.length.toLocaleString()} / 60,000 characters. Review the draft and settings, contractual exceptions and protected rights before release.</p>
          <div className="flex flex-wrap gap-2"><Button disabled={save.isPending || !d.title.trim()}>Save Policy Draft</Button>{draft ? <Button type="button" variant="outline" disabled={!!edit || release.isPending || (!draft.body.trim() && !draft.pdf_path)} onClick={() => window.confirm(`Release version ${draft.version_no} to all active staff in this business? This does not publish the OS. Review the wording and enforced settings first.`) && release.mutate()}>Release To Staff</Button> : null}</div>
        </form>
        <div className="space-y-2 border-t border-border pt-3"><p className="text-sm">{draft?.pdf_name ? `Draft PDF: ${draft.pdf_name}. Replacing it does not overwrite any earlier version.` : "Optional existing policy PDF. Save a draft first."}</p><label className="block text-sm">{draft?.pdf_path ? "Replace Policy PDF" : "Upload Policy PDF"}<Input type="file" accept="application/pdf,.pdf" disabled={!draft || upload.isPending || !!edit} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ""; }} /></label>{draft ? <Button variant="outline" disabled={download.isPending} onClick={() => download.mutate(draft)}>Download Draft Policy</Button> : null}</div>
        {q.data.some((x) => x.status === "superseded") ? <details><summary className="cursor-pointer">Earlier Policy Versions</summary>{q.data.filter((x) => x.status === "superseded").map((x) => <p key={x.id} className="mt-2">Version {x.version_no} · {x.title} <Button variant="outline" size="sm" onClick={() => download.mutate(x)}>Download Version {x.version_no}</Button></p>)}</details> : null}
      </> : null}
    </>}
  </section>;
}
