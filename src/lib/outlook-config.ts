/**
 * Outlook overlay set-up. Both values are public identifiers of a Microsoft Entra "single-page application" registration,
 * not secrets: there is no client secret anywhere in this app. While `clientId` is empty the overlay shows as "not set up"
 * and nothing is ever sent to Microsoft. See docs/diary/README.md for the registration steps.
 */
export const OUTLOOK_CONFIG = {
  /** Application (client) ID of the Entra app registration. */
  clientId: "",
  /** Directory (tenant) ID of the business's Microsoft 365, so only its work accounts can connect. */
  directoryId: "",
  /** A blank page on this site that the Microsoft sign-in window returns to. Must be registered as a SPA redirect URI. */
  redirectPath: "/outlook-redirect.html",
} as const;
