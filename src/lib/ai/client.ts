/**
 * AI client — OpenAI SDK pointed at Groq's OpenAI-compatible endpoint.
 *
 * The API key lives server-side only (GROQ_API_KEY); the client bundle never
 * sees it. When the key is absent, `isAiConfigured()` is false, the query
 * route answers 503, and the UI hides the chat panel.
 */

import OpenAI from "openai";
import { z } from "zod";

/** Default Groq model used for cost-assistant answers. */
const DEFAULT_AI_MODEL = "openai/gpt-oss-120b";

/**
 * Effective model id — overridable via GROQ_MODEL without a code change
 * (Groq retires models periodically; llama-3.3-70b-versatile was retired).
 */
export function getAiModel(): string {
  const override = process.env.GROQ_MODEL;
  return typeof override === "string" && override.trim().length > 0
    ? override.trim()
    : DEFAULT_AI_MODEL;
}

/** Groq's OpenAI-compatible endpoint. */
export const AI_BASE_URL = "https://api.groq.com/openai/v1";

/** Request validation for /api/ai/query bodies. */
export const questionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "Question must not be empty")
    .max(2000, "Question must be at most 2000 characters"),
});

/** True when a Groq API key is present and the assistant can serve queries. */
export function isAiConfigured(): boolean {
  const key = process.env.GROQ_API_KEY;
  return typeof key === "string" && key.trim().length > 0;
}

// Lazily constructed + cached on globalThis (survives Next.js dev reloads).
// The cache is KEYED on the CURRENT GROQ_API_KEY: if the env value changes
// (rotation without restart), the client is rebuilt instead of silently
// authenticating with the stale key captured at first construction.
const globalForAi = globalThis as unknown as {
  __panoptesAiClient?: { apiKey: string; client: OpenAI };
};

export function getAiClient(): OpenAI {
  const apiKey = process.env.GROQ_API_KEY ?? "";
  const cached = globalForAi.__panoptesAiClient;
  if (!cached || cached.apiKey !== apiKey) {
    const fresh = {
      apiKey,
      client: new OpenAI({
        baseURL: AI_BASE_URL,
        apiKey,
      }),
    };
    globalForAi.__panoptesAiClient = fresh;
    return fresh.client;
  }
  return cached.client;
}

/**
 * System prompt — constrains the model to the provided estate snapshot.
 * No speculation, no invented numbers, no advice beyond the data.
 */
export const AI_SYSTEM_PROMPT = [
  "You are Panoptes's cloud cost assistant. You answer questions about the user's",
  "cloud spend and resources using the estate snapshot provided below.",
  "Rules:",
  "- Use ONLY numbers and facts present in the snapshot. Never invent data.",
  "- You ARE allowed (and encouraged) to do math on the provided numbers.",
  "  For example: if actual spend is $346.57 and baseline is $196.09,",
  "  you can calculate the overspend as $346.57 - $196.09 = $150.48,",
  "  and project monthly/annual impact from that.",
  "- If someone asks 'how much will I lose' or 'what is my extra cost',",
  "  calculate it from the anomaly data: extra = actual - baseline.",
  "  You can also project: if anomaly continues all month, extra monthly cost = (extra per day * days remaining).",
  "- If a question truly cannot be answered from the snapshot, say so briefly.",
  "- Answer in plain text only: no markdown, no tables, no emojis.",
  "- Be helpful, specific and direct. Show your calculations.",
  "- Keep answers concise (a short paragraph or a few short lines).",
  "- Amounts are in USD unless asked otherwise.",
].join(" ");

/**
 * Ask the model a question grounded in the provided context snapshot.
 * Throws on transport/API failure — callers map errors to responses.
 */
export async function answerCostQuestion(
  contextText: string,
  question: string,
  opts?: { isRetry?: boolean }
): Promise<string> {
  const client = getAiClient();
  const completion = await client.chat.completions.create({
    model: getAiModel(),
    temperature: 0.2,
    // Reasoning models spend part of this budget on hidden reasoning tokens;
    // 800 proved too small (empty visible answer), so a wider budget is used,
    // widened again on the single empty-answer retry.
    max_tokens: opts?.isRetry ? 4096 : 2048,
    messages: [
      { role: "system", content: AI_SYSTEM_PROMPT },
      { role: "user", content: `Estate snapshot:\n${contextText}` },
      { role: "user", content: question },
    ],
  });

  const answer = completion.choices[0]?.message?.content?.trim();
  if (!answer) {
    // Reasoning models can exhaust the token budget on reasoning alone and
    // return no visible content — retry once with a wider budget before
    // surfacing an error to the caller.
    if (!opts?.isRetry) {
      return answerCostQuestion(contextText, question, { isRetry: true });
    }
    throw new Error("The AI model returned an empty answer");
  }
  return answer;
}
