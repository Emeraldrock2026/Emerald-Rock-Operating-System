import { describe, expect, it } from "vitest";
import { readOutlookWeek, type OutlookReadPorts } from "./outlook.server";
const response = (value: unknown[], next?: string) => new Response(JSON.stringify({ value, "@odata.nextLink": next }), { status: 200 });
function ports(responses: Response[]) {
  const paths: string[] = []; let forgotten = false;
  const p: OutlookReadPorts = {
    read: async (path) => { paths.push(path); return responses.shift() ?? response([]); },
    reconnect: async (r) => r.status === 401 && (await r.clone().json()).type === "credential_expired",
    unknown: async (r) => r.status === 401 && (await r.clone().json()).type === "unknown_connection_api_key",
    forget: async () => { forgotten = true; },
  };
  return { p, paths, forgotten: () => forgotten };
}
describe("Outlook server minimisation", () => {
  it("keeps private titles and extra provider fields off the browser response", async () => {
    const w = ports([response([{ id: "p", subject: "Secret appointment", body: "Private", sensitivity: "private", start: { dateTime: "2027-03-22T09:00:00", timeZone: "Europe/London" }, end: { dateTime: "2027-03-22T10:00:00", timeZone: "Europe/London" } }])]);
    const r = await readOutlookWeek(w.p, "2027-03-22");
    expect(r.overlay.timed[0]?.title).toBe("Busy"); expect(JSON.stringify(r)).not.toMatch(/Secret|Private|body/);
    expect(w.paths[0]).toMatch(/^\/me\/calendarView\?/);
  });
  it("reconnects only for a credential failure and renders no meetings from it", async () => {
    const w = ports([new Response(JSON.stringify({ type: "credential_expired" }), { status: 401 })]);
    const r = await readOutlookWeek(w.p, "2027-03-22"); expect(r.reconnectRequired).toBe(true); expect(r.overlay.timed).toEqual([]);
  });
  it("forgets an unknown connection instead of sharing another one", async () => {
    const w = ports([new Response(JSON.stringify({ type: "unknown_connection_api_key" }), { status: 401 })]);
    expect((await readOutlookWeek(w.p, "2027-03-22")).connected).toBe(false); expect(w.forgotten()).toBe(true);
  });
  it("does not turn any other 401 into a reconnect", async () => {
    const w = ports([new Response(JSON.stringify({ type: "unauthorized" }), { status: 401 })]);
    const r = await readOutlookWeek(w.p, "2027-03-22"); expect(r.reconnectRequired).toBe(false); expect(r.error).toMatch(/401/);
  });
});
