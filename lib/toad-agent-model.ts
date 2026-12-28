/**
 * Toad Agent 007 model id. Override with TOAD_AGENT_MODEL; otherwise use
 * GPT-6 Luna on the Vercel AI Gateway (`openai/gpt-6-luna`), which supports
 * tool use and is the current efficient default for this chat route.
 *
 * No imports: tests load this file directly.
 */

export const DEFAULT_TOAD_AGENT_MODEL = "openai/gpt-6-luna"

export function resolveToadAgentModel(env: Record<string, string | undefined> = process.env): string {
  const raw = typeof env.TOAD_AGENT_MODEL === "string" ? env.TOAD_AGENT_MODEL.trim() : ""
  return raw || DEFAULT_TOAD_AGENT_MODEL
}
