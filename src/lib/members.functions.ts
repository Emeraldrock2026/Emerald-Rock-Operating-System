import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { inviteMemberFlow, passwordResetFlow, resendInvitationFlow, type CallerSide, type MemberDeps, type PrivilegedSide } from "./members.server";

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
