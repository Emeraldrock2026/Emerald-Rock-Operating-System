import { PLACES, placeLabel, type PlaceCode } from "@/lib/domain/whereabouts";
import { cn } from "@/lib/utils";

/** One colour per place. Always shown with words (or a short code plus a tooltip and spoken label), never colour alone. */
export const PLACE_SWATCH: Record<PlaceCode, string> = {
  on_site: "bg-place-site", remote: "bg-place-remote", office: "bg-place-office",
  client_office: "bg-place-client", training_centre: "bg-place-training", other: "bg-place-other",
};
const PLACE_EDGE: Record<PlaceCode, string> = {
  on_site: "border-place-site", remote: "border-place-remote", office: "border-place-office",
  client_office: "border-place-client", training_centre: "border-place-training", other: "border-place-other",
};

export function PlaceDot({ place, className }: { place: PlaceCode; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-full", PLACE_SWATCH[place], className)} />;
}

/**
 * The shared location tag for My Diary and My Team. `compact` shows the short code for long views; the full place and any
 * detail are in the tooltip and the spoken label either way.
 */
export function PlaceTag({ place, detail = "", compact = false, className }: { place: PlaceCode; detail?: string; compact?: boolean; className?: string }) {
  const full = placeLabel(place, detail) ?? "";
  const p = PLACES.find((x) => x.code === place);
  return (
    <span title={`Working: ${full}`} aria-label={`Working: ${full}`} data-place={place}
      className={cn("inline-flex max-w-full items-center gap-1 rounded-md border-l-4 bg-muted px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-foreground", PLACE_EDGE[place], className)}>
      <span className="truncate">{compact ? p?.short : full}</span>
    </span>
  );
}

/** The key to the location colours. */
export function PlaceKey({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <ul aria-label="Location key" className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      {PLACES.map((p) => (
        <li key={p.code} className="inline-flex items-center gap-1.5"><PlaceDot place={p.code} /><span>{compact ? <><span className="font-semibold text-foreground">{p.short}</span> {p.label}</> : p.label}</span></li>
      ))}
    </ul>
  );
}
