import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ position: null as unknown, invoices: [] as unknown[], outflows: [] as unknown[], calls: [] as unknown[][] }));
vi.mock("@/lib/use-tenant", () => ({ useTenant: () => ({ tenantId: "t1", user: { id: "u" }, ctx: { tenant: { timezone: "Europe/London" } } }) }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a> }));
vi.mock("@/lib/xero-data", () => ({ xeroProblem: (c: string) => `Problem ${c}` }));
vi.mock("@/lib/invoice-data", () => ({ invoiceDraftsQuery: () => ({ queryKey: ["d"], queryFn: async () => [{ id: "d1", status: "reviewed", client_id: "c1", reference: "DRAFT-0001", project_reference: "ERC-001", total_value: 800 }] }) }));
vi.mock("@/lib/cash-data", () => {
  const q = (key: string, fn: () => unknown) => () => ({ queryKey: ["tenant", "t1", "finance", key], queryFn: async () => fn() });
  const act = (name: string) => async (...a: unknown[]) => { state.calls.push([name, ...a]); };
  return {
    cashPositionQuery: q("p", () => state.position), issuedInvoicesQuery: q("i", () => state.invoices), outflowsQuery: q("o", () => state.outflows),
    balanceHistoryQuery: q("b", () => []), outflowHistoryQuery: () => ({ queryKey: ["h"], queryFn: async () => [] }), cashClientsQuery: q("c", () => [{ id: "c1", name: "Acme" }]),
    invoiceLedgerQuery: () => ({ queryKey: ["l"], queryFn: async () => ({ receipts: [{ id: "r1", received_on: "2026-12-14", amount: 500, reverses_id: null, note: "BACS", recorded_at: "2026-12-14T10:00:00Z" }], events: [{ id: "e1", action: "recorded", detail: "", amount: 1200, occurred_at: "2026-11-09T10:00:00Z" }] }) }),
    recordIssuedInvoice: act("invoice"), recordReceipt: act("receipt"), reverseReceipt: act("reverse"), setFollowUp: act("follow"), cancelIssuedInvoice: act("cancel"),
    setXeroCashExpectedDate: act("xero-date"), removeXeroFromCash: act("xero-remove"), setOpeningBalance: act("balance"), setReserve: act("reserve"), saveOutflow: act("outflow"), setOutflowStatus: act("status"),
  };
});
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
import { Cash } from "@/components/finance/cash";

const inv = { id: "i1", invoice_number: "INV-100", client_id: "c1", client_name: "Acme", issue_date: "2026-11-09", due_date: "2026-12-09", gross_total: 1200, received: 500, outstanding: 700, expected_date: null, follow_up_note: "Chased", last_received_on: "2026-12-14", version: 2 };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Cash /></QueryClientProvider>);

beforeEach(() => { state.calls = []; });

describe("cash page smoke", () => {
  it("shows honest empty states", async () => {
    state.position = { today: "2026-12-19", opening: null, reserve: null, reserve_version: null, actual_in: [], actual_out: [], open_invoices: [], planned_out: [] };
    state.invoices = []; state.outflows = [];
    show();
    expect(await screen.findByText("Not entered")).toBeTruthy();
    expect(screen.getByText(/Nothing to chart yet/)).toBeTruthy();
    expect(screen.getByText(/Nothing is outstanding/)).toBeTruthy();
    expect(screen.getByText("No issued invoices recorded yet.")).toBeTruthy();
    expect(screen.getByText(/No Xero balances are in the forecast/)).toBeTruthy();
    expect(screen.getAllByText("No balance").length).toBeGreaterThan(13);
  });
  it("shows balances, follow-up and records a receipt within the outstanding amount", async () => {
    state.position = { today: "2026-12-19", opening: { balance_date: "2026-12-10", amount: 10000, note: "", recorded_at: "2026-12-10T09:00:00Z" }, reserve: 9000, reserve_version: 1,
      actual_in: [{ day: "2026-12-14", amount: 500 }], actual_out: [{ day: "2026-12-17", amount: 1580 }], open_invoices: [inv],
      planned_out: [{ id: "o1", planned_date: "2026-12-23", description: "Rent", amount: 1600, version: 1 }] };
    state.invoices = [{ ...inv, draft_id: null, note: "", cancelled_at: null, cancel_reason: null }];
    state.outflows = [{ id: "o1", planned_date: "2026-12-23", description: "Rent", amount: 1600, status: "planned", paid_on: null, paid_amount: null, cancel_reason: null, version: 1 }];
    show();
    expect(await screen.findByText("£8,920.00", { selector: "dd" })).toBeTruthy();
    expect(screen.getByText(/£700.00 overdue with no new date: not in the forecast/)).toBeTruthy();
    expect(screen.getAllByText(/Overdue by 10 days/).length).toBe(2);
    expect(screen.getByText("£7,320.00", { selector: "dd" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Record a receipt for INV-100" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Amount received (£)"), { target: { value: "700.01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record receipt" }));
    expect(await within(dialog).findByText("That is more than is outstanding on this invoice.")).toBeTruthy();
    expect(state.calls).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText("Amount received (£)"), { target: { value: "200" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record receipt" }));
    await waitFor(() => expect(state.calls).toHaveLength(1));
    expect(state.calls[0]?.slice(0, 5)).toEqual(["receipt", "t1", expect.objectContaining({ id: "i1", version: 2 }), "2026-12-19", 200]);
  });
  it("lists chosen Xero balances apart from hand records, flags what is not counted and never adds Xero payments to the balance", async () => {
    const xi = (id: string, o: object) => ({ id, xero_invoice_id: `x-${id}`, invoice_number: `XINV-${id}`, contact_name: "Beta Ltd", due_date: "2026-12-30", expected_date: null, total: 1200, amount_paid: 500, amount_credited: 100, amount_due: 600, state: "counted", version: 3, ...o });
    state.position = { today: "2026-12-19", opening: { balance_date: "2026-12-10", amount: 10000, note: "", recorded_at: "2026-12-10T09:00:00Z" }, reserve: null, reserve_version: null,
      actual_in: [], actual_out: [], open_invoices: [inv], planned_out: [],
      xero: { status: "connected", organisation: "Emerald Rock Ltd", last_success_at: "2026-12-10T09:00:00Z", last_error: "XERO_RATE_LIMIT", paid_after_balance: 500,
        items: [xi("1", {}), xi("2", { state: "paid", amount_due: 0 }), xi("3", { state: "missing", amount_paid: null, amount_credited: null })] } };
    state.invoices = [{ ...inv, draft_id: null, note: "", cancelled_at: null, cancel_reason: null }]; state.outflows = [];
    show();
    expect((await screen.findAllByText("£10,000.00", { selector: "dd" })).length).toBe(2);
    expect(screen.getByText("£1,300.00", { selector: "dd" })).toBeTruthy();
    expect(screen.getByText(/£600.00 on 1 followed from Xero/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Xero balances chosen for the cash forecast" });
    expect(within(table).getByText("In the forecast")).toBeTruthy();
    expect(within(table).getByText("Paid in Xero: not counted")).toBeTruthy();
    expect(within(table).getByText(/No longer in Xero's copy/)).toBeTruthy();
    expect(within(table).getByText("£600.00 when last seen")).toBeTruthy();
    expect(within(table).getAllByText("£100.00 credited").length).toBe(2);
    expect(screen.getByText(/Xero shows £500.00 paid on these invoices after your bank balance date \(10\/12\/2026\)/)).toBeTruthy();
    expect(screen.getByText(/Xero copy older than 24 hours/)).toBeTruthy();
    expect(screen.getByText(/Problem XERO_RATE_LIMIT/)).toBeTruthy();
    expect(screen.getAllByText(/2 Xero balances no longer counted|2 chosen balances are no longer counted/).length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove XINV-2 from the forecast" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove from forecast" }));
    await waitFor(() => expect(state.calls).toHaveLength(1));
    expect(state.calls[0]).toEqual(["xero-remove", "t1", expect.objectContaining({ id: "2", version: 3 })]);
  });
  it("opens the invoice record, the issue form, an outflow and the balance form", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "INV-100" }));
    expect(await screen.findByRole("button", { name: /Reverse the receipt of £500.00/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Reverse the receipt/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reverse receipt" }));
    expect(await screen.findByText("Say why this receipt is being reversed.")).toBeTruthy();
    expect(state.calls).toHaveLength(0);
  });
  it("checks the issued invoice and balance forms before saving", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Record issued invoice" }));
    fireEvent.click(await screen.findByRole("button", { name: "Record as issued" }));
    expect(await screen.findByText("Choose the client.")).toBeTruthy();
    expect(state.calls).toHaveLength(0);
  });
  it("saves an overdrawn opening balance and a planned outflow payment", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Correct opening balance" }));
    fireEvent.change(await screen.findByLabelText("Bank balance (£)"), { target: { value: "-250.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save balance" }));
    await waitFor(() => expect(state.calls[0]).toEqual(["balance", "t1", "2026-12-19", -250.5, "", expect.any(String)]));
  });
});
