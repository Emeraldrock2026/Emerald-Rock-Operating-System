import { parseBankHolidays, type HolidayEvent, type HolidayRegion } from "@/lib/domain/calendar";

const SOURCE = "https://www.gov.uk/bank-holidays.json";

/** Fetches and validates the official UK bank holiday list. Nothing is stored here. */
export async function loadOfficialHolidays(region: HolidayRegion, today: string): Promise<{ events: HolidayEvent[] } | { problem: string }> {
  let text: string;
  try {
    const res = await fetch(SOURCE, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { problem: `GOV.UK didn't return the bank holiday list (status ${res.status}). Nothing has been changed; try again later.` };
    text = await res.text();
  } catch {
    return { problem: "GOV.UK couldn't be reached for the bank holiday list. Nothing has been changed; try again later." };
  }
  if (text.length > 1_000_000) return { problem: "The official list was larger than expected, so it wasn't used." };
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { return { problem: "The official list couldn't be read, so it wasn't used." }; }
  return parseBankHolidays(payload, region, today);
}
