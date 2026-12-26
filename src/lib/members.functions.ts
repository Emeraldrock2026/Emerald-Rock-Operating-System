import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runEmployeeInvite, inviteMemberFlow, passwordResetFlow, resendInvitationFlow, type CallerSide, type MemberDeps, type PrivilegedSide } from "./members.server";

import type { InviteResult as EmployeeInviteResult } from "@/lib/domain/login-access";

const inviteSchema = z.object({
  tenantId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["owner_admin", "resource_manager", "employee"]),
  employeeId: z.string().uuid().optional(),
});
const targetSchema = z.object({ tenantId: z.string().uuid(), membershipId: z.string().uuid() });

interface CallerClient {
  rpc(fn: never, args: never): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  auth: { resetPasswordForEmail(email: string, options: { redirectTo: string }): Promise<{ error: { message: string } | null }> };
}

function deps(supabase: CallerClient): MemberDeps {
  const request = getRequest();
  const origin = request.headers.get("origin") ?? new URL(request.url).origin;
  const caller: CallerSide = {
    rpc: (fn, args) => supabase.rpc(fn as never, args as never),
    resetPassword: (email, redirectTo) => supabase.auth.resetPasswordForEmail(email, { redirectTo }),
  };
  const privileged = async (): Promise<PrivilegedSide> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return {
      loginState: async (email) => {
        const r = await supabaseAdmin.rpc("auth_login_state", { _email: email });
        return { data: r.data, error: r.error ? { message: r.error.message } : null };
      },
      sendInvite: async (email, redirectTo) => {
        const r = await supabaseAdmin.auth.admin.inviteUserByEmail(email, { redirectTo });
        return { error: r.error ? { message: r.error.message } : null };
      },
    };
  };
  return { caller, privileged, origin };
}

/**
 * Invites a person to a business. New people get an invitation email with a link to set their own password; people
 * who already have a working sign-in are added and see the business next time they sign in. The database decides who
 * may invite before any email is sent.
 */
export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof inviteSchema>) => inviteSchema.parse(input))
  .handler(async ({ data, context }) => inviteMemberFlow(deps(context.supabase as unknown as CallerClient), data));

/** Sends a pending invitation again. */
export const resendInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof targetSchema>) => targetSchema.parse(input))
  .handler(async ({ data, context }) => resendInvitationFlow(deps(context.supabase as unknown as CallerClient), data));

/** Emails a member of the caller's business a link to choose a new password. No password is created or returned here. */
export const sendMemberPasswordReset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof targetSchema>) => targetSchema.parse(input))
  .handler(async ({ data, context }) => passwordResetFlow(deps(context.supabase as unknown as CallerClient), data));

const employeeInviteSchema = z.object({
  tenantId: z.string().uuid(),
  employeeId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["owner_admin", "resource_manager", "employee"]),
  mode: z.enum(["invite", "link"]),
});

/**
 * Gives a person already on People a login: sends the set-up email when they have none, adds their access and links it to
 * their profile. Owner/Admins of the business only; the checks and their order live in members.server.ts. Expected refusals
 * are returned, not thrown, so the page can say what to do next. No password is ever set or seen here.
 */
export const inviteEmployeeToOs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof employeeInviteSchema>) => employeeInviteSchema.parse(input))
  .handler(async ({ data, context }): Promise<EmployeeInviteResult> => {
    const { supabase } = context;
    const request = getRequest();
    const origin = request.headers.get("origin") ?? new URL(request.url).origin;
    const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
    return runEmployeeInvite({
      isAdmin: async () => {
        const r = await supabase.rpc("is_tenant_admin", { _tenant: data.tenantId });
        fail(r.error);
        return r.data === true;
      },
      person: async () => {
        const r = await supabase.from("employees").select("active, user_id, email, version").eq("tenant_id", data.tenantId).eq("id", data.employeeId).maybeSingle();
        fail(r.error);
        return r.data;
      },
      account: async (email) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const r = await supabaseAdmin.rpc("auth_user_id_by_email", { _email: email });
        fail(r.error);
        if (!r.data) return null;
        const u = await supabaseAdmin.auth.admin.getUserById(r.data);
        return { id: r.data, signedIn: !!u.data.user?.last_sign_in_at };
      },
      membership: async (userId) => {
        const r = await supabase.from("tenant_memberships").select("status, role").eq("tenant_id", data.tenantId).eq("user_id", userId).maybeSingle();
        fail(r.error);
        return r.data;
      },
      linkedElsewhere: async (userId) => {
        const r = await supabase.from("employees").select("id").eq("tenant_id", data.tenantId).eq("user_id", userId).neq("id", data.employeeId).limit(1);
        fail(r.error);
        return (r.data ?? []).length > 0;
      },
      sendInvite: async (email) => {
        const checked = await supabase.rpc("invite_member", { _tenant: data.tenantId, _email: email, _role: data.role, _employee: data.employeeId, _dry_run: true });
        if (checked.error) return null;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const r = await supabaseAdmin.auth.admin.inviteUserByEmail(email, { redirectTo: `${origin}/reset-password?welcome=1` });
        if (r.error || !r.data.user) { console.error("[invite] set-up email not sent:", r.error?.status ?? "no user"); return null; }
        return { id: r.data.user.id };
      },
      addAccess: async (email, role) => {
        const r = await supabase.rpc("invite_member", { _tenant: data.tenantId, _email: email, _role: role, _employee: data.employeeId, _dry_run: false });
        if (!r.error) return "ok";
        if (r.error.message.startsWith("ALREADY_MEMBER") || r.error.message.startsWith("ALREADY_INVITED")) return "exists";
        console.error("[invite] access not added:", r.error.code);
        return "failed";
      },
      link: async (userId, version) => {
        // invite_member links atomically; explicit links still use the unchanged profile's version.
        const current = await supabase.from("employees").select("user_id").eq("tenant_id", data.tenantId).eq("id", data.employeeId).maybeSingle();
        if (current.error) return false;
        if (current.data?.user_id === userId) return true;
        const r = await supabase.from("employees").update({ user_id: userId }).eq("tenant_id", data.tenantId).eq("id", data.employeeId).eq("version", version).is("user_id", null).select("id");
        if (r.error) { console.error("[invite] profile not linked:", r.error.code); return false; }
        return (r.data ?? []).length > 0;
      },
    }, { email: data.email, role: data.role, mode: data.mode });
  });
