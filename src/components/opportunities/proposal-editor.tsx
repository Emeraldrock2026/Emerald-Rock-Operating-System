import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, ExternalLink, FileText } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { BRANDING_BUCKET } from "@/lib/branding";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, isDateOnly, todayIn } from "@/lib/domain/dates";
import { isOpenStage, type Opportunity } from "@/lib/domain/opportunities";
import { buildSnapshot, checkForm, DEFAULT_VALID_DAYS, finaliseProblems, formatPence, KIND_LABEL, prefill, proposalFileName, proposalTotals, revisionCode, sameDocument, TEXT_LIMITS, toForm,
  totalLabel, validUntil, VAT_LABEL, vatPercent, vatStatement, type FormErrors, type ProposalContent, type ProposalForm, type ProposalKind, type VatMode } from "@/lib/domain/proposals";
import { withSchedule } from "@/lib/domain/proposal-default";
import { buildProposalPdf, sha256OfBytes, type ProposalBrand } from "@/lib/proposal-pdf";
import { checkFinalisable, finaliseProposal, revisionDownloadUrl, saveProposalDraft, type ProposalDraft, type ProposalRevision } from "@/lib/proposals-data";
import { AreaField, CHECK_FORM, SelectField, StageBadge } from "./parts";
import { ScheduleEditor } from "@/components/commission/schedule-editor";
import { agreementBlock } from "@/lib/domain/commission";
import { WorkflowSummary } from "@/components/commission/workflow";
import { agreementQuery, onboardingSnapshotQuery } from "@/lib/commission-data";
import { prefillFromOnboarding, type CommissionContent, type MasterSettings } from "@/lib/domain/commission-schedule";
import { planAppendixQuery, removeAppendix, planKey, type PlanAppendix } from "@/lib/plan-data";
import { appendixSnapshot, appendProgrammePdf } from "@/lib/plan-proposal";

const CARD = "rounded-lg border border-border bg-card p-4 sm:p-5";
const H2 = "font-display text-lg font-bold text-foreground";
const newKey = () => crypto.randomUUID();

interface Props {
  tenantId: string; opportunity: Opportunity; clientName: string; contactName: string; author: { name: string; role: string };
  people: { user_id: string | null; full_name: string }[]; standard: boolean; master: MasterSettings; onboardingId: string | null; draft: ProposalDraft | null; revisions: ProposalRevision[];
  tenant: { businessName: string; colour: string; logoPath: string | null; logoDarkPath: string | null; timezone: string };
}
interface Preview { url: string; pages: number; fileName: string }

/** Loads the business logo for the document. An SVG can't be placed in a PDF, so the business name is used instead. */
export async function loadBrand(t: Pick<Props["tenant"], "colour" | "logoPath" | "logoDarkPath">): Promise<ProposalBrand> {
  for (const [path, onDark] of [[t.logoDarkPath, true], [t.logoPath, false]] as const) {
    if (!path || !/\.(png|jpe?g)$/i.test(path)) continue;
    const dl = await supabase.storage.from(BRANDING_BUCKET).download(path);
    if (dl.data) return { colour: t.colour, logo: { bytes: await dl.data.arrayBuffer(), mime: /\.png$/i.test(path) ? "image/png" : "image/jpeg", onDark } };
  }
  return { colour: t.colour, logo: null };
}

export function ProposalEditor({ tenantId, opportunity: o, clientName, contactName, author, people, standard, master, onboardingId, draft, revisions, tenant }: Props) {
  const queryClient = useQueryClient();
  const today = todayIn(tenant.timezone);
  const appendix = useQuery(planAppendixQuery(tenantId, o.id));
  const detach = useMutation({ mutationFn:()=>removeAppendix(tenantId,o.id),onSuccess:()=>{void queryClient.invalidateQueries({queryKey:planKey(tenantId)});toast.success("Programme appendix removed. Issued copies are unchanged.");},onError:e=>toast.error(friendlyError(e)) });
  const open = isOpenStage(o.stage);
  // Every proposal uses the fee schedule. A new draft starts with it; a draft written before it is converted here and only changes in storage when saved.
  const scheduled = (d: ProposalDraft | null) => withSchedule(d?.content ?? prefill(o, { attention: contactName, authorName: author.name, authorRole: author.role, today }), master, o, d === null);
  const formOf = (d: ProposalDraft | null) => toForm(scheduled(d).content, newKey);
  const legacy = draft !== null && !draft.content.commission;
  const converted = useMemo(() => (legacy ? scheduled(draft).notes : []), [draft?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const initial = useMemo(() => formOf(draft), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState<ProposalForm>(initial);
  // What this form was started from. A newer saved draft never replaces typed text by itself: see `behind`.
  const [base, setBase] = useState<{ version: number | null; form: ProposalForm }>({ version: draft?.version ?? null, form: initial });
  const [errors, setErrors] = useState<FormErrors>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [finalising, setFinalising] = useState(false);
  const dirty = base.version === null || legacy || JSON.stringify(form) !== JSON.stringify(base.form);
  const serverVersion = draft?.version ?? null;
  // Someone else saved a newer draft than the one this form started from. This person's own save moves `base` on instead.
  const behind = (serverVersion ?? 0) > (base.version ?? 0);
  const loadLatest = () => { const f = formOf(draft); setForm(f); setBase({ version: serverVersion, form: f }); setErrors({}); };
  // Take a newer saved draft only when nothing is typed. Otherwise keep the text and say so.
  useEffect(() => { if (behind && !dirty) loadLatest(); }, [serverVersion, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = draft !== null && !dirty && draft.version === base.version ? draft : null;
  const set = <K extends keyof ProposalForm>(k: K) => (v: ProposalForm[K]) => setForm((p) => ({ ...p, [k]: v }));

  // This business's agreement text and the onboarding form linked to the commission. Editing the proposal never changes them or the master settings.
  const agreement = useQuery(agreementQuery(tenantId));
  const onboarding = useQuery(onboardingSnapshotQuery(tenantId, onboardingId));
  const setCommission = (commission: CommissionContent | null) => setForm((p) => ({ ...p, commission }));
  const fillFromOnboarding = () => {
    const f = prefillFromOnboarding(onboarding.data);
    setForm((p) => { if (!p.commission) return p; const m = p.commission; const client = { ...m.client };
      for (const k of Object.keys(client) as (keyof typeof client)[]) if (f[k] && !client[k]) client[k] = f[k]!;
      return { ...p, attention: p.attention || f.attention || "", client_address: p.client_address || f.registered_address || "", scope: p.scope || f.scope || "", commission: { ...m, client, services: m.services.length ? m.services : f.services ?? [],
        contract: { ...m.contract, form: m.contract.form || f.contract_form || "", options: m.contract.options || f.contract_options || "" } } }; });
    toast.success("Filled from the onboarding form. Check each box before saving.");
  };
  // New drafts fill only empty boxes from the approved form. Typed text and saved drafts are never overwritten.
  const filled = useRef(false);
  useEffect(() => { if (!draft && onboarding.data && !filled.current) { filled.current = true; const f = prefillFromOnboarding(onboarding.data);
    setForm((p) => { if (!p.commission) return p; const m = p.commission, client = { ...m.client };
      for (const k of Object.keys(client) as (keyof typeof client)[]) if (f[k] && !client[k]) client[k] = f[k]!;
      return { ...p, client_address: p.client_address || f.registered_address || "", scope: p.scope || f.scope || "", attention: p.attention || f.attention || "",
        commission: { ...m, client, services: m.services.length ? m.services : f.services ?? [], contract: { ...m.contract, form: m.contract.form || f.contract_form || "", options: m.contract.options || f.contract_options || "" } } };
    }); } }, [onboarding.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const addExclusions = (lines: string[]) => setForm((p) => { const have = new Set(p.exclusions.split("\n").map((x) => x.trim())); const extra = lines.filter((l) => !have.has(l));
    return extra.length ? { ...p, exclusions: [p.exclusions.trim(), ...extra].filter(Boolean).join("\n") } : p; });

  const checked = checkForm(form);
  const live: ProposalContent | null = checked.ok ? checked.value : null;
  const totals = live ? proposalTotals(live) : null;
  const nextCode = revisionCode((revisions[0]?.revision_no ?? 0) + 1);
  const snapshotOf = (content: ProposalContent) => ({ ...buildSnapshot({ reference: o.reference, revision: nextCode, clientName, consultancy: tenant.businessName, content }), ...(appendix.data ? {plan_appendix:appendixSnapshot(appendix.data)} : {}) });
  const block = agreementBlock(saved?.content.commission?.agreement, agreement.data ?? null);
  const problems = saved ? [...finaliseProblems(saved.content, { standard, reference: o.reference, open }), ...(block ? [block.text] : []), ...(saved.content.commission?.agreement && (agreement.isPending || agreement.error) ? ["The agreement status could not be checked yet. No final copy can be made until it is checked."] : [])] : [];
  const unchanged = !!saved && !!revisions[0]?.snapshot && sameDocument(revisions[0].snapshot, snapshotOf(saved.content));
  const until = isDateOnly(form.issue_date) && /^\d{1,3}$/.test(form.valid_days) && Number(form.valid_days) >= 1 && Number(form.valid_days) <= 365 ? validUntil({ issue_date: form.issue_date, valid_days: Number(form.valid_days) }) : null;
  const who = (userId: string | null) => people.find((p) => p.user_id && p.user_id === userId)?.full_name ?? "Recorded user";

  const validate = (): ProposalContent => {
    const r = checkForm(form);
    if (!r.ok) {
      setErrors(r.errors);
      toast.error("Check the highlighted boxes."); throw new Error(CHECK_FORM);
    }
    setErrors({});
    return r.value;
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const fail = (e: unknown) => { if (!(e instanceof Error && e.message === CHECK_FORM)) toast.error(friendlyError(e)); };

  const save = useMutation({
    mutationFn: async () => { const submitted = form; return { submitted, version: await saveProposalDraft(tenantId, o.id, validate(), base.version) }; },
    // Only what was sent counts as saved, so anything typed while the save was running stays as an unsaved change.
    onSuccess: ({ submitted, version }) => { setBase({ version, form: submitted }); toast.success("Draft saved. Nothing has been sent."); void refresh(); },
    onError: (e) => { fail(e); if (!(e instanceof Error && e.message === CHECK_FORM)) void refresh(); },
  });
  const makePreview = useMutation({
    mutationFn: async (): Promise<Preview> => {
      const snapshot = snapshotOf(validate());
      const pdf = await buildProposalPdf(snapshot, { draft: true, brand: await loadBrand(tenant) });
      if (appendix.isPending || appendix.error) throw new Error("The programme appendix could not be checked. Try again before making a PDF.");
      const combined = appendix.data ? await appendProgrammePdf(pdf.bytes,appendix.data) : pdf;
      return { url: URL.createObjectURL(new Blob([combined.bytes as BlobPart], { type: "application/pdf" })), pages: combined.pages, fileName: proposalFileName(snapshot, true) };
    },
    onSuccess: setPreview,
    onError: fail,
  });
  const closePreview = () => { if (preview) { const url = preview.url; setTimeout(() => URL.revokeObjectURL(url), 30_000); } setPreview(null); };
  const download = useMutation({
    mutationFn: async (r: ProposalRevision) => revisionDownloadUrl(r.storage_path, r.snapshot ? proposalFileName(r.snapshot, false) : `Proposal-Rev-${r.revision_code}.pdf`),
    onSuccess: (url) => { window.location.assign(url); },
    onError: fail,
  });

  return (
    <div className="space-y-6">
      <WorkflowSummary target={{ opportunityId: o.id }} />
      <section className={CARD} aria-label="Opportunity">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 className={`${H2} break-words`}>{o.title}</h2>
            <p className="break-words text-sm text-muted-foreground">{clientName}{contactName ? ` · ${contactName}` : ""}</p>
          </div>
          <span className="text-xs text-muted-foreground">Commercial outcome: {o.stage.replace(/_/g, " ")}</span>
        </div>
        <p className="mt-3 text-sm text-foreground">
          Reference: {o.reference ? <span className="font-mono font-semibold">{o.reference}</span> : standard ? <span className="font-medium">none reserved yet</span> : <span className="text-muted-foreground">not used at proposal stage in this business</span>}
          {" · "}Next final copy: <span className="font-semibold">Rev {nextCode}</span>
        </p>
        {standard && !o.reference ? (
          <p className="mt-3 rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
            This opportunity has no project number, so only a draft preview marked "not for issue" can be made. Reserve the number on the opportunity first; this page never issues one.
          </p>
        ) : null}
        {!open ? <p className="mt-3 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="status">This opportunity is closed. Its final copies stay available, but the proposal can't be changed.</p> : null}
        {behind && dirty ? (
          <div className="mt-3 rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="alert">
            <p>This draft was saved by someone else while you were editing. Your text is still here, but it can't be saved over theirs. Copy anything you want to keep, then load the latest draft.</p>
            <Button type="button" size="sm" variant="outline" className="mt-2" onClick={loadLatest}>Load The Latest Draft</Button>
          </div>
        ) : null}
        {draft === null && open ? <p className="mt-3 text-sm text-muted-foreground">Started from the enquiry: title, contact and expected dates, with the fee schedule and this business's current commercial terms. Its internal scope note, estimated hours, win probability and next action are never copied, and no hours or rate are assumed. Nothing is saved until you save the draft.</p> : null}
      </section>

      {converted.length ? (
        <section className={CARD} aria-label="Converted draft" role="status">
          <h2 className={H2}>Converted To The Fee Schedule</h2>
          <p className="mt-1 text-sm text-muted-foreground">Every proposal now uses one fee schedule with the two-hour set-up charged once. The stored draft is unchanged until you save. Final copies already made are never changed.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground">{converted.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <fieldset disabled={!open} className="m-0 min-w-0 space-y-6 border-0 p-0">
          <section className={CARD} aria-label="Document">
            <h2 className={H2}>Document</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <SelectField id="prop-kind" label="Type" value={form.kind} onChange={(v) => set("kind")(v as ProposalKind)}>
                {(Object.keys(KIND_LABEL) as ProposalKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </SelectField>
              <TextField id="prop-title" label="Title" value={form.title} onChange={set("title")} maxLength={TEXT_LIMITS.title} error={errors["title"]} />
              <TextField id="prop-issue" label="Date Of Issue" type="date" value={form.issue_date} onChange={set("issue_date")} error={errors["issue_date"]} />
              <TextField id="prop-valid" label="Valid For (Calendar Days)" value={form.valid_days} onChange={set("valid_days")} maxLength={3} error={errors["valid_days"]}
                hint={until ? `Valid until ${formatDateGB(until)}. The usual period is ${DEFAULT_VALID_DAYS} days.` : `The usual period is ${DEFAULT_VALID_DAYS} days.`} />
              <TextField id="prop-author" label="From (Author)" value={form.author_name} onChange={set("author_name")} maxLength={TEXT_LIMITS.author_name} error={errors["author_name"]} />
              <TextField id="prop-role" label="Author's Role (Optional)" value={form.author_role} onChange={set("author_role")} maxLength={TEXT_LIMITS.author_role} error={errors["author_role"]} />
            </div>
          </section>

          <section className={CARD} aria-label="Client">
            <h2 className={H2}>Client</h2>
            <p className="mt-1 break-words text-sm text-muted-foreground">Prepared for <span className="font-medium text-foreground">{clientName}</span>, as named on the opportunity.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <TextField id="prop-attention" label="For The Attention Of (Optional)" value={form.attention} onChange={set("attention")} maxLength={TEXT_LIMITS.attention} error={errors["attention"]} />
              <AreaField id="prop-address" label="Client Address (Optional)" value={form.client_address} onChange={set("client_address")} maxLength={TEXT_LIMITS.client_address} error={errors["client_address"]} rows={3} />
            </div>
          </section>

          <section className={CARD} aria-label="Fees">
            <h2 className={H2}>Schedule 1 – services, dates and fee</h2>
            <p className="mt-1 text-sm text-muted-foreground">The dates, each stage's scope and deliverable, and the fee are entered once here and printed together. Amounts are in pounds and pence, excluding VAT.</p>
            <div className="mt-3"><AreaField id="prop-scope" label="Project Summary (Optional)" value={form.scope} onChange={set("scope")} maxLength={TEXT_LIMITS.scope} error={errors["scope"]} rows={3} /></div>
            <div className="mt-3" role="region" aria-label="Fee schedule">
              {form.commission ? <ScheduleEditor value={form.commission} onChange={setCommission} master={master} agreement={agreement.data ?? null} reference={o.reference} clientName={clientName} disabled={!open}
                canPrefill={!!onboarding.data} onPrefill={fillFromOnboarding} onExclusions={addExclusions} /> : <p role="alert" className="text-sm text-destructive">{errors["commission"] ?? "The fee schedule is missing. Reload the page."}</p>}
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <SelectField id="prop-vat" label="VAT Treatment" value={form.vat} onChange={(v) => set("vat")(v as VatMode)} hint="Printed on the document in full, so it is never left to be assumed.">
                {(Object.keys(VAT_LABEL) as VatMode[]).map((k) => <option key={k} value={k}>{VAT_LABEL[k]}</option>)}
              </SelectField>
              {form.vat === "add_20" ? <TextField id="prop-vat-rate" label="VAT Rate (%)" value={form.vat_rate} onChange={set("vat_rate")} inputMode="decimal" maxLength={6} error={errors["vat_rate"]} hint="20% unless a different rate applies to this client." /> : null}
              {form.vat === "none" ? <TextField id="prop-vat-note" label="Why No VAT Is Charged" value={form.vat_note} onChange={set("vat_note")} maxLength={TEXT_LIMITS.vat_note} error={errors["vat_note"]} /> : null}
            </div>
            <dl className="mt-4 space-y-1 rounded-md border border-border bg-muted/50 p-3 text-sm" aria-label="Totals">
              {totals && live ? (
                <>
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal Excluding VAT</dt><dd className="font-mono text-foreground">{formatPence(totals.subtotal)}</dd></div>
                  {totals.vat !== null ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">VAT At {vatPercent(live)}%</dt><dd className="font-mono text-foreground">{formatPence(totals.vat)}</dd></div> : null}
                  <div className="flex justify-between gap-3 border-t border-border pt-1 font-semibold"><dt className="text-foreground">{totalLabel(live.vat)}</dt><dd className="font-mono text-foreground">{formatPence(totals.total)}</dd></div>
                  <p className="pt-1 text-xs text-muted-foreground">{vatStatement(live)}</p>
                </>
              ) : <p className="text-muted-foreground">Totals appear once every amount is a plain number.</p>}
            </dl>
          </section>

          <section className={CARD} aria-label="Lists">
            <h2 className={H2}>Assumptions And Exclusions</h2>
            <p className="mt-1 text-sm text-muted-foreground">Printed for the client. Put one item on each line.</p>
            <div className="mt-3 space-y-4">
              <AreaField id="prop-assumptions" label="Assumptions" value={form.assumptions} onChange={set("assumptions")} maxLength={TEXT_LIMITS.assumptions} error={errors["assumptions"]} rows={4} />
              <AreaField id="prop-exclusions" label="Exclusions" value={form.exclusions} onChange={set("exclusions")} maxLength={TEXT_LIMITS.exclusions} error={errors["exclusions"]} rows={4} />
              {form.deliverables.trim() ? <AreaField id="prop-deliverables" label="Additional deliverables (from an earlier draft; each stage already has its own)" value={form.deliverables} onChange={set("deliverables")} maxLength={TEXT_LIMITS.deliverables} error={errors["deliverables"]} rows={3} /> : null}
              {form.programme.trim() ? <AreaField id="prop-programme" label="Programme note (from an earlier draft; the dates are in Schedule 1)" value={form.programme} onChange={set("programme")} maxLength={TEXT_LIMITS.programme} error={errors["programme"]} rows={2} /> : null}
            </div>
          </section>

          <section className={CARD} aria-label="Terms">
            <h2 className={H2}>Terms</h2>
            <p className="mt-1 text-sm text-muted-foreground">Optional extra terms. The commercial terms, validity period and any consultancy agreement chosen in the schedule are printed automatically.</p>
            <div className="mt-3"><AreaField id="prop-terms" label="Terms (Optional)" value={form.terms} onChange={set("terms")} maxLength={TEXT_LIMITS.terms} error={errors["terms"]} rows={8} /></div>
          </section>
        </fieldset>

        <div className="space-y-6 lg:sticky lg:top-6">
          <section className={CARD} aria-label="Draft and final copy">
            <h2 className={H2}>Draft</h2>
            <p className="mt-1 text-sm text-muted-foreground" role="status">
              {behind && dirty ? "Changed by someone else. Load the latest draft to carry on." : draft === null ? "Not saved yet." : dirty ? "You have changes that aren't saved." : `Saved ${formatTimestamp(draft.updated_at, tenant.timezone)}.`}
            </p>
            <div className="mt-3 grid gap-2">
              <Button onClick={() => save.mutate()} disabled={!open || !dirty || behind || save.isPending}>{save.isPending ? "Saving…" : "Save Draft"}</Button>
              <Button variant="outline" onClick={() => makePreview.mutate()} disabled={makePreview.isPending}><FileText className="size-4" aria-hidden />{makePreview.isPending ? "Building Preview…" : "Preview Draft PDF"}</Button>
            </div>
            <h3 className="mt-5 font-display text-base font-bold text-foreground">Final Copy</h3>
            {block ? <p className="mt-2 text-sm font-medium text-destructive" role="alert">Blocked: {block.kind === "unconfirmed" ? "agreement numbering is unconfirmed" : "agreement text needs review"}. <Link to="/t/$tenantId/settings/commission" params={{ tenantId }} className="underline">Director resolution in Commission settings</Link></p> : null}
            {!saved ? <p className="mt-1 text-sm text-muted-foreground">Save the draft to see whether it can be made final.</p>
              : problems.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground" aria-label="Before this can be final">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
              ) : unchanged ? <p className="mt-1 text-sm text-muted-foreground">Nothing has changed since Rev {revisions[0]?.revision_code}, so there is nothing new to finalise.</p>
                : <p className="mt-1 text-sm text-muted-foreground">Ready. A final copy is stored as Rev {nextCode} and can never be changed. It is not sent to anyone.</p>}
            <Button className="mt-3 w-full" variant="outline" disabled={!open || !saved || problems.length > 0 || unchanged || appendix.isPending || !!appendix.error} onClick={() => setFinalising(true)}>Finalise As Rev {nextCode}</Button>
          </section>

          <section className={CARD} aria-label="Programme Appendix">
            <h2 className={H2}>Programme Appendix</h2>
            {appendix.isPending?<p className="mt-2 text-sm text-muted-foreground">Checking the programme attachment…</p>:appendix.error?<p role="alert" className="mt-2 text-sm text-destructive">The attachment could not be checked. Try again before finalising.</p>:appendix.data?<><p className="mt-2 text-sm">{appendix.data.programme_title} · Rev {appendix.data.programme_revision} · {appendix.data.pages} {appendix.data.page_size} landscape pages</p><p className="mt-1 text-xs text-muted-foreground">These actual programme pages are added to the draft preview and the next final copy. An issued copy keeps its own appendix forever.</p><div className="mt-3 flex flex-wrap gap-2"><Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/plan/$programmeId" params={{tenantId,programmeId:appendix.data.programme_id}}>Open Programme</Link></Button><Button size="sm" variant="ghost" disabled={detach.isPending} onClick={()=>detach.mutate()}>Remove Appendix</Button></div></>:<><p className="mt-2 text-sm text-muted-foreground">No programme attached. Create one in Plan, then attach its PDF when ready.</p><Button asChild size="sm" variant="outline" className="mt-3"><Link to="/t/$tenantId/plan" params={{tenantId}} search={{proposal:o.id}}>Create Programme</Link></Button></>}
          </section>

          <section className={CARD} aria-label="Final copies">
            <h2 className={H2}>Final Copies</h2>
            {revisions.length ? (
              <ul className="mt-3 divide-y divide-border">
                {revisions.map((r) => (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-foreground">Rev {r.revision_code}{r.snapshot ? ` · ${formatPence(r.snapshot.totals.total)}` : ""}</p>
                      {r.reference ? <p className="break-all font-mono text-xs text-foreground">{r.reference}</p> : null}
                      <p className="break-words text-xs text-muted-foreground">{formatTimestamp(r.finalised_at, tenant.timezone)} · {who(r.finalised_by)}</p>
                    </div>
                    <Button size="sm" variant="outline" className="shrink-0" disabled={download.isPending} onClick={() => download.mutate(r)} aria-label={`Download Rev ${r.revision_code}`}><Download className="size-4" aria-hidden />PDF</Button>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-muted-foreground">None yet. Final copies are kept here as Rev A, Rev B and so on.</p>}
            {revisions.length ? <p className="mt-3 text-sm text-muted-foreground">To approve the newest copy internally, record its issue and keep the signed copy, use <Link to="/t/$tenantId/signing" params={{ tenantId }} search={{ for: o.id }} className="font-medium text-foreground underline">Approval and signing</Link>.</p> : null}
          </section>
        </div>
      </div>

      {preview ? (
        <Dialog open onOpenChange={(v) => { if (!v) closePreview(); }}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>Draft Preview</DialogTitle>
              <DialogDescription>{preview.pages} A4 {preview.pages === 1 ? "page" : "pages"}, marked "Draft – not for issue" on every page. It includes changes you haven't saved. Only a final copy is clean.</DialogDescription>
            </DialogHeader>
            <div className="flex justify-start"><StatusBadge tone="paused">Draft only · not for issue</StatusBadge></div>
            <iframe title="Draft PDF preview" src={preview.url} className="hidden h-[62dvh] w-full rounded-md border border-border sm:block" />
            <p className="text-sm text-muted-foreground sm:hidden">On a phone, open the draft in a new tab or download it to read every page.</p>
            <DialogFooter className="gap-2">
              <Button asChild variant="outline"><a href={preview.url} target="_blank" rel="noopener"><ExternalLink className="size-4" aria-hidden />Open In A New Tab</a></Button>
              <Button asChild><a href={preview.url} download={preview.fileName}><Download className="size-4" aria-hidden />Download Draft PDF</a></Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      {finalising && saved ? <FinaliseDialog tenantId={tenantId} opportunityId={o.id} draft={saved} snapshot={snapshotOf(saved.content)} appendix={appendix.data??null} tenant={tenant} onClose={() => setFinalising(false)} onDone={() => { setFinalising(false); void refresh(); }} /> : null}
    </div>
  );
}

function FinaliseDialog({ tenantId, opportunityId, draft, snapshot, appendix, tenant, onClose, onDone }: {
  tenantId: string; opportunityId: string; draft: ProposalDraft; snapshot: ReturnType<typeof buildSnapshot>; appendix: PlanAppendix|null; tenant: Props["tenant"]; onClose: () => void; onDone: () => void;
}) {
  const requestId = useRef(crypto.randomUUID());
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const run = useMutation({
    mutationFn: async () => {
      if (!confirmed) { setError("Tick to confirm you have checked the preview."); throw new Error(CHECK_FORM); }
      setError(undefined);
      // Refuse before any final PDF is generated or stored, including a draft changed by someone else or an unconfirmed/newer agreement version.
      await checkFinalisable(tenantId, opportunityId, draft.version);
      const pdf = await buildProposalPdf(snapshot, { draft: false, brand: await loadBrand(tenant) });
      const combined = appendix ? await appendProgrammePdf(pdf.bytes,appendix) : pdf;
      return finaliseProposal(tenantId, opportunityId, { version: draft.version, snapshot, pdf: combined.bytes, sha256: await sha256OfBytes(combined.bytes), requestId: requestId.current });
    },
    onSuccess: (code) => { toast.success(`Rev ${code} stored. It has not been sent to anyone.`); onDone(); },
    onError: (e) => { if (!(e instanceof Error && e.message === CHECK_FORM)) { toast.error(friendlyError(e)); if (alive.current) onDone(); } },
  });
  return (
    <FormDialog title={`Finalise As Rev ${snapshot.revision}`} description="This stores a clean PDF of the saved draft as a final copy. A final copy can never be changed or deleted; a later change becomes the next revision. Nothing is sent, signed or issued to the client."
      submit={`Store Rev ${snapshot.revision}`} pending={run.isPending} onClose={onClose} onSubmit={() => run.mutate()}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Reference</dt><dd className="break-all font-mono text-foreground">{snapshot.reference ?? "None (not used at proposal stage in this business)"}</dd>
        <dt className="text-muted-foreground">Client</dt><dd className="break-words text-foreground">{snapshot.client_name}</dd>
        <dt className="text-muted-foreground">{totalLabel(snapshot.content.vat)}</dt><dd className="font-mono text-foreground">{formatPence(snapshot.totals.total)}</dd>
        <dt className="text-muted-foreground">Valid Until</dt><dd className="text-foreground">{formatDateGB(snapshot.valid_until)}</dd>
      </dl>
      <div className="space-y-1.5">
        <div className="flex items-start gap-2">
          <Checkbox id="final-confirm" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} aria-invalid={!!error} className="mt-0.5" />
          <Label htmlFor="final-confirm" className="font-normal leading-snug">I have checked the draft preview and want to keep this as Rev {snapshot.revision}.</Label>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </FormDialog>
  );
}
