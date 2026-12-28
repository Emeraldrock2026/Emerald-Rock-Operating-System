import { createFileRoute, Link } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RecruitmentBoard, type RecruitSearch } from "@/components/people/recruitment";
import { todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { useTenant } from "@/lib/use-tenant";

const one = (v: unknown, max: number) => (typeof v === "string" && v && v.length <= max ? v : undefined);
export const Route = createFileRoute("/_authenticated/t/$tenantId/people/recruitment")({
  validateSearch: (search: Record<string, unknown>): RecruitSearch => {
    const out: RecruitSearch = {};
    const tab = one(search["tab"], 20), vacancy = one(search["vacancy"], 36), stage = one(search["stage"], 20), q = one(search["q"], 80);
    if (tab) out.tab = tab;
    if (vacancy) out.vacancy = vacancy;
    if (stage) out.stage = stage;
    if (q) out.q = q;
    return out;
  },
  head: () => ({
    meta: [
      { title: "Recruitment — Emerald Rock OS" },
      { name: "description", content: "Vacancies and applications tracked privately by Owner/Admins." },
      { property: "og:title", content: "Recruitment — Emerald Rock OS" },
      { property: "og:description", content: "Vacancies and applications tracked privately by Owner/Admins." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RecruitmentPage,
});

function RecruitmentPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The same gate the database applies: Owner/Admin of this business. Everyone else is refused there too.
  const allowed = ctx.access ? can(ctx.access, "hr.admin") : false;
  if (!allowed) return <NotPermitted title="Recruitment Isn't Available">Recruitment is kept by Owner/Admins. Nothing about vacancies or applicants is shown to anyone else.</NotPermitted>;
  return (
    <div className="max-w-6xl">
      <PageHeader title="Recruitment" description="Vacancies and applications, from first contact to onboarding."
        breadcrumb={<><Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link> / Recruitment</>} />
      <RecruitmentBoard tenantId={tenantId} today={todayIn(ctx.tenant?.timezone ?? "Europe/London")} search={search}
        onSearch={(patch) => void navigate({ to: ".", search: () => { const s: RecruitSearch = {}; (["tab", "vacancy", "stage", "q"] as const).forEach((k) => { const v = patch[k]; if (v) s[k] = v; }); return s; }, replace: true })} />
    </div>
  );
}
