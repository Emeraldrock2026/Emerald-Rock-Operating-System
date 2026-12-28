import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { RiverControlView } from "./domain/river/controls";
const tenant = z.object({ tenantId: z.string().uuid() });
const grant = tenant.extend({ userId: z.string().uuid(), scopes: z.array(z.enum(["projects","integrity"])).max(2), version: z.number().int().min(0) });
const settings = tenant.extend({ off: z.boolean(), requests: z.number().int().min(1).max(10000).nullable(), input: z.number().int().min(2000).max(150000).nullable(), output: z.number().int().min(1).max(2500).nullable(), budget: z.number().positive().max(1000000).nullable(), version: z.number().int().min(0) });
/** Function-only Control Centre. The caller's authenticated client runs each RPC, which independently verifies tenant owner identity. */
export const getRiverControl = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: z.input<typeof tenant>) => tenant.parse(d)).handler(async ({data,context}) => {
 const r = await context.supabase.rpc("river_control_view" as never,{_tenant:data.tenantId} as never);
 if(r.error) return {ok:false as const,message:"Control Centre isn't available. It needs the prepared database change and an established, verified business owner."};
 return {ok:true as const,view:r.data as unknown as RiverControlView};
});
export const setRiverGrant = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:z.input<typeof grant>)=>grant.parse(d)).handler(async({data,context})=>{
 const r=await context.supabase.rpc("river_set_grant" as never,{_tenant:data.tenantId,_user:data.userId,_scopes:[...new Set(data.scopes)],_version:data.version} as never);
 if(r.error) throw new Error(r.error.message);
 return {ok:true};
});
const library = tenant.extend({ userId: z.string().uuid(), on: z.boolean() });
/** Who has River's separate Library access. Owner only; the database checks the verified owner each time. */
export const getRiverLibraryPeople = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: z.input<typeof tenant>) => tenant.parse(d)).handler(async ({ data, context }) => {
 const r = await context.supabase.rpc("river_library_people" as never, { _tenant: data.tenantId } as never);
 if (r.error) return { ok: false as const };
 return { ok: true as const, me: context.userId, people: (Array.isArray(r.data) ? (r.data as unknown[]) : []).filter((x): x is string => typeof x === "string") };
});
export const setRiverLibrary = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: z.input<typeof library>) => library.parse(d)).handler(async ({ data, context }) => {
 const r = await context.supabase.rpc("river_set_library" as never, { _tenant: data.tenantId, _user: data.userId, _on: data.on } as never);
 if (r.error) throw new Error(r.error.message);
 return { ok: true };
});
export const setRiverSettings = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:z.input<typeof settings>)=>settings.parse(d)).handler(async({data,context})=>{
 const r=await context.supabase.rpc("river_set_settings" as never,{_tenant:data.tenantId,_off:data.off,_requests:data.requests,_input:data.input,_output:data.output,_budget:data.budget,_version:data.version} as never);
 if(r.error) throw new Error(r.error.message);
 return {ok:true};
});
