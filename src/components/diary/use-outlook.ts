import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import type { DateOnly } from "@/lib/domain/dates";
import { parseMeetings, type Overlay } from "@/lib/domain/outlook";
import { outlookClient, OutlookCancelled, OutlookReconnect } from "@/lib/outlook";

/** How often an open diary re-reads the connected calendar. */
export const OUTLOOK_REFRESH_MS = 5 * 60_000;
export type OutlookStatus = "checking" | "not_set_up" | "off" | "connected" | "reconnect";
const NONE: Overlay = { timed: [], allDay: [], skipped: 0 };

/**
 * The person's opt-in Outlook overlay for one week. Nothing is asked of Microsoft until they press Connect. Meetings are held
 * in memory under this person and business only, re-read on week change, on return to the window and every few minutes, and
 * dropped on disconnect or sign-out.
 */
export function useOutlook(tenantId: string, userId: string, days: readonly DateOnly[]) {
  const [client, setClient] = useState(() => outlookClient());
  useEffect(() => setClient(outlookClient()), []);
  const qc = useQueryClient();
  const owner = `${userId}|${tenantId}`;
  const generation = useRef(owner);
  generation.current = owner;
  const monday = days[0]!;
  const [status, setStatus] = useState<OutlookStatus>(client.configured ? "checking" : "not_set_up");
  const [account, setAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useMemo(() => ["tenant", tenantId, "outlook", userId] as const, [tenantId, userId]);

  useEffect(() => {
    setAccount(null);
    setProblem(null);
    if (!client.configured) { setStatus("not_set_up"); return; }
    let live = true;
    client.account(owner).then((a) => { if (live) { setAccount(a); setStatus(a ? "connected" : "off"); } }, () => { if (live) setStatus("off"); });
    return () => { live = false; };
  }, [client, owner]);

  const q = useQuery({
    queryKey: [...key, monday],
    queryFn: async (): Promise<Overlay> => {
      try { return parseMeetings(await client.events(monday), days); }
      catch (e) { if (e instanceof OutlookReconnect) { setStatus("reconnect"); return NONE; } throw e; }
    },
    enabled: status === "connected",
    staleTime: 60_000, gcTime: 0, retry: false,
    refetchInterval: OUTLOOK_REFRESH_MS, refetchOnWindowFocus: true,
  });

  const connect = useCallback(async () => {
    const connectionOwner = owner;
    setBusy(true); setProblem(null);
    try { const a = await client.connect(owner); if (generation.current !== connectionOwner) { await client.disconnect(); return; } setAccount(a); setStatus("connected"); await qc.invalidateQueries({ queryKey: key }); }
    catch (e) { setStatus("off"); setProblem(e instanceof OutlookCancelled ? "The Microsoft sign-in was closed before it finished. Nothing was connected." : "Outlook couldn't be connected. Nothing was changed; try again."); }
    finally { setBusy(false); }
  }, [client, owner, qc, key]);
  const disconnect = useCallback(async () => {
    setBusy(true); setProblem(null);
    try { await client.disconnect(); } finally { qc.removeQueries({ queryKey: key }); setAccount(null); setStatus("off"); setBusy(false); }
  }, [client, qc, key]);

  return {
    status, account, busy, problem,
    overlay: status === "connected" ? q.data ?? NONE : NONE,
    loading: status === "connected" && q.isFetching,
    failed: status === "connected" && !!q.error,
    updatedAt: q.dataUpdatedAt,
    connect, disconnect, refresh: () => void q.refetch(),
  };
}
