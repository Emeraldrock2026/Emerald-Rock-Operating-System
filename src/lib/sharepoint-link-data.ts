import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { checkSharePointFolderUrl, safeSharePointFolderUrl } from "@/lib/domain/sharepoint-link";

/** `available` is false while the database has no place for the address yet; the rest of the project page is unaffected. */
export interface SharePointLink { available: boolean; url: string | null }
interface Reply<T> { data: T | null; error: { code?: string; message: string } | null }

/** The database's way of saying the address column does not exist yet. */
const missing = (e: { code?: string; message: string }) => e.code === "42703" || e.code === "PGRST204" || /sharepoint_folder_url/.test(e.message) && /does not exist|could not find/i.test(e.message);

/** Read on its own, never as part of the project list, so a database without the column cannot break project pages. */
export const sharePointLinkQuery = (tenantId: string, projectId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "project", projectId, "sharepoint-link"],
  queryFn: async (): Promise<SharePointLink> => {
    const { data, error } = await supabase.from("projects" as never).select("sharepoint_folder_url").eq("tenant_id", tenantId).eq("id", projectId).maybeSingle() as unknown as Reply<{ sharepoint_folder_url: string | null }>;
    if (error) { if (missing(error)) return { available: false, url: null }; throw new Error(error.message); }
    // Anything stored that no longer passes the rules is treated as no link at all.
    return { available: true, url: safeSharePointFolderUrl(data?.sharepoint_folder_url) };
  },
  staleTime: 60_000,
  retry: false,
});

export class SharePointLinkError extends Error {}

/** Saves the tidy address, or removes it with null. The database checks the person and the address again. */
export async function saveSharePointLink(tenantId: string, projectId: string, input: string | null): Promise<void> {
  let value: string | null = null;
  if (input !== null) {
    const checked = checkSharePointFolderUrl(input);
    if (!checked.ok) throw new SharePointLinkError("That link can't be saved.");
    value = checked.url;
  }
  const { data, error } = await supabase.from("projects" as never).update({ sharepoint_folder_url: value } as never).eq("tenant_id", tenantId).eq("id", projectId).select("id") as unknown as Reply<{ id: string }[]>;
  if (error) {
    if (missing(error)) throw new SharePointLinkError("SharePoint Folder links aren't switched on yet. Nothing was saved.");
    if (/projects_sharepoint_folder_url_ok/.test(error.message)) throw new SharePointLinkError("That link isn't an accepted SharePoint folder link. Nothing was saved.");
    throw new Error(error.message);
  }
  if (!data?.length) throw new SharePointLinkError("You don't have permission to change this project's SharePoint Folder link.");
}

/**
 * Straight after a project is created: saves the address typed during set-up. The project already exists, so a refusal here never
 * undoes it; the text returned says the link was not saved and where to add it. Null means saved, or nothing to save.
 */
export async function saveSharePointLinkAtSetup(tenantId: string, projectId: string, url: string | null): Promise<string | null> {
  if (url === null) return null;
  try { await saveSharePointLink(tenantId, projectId, url); return null; }
  catch { return "The project was created, but its SharePoint Folder link wasn't saved. Add it from the project's Details."; }
}
