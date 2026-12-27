import type { RiverMessage } from "./context";

/** The one bounded request a provider receives. No tools, no files, no addresses to fetch. */
export interface RiverProviderRequest { instructions: string; input: RiverMessage[]; maxOutputTokens: number }
export type RiverFailure = "not_connected" | "credits" | "busy" | "blocked" | "filtered" | "stopped" | "empty" | "unavailable";
/** Token counts as the provider reported them, when it did. Counts only, never content. */
export interface RiverUsage { inputTokens: number; outputTokens: number }
export type RiverProviderResult = { ok: true; text: string; truncated: boolean; usage?: RiverUsage } | { ok: false; reason: RiverFailure };
/** A replaceable model connection. One call in, one answer out: it cannot loop, call tools or read anything else. */
export interface RiverProvider { id: string; label: string; generate(request: RiverProviderRequest, signal?: AbortSignal): Promise<RiverProviderResult> }

export const RIVER_FAILURE: Record<RiverFailure, string> = {
  not_connected: "River's AI isn't connected yet, so no answer was generated. Nothing was sent anywhere.",
  credits: "River couldn't answer because the AI allowance for this workspace needs topping up. Your question is still in the box.",
  busy: "River is busy at the moment. Wait a minute, then send your question again.",
  blocked: "River's AI connection was refused for this workspace. An Owner/Admin needs to check the AI settings before trying again.",
  filtered: "River's AI declined to answer that. Nothing was changed; try asking about the project or findings in a different way.",
  stopped: "You stopped that answer.",
  empty: "River didn't return an answer. Your question is still in the box; you can send it again.",
  unavailable: "River couldn't answer just now. Your question is still in the box; it was not sent again automatically.",
};
