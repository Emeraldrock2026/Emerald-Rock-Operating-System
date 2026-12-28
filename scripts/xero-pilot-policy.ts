/**
 * Review copy and publication statement for the restricted Xero pilot's own notice and terms.
 *   bun scripts/xero-pilot-policy.ts            prints version, status, fingerprint, open items and the publication statement
 *   bun scripts/xero-pilot-policy.ts --write    also rewrites docs/xero/drafts/pilot-notice-and-terms.md from the code
 * It reads nothing but the wording in the code, connects to nothing and publishes nothing.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { XERO_PILOT_POLICY, xeroPilotPolicyOpenItems, xeroPilotPolicySha256 } from "../src/lib/xero-pilot.policy.server";

export const PILOT_REVIEW_PATH = "docs/xero/drafts/pilot-notice-and-terms.md";
export function pilotReviewBody(): string {
  return XERO_PILOT_POLICY.sections.map((s) => `## ${s.heading}\n\n${s.paragraphs.join("\n\n")}`).join("\n\n");
}
export async function pilotReviewCopy(): Promise<string> {
  const sha = await xeroPilotPolicySha256();
  const draft = XERO_PILOT_POLICY.status !== "published";
  const banner = draft
    ? `> **DRAFT FOR DAN'S REVIEW - NOT IN FORCE.** Version ${XERO_PILOT_POLICY.version}, status \`${XERO_PILOT_POLICY.status}\`, scope \`${XERO_PILOT_POLICY.scope}\`.
> This wording is a proposal for the restricted, preview-only pilot alone. It is not legal advice, has not been reviewed
> by a solicitor and has been accepted by nobody. The server refuses to record acceptance while the status is \`draft\`.`
    : `> **PUBLISHED FOR EMERALD ROCK CONSULTANCY ONLY, ON DAN'S INSTRUCTION.** Version ${XERO_PILOT_POLICY.version}, status \`${XERO_PILOT_POLICY.status}\`, scope \`${XERO_PILOT_POLICY.scope}\`.
> For the restricted, preview-only pilot alone. It reports ERC's own lawful-basis decision; it is not legal advice and
> records no independent legal review. Publication is not use: the pilot is switched off and publishing recorded
> nobody's acceptance. It is in force for a person only once the same version and fingerprint are registered for the
> business in the pilot's own store and that person has accepted it themselves. Any edit to the wording changes the
> fingerprint and un-publishes it until the new version is registered and accepted again.`;
  return `# ${XERO_PILOT_POLICY.title}

${banner}
> It is separate from the ordinary connection's own notice (\`full-integration-notice-and-terms.md\`), which is published separately.
>
> Fingerprint of this exact wording (SHA-256): \`${sha}\`

The text below is generated from \`src/lib/xero-pilot.policy.server.ts\`, which is what the app shows; a test fails if the two differ. To change the wording, edit that file and run \`bun scripts/xero-pilot-policy.ts --write\`.

${pilotReviewBody()}
`;
}
/** The one data statement that publishes this wording for one business. It does nothing if that business does not exist. */
export async function pilotPublicationStatement(businessId = "<XERO_PILOT_BUSINESS_ID>"): Promise<string> {
  return `insert into public.xero_pilot_policy_versions (version, tenant_id, content_sha256)\nselect '${XERO_PILOT_POLICY.version}', t.id, '${await xeroPilotPolicySha256()}' from public.tenants t where t.id = '${businessId}';`;
}

if (import.meta.main) {
  const open = xeroPilotPolicyOpenItems();
  console.log(`version: ${XERO_PILOT_POLICY.version}\nstatus: ${XERO_PILOT_POLICY.status}\nfingerprint: ${await xeroPilotPolicySha256()}\nopen items: ${open.length}`);
  for (const o of open) console.log(`  - ${o}`);
  console.log(`\nPublication statement (only on Dan's instruction, with status "published" and no item open):\n${await pilotPublicationStatement()}`);
  if (process.argv.includes("--write")) { writeFileSync(join(process.cwd(), PILOT_REVIEW_PATH), await pilotReviewCopy()); console.log(`\nwrote ${PILOT_REVIEW_PATH}`); }
}
