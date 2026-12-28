import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RIVER_LIMITS } from "@/lib/domain/river/context";
import { assistRiverDraft } from "@/lib/river.functions";

/**
 * Assist With River for one section of a draft. It asks River for suggested wording and shows it for the author to read.
 * Nothing is saved, submitted, approved or published by it: the author places the wording themselves and still has to press
 * Save Draft. A Confidential or Restricted draft's text is never sent; the server enforces that whatever this screen says.
 */
export function RiverAssist({ tenantId, docId, index, heading, body, textMayBeSent, onUse }: {
  tenantId: string; docId: string; index: number; heading: string; body: string; textMayBeSent: boolean; onUse: (text: string, mode: "append" | "replace") => void;
}) {
  const assist = useServerFn(assistRiverDraft);
  const [open, setOpen] = useState(false), [want, setWant] = useState(""), [include, setInclude] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: true; text: string; sectionSent: boolean; provider: string } | { ok: false; message: string } | null>(null);
  const id = `assist-${index}`;
  const tooLong = body.length > RIVER_LIMITS.assistSection;
  async function run() {
    if (busy || want.trim().length < 3) return;
    setBusy(true); setResult(null);
    try {
      const r = await assist({ data: { tenantId, docId, heading: heading.trim().slice(0, RIVER_LIMITS.assistHeading), instruction: want.trim(), sectionText: include && textMayBeSent && !tooLong ? body : null } });
      setResult(r.ok ? { ok: true, text: r.text, sectionSent: r.sectionSent, provider: r.provider } : { ok: false, message: r.message });
    } catch { setResult({ ok: false, message: "River couldn't be reached. Nothing was changed." }); }
    finally { setBusy(false); }
  }
  if (!open) return <Button type="button" variant="ghost" className="mt-2 h-10 text-primary" onClick={() => setOpen(true)}><Waves aria-hidden /> Assist With River</Button>;
  return (
    <div role="group" aria-label={`Assist With River For Section ${index + 1}`} className="mt-2 space-y-3 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
      <p className="text-xs text-muted-foreground">River suggests wording for you to read and edit. It never saves, submits, approves or publishes, and nothing reaches the draft until you place it and press Save Draft.</p>
      <div className="space-y-1.5"><Label htmlFor={`${id}-want`}>What Should This Section Cover?</Label>
        <Input id={`${id}-want`} className="h-11" value={want} maxLength={RIVER_LIMITS.assistInstruction} onChange={(e) => setWant(e.target.value)} placeholder="For example: who approves a document and when" /></div>
      {textMayBeSent ? (
        <div className="flex items-start gap-2"><Checkbox id={`${id}-include`} checked={include && !tooLong} disabled={tooLong || !body.trim()} onCheckedChange={(v) => setInclude(v === true)} />
          <Label htmlFor={`${id}-include`} className="font-normal leading-snug">Include this section's current text{tooLong ? " (too long to include)" : ""}<span className="block text-xs text-muted-foreground">Off by default. Without it, River is given only the document type, this heading and your request.</span></Label></div>
      ) : <p className="text-xs text-foreground"><strong>This document is Confidential or Restricted,</strong> so none of its text is sent, not even this heading. River is given only the document type and your request.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-11" disabled={busy || want.trim().length < 3 || !heading.trim()} onClick={() => void run()}>{busy ? "River Is Writing…" : "Suggest Wording"}</Button>
        <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={() => { setOpen(false); setResult(null); }}>Close</Button>
      </div>
      {result && !result.ok ? <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-2.5 text-foreground">{result.message}</p> : null}
      {result?.ok ? (
        <div aria-label="River's Suggested Wording" role="group" className="rounded-md border border-border bg-background p-3">
          <p className="font-display text-xs font-bold uppercase tracking-wide text-primary">Suggestion — Not In The Draft</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-foreground">{result.text}</p>
          <p className="mt-2 text-[11px] text-muted-foreground">Written by an AI assistant ({result.provider}){result.sectionSent ? " using this section's text" : " without any of the document's text"}. Check every statement before using it.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-10" onClick={() => { onUse(result.text, "append"); setResult(null); }}>Add Below Current Text</Button>
            <Button type="button" variant="outline" className="h-10" onClick={() => { onUse(result.text, "replace"); setResult(null); }}>Replace Section Text</Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setResult(null)}>Discard</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
