import { useSyncExternalStore } from "react";
import type { RiverLibraryExtract, RiverSource } from "./domain/river/context";
import type { RiverContext } from "./domain/programme-integrity/session";

/**
 * River's conversation for this browser tab only. Held in memory: never in local or session storage, never sent to be saved.
 * It belongs to one person in one business and is dropped on sign-out, on switching business, on reload and on Clear chat.
 */
export interface RiverChatItem {
  /** "library" is a local look-up: `content` is what was looked for and `library` the extracts found. No AI wrote it. */
  id: number; role: "user" | "assistant" | "problem" | "library"; content: string;
  sources?: RiverSource[]; truncated?: boolean; provider?: string; library?: RiverLibraryExtract[];
}
export interface RiverAttachment { context: RiverContext; label: string; confirmed: boolean }
interface State { owner: string | null; items: RiverChatItem[]; attachment: RiverAttachment | null; draft: string }

const EMPTY: State = { owner: null, items: [], attachment: null, draft: "" };
let state: State = EMPTY, next = 1;
const listeners = new Set<() => void>();
const set = (s: State) => { state = s; for (const l of listeners) l(); };
const key = (tenantId: string, userId: string) => `${tenantId}:${userId}`;
// Anything held for another person or business is discarded before the session is touched.
const mine = (tenantId: string, userId: string): State => (state.owner === key(tenantId, userId) ? state : { ...EMPTY, owner: key(tenantId, userId) });

export const riverSession = {
  /** What is held for this person in this business; empty if what is held belongs elsewhere. */
  read(tenantId: string, userId: string): Pick<State, "items" | "attachment" | "draft"> { return state.owner === key(tenantId, userId) ? state : BLANK; },
  /** Drops everything: conversation, findings and typed text. */
  reset() { if (state !== EMPTY) set(EMPTY); },
  /** Keeps the session only if it belongs to this person in this business. */
  keepOnly(tenantId: string, userId: string) { if (state.owner !== null && state.owner !== key(tenantId, userId)) set(EMPTY); },
  clearChat(tenantId: string, userId: string) { set({ ...mine(tenantId, userId), items: [], draft: "" }); },
  add(tenantId: string, userId: string, item: Omit<RiverChatItem, "id">) { const s = mine(tenantId, userId); set({ ...s, items: [...s.items, { ...item, id: next++ }] }); },
  setDraft(tenantId: string, userId: string, draft: string) { set({ ...mine(tenantId, userId), draft }); },
  /** Places findings beside the conversation. They are not shared with the AI until the person confirms on the River page. */
  attach(tenantId: string, userId: string, context: RiverContext) {
    if (context.binding.tenantId !== tenantId) return;
    set({ ...mine(tenantId, userId), attachment: { context, label: context.payload.programme.name || "Unnamed programme", confirmed: false } });
  },
  confirm(tenantId: string, userId: string) { const s = mine(tenantId, userId); if (s.attachment) set({ ...s, attachment: { ...s.attachment, confirmed: true } }); },
  /**
   * Clears anything drawn from a Library document the person may no longer read at that revision: stale extracts go, and an
   * answer that used one is removed whole. `still` maps each readable document to its current revision number.
   */
  pruneLibrary(tenantId: string, userId: string, still: Readonly<Record<string, number>>) {
    if (state.owner !== key(tenantId, userId)) return;
    const live = (e: RiverLibraryExtract) => still[e.docId] === e.revNo;
    let changed = false;
    const items = state.items.flatMap((it): RiverChatItem[] => {
      if (!it.library?.length || it.library.every(live)) return [it];
      changed = true;
      if (it.role !== "library") return [{ id: it.id, role: "problem", content: "An answer was cleared because a Library document it used has changed or is no longer available to you." }];
      const kept = it.library.filter(live);
      return kept.length ? [{ ...it, library: kept }] : [];
    });
    if (changed) set({ ...state, items });
  },
  detach(tenantId: string, userId: string) { set({ ...mine(tenantId, userId), attachment: null }); },
};

const BLANK = { items: EMPTY.items, attachment: null, draft: "" } as const;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** This person's River session in this business, or an empty one if what is held belongs elsewhere. */
export function useRiverSession(tenantId: string, userId: string): Pick<State, "items" | "attachment" | "draft"> {
  const s = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  return s.owner === key(tenantId, userId) ? s : BLANK;
}
