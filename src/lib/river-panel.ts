import { useSyncExternalStore } from "react";

/**
 * Whether the floating River panel is open. Tab memory only: it holds no conversation, question or record.
 * Opening it never navigates, so the page underneath (and anything typed into it) stays exactly as it was.
 */
let open = false;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
export const riverPanel = {
  open() { if (!open) { open = true; emit(); } },
  close() { if (open) { open = false; emit(); } },
  set(next: boolean) { if (open !== next) { open = next; emit(); } },
};
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useRiverPanelOpen = (): boolean => useSyncExternalStore(subscribe, () => open, () => false);
