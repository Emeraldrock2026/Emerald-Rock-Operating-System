/// <reference lib="webworker" />
/** Local browser worker: never fetches anything, reads storage or accesses credentials. Keeping parsing and the deterministic run
 * off the UI thread lets a large programme be cancelled without freezing the page. Worker source is bundled by Vite, not deployed as a service. */
import { loadNativeSource, loadProgrammeSource, runSessionAssessment, type SessionInput } from "./domain/programme-integrity/session";
/** "native" carries the PlanSure reader's answer, fetched by the page after the person agreed to send the file; this worker still never fetches. */
export type IntegrityJob = { type: "load"; fileName: string; bytes: Uint8Array; projectId?: string } | { type: "native"; fileName: string; bytes: Uint8Array; answer: string } | { type: "run"; input: SessionInput };
self.onmessage = async (event: MessageEvent<IntegrityJob>) => {
  try {
    const j = event.data;
    const value = j.type === "load" ? await loadProgrammeSource(j.fileName, j.bytes, j.projectId) : j.type === "native" ? await loadNativeSource(j.fileName, j.bytes, j.answer) : runSessionAssessment(j.input);
    self.postMessage({ ok: true, value });
  } catch (e) { self.postMessage({ ok: false, message: e instanceof Error ? e.message : "The programme couldn't be checked." }); }
};
