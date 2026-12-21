import { describe, expect, it } from "vitest";
import { indexWhereabouts, isPlaceCode, placeLabel, PLACES, weekAhead, whereChange, whereKey } from "./whereabouts";

describe("whereabouts", () => {
  it("offers exactly the six places asked for", () => {
    expect(PLACES.map((p) => p.label)).toEqual(["On site", "Remote", "Office", "Client's office", "Training centre", "Other"]);
    expect(isPlaceCode("client_office")).toBe(true);
    expect(isPlaceCode("pub")).toBe(false);
  });
  it("labels a place, with its detail when given, and never an unknown code", () => {
    expect(placeLabel("on_site")).toBe("On site");
    expect(placeLabel("other", " Leeds depot ")).toBe("Other: Leeds depot");
    expect(placeLabel("pub")).toBeNull();
  });
  it("sets, changes, clears or leaves a day alone", () => {
    expect(whereChange(undefined, "remote")).toEqual({ do: "set", place: "remote", detail: "" });
    expect(whereChange({ place: "remote", detail: "" }, "remote")).toEqual({ do: "none" });
    expect(whereChange({ place: "remote", detail: "" }, "office")).toEqual({ do: "set", place: "office", detail: "" });
    expect(whereChange({ place: "other", detail: "A" }, "other", "B")).toEqual({ do: "set", place: "other", detail: "B" });
    expect(whereChange({ place: "remote", detail: "" }, "")).toEqual({ do: "clear" });
    expect(whereChange(undefined, "")).toEqual({ do: "none" });
    expect(whereChange(undefined, "pub")).toEqual({ do: "none" });
  });
  it("caps the detail at 80 characters", () => {
    const c = whereChange(undefined, "other", "x".repeat(120));
    expect(c.do === "set" && c.detail.length).toBe(80);
  });
  it("indexes by person and day, and the week ahead crosses a week and year boundary", () => {
    const m = indexWhereabouts([{ employee_id: "a", day: "2026-12-21", place: "office", detail: "" }]);
    expect(m.get(whereKey("a", "2026-12-21"))?.place).toBe("office");
    expect(m.get(whereKey("b", "2026-12-21"))).toBeUndefined();
    expect(weekAhead("2026-12-29")).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]);
  });
});
