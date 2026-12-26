import { useQuery } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { DOCUMENT_BUCKET, documentPath, fileSizeLabel, pdfProblem, type DocumentKind } from "@/lib/domain/my-space";
import { documentsQuery, downloadEmployeeDocument } from "@/lib/my-space-data";
import { CARD, Empty, Field, H3, HINT, Load, sent, text, useSpaceWrite, type Viewer } from "./shared";

/** Payslips (by pay period) and employment contracts (by effective date). PDFs only; uploaded by Owner/Admins. */
export function DocumentsSection({ v, kind }: { v: Viewer; kind: DocumentKind }) {
  const q = useQuery(documentsQuery(v.tenantId, v.employee.id, kind));
  const fileRef = useRef<HTMLInputElement>(null);
  const noun = kind === "payslip" ? "payslip" : "contract";
  const upload = useSpaceWrite(v, async (a: { file: File; period_start: string | null; period_end: string | null; effective_on: string | null; title: string }) => {
    const head = new Uint8Array(await a.file.slice(0, 5).arrayBuffer());
    const problem = pdfProblem(a.file, head);
    if (problem) throw new Error(problem);
    const id = crypto.randomUUID();
    const up = await supabase.storage.from(DOCUMENT_BUCKET).upload(documentPath(v.tenantId, v.employee.id, kind, id), a.file, { contentType: "application/pdf", upsert: false });
    if (up.error) throw new Error("The file couldn't be uploaded. Check it is a PDF of 10 MB or less and that you are an Owner/Admin.");
    sent(await supabase.rpc("register_employee_document", {
      _tenant: v.tenantId, _employee: v.employee.id, _document: id, _kind: kind, _file_name: a.file.name,
      _period_start: a.period_start, _period_end: a.period_end, _effective_on: a.effective_on, _title: a.title,
    } as never));
  }, kind === "payslip" ? "Payslip added." : "Contract added.");
  const withdraw = useSpaceWrite(v, async (a: { id: string; reason: string }) =>
    sent(await supabase.rpc("void_employee_document", { _tenant: v.tenantId, _document: a.id, _reason: a.reason })), "Document withdrawn. The person can no longer open it.");
  const open = async (path: string, name: string) => {
    try { await downloadEmployeeDocument(path, name); } catch (e) { toast.error(friendlyError(e)); }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {kind === "payslip" ? "Payslips by pay period." : "Employment contracts by the date they take effect."} PDF files, uploaded by an Owner/Admin and visible only to {v.isSelf ? "you" : v.employee.full_name} and Owner/Admins. Files are never replaced; a correction is added as a new document.
        {kind === "payslip" ? " Emerald Rock OS stores payslips; it does not calculate pay." : ""}
      </p>
      {v.isAdmin ? (
        <form className={`${CARD} space-y-3`} aria-label={`Add ${noun}`} onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget); const file = fileRef.current?.files?.[0];
          const ps = text(f, "period_start"); const pe = text(f, "period_end"); const eff = text(f, "effective_on");
          if (!file) { toast.error("Choose a PDF file."); return; }
          if (kind === "payslip" ? !(isDateOnly(ps) && isDateOnly(pe) && pe >= ps) : !isDateOnly(eff)) { toast.error(kind === "payslip" ? "Enter the first and last day of the pay period." : "Enter the date the contract takes effect."); return; }
          const form = e.currentTarget;
          upload.mutate({ file, period_start: kind === "payslip" ? ps : null, period_end: kind === "payslip" ? pe : null, effective_on: kind === "contract" ? eff : null, title: text(f, "title") }, { onSuccess: () => form.reset() });
        }}>
          <h3 className={H3}>Add A {noun}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {kind === "payslip" ? <>
              <Field id="doc-ps" label="Pay Period Starts"><Input id="doc-ps" name="period_start" type="date" required /></Field>
              <Field id="doc-pe" label="Pay Period Ends"><Input id="doc-pe" name="period_end" type="date" required /></Field>
            </> : <Field id="doc-eff" label="Takes Effect On"><Input id="doc-eff" name="effective_on" type="date" required /></Field>}
            <Field id="doc-title" label="Description (Optional)"><Input id="doc-title" name="title" maxLength={200} /></Field>
            <Field id="doc-file" label="PDF File" hint="PDF only, up to 10 MB."><Input id="doc-file" ref={fileRef} type="file" accept="application/pdf,.pdf" required /></Field>
          </div>
          <Button type="submit" disabled={upload.isPending}><Upload className="size-4" aria-hidden /> {upload.isPending ? "Uploading…" : `Upload ${noun}`}</Button>
        </form>
      ) : null}
      <Load q={q} what={kind === "payslip" ? "Payslips" : "Contracts"}>{(rows) => rows.length === 0 ? <Empty>{kind === "payslip" ? "No payslips have been added yet." : "No contracts have been added yet."}</Empty> : (
        <ul className={`${CARD} divide-y divide-border py-1`}>
          {rows.map((d) => (
            <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  {d.kind === "payslip" ? <><span className="font-mono">{formatDateGB(d.period_start!)}</span> – <span className="font-mono">{formatDateGB(d.period_end!)}</span></> : <>From <span className="font-mono">{formatDateGB(d.effective_on!)}</span></>}
                  {d.title ? <span className="font-normal"> · {d.title}</span> : null}
                </p>
                <p className={`truncate ${HINT}`}>{d.file_name} · {fileSizeLabel(d.size_bytes)} · added {formatDateGB(d.uploaded_at.slice(0, 10))}</p>
                {d.voided_at ? <p className="text-xs font-medium text-destructive">Withdrawn{d.void_reason ? `: ${d.void_reason}` : ""}. Hidden from the person.</p> : null}
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-1">
                <Button type="button" variant="outline" size="sm" onClick={() => void open(d.storage_path, d.file_name)}><Download className="size-4" aria-hidden /> Download</Button>
                {v.isAdmin && !d.voided_at ? <Button type="button" variant="ghost" size="sm" disabled={withdraw.isPending} onClick={() => { const r = (window.prompt("Reason for withdrawing this document (required):") ?? "").trim(); if (r) withdraw.mutate({ id: d.id, reason: r }); }}>Withdraw</Button> : null}
              </div>
            </li>
          ))}
        </ul>
      )}</Load>
    </div>
  );
}
