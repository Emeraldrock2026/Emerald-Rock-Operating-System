import { describe, expect, it } from "vitest";
import { outlookMessage } from "./outlook-client";
describe("Outlook popup messages", () => {
  it("accepts only the expected popup, origin, provider and one-time completion", () => {
    const popup = {} as Window; const data = { type: "appUserConnectorOAuthComplete", connectorId: "microsoft_outlook", code: "synthetic-code", proof: "synthetic-proof" };
    expect(outlookMessage({ origin: "https://os.test", source: popup, data }, popup, "https://os.test")).toEqual({ code: "synthetic-code", proof: "synthetic-proof" });
    expect(outlookMessage({ origin: "https://evil.test", source: popup, data }, popup, "https://os.test")).toBeNull();
    expect(outlookMessage({ origin: "https://os.test", source: {} as Window, data }, popup, "https://os.test")).toBeNull();
    expect(outlookMessage({ origin: "https://os.test", source: popup, data: { ...data, connectorId: "google_mail" } }, popup, "https://os.test")).toBeNull();
    expect(outlookMessage({ origin: "https://os.test", source: popup, data: { ...data, code: null } }, popup, "https://os.test")).toBeNull();
  });
});
