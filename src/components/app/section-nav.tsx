import { createContext, useContext, useEffect, useRef } from "react";
import { PanelRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Sections of the page being viewed, shown as a submenu under their area in the navigation. */
export interface SectionGroup {
  parent: "projects" | "clients" | "people";
  title: string;
  items: { value: string; label: string }[];
  active: string;
  onSelect: (value: string) => void;
}

export const SectionNavContext = createContext<{ set: (g: SectionGroup | null) => void; openMenu: () => void }>({ set: () => {}, openMenu: () => {} });

/** Pages with their own sections call this instead of drawing a row of tabs. */
export function useSectionNav(group: SectionGroup) {
  const { set } = useContext(SectionNavContext);
  const onSelect = useRef(group.onSelect);
  useEffect(() => { onSelect.current = group.onSelect; });
  const sig = JSON.stringify(group.items);
  const { parent, title, active } = group;
  useEffect(() => {
    const items = JSON.parse(sig) as SectionGroup["items"];
    set(items.length ? { parent, title, items, active, onSelect: (v) => onSelect.current(v) } : null);
  }, [set, parent, title, sig, active]);
  useEffect(() => () => set(null), [set]);
}

/** Names the section on show; on small screens it also opens the navigation, where the sections live. */
export function SectionHeading({ label, id }: { label: string; id?: string }) {
  const { openMenu } = useContext(SectionNavContext);
  return (
    <div id={id} className="mb-4 flex scroll-mt-20 items-center justify-between gap-3 border-b border-border pb-2">
      <h2 className="min-w-0 truncate font-display text-base font-semibold text-foreground">{label}</h2>
      <Button type="button" variant="outline" size="sm" className="shrink-0 lg:hidden" onClick={openMenu}>
        <PanelRight className="size-4" aria-hidden /> Sections
      </Button>
    </div>
  );
}
