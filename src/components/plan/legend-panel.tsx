import { useState } from "react";
import { Paintbrush, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PlanContent } from "@/lib/domain/plan/content";
import { addLegendItem, editLegendItem, legendOf, legendProblem, MAX_LEGEND_ITEMS, MAX_LEGEND_LABEL, MAX_LEGEND_PRINTED, removeLegendItem, resetLegendLabel, setLegendLabel } from "@/lib/domain/plan/legend";
import { edit, isColour, PALETTE } from "@/lib/domain/plan/ops";

interface Props { content: PlanContent; change: (c: PlanContent, tag?: string) => void; disabled: boolean; selected: string | null }

/** The legend under the programme: automatic entries for colours in use, plus items added on purpose. */
export function LegendPanel({ content: c, change, disabled, selected }: Props) {
  const entries = legendOf(c);
  const [adding, setAdding] = useState(false), [colour, setColour] = useState(""), [label, setLabel] = useState(""), [problem, setProblem] = useState(""), [rowProblem, setRowProblem] = useState<{ colour: string; text: string } | null>(null);
  const target = c.activities.find((a) => a.id === selected);
  const canApply = !disabled && !!target && target.kind !== "summary";
  const full = c.legendItems.length >= MAX_LEGEND_ITEMS;
  const open = () => {
    const taken = new Set(entries.map((e) => e.colour));
    setColour(PALETTE.find((k) => !taken.has(k)) ?? "#2B6CB0"); setLabel(""); setProblem(""); setAdding(true);
  };
  const add = () => {
    const r = addLegendItem(c, colour.trim(), label);
    if (r.problem) { setProblem(r.problem); return; }
    change(r.content); setAdding(false); setProblem("");
  };
  const recolour = (from: string, to: string) => {
    const r = editLegendItem(c, from, { colour: to });
    if (r.problem) { setRowProblem({ colour: from, text: r.problem }); return; }
    setRowProblem(null); change(r.content, "legend-colour");
  };
  const apply = (k: string) => { if (canApply && target) change({ ...c, activities: edit(c.activities, target.id, { field: "colour", value: k }, c.calendar) }); };
  const typed = isColour(colour.trim()) ? colour.trim() : "#000000";
  const merges = adding && isColour(colour.trim()) && entries.some((e) => e.used && !e.manual && e.colour === colour.trim().toUpperCase());

  return <section className="rounded-xl border border-border bg-card p-5" aria-label="Legend">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-semibold">Legend</h2>
      <Button size="sm" onClick={open} disabled={disabled || adding || full}><Plus className="size-4" />Add Legend Item</Button>
    </div>
    {adding ? <form className="mb-4 grid gap-3 rounded-lg border border-border bg-muted/40 p-3" aria-label="New Legend Item" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">Colour<input type="color" aria-label="New Legend Colour" value={typed} onChange={(e) => { setColour(e.target.value.toUpperCase()); setProblem(""); }} className="h-9 w-12 cursor-pointer rounded border border-border bg-transparent" /></label>
        <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">Colour Code<Input aria-label="New Legend Colour Code" value={colour} maxLength={7} spellCheck={false} onChange={(e) => { setColour(e.target.value); setProblem(""); }} className="h-9 font-mono" /></label>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Standard Colours">{PALETTE.map((k) => <button key={k} type="button" aria-label={`Use ${k}`} aria-pressed={colour.trim().toUpperCase() === k} onClick={() => { setColour(k); setProblem(""); }} className="size-7 rounded border border-border ring-offset-2 ring-offset-card aria-pressed:ring-2 aria-pressed:ring-ring" style={{ background: k }} />)}</div>
      <label className="grid gap-1 text-xs font-medium text-muted-foreground">Label<Input aria-label="New Legend Label" autoFocus value={label} maxLength={MAX_LEGEND_LABEL} onChange={(e) => { setLabel(e.target.value); setProblem(""); }} placeholder="For example, Client Review" className="h-9" /><span className="font-normal">{label.length} of {MAX_LEGEND_LABEL} characters</span></label>
      {merges ? <p className="text-xs text-muted-foreground">Activities already use this colour. Your label replaces the automatic wording; nothing is recoloured.</p> : null}
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <div className="flex gap-2"><Button type="submit" size="sm">Add To Legend</Button><Button type="button" size="sm" variant="outline" onClick={() => { setAdding(false); setProblem(""); }}>Cancel</Button></div>
    </form> : null}
    {entries.length ? <ul className="grid gap-3">{entries.map((e, i) => {
      const item = c.legendItems.find((x) => x.colour === e.colour);
      const name = e.label;
      const value = item ? item.label : c.legend[e.colour] ?? e.automatic ?? "";
      return <li key={item ? `added-${c.legendItems.indexOf(item)}` : e.colour} data-testid={`legend-${e.colour}`} className="grid gap-1">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
          {item ? <input type="color" aria-label={`Legend Colour ${name}`} value={e.colour} disabled={disabled} onChange={(x) => recolour(e.colour, x.target.value)} className="h-7 w-9 shrink-0 cursor-pointer rounded border border-border bg-transparent" />
            : <span aria-hidden className="h-3 w-9 shrink-0 rounded" style={{ background: e.colour }} />}
          <Input aria-label={`Legend ${e.colour}`} value={value} placeholder={e.automatic ?? "Label"} maxLength={MAX_LEGEND_LABEL} disabled={disabled} onChange={(x) => change(setLegendLabel(c, e.colour, x.target.value), `legend:${e.colour}`)} className="h-8 min-w-0" />
          <div className="flex shrink-0 items-center">
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Use ${name} For Selected Activity`} title={canApply ? "Use this colour for the selected activity" : "Select an activity or milestone first"} disabled={!canApply} onClick={() => apply(e.colour)}><Paintbrush className="size-4" /></Button>
            {item ? <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Remove Legend Item ${name}`} title={e.used ? "Remove your item; the automatic entry stays" : "Remove this item"} disabled={disabled} onClick={() => { setRowProblem(null); change(removeLegendItem(c, e.colour)); }}><Trash2 className="size-4" /></Button>
              : e.overridden ? <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Reset Legend ${name}`} title="Back to the automatic wording" disabled={disabled} onClick={() => change(resetLegendLabel(c, e.colour))}><RotateCcw className="size-4" /></Button> : <span className="size-8" />}
          </div>
        </div>
        <p className="pl-11 text-xs text-muted-foreground">{item ? (e.used ? `Added · In Use · ${e.colour}` : `Added · Not Used By An Activity Yet · ${e.colour}`) : e.overridden ? `Automatic · Your Wording · ${e.colour}` : `Automatic · ${e.colour}`}{i + 1 > MAX_LEGEND_PRINTED - 1 && entries.length > MAX_LEGEND_PRINTED ? " · Not Printed" : ""}</p>
        {item && !item.label.trim() ? <p role="alert" className="pl-11 text-xs text-destructive">Add a label, or remove this item. It prints as “Unlabelled”.</p> : null}
        {rowProblem?.colour === e.colour ? <p role="alert" className="pl-11 text-xs text-destructive">{rowProblem.text}</p> : null}
      </li>;
    })}</ul> : <p className="text-sm text-muted-foreground">Colours used by your activities appear here automatically. Add a legend item to explain a colour before any activity uses it.</p>}
    <p className="mt-4 text-xs text-muted-foreground">Added items stay until you remove them and can be used as bar colours. Changing or removing a legend item never recolours or removes an activity. {c.legendItems.length} of {MAX_LEGEND_ITEMS} added.{entries.length > MAX_LEGEND_PRINTED ? ` The sheet prints the first ${MAX_LEGEND_PRINTED - 1} entries and counts the rest.` : ""}</p>
  </section>;
}
