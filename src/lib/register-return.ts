import type { RegisterFilter } from "@/lib/domain/project-register";

/**
 * The Project Register's last filters, per business, so "Back to Project Register" from an enquiry or project returns to
 * the same view. Kept in memory for this browser tab only and written only after the page has loaded in the browser.
 */
const last = new Map<string, RegisterFilter>();
export const rememberRegister = (tenantId: string, search: RegisterFilter) => { last.set(tenantId, search); };
export const registerReturn = (tenantId: string): RegisterFilter => last.get(tenantId) ?? {};
