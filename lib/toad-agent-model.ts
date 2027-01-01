/**
 * Toad Agent 007 model id. Override with TOAD_AGENT_MODEL; otherwise use
 * GPT-5 mini on the Vercel AI Gateway (`openai/gpt-5-mini`), which supports
 * tool use and is available on the AI Gateway free tier.
 * `openai/gpt-6-luna` requires purchased AI Gateway credits.
 *
 * No imports: tests load this file directly.
 */

export const DEFAULT_TOAD_AGENT_MODEL = "openai/gpt-5-mini"

export function resolveToadAgentModel(env: Record<string, string | undefined> = process.env): string {
  const raw = typeof env.TOAD_AGENT_MODEL === "string" ? env.TOAD_AGENT_MODEL.trim() : ""
  return raw || DEFAULT_TOAD_AGENT_MODEL
}
