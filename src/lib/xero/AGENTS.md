# Xero connection rules

- Gated steps (start, callback, choose, refresh) check `XERO_RELEASE` first, then `finance_admin`, then policy acceptance; disconnect is never gated, so a connection can always be removed.
- Every call to Xero goes through `metered()` in `xero.server.ts`, so it is counted before it is sent; missing database controls refuse rather than run unmetered.
- AI code never names Xero, cash or invoice sources (`riverSourceAllowed` in `domain/river/access.ts`), because Xero's terms forbid giving API data to models.
- Audit lines carry codes and counts only; never log or store what Xero or the caller sent.
- The restricted pilot lives only in `xero-pilot.*` and `xero/pilot.ts` (own switch, exact-id allowlist, own server-only tables); it stores no financial data and never touches the ordinary Xero tables, because preview and published share one backend.
- The pilot has its own notice (`xero-pilot.policy.server.ts`, versions named `pilot-…`) and its own acceptance store; pilot code never reads `xero_gate` for acceptance or calls `record_xero_assent`, and ordinary code never names the pilot, so accepting one text can never unlock the other flow. Editing the published pilot wording un-publishes it until a new version row is added for the business and accepted again; acceptances are written only by the server through `record_xero_pilot_assent()`.
