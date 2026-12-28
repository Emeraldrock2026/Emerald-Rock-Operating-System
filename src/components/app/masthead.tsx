import type { ReactNode } from "react";
import business from "@/assets/art/line-business.webp.asset.json";
import city from "@/assets/art/line-city.webp.asset.json";
import diary from "@/assets/art/line-diary.webp.asset.json";
import finance from "@/assets/art/line-finance.webp.asset.json";
import people from "@/assets/art/line-people.webp.asset.json";
import projects from "@/assets/art/line-projects.webp.asset.json";
import settings from "@/assets/art/line-settings.webp.asset.json";
import team from "@/assets/art/line-team.webp.asset.json";
import time from "@/assets/art/line-time.webp.asset.json";
import training from "@/assets/art/line-training.webp.asset.json";
import { cn } from "@/lib/utils";

/** Line drawings, one per area. Each is artwork only: no figures, names or controls. */
const ART = {
  city: { src: city.url, w: 2412, h: 612, framed: false },
  business: { src: business.url, w: 1804, h: 660, framed: false },
  diary: { src: diary.url, w: 1164, h: 396, framed: true },
  finance: { src: finance.url, w: 1924, h: 600, framed: false },
  people: { src: people.url, w: 1644, h: 660, framed: false },
  projects: { src: projects.url, w: 1804, h: 660, framed: false },
  settings: { src: settings.url, w: 1844, h: 600, framed: false },
  team: { src: team.url, w: 1724, h: 660, framed: false },
  time: { src: time.url, w: 1624, h: 576, framed: false },
  training: { src: training.url, w: 1404, h: 636, framed: false },
} as const;
export type ArtKey = keyof typeof ART;

export interface MastheadInfo { title: string; art: ArtKey }

/** The masthead title and drawing for the page on show, from its address and the section open on it. */
export function mastheadFor(path: string, section: string | undefined, labels: Partial<Record<string, string>>): MastheadInfo {
  const first = path.split("/").filter(Boolean)[0] ?? "";
  const money = section === "commercial" || section === "reports" || section === "hours";
  switch (first) {
    case "": case "news": case "events": return { title: "Our Space", art: "city" };
    case "day": return { title: "My Day", art: "city" };
    case "forums": return { title: "Knowledge Forums", art: "city" };
    case "approvals": return { title: labels["approvals"] ?? "Notifications", art: "team" };
    case "team": return { title: "My Team", art: "team" };
    case "overview": return { title: "My Business", art: "business" };
    case "finance": return { title: "Finance", art: "finance" };
    case "opportunities": {
      const [, second, third] = path.split("/").filter(Boolean);
      return { title: second && second !== "forecast" && !third ? "Enquiry" : "Opportunities", art: "projects" };
    }
    case "onboarding": return { title: "Client Onboarding", art: "projects" };
    case "signing": return { title: "Proposal Signing", art: "projects" };
    case "people":
      if (section === "diary") return { title: "Diary", art: "diary" };
      if (section === "training") return { title: "Training & Development", art: "training" };
      if (path.split("/").filter(Boolean)[1] === "training") return { title: "Training & Competence", art: "training" };
      if (path.split("/").filter(Boolean)[1] === "performance") return { title: "Performance & Development", art: "people" };
      if (path.split("/").filter(Boolean)[1] === "documents") return { title: "Documents & Policies", art: "people" };
      if (path.split("/").filter(Boolean)[1] === "absence") return { title: "Leave & Absence", art: "people" };
      if (path.split("/").filter(Boolean)[1] === "onboarding") return { title: "Employee Onboarding", art: "people" };
      if (path.split("/").filter(Boolean)[1] === "me") return { title: "My Space", art: "people" };
      return { title: labels["people"] ?? "People", art: "people" };
    case "integrity": return { title: "PlanSure", art: "projects" };
    case "library": return { title: "Library", art: "training" };
    case "river": return { title: "River", art: "projects" };
    case "plan": return { title: "Plan", art: "diary" };
    case "projects": return { title: "Projects", art: money ? "finance" : "projects" };
    case "clients": return { title: "Clients", art: money ? "finance" : "projects" };
    case "planner": return { title: labels["planner"] ?? "Planner", art: "diary" };
    case "time": return { title: "Timesheets", art: money ? "finance" : "time" };
    case "exports": return { title: "Exports", art: "finance" };
    case "settings": return { title: "Settings", art: "settings" };
    default: return { title: "Emerald Rock OS", art: "city" };
  }
}

/** Today in the business's own time zone, e.g. "SATURDAY 19 DECEMBER 2026" once upper-cased by the page. */
export function longDateGB(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone }).format(now).replace(/,/g, "");
}

/**
 * Full-width band above every page: the real date, the area name and a line drawing.
 * `art` is "emerald" for the standard colours, "plain" for a business with its own dark colours and "none" on light ones.
 */
export function Masthead({ info, date, tone, className, children, brand, beside }: { info: MastheadInfo; date: string; tone: "emerald" | "plain" | "none"; className?: string; children?: ReactNode; /** The full logo, top left. */ brand?: ReactNode; /** Sits beside the title, e.g. the crib card lightbulb. */ beside?: ReactNode }) {
  const art = ART[info.art];
  return (
    <div className={cn("nav-surface relative isolate overflow-hidden", className)}>
      {tone === "none" ? null : (
        <img src={art.src} alt="" width={art.w} height={art.h} fetchPriority="high" decoding="async"
          className={cn("pointer-events-none absolute -z-10 max-w-none object-cover object-right opacity-60 sm:opacity-100",
            art.framed ? "bottom-[10%] right-4 top-[14%] h-[76%] w-auto sm:right-6" : "inset-y-0 right-0 h-full w-auto",
            tone === "plain" && "masthead-art-custom")} />
      )}
      {/* Keeps the words readable where the drawing runs underneath them on narrow screens. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-4/5 bg-linear-to-r from-sidebar via-sidebar/75 to-transparent lg:w-2/5" />
      {brand ? <div className="absolute left-4 top-3 hidden sm:block md:left-10 lg:top-6">{brand}</div> : null}
      <div className={cn("flex h-28 flex-col justify-center px-4 sm:h-44 md:px-10 lg:h-[clamp(15rem,22vw,20.5rem)]", brand && "sm:pt-12 lg:pt-14")}>
        <p className="font-display text-[10px] font-semibold uppercase tracking-[0.3em] text-sidebar-foreground sm:text-sm sm:tracking-[0.36em]">{date}</p>
        <div className="mt-1.5 flex max-w-full items-center gap-3 sm:mt-3">
          <p className="min-w-0 font-display text-[1.7rem] font-bold leading-[1.05] tracking-tight text-sidebar-accent-foreground sm:text-5xl lg:text-[3.6rem]">{info.title}</p>
          {beside}
        </div>
      </div>
      {children}
    </div>
  );
}
