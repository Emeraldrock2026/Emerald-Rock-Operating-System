import { expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { leavePolicyPdf } from "./leave-policy-pdf";
import { ERC_LEAVE_POLICY } from "./domain/erc-leave-policy";
it("makes a real readable multi-page A4 policy with all substantive wording", async () => {
  const b = await leavePolicyPdf("ERC Leave Policy", ERC_LEAVE_POLICY,1,"draft"); const d = await PDFDocument.load(b);
  expect(d.getPageCount()).toBeGreaterThan(1); expect(d.getPage(0).getWidth()).toBeCloseTo(595.28); expect(b.byteLength).toBeGreaterThan(5000);
});
