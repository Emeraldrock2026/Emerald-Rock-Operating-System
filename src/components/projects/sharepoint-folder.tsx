import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { checkSharePointFolderUrl, sharePointHost, SHAREPOINT_PROBLEM_TEXT, SHAREPOINT_URL_MAX } from "@/lib/domain/sharepoint-link";
import { saveSharePointLink, SharePointLinkError, sharePointLinkQuery } from "@/lib/sharepoint-link-data";

interface Props { tenantId: string; projectId: string; canEdit: boolean; /** "bar" is the short form above a project's documents: the open action only. */ variant?: "card" | "bar" }

/** Opens in a new tab that cannot reach back into the OS and is not told which page it came from. */
function OpenLink({ url }: { url: string }) {
  return (
    <Button asChild size="sm">
      <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        <ExternalLink aria-hidden="true" />Open SharePoint Folder<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </Button>
  );
}

/**
 * A project's optional link to its folder in SharePoint. SharePoint keeps the files and decides who can open them; the OS only
 * holds the address. People who can see the project see the link; people who can manage the project can set, change or remove it.
 */
export function SharePointFolder({ tenantId, projectId, canEdit, variant = "card" }: Props) {
  const qc = useQueryClient();
  const link = useQuery(sharePointLinkQuery(tenantId, projectId));
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useId();
  const save = useMutation({
    mutationFn: (value: string | null) => saveSharePointLink(tenantId, projectId, value),
    onSuccess: (_d, value) => { toast.success(value === null ? "SharePoint Folder link removed. Nothing in SharePoint was changed." : "SharePoint Folder link saved."); setEditing(false); setProblem(null); },
    onError: (e) => { const text = e instanceof SharePointLinkError ? e.message : friendlyError(e); setProblem(text); toast.error(text); },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "project", projectId, "sharepoint-link"] });
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "projects"] });
    },
  });
  const url = link.data?.url ?? null;

  if (variant === "bar") {
    if (!url) return null;
    return (
      <section aria-label="SharePoint Folder" className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border bg-card p-4">
        <p className="min-w-0 text-sm text-muted-foreground">This project's working documents are kept in SharePoint. Files added below are separate and stay in the OS.</p>
        <OpenLink url={url} />
      </section>
    );
  }

  if (link.isLoading) return null;
  // Before the database can hold the address, people who could set it are told why; everyone else sees nothing new.
  if (link.data && !link.data.available) {
    return canEdit ? (
      <section aria-labelledby={`${field}-h`} className="rounded-lg border bg-card p-5">
        <h3 id={`${field}-h`} className="text-sm font-semibold">SharePoint Folder</h3>
        <p className="mt-1 text-sm text-muted-foreground">Linking a project to its SharePoint folder isn't switched on yet. It needs a database update that is waiting for approval.</p>
      </section>
    ) : null;
  }
  if (link.error) return null;
  if (!url && !canEdit) return null;

  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const typed = String(new FormData(ev.currentTarget).get("sharepoint_folder_url") ?? "");
    const checked = checkSharePointFolderUrl(typed);
    if (!checked.ok) { setProblem(SHAREPOINT_PROBLEM_TEXT[checked.problem]); return; }
    setProblem(null);
    save.mutate(checked.url);
  };
  const remove = () => {
    if (window.confirm("Remove the SharePoint Folder link from this project? Nothing in SharePoint is changed or deleted.")) save.mutate(null);
  };

  return (
    <section aria-labelledby={`${field}-h`} className="rounded-lg border bg-card p-5">
      <h3 id={`${field}-h`} className="text-sm font-semibold">SharePoint Folder</h3>
      {editing ? (
        <form onSubmit={submit} className="mt-3 space-y-3" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor={field}>SharePoint Folder URL (Optional)</Label>
            <Input id={field} name="sharepoint_folder_url" type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={SHAREPOINT_URL_MAX}
              defaultValue={url ?? ""} placeholder="https://yourcompany.sharepoint.com/sites/…" aria-invalid={problem ? true : undefined}
              aria-describedby={`${field}-help${problem ? ` ${field}-err` : ""}`} onChange={() => { if (problem) setProblem(null); }} />
            {problem ? <p id={`${field}-err`} role="alert" className="text-sm text-destructive">{problem}</p> : null}
          </div>
          <div id={`${field}-help`} className="space-y-1 text-sm text-muted-foreground">
            <p>How to copy the right link:</p>
            <ol className="list-decimal space-y-0.5 pl-5">
              <li>Open the project's folder in SharePoint.</li>
              <li>Choose Copy Link, then set it to People With Existing Access.</li>
              <li>Paste the link here. Copying the address from your browser while the folder is open also works.</li>
            </ol>
            <p>Only the address is saved. Files stay in SharePoint, and each person's Microsoft sign-in decides what they can open. Links that give access to anyone who has them are not accepted.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save Link"}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={save.isPending} onClick={() => { setEditing(false); setProblem(null); }}>Cancel</Button>
          </div>
        </form>
      ) : url ? (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-muted-foreground">This project's working documents are kept in SharePoint at <span className="break-all font-mono text-xs text-foreground">{sharePointHost(url)}</span>. Your Microsoft sign-in decides what you can open there.</p>
          <div className="flex flex-wrap items-center gap-2">
            <OpenLink url={url} />
            {canEdit ? <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => setEditing(true)}>Change Link</Button> : null}
            {canEdit ? <Button size="sm" variant="ghost" disabled={save.isPending} onClick={remove}>Remove Link</Button> : null}
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-muted-foreground">No SharePoint folder is linked to this project yet. Linking is optional and only saves the folder's address.</p>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Add SharePoint Folder Link</Button>
        </div>
      )}
    </section>
  );
}

/** The optional question at project set-up. Leaving it blank skips it; the link can be added, changed or removed later from Details. */
export function SharePointSetupField({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error?: string | null }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>SharePoint Folder Link (Optional)</Label>
      <Input id={id} type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={SHAREPOINT_URL_MAX} value={value}
        placeholder="https://yourcompany.sharepoint.com/sites/…" aria-invalid={error ? true : undefined} aria-describedby={`${id}-help${error ? ` ${id}-err` : ""}`}
        onChange={(e) => onChange(e.target.value)} />
      {error ? <p id={`${id}-err`} role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p id={`${id}-help`} className="text-xs text-muted-foreground">Leave blank to skip; you can add it later from the project's Details. Only the address is saved, using a People With Existing Access link or the folder's browser address. Files stay in SharePoint.</p>
    </div>
  );
}

/** Shown in project set-up: naming a project manager never grants access, and an enquiry's contact is not copied. */
export function SetupTeamReminder({ fromEnquiry }: { fromEnquiry?: boolean }) {
  return (
    <p role="note" className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
      {fromEnquiry ? "The opportunity's lead becomes the project manager but" : "The project manager"} is not added to the project team automatically. Add them to the team on the project before they can open it.
      {fromEnquiry ? " The client contact stays on the enquiry." : ""}
    </p>
  );
}
