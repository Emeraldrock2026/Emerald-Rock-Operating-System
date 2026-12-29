/**
 * Reading Xero's Profit & Loss: one extra read-only permission, asked for only by the owner's own opt-in step, with
 * its own notice, its own acceptance and its own switch. Pure rules only: no network, no database, no environment read.
 *
 * The ordinary connection is never widened silently: its sign-in keeps asking for exactly XERO_SCOPES, and the
 * ordinary notice, its acceptances and the invoice and payment copies are not touched by anything here. Accepting
 * this notice never counts for the ordinary connection or the restricted pilot, and theirs never count here.
 */
import { XERO_AUTHORISE_URL, XERO_SCOPES, xeroReleaseMode, type TokenSet, type XeroConfig, type XeroOrganisation } from "@/lib/xero/oauth";
import { sameId } from "@/lib/xero/identity";
import type { XeroPolicy } from "@/lib/xero/policy";

/** The one permission added. Read-only, Profit & Loss report only; no wider report or accounting scope. */
export const XERO_PNL_SCOPE = "accounting.reports.profitandloss.read";
export const XERO_PNL_SCOPES = `${XERO_SCOPES} ${XERO_PNL_SCOPE}`;
/** Sign-in states started for this permission carry this prefix, so the callback can never mistake one flow for the other. */
export const XERO_PNL_STATE_PREFIX = "pnl.";
/** Its own switch, on top of the ordinary release: off unless set, and never open where the ordinary connection is closed. */
export const XERO_PNL_RELEASE_SETTING = "XERO_PNL_RELEASE";
export const pnlReleased = (setting: string | undefined, ordinaryOpen: boolean): boolean => ordinaryOpen && xeroReleaseMode(setting) !== "off";

export const hasPnlScope = (scopes: string | readonly string[] | null | undefined): boolean =>
  (typeof scopes === "string" ? scopes.split(/\s+/) : scopes ?? []).includes(XERO_PNL_SCOPE);

export function pnlAuthoriseUrl(cfg: Pick<XeroConfig, "clientId" | "redirectUri">, state: string): string {
  const q = new URLSearchParams({ response_type: "code", client_id: cfg.clientId, redirect_uri: cfg.redirectUri, scope: XERO_PNL_SCOPES, state });
  return `${XERO_AUTHORISE_URL}?${q.toString()}`;
}

export const XERO_REPORT_URL = "https://api.xero.com/api.xro/2.0/Reports/ProfitAndLoss";
/** Accrual basis, Xero's standard layout, one period. Dates are date-only strings. */
export function pnlReportUrl(from: string, to: string): string {
  return `${XERO_REPORT_URL}?${new URLSearchParams({ fromDate: from, toDate: to, standardLayout: "true", paymentsOnly: "false" }).toString()}`;
}

export type PnlConsentProblem = "XERO_PNL_SCOPE_DECLINED" | "XERO_PNL_OTHER_USER" | "XERO_ORGANISATION_MISMATCH";
/**
 * Whether the sign-in Xero just returned may replace the stored one. All of these must hold, or the stored sign-in is
 * kept exactly as it was: every permission the working connection relies on is still granted, the new one was
 * granted, it is the same Xero user as before, and the verified organisation was ticked in this very sign-in on the
 * same link the connection already uses.
 */
export function pnlConsentProblem(tokens: Pick<TokenSet, "scopes" | "xeroUserId">, granted: readonly XeroOrganisation[],
  stored: { xeroUserId: string | null; xeroTenantId: string | null; connectionId: string | null }, verifiedOrganisationId: string): PnlConsentProblem | null {
  if (!XERO_PNL_SCOPES.split(" ").every((s) => tokens.scopes.includes(s))) return "XERO_PNL_SCOPE_DECLINED";
  if (!stored.xeroUserId || tokens.xeroUserId !== stored.xeroUserId) return "XERO_PNL_OTHER_USER";
  const hit = granted.find((o) => sameId(o.xeroTenantId, verifiedOrganisationId));
  if (!hit || !sameId(stored.xeroTenantId, verifiedOrganisationId) || hit.connectionId !== stored.connectionId) return "XERO_ORGANISATION_MISMATCH";
  return null;
}

/* ---------- The Profit & Loss notice: separate wording, separate versions (pnl-...), separate acceptance ---------- */

/**
 * STATUS: AWAITING DAN'S REVIEW. Not published, not accepted, and no version is recorded in the database, so nothing
 * can be read. Publication needs Dan's instruction, then: status "published" here and one row for the business in
 * xero_pnl_policy_versions with this version and fingerprint (docs/xero/profit-and-loss.md). Any change to the wording
 * changes the fingerprint and needs a new version and a fresh acceptance.
 */
export const XERO_PNL_POLICY: XeroPolicy = {
  version: "pnl-2026-12-29",
  status: "awaiting-approval",
  title: "Xero Profit & Loss (Read-Only): Additional Notice And Terms",
  sections: [
    { heading: "1. What This Adds", paragraphs: [
      "This notice covers one further use of the read-only Xero connection in Emerald Rock OS: Finance > Profit & Loss. It is operated by EMERALD ROCK CONSULTANCY LIMITED (ERC), company number 16985953, for its own internal use. It adds to the notice for the ongoing Xero connection, which stays in force unchanged and must also have been accepted; it does not replace it. Accepting this notice is not acceptance of that one or of the restricted trial's notice, and accepting either of those is not acceptance of this.",
      "It is limited to the same one account (the Owner, Daniel Thorpe), ERC's own business in Emerald Rock OS and ERC's own Xero organisation, checked on the server and in the database in the same way. Other Owner/Admins, managers and employees cannot open it or see anything from it.",
      "Publishing or accepting this notice does not switch the feature on and does not ask Xero for anything. Switching on is a separate decision by ERC, and the extra permission is requested from Xero only when you choose Add Profit & Loss Permission yourself.",
    ] },
    { heading: "2. What Is Read From Xero, And When", paragraphs: [
      "One further read-only permission is used: accounting.reports.profitandloss.read. It allows this app to read Xero's Profit and Loss report and nothing else. It does not allow reading bank transactions, the balance sheet, payroll, bills, contacts or journals, and it allows no change of any kind in Xero.",
      "The app asks Xero for the Profit and Loss report only when you press Refresh From Xero on the Profit & Loss screen: once for the dates you chose and once for the comparison dates, on the accrual basis and in Xero's standard layout. There is no scheduled or background reading. Each request is counted against the same daily allowance as the rest of the connection before it is sent.",
      "Xero's reply contains the report's section headings, account names, Xero's identifiers for those accounts and the amount for each, with Xero's own totals. Account names are whatever ERC has called its accounts in Xero; if an account is named after a person, that name is read.",
    ] },
    { heading: "3. Why It Is Read", paragraphs: [
      "Purpose: so the Owner can see ERC's own reported profit or loss, revenue, costs and margin for a period, how they changed against a comparison period and which accounts moved most. The figures are Xero's. The app checks that the account lines add up to Xero's net profit and says so when they do not; it does not adjust them, add tax that is not in the report, or combine them with payroll, rates, timesheets, work in progress, expenses or invoices held in Emerald Rock OS.",
      "Lawful basis and roles are as stated by ERC in the notice for the ongoing connection. This notice reports ERC's own decision to use the report for internal management; it is not legal advice and records no independent legal review.",
    ] },
    { heading: "4. What Is Stored, And Who Sees It", paragraphs: [
      "The report is not stored. It is read on request, passed to your browser and held only in the open page; closing or reloading the page discards it. It is not written to the database, to a file, to browser storage or to a log, and it is not copied into any other part of Emerald Rock OS.",
      "Stored: your acceptance of this notice (your account identifier, the business identifier, the version, a fingerprint of the wording and the time), the permissions Xero granted, and one audit line for each step (acceptance, asking Xero for the permission, each read) holding the business and account identifiers, the step, a short outcome code, the number of requests and the time. The audit trail has no free-text field and holds no account name, amount or Xero identifier.",
      "The explanation headed River's Reading on the screen is produced by fixed rules in the page from the figures shown. No AI model is called, and the report is never given to River chat or to any AI feature, prompt, provider or log.",
    ] },
    { heading: "5. Adding And Removing The Permission", paragraphs: [
      "Adding the permission sends you to Xero to approve it. If you cancel, tick a different organisation, sign in as a different Xero user or Xero does not grant it, nothing is kept from that attempt and the existing connection, its stored copy of invoices and payments and the cash forecast are left exactly as they were.",
      "Xero does not allow a single permission to be removed from a connection. To withdraw it, disconnect in Settings > Xero, which removes the whole connection as described in the notice for the ongoing connection, and connect again without adding it. The record that you accepted this version remains as history.",
      "Any change to this wording is a new version; the Profit & Loss screen then cannot read from Xero until you have accepted the new version yourself.",
    ] },
  ],
};

export type PnlAssentProblem = "XERO_PNL_CONTROLS_MISSING" | "XERO_PNL_NOTICE_DRAFT" | "XERO_PNL_NOTICE_UNPUBLISHED" | "XERO_PNL_ASSENT_REQUIRED";
/** Acceptance counts only for a published text with no open item that is exactly the one the database lists for the business. */
export function pnlAssentProblem(policy: XeroPolicy, sha256: string, gate: { policyVersion: string | null; contentSha256: string | null; assented: boolean } | null): PnlAssentProblem | null {
  if (!gate) return "XERO_PNL_CONTROLS_MISSING";
  if (policy.status !== "published" || !/^pnl-/.test(policy.version) || policy.sections.some((s) => s.paragraphs.some((p) => /\[[^\]]+\]/.test(p)))) return "XERO_PNL_NOTICE_DRAFT";
  if (!gate.policyVersion || gate.policyVersion !== policy.version || gate.contentSha256 !== sha256) return "XERO_PNL_NOTICE_UNPUBLISHED";
  return gate.assented ? null : "XERO_PNL_ASSENT_REQUIRED";
}
