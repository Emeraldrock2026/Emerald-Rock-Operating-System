import { useServerFn } from "@tanstack/react-start";
import { outlookStatus, startOutlook, completeOutlook, fetchOutlook, disconnectOutlook } from "@/lib/outlook.functions";
import { supportedOutlook } from "@/lib/outlook-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import type { DateOnly } from "@/lib/domain/dates";
import { parseMeetings, type Overlay } from "@/lib/domain/outlook";
import { outlookClient, OutlookCancelled, OutlookPopupBlocked, OutlookReconnect, OutlookUnavailable, type OutlookReason } from "@/lib/outlook";

/** How often an open diary re-reads the connected calendar. */
export const OUTLOOK_REFRESH_MS = 5 * 60_000;
export type OutlookStatus = "checking" | "unavailable" | "off" | "connected" | "reconnect";
const NONE: Overlay = { timed: [], allDay: [], skipped: 0 };

/**
 * The person's opt-in Outlook overlay for one week. Nothing is asked of Microsoft until they press Connect. Meetings are held
 * in memory under this person and business only, re-read on week change, on return to the window and every few minutes, and
 * dropped on disconnect or sign-out.
 */
export function useOutlook(tenantId: string, userId: string, days: readonly DateOnly[]) {
  const statusFn = useServerFn(outlookStatus), startFn = useServerFn(startOutlook), completeFn = useServerFn(completeOutlook), fetchFn = useServerFn(fetchOutlook), disconnectFn = useServerFn(disconnectOutlook);
  const real = useMemo(() => supportedOutlook({
    status: () => statusFn({ data: { tenantId } }),
    start: () => startFn({ data: { tenantId } }),
    complete: (d) => completeFn({ data: { tenantId, ...d } }),
    fetch: (monday) => fetchFn({ data: { tenantId, monday } }),
    disconnect: () => disconnectFn({ data: { tenantId } }),
  }), [tenantId, statusFn, startFn, completeFn, fetchFn, disconnectFn]);
  // One stable client from the first render: the supported per-person connection (a local stand-in only on the development server).
  const client = useMemo(() => outlookClient(real), [real]);
  const qc = useQueryClient();
  const owner = `${userId}|${tenantId}`;
  const generation = useRef(owner);
  generation.current = owner;
  const monday = days[0]!;
  const [status, setStatus] = useState<OutlookStatus>("checking");
  const [reason, setReason] = useState<OutlookReason | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [account, setAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useMemo(() => ["tenant", tenantId, "outlook", userId] as const, [tenantId, userId]);

  useEffect(() => {
    setAccount(null);
    setProblem(null); setReason(null);
    if (!client.configured) { setStatus("unavailable"); setReason("connector"); return; }
    setStatus("checking");
    let live = true;
    // A failed check is shown as a failed check with a retry: never as "not connected", and never as a set-up fault.
    client.account(owner).then((a) => { if (live) { setAccount(a); setStatus(a ? "connected" : "off"); } },
      (e) => {
        if (!live) return;
        if (!(e instanceof OutlookUnavailable)) console.warn("Outlook status check failed:", e instanceof Error ? e.message : "unknown error");
        setStatus("unavailable"); setReason(e instanceof OutlookUnavailable ? e.reason : "failed");
      });
    return () => { live = false; void qc.cancelQueries({ queryKey: key }); qc.removeQueries({ queryKey: key }); };
  }, [client, owner, qc, key, attempt]);
  const recheck = useCallback(() => setAttempt((n) => n + 1), []);
  // Set-up finished in another tab or since this page opened: look again when the person comes back to the window.
  useEffect(() => {
    if (status !== "unavailable") return;
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [status, recheck]);

  const q = useQuery({
    queryKey: [...key, monday],
    queryFn: async ({ signal }): Promise<Overlay> => {
      const readOwner = owner;
      try {
        const result = client.overlay ? await client.overlay(monday) : parseMeetings(await client.events(monday), days);
        if (signal.aborted || generation.current !== readOwner) throw new Error("Outlook read cancelled.");
        return result;
      }
      catch (e) { if (e instanceof OutlookReconnect) { setStatus("reconnect"); return NONE; } throw e; }
    },
    enabled: status === "connected",
    staleTime: 60_000, gcTime: 0, retry: false,
    refetchInterval: OUTLOOK_REFRESH_MS, refetchOnWindowFocus: true,
  });

  const connect = useCallback(async () => {
    const connectionOwner = owner;
    setBusy(true); setProblem(null);
    try { const a = await client.connect(owner); if (generation.current !== connectionOwner) { await client.disconnect(); return; } setAccount(a); setStatus("connected"); await qc.invalidateQueries({ queryKey: key }); setProblem("Connected to Outlook. Meetings are read-only and private to you."); }
    catch (e) {
      if (generation.current !== connectionOwner) return;
      if (e instanceof OutlookUnavailable) { setStatus("unavailable"); setReason(e.reason); }
      else setProblem(e instanceof OutlookPopupBlocked ? "Your browser blocked the Microsoft sign-in window. Allow pop-ups for this site, then choose Connect Outlook again."
        : e instanceof OutlookCancelled ? "The Microsoft sign-in was closed or refused before it finished. Nothing was connected."
        : "The Microsoft sign-in couldn't be started. Nothing was changed; try again.");
    }
    finally { setBusy(false); }
  }, [client, owner, qc, key]);
  const disconnect = useCallback(async () => {
    setBusy(true); setProblem(null);
    try {
      await qc.cancelQueries({ queryKey: key });
      await client.disconnect(); qc.removeQueries({ queryKey: key }); setAccount(null); setStatus("off");
    } catch { setProblem("Outlook could not be disconnected. Nothing was changed; try again."); }
    finally { setBusy(false); }
  }, [client, qc, key]);

  return {
    status, reason, account, busy, problem, recheck,
    overlay: status === "connected" ? q.data ?? NONE : NONE,
    loading: status === "connected" && q.isFetching,
    failed: status === "connected" && !!q.error,
    updatedAt: q.dataUpdatedAt,
    connect, disconnect, refresh: () => void q.refetch(),
  };
}
