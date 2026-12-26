import { describe, expect, it } from "vitest";
import { isProse, titleCase } from "./title-case";

describe("Title Case for headings, menus, tabs, buttons and field labels", () => {
  it("starts every word with a capital, including short words", () => {
    expect(titleCase("New projects")).toBe("New Projects");
    expect(titleCase("Save and invite")).toBe("Save And Invite");
    expect(titleCase("Leave & absence")).toBe("Leave & Absence");
    expect(titleCase("Note (optional)")).toBe("Note (Optional)");
    expect(titleCase("Owner/admin only")).toBe("Owner/Admin Only");
  });
  it("never lowers a letter, so acronyms, brand names and references survive", () => {
    expect(titleCase("RFIs and VAT on Xero")).toBe("RFIs And VAT On Xero");
    expect(titleCase("Invite to OS")).toBe("Invite To OS");
    expect(titleCase("iOS app for ERC-26-0559-RES-PLN")).toBe("iOS App For ERC-26-0559-RES-PLN");
    expect(titleCase("McDONALD de la Cruz")).toBe("McDONALD De La Cruz");
  });
  it("leaves file names, email addresses, hyphenated second parts and unit letters alone", () => {
    expect(titleCase("Open programme.xer")).toBe("Open programme.xer");
    expect(titleCase("Sign in as sam@zz-example.test")).toBe("Sign In As sam@zz-example.test");
    expect(titleCase("Check-ins")).toBe("Check-ins");
    expect(titleCase("'s reflection")).toBe("'s Reflection");
    expect(titleCase("Entitlement (h)")).toBe("Entitlement (h)");
    expect(titleCase("8 h day")).toBe("8 h Day");
  });
  it("leaves sentences and long instructions as written", () => {
    for (const s of ["Nothing was sent. Try again.", "Choose a project, or carry on without one", "I confirm this is the accepted baseline for the same programme", "Hello, I'm River."]) {
      expect(isProse(s)).toBe(true);
      expect(titleCase(s)).toBe(s);
    }
    expect(isProse("Saving…")).toBe(false);
  });
  it("keeps spacing exactly and is safe to apply twice", () => {
    expect(titleCase("  Add  period ")).toBe("  Add  Period ");
    expect(titleCase(titleCase("Run check again"))).toBe("Run Check Again");
  });
});
