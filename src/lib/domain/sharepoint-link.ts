/**
 * A project's optional link to its folder in SharePoint. The OS only stores and opens the address: SharePoint stays the source
 * of truth and decides, through the person's own Microsoft sign-in, who may open the folder. Nothing is fetched, copied or checked
 * against SharePoint. The database constraint sharepoint_folder_url_ok() applies the same rules to the stored address.
 */
export const SHAREPOINT_URL_MAX = 2000;

export type SharePointLinkProblem =
  | "empty" | "too_long" | "unsafe_characters" | "not_https" | "malformed" | "credentials" | "port" | "onedrive" | "host"
  | "sharing_link" | "system_page" | "not_a_folder" | "access_token";

export type SharePointLinkResult = { ok: true; url: string } | { ok: false; problem: SharePointLinkProblem };

export const SHAREPOINT_PROBLEM_TEXT: Record<SharePointLinkProblem, string> = {
  empty: "Paste the folder's link, or use Remove Link.",
  too_long: "That link is too long. Open the folder in SharePoint and copy the link from there.",
  unsafe_characters: "That link contains spaces or characters a link can't hold. Copy it again from SharePoint.",
  not_https: "The link must start with https://",
  malformed: "That isn't a complete link. Copy it again from SharePoint.",
  credentials: "Links that carry a user name or password are not accepted.",
  port: "Links with a port number are not accepted.",
  onedrive: "That is a personal OneDrive link. Use the project's folder in a SharePoint site instead.",
  host: "Only links to your organisation's SharePoint (name.sharepoint.com) are accepted.",
  sharing_link: "That is a sharing link, which can let people in without being on the folder. In SharePoint choose Copy Link, then People With Existing Access, and paste that link.",
  system_page: "That is a SharePoint system page, not a folder. Open the folder and copy its link.",
  not_a_folder: "That link doesn't point to a folder in a document library. Open the project folder and copy its link.",
  access_token: "That link carries an access key. In SharePoint choose Copy Link, then People With Existing Access, and paste that link.",
};

/** A whole organisation name and nothing else: no extra dots, no hyphens (so never "-my" or "-admin"), never a look-alike host. */
const HOST = /^[a-z0-9]{1,63}\.sharepoint\.com$/;
/** Kept query fields. Everything else (tracking, the viewer's own address) is dropped; token-like fields refuse the link. */
const KEEP: Record<string, RegExp> = {
  id: /^\/[^\\]*$/, rootfolder: /^\/[^\\]*$/, viewid: /^[0-9a-fA-F-]{36}$/, csf: /^[01]$/, web: /^[01]$/,
};
const TOKEN_KEY = /token|authkey|tempauth|^sig$|sharingkey|password|^code$|^share$|^access/i;
const SYSTEM = /\/(_layouts|_api|_vti_bin|_catalogs)(\/|$)/i;
const FOLDER = /^\/(?:(?:sites|teams)\/[^/]+\/[^/]+|shared%20documents(?:\/|$))/i;
const EXISTING_ACCESS = /^\/:f:\/r\/(?:(?:sites|teams)\/[^/]+\/[^/]+|shared%20documents(?:\/|$))/i;

/** Checks a pasted link and returns the tidy address to store, or the reason it is refused. Never contacts SharePoint. */
export function checkSharePointFolderUrl(input: string | null | undefined): SharePointLinkResult {
  const raw = (input ?? "").trim();
  const no = (problem: SharePointLinkProblem): SharePointLinkResult => ({ ok: false, problem });
  if (!raw) return no("empty");
  if (raw.length > SHAREPOINT_URL_MAX) return no("too_long");
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f\\<>"`^{}|]/.test(raw)) return no("unsafe_characters");
  if (!/^https:\/\//i.test(raw)) return no("not_https");
  // Looked at before parsing, so nothing ahead of the host can be mistaken for it.
  const authority = /^https:\/\/([^/?#]*)/i.exec(raw)?.[1] ?? "";
  if (authority.includes("@")) return no("credentials");
  let u: URL;
  try { u = new URL(raw); } catch { return no("malformed"); }
  if (u.protocol !== "https:") return no("not_https");
  if (u.username || u.password) return no("credentials");
  if (u.port || /:\d*$/.test(authority)) return no("port");
  const host = u.hostname;
  if (/^[a-z0-9]+-my\.sharepoint\.com$/.test(host)) return no("onedrive");
  if (!HOST.test(host) || authority.toLowerCase() !== host) return no("host");
  const path = u.pathname;
  if (path.includes("//") || /%2f|%5c|%00|%2e%2e|%25/i.test(path) || path.includes("@") || path.length < 2) return no("not_a_folder");
  if (SYSTEM.test(path)) return no("system_page");
  for (const key of u.searchParams.keys()) if (TOKEN_KEY.test(key)) return no("access_token");
  const viaExisting = EXISTING_ACCESS.test(path);
  if (path.startsWith("/:") && !viaExisting) return no("sharing_link");
  if (!viaExisting && !FOLDER.test(path)) return no("not_a_folder");
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const [key, value] of u.searchParams) {
    const name = key.toLowerCase();
    const rule = KEEP[name];
    if (!rule || seen.has(name)) continue;
    if (!rule.test(value) || value.includes("://") || value.includes("..") || SYSTEM.test(value)) return no("not_a_folder");
    seen.add(name);
    kept.push(`${name}=${encodeURIComponent(value)}`);
  }
  const url = `https://${host}${path}${kept.length ? `?${kept.join("&")}` : ""}`;
  // The same character list the database constraint allows, so a saved address never surprises it.
  if (!/^[A-Za-z0-9:/?&=%._~!*'()+,;$-]+$/.test(url)) return no("unsafe_characters");
  if (url.length > SHAREPOINT_URL_MAX) return no("too_long");
  return { ok: true, url };
}

/** A stored address is opened only when it still passes every rule and is already in its tidy form. */
export function safeSharePointFolderUrl(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const r = checkSharePointFolderUrl(stored);
  return r.ok && r.url === stored ? stored : null;
}

/** The organisation's SharePoint address, shown beside the button so people can see where it leads. */
export function sharePointHost(url: string): string {
  return /^https:\/\/([a-z0-9.]+)\//.exec(url)?.[1] ?? "";
}

/** The optional link asked for when a project is first set up: blank means "skip, add it later", anything typed must pass the same rules. */
export type SetupSharePointLink = { ok: true; url: string | null } | { ok: false; text: string };
export function checkSetupSharePointLink(typed: string | null | undefined): SetupSharePointLink {
  if (!typed || typed.trim() === "") return { ok: true, url: null };
  const checked = checkSharePointFolderUrl(typed);
  return checked.ok ? { ok: true, url: checked.url } : { ok: false, text: SHAREPOINT_PROBLEM_TEXT[checked.problem] };
}
