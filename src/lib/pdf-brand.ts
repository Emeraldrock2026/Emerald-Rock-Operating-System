import { supabase } from "@/integrations/supabase/client";
import { BRANDING_BUCKET } from "@/lib/branding";

/** The business logo for a white page. An SVG can't be placed in a PDF, so the business name is used instead. */
export async function loadPageLogo(logoPath: string | null | undefined): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  if (!logoPath || !/\.(png|jpe?g)$/i.test(logoPath)) return null;
  const dl = await supabase.storage.from(BRANDING_BUCKET).download(logoPath);
  return dl.data ? { bytes: await dl.data.arrayBuffer(), mime: /\.png$/i.test(logoPath) ? "image/png" : "image/jpeg" } : null;
}

export function savePdf(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
