import { parseMeetings, calendarViewUrl, isGraphUrl, type Overlay } from "@/lib/domain/outlook";
import { weekDates } from "@/lib/domain/dates";

/** Narrow, mockable Outlook operations. The authenticated handler supplies an authorised per-user, per-business connection. */
export interface OutlookReadPorts {
  read(path: string): Promise<Response>;
  reconnect(res: Response): Promise<boolean>;
  unknown(res: Response): Promise<boolean>;
  forget(): Promise<void>;
}
export interface OutlookReadResult { connected: boolean; reconnectRequired: boolean; overlay: Overlay; error: string | null }
const empty = (): Overlay => ({ timed: [], allDay: [], skipped: 0 });
/** Provider responses are minimised on the server: private titles, bodies and metadata never reach the browser. */
export async function readOutlookWeek(p: OutlookReadPorts, monday: string): Promise<OutlookReadResult> {
  const raw: unknown[] = [];
  let url: string | null = calendarViewUrl(monday);
  for (let page = 0; url && page < 10; page += 1) {
    const res = await p.read(new URL(url).pathname.replace(/^\/v1\.0/, "") + new URL(url).search);
    if (await p.unknown(res)) { await p.forget(); return { connected: false, reconnectRequired: false, overlay: empty(), error: null }; }
    if (await p.reconnect(res)) return { connected: false, reconnectRequired: true, overlay: empty(), error: null };
    if (!res.ok) { console.error(`Outlook provider failed [${res.status}]: ${await res.text()}`); return { connected: true, reconnectRequired: false, overlay: empty(), error: `Outlook didn't answer (${res.status}). Try Refresh.` }; }
    const body = await res.json() as { value?: unknown; "@odata.nextLink"?: unknown };
    if (Array.isArray(body.value)) raw.push(...body.value);
    url = isGraphUrl(body["@odata.nextLink"]) ? body["@odata.nextLink"] : null;
    if (page === 9 && url) return { connected: true, reconnectRequired: false, overlay: empty(), error: "This week has too many meetings to read in one go; none are shown." };
  }
  return { connected: true, reconnectRequired: false, overlay: parseMeetings(raw, weekDates(monday)), error: null };
}
