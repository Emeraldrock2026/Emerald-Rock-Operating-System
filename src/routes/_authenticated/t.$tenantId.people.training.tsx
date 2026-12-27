import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/page-header";
import { NotPermitted } from "@/components/app/not-permitted";
import { TrainingMatrix, type MatrixSearch } from "@/components/people/training-matrix";
import { SkillsMatrix } from "@/components/people/skills-matrix";
import { todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { isCellState } from "@/lib/domain/training-matrix";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/people/training")({
  validateSearch: (search: Record<string, unknown>): { person?: string; qualification?: string; status?: string } => {
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.slice(0, 80) : undefined);
    const person = text(search["person"]), qualification = text(search["qualification"]), status = search["status"];
    return { ...(person ? { person } : {}), ...(qualification ? { qualification } : {}), ...(isCellState(status) ? { status } : {}) };
  },
  head: () => ({
    meta: [
      { title: "Training & competence — Emerald Rock OS" },
      { name: "description", content: "Recorded courses and certificates by person, with expired, due soon, undated and missing records kept apart." },
      { property: "og:title", content: "Training & competence — Emerald Rock OS" },
      { property: "og:description", content: "Recorded courses and certificates by person, with expired, due soon, undated and missing records kept apart." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TrainingMatrixPage,
});

function TrainingMatrixPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The same gate as My Space: an active, linked member. Whose records come back is decided by the database.
  const allowed = ctx.access ? can(ctx.access, "hr.own") || can(ctx.access, "hr.admin") : false;
  if (!allowed) return <NotPermitted title="Training & Competence Isn't Available">Your access to this business isn't active, so there's nothing to show here.</NotPermitted>;
  const current: MatrixSearch = { ...(search.person ? { person: search.person } : {}), ...(search.qualification ? { qualification: search.qualification } : {}), ...(isCellState(search.status) ? { status: search.status } : {}) };
  return (
    <div className="max-w-[90rem]">
      <PageHeader
        title="Training & Competence"
        description="Who has which course or certificate recorded, and what has expired or is due."
        breadcrumb={<><Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link> / Training &amp; competence</>}
      />
      <TrainingMatrix tenantId={tenantId} today={todayIn(ctx.tenant?.timezone ?? "Europe/London")} search={current}
        onSearch={(next) => void navigate({ to: ".", search: { ...(next.person ? { person: next.person } : {}), ...(next.qualification ? { qualification: next.qualification } : {}), ...(next.status ? { status: next.status } : {}) }, replace: true })} />
      <div className="mt-8"><SkillsMatrix tenantId={tenantId} person={current.person} skill={current.qualification} /></div>
    </div>
  );
}
