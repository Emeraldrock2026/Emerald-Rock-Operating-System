import type { IntegrityJob } from "./programme-integrity.worker";
import { IntegrityInputError } from "./domain/programme-integrity/session";
/** Browser-only event-handler helper. A fresh worker per job, killed on completion, cancellation, or after 30 seconds. No remote calls. */
export function integrityJob<T>(job: IntegrityJob): { result: Promise<T>; cancel: () => void } {
  const worker = new Worker(new URL("./programme-integrity.worker.ts", import.meta.url), { type: "module" });
  let stop: () => void = () => {};
  const result = new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { worker.terminate(); reject(new IntegrityInputError("This programme took too long to check in your browser. Nothing was assessed. Try a smaller export of just this project.")); }, 30_000);
    const done = () => { clearTimeout(timer); worker.terminate(); };
    stop = () => { done(); reject(new IntegrityInputError("Check cancelled. Nothing was assessed.")); };
    worker.onmessage = (event: MessageEvent<{ ok: true; value: T } | { ok: false; message: string }>) => {
      done(); const r = event.data;
      if (r.ok) resolve(r.value); else reject(new IntegrityInputError(r.message));
    };
    worker.onerror = () => { done(); reject(new IntegrityInputError("The programme checker couldn't start in this browser. Nothing was assessed.")); };
    worker.postMessage(job);
  });
  return { result, cancel: () => stop() };
}
