import { createFileRoute } from "@tanstack/react-router";
import { LibraryDocument } from "@/components/library/library-document";
import { LibraryHome } from "@/components/library/library-home";
import { useTenant } from "@/lib/use-tenant";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TABS = ["browse", "create", "mine", "approvals", "register", "archive", "settings"];
interface LibrarySearch { tab?: string; doc?: string; rev?: string }
const title = "Library — Emerald Rock OS", description = "Controlled documents: policies, procedures, templates and guidance, with review, approval, revision history and acknowledgements.";

export const Route = createFileRoute("/_authenticated/t/$tenantId/library")({
  // The open tab, document and revision live in the address so back, refresh and shared links keep them; the database still decides access.
  validateSearch: (search: Record<string, unknown>): LibrarySearch => {
    const tab = search["tab"], doc = search["doc"], rev = search["rev"];
    return { ...(typeof tab === "string" && TABS.includes(tab) ? { tab } : {}), ...(typeof doc === "string" && UUID.test(doc) ? { doc } : {}), ...(typeof rev === "string" && UUID.test(rev) ? { rev } : {}) };
  },
  head: () => ({ meta: [{ title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: LibraryPage,
});

function LibraryPage() {
  const { ctx, tenantId } = useTenant();
  const search = Route.useSearch(), navigate = Route.useNavigate();
  if (search.doc) return <LibraryDocument key={search.doc} tenantId={tenantId} docId={search.doc} revId={search.rev} businessName={ctx.tenant?.displayName ?? ""}
    onRevision={(id) => void navigate({ to: ".", search: id ? { doc: search.doc!, rev: id } : { doc: search.doc! } })} />;
  return <LibraryHome tenantId={tenantId} tab={search.tab} onTab={(t) => void navigate({ to: ".", search: t === "browse" ? {} : { tab: t } })} />;
}
