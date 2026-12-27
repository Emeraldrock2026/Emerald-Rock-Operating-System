# Xero Connection: Security Incident Procedure

> **DRAFT FOR DAN'S REVIEW - NOT IN FORCE.** Prepared 27/12/2026. A proposal only: not legal advice, not reviewed by
> a solicitor, and not a statement that the app meets UK GDPR or Xero's requirements. Items in [square brackets] are
> unresolved.

## Who Is Responsible

- **Incident lead:** the Owner, Daniel Thorpe, Emerald Rock Consultancy Ltd.
- **Operational contact email:** [to be confirmed].
- **Deputy when the Owner is unavailable:** [to be confirmed; none named yet].

## What Counts As An Incident

Anything that has, or may have, exposed data read from Xero or the means of reading it:

- unauthorised access to the Xero copy (invoices, payments, chosen cash balances), the Xero connection or its tokens;
- exposure of `XERO_CLIENT_SECRET`, `XERO_TOKEN_KEY` or another project secret;
- an Owner/Admin account being taken over, or a person keeping access after they should have lost it;
- Xero data reaching a place it must never go: an AI feature or model provider, logs, an export, another business;
- loss of the device or account used to administer the project or the Xero developer app;
- notice from the hosting provider or from Xero of a breach affecting this project.

A suspected incident is treated as an incident until shown otherwise.

## Clock

The clock starts at **discovery**: the moment anyone at Emerald Rock first suspects it. Write that time down first.

| When | Action |
|---|---|
| At once | Contain (below). Do not wait for certainty. |
| Immediately, and in any event **within 24 hours of discovery** | Tell Xero at **api@support.xero.com**: a description of the incident and the plan to contain and mitigate it (Xero Developer Platform Terms, clause 15, read 27/12/2026). Xero's security requirements page also says to advise **api@xero.com** immediately of any breach or possible breach; send to both. |
| Within 72 hours of becoming aware, if personal data is affected | [UK GDPR: assess whether the ICO must be told and whether affected people must be told. The legal test, the 72-hour period and the route are to be verified separately before this procedure is adopted.] |
| After containment | Investigate, record, fix, review (below). |

Xero's terms say that when users or third parties are notified, Xero must not be mentioned unless Xero agrees in
writing or, for regulators, the law requires it.

## Contain

1. In Emerald Rock OS: Settings > Xero > **Disconnect** (always available; it asks Xero to remove the connection and revoke the token, and removes the stored tokens and copy).
2. In Xero: Settings > Connected Apps > disconnect the app, in case step 1 was not confirmed by Xero.
3. At developer.xero.com: generate a new client secret and delete the old one. Save the new one in the project's secrets.
4. If the token key may be exposed: replace `XERO_TOKEN_KEY` (stored tokens become unreadable; reconnect later).
5. Remove `XERO_RELEASE` from the project's secrets so the server refuses every Xero step until the incident is closed.
6. If an account is involved: suspend the membership, reset its password and sign out its sessions.
7. Do not delete audit lines or logs. Do not paste secrets, tokens or financial data into chat, email or tickets.

## Record

Keep, outside the app: discovery time; who found it and how; what data and which business; what was done and when;
who was told and when (with copies of the messages to Xero); the cause once known; the fix; the date closed. The app's
Xero audit trail (who connected, refreshed and disconnected, and when) supports this but holds no detail by design.

## Message To Xero (Outline)

Subject: Security incident - [app name as registered at Xero] - [date]. Body: who we are (Emerald Rock Consultancy
Ltd, single-organisation app, client id may be quoted, never the secret); when discovered; what happened in plain
words; what data may be affected; what has been done to contain it; the plan and timescale; the contact for follow-up.

## After The Incident

Reconnect only after the cause is fixed, the Owner has signed it off in writing, and (if wording or safeguards
changed) a new policy version has been published and accepted. Review this procedure after every incident and at
least yearly. [Review date and owner to be confirmed.]

## Unresolved

1. Operational contact email and a deputy.
2. UK GDPR escalation steps (verified by someone qualified).
3. Hosting provider's own breach-notification route and timescale to Emerald Rock (see `../hosting-evidence.md`).
4. Where incident records are kept and for how long.
