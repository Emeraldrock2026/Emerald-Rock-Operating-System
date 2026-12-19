import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CenteredPanel } from "@/components/app/centered-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { decideClientReview, openClientReview } from "@/lib/client-review.functions";
import { decisionProblem, reviewTotals, TOKEN } from "@/lib/domain/client-review";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { categoryLabel } from "@/lib/domain/expenses";

/** The client's page for one review link. No sign-in: the link itself is the key, and it shows that one project's client-safe list only. */
export const Route = createFileRoute("/review/$token")({
  head: () => ({
    meta: [
      { title: "Review of time and expenses" },
      { name: "description", content: "Review and approve a consultancy's time and expenses for your project." },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
      { property: "og:title", content: "Review of time and expenses" },
      { property: "og:description", content: "Review and approve a consultancy's time and expenses for your project." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReviewPage,
});

const day = (d: string) => (isDateOnly(d) ? formatDateGB(d) : d);
const hours = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;

function ReviewPage() {
  const { token } = Route.useParams();
  const open = useServerFn(openClientReview);
  const decide = useServerFn(decideClientReview);
  const valid = TOKEN.test(token);
  const q = useQuery({ queryKey: ["client-review", token], queryFn: () => open({ data: { token } }), enabled: valid, retry: false, staleTime: 0, gcTime: 0 });
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const answer = useMutation({ mutationFn: (approve: boolean) => decide({ data: { token, approve, name: name.trim(), note: note.trim() } }) });
  const go = (approve: boolean) => { const p = decisionProblem(approve, name, note); setProblem(p); if (!p) answer.mutate(approve); };
  const done = answer.data?.result;
  const v = q.data;

  if (done === "approved" || done === "returned") {
    return <CenteredPanel title={done === "approved" ? "Thank you. Your approval has been recorded." : "Thank you. Your comments have been sent back."}><p className="text-sm text-muted-foreground">You can close this page. This link has now been used and no longer works.</p></CenteredPanel>;
  }
  if (!valid || q.isError || v?.state === "unavailable" || done === "unavailable") {
    return <CenteredPanel title="This review link isn't available"><p className="text-sm text-muted-foreground">It may have expired, been withdrawn or been typed incorrectly. Ask the person who sent it for a new link.</p></CenteredPanel>;
  }
  if (v?.state === "answered" || done === "answered") {
    return <CenteredPanel title="This review has already been answered"><p className="text-sm text-muted-foreground">Each link works once. If something needs changing, contact the person who sent it.</p></CenteredPanel>;
  }
  if (!v) return <CenteredPanel title="Opening the review…"><p className="text-sm text-muted-foreground">One moment.</p></CenteredPanel>;
  const totals = reviewTotals(v.time, v.expenses);
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <header className="space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{v.business}</p>
        <h1 className="text-2xl font-semibold text-foreground">Time and expenses for your approval</h1>
        <p className="text-sm text-muted-foreground">{v.projectReference} {v.projectName} · {day(v.periodFrom)} to {day(v.periodTo)}</p>
      </header>
      {v.note ? <p className="whitespace-pre-wrap rounded-lg border bg-card p-4 text-sm text-foreground">{v.note}</p> : null}
      {v.time.length ? (
        <section aria-labelledby="rv-time" className="space-y-2">
          <h2 id="rv-time" className="text-sm font-semibold text-foreground">Time ({hours(totals.hours)})</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {v.time.map((t, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 p-3 text-sm">
                <div className="min-w-0"><p className="font-medium text-foreground">{day(t.date)} · {t.person}{t.activity ? ` · ${t.activity}` : ""}</p><p className="break-words text-muted-foreground">{t.narrative}</p></div>
                <span className="tabular-nums">{hours(t.hours)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {v.expenses.length ? (
        <section aria-labelledby="rv-exp" className="space-y-2">
          <h2 id="rv-exp" className="text-sm font-semibold text-foreground">Expenses ({formatGBP(totals.expenses)} excluding VAT)</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {v.expenses.map((e, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 p-3 text-sm">
                <div className="min-w-0"><p className="font-medium text-foreground">{day(e.date)} · {categoryLabel(e.category)} · {e.person}</p><p className="break-words text-muted-foreground">{e.details}</p></div>
                <span className="tabular-nums">{formatGBP(e.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <form className="space-y-3 rounded-lg border bg-card p-4" onSubmit={(e) => e.preventDefault()}>
        <div className="grid gap-1"><Label htmlFor="rv-name">Your name</Label><Input id="rv-name" autoComplete="name" maxLength={120} value={name} onChange={(e) => { setName(e.target.value); setProblem(null); }} /></div>
        <div className="grid gap-1"><Label htmlFor="rv-note">Comments (needed if you are asking for a correction)</Label><Textarea id="rv-note" rows={3} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setProblem(null); }} /></div>
        {problem || done === "check" ? <p role="alert" className="text-sm text-destructive">{problem ?? "Check your name and comments, then try again."}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={answer.isPending} onClick={() => go(true)}>Approve</Button>
          <Button type="button" variant="outline" disabled={answer.isPending} onClick={() => go(false)}>Ask for a correction</Button>
        </div>
        <p className="text-xs text-muted-foreground">Your answer is recorded with your name and the time. This link works once{isDateOnly(v.expiresAt.slice(0, 10)) ? ` and expires on ${formatDateGB(v.expiresAt.slice(0, 10))}` : ""}.</p>
      </form>
    </main>
  );
}
