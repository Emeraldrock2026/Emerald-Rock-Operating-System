import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { openHandover, answerHandover } from "@/lib/handover.functions";
import type { HandoverFile } from "@/lib/commission-data";
import { formatTimestamp } from "@/lib/domain/dates";

export const Route = createFileRoute("/handover/$token")({
  head: () => ({ meta: [{ title: "Project handover — Emerald Rock OS" }, { name: "description", content: "Selected project deliverables and your feedback." }, { property: "og:title", content: "Project handover — Emerald Rock OS" }, { property: "og:description", content: "Selected project deliverables and your feedback." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
  component: HandoverPage,
});
function HandoverPage() {
  const { token } = Route.useParams();
  const open = useServerFn(openHandover), answer = useServerFn(answerHandover);
  const q = useQuery({ queryKey: ["handover", token], queryFn: () => open({ data: { token } }), enabled: /^[0-9a-f]{64}$/.test(token), retry: false, staleTime: 0, gcTime: 0 });
  const [name, setName] = useState(""), [rating, setRating] = useState(""), [comments, setComments] = useState(""), [testimonial, setTestimonial] = useState<"yes" | "no" | "not_answered">("not_answered"), [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const send = useMutation({ mutationFn: () => answer({ data: { token, name, rating, comments, testimonial, testimonialText: text } }), onError: () => setProblem("Your feedback could not be saved. Try again.") });
  const v = q.data, unavailable = !/^[0-9a-f]{64}$/.test(token) || q.isError || v?.state === "unavailable" || send.data?.result === "unavailable";
  return <main className="mx-auto min-h-screen max-w-3xl px-4 py-10">
    <h1 className="font-display text-2xl font-bold">{unavailable ? "This handover link isn't available" : "Project handover"}</h1>
    {unavailable ? <p className="mt-3 text-muted-foreground">It may have expired or been withdrawn. Ask the person who shared it for a new link.</p> : !v ? <p className="mt-3">Opening the handover…</p> : <>
      <p className="mt-2 text-muted-foreground">{v.business} · {v.reference} · {v.projectName}</p>
      <p className="mt-2 text-sm">For {v.recipient}. This private link expires {formatTimestamp(v.expiresAt, "Europe/London")}. Only the versions selected for this handover are available.</p>
      <ul className="my-5 divide-y rounded-lg border bg-card" aria-label="Handover files">{v.files.map((f, i) => <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3"><span className="min-w-0 break-words">{f.title}<span className="block text-sm text-muted-foreground">{f.file_name} · version {f.version_no}</span></span><HandoverDownload token={token} index={i} file={f} /></li>)}</ul>
      {v.askFeedback ? <section className="rounded-lg border bg-card p-4" aria-label="Your feedback"><h2 className="font-display text-lg font-bold">Your feedback</h2>
        {v.answered || ["submitted", "answered"].includes(send.data?.result ?? "") ? <p className="mt-2" role="status">Thank you. Your feedback has been recorded. The deliverables stay available until the link expires.</p> : <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); if (name.trim().length < 2 || (!rating && !comments.trim())) { setProblem("Enter your name and a rating or a comment."); return; } setProblem(""); send.mutate(); }}>
          <div><Label htmlFor="hf-name">Your name</Label><Input id="hf-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label htmlFor="hf-rating">Overall experience (optional)</Label><select id="hf-rating" className="block h-9 w-full rounded-md border bg-background px-3 text-sm" value={rating} onChange={(e) => setRating(e.target.value)}><option value="">Not rated</option>{[1,2,3,4,5].map((n) => <option key={n} value={n}>{n} — {n === 1 ? "Poor" : n === 5 ? "Excellent" : ""}</option>)}</select></div>
          <div><Label htmlFor="hf-comments">Feedback (optional)</Label><Textarea id="hf-comments" value={comments} maxLength={3000} onChange={(e) => setComments(e.target.value)} /></div>
          <div><Label htmlFor="hf-consent">May we use the testimonial below publicly?</Label><select id="hf-consent" className="block h-9 w-full rounded-md border bg-background px-3 text-sm" value={testimonial} onChange={(e) => setTestimonial(e.target.value as typeof testimonial)}><option value="not_answered">No answer — no consent given</option><option value="yes">Yes, I consent to the testimonial below being used publicly with my name</option><option value="no">No</option></select></div>
          <div><Label htmlFor="hf-text">Testimonial text (optional)</Label><Textarea id="hf-text" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} /></div>
          <p className="text-xs text-muted-foreground">Giving feedback does not give consent to a testimonial. No consent is assumed, and nothing is published automatically.</p>
          {problem || send.data?.result === "check" ? <p role="alert" className="text-sm text-destructive">{problem || "Check your name and feedback."}</p> : null}<Button disabled={send.isPending}>Submit feedback</Button>
        </form>}
      </section> : null}
    </>}
  </main>;
}

/** Prepare the private file first, then let the client download it with a fresh click (including on phones). Every preparation rechecks the link. */
function HandoverDownload({ token, index, file }: { token: string; index: number; file: HandoverFile }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const prepare = useMutation({ mutationFn: async () => {
    const r = await fetch(`/handover/${token}/file/${index}`, { cache: "no-store" });
    if (!r.ok) throw new Error("This file isn't available. The link may have expired or been withdrawn.");
    return URL.createObjectURL(await r.blob());
  }, onSuccess: setUrl });
  return <div>{url ? <Button asChild variant="outline" size="sm"><a href={url} download={file.file_name}>Download {file.title}</a></Button> : <Button variant="outline" size="sm" disabled={prepare.isPending} onClick={() => prepare.mutate()}>{prepare.isPending ? "Preparing…" : `Prepare ${file.title}`}</Button>}
    {prepare.error ? <p role="alert" className="mt-1 max-w-48 text-xs text-destructive">{prepare.error.message}</p> : null}</div>;
}
