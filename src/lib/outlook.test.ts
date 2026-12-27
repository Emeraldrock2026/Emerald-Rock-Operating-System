import { describe, expect, it } from "vitest";
import { outlookClient, OutlookReconnect } from "./outlook";
describe("Outlook without its supported connection", () => {
  it("is disconnected and never calls Microsoft", async () => {
    const client = outlookClient();
    expect(client.configured).toBe(false);
    expect(await client.account("synthetic-user|synthetic-tenant")).toBeNull();
    await expect(client.connect("synthetic-user|synthetic-tenant")).rejects.toThrow(/set up/);
    await expect(client.events("2027-03-22")).rejects.toBeInstanceOf(OutlookReconnect);
  });
});
