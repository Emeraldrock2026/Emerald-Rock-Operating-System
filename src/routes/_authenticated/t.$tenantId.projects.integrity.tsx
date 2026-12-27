import { createFileRoute, redirect } from "@tanstack/react-router";

/** The checker's earlier address. PlanSure (programme integrity) now has its own place in the menu; old links and bookmarks land there. */
export const Route = createFileRoute("/_authenticated/t/$tenantId/projects/integrity")({
  validateSearch: (search: Record<string, unknown>): { project?: string } => {
    const project = search["project"];
    return typeof project === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(project) ? { project } : {};
  },
  beforeLoad: ({ params, search }) => { throw redirect({ to: "/t/$tenantId/integrity", params, search, replace: true }); },
});
