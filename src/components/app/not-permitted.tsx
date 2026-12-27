import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { useTenant } from "@/lib/use-tenant";

/** Shown when someone opens a page by direct link that their role doesn't include. No data is requested for it. */
export function NotPermitted({ title, children }: { title: string; children: string }) {
  const { tenantId } = useTenant();
  return (
    <div className="max-w-lg rounded-lg border border-border bg-card p-6">
      <h1 className="text-lg font-semibold text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
      <Button asChild className="mt-4">
        <Link to="/t/$tenantId/day" params={{ tenantId }}>Back To My Day</Link>
      </Button>
    </div>
  );
}
