import { useSyncExternalStore } from "react";
import type { ReviewEntry } from "./domain/programme-integrity/contract-review";
import type { ActivityLabels } from "./domain/programme-integrity/presentation";
import type { SessionAssessment } from "./domain/programme-integrity/session";

/**
 * The last finished programme check for this browser tab only, so going to River and back does not lose it.
 * Held in memory: never in local or session storage, never sent to be saved. It holds the result and what the report prints,
 * never the chosen file or its bytes. It belongs to one person, one business and one project (or none) and is dropped on
 * sign-out, on switching person or business, when the checker or that project stops being available, on reload, on Clear result
 * and when another file is chosen.
 */
export interface HeldCheck { result: SessionAssessment; labels: ActivityLabels; revision: string; contractForm: string; review: Record<string, ReviewEntry> }
interface State { tenantId: string; userId: string; projectId: string | null; held: HeldCheck }

let state: State | null = null;
const listeners = new Set<() => void>();
const set = (s: State | null) => { state = s; for (const l of listeners) l(); };
const owns = (s: State | null, tenantId: string, userId: string): s is State => !!s && s.tenantId === tenantId && s.userId === userId;

export const integritySession = {
  /** The held check, only for the same person, business and project it was run under. */
  read(tenantId: string, userId: string, projectId: string | null): HeldCheck | null { return owns(state, tenantId, userId) && state.projectId === projectId ? state.held : null; },
  /** Where the held check can be reopened, for this person in this business. */
  where(tenantId: string, userId: string): { projectId: string | null; name: string } | null { return owns(state, tenantId, userId) ? { projectId: state.projectId, name: state.held.result.report.programme.name || "Unnamed programme" } : null; },
  /** Replaces whatever was held. A result bound to another business, person or project is refused. */
  hold(tenantId: string, userId: string, projectId: string | null, held: HeldCheck) {
    const a = held.result.audit;
    if (a.tenantId !== tenantId || a.createdBy !== userId || a.projectId !== projectId) return;
    set({ tenantId, userId, projectId, held });
  },
  /** Drops the held check if it was run under this project (or under none). */
  drop(tenantId: string, userId: string, projectId: string | null) { if (owns(state, tenantId, userId) && state.projectId === projectId) set(null); },
  /** Keeps the held check only if it belongs to this person in this business. */
  keepOnly(tenantId: string, userId: string) { if (state && !owns(state, tenantId, userId)) set(null); },
  reset() { if (state) set(null); },
};

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** Where this person's held check can be reopened in this business, or null. */
export function useHeldCheck(tenantId: string, userId: string): { projectId: string | null; name: string } | null {
  const s = useSyncExternalStore(subscribe, () => state, () => null);
  return owns(s, tenantId, userId) ? { projectId: s.projectId, name: s.held.result.report.programme.name || "Unnamed programme" } : null;
}
