import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { historyFor } from "@/components/river/river-chat";
import { excerpt } from "./domain/river/fixtures";
import type { RiverContext } from "./domain/programme-integrity/session";
import { riverSession, type RiverChatItem } from "./river-session";

const T = "00000000-0000-4000-8000-00000000f900", T2 = "00000000-0000-4000-8000-00000000f901";
const findings = (tenantId = T) => excerpt({ tenantId }) as unknown as RiverContext;
afterEach(() => riverSession.reset());

describe("River's in-memory session", () => {
  it("is never written to browser storage", () => {
    const src = readFileSync("src/lib/river-session.ts", "utf8") + readFileSync("src/components/river/river-chat.tsx", "utf8");
    expect(src).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
  });
  it("holds findings unshared until the person confirms, and lets them be removed", () => {
    riverSession.attach(T, "u1", findings());
    expect(riverSession.read(T, "u1").attachment).toMatchObject({ confirmed: false, label: "ZZ Hawthorn Quay MSCP Rev A" });
    riverSession.confirm(T, "u1");
    expect(riverSession.read(T, "u1").attachment?.confirmed).toBe(true);
    riverSession.detach(T, "u1");
    expect(riverSession.read(T, "u1").attachment).toBeNull();
  });
  it("refuses findings bound to a different business", () => {
    riverSession.attach(T2, "u1", findings(T));
    expect(riverSession.read(T2, "u1").attachment).toBeNull();
  });
  it("shows nothing to another person or business and drops what it held when one arrives", () => {
    riverSession.add(T, "u1", { role: "user", content: "private question" });
    riverSession.attach(T, "u1", findings());
    riverSession.setDraft(T, "u1", "half-typed");
    expect(riverSession.read(T, "u2")).toEqual({ items: [], attachment: null, draft: "" });
    expect(riverSession.read(T2, "u1")).toEqual({ items: [], attachment: null, draft: "" });
    riverSession.keepOnly(T, "u1");
    expect(riverSession.read(T, "u1").items).toHaveLength(1);
    riverSession.keepOnly(T2, "u1");
    expect(riverSession.read(T, "u1")).toEqual({ items: [], attachment: null, draft: "" });
  });
  it("is emptied by sign-out and by Clear chat, which keeps attached findings", () => {
    riverSession.add(T, "u1", { role: "user", content: "q" });
    riverSession.attach(T, "u1", findings());
    riverSession.clearChat(T, "u1");
    expect(riverSession.read(T, "u1")).toMatchObject({ items: [], draft: "", attachment: { confirmed: false } });
    riverSession.reset();
    expect(riverSession.read(T, "u1").attachment).toBeNull();
    expect(readFileSync("src/components/app/sign-out.ts", "utf8")).toContain("riverSession.reset()");
    expect(readFileSync("src/routes/__root.tsx", "utf8")).toMatch(/SIGNED_OUT"\) \{ queryClient\.clear\(\); riverSession\.reset\(\); integritySession\.reset\(\); \}/);
  });
  it("leaves a failed question out of what is sent next, so it is not asked twice", () => {
    const items: RiverChatItem[] = [
      { id: 1, role: "user", content: "first" }, { id: 2, role: "assistant", content: "answer" },
      { id: 3, role: "user", content: "failed question" }, { id: 4, role: "problem", content: "River couldn't answer just now." },
    ];
    expect(historyFor(items)).toEqual([{ role: "user", content: "first" }, { role: "assistant", content: "answer" }]);
    expect(historyFor(Array.from({ length: 60 }, (_, i) => ({ id: i, role: "user" as const, content: `q${i}` })))).toHaveLength(23);
  });
});
