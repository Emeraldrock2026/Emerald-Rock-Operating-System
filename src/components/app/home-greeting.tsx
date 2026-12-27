import type { ReactNode } from "react";
import constructionPattern from "@/assets/art/emerald-rock-construction-pattern.webp.asset.json";
import { DEFAULT_BRANDING } from "@/lib/domain/brand";

// Identity, not the display name or palette alone, limits this supplied artwork to its business.
const EMERALD_ROCK_TENANT = "5ee27623-d3c2-4297-9129-01f24455bd09";
type GreetingTenant = { id: string; brandColour: string; accentColour: string } | null;

export function HomeGreeting({ tenant, children }: { tenant: GreetingTenant; children: ReactNode }) {
  const decorated = tenant?.id === EMERALD_ROCK_TENANT
    && tenant.brandColour.toLowerCase() === DEFAULT_BRANDING.primary.toLowerCase()
    && tenant.accentColour.toLowerCase() === DEFAULT_BRANDING.accent.toLowerCase();
  if (!decorated) return <header className="mb-6">{children}</header>;
  return (
    <header className={decorated ? "emerald-home-greeting mb-6" : "mb-6"}>
      {decorated ? <>
        <img src={constructionPattern.url} alt="" aria-hidden="true" width={1672} height={941}
          fetchPriority="high" decoding="async" className="emerald-home-pattern" />
        <span aria-hidden="true" className="emerald-home-scrim" />
      </> : null}
      <div className={decorated ? "relative z-10" : undefined}>{children}</div>
    </header>
  );
}