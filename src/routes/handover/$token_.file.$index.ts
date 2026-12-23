import { createFileRoute } from "@tanstack/react-router";

/** Each download checks the link again. Only the exact saved version is streamed; private paths and signed storage links never reach the client. */
export const Route = createFileRoute("/handover/$token_/file/$index")({
  server: { handlers: { GET: async ({ params }) => {
    const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
    if (!/^[0-9a-f]{64}$/.test(params.token) || !/^\d{1,3}$/.test(params.index)) return new Response("This file isn't available.", { status: 404, headers });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: raw, error } = await supabaseAdmin.rpc("commission_handover_file", { _token: params.token, _index: Number(params.index) });
    const r = raw as { path?: string; file_name?: string } | null;
    if (error || !r?.path) return new Response("This file isn't available.", { status: 404, headers });
    const signed = await supabaseAdmin.storage.from("project-files").createSignedUrl(r.path, 30);
    if (!signed.data) return new Response("This file isn't available.", { status: 404, headers });
    const response = await fetch(signed.data.signedUrl);
    if (!response.ok) return new Response("This file isn't available.", { status: 404, headers });
    const name = (r.file_name ?? "deliverable").replace(/[\r\n"\\/]/g, "_");
    return new Response(response.body, { headers: { ...headers, "Content-Type": response.headers.get("Content-Type") ?? "application/octet-stream", "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}` } });
  } } },
});
