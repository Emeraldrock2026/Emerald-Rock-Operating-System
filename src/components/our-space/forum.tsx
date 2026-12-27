import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cleanLine, cleanText, FORUM_CATEGORIES, isForumCategory, SPACE_LIMITS, type ForumCategory, type ForumTopic } from "@/lib/domain/our-space";
import { saveTopic } from "@/lib/our-space-data";
import { SPACE_SELECT, useSpaceWrite } from "./parts";

/** Start a discussion, or edit your own. The database records the author and refuses anyone else's edit. */
export function TopicForm({ tenantId, userId, topic, initialCategory, onDone, onSaved }: {
  tenantId: string; userId: string; topic?: ForumTopic | undefined; initialCategory?: ForumCategory | undefined; onDone: () => void; onSaved?: (topicId: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const save = useSpaceWrite(tenantId, async (d: { category: ForumCategory; title: string; body: string }) => {
    const id = await saveTopic(tenantId, userId, d, topic ? { id: topic.id, version: topic.version } : null);
    onDone(); onSaved?.(id);
  }, topic ? "Discussion saved." : "Discussion started.");
  return (
    <form aria-label={topic ? "Edit discussion" : "Start a discussion"} className="space-y-4 rounded-md border border-border bg-muted/30 p-4" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const category = f.get("category");
      const d = { category: isForumCategory(category) ? category : "general" as const, title: String(f.get("title") ?? ""), body: String(f.get("body") ?? "") };
      const p = !cleanLine(d.title, SPACE_LIMITS.topicTitle) ? "Give the discussion a title." : !cleanText(d.body, SPACE_LIMITS.forumBody) ? "Write your question or what you'd like to share." : null;
      setProblem(p); if (!p) save.mutate(d);
    }}>
      <div className="space-y-1.5"><Label htmlFor="tf-cat">Category</Label>
        <select id="tf-cat" name="category" className={SPACE_SELECT} defaultValue={topic?.category ?? initialCategory ?? "general"}>{FORUM_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></div>
      <div className="space-y-1.5"><Label htmlFor="tf-title">Title</Label><Input id="tf-title" name="title" required maxLength={SPACE_LIMITS.topicTitle} defaultValue={topic?.title ?? ""} autoComplete="off" /></div>
      <div className="space-y-1.5"><Label htmlFor="tf-body">Your Question Or Contribution</Label><Textarea id="tf-body" name="body" required rows={6} maxLength={SPACE_LIMITS.forumBody} defaultValue={topic?.body ?? ""} />
        <p className="text-xs text-muted-foreground">Plain text. Please leave out client-confidential details and anything commercial.</p></div>
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : topic ? "Save Discussion" : "Start Discussion"}</Button>
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
