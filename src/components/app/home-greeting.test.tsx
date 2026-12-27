import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomeGreeting } from "./home-greeting";

const tenant = { id: "5ee27623-d3c2-4297-9129-01f24455bd09", brandColour: "#2F8C6C", accentColour: "#0B2B22" };
describe("Home artwork isolation", () => {
  it("decorates only the identified standard-branded Emerald Rock business", () => {
    const { container } = render(<HomeGreeting tenant={tenant}><h1>My Day</h1></HomeGreeting>);
    expect(screen.getByRole("heading", { name: "My Day" })).toBeTruthy();
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("");
    expect(container.querySelector("img")?.getAttribute("width")).toBe("1672");
    expect(container.querySelector("header")?.className).toContain("emerald-home-greeting");
  });
  it.each([null, { ...tenant, id: "another-business" }, { ...tenant, brandColour: "#123456" }, { ...tenant, accentColour: "#123456" }])("never decorates an unrelated, absent or custom-branded business", (other) => {
    const { container } = render(<HomeGreeting tenant={other}>Existing greeting</HomeGreeting>);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("header")?.className).toBe("mb-6");
  });
});