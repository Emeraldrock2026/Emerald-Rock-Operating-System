import bold from "@/assets/fonts/selawik-bold.ttf.asset.json";
import light from "@/assets/fonts/selawik-light.ttf.asset.json";
import regular from "@/assets/fonts/selawik-regular.ttf.asset.json";
import semibold from "@/assets/fonts/selawik-semibold.ttf.asset.json";
import type { PlanPdfFonts } from "@/lib/plan-pdf";

/**
 * Selawik, Microsoft's open-licence twin of Segoe UI (SIL Open Font License), fetched once in the browser for the
 * programme PDF. If it cannot be fetched the PDF still builds with the standard sans-serif.
 */
let cached: Promise<PlanPdfFonts | null> | null = null;
export function loadPlanFonts(): Promise<PlanPdfFonts | null> {
  cached ??= (async () => {
    try {
      const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error("font"); return new Uint8Array(await r.arrayBuffer()); };
      const [r, l, s, b] = await Promise.all([get(regular.url), get(light.url), get(semibold.url), get(bold.url)]);
      return { regular: r!, light: l!, semibold: s!, bold: b! };
    } catch { cached = null; return null; }
  })();
  return cached;
}
