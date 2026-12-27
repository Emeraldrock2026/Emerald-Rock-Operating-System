/**
 * Review copy and publication statement for the ordinary (full, ongoing) Xero connection's notice and terms.
 *   bun scripts/xero-policy.ts            prints version, status, fingerprint, open items and the publication statement
 *   bun scripts/xero-policy.ts --write    also rewrites docs/xero/drafts/full-integration-notice-and-terms.md from the code
 * It reads nothing but the wording in the code, connects to nothing and publishes nothing.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { XERO_POLICY, xeroPolicyOpenItems, xeroPolicySha256 } from "../src/lib/xero/policy";

export const REVIEW_PATH = "docs/xero/drafts/full-integration-notice-and-terms.md";
export const reviewBody = (): string => XERO_POLICY.sections.map((s) => `## ${s.heading}\n\n${s.paragraphs.join("\n\n")}`).join("\n\n");
export async function reviewCopy(): Promise<string> {
  const sha = await xeroPolicySha256();
  const banner = XERO_POLICY.status === "published"
    ? `> **PUBLISHED ON DAN'S INSTRUCTION.** Version ${XERO_POLICY.version}, status \`published\`.
> It reports ERC's own lawful-basis decision; it is not legal advice and records no independent legal review. It is in
> force for a person only once the same version and fingerprint are recorded in the database and that person has
> accepted it themselves. Publication is not use: switching the connection on is a separate decision.`
    : `> **FINAL WORDING AWAITING DAN'S APPROVAL - NOT IN FORCE.** Version ${XERO_POLICY.version}, status \`${XERO_POLICY.status}\`.
> For the ordinary, ongoing read-only Xero connection (stored copy, Xero Reconciliation, chosen balances in the cash
> forecast). It reports ERC's own lawful-basis decision; it is not legal advice, has not been reviewed by a solicitor,
> does not claim that the app meets UK GDPR or Xero's requirements, and has been accepted by nobody. The server refuses
> to record acceptance until the status is \`published\` and the same version and fingerprint are in the database.`;
  return `# ${XERO_POLICY.title}

${banner}
> It is separate from the restricted preview trial's notice (\`pilot-notice-and-terms.md\`, version \`pilot-2026-12-27\`),
> which is unchanged. Neither counts for the other.
>
> Fingerprint of this exact wording (SHA-256): \`${sha}\`

The text below is generated from \`src/lib/xero/policy.ts\`, which is what the app shows; a test fails if the two differ. To change the wording, edit that file and run \`bun scripts/xero-policy.ts --write\`.

${reviewBody()}
`;
}
/** The one data statement that publishes this wording. Any earlier version stops counting, because the newest one is the one in force. */
export async function publicationStatement(): Promise<string> {
  return `insert into public.xero_policy_versions (version, content_sha256) values ('${XERO_POLICY.version}', '${await xeroPolicySha256()}');`;
}

if (import.meta.main) {
  const open = xeroPolicyOpenItems();
  console.log(`version: ${XERO_POLICY.version}\nstatus: ${XERO_POLICY.status}\nfingerprint: ${await xeroPolicySha256()}\nopen items: ${open.length}`);
  for (const o of open) console.log(`  - ${o}`);
  console.log(`\nPublication statement (only on Dan's instruction, after the status in the code is "published"):\n${await publicationStatement()}`);
  if (process.argv.includes("--write")) { writeFileSync(join(process.cwd(), REVIEW_PATH), await reviewCopy()); console.log(`\nwrote ${REVIEW_PATH}`); }
}
