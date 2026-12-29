import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Lightbulb, RefreshCw } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatTimestamp, todayIn } from "@/lib/domain/dates";
import {
  comparePnl, gbpPence, MARGIN_BASIS, pct, pnlPeriod, pnlReading, pnlSummary, sectionValue,
  type PnlChoice, type PnlDriver, type PnlRead, type PnlOperatingSignals, type PnlPeriod, type PnlReport, type PnlSection,
} from "@/lib/domain/xero-pnl";
import { useTenant } from "@/lib/use-tenant";
import { OperatingSignalsPanel } from "./operating-signals";
import { xeroKey, xeroProblem } from "@/lib/xero-data";
import { acceptXeroPnlNotice, readXeroPnl, startXeroPnl, xeroPnlState } from "@/lib/xero-pnl.functions";
import { XERO_PNL_POLICY, XERO_PNL_SCOPE } from "@/lib/xero/pnl";
import { HEAD } from "./cash-parts";
import { CARD, EMPTY, H2 } from "./xero/parts";

/**
 * Xero's Profit & Loss for a chosen period, read only when the verified owner presses Refresh From Xero. The report
 * lives in this component's memory alone: it is never cached, stored or shared with another screen, person or
 * business, and leaving the page discards it. Every figure and sentence comes from domain/xero-pnl.ts; nothing here
 * is added from payroll, rates, timesheets, WIP, expenses or invoices held in the OS, and no AI model is called.
 */
type Shown = { tenantId: string; read: PnlRead; period: PnlPeriod };
const money = (p: number | null) => (p === null ? "Not in Xero's report" : gbpPence(p).replace("-", "−"));
const signed = (p: number) => `${p > 0 ? "+" : p < 0 ? "−" : ""}${gbpPence(Math.abs(p))}`;
const LINK = "font-semibold text-primary underline underline-offset-2";

export function ProfitAndLoss({ operatingSignals = null }: { operatingSignals?: PnlOperatingSignals }) {
  const { tenantId, ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const today = todayIn(timeZone);
  const state = useServerFn(xeroPnlState), accept = useServerFn(acceptXeroPnlNotice), start = useServerFn(startXeroPnl), read = useServerFn(readXeroPnl);
  const readiness = useQuery({ queryKey: [...xeroKey(tenantId), "pnl-state"], staleTime: 0, gcTime: 0, queryFn: () => state({ data: { tenantId } }) });
  const [mode, setMode] = useState<PnlChoice["mode"]>("month");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState<string>(today);
  const [compare, setCompare] = useState(true);
  const [shown, setShown] = useState<Shown | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  // Figures read for one business are never left on screen for another.
  useEffect(() => { setShown(null); setFocus(null); }, [tenantId]);

  const choice: PnlChoice = mode === "month" ? { mode, month } : mode === "fytd" ? { mode } : { mode, from, to };
  const planned = pnlPeriod(choice, today);
  const refresh = useMutation({
    mutationFn: () => read({ data: { tenantId, choice, compare } }),
    onSuccess: (r) => { if (r.ok) { setShown({ tenantId, read: r, period: r.period }); setFocus(null); } else toast.error(`${xeroProblem(r.code)} Nothing on screen was changed.`); },
    onError: () => toast.error(`${xeroProblem(null)} Nothing on screen was changed.`),
  });
  const accepting = useMutation({
    mutationFn: () => accept({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) toast.success("Your acceptance of the Profit & Loss notice was recorded."); else toast.error(xeroProblem(r.code)); void readiness.refetch(); },
    onError: () => toast.error(xeroProblem(null)),
  });
  const adding = useMutation({
    mutationFn: () => start({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) window.location.assign(r.url); else toast.error(`${xeroProblem(r.code)} The existing connection is unchanged.`); },
    onError: () => toast.error(`${xeroProblem(null)} The existing connection is unchanged.`),
  });

  if (readiness.isPending) return <p className={EMPTY} role="status">Checking what is in place…</p>;
  const r = readiness.data;
  if (!r || !r.ok) return <p className={EMPTY} role="alert">{xeroProblem(r && !r.ok ? r.code : null)}</p>;
  if (!r.owner) {
    return (
      <div className={EMPTY} role="note">
        <p className="font-semibold text-foreground">Profit & Loss Is For The Verified Owner Only</p>
        <p className="mt-1">Only the business's verified owner can see, refresh or manage anything from Xero. Nothing from Xero is shown to you here.</p>
      </div>
    );
  }
  const ready = r.ordinaryReleased && r.released && r.ordinaryNoticeAccepted && r.notice.accepted && r.connected && r.permissionGranted;
  const visible = shown && shown.tenantId === tenantId ? shown : null;
  const settings = <Link to="/t/$tenantId/settings/xero" params={{ tenantId }} className={LINK}>Settings &gt; Xero</Link>;
  const steps: { label: string; done: boolean; detail: ReactNode; action?: ReactNode }[] = [
    { label: "Xero Connection In Use", done: r.ordinaryReleased && r.ordinaryNoticeAccepted && r.connected,
      detail: r.connected && r.ordinaryReleased && r.ordinaryNoticeAccepted ? "The read-only connection for invoices and payments is connected. Profit & Loss never changes it."
        : <>The read-only Xero connection must be released, its notice accepted and your organisation connected first, in {settings}.</> },
    { label: "Profit & Loss Notice Accepted", done: r.notice.accepted,
      detail: r.notice.accepted ? `You accepted version ${r.notice.version}.`
        : r.notice.status !== "published" || !r.notice.publishedInDatabase ? `Version ${r.notice.version} is awaiting your review and has not been published, so it cannot be accepted yet and nothing can be read. Read it below.`
        : "Read the notice below. Acceptance is yours alone and is recorded with the time.",
      action: !r.notice.accepted && r.notice.status === "published" && r.notice.publishedInDatabase ? <Button size="sm" disabled={accepting.isPending} onClick={() => accepting.mutate()}>{accepting.isPending ? "Recording…" : "I Have Read And Accept This Notice"}</Button> : undefined },
    { label: "Profit & Loss Switched On", done: r.released, detail: r.released ? "Released for use at this address." : "Reading Profit & Loss has its own switch, separate from the connection. It is off until you decide to release it." },
    { label: "Permission Granted By Xero", done: r.permissionGranted,
      detail: r.permissionGranted ? `Xero has granted ${XERO_PNL_SCOPE}.`
        : `One extra read-only permission (${XERO_PNL_SCOPE}) is needed. You will be sent to Xero to approve it. If you cancel, or anything goes wrong, the existing connection, its copy of invoices and payments and the cash forecast stay exactly as they are.`,
      action: !r.permissionGranted && r.connected && r.ordinaryReleased && r.released && r.ordinaryNoticeAccepted && r.notice.accepted ? <Button size="sm" disabled={adding.isPending} onClick={() => adding.mutate()}>{adding.isPending ? "Opening Xero…" : "Add Profit & Loss Permission"}</Button> : undefined },
  ];

  return (
    <div className="space-y-6">
      {!ready ? (
        <section aria-label="Before Profit & Loss can be read" className={`${CARD} p-4`}>
          <h2 className={H2}>Before Anything Is Read</h2>
          <p className="mt-1 text-sm text-muted-foreground">Nothing has been asked of Xero for Profit & Loss. Each step below is yours to take; none happens on its own.</p>
          <ol className="mt-3 divide-y divide-border">
            {steps.map((s, i) => (
              <li key={s.label} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground"><span>{i + 1}. {s.label}</span><StatusBadge tone={s.done ? "ok" : "pending"}>{s.done ? "Done" : "Not yet"}</StatusBadge></p>
                  <p className="mt-1 text-sm text-muted-foreground">{s.detail}</p>
                </div>
                {s.action ? <div className="shrink-0">{s.action}</div> : null}
              </li>
            ))}
          </ol>
          <details className="mt-3 rounded-md border border-border p-3 text-sm">
            <summary className="cursor-pointer font-semibold text-foreground">Read The Profit & Loss Notice ({r.notice.status === "published" ? `version ${r.notice.version}` : "awaiting your review, not published"})</summary>
            <div className="mt-3 space-y-4">
              <h3 className="font-display text-base font-bold text-foreground">{XERO_PNL_POLICY.title}</h3>
              {XERO_PNL_POLICY.sections.map((s) => (
                <section key={s.heading}><h4 className="font-semibold text-foreground">{s.heading}</h4>{s.paragraphs.map((p) => <p key={p.slice(0, 40)} className="mt-2 text-muted-foreground">{p}</p>)}</section>
              ))}
            </div>
          </details>
        </section>
      ) : null}

      <section aria-label="Period" className={`${CARD} p-4`}>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period type">
          {([["month", "Month"], ["fytd", "Financial Year To Date"], ["range", "Date Range"]] as const).map(([k, label]) => (
            <Button key={k} size="sm" variant={mode === k ? "default" : "outline"} aria-pressed={mode === k} onClick={() => setMode(k)}>{label}</Button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {mode === "month" ? <div><Label htmlFor="pnl-month">Month</Label><Input id="pnl-month" type="month" value={month} max={today.slice(0, 7)} onChange={(e) => setMonth(e.target.value)} className="w-44" /></div> : null}
          {mode === "range" ? <>
            <div><Label htmlFor="pnl-from">From</Label><Input id="pnl-from" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="w-44" /></div>
            <div><Label htmlFor="pnl-to">To</Label><Input id="pnl-to" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="w-44" /></div>
          </> : null}
          <div className="flex items-center gap-2 pb-2"><Checkbox id="pnl-compare" checked={compare} onCheckedChange={(v) => setCompare(v === true)} /><Label htmlFor="pnl-compare">Compare With The Prior Period</Label></div>
          <Button size="sm" className="ml-auto" disabled={!ready || refresh.isPending || "error" in planned} onClick={() => refresh.mutate()}><RefreshCw className="size-4" aria-hidden />{refresh.isPending ? "Reading Xero…" : "Refresh From Xero"}</Button>
        </div>
        {"error" in planned ? <p role="alert" className="mt-3 text-sm text-warning-foreground">{planned.error}</p> : (
          <div className="mt-3 space-y-1 text-sm text-muted-foreground">
            <p><span className="font-medium text-foreground">{planned.label}</span>. ERC's financial year ends 31 January. Accrual basis, Xero's standard layout.</p>
            {compare ? <p>Compared with: {planned.prior.label}.</p> : null}
            {planned.partial ? <p className="text-warning-foreground">{planned.partial}</p> : null}
          </div>
        )}
      </section>

      {!visible ? <p className={EMPTY}>{ready ? "Nothing has been read from Xero in this visit. Choose a period and Refresh From Xero. Figures are not kept between visits." : "No Profit & Loss figures are available. Nothing is shown in their place."}</p>
        : <Report shown={visible} timeZone={timeZone} focus={focus} onFocus={setFocus} />}

      {ready && !operatingSignals && !("error" in planned) ? <OperatingSignalsPanel tenantId={tenantId} from={planned.from} to={planned.to} /> : (
      <section aria-label="Operating signals from projects" className={EMPTY}>
        <p className="font-semibold text-foreground">Operating Signals From Projects</p>
        {operatingSignals ? (
          <dl className="mt-2 grid gap-2 sm:grid-cols-3">{operatingSignals.signals.map((s) => <div key={s.label}><dt className="text-xs">{s.label}</dt><dd className="font-medium text-foreground">{s.value}</dd><dd className="text-xs">{s.basis}</dd></div>)}</dl>
        ) : <p className="mt-1">Not available until Profit &amp; Loss is switched on and a valid period is chosen. Nothing is shown in its place.</p>}
      </section>)}
    </div>
  );
}

function Report({ shown, timeZone, focus, onFocus }: { shown: Shown; timeZone: string; focus: string | null; onFocus: (key: string | null) => void }) {
  const { read, period } = shown;
  const s = useMemo(() => pnlSummary(read.current), [read]);
  const p = useMemo(() => (read.prior ? pnlSummary(read.prior) : null), [read]);
  const cmp = useMemo(() => (read.prior ? comparePnl(read.current, read.prior) : null), [read]);
  const reading = useMemo(() => pnlReading(read.current, cmp, period), [read, cmp, period]);
  const open = (key: string) => { onFocus(key); if (typeof document !== "undefined") document.getElementById(`pnl-${key}`)?.scrollIntoView({ block: "center" }); };
  const change = (now: number | null, before: number | null | undefined) => (now === null || before == null ? null : now - before);
  const loss = s.netProfit !== null && s.netProfit < 0;
  const cards: { label: string; value: string; note: string; delta: number | null; tone?: boolean }[] = [
    { label: loss ? "Net Loss (Xero)" : "Net Profit (Xero)", value: money(s.netProfit), note: s.netLabel ? `Xero's “${s.netLabel}” line` : "No net profit line in the report", delta: cmp?.netChange ?? null, tone: loss },
    { label: "Operating Revenue", value: money(s.revenue), note: "Xero's income section, excluding other income", delta: change(s.revenue, p?.revenue) },
    { label: "Gross Profit", value: money(s.grossProfit), note: s.grossProfit === null ? "Xero printed no gross profit line" : "As printed by Xero", delta: change(s.grossProfit, p?.grossProfit) },
    { label: "Expenses And Overheads", value: money(s.expenses), note: "Xero's expense sections", delta: change(s.expenses, p?.expenses) },
  ];
  return (
    <div className="space-y-6">
      <section aria-label="As at" className="text-sm text-muted-foreground">
        <p><span className="font-medium text-foreground">{period.label}</span> · Read from Xero {formatTimestamp(read.asOf, timeZone)}. These are Xero's figures as at that moment; entries made in Xero since are not included until you refresh.</p>
        {period.partial ? <p className="mt-1 text-warning-foreground">{period.partial}</p> : null}
        {read.priorProblem ? <p role="alert" className="mt-1 text-warning-foreground">The comparison period could not be read: {xeroProblem(read.priorProblem)} No comparison is shown rather than a guessed one.</p> : null}
      </section>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Profit and loss headline figures">
        {cards.map((c) => (
          <li key={c.label} className={`${CARD} min-w-0 p-4`}>
            <span className={`${HEAD} block`}>{c.label}</span>
            <span className={`mt-2 block break-words font-display text-2xl font-bold tabular-nums ${c.tone ? "text-warning-foreground" : "text-foreground"}`}>{c.value}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{c.note}</span>
            {c.delta !== null ? <span className="mt-1 block text-xs text-foreground">{signed(c.delta)} against the prior period</span> : null}
          </li>
        ))}
      </ul>

      <section aria-label="Net margin" className={`${CARD} p-4 text-sm`}>
        <p className={HEAD}>Net Margin</p>
        <p className="mt-1 font-display text-xl font-bold text-foreground">{s.margin === null ? "Not shown" : pct(s.margin)}{cmp?.marginPoints != null ? <span className="ml-2 text-sm font-normal text-muted-foreground">{cmp.marginPoints > 0 ? "+" : ""}{cmp.marginPoints.toFixed(1)} points against the prior period</span> : null}</p>
        <p className="mt-1 text-muted-foreground">{MARGIN_BASIS}.{s.margin === null ? " No percentage is given because operating revenue is nought, negative or missing for this period." : ""}</p>
      </section>

      <section aria-label="Check against Xero's net profit" className={`${CARD} p-4 text-sm`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={H2}>Check Against Xero's Net Profit</h2>
          {s.reconciled === "yes" ? <StatusBadge tone="ok">Lines agree with Xero</StatusBadge> : s.reconciled === "rounding" ? <StatusBadge tone="ok">Agrees within rounding</StatusBadge> : s.reconciled === "no" ? <StatusBadge tone="danger">Does not agree</StatusBadge> : <StatusBadge tone="paused">Could not be checked</StatusBadge>}
        </div>
        <p className="mt-1 text-muted-foreground">Each account line is counted once; Xero's own totals are never added again. The net profit shown is always Xero's.{s.computedNet !== null && s.netProfit !== null ? ` Lines add up to ${money(s.computedNet)}; Xero reports ${money(s.netProfit)}.` : ""}</p>
        {read.current.flags.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-warning-foreground">{read.current.flags.map((f, i) => <li key={`${f.code}-${i}`}>{f.detail}</li>)}</ul> : null}
      </section>

      <section aria-label="River's reading" className={`${CARD} p-4 text-sm`}>
        <h2 className={`${H2} flex items-center gap-2`}><Lightbulb className="size-5 text-primary" aria-hidden />River's Reading</h2>
        <p className="mt-1 text-xs text-muted-foreground">Worked out on this page by fixed rules from the figures above. No AI model is used, and nothing here is sent to River chat or kept.</p>
        <p className="mt-3 font-medium text-foreground">{reading.headline}</p>
        <ul className="mt-2 space-y-1.5">{reading.points.map((pt) => (
          <li key={pt.text} className="text-foreground">{pt.text}{pt.evidence[0] && read.current.sections.some((x) => x.lines.some((l) => l.key === pt.evidence[0])) ? <button type="button" className={`${LINK} ml-2`} onClick={() => open(pt.evidence[0] ?? "")}>Show The Line</button> : null}</li>
        ))}</ul>
        {reading.actions.length ? <><p className={`${HEAD} mt-4`}>Worth Doing</p><ul className="mt-1 list-disc space-y-1 pl-5 text-foreground">{reading.actions.map((a) => <li key={a}>{a}</li>)}</ul></> : null}
        {reading.cautions.length ? <><p className={`${HEAD} mt-4`}>Keep In Mind</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{reading.cautions.map((a) => <li key={a}>{a}</li>)}</ul></> : null}
      </section>

      {cmp ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Drivers title="Favourable Movements" empty="No account moved in profit's favour." rows={cmp.favourable} onOpen={open} />
          <Drivers title="Adverse Movements" empty="No account moved against profit." rows={cmp.adverse} onOpen={open} />
        </div>
      ) : null}

      <section aria-label="Evidence: Xero's report lines">
        <h2 className={H2}>Evidence: Xero's Report</h2>
        <p className="mt-1 text-sm text-muted-foreground">Every line as Xero returned it{read.prior ? `, beside ${period.prior.label.toLowerCase()}` : ""}. A dash means the line is not in that period's report; it is not a nought.</p>
        <div className="mt-3 space-y-4">
          {read.current.sections.map((sec) => <SectionTable key={sec.title} section={sec} prior={read.prior} focus={focus} />)}
          {read.current.markers.length ? (
            <ul className={`${CARD} divide-y divide-border text-sm`} aria-label="Xero's profit lines">
              {read.current.markers.map((m) => <li key={m.label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2 font-semibold"><span className="min-w-0 text-foreground">{m.label}<span className="ml-2 text-xs font-normal text-muted-foreground">Xero's own figure</span></span><span className="tabular-nums text-foreground">{money(m.pence)}</span></li>)}
            </ul>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Drivers({ title, empty, rows, onOpen }: { title: string; empty: string; rows: PnlDriver[]; onOpen: (key: string) => void }) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, 6);
  return (
    <section aria-label={title}>
      <h2 className={H2}>{title}</h2>
      {rows.length === 0 ? <p className={`${EMPTY} mt-3`}>{empty}</p> : (
        <ol className={`${CARD} mt-3 divide-y divide-border text-sm`}>
          {list.map((d) => (
            <li key={d.key}>
              <button type="button" onClick={() => onOpen(d.key)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2.5 text-left outline-hidden hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring" aria-label={`${d.name}: ${signed(d.effect ?? 0)} effect on profit. Show the line`}>
                <span className="min-w-0"><span className="block truncate text-foreground">{d.name}</span><span className="block text-xs text-muted-foreground">{d.section}{d.note === "new" ? " · not in the prior period" : d.note === "gone" ? " · not in this period" : ""}</span></span>
                <span className="tabular-nums text-foreground">{signed(d.effect ?? 0)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {rows.length > 6 ? <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll(!all)}>{all ? "Show Fewer" : `Show All ${rows.length}`}</Button> : null}
    </section>
  );
}

function SectionTable({ section, prior, focus }: { section: PnlSection; prior: PnlReport | null; focus: string | null }) {
  const before = new Map((prior?.sections ?? []).flatMap((s) => s.lines.map((l) => [l.key, l.pence] as const)));
  const priorSection = prior?.sections.find((s) => s.title === section.title) ?? null;
  const cell = "px-3 py-2 text-right tabular-nums";
  return (
    <div className={`${CARD} overflow-x-auto`}>
      <table className="w-full text-sm">
        <caption className="px-3 pt-3 text-left font-semibold text-foreground">{section.title}{section.kind === "unknown" ? <span className="ml-2 text-xs font-normal text-warning-foreground">Not placed as income or cost</span> : null}</caption>
        <thead><tr className="text-left text-xs text-muted-foreground"><th scope="col" className="px-3 py-2 font-medium">Account</th><th scope="col" className={`${cell} font-medium`}>This Period</th>{prior ? <><th scope="col" className={`${cell} font-medium`}>Prior Period</th><th scope="col" className={`${cell} font-medium`}>Change</th></> : null}</tr></thead>
        <tbody className="divide-y divide-border">
          {section.lines.map((l) => {
            const was = before.has(l.key) ? before.get(l.key) ?? null : undefined;
            return (
              <tr key={l.key} id={`pnl-${l.key}`} className={focus === l.key ? "bg-accent" : undefined} aria-current={focus === l.key ? "true" : undefined}>
                <th scope="row" className="px-3 py-2 text-left font-normal text-foreground">{l.name}</th>
                <td className={cell}>{l.pence === null ? "Missing" : money(l.pence)}</td>
                {prior ? <><td className={cell}>{was === undefined ? "–" : was === null ? "Missing" : money(was)}</td><td className={cell}>{l.pence === null || was == null ? "–" : signed(l.pence - was)}</td></> : null}
              </tr>
            );
          })}
          {section.lines.length === 0 ? <tr><td colSpan={prior ? 4 : 2} className="px-3 py-2 text-muted-foreground">Xero listed no accounts under this heading.</td></tr> : null}
        </tbody>
        <tfoot><tr className="border-t border-border font-semibold"><th scope="row" className="px-3 py-2 text-left text-foreground">{section.totalLabel ?? `Total ${section.title}`}<span className="ml-2 text-xs font-normal text-muted-foreground">{section.reportedTotal === null ? "Lines added up" : "Xero's total, not added again"}</span></th>
          <td className={cell}>{sectionValue(section) === null ? "Withheld" : money(sectionValue(section))}</td>
          {prior ? <><td className={cell}>{priorSection ? (sectionValue(priorSection) === null ? "Withheld" : money(sectionValue(priorSection))) : "–"}</td><td className={cell} /></> : null}</tr></tfoot>
      </table>
    </div>
  );
}
