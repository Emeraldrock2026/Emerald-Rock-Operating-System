import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { financeKey } from "@/lib/finance-data";
import type { XeroInvoice, XeroPayment } from "@/lib/domain/xero-sync";

/**
 * What the browser may read about Xero: the connection's state and the read-only copies, all refused by the
 * database unless the person is the business's verified owner (and an Owner/Admin with Commercial on). Tokens live in tables no signed-in user can read.
 */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
export const xeroKey = (tenantId: string) => [...financeKey(tenantId), "xero"] as const;

export interface XeroConnection {
  status: "pending" | "connected" | "reauthorise"; organisation: string | null; candidates: { xeroTenantId: string; name: string; verified: boolean; existing: boolean }[]; scopes: string;
  authorisedAt: string; currentRunId: string | null; lastSuccessAt: string | null; lastError: string | null; lastErrorAt: string | null;
}

/** null = this business has no Xero connection. */
export const xeroConnectionQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...xeroKey(tenantId), "connection"],
    ...PRIVATE,
    queryFn: async (): Promise<XeroConnection | null> => {
      const { data, error } = await supabase.from("xero_connections")
        .select("status, xero_tenant_name, candidates, scopes, authorised_at, current_run_id, last_success_at, last_error, last_error_at").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const raw = Array.isArray(data.candidates) ? data.candidates : [];
      return {
        status: data.status as XeroConnection["status"], organisation: data.xero_tenant_name,
        candidates: raw.flatMap((c) => { const r = c as Record<string, unknown> | null; return r && typeof r["xero_tenant_id"] === "string" ? [{ xeroTenantId: r["xero_tenant_id"], name: typeof r["name"] === "string" ? r["name"] : "", verified: r["verified"] === true, existing: r["existing"] !== false }] : []; }),
        scopes: data.scopes, authorisedAt: data.authorised_at, currentRunId: data.current_run_id, lastSuccessAt: data.last_success_at, lastError: data.last_error, lastErrorAt: data.last_error_at,
      };
    },
  });

export interface XeroCopy { invoices: XeroInvoice[]; payments: XeroPayment[]; skippedOtherCurrency: number; paidSince: string | null }

/** The complete copy from the last successful refresh. Rows from an unfinished refresh are never read. */
export const xeroCopyQuery = (tenantId: string, runId: string) =>
  queryOptions({
    queryKey: [...xeroKey(tenantId), "copy", runId],
    ...PRIVATE,
    queryFn: async (): Promise<XeroCopy> => {
      const run = await supabase.from("xero_sync_runs").select("skipped_other_currency, paid_since").eq("tenant_id", tenantId).eq("id", runId).eq("status", "complete").maybeSingle();
      if (run.error) throw run.error;
      const invoices = await readAllPages((a, b) => supabase.from("xero_invoice_snapshots")
        .select("xero_invoice_id, invoice_number, contact_name, status, issue_date, due_date, total, amount_paid, amount_credited, amount_due")
        .eq("tenant_id", tenantId).eq("run_id", runId).order("due_date").order("id").range(a, b));
      const payments = await readAllPages((a, b) => supabase.from("xero_payment_snapshots").select("xero_payment_id, xero_invoice_id, payment_date, amount, reference")
        .eq("tenant_id", tenantId).eq("run_id", runId).order("payment_date").order("id").range(a, b));
      return {
        invoices: invoices.map((i) => ({ ...i, status: i.status as XeroInvoice["status"], total: Number(i.total), amount_paid: Number(i.amount_paid), amount_credited: Number(i.amount_credited), amount_due: Number(i.amount_due) })),
        payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
        skippedOtherCurrency: run.data?.skipped_other_currency ?? 0, paidSince: run.data?.paid_since ?? null,
      };
    },
  });

/** Plain words for each failure code. Codes carry no token, secret or reply from Xero. */
const XERO_PROBLEM: Record<string, string> = {
  NOT_AUTHORISED: "Only the verified owner of this business, as an Owner/Admin with Commercial switched on, can use the Xero connection.",
  XERO_NOT_CONFIGURED: "Xero isn't set up for this app yet. Follow the setup steps in Settings > Xero.",
  XERO_ALREADY_CONNECTED: "This business is already connected to a Xero organisation. Disconnect it first to connect another.",
  XERO_STATE_INVALID: "That Xero sign-in link wasn't started by you for this business, or was already used. Start again from Settings > Xero.",
  XERO_STATE_EXPIRED: "That Xero sign-in took longer than 10 minutes. Start again from Settings > Xero.",
  XERO_NO_ORGANISATION: "No Xero organisation was ticked during sign-in, so nothing was connected.",
  XERO_NOT_PENDING: "There is no Xero sign-in waiting for an organisation to be chosen. Refresh the page.",
  XERO_ORGANISATION_NOT_AUTHORISED: "That organisation wasn't authorised in this sign-in.",
  XERO_NOT_CONNECTED: "This business isn't connected to Xero.",
  XERO_REAUTHORISE: "Xero no longer accepts this connection. Disconnect and connect again in Settings > Xero.",
  XERO_CLIENT_REJECTED: "Xero rejected this app's client ID or secret. Check them in the project's secrets.",
  XERO_FORBIDDEN: "Xero refused the request. The connection may lack permission to read invoices or payments.",
  XERO_RATE_LIMIT: "Xero is limiting requests at the moment. Wait a few minutes and refresh again.",
  XERO_UNREACHABLE: "Xero couldn't be reached. Nothing was changed; try again shortly.",
  XERO_TOO_MANY: "There are more records in Xero than one refresh can read, so nothing was replaced.",
  XERO_SYNC_SUPERSEDED: "The connection changed while refreshing, so nothing was replaced.",
  XERO_BUSY: "Another refresh is using the connection. Try again in a moment.",
  XERO_UNLINK_FAILED: "Xero didn't confirm that the other organisations were unlinked, so nothing was connected. Choose the organisation again in a few minutes.",
  XERO_NOT_RELEASED: "The Xero connection has not been released for use yet, so nothing was sent to Xero.",
  XERO_WRONG_ADDRESS: "The Xero connection is released for the dedicated preview address only, and this page was not opened there. Nothing was sent to Xero.",
  XERO_CONTROLS_MISSING: "The safeguards the Xero connection relies on are not in place yet, so nothing was sent to Xero.",
  XERO_POLICY_DRAFT: "The privacy notice and terms are still a draft, so they can't be accepted yet.",
  XERO_POLICY_UNPUBLISHED: "There is no published privacy notice and terms to accept yet.",
  XERO_ASSENT_REQUIRED: "Accept the privacy notice and terms in Settings > Xero first.",
  XERO_IDENTITY_MISSING: "The verified person, business and Xero organisation are not all saved as server settings, so the connection stays closed. Nothing was sent to Xero.",
  XERO_NOT_NAMED: "The Xero connection is limited to one named owner in one verified business. Nothing was sent to Xero.",
  XERO_ORGANISATION_MISMATCH: "That is not the Xero organisation verified for this business, so nothing was kept or read. Sign in again and tick only this business's own organisation.",
  XERO_COOLDOWN: "It is too soon to ask Xero again. Wait a few minutes; nothing was sent.",
  XERO_PILOT_PREVIEW_ONLY: "The restricted pilot works only at the preview address registered with Xero. Nothing was sent to Xero.",
  XERO_PILOT_CONFLICT: "The restricted pilot is closed while the ordinary Xero connection is switched on or in use. Nothing was sent to Xero.",
  XERO_PILOT_NOT_CONFIGURED: "The named person, business and Xero organisation for the pilot are not all saved yet, so nothing was sent to Xero.",
  XERO_PILOT_NOT_ALLOWED: "The restricted pilot is limited to one named person in one named business. Nothing was sent to Xero.",
  XERO_PILOT_STORE_MISSING: "The pilot's server-only storage is not in the database yet, so nothing was sent to Xero.",
  XERO_PILOT_ORGANISATION_MISMATCH: "The Xero organisation was not the one named for this pilot, so nothing was kept and the sign-in was handed back to Xero.",
  XERO_PILOT_OTHER_ORGANISATION: "This Xero user has already linked another organisation to this app, so nothing was kept. Remove this app under Connected apps in Xero for that organisation, then start again.",
  XERO_PILOT_POLICY_STORE_MISSING: "The pilot's own notice and acceptance storage is not in the database yet, so nothing was recorded or sent to Xero.",
  XERO_PILOT_POLICY_DRAFT: "The pilot's notice and terms are still a draft, so they can't be accepted or relied on yet.",
  XERO_PILOT_POLICY_UNPUBLISHED: "The pilot's notice and terms are not published for this business in this wording, so nothing was recorded or sent to Xero.",
  XERO_PILOT_POLICY_CHANGED: "The pilot's notice and terms changed after this page was opened. Reload, read the current version and accept that one.",
  XERO_PILOT_ASSENT_REQUIRED: "Read and accept the pilot's own notice and terms in Settings > Xero first. Accepting the ordinary connection's terms does not count.",
  XERO_PNL_NOT_RELEASED: "Reading Profit & Loss from Xero has not been switched on yet, so nothing was sent to Xero.",
  XERO_PNL_CONTROLS_MISSING: "The safeguards Profit & Loss relies on are not in place, so nothing was sent to Xero or shown.",
  XERO_PNL_NOTICE_DRAFT: "The Profit & Loss notice is still awaiting review, so it can't be accepted or relied on yet.",
  XERO_PNL_NOTICE_UNPUBLISHED: "The Profit & Loss notice is not published for this business in this wording, so nothing was recorded or sent to Xero.",
  XERO_PNL_ASSENT_REQUIRED: "Read and accept the Profit & Loss notice first. Accepting the connection's own notice does not count.",
  XERO_PNL_ALREADY_GRANTED: "Xero has already granted the Profit & Loss permission for this connection.",
  XERO_PNL_PERMISSION_MISSING: "Xero has not granted the Profit & Loss permission for this connection, so nothing was read.",
  XERO_PNL_SCOPE_DECLINED: "Xero did not grant every permission needed, so nothing from that sign-in was kept.",
  XERO_PNL_OTHER_USER: "That sign-in was by a different Xero user from the one who made the connection, so nothing from it was kept.",
  XERO_PNL_FORBIDDEN: "Xero refused the Profit and Loss report. The permission may not be available to this app or this Xero user.",
  XERO_PNL_UNREADABLE: "Xero's reply was not a Profit and Loss report this screen can read, so no figures are shown.",
  XERO_PNL_PERIOD: "Those dates can't be read: choose a period that has started, ends no later than today and covers at most 365 days.",
  XERO_READ_FAILED: "Xero couldn't complete that request. Nothing was changed; try again shortly.",
  XERO_UNCONFIRMED: "Xero didn't confirm the removal.",
  XERO_DAILY_BUDGET: "Today's allowance of requests to Xero for this business is used up. Try again tomorrow; nothing was sent.",
};
export const xeroProblem = (code: string | null | undefined): string => (code && XERO_PROBLEM[code]) || "Xero couldn't complete that. Nothing was changed; try again shortly.";
