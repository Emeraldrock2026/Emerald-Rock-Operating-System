# Xero connection rules

- Gated steps (start, callback, choose, refresh) check `XERO_RELEASE` first, then `finance_admin`, then policy acceptance; disconnect is never gated, so a connection can always be removed.
- Every call to Xero goes through `metered()` in `xero.server.ts`, so it is counted before it is sent; missing database controls refuse rather than run unmetered.
- AI code never names Xero, cash or invoice sources (`riverSourceAllowed` in `domain/river/access.ts`), because Xero's terms forbid giving API data to models.
- Audit lines carry codes and counts only; never log or store what Xero or the caller sent.
