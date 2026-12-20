/**
 * Companies House lookup by company number, server-only. Optional: with no COMPANIES_HOUSE_API_KEY set it is simply off and
 * people type the details themselves. Only the public register entry is returned; the key is never sent to the browser or logged.
 */
export const COMPANIES_HOUSE_SETTING = "COMPANIES_HOUSE_API_KEY";
const BASE = "https://api.company-information.service.gov.uk/company/";
export interface CompanyRecord { number: string; name: string; status: string; address: string }
export type CompanyLookup = { state: "found"; company: CompanyRecord } | { state: "off" | "invalid" | "none" | "unavailable" };
type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** UK company numbers are 8 characters: digits, or a two-letter prefix (SC, NI, OC…) then digits. Short all-digit numbers are padded. */
export function normaliseCompanyNumber(raw: string): string | null {
  const v = raw.replace(/[\s-]/g, "").toUpperCase();
  const padded = /^\d{1,8}$/.test(v) ? v.padStart(8, "0") : /^[A-Z]{2}\d{1,6}$/.test(v) ? v.slice(0, 2) + v.slice(2).padStart(6, "0") : v;
  return /^(\d{8}|[A-Z]{2}\d{6}|R\d{7})$/.test(padded) && !/^0{8}$/.test(padded) ? padded : null;
}
const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
export const companiesHouseOn = (env: Record<string, string | undefined>) => !!env[COMPANIES_HOUSE_SETTING]?.trim();

export async function lookupCompany(env: Record<string, string | undefined>, raw: string, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<CompanyLookup> {
  const key = env[COMPANIES_HOUSE_SETTING]?.trim();
  if (!key) return { state: "off" };
  const number = normaliseCompanyNumber(raw);
  if (!number) return { state: "invalid" };
  try {
    const r = await fetchImpl(BASE + number, { headers: { Authorization: `Basic ${btoa(`${key}:`)}`, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { state: "none" };
    if (!r.ok) { console.error(`[companies-house] lookup failed [${r.status}]`); return { state: "unavailable" }; }
    const d = (await r.json()) as Record<string, unknown> | null;
    const a = (d?.["registered_office_address"] ?? {}) as Record<string, unknown>;
    const name = str(d?.["company_name"]);
    if (!name) return { state: "unavailable" };
    const address = ["care_of", "po_box", "premises", "address_line_1", "address_line_2", "locality", "region", "postal_code", "country"].map((k) => str(a[k])).filter(Boolean).join("\n");
    return { state: "found", company: { number, name, status: str(d?.["company_status"]).replace(/-/g, " "), address } };
  } catch { console.error("[companies-house] lookup unreachable"); return { state: "unavailable" }; }
}
