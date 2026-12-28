import { describe, expect, it } from "vitest";
import cases from "./sharepoint-link.cases.json";
import { checkSharePointFolderUrl, safeSharePointFolderUrl, sharePointHost, SHAREPOINT_PROBLEM_TEXT, SHAREPOINT_URL_MAX } from "./sharepoint-link";

describe("SharePoint folder link", () => {
  it.each(cases.accepted)("accepts %s and stores the tidy address", (input, stored) => {
    expect(checkSharePointFolderUrl(input)).toEqual({ ok: true, url: stored });
    // The tidy address is stable: checking it again changes nothing, so it can be opened as stored.
    expect(safeSharePointFolderUrl(stored!)).toBe(stored);
  });
  it.each(cases.refused)("refuses %s (%s)", (input, problem) => {
    expect(checkSharePointFolderUrl(input)).toEqual({ ok: false, problem });
    expect(safeSharePointFolderUrl(input!)).toBeNull();
  });
  it("drops the viewer's own details and tracking from a pasted address-bar link", () => {
    const r = checkSharePointFolderUrl(cases.accepted[3]![0]!);
    expect(r.ok && r.url).not.toMatch(/ovuser|example\.test|OR=|CT=/);
  });
  it("drops the short code on an existing-access link and any #fragment", () => {
    expect(JSON.stringify(cases.accepted.map((c) => c[1]))).not.toMatch(/[?&]e=|#/);
  });
  it("refuses an over-long link, a missing value and an untidy stored value", () => {
    expect(checkSharePointFolderUrl(`https://emeraldrock.sharepoint.com/sites/P/Lib/${"a".repeat(SHAREPOINT_URL_MAX)}`)).toEqual({ ok: false, problem: "too_long" });
    expect(checkSharePointFolderUrl(null)).toEqual({ ok: false, problem: "empty" });
    expect(safeSharePointFolderUrl(null)).toBeNull();
    // Stored values are opened only in their tidy form, so nothing unreviewed rides along.
    expect(safeSharePointFolderUrl("https://emeraldrock.sharepoint.com/sites/P/Lib/A?utm=1")).toBeNull();
  });
  it("has plain wording for every refusal and shows the organisation's address", () => {
    for (const [, problem] of cases.refused) expect(SHAREPOINT_PROBLEM_TEXT[problem as keyof typeof SHAREPOINT_PROBLEM_TEXT]).toBeTruthy();
    expect(sharePointHost("https://emeraldrock.sharepoint.com/sites/P/Lib/A")).toBe("emeraldrock.sharepoint.com");
  });
});

describe("the optional link at project set-up", () => {
  it("treats blank as a skip, tidies an accepted link and refuses the rest with a reason", async () => {
    const { checkSetupSharePointLink } = await import("./sharepoint-link");
    expect(checkSetupSharePointLink("")).toEqual({ ok: true, url: null });
    expect(checkSetupSharePointLink("   ")).toEqual({ ok: true, url: null });
    expect(checkSetupSharePointLink(null)).toEqual({ ok: true, url: null });
    expect(checkSetupSharePointLink(" https://ZZfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9001 ")).toEqual({ ok: true, url: "https://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/ZZ-9001" });
    const shared = checkSetupSharePointLink("https://zzfictional.sharepoint.com/:f:/s/Projects/EaBcDeFgHiJkLmNoPq?e=AbC123");
    expect(shared.ok).toBe(false);
    expect(checkSetupSharePointLink("https://zzfictional-my.sharepoint.com/personal/zz/Documents/A").ok).toBe(false);
    expect(checkSetupSharePointLink("http://zzfictional.sharepoint.com/sites/Projects/Shared%20Documents/A").ok).toBe(false);
  });
});
