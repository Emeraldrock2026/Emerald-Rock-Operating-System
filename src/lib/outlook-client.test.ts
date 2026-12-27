import { describe, expect, it } from "vitest";
import { outlookMessage, supportedOutlook, type OutlookClientPorts } from "./outlook-client";
import { OutlookUnavailable } from "./outlook";
describe("Outlook popup messages", () => {
  it("accepts only the expected popup, origin, provider and one-time completion", () => {
    const popup = {} as Window; const data = { type: "appUserConnectorOAuthComplete", connectorId: "microsoft_outlook", code: "synthetic-code" };
    expect(outlookMessage({ origin: "https://os.test", source: popup, data }, popup, "https://os.test")).toEqual({ code: "synthetic-code" });
    expect(outlookMessage({ origin: "https://evil.test", source: popup, data }, popup, "https://os.test")).toBeNull();
    expect(outlookMessage({ origin: "https://os.test", source: {} as Window, data }, popup, "https://os.test")).toBeNull();
    expect(outlookMessage({ origin: "https://os.test", source: popup, data: { ...data, connectorId: "google_mail" } }, popup, "https://os.test")).toBeNull();
    expect(outlookMessage({ origin: "https://os.test", source: popup, data: { ...data, code: null } }, popup, "https://os.test")).toBeNull();
  });
});
describe("Outlook status reaching the diary", () => {
  const ports = (status: OutlookClientPorts["status"]): OutlookClientPorts => ({ status, start: async () => { throw new Error("unused"); }, complete: async () => ({ ok: true }), disconnect: async () => undefined, fetch: async () => { throw new Error("unused"); } });
  it("offers Connect when ready and not connected, and shows connected only when the server says so", async () => {
    expect(await supportedOutlook(ports(async () => ({ configured: true, connected: false, state: "ready" }))).account("o")).toBeNull();
    expect(await supportedOutlook(ports(async () => ({ configured: true, connected: true, state: "ready" }))).account("o")).toBe("Your Personal Calendar");
  });
  it.each(["connector", "storage", "profile", "member"] as const)("names %s as its own cause", async (state) => {
    await expect(supportedOutlook(ports(async () => ({ configured: false, connected: false, state }))).account("o")).rejects.toMatchObject({ reason: state });
  });
  it("never turns a failed check into a set-up fault or a connected state", async () => {
    const e = await supportedOutlook(ports(async () => { throw new Error("network"); })).account("o").catch((x: unknown) => x);
    expect(e).not.toBeInstanceOf(OutlookUnavailable);
  });
});
