import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, Clock, Copy, Flag, Lock, LogIn, Plus, RefreshCw, RotateCcw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { DayDetail, FLAG_CHIP } from "@/components/planner/planner-board";
import { RangeControls } from "@/components/planner/range-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWide } from "@/hooks/use-wide";
import { friendlyError } from "@/lib/db-errors";
import { clearWhereabouts, setWhereabouts } from "@/lib/diary-data";
import { clearDayHours, copyDayHours, diaryPlanKey, diaryPlanQuery, readDayHours, removeBlock, saveBlock, saveDayHours, type BlockDraft } from "@/lib/diary-plan-data";
import { addDays, formatDateGB, startOfWeek, weekDates, type DateOnly } from "@/lib/domain/dates";
import {
  carryForward, DAY_END, DAY_START, hoursLabel, lunchLabel, SIGN_IN_NOTE, signInTime, SLOT, SLOT_WORDS, slotRange, slotState, SLOTS, timeLabel,
  type DayHours, type DiaryBlock,
} from "@/lib/domain/diary-plan";
import { laneMeetings } from "@/lib/domain/outlook";
import { formatPlanHours, groupDay, planTotals, rangeLabel } from "@/lib/domain/planner-view";
import { DETAIL_MAX, PLACES, whereChange } from "@/lib/domain/whereabouts";
import { DAY_LABELS } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";
import { cn } from "@/lib/utils";
import { BlockDialog, HoursDialog, type WeekDayInfo } from "./diary-dialogs";
import { PlaceDot, PlaceKey } from "./place-tag";
import { useMyPlan } from "./use-my-plan";
import { useOutlook } from "./use-outlook";
import type { OutlookReason } from "@/lib/outlook";

export interface DiaryNote { id: string; version: number; entry_date: string; title: string; body: string }
const SLOT_PX = 28;
const NO_BLOCKS: DiaryBlock[] = [];
const top = (min: number) => ((min - DAY_START) / SLOT) * SLOT_PX;
const QUIET = "inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The person's own week, Monday to Sunday, on a half-hour grid from 07:00 to 18:00: where they are working, their planned
 * hours and lunch, private time blocks, private notes, what the Planner has booked for them (read-only) and, if they have
 * connected it, their own Outlook meetings (read-only, never saved). Only whereabouts, planned hours and the first OS
 * sign-in are visible to anyone else, and only to their line manager and the people who manage the plan.
 */
/** What to tell the person for each reason Outlook can't be offered. Each names its own cause; none is assumed. */
const OUTLOOK_WHY: Record<OutlookReason, string> = {
  connector: "Outlook isn't linked to this app yet, so nobody can connect. An Owner/Admin needs to finish the Outlook set-up; nothing is wrong with your account.",
  storage: "The private store for Outlook connections isn't answering, so nothing can be connected yet. Your diary is unaffected.",
  profile: "Your login isn't linked to an active person record here, so Outlook can't be connected. Ask an Owner/Admin to link your profile.",
  member: "Outlook is only for active staff of this business.",
  failed: "Outlook's status couldn't be checked just now. Nothing was changed; your diary works as normal.",
};
export function DiaryWeek(props: {
  tenantId: string; employeeId: string; today: DateOnly; can: { plan: boolean; projects: boolean };
  notes: readonly DiaryNote[]; onNewNote: (date: DateOnly) => void; onEditNote: (n: DiaryNote) => void; onFlag: (date: DateOnly) => void;
}) {
  const { tenantId, employeeId, today } = props;
  const { ctx, user } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const thisMonday = startOfWeek(today);
  const [monday, setMonday] = useState(thisMonday);
  const days = useMemo(() => weekDates(monday), [monday]);
  const sunday = days[6]!;
  const p = useMyPlan(tenantId, employeeId, monday, sunday, props.can);
  const qc = useQueryClient();
  const wide = useWide(1024);
  const [picked, setPicked] = useState<DateOnly>(today);
  const shownDay = days.includes(picked) ? picked : days.includes(today) ? today : monday;

  const planQ = useQuery(diaryPlanQuery(tenantId, employeeId, monday, sunday));
  const on = planQ.data?.available === true;
  const hoursBy = useMemo(() => new Map((planQ.data?.hours ?? []).map((h) => [h.day, h.hours])), [planQ.data]);
  const blocks = planQ.data?.blocks ?? NO_BLOCKS;
  const signIns = useMemo(() => new Map((planQ.data?.signIns ?? []).map((s) => [s.day, s.at])), [planQ.data]);
  const outlook = useOutlook(tenantId, user.id, days);

  const label = (d: DateOnly) => `${DAY_LABELS[days.indexOf(d)] ?? ""} ${formatDateGB(d)}`;
  const week: WeekDayInfo[] = days.map((d, i) => ({ day: d, label: label(d), hours: hoursBy.get(d), weekend: i >= 5 }));
  const [hoursDay, setHoursDay] = useState<DateOnly | null>(null);
  const [draft, setDraft] = useState<BlockDraft | null>(null);
  const refreshPlan = () => qc.invalidateQueries({ queryKey: diaryPlanKey(tenantId) });
  const fail = (e: unknown) => toast.error(friendlyError(e));

  const where = useMutation({
    mutationFn: async (a: { day: DateOnly; place: string; detail: string }) => {
      const c = whereChange(p.placeOf(a.day), a.place, a.detail);
      if (c.do === "set") await setWhereabouts(tenantId, employeeId, a.day, c.place, c.detail);
      else if (c.do === "clear") await clearWhereabouts(tenantId, employeeId, a.day);
      return c.do;
    },
    onSuccess: (did) => { if (did !== "none") toast.success(did === "clear" ? "Whereabouts cleared." : "Whereabouts saved."); },
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "whereabouts"] }),
  });
  const saveHours = useMutation({
    mutationFn: (a: { rows: { day: DateOnly; hours: DayHours }[] }) => saveDayHours(tenantId, employeeId, a.rows),
    onSuccess: (_x, a) => { toast.success(a.rows.length === 1 ? "Working hours saved." : `Working hours saved for ${a.rows.length} days.`); setHoursDay(null); },
    onError: fail, onSettled: refreshPlan,
  });
  const clearHours = useMutation({
    mutationFn: (day: DateOnly) => clearDayHours(tenantId, employeeId, day),
    onSuccess: () => { toast.success("Working hours cleared."); setHoursDay(null); },
    onError: fail, onSettled: refreshPlan,
  });
  const copyLast = useMutation({
    mutationFn: async () => {
      const r = carryForward(await readDayHours(tenantId, employeeId, addDays(monday, -7), addDays(monday, -1)), days, (d) => hoursBy.has(d));
      const copied = await copyDayHours(tenantId, employeeId, r.fill);
      return { copied, kept: r.kept + r.fill.length - copied };
    },
    onSuccess: (r) => {
      const kept = r.kept ? ` ${r.kept} ${r.kept === 1 ? "day already had hours and was" : "days already had hours and were"} left as ${r.kept === 1 ? "it is" : "they are"}.` : "";
      if (r.copied) toast.success(`Last week's hours copied to ${r.copied} ${r.copied === 1 ? "day" : "days"}.${kept}`);
      else toast.message(r.kept ? `Nothing was copied.${kept}` : "Last week has no saved hours to copy.");
    },
    onError: fail, onSettled: refreshPlan,
  });
  const saveBlk = useMutation({
    mutationFn: (d: BlockDraft) => saveBlock(tenantId, employeeId, d),
    onSuccess: () => { toast.success("Time block saved."); setDraft(null); },
    onError: fail, onSettled: refreshPlan,
  });
  const removeBlk = useMutation({
    mutationFn: (id: string) => removeBlock(tenantId, id),
    onSuccess: () => { toast.success("Time block deleted."); setDraft(null); },
    onError: fail, onSettled: refreshPlan,
  });

  // Picking slots: a click or key press takes one slot; dragging with a mouse takes a run of them. Either opens the form.
  const [drag, setDrag] = useState<{ day: DateOnly; a: number; b: number } | null>(null);
  const dragged = useRef(false);
  useEffect(() => {
    if (!drag) return;
    const up = () => { dragged.current = true; setDraft({ day: drag.day, ...slotRange(drag.a, drag.b), title: "", note: "" }); setDrag(null); };
    window.addEventListener("pointerup", up, { once: true });
    return () => window.removeEventListener("pointerup", up);
  }, [drag]);

  const totals = planTotals(days.map((d) => p.dayOf(d)));
  const timed = outlook.overlay.timed, allDay = outlook.overlay.allDay;
  const anyMeetings = timed.length > 0 || allDay.length > 0;

  const header = (d: DateOnly) => {
    const place = p.placeOf(d);
    const hours = hoursBy.get(d);
    const l = label(d);
    const i = days.indexOf(d);
    return (
      <div className={cn("sticky top-14 z-20 space-y-1.5 border-b border-border bg-card px-2 py-2 lg:top-0", d === today && "bg-success-surface")}>
        <p className={cn("font-display text-base font-bold text-foreground lg:text-center", d === today && "rounded ring-2 ring-primary")}>
          {DAY_LABELS[i]} <span className="font-mono text-sm font-medium">{formatDateGB(d).slice(0, 5)}</span>
        </p>
        <Select value={place?.place ?? "none"} disabled={!p.whereReady || !!p.whereError || where.isPending} onValueChange={(v) => where.mutate({ day: d, place: v === "none" ? "" : v, detail: v === place?.place ? place.detail : "" })}>
          <SelectTrigger aria-label={`Where I'm working on ${l}`} title={place ? `Working: ${PLACES.find((x) => x.code === place.place)?.label ?? ""}` : "Where I'm working: not set"} className="h-9 w-full gap-1.5 px-2 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none"><span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-full border border-border" /> Not set</span></SelectItem>
            {PLACES.map((pl) => <SelectItem key={pl.code} value={pl.code}><span className="inline-flex items-center gap-1.5"><PlaceDot place={pl.code} /> {pl.label}</span></SelectItem>)}
          </SelectContent>
        </Select>
        {place ? (
          <Input key={place.detail} aria-label={`Location detail on ${l}`} placeholder="Detail (optional)" maxLength={DETAIL_MAX} defaultValue={place.detail} className="h-8 text-xs"
            onBlur={(e) => where.mutate({ day: d, place: place.place, detail: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        ) : null}
        {on ? (
          <button type="button" onClick={() => setHoursDay(d)} aria-label={`Working hours on ${l}: ${hours ? `${hoursLabel(hours)}${hours.working ? `, ${lunchLabel(hours).toLowerCase()}` : ""}` : i >= 5 ? "off" : "not set"}. Change`}
            className="flex w-full items-center gap-1.5 rounded-md border border-border px-2 py-1 text-left text-xs outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <Clock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0">
              <span className={cn("block truncate font-mono font-semibold", !hours && "font-sans font-medium text-muted-foreground")}>{hours ? hoursLabel(hours) : i >= 5 ? "Off" : "Hours not set"}</span>
              {hours?.working ? <span className="block truncate text-[11px] text-muted-foreground">{lunchLabel(hours)}</span> : null}
            </span>
          </button>
        ) : null}
      </div>
    );
  };

  const context = (d: DateOnly) => {
    const x = p.dayOf(d);
    const block = p.blockOf(d);
    const notes = props.notes.filter((n) => n.entry_date === d);
    const l = label(d);
    const signIn = signIns.get(d);
    const outside = timed.filter((m) => m.day === d && (m.end <= DAY_START || m.start >= DAY_END));
    return (
      <div className={cn("space-y-2 p-2", block && "bg-muted/50")}>
        {p.planOn && p.ready ? (
          <div aria-label={`Planned work on ${l}`}>
            {!block && (x.available > 0 || x.booked > 0) ? <p className="mb-1 text-[11px] text-muted-foreground">{x.booked} of {x.available} h planned</p> : null}
            <DayDetail x={x} groups={groupDay(p.entriesOf(d))} lookOf={p.lookOf} filter="" />
            {p.entriesOf(d).length ? (
              <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                {groupDay(p.entriesOf(d)).map((g) => <li key={g.key} className="truncate" title={p.lookOf(g.kind, g.ref).full}>{p.lookOf(g.kind, g.ref).name}</li>)}
              </ul>
            ) : null}
          </div>
        ) : block ? (
          <p className="text-xs font-semibold">{block.kind === "closed" ? `Closed: ${block.name}` : "Unavailable (leave or absence)"}</p>
        ) : null}
        {allDay.filter((a) => a.day === d).map((a) => (
          <p key={a.id} title={`Outlook, all day: ${a.title}`} className="truncate rounded border border-dashed border-diary-meeting px-1.5 py-0.5 text-[11px] font-medium text-foreground"><span className="sr-only">Outlook, </span>All day · {a.title}</p>
        ))}
        {outside.map((m) => (
          <p key={m.id} title={`Outlook: ${m.title}`} className="truncate rounded border border-dashed border-diary-meeting px-1.5 py-0.5 text-[11px] text-foreground"><span className="sr-only">Outlook, </span><span className="font-mono">{timeLabel(m.start)}–{timeLabel(m.end % 1440)}</span> · {m.title}</p>
        ))}
        {signIn ? <p title={SIGN_IN_NOTE} className="flex items-center gap-1 text-[11px] text-muted-foreground"><LogIn className="size-3 shrink-0" aria-hidden /> First OS sign-in <span className="font-mono font-semibold text-foreground">{signInTime(signIn, timeZone)}</span></p> : null}
        {notes.map((n) => (
          <button key={n.id} type="button" onClick={() => props.onEditNote(n)} className="block w-full rounded-md bg-success-surface px-2 py-1.5 text-left text-sm text-foreground outline-hidden hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex items-center gap-1 truncate font-semibold"><Lock className="size-3 shrink-0" aria-hidden /> {n.title || "Private note"}</span>
            <span className="line-clamp-2 break-words text-xs text-muted-foreground">{n.body}</span>
          </button>
        ))}
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={() => props.onNewNote(d)} aria-label={`New private note on ${l}`} className={QUIET}><Plus className="size-3.5" aria-hidden /> Note</button>
          <button type="button" onClick={() => props.onFlag(d)} aria-label={`Flag an issue about ${l} to my line manager`} className={QUIET}><Flag className="size-3.5" aria-hidden /> Flag</button>
        </div>
      </div>
    );
  };

  const column = (d: DateOnly) => {
    const hours = hoursBy.get(d);
    const mine = blocks.filter((b) => b.day === d);
    const meetings = laneMeetings(timed.filter((m) => m.day === d && m.end > DAY_START && m.start < DAY_END));
    const l = label(d);
    const split = meetings.length > 0;
    return (
      <div className="relative select-none" style={{ height: SLOTS.length * SLOT_PX }} aria-label={`Time slots on ${l}`} role="group">
        {SLOTS.map((s) => {
          const state = slotState(hours, d, s);
          const taken = mine.some((b) => s >= b.start && s < b.end);
          const inDrag = drag?.day === d && s >= Math.min(drag.a, drag.b) && s <= Math.max(drag.a, drag.b);
          const firstLunch = state === "lunch" && hours?.working && s === hours.lunchStart;
          const cls = cn("block h-7 w-full border-b border-border/60 text-left outline-hidden", s % 60 === 30 && "border-border",
            state === "off" && "diary-off", state === "lunch" && "bg-diary-lunch", state === "unset" && "bg-muted/30", inDrag && "bg-accent ring-2 ring-inset ring-primary");
          if (!on || taken) return <div key={s} data-slot-state={state} className={cls} />;
          if (state === "lunch") return (
            <button key={s} type="button" data-slot-state="lunch" onClick={() => setHoursDay(d)} aria-label={`${l} ${timeLabel(s)}, lunch. Change working hours`} className={cn(cls, "px-1.5 text-[11px] font-semibold text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>
              {firstLunch ? "Lunch" : ""}
            </button>
          );
          return (
            <button key={s} type="button" data-slot-state={state} aria-label={`${l} ${timeLabel(s)} to ${timeLabel(s + SLOT)}, ${SLOT_WORDS[state]}. Add a private block`}
              title={`${timeLabel(s)}–${timeLabel(s + SLOT)} · ${SLOT_WORDS[state]}`}
              className={cn(cls, "hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}
              onPointerDown={(e) => { if (e.pointerType === "mouse" && e.button === 0) setDrag({ day: d, a: s, b: s }); }}
              onPointerEnter={() => { if (drag && drag.day === d && drag.b !== s) setDrag({ ...drag, b: s }); }}
              onClick={() => { if (dragged.current) { dragged.current = false; return; } setDraft({ day: d, ...slotRange(s, s), title: "", note: "" }); }} />
          );
        })}
        {mine.map((b) => (
          <button key={b.id} type="button" onClick={() => setDraft({ id: b.id, version: b.version, day: b.day, start: b.start, end: b.end, title: b.title, note: b.note })}
            aria-label={`Private block: ${b.title}, ${l} ${timeLabel(b.start)} to ${timeLabel(b.end)}. Edit`} title={`${b.title} · ${timeLabel(b.start)}–${timeLabel(b.end)}${b.note ? ` · ${b.note}` : ""}`}
            style={{ top: top(b.start) + 1, height: ((b.end - b.start) / SLOT) * SLOT_PX - 2, right: split ? "42%" : 2 }}
            className="absolute left-0.5 z-10 overflow-hidden rounded-md border border-primary bg-accent px-1.5 py-0.5 text-left text-xs text-accent-foreground shadow-sm outline-hidden hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex items-center gap-1 font-semibold leading-4"><Lock className="size-3 shrink-0" aria-hidden /><span className="truncate">{b.title}</span></span>
            {b.end - b.start > SLOT ? <span className="block font-mono text-[10px] leading-4 opacity-80">{timeLabel(b.start)}–{timeLabel(b.end)}</span> : null}
          </button>
        ))}
        {meetings.map(({ m, lane, lanes }) => {
          const from = Math.max(m.start, DAY_START), to = Math.min(m.end, DAY_END);
          const span = `${timeLabel(m.start)}–${timeLabel(m.end % 1440)}`;
          return (
            <div key={m.id} role="img" aria-label={`Outlook meeting: ${m.title}, ${l} ${timeLabel(m.start)} to ${timeLabel(m.end % 1440)}${m.tentative ? ", tentative" : ""}`} title={`Outlook: ${m.title} · ${span}${m.tentative ? " · tentative" : ""}`}
              style={{ top: top(from) + 1, height: Math.max(14, ((to - from) / SLOT) * SLOT_PX - 2), left: `calc(60% + ${(lane * 40) / lanes}%)`, width: `calc(${40 / lanes}% - 2px)` }}
              className={cn("pointer-events-auto absolute z-10 overflow-hidden rounded border border-diary-meeting bg-card px-1 text-[10px] leading-3.5 text-foreground", m.tentative ? "border-dashed" : "border-l-4")}>
              <span className="block truncate font-semibold">{m.title}</span>
              <span className="block truncate font-mono opacity-80">{span}</span>
            </div>
          );
        })}
      </div>
    );
  };

  const gutter = (
    <div aria-hidden style={{ height: SLOTS.length * SLOT_PX }} className="w-13 shrink-0 select-none border-r border-border text-right font-mono text-[10px] text-muted-foreground">
      {SLOTS.map((s) => <div key={s} className="h-7 pr-1.5 leading-none">{s % 60 === 0 ? <span className="relative -top-px">{timeLabel(s)}</span> : null}</div>)}
    </div>
  );

  return (
    <section aria-labelledby="diary-week" className="space-y-3">
      <h3 id="diary-week" className="font-display text-2xl font-bold text-foreground">{monday === thisMonday ? "This Week" : `Week Of ${formatDateGB(monday)}`}</h3>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <RangeControls id="dfrom" monday={monday} thisMonday={thisMonday} span={1} lookaheads={[1]} onChange={(n) => { if (n.from) setMonday(n.from); }} />
        {on ? <Button type="button" variant="outline" size="sm" className="h-9" disabled={copyLast.isPending} onClick={() => copyLast.mutate()}><Copy className="size-4" aria-hidden /> {copyLast.isPending ? "Copying…" : "Copy Last Week's Hours"}</Button> : null}
      </div>
      <div aria-label="Outlook" role="group" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
        <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {outlook.status === "unavailable" ? (
            <>
              <span className="font-medium">Outlook unavailable</span>
              <Button type="button" size="sm" variant="outline" onClick={outlook.recheck}><RotateCcw className="size-4" aria-hidden /> Check Again</Button>
              <span className="min-w-0 basis-full text-xs text-muted-foreground sm:basis-auto">{OUTLOOK_WHY[outlook.reason ?? "failed"]}</span>
            </>
          )
          : outlook.status === "checking" ? <span className="text-muted-foreground">Checking Outlook…</span>
          : outlook.status === "off" ? (
            <>
              <Button type="button" size="sm" disabled={outlook.busy} onClick={() => void outlook.connect()}>{outlook.busy ? "Connecting…" : "Connect Outlook"}</Button>
              <span className="min-w-0 basis-full text-xs text-muted-foreground sm:basis-auto sm:flex-1">Optional. Opens a Microsoft sign-in window, then shows your own meetings here, read-only. Never saved, never shown to anyone else, nothing written to Outlook.</span>
            </>
          ) : outlook.status === "reconnect" ? (
            <>
              <span className="font-medium">Your Outlook access needs to be renewed.</span>
              <Button type="button" size="sm" disabled={outlook.busy} onClick={() => void outlook.connect()}>Reconnect Outlook</Button>
              <Button type="button" size="sm" variant="ghost" disabled={outlook.busy} onClick={() => void outlook.disconnect()}><Unplug className="size-4" aria-hidden /> Disconnect</Button>
            </>
          ) : (
            <>
              <span className="min-w-0 truncate"><span className="font-medium">Outlook connected</span>{outlook.account ? <span className="text-muted-foreground"> · {outlook.account}</span> : null}</span>
              <span role="status" className="text-xs text-muted-foreground">
                {outlook.failed ? "Meetings didn't load." : outlook.loading && !outlook.updatedAt ? "Loading meetings…" : outlook.updatedAt ? `${anyMeetings ? `${timed.length + allDay.length} this week` : "No meetings this week"} · updated ${signInTime(new Date(outlook.updatedAt).toISOString(), timeZone)}` : ""}
                {outlook.overlay.skipped ? ` · ${outlook.overlay.skipped} couldn't be read and ${outlook.overlay.skipped === 1 ? "is" : "are"} left out` : ""}
              </span>
              <Button type="button" size="sm" variant="outline" disabled={outlook.loading} onClick={outlook.refresh}><RefreshCw className="size-4" aria-hidden /> Refresh</Button>
              <Button type="button" size="sm" variant="ghost" disabled={outlook.busy} onClick={() => void outlook.disconnect()}><Unplug className="size-4" aria-hidden /> Disconnect</Button>
            </>
          )}
        {outlook.problem ? <span role="alert" className="basis-full text-xs text-foreground">{outlook.problem}</span> : null}
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status" aria-label="Week summary">
        <span className="font-medium">{rangeLabel(monday, 1)}</span>
        {!p.planOn ? <span className="text-muted-foreground">Planned work isn't shown because planning isn't switched on for you.</span>
          : !p.ready ? null : p.noPattern ? <span className="text-muted-foreground">Your working hours aren't set, so free hours can't be shown.</span> : (
            <>
              <span className="text-muted-foreground">{totals.booked} of {totals.available} h planned</span>
              <span className={cn("font-semibold", totals.free > 0 ? "text-destructive" : "text-muted-foreground")}>{totals.free > 0 ? `${formatPlanHours(totals.free)} unallocated` : "No unallocated hours"}</span>
              {totals.clashDays ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> {totals.clashDays} clash {totals.clashDays === 1 ? "day" : "days"}</span> : null}
              {totals.over > 0 ? <span className={FLAG_CHIP}><AlertTriangle className="size-3" aria-hidden /> Over {formatPlanHours(totals.over)}</span> : null}
            </>
          )}
      </p>
      {p.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm text-destructive">
          <span>Part of this week didn't load, so planned work, leave or closure days may be missing below. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={p.refetch}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
        </div>
      ) : null}
      {p.whereError ? <p role="alert" className="text-sm text-destructive">Your whereabouts didn't load, so they can't be changed just now.</p> : null}
      {planQ.error ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">Your working hours and time blocks didn't load. Nothing has been changed.
          <Button type="button" variant="outline" size="sm" onClick={() => void planQ.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button></p>
      ) : planQ.data && !on ? (
        <p role="status" className="rounded-lg border border-dashed border-border bg-card px-4 py-3 text-sm text-muted-foreground">Working hours and private time blocks aren't switched on yet, so the grid below is view-only. Whereabouts, notes and flags work as before.</p>
      ) : null}

      {wide === null ? <p className="text-sm text-muted-foreground">Loading your week…</p> : wide ? (
        <div className="max-h-[calc(100dvh-7rem)] overflow-auto rounded-lg border border-border bg-card shadow-card">
          <ol aria-label="Week by day" className="grid min-w-[62rem] grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] grid-rows-[auto_auto_auto]">
            <li aria-hidden className="row-span-3 grid grid-rows-subgrid">
              <div className="sticky top-0 z-20 border-b border-r border-border bg-card" />
              <div className="border-r border-border" />
              {gutter}
            </li>
            {days.map((d) => (
              <li key={d} aria-label={label(d)} {...(d === today ? { "aria-current": "date" as const } : {})} className="row-span-3 grid min-w-0 grid-rows-subgrid border-r border-border last:border-r-0">
                {header(d)}
                <div className="border-b border-border">{context(d)}</div>
                {column(d)}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="space-y-2">
          <div role="group" aria-label="Choose a day" className="grid grid-cols-7 gap-1">
            {days.map((d, i) => (
              <button key={d} type="button" aria-pressed={d === shownDay} aria-label={`Show ${label(d)}`} onClick={() => setPicked(d)}
                className={cn("flex min-h-11 flex-col items-center justify-center rounded-md border border-border bg-card text-xs outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                  d === shownDay && "border-primary bg-primary text-primary-foreground", d === today && d !== shownDay && "ring-2 ring-inset ring-primary")}>
                <span className="font-semibold">{DAY_LABELS[i]}</span><span className="font-mono text-[11px]">{formatDateGB(d).slice(0, 2)}</span>
              </button>
            ))}
          </div>
          <ol aria-label="Week by day" className="rounded-lg border border-border bg-card shadow-card">
            <li aria-label={label(shownDay)} {...(shownDay === today ? { "aria-current": "date" as const } : {})}>
              {header(shownDay)}
              <div className="border-b border-border">{context(shownDay)}</div>
              <div className="flex">{gutter}<div className="min-w-0 flex-1">{column(shownDay)}</div></div>
            </li>
          </ol>
        </div>
      )}

      <div className="space-y-1.5 rounded-lg border border-border bg-card px-3 py-2">
        <PlaceKey />
        <ul aria-label="Diary key" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 rounded-sm border border-border bg-card" /> Working time</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 rounded-sm border border-border bg-diary-lunch" /> Lunch</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="diary-off inline-block h-3 w-4 rounded-sm border border-border" /> Not working</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 rounded-sm border border-border bg-muted/30" /> Hours not set</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 rounded-sm border border-primary bg-accent" /> Private block</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 rounded-sm border border-l-4 border-diary-meeting bg-card" /> Outlook meeting</li>
        </ul>
      </div>
      <p className="text-xs text-muted-foreground">
        Planned work comes straight from the Planner and can only be changed there. Where you are working, your planned hours and lunch are visible to your line manager and the people who manage the plan. Your time blocks and notes are private to you.
        {on ? ` ${SIGN_IN_NOTE} Your line manager and the people who manage the plan can see it.` : ""}
      </p>

      {hoursDay ? (
        <HoursDialog key={hoursDay} day={week.find((w) => w.day === hoursDay)!} week={week} pending={saveHours.isPending || clearHours.isPending}
          onSave={(hours, alsoFor) => saveHours.mutate({ rows: [hoursDay, ...alsoFor].map((day) => ({ day, hours })) })} onClear={() => clearHours.mutate(hoursDay)} onClose={() => setHoursDay(null)} />
      ) : null}
      {draft ? (
        <BlockDialog key={`${draft.id ?? "new"}-${draft.day}-${draft.start}`} draft={draft} week={week} blocks={blocks} pending={saveBlk.isPending || removeBlk.isPending}
          onSave={(d) => saveBlk.mutate(d)} onRemove={(id) => { if (window.confirm("Delete this time block? This can't be undone.")) removeBlk.mutate(id); }} onClose={() => setDraft(null)} />
      ) : null}
    </section>
  );
}
