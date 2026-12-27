import { describe, expect, it, vi } from "vitest";
import { OutlookReconnect, readCalendar } from "./outlook";
import { OUTLOOK_CONFIG } from "./outlook-config";

const page = (value: unknown[], next?: string) => new Response(JSON.stringify({ value, ...(next ? { "@odata.nextLink": next } : {}) }), { status: 200, headers: { "content-type": "application/json" } });

describe("reading the person's Outlook calendar", () => {
  it("only ever sends GET requests to Microsoft Graph's calendarView, with the token in the header and no cookies", async () => {
    const get = vi.fn(async () => page([{ id: "a" }]));
    await readCalendar("2027-03-22", "tok", get as unknown as typeof fetch);
    const [url, init] = get.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.startsWith("https://graph.microsoft.com/v1.0/me/calendarView?")).toBe(true);
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.credentials).toBe("omit");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer tok");
    expect((init.headers as Record<string, string>)["Prefer"]).toBe('outlook.timezone="Europe/London"');
    expect(url).not.toContain("tok");
  });
  it("follows Graph's next page and stops at a link that isn't Graph's", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce(page([{ id: "a" }], "https://graph.microsoft.com/v1.0/me/calendarView?$skip=100"))
      .mockResolvedValueOnce(page([{ id: "b" }], "https://evil.test/v1.0/me/calendarView?$skip=200"));
    const out = await readCalendar("2027-03-22", "tok", get as unknown as typeof fetch);
    expect(out).toEqual([{ id: "a" }, { id: "b" }]);
    expect(get).toHaveBeenCalledTimes(2);
  });
  it("never reads more than ten pages", async () => {
    const get = vi.fn(async () => page([{ id: "a" }], "https://graph.microsoft.com/v1.0/me/calendarView?$skip=1"));
    await readCalendar("2027-03-22", "tok", get as unknown as typeof fetch);
    expect(get).toHaveBeenCalledTimes(10);
  });
  it("asks the person to reconnect when Microsoft refuses the token", async () => {
    await expect(readCalendar("2027-03-22", "tok", (async () => new Response("", { status: 401 })) as unknown as typeof fetch)).rejects.toBeInstanceOf(OutlookReconnect);
  });
  it("reports other failures without the token", async () => {
    await expect(readCalendar("2027-03-22", "tok-secret", (async () => new Response("", { status: 503 })) as unknown as typeof fetch)).rejects.toThrow(/503/);
    await expect(readCalendar("2027-03-22", "tok-secret", (async () => new Response("", { status: 503 })) as unknown as typeof fetch)).rejects.not.toThrow(/tok-secret/);
  });
});

describe("set-up", () => {
  it("holds no secret, and is off until a client ID is supplied", () => {
    expect(Object.keys(OUTLOOK_CONFIG).sort()).toEqual(["clientId", "directoryId", "redirectPath"]);
    expect(OUTLOOK_CONFIG.redirectPath).toBe("/outlook-redirect.html");
  });
});
