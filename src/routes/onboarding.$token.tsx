import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CenteredPanel } from "@/components/app/centered-panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import {
  COMMERCIAL_FIELDS, CONTACT_ROLES, ENTITY_FIELDS, KIND_LABEL, ONBOARD_TOKEN, PO_OPTIONS, PROJECT_FIELDS, TERMS_OPTIONS, checkOnboarding, emptyContact, emptyOnboarding,
  type ContactRole, type FieldDef, type OnboardingContact, type OnboardingDraft,
} from "@/lib/domain/onboarding";
import { SECTORS, SERVICES } from "@/lib/domain/project-numbering";
import { openOnboarding, submitOnboarding, type OnboardingView, findCompany } from "@/lib/onboarding.functions";
import type { CompanyRecord } from "@/lib/companies-house.server";

/** The client's onboarding form for one link. No sign-in: the link itself is the key. It shows only what the inviter typed and sends answers to a holding area for review. */
export const Route = createFileRoute("/onboarding/$token")({
  head: () => ({
    meta: [
      { title: "Client Onboarding Form" },
      { name: "description", content: "Give a consultancy the company, contact, project and invoicing details it needs to set you up." },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
      { property: "og:title", content: "Client onboarding form" },
      { property: "og:description", content: "Give a consultancy the company, contact, project and invoicing details it needs to set you up." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OnboardingPage,
});

type Errors = Record<string, string>;
type SectionKey = "entity" | "project" | "commercial";

function OnboardingPage() {
  const { token } = Route.useParams();
  const open = useServerFn(openOnboarding);
  const valid = ONBOARD_TOKEN.test(token);
  const q = useQuery({ queryKey: ["client-onboarding", token], queryFn: () => open({ data: { token } }), enabled: valid, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false });
  const [done, setDone] = useState<"submitted" | "answered" | "unavailable" | null>(null);
  const v = q.data;
  if (done === "submitted") {
    return <CenteredPanel title="Thank you. Your form has been received."><p className="text-sm text-sidebar-foreground/85">It will be reviewed and you will be contacted if anything needs clarifying. This link has now been used and no longer works. You can close this page.</p></CenteredPanel>;
  }
  if (!valid || q.isError || v?.state === "unavailable" || done === "unavailable") {
    return <CenteredPanel title="This Link Isn't Available"><p className="text-sm text-sidebar-foreground/85">It may have expired, been withdrawn or been typed incorrectly. Ask the person who sent it for a new link.</p></CenteredPanel>;
  }
  if (v?.state === "answered" || done === "answered") {
    return <CenteredPanel title="This Form Has Already Been Submitted"><p className="text-sm text-sidebar-foreground/85">Each link works once. If something needs changing, contact the person who sent it.</p></CenteredPanel>;
  }
  if (!v) return <CenteredPanel title="Opening Your Form…"><p className="text-sm text-sidebar-foreground/85">One moment.</p></CenteredPanel>;
  return <OnboardingFormView token={token} view={v} onDone={setDone} />;
}

function Field({ id, label, hint, error, wide, children }: { id: string; label: string; hint?: string | undefined; error?: string | undefined; wide?: boolean | undefined; children: ReactNode }) {
  return (
    <div className={`grid content-start gap-1 ${wide ? "sm:col-span-2" : ""}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

function Defs({ section, defs, values, errors, set, skip = [] }: { section: SectionKey; defs: FieldDef[]; values: Record<string, unknown>; errors: Errors; set: (key: string, value: string) => void; skip?: string[] }) {
  return (
    <>
      {defs.filter((d) => !skip.includes(d.key)).map((d) => {
        const id = `ob-${section}-${d.key}`, err = errors[`${section}.${d.key}`], value = String(values[d.key] ?? "");
        const common = { id, value, "aria-invalid": err ? true : undefined, "aria-describedby": err ? `${id}-error` : undefined } as const;
        return (
          <Field key={d.key} id={id} label={d.label} hint={d.hint} error={err} wide={d.wide}>
            {d.type === "area" ? <Textarea {...common} rows={3} maxLength={2000} onChange={(e) => set(d.key, e.target.value)} />
              : <Input {...common} type={d.type === "date" ? "date" : "text"} maxLength={1000} onChange={(e) => set(d.key, e.target.value)} />}
          </Field>
        );
      })}
    </>
  );
}

function Card({ n, title, about, children }: { n: number; title: string; about?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`ob-s${n}`} className="rounded-xl border bg-card p-4 sm:p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Section {n}</p>
      <h2 id={`ob-s${n}`} className="font-display text-xl font-semibold text-foreground">{title}</h2>
      {about ? <p className="mt-1 text-sm text-muted-foreground">{about}</p> : null}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Tick({ id, checked, onChange, children, error }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode; error?: string | undefined }) {
  return (
    <div className="sm:col-span-2">
      <div className="flex items-start gap-2.5">
        <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} className="mt-0.5" aria-invalid={error ? true : undefined} />
        <Label htmlFor={id} className="text-sm font-normal leading-snug">{children}</Label>
      </div>
      {error ? <p role="alert" className="mt-1 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

/** Optional Companies House check. Nothing is filled in until the person confirms the company shown is theirs; typing the details by hand always works. */
function CompanyFinder({ token, number, onUse }: { token: string; number: string; onUse: (c: CompanyRecord) => void }) {
  const find = useServerFn(findCompany);
  const [found, setFound] = useState<CompanyRecord | null>(null);
  const [note, setNote] = useState("");
  const look = useMutation({
    mutationFn: () => find({ data: { token, number } }),
    onSuccess: (r) => { setFound(r.state === "found" ? r.company : null);
      setNote(r.state === "found" ? "" : r.state === "invalid" ? "That doesn't look like a company registration number. Check it, or type the details yourself." : r.state === "none" ? "Companies House has no company with that number. Check it, or type the details yourself."
        : "Companies House couldn't be checked just now. Please type the details yourself."); },
    onError: () => { setFound(null); setNote("Companies House couldn't be checked just now. Please type the details yourself."); },
  });
  return (
    <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="outline" disabled={!number.trim() || look.isPending} onClick={() => { setNote(""); look.mutate(); }}>{look.isPending ? "Checking…" : "Look Up At Companies House"}</Button>
        <span className="text-muted-foreground">Optional. Enter the registration number above first, or simply type the details yourself.</span>
      </div>
      {note ? <p role="status" className="mt-2 text-foreground">{note}</p> : null}
      {found ? (
        <div role="group" aria-label="Company found" className="mt-2 space-y-1.5">
          <p className="font-semibold text-foreground">{found.name} <span className="font-normal text-muted-foreground">· {found.number}{found.status ? ` · ${found.status}` : ""}</span></p>
          {found.address ? <p className="whitespace-pre-line text-foreground">{found.address}</p> : <p className="text-muted-foreground">No registered address was returned.</p>}
          <p className="text-muted-foreground">Is this the company to be invoiced? Using these details replaces the registered name{found.address ? " and registered address" : ""} above.</p>
          <div className="flex flex-wrap gap-2"><Button type="button" size="sm" onClick={() => { onUse(found); setFound(null); setNote("Details filled in from Companies House. Please check them."); }}>Use These Details</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { setFound(null); setNote("Nothing was changed."); }}>Not This Company</Button></div>
        </div>
      ) : null}
    </div>
  );
}

function OnboardingFormView({ token, view, onDone }: { token: string; view: OnboardingView; onDone: (r: "submitted" | "answered" | "unavailable") => void }) {
  const submit = useServerFn(submitOnboarding);
  const [form, setForm] = useState<OnboardingDraft>(() => (view.previous ? { ...view.previous, declaration: { ...view.previous.declaration, date: "", accurate: false, authorised: false, privacy: false } } : emptyOnboarding(view)));
  const [errors, setErrors] = useState<Errors>({});
  const [today, setToday] = useState("");
  useEffect(() => { setToday(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London" }).format(new Date())); }, []);
  const send = useMutation({
    mutationFn: (value: unknown) => submit({ data: { token, form: value } }),
    onSuccess: (r) => { if (r.result === "check") setErrors(r.errors); else onDone(r.result); },
  });
  const set = (s: SectionKey | "declaration") => (key: string, value: unknown) => { setForm((f) => ({ ...f, [s]: { ...f[s], [key]: value } })); setErrors((e) => { const { [`${s}.${key}`]: _gone, ...rest } = e; return rest; }); };
  const setContact = (i: number, patch: Partial<OnboardingContact>) => { setForm((f) => ({ ...f, contacts: f.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)) })); setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith(`contacts.${i}.`) && k !== "contacts"))); };
  const toggleRole = (i: number, role: ContactRole, on: boolean) => { const c = form.contacts[i]; if (c) setContact(i, { roles: on ? [...c.roles, role] : c.roles.filter((r) => r !== role) }); };
  const update = view.kind === "update";
  const count = Object.keys(errors).length;
  const go = () => {
    const r = checkOnboarding(view.kind, form);
    if (!r.ok) { setErrors(r.errors); requestAnimationFrame(() => document.getElementById("ob-problems")?.focus()); return; }
    setErrors({}); send.mutate(r.value);
  };
  const p = form.project, c = form.commercial, d = form.declaration;
  const expires = view.expiresAt.slice(0, 10);

  return (
    <main className="min-h-screen bg-background pb-16">
      <div className="h-1.5 w-full bg-primary" style={view.colour ? { backgroundColor: view.colour } : undefined} />
      <div className="mx-auto max-w-3xl space-y-5 px-4 pt-8">
        <header className="space-y-1.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{view.business} · {KIND_LABEL[view.kind]}</p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-foreground">Client Onboarding Form</h1>
          <p className="text-[15px] text-muted-foreground">Hello {view.name}. Please tell us who we will be working for and invoicing, who we should deal with, and what you need. Fill in what you can; only a few answers are essential and each is marked when missing.
            {isDateOnly(expires) ? ` This link works once and expires on ${formatDateGB(expires)}.` : ""} Your answers are not saved until you press Submit.</p>
        </header>
        {view.correctionNote ? (
          <div role="note" className="rounded-xl border border-warning/40 bg-warning-surface p-4 text-sm text-warning-foreground">
            <p className="font-semibold">We need a correction before we can set you up</p>
            <p className="mt-1 whitespace-pre-wrap">{view.correctionNote}</p>
            <p className="mt-1">Your earlier answers are filled in below. Change what is needed, confirm the declaration again and submit.</p>
          </div>
        ) : null}
        <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); go(); }}>
          <Card n={1} title="Company To Be Invoiced" about="The legal entity our invoices will be addressed to.">
            <Defs section="entity" defs={ENTITY_FIELDS.slice(0, 6)} values={form.entity} errors={errors} set={set("entity")} />
            {view.companyLookup ? <CompanyFinder token={token} number={form.entity.company_number} onUse={(c) => { set("entity")("company_number", c.number); set("entity")("invoiced_name", c.name); if (c.address) set("entity")("registered_address", c.address); }} /> : null}
            <Tick id="ob-trading-same" checked={form.entity.trading_same} onChange={(v) => set("entity")("trading_same", v)}>The trading address is the same as the registered address</Tick>
            <Defs section="entity" defs={ENTITY_FIELDS.slice(6)} values={form.entity} errors={errors} set={set("entity")} skip={form.entity.trading_same ? ["trading_address"] : []} />
          </Card>

          <Card n={2} title="Contacts" about="Add each person we should deal with. One person can hold several roles: tick every role that applies rather than entering them twice.">
            {errors["contacts"] ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors["contacts"]}</p> : null}
            {form.contacts.map((k, i) => (
              <fieldset key={i} className="grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2 sm:p-4">
                <legend className="px-1 text-sm font-semibold text-foreground">Contact {i + 1}</legend>
                <Field id={`ob-c${i}-name`} label="Full Name" error={errors[`contacts.${i}.name`]}><Input id={`ob-c${i}-name`} autoComplete="off" maxLength={200} value={k.name} onChange={(e) => setContact(i, { name: e.target.value })} /></Field>
                <Field id={`ob-c${i}-role`} label="Job Title"><Input id={`ob-c${i}-role`} maxLength={120} value={k.role} onChange={(e) => setContact(i, { role: e.target.value })} /></Field>
                <Field id={`ob-c${i}-email`} label="Email" error={errors[`contacts.${i}.email`]}><Input id={`ob-c${i}-email`} type="email" inputMode="email" autoComplete="off" maxLength={254} value={k.email} onChange={(e) => setContact(i, { email: e.target.value })} /></Field>
                <Field id={`ob-c${i}-phone`} label="Phone"><Input id={`ob-c${i}-phone`} type="tel" inputMode="tel" maxLength={60} value={k.phone} onChange={(e) => setContact(i, { phone: e.target.value })} /></Field>
                <div className="sm:col-span-2">
                  <p className="text-sm font-medium text-foreground">This person is our</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {CONTACT_ROLES.map((r) => (
                      <div key={r.key} className="flex items-center gap-2.5">
                        <Checkbox id={`ob-c${i}-${r.key}`} checked={k.roles.includes(r.key)} onCheckedChange={(on) => toggleRole(i, r.key, on === true)} />
                        <Label htmlFor={`ob-c${i}-${r.key}`} className="text-sm font-normal">{r.label}</Label>
                      </div>
                    ))}
                  </div>
                </div>
                {form.contacts.length > 1 ? <div className="sm:col-span-2"><Button type="button" variant="outline" size="sm" onClick={() => { setForm((f) => ({ ...f, contacts: f.contacts.filter((_, j) => j !== i) })); setErrors({}); }}><Trash2 className="size-4" aria-hidden />Remove Contact {i + 1}</Button></div> : null}
              </fieldset>
            ))}
            {form.contacts.length < 12 ? <div className="sm:col-span-2"><Button type="button" variant="outline" onClick={() => setForm((f) => ({ ...f, contacts: [...f.contacts, emptyContact()] }))}><Plus className="size-4" aria-hidden />Add Another Contact</Button></div> : null}
          </Card>

          <Card n={3} title="Project" about={update ? "Only needed if these details are for a particular project." : "The work you would like us to carry out."}>
            <Defs section="project" defs={PROJECT_FIELDS.slice(0, 7)} values={p} errors={errors} set={set("project")} />
            <Field id="ob-project-sector" label="Sector" error={errors["project.sector"]}>
              <Select value={p.sector || "none"} onValueChange={(v) => set("project")("sector", v === "none" ? "" : v)}>
                <SelectTrigger id="ob-project-sector"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Not sure</SelectItem>{SECTORS.filter((s) => s.code !== "BUI").map((s) => <SelectItem key={s.code} value={s.code}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Defs section="project" defs={PROJECT_FIELDS.slice(7, 11)} values={p} errors={errors} set={set("project")} />
            {(["start", "finish"] as const).map((w) => (
              <div key={w} className="grid content-start gap-2">
                <Field id={`ob-project-${w}_date`} label={w === "start" ? "Expected Start Date" : "Expected Finish Date"} error={errors[`project.${w}_date`]}>
                  <Input id={`ob-project-${w}_date`} type="date" disabled={p[`${w}_tbc`]} value={p[`${w}_tbc`] ? "" : p[`${w}_date`]} onChange={(e) => set("project")(`${w}_date`, e.target.value)} />
                </Field>
                <div className="flex items-center gap-2.5"><Checkbox id={`ob-project-${w}_tbc`} checked={p[`${w}_tbc`]} onCheckedChange={(on) => set("project")(`${w}_tbc`, on === true)} /><Label htmlFor={`ob-project-${w}_tbc`} className="text-sm font-normal">To Be Confirmed</Label></div>
              </div>
            ))}
            <Defs section="project" defs={PROJECT_FIELDS.slice(11, 13)} values={p} errors={errors} set={set("project")} />
            <fieldset className="sm:col-span-2">
              <legend className="text-sm font-medium text-foreground">Services You Are Interested In</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {SERVICES.filter((s) => s.code !== "REM" && s.code !== "INT").map((s) => (
                  <div key={s.code} className="flex items-center gap-2.5">
                    <Checkbox id={`ob-svc-${s.code}`} checked={p.services.includes(s.code)} onCheckedChange={(on) => set("project")("services", on === true ? [...p.services, s.code] : p.services.filter((x) => x !== s.code))} />
                    <Label htmlFor={`ob-svc-${s.code}`} className="text-sm font-normal">{s.label}</Label>
                  </div>
                ))}
              </div>
            </fieldset>
            <Defs section="project" defs={PROJECT_FIELDS.slice(13)} values={p} errors={errors} set={set("project")} />
          </Card>

          <Card n={4} title="Purchase order, invoicing and terms" about="How you would like to be invoiced. A purchase order that has not been raised yet can follow later, before work starts.">
            <Field id="ob-commercial-po_required" label="Is a purchase order required?" error={errors["commercial.po_required"]}>
              <Select value={c.po_required || "unset"} onValueChange={(v) => set("commercial")("po_required", v === "unset" ? "" : v)}>
                <SelectTrigger id="ob-commercial-po_required"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="unset">Choose…</SelectItem>{PO_OPTIONS.map((o) => <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {c.po_required === "yes" ? <Field id="ob-commercial-po_number" label="Purchase Order Number" error={errors["commercial.po_number"]}><Input id="ob-commercial-po_number" maxLength={80} value={c.po_number} onChange={(e) => set("commercial")("po_number", e.target.value)} /></Field> : null}
            {c.po_required === "pending" ? <Field id="ob-commercial-po_due" label="When do you expect to raise it?" error={errors["commercial.po_due"]}><Input id="ob-commercial-po_due" type="date" value={c.po_due} onChange={(e) => set("commercial")("po_due", e.target.value)} /></Field> : null}
            {c.po_required === "yes" || c.po_required === "pending" ? <Tick id="ob-po-quote" checked={c.po_on_invoices} onChange={(v) => set("commercial")("po_on_invoices", v)}>The purchase order number must be quoted on every invoice</Tick> : null}
            <Field id="ob-commercial-payment_terms_days" label="Proposed payment terms (days from invoice date)" hint="Our standard is 14 days." error={errors["commercial.payment_terms_days"]}>
              <Input id="ob-commercial-payment_terms_days" type="number" inputMode="numeric" min={0} max={120} value={Number.isFinite(c.payment_terms_days) ? String(c.payment_terms_days) : ""}
                onChange={(e) => set("commercial")("payment_terms_days", e.target.value === "" ? Number.NaN : Number(e.target.value))} />
            </Field>
            <Defs section="commercial" defs={COMMERCIAL_FIELDS} values={c} errors={errors} set={set("commercial")} />
            <Field id="ob-commercial-terms" label="Terms And Conditions" error={errors["commercial.terms"]}>
              <Select value={c.terms || "unset"} onValueChange={(v) => set("commercial")("terms", v === "unset" ? "" : v)}>
                <SelectTrigger id="ob-commercial-terms"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="unset">Choose…</SelectItem>{TERMS_OPTIONS.map((o) => <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="ob-commercial-terms_note" label="Notes On Terms" wide error={errors["commercial.terms_note"]}><Textarea id="ob-commercial-terms_note" rows={2} maxLength={1000} value={c.terms_note} onChange={(e) => set("commercial")("terms_note", e.target.value)} /></Field>
          </Card>

          <Card n={5} title="Declaration">
            <Field id="ob-declaration-name" label="Your Name" error={errors["declaration.name"]}><Input id="ob-declaration-name" autoComplete="name" maxLength={120} value={d.name} onChange={(e) => set("declaration")("name", e.target.value)} /></Field>
            <Field id="ob-declaration-role" label="Your Role" error={errors["declaration.role"]}><Input id="ob-declaration-role" maxLength={120} value={d.role} onChange={(e) => set("declaration")("role", e.target.value)} /></Field>
            <p className="text-sm text-muted-foreground sm:col-span-2">Date: {today || "today"} (recorded when you submit).</p>
            <Tick id="ob-dec-accurate" checked={d.accurate} onChange={(v) => set("declaration")("accurate", v)} error={errors["declaration.accurate"]}>The information on this form is accurate to the best of my knowledge.</Tick>
            <Tick id="ob-dec-authorised" checked={d.authorised} onChange={(v) => set("declaration")("authorised", v)} error={errors["declaration.authorised"]}>I am authorised to provide it on behalf of the company named above.</Tick>
            <Tick id="ob-dec-privacy" checked={d.privacy} onChange={(v) => set("declaration")("privacy", v)} error={errors["declaration.privacy"]}>I understand that {view.business} will use these details, including the contact details of the people named, to set up and manage our account, projects and invoices.</Tick>
          </Card>

          {count ? <div id="ob-problems" tabIndex={-1} role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive outline-hidden">
            <p className="font-semibold">{errors["form"] ?? `${count} ${count === 1 ? "answer needs" : "answers need"} attention before you can submit. Each is marked above.`}</p>
          </div> : null}
          {send.isError ? <p role="alert" className="text-sm text-destructive">We couldn't send your form. Check your connection and try again; your answers are still here.</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" disabled={send.isPending}>{send.isPending ? "Submitting…" : "Submit Form"}</Button>
            <p className="text-xs text-muted-foreground">You can submit once. Nothing is created in our systems until we have reviewed it.</p>
          </div>
        </form>
      </div>
    </main>
  );
}
