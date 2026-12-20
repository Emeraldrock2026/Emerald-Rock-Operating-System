import { describe, expect, it, vi } from "vitest";
import { lookupCompany, normaliseCompanyNumber } from "./companies-house.server";

const reply = (status: number, body: unknown) => vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }));
const ENV = { COMPANIES_HOUSE_API_KEY: "test-key" };
describe("Companies House lookup", () => {
  it("normalises company numbers and refuses anything else", () => {
    expect(normaliseCompanyNumber(" 1234567 ")).toBe("01234567");
    expect(normaliseCompanyNumber("sc12345")).toBe("SC012345");
    expect(normaliseCompanyNumber("12345678/../x")).toBeNull();
    expect(normaliseCompanyNumber("")).toBeNull();
  });
  it("is off without the optional setting and never calls out", async () => {
    const f = reply(200, {});
    expect(await lookupCompany({}, "01234567", f)).toEqual({ state: "off" });
    expect(f).not.toHaveBeenCalled();
  });
  it("does not call out for a malformed number", async () => {
    const f = reply(200, {});
    expect(await lookupCompany(ENV, "not a number", f)).toEqual({ state: "invalid" });
    expect(f).not.toHaveBeenCalled();
  });
  it("returns only the public register entry", async () => {
    const f = reply(200, { company_name: "NORTHGATE BUILD LTD", company_status: "active", registered_office_address: { address_line_1: "1 High Street", locality: "Leeds", postal_code: "LS1 1AA" }, extra: "ignored" });
    expect(await lookupCompany(ENV, "1234567", f)).toEqual({ state: "found", company: { number: "01234567", name: "NORTHGATE BUILD LTD", status: "active", address: "1 High Street\nLeeds\nLS1 1AA" } });
    const [url, init] = f.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe("https://api.company-information.service.gov.uk/company/01234567");
    expect(init.headers["Authorization"]).toBe(`Basic ${btoa("test-key:")}`);
  });
  it("reports not found and failures without throwing", async () => {
    expect(await lookupCompany(ENV, "01234567", reply(404, {}))).toEqual({ state: "none" });
    expect(await lookupCompany(ENV, "01234567", reply(500, {}))).toEqual({ state: "unavailable" });
    expect(await lookupCompany(ENV, "01234567", vi.fn(async () => { throw new Error("down"); }))).toEqual({ state: "unavailable" });
  });
});
