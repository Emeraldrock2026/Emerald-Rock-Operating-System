import { createContext, useContext, useEffect, useRef } from "react";

/** Sections of the page being viewed, shown as a row of tabs under the page heading. `group` clusters a long run. */
export interface SectionGroup {
  parent: "projects" | "clients" | "people" | "integrity";
  title: string;
  items: { value: string; label: string; group?: string }[];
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

/** Names the section on show. The sections themselves are the tabs under the page heading. */
export function SectionHeading({ label, id }: { label: string; id?: string }) {
  return (
    <div id={id} className="mb-4 scroll-mt-20 border-b border-border pb-2">
      <h2 className="min-w-0 truncate font-display text-base font-semibold text-foreground">{label}</h2>
    </div>
  );
}
