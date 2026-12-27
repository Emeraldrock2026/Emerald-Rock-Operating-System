import { useState, type FormEvent } from "react";
import { ChevronDown, ChevronUp, Lock, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { BlockDraft } from "@/lib/diary-plan-data";
import type { DateOnly } from "@/lib/domain/dates";
import {
  adjustHours, blockProblem, endOptions, finishOf, hoursLabel, hoursProblem, lunchLengths, lunchStarts, NOTE_MAX, shiftBlock, SLOTS, START_OPTIONS, suggestedHours,
  timeLabel, TITLE_MAX, type DayHours, type DiaryBlock, type WorkingHours,
} from "@/lib/domain/diary-plan";

const lengthLabel = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h 30 min`);
function Pick(props: { id: string; label: string; value: number; options: readonly number[]; text: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="grid gap-1">
      <Label htmlFor={props.id} className="text-xs">{props.label}</Label>
      <Select value={String(props.value)} onValueChange={(v) => { if (v !== "") props.onChange(Number(v)); }}>
        <SelectTrigger id={props.id} className="h-10 w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{props.options.map((o) => <SelectItem key={o} value={String(o)}>{props.text(o)}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

export interface WeekDayInfo { day: DateOnly; label: string; hours: DayHours | undefined; weekend: boolean }

/** A day's working hours. Every choice offered is one the rules allow; the finish is worked out, never typed. */
export function HoursDialog(props: {
  day: WeekDayInfo; week: readonly WeekDayInfo[]; pending: boolean;
  onSave: (hours: DayHours, alsoFor: DateOnly[]) => void; onClear: () => void; onClose: () => void;
}) {
  const current = props.day.hours;
  const [working, setWorking] = useState(current ? current.working : !props.day.weekend);
  const [h, setH] = useState<WorkingHours>(current?.working ? current : suggestedHours());
  const [also, setAlso] = useState<ReadonlySet<DateOnly>>(new Set());
  const others = props.week.filter((d) => !d.weekend && d.day !== props.day.day);
  const empty = others.filter((d) => !d.hours);
  const hours: DayHours = working ? h : { working: false };
  const problem = hoursProblem(hours);
  const replaced = others.filter((d) => also.has(d.day) && d.hours).length;
  const submit = (e: FormEvent) => { e.preventDefault(); if (!problem) props.onSave(hours, [...also]); };
  const toggle = (d: DateOnly, on: boolean) => setAlso((s) => { const n = new Set(s); if (on) n.add(d); else n.delete(d); return n; });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) props.onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Working Hours · {props.day.label}</DialogTitle>
          <DialogDescription>Start between 07:00 and 09:00. The day is 8 working hours plus one lunch of at least an hour, finishing by 18:00. Your line manager and the people who manage the plan can see these hours.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox checked={working} onCheckedChange={(v) => setWorking(v === true)} aria-label="Working day" /> Working day
          </label>
          {working ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Pick id="h-start" label="Start" value={h.start} options={START_OPTIONS} text={timeLabel} onChange={(v) => setH(adjustHours(h, { start: v }))} />
                <Pick id="h-lunch" label="Lunch Starts" value={h.lunchStart} options={lunchStarts(h.start)} text={timeLabel} onChange={(v) => setH(adjustHours(h, { lunchStart: v }))} />
                <Pick id="h-length" label="Lunch Length" value={h.lunchMinutes} options={lunchLengths(h.start)} text={lengthLabel} onChange={(v) => setH(adjustHours(h, { lunchMinutes: v }))} />
              </div>
              <p role="status" aria-label="Finish time" className="rounded-md bg-muted px-3 py-2 text-sm">
                Finish <span className="font-mono font-semibold">{timeLabel(finishOf(h))}</span>
                <span className="text-muted-foreground"> · 8 working hours · lunch {timeLabel(h.lunchStart)}–{timeLabel(h.lunchStart + h.lunchMinutes)}</span>
              </p>
            </>
          ) : <p className="text-sm text-muted-foreground">This day will show as not working.</p>}
          {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}

          {others.length ? (
            <fieldset className="space-y-2 rounded-md border border-border p-3">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Also Use These Hours On</legend>
              <ul className="space-y-1.5">
                {others.map((d) => (
                  <li key={d.day}>
                    <label className="flex items-start gap-2 text-sm">
                      <Checkbox className="mt-0.5" checked={also.has(d.day)} onCheckedChange={(v) => toggle(d.day, v === true)} aria-label={`Also ${d.label}`} />
                      <span className="min-w-0">{d.label}
                        <span className="block text-xs text-muted-foreground">{d.hours ? `Has ${hoursLabel(d.hours)} — ticking this replaces it` : "No hours yet"}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {empty.length ? <Button type="button" variant="outline" size="sm" onClick={() => setAlso((s) => new Set([...s, ...empty.map((d) => d.day)]))}>Tick Days Without Hours</Button> : null}
              {replaced ? <p role="status" className="text-xs font-medium text-warning-foreground">{replaced} {replaced === 1 ? "day's" : "days'"} existing hours will be replaced.</p> : null}
            </fieldset>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={props.pending || !!problem}>{props.pending ? "Saving…" : "Save Hours"}</Button>
            {current ? <Button type="button" variant="outline" disabled={props.pending} onClick={props.onClear}>Clear Hours</Button> : null}
            <Button type="button" variant="ghost" onClick={props.onClose}>Cancel</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Add, change, move or remove a private time block. */
export function BlockDialog(props: {
  draft: BlockDraft; week: readonly WeekDayInfo[]; blocks: readonly DiaryBlock[]; pending: boolean;
  onSave: (d: BlockDraft) => void; onRemove: (id: string) => void; onClose: () => void;
}) {
  const [d, setD] = useState<BlockDraft>(props.draft);
  const [tried, setTried] = useState(false);
  const others = props.blocks.filter((b) => b.day === d.day && b.id !== d.id);
  const problem = blockProblem(d, others);
  const clash = problem && !/title/i.test(problem) ? problem : null;
  const submit = (e: FormEvent) => { e.preventDefault(); setTried(true); if (!problem) props.onSave(d); };
  const setStart = (start: number) => setD((x) => ({ ...x, start, end: Math.min(1080, start + (x.end - x.start)) }));
  const nudge = (slots: number) => { const m = shiftBlock(d, slots); if (m) setD((x) => ({ ...x, ...m })); };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) props.onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{d.id ? "Edit Time Block" : "New Time Block"}</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5"><Lock className="size-3.5 shrink-0" aria-hidden /> Private to you. Nobody else, including Owner/Admins and your line manager, can see it.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-1">
            <Label htmlFor="b-title" className="text-xs">Title</Label>
            <Input id="b-title" autoFocus maxLength={TITLE_MAX} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1">
              <Label htmlFor="b-day" className="text-xs">Day</Label>
              <Select value={d.day} onValueChange={(v) => setD({ ...d, day: v })}>
                <SelectTrigger id="b-day" className="h-10 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{props.week.map((w) => <SelectItem key={w.day} value={w.day}>{w.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Pick id="b-from" label="From" value={d.start} options={SLOTS} text={timeLabel} onChange={setStart} />
            <Pick id="b-to" label="To" value={d.end} options={endOptions(d.start)} text={timeLabel} onChange={(v) => setD({ ...d, end: v })} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Move</span>
            <Button type="button" variant="outline" size="sm" disabled={!shiftBlock(d, -1)} onClick={() => nudge(-1)}><ChevronUp className="size-4" aria-hidden /> 30 Min Earlier</Button>
            <Button type="button" variant="outline" size="sm" disabled={!shiftBlock(d, 1)} onClick={() => nudge(1)}><ChevronDown className="size-4" aria-hidden /> 30 Min Later</Button>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="b-note" className="text-xs">Note (Optional)</Label>
            <Textarea id="b-note" rows={3} maxLength={NOTE_MAX} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />
          </div>
          {clash || (tried && problem) ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={props.pending || !!clash}>{props.pending ? "Saving…" : "Save Block"}</Button>
            {d.id ? <Button type="button" variant="outline" disabled={props.pending} onClick={() => props.onRemove(d.id!)}><Trash2 className="size-4" aria-hidden /> Delete Block</Button> : null}
            <Button type="button" variant="ghost" onClick={props.onClose}>Cancel</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
