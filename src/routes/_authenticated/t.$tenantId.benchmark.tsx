import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { SELECT } from "@/components/opportunities/parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { benchmarksQuery } from "@/lib/commission-data";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { benchmarkRows, benchmarkTotals, filterBenchmarks } from "@/lib/domain/commission";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { SECTORS, SERVICES } from "@/lib/domain/project-numbering";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/benchmark")({
  validateSearch: (search: Record<string, unknown>): { sector?: string; service?: string; q?: string } => {
    const t = (k: string) => (typeof search[k] === "string" && (search[k] as string).length <= 80 ? (search[k] as string) : "");
    return { ...(t("sector") ? { sector: t("sector") } : {}), ...(t("service") ? { service: t("service") } : {}), ...(t("q") ? { q: t("q") } : {}) };
  },
  head: () => ({
    meta: [
      { title: "Commission benchmark — Emerald Rock OS" },
      { name: "description", content: "Estimated against actual hours and fee for archived commissions, for Owner/Admins with commercial access." },
      { property: "og:title", content: "Commission benchmark — Emerald Rock OS" },
      { property: "og:description", content: "Estimated against actual hours and fee for archived commissions, for Owner/Admins with commercial access." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (<RequireModule module="commercial"><Gate /></RequireModule>),
});

function Gate() {
  const { ctx } = useTenant();
  if (!canSeeOpportunities(ctx.access)) return <NotPermitted title="The benchmark is for Owner/Admins">It compares fees and hours across commissions, so it is only available to an Owner/Admin with commercial access.</NotPermitted>;
  return <Page />;
}

function Page() {
  const { tenantId } = useTenant();
  const f = Route.useSearch();
  const navigate = Route.useNavigate();
  const q = useQuery(benchmarksQuery(tenantId));
  const set = (patch: Partial<typeof f>) => void navigate({ to: ".", search: (prev) => { const next = { ...prev, ...patch }; return Object.fromEntries(Object.entries(next).filter(([, v]) => v)); }, replace: true });
  const rows = filterBenchmarks(q.data ?? [], f), totals = benchmarkTotals(rows);
  const hours = (n: number | null) => (n === null ? "Not recorded" : `${n} h`), money = (n: number | null) => (n === null ? "Not recorded" : formatGBP(n));
  const diff = (v: number | null, pct: number | null, isMoney: boolean) => (v === null ? "Not available" : `${v > 0 ? "+" : ""}${isMoney ? formatGBP(v) : `${v} h`}${pct !== null ? ` (${pct > 0 ? "+" : ""}${pct}%)` : ""}`);
  return (
    <div className="space-y-4">
      <PageHeader title="Commission benchmark" description="Archived commissions with the figures frozen when each was archived: estimated hours and fee (including approved variations) against approved hours worked and invoices issued." />
      <div className="grid gap-3 sm:grid-cols-3" role="search" aria-label="Benchmark filters">
        <div className="space-y-1"><Label htmlFor="bm-q">Search</Label><Input id="bm-q" value={f.q ?? ""} placeholder="Reference, project or client" onChange={(e) => set({ q: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="bm-sector">Sector</Label><select id="bm-sector" className={SELECT} value={f.sector ?? ""} onChange={(e) => set({ sector: e.target.value })}><option value="">All sectors</option>{SECTORS.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.label}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="bm-service">Work type</Label><select id="bm-service" className={SELECT} value={f.service ?? ""} onChange={(e) => set({ service: e.target.value })}><option value="">All work types</option>{SERVICES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.label}</option>)}</select></div>
      </div>
      {q.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p> : !q.data ? <p className="text-sm text-muted-foreground">Loading the benchmark…</p> : !q.data.length ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No commission has been archived yet. A commission appears here once its close-out is complete and it is moved to Archive &amp; benchmark.</p>
      ) : (
        <>
          <p className="text-sm text-foreground" role="status" aria-label="Benchmark totals">{rows.length} of {q.data.length} archived {q.data.length === 1 ? "commission" : "commissions"}.
            {totals.hours.counted ? ` Hours: ${totals.hours.actual} worked against ${totals.hours.estimated} estimated (${totals.hours.counted} with both figures).` : " No commission in view has both hours figures."}
            {totals.fee.counted ? ` Fee: ${formatGBP(totals.fee.actual)} invoiced against ${formatGBP(totals.fee.estimated)} estimated (${totals.fee.counted} with both figures).` : " No commission in view has both fee figures."}</p>
          <ul className="space-y-3" aria-label="Archived commissions">
            {rows.map((r) => { const [h, fee] = benchmarkRows(r.benchmark);
              return (
                <li key={r.project_id} className="rounded-lg border border-border bg-card p-4 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-mono text-xs text-foreground">{r.reference}</span>
                    <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: r.project_id }} search={{ tab: "workflow" }} className="font-medium text-foreground underline-offset-4 hover:underline">{r.name}</Link>
                    <span className="text-muted-foreground">{r.client || "Client not recorded"}{r.sector ? ` · ${r.sector}` : ""}{r.service ? ` · ${r.service}` : ""}{isDateOnly(r.archived_at.slice(0, 10)) ? ` · archived ${formatDateGB(r.archived_at.slice(0, 10) as never)}` : ""}</span>
                  </div>
                  <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <div><dt className="inline text-muted-foreground">Hours: </dt><dd className="inline text-foreground">{hours(h?.estimated ?? null)} estimated · {hours(h?.actual ?? null)} worked · {diff(h?.variance ?? null, h?.pct ?? null, false)}</dd></div>
                    <div><dt className="inline text-muted-foreground">Fee excluding VAT: </dt><dd className="inline text-foreground">{money(fee?.estimated ?? null)} estimated · {money(fee?.actual ?? null)} invoiced · {diff(fee?.variance ?? null, fee?.pct ?? null, true)}</dd></div>
                  </dl>
                </li>
              ); })}
            {!rows.length ? <li className="rounded-lg border border-dashed border-border p-4 text-muted-foreground">No archived commission matches these filters.</li> : null}
          </ul>
        </>
      )}
    </div>
  );
}
