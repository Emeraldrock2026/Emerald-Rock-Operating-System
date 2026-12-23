import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { SELECT } from "@/components/opportunities/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ServiceTemplate } from "@/lib/domain/commission-schedule";
import { SERVICES } from "@/lib/domain/project-numbering";
import { SERVICE_TEMPLATES, templateKey } from "@/lib/domain/service-templates";

/**
 * Master service templates: the stages normally included and the work normally excluded for each service. A new proposal copies the
 * template in force when its stages are filled, so editing here never changes a proposal that already exists.
 */
export function ServiceTemplatesEditor({ own, onChange }: { own: Record<string, ServiceTemplate>; onChange: (v: Record<string, ServiceTemplate>) => void }) {
  const codes = SERVICES.filter((s) => SERVICE_TEMPLATES[s.code]);
  const [code, setCode] = useState(codes[0]?.code ?? "");
  const mine = own[code], t = mine ?? SERVICE_TEMPLATES[code] ?? { included: [], excluded: [] };
  const put = (next: ServiceTemplate) => onChange({ ...own, [code]: next });
  const setStage = (i: number, patch: Partial<ServiceTemplate["included"][number]>) => put({ ...t, included: t.included.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => { const next = [...t.included]; const [x] = next.splice(i, 1); next.splice(i + d, 0, x!); put({ ...t, included: next }); };
  const keys = () => new Set([...t.included.map((s) => s.key), ...t.excluded.map((e) => e.key)]);
  return (
    <div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0 space-y-1"><Label htmlFor="st-code">Service</Label>
          <select id="st-code" className={SELECT} value={code} onChange={(e) => setCode(e.target.value)}>{codes.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.label}{own[s.code] ? " (edited)" : ""}</option>)}</select></div>
        {mine ? <Button type="button" size="sm" variant="outline" onClick={() => { const { [code]: _drop, ...rest } = own; onChange(rest); }}>Go back to the starting template</Button> : null}
      </div>
      <p className="mt-2 text-sm text-muted-foreground" role="status">{mine ? "This business's own template is in force for new proposals." : "The starting template is in force. Change anything below to make it this business's own."}</p>
      <ol className="mt-3 space-y-3" aria-label="Included stages">
        {t.included.map((s, i) => (
          <li key={s.key} className="rounded-md border border-border p-3" aria-label={`Included stage ${i + 1}`}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="space-y-1"><Label htmlFor={`st-${i}-title`} className="text-xs">Stage title</Label><Input id={`st-${i}-title`} value={s.title} maxLength={120} onChange={(e) => setStage(i, { title: e.target.value })} /></div>
              <div className="flex items-end gap-1">
                <Button type="button" size="sm" variant="outline" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move stage ${i + 1} up`}><ArrowUp className="size-4" aria-hidden /></Button>
                <Button type="button" size="sm" variant="outline" disabled={i === t.included.length - 1} onClick={() => move(i, 1)} aria-label={`Move stage ${i + 1} down`}><ArrowDown className="size-4" aria-hidden /></Button>
                <Button type="button" size="sm" variant="outline" onClick={() => put({ ...t, included: t.included.filter((_, k) => k !== i) })} aria-label={`Remove stage ${i + 1}`}><Trash2 className="size-4" aria-hidden /></Button>
              </div>
            </div>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor={`st-${i}-scope`} className="text-xs">Scope</Label><Textarea id={`st-${i}-scope`} rows={3} maxLength={3000} value={s.scope} onChange={(e) => setStage(i, { scope: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor={`st-${i}-del`} className="text-xs">Deliverable</Label><Textarea id={`st-${i}-del`} rows={3} maxLength={2000} value={s.deliverable} onChange={(e) => setStage(i, { deliverable: e.target.value })} /></div>
            </div>
          </li>
        ))}
        {!t.included.length ? <li className="text-sm text-muted-foreground">No stages. A proposal for this service starts with set-up only.</li> : null}
      </ol>
      <Button type="button" size="sm" variant="outline" className="mt-2" disabled={t.included.length >= 20} onClick={() => put({ ...t, included: [...t.included, { key: templateKey("stage", keys()), title: "", scope: "", deliverable: "" }] })}><Plus className="size-4" aria-hidden />Add stage</Button>
      <p className="mt-4 text-sm font-medium text-foreground">Normally excluded</p>
      <ul className="mt-1 space-y-2" aria-label="Excluded work">
        {t.excluded.map((e, i) => (
          <li key={e.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input aria-label={`Exclusion ${i + 1}`} value={e.text} maxLength={400} onChange={(ev) => put({ ...t, excluded: t.excluded.map((x, k) => (k === i ? { ...x, text: ev.target.value } : x)) })} />
            <Button type="button" size="sm" variant="outline" onClick={() => put({ ...t, excluded: t.excluded.filter((_, k) => k !== i) })} aria-label={`Remove exclusion ${i + 1}`}><Trash2 className="size-4" aria-hidden /></Button>
          </li>
        ))}
        {!t.excluded.length ? <li className="text-sm text-muted-foreground">Nothing is excluded by default.</li> : null}
      </ul>
      <Button type="button" size="sm" variant="outline" className="mt-2" disabled={t.excluded.length >= 20} onClick={() => put({ ...t, excluded: [...t.excluded, { key: templateKey("exclusion", keys()), text: "" }] })}><Plus className="size-4" aria-hidden />Add exclusion</Button>
    </div>
  );
}
