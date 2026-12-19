import type { ReactNode } from "react";
import markAsset from "@/assets/emerald-rock-mark.png.asset.json";
import skyline from "@/assets/art/line-skyline.webp.asset.json";
import { ENVIRONMENT_LABEL } from "@/lib/labels";

/** Sign-in, password and access pages: black, the Emerald Rock lockup, one centred panel and the skyline along the foot. */
export function CenteredPanel({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <main className="dark nav-surface nav-emerald-rock relative isolate flex min-h-screen flex-col items-center overflow-hidden px-4 pb-[26vh] pt-8 text-foreground sm:pt-10">
      <img src={skyline.url} alt="" width={3072} height={1222} fetchPriority="high" decoding="async"
        className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[46vh] w-full object-cover object-bottom sm:h-[62vh]" />
      <div className="flex flex-col items-center text-center">
        <span className="relative block aspect-[851/583] w-24 overflow-hidden">
          <img src={markAsset.url} alt="" width={1600} height={1600} className="absolute left-[-43.6%] top-[-89.4%] w-[188%] max-w-none" />
        </span>
        <span className="mt-4 block font-display text-xl font-medium uppercase tracking-[0.26em] text-sidebar-accent-foreground sm:text-2xl">Emerald Rock</span>
        <span className="mt-1.5 block font-display text-xs font-medium uppercase tracking-[0.46em] text-sidebar-ring sm:text-sm">Consultancy</span>
      </div>
      <div className="mt-8 w-full max-w-md rounded-xl bg-sidebar/85 p-5 sm:p-6">
        <h1 className="text-center font-display text-3xl font-bold tracking-tight text-sidebar-accent-foreground sm:text-4xl">{title}</h1>
        {description ? <div className="mt-2 text-center text-[15px] text-sidebar-foreground/85">{description}</div> : null}
        {children ? <div className="mt-7 text-left">{children}</div> : null}
      </div>
      <p className="mt-4 font-mono text-xs text-sidebar-foreground/60">Emerald Rock OS · {ENVIRONMENT_LABEL}</p>
    </main>
  );
}
