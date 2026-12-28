import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { CHECKLIST } from "@/lib/domain/leave-native";
import { leaveRpc } from "@/lib/leave-native-data";
import { useSpaceWrite, type Viewer } from "./shared";

export function LeaveChecklist({ v, request }: { v: Viewer; request: string }) {
  const q = useQuery({ queryKey: ["tenant", v.tenantId, "space", v.employee.id, "checklist", request], queryFn: async () => {
    const r = await supabase.from("leave_checklists").select("items,handover_to").eq("tenant_id", v.tenantId).eq("request_id", request).maybeSingle(); if (r.error) throw r.error; return r.data;
  } });
  const [draft, setDraft] = useState<{ items: Record<string, boolean>; who: string } | null>(null);
  const d = draft ?? { items: (q.data?.items ?? {}) as Record<string, boolean>, who: q.data?.handover_to ?? "" };
  const save = useSpaceWrite(v, () => leaveRpc("save_leave_checklist", { _tenant: v.tenantId, _request: request, _items: d.items, _handover_to: d.who }), "Your private checklist is saved.", () => setDraft(null));
  return <details className="mt-3 rounded-md border border-border p-3"><summary className="cursor-pointer font-medium">Going-On-Leave Checklist · Optional And Private</summary><p className="my-2 text-xs text-muted-foreground">For you only, not a condition of approval. Travel items are optional. Ask your manager for the approved out-of-office template.</p>
    {q.error ? <p role="alert">Your checklist could not be read.</p> : q.data === undefined ? <p>Loading…</p> : <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-2">
      {Object.entries(CHECKLIST).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm"><Checkbox checked={d.items[key] === true} onCheckedChange={(on) => setDraft({ ...d, items: { ...d.items, [key]: on === true } })} />{label}</label>)}
      <label className="block text-sm">Handover Colleague<Input maxLength={120} value={d.who} onChange={(e) => setDraft({ ...d, who: e.target.value })} /></label>
      <Button type="submit" variant="outline" size="sm" disabled={save.isPending || !draft}>Save Checklist</Button>
    </form>}
  </details>;
}
