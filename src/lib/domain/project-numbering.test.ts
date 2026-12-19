import { describe, expect, it } from "vitest";
import { checkHistoric, checkNextNumber, formatProjectReference, highestKnown, numberingState, parseProjectReference, previewNextReference, referenceMatches, reviewItems, SECTORS, SERVICES, type NumberingSettings, type RegisterEntry } from "./project-numbering";
import { filterProjects } from "./projects";

const awaiting: NumberingSettings = { reserved_through: 559, next_number: null, confirmed_at: null, version: 1 };
const live: NumberingSettings = { reserved_through: 559, next_number: 560, confirmed_at: "2026-12-20T09:00:00Z", version: 2 };
const entry = (number: number, over: Partial<RegisterEntry> = {}): RegisterEntry => ({ id: `n${number}`, number, year2: 26, sector: "BUI", service: "TND",
  reference: formatProjectReference("ERC", 26, number, "BUI", "TND"), source: "historic", title: "", note: "", project_id: null, opportunity_id: null, created_at: "2026-12-19T00:00:00Z", ...over });
const historic = { year2: "26", number: "0557", sector: "BUI", service: "TND", title: "Issued proposal", note: "", project_id: "" };

describe("project numbering standard", () => {
  it("formats COMPANY-YY-NNNN-SECTOR-SERVICE with a zero-padded four-digit number", () => {
    expect(formatProjectReference("ERC", 26, 556, "BUI", "TND")).toBe("ERC-26-0556-BUI-TND");
    expect(formatProjectReference("ERC", 7, 12, "RAI", "PM")).toBe("ERC-07-0012-RAI-PM");
  });

  it("reads the three approved references and refuses the old style", () => {
    expect(parseProjectReference("ERC-26-0553-BUI-TND")).toEqual({ company: "ERC", year2: 26, number: 553, sector: "BUI", service: "TND" });
    expect(parseProjectReference("ERC-0001")).toBeNull();
    expect(parseProjectReference("ERC-26-0553-XXX-TND")).toBeNull();
  });

  it("offers the listed sectors plus BUI and the listed services plus REM", () => {
    expect(SECTORS.map((s) => s.code)).toEqual(["LOG", "COM", "RES", "DAT", "EDU", "HLT", "CUS", "DEF", "RAI", "AVI", "INF", "ENE", "RET", "MIX", "FAC", "ROF", "DEV", "BUI"]);
    expect(SERVICES.map((s) => s.code)).toEqual(["TND", "PRE", "BAS", "PM", "PC", "FPL", "CLM", "RES", "AUD", "ADV", "PMO", "TRN", "INT", "REM"]);
  });

  it("labels sectors and services exactly as the approved standard, sections 5 and 6", () => {
    expect(SECTORS.filter((s) => s.code !== "BUI").map((s) => `${s.code}=${s.label}`)).toEqual([
      "LOG=Industrial & Logistics", "COM=Commercial", "RES=Residential", "DAT=Data Centres", "EDU=Education", "HLT=Healthcare", "CUS=Custodial", "DEF=Defence", "RAI=Rail",
      "AVI=Aviation", "INF=Infrastructure", "ENE=Energy", "RET=Retail", "MIX=Mixed Use", "FAC=Facades", "ROF=Roofing", "DEV=Development",
    ]);
    expect(SERVICES.filter((s) => s.code !== "REM").map((s) => `${s.code}=${s.label}`)).toEqual([
      "TND=Tender Planning", "PRE=Pre-construction Planning", "BAS=Baseline Programme", "PM=Programme Management", "PC=Project Controls", "FPL=Forensic Planning",
      "CLM=Claims Support", "RES=Resource Planning", "AUD=Programme Audit", "ADV=Advisory", "PMO=PMO Support", "TRN=Training", "INT=Internal Project",
    ]);
  });

  it("keeps BUI and REM selectable as legacy codes without an invented expansion", () => {
    expect(SECTORS.find((s) => s.code === "BUI")?.label).toBe("Legacy code in use");
    expect(SERVICES.find((s) => s.code === "REM")?.label).toBe("Legacy code in use");
  });

  it("issues nothing until the next number is confirmed", () => {
    expect(numberingState(null)).toBe("off");
    expect(numberingState(awaiting)).toBe("awaiting");
    expect(previewNextReference(awaiting, "ERC", "2026-12-19", "RAI", "PM")).toBeNull();
    expect(numberingState(live)).toBe("live");
    expect(previewNextReference(live, "ERC", "2027-01-04", "RAI", "PM")).toBe("ERC-27-0560-RAI-PM");
  });

  it("requires the next number to be above 0559 and above every known number, and explicitly confirmed", () => {
    expect(checkNextNumber({ next: "559", confirmed: true }, awaiting, []).ok).toBe(false);
    expect(checkNextNumber({ next: "560", confirmed: false }, awaiting, []).ok).toBe(false);
    expect(checkNextNumber({ next: "", confirmed: true }, awaiting, []).ok).toBe(false);
    expect(checkNextNumber({ next: "560", confirmed: true }, awaiting, [])).toEqual({ ok: true, value: 560 });
    expect(checkNextNumber({ next: "560", confirmed: true }, awaiting, [entry(563)]).ok).toBe(false);
    expect(checkNextNumber({ next: "564", confirmed: true }, awaiting, [entry(563)])).toEqual({ ok: true, value: 564 });
    expect(checkNextNumber({ next: "559", confirmed: true }, { ...live, next_number: 570 }, []).ok).toBe(false);
    expect(highestKnown(awaiting, [entry(553), entry(556)])).toBe(559);
  });

  it("registers a historic reference without touching the sequence, and refuses collisions and numbers not yet reached", () => {
    expect(checkHistoric(historic, awaiting, [entry(553)])).toEqual({ ok: true, value: { year2: 26, number: 557, sector: "BUI", service: "TND", title: "Issued proposal", note: "", project_id: null } });
    expect(checkHistoric({ ...historic, number: "553" }, awaiting, [entry(553)]).ok).toBe(false);
    expect(checkHistoric({ ...historic, number: "560" }, live, []).ok).toBe(false);
    expect(checkHistoric({ ...historic, number: "0412", year2: "25" }, live, []).ok).toBe(true);
    expect(checkHistoric({ ...historic, title: "" }, awaiting, []).ok).toBe(false);
    expect(checkHistoric({ ...historic, title: "", project_id: "p1" }, awaiting, []).ok).toBe(true);
    expect(checkHistoric({ ...historic, sector: "ZZZ" }, awaiting, []).ok).toBe(false);
  });

  it("lists what to review before go-live", () => {
    const items = reviewItems(awaiting, [entry(553, { project_id: "p3" })], [{ id: "p3", reference: "ERC-26-0553-BUI-TND", number_id: "n553" }, { id: "p9", reference: "ERC-0004", number_id: null }]);
    expect(items.map((i) => i.kind)).toEqual(["unnumbered", "unconfirmed"]);
    expect(reviewItems(live, [], [])).toEqual([]);
  });

  it("finds a project by its former reference", () => {
    expect(referenceMatches("erc-0001", "ERC-26-0556-BUI-TND", ["ERC-0001"])).toBe(true);
    expect(referenceMatches("erc-0002", "ERC-26-0556-BUI-TND", ["ERC-0001"])).toBe(false);
    const rows = [{ reference: "ERC-26-0556-BUI-TND", name: "York Central – Plots E1–E3", status: "active" as const, client_id: null, aliases: ["ERC-0001"] },
      { reference: "ERC-26-0553-BUI-TND", name: "ITH", status: "active" as const, client_id: null, aliases: ["ERC-0003"] }];
    expect(filterProjects(rows, { search: "ERC-0001" }).map((r) => r.reference)).toEqual(["ERC-26-0556-BUI-TND"]);
    expect(filterProjects(rows, { search: "0553" }).map((r) => r.name)).toEqual(["ITH"]);
  });
});
