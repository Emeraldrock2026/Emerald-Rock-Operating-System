import { createFileRoute, Link } from "@tanstack/react-router";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { HrDocumentsRegister } from "@/components/people/hr-documents";
import { todayIn } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { useTenant } from "@/lib/use-tenant";

const DESCRIPTION = "Issue policies, handbooks and employment contracts as private PDFs, and see who has acknowledged each version.";
export const Route = createFileRoute("/_authenticated/t/$tenantId/people/documents")({
  head: () => ({
    meta: [
      { title: "Documents & policies — Emerald Rock OS" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Documents & policies — Emerald Rock OS" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DocumentsPage,
});

function DocumentsPage() {
  const { ctx, tenantId } = useTenant();
  // Only shapes the screen: the database refuses the register, issuing and the files for anyone but an Owner/Admin.
  const admin = ctx.access ? can(ctx.access, "hr.admin") : false;
  if (!admin) {
    return (
      <NotPermitted title="Documents & policies is for Owner/Admins">
        Documents issued to you are in <Link to="/t/$tenantId/people/me" params={{ tenantId }} search={{ section: "documents" }} className="font-semibold underline underline-offset-4">My Space</Link>, where you can open and acknowledge them.
      </NotPermitted>
    );
  }
  return (
    <div className="max-w-[72rem]">
      <PageHeader
        title="Documents & policies"
        description="Issue a version to chosen people and see who has acknowledged it. Files are private; nothing is emailed, and an acknowledgement is a record of receipt, not a signature."
        breadcrumb={<><Link to="/t/$tenantId/people" params={{ tenantId }} className="underline-offset-4 hover:underline">People</Link> / Documents &amp; policies</>}
      />
      <HrDocumentsRegister tenantId={tenantId} today={todayIn(ctx.tenant?.timezone ?? "Europe/London")} />
    </div>
  );
}
