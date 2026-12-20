/** A made-up frozen invoice copy for tests. */
export const SNAPSHOT = {
  invoice_number: "ZZT-00041", draft_reference: "DRAFT-0002", issue_date: "2026-12-18", due_date: "2027-01-01",
  business: { name: "ZZ Consulting", legal_name: "ZZ Consulting Ltd", address: "1 High Street\nYork YO1 1AA", company_number: "01234567", vat_number: "GB 000 0000 00", payment_details: "Sort code 00-00-00, account 00000000", terms: "Payment within 14 days" },
  bill_to: { client_name: "ZZ Acme Developments", address: "ZZ Acme Developments Ltd\n2 Low Street\nLeeds LS1 1AA" },
  project: { reference: "ZZ-26-0001-BUI-TND", name: "York Central" }, po_reference: "PO-9", period_from: "2026-11-30", period_to: "2026-12-01",
  lines: [{ date: "2026-11-30", person: "ZZ Employee", hours: 4, rate: 90, value: 360, narrative: "Survey of the programme" }, { date: "2026-12-01", person: "ZZ Employee", hours: 3, rate: 90, value: 270, narrative: "Report" }],
  expenses: [{ date: "2026-11-30", category: "travel", details: "Site visit taxi", amount: 55 }, { date: "2026-12-01", category: "travel", details: "Rail ticket", amount: 110 }],
  money: { labour: 630, expenses: 165, net: 795, vat_rate: 20, vat: 159, gross: 954 },
};
