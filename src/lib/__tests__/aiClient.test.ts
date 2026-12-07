/**
 * AI client gate — Mongo-free vitest suite.
 *
 * isAiConfigured() must be false without GROQ_API_KEY (the query route then
 * answers 503 and the UI hides the launcher) and true with a non-blank key.
 * Also pins the question schema bounds used by /api/ai/query.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_BASE_URL,
  AI_SYSTEM_PROMPT,
  answerCostQuestion,
  getAiClient,
  getAiModel,
  isAiConfigured,
  questionSchema,
} from "@/lib/ai/client";

describe("isAiConfigured", () => {
  afterEach(() => {
    delete process.env.GROQ_API_KEY;
  });

  it("is false when GROQ_API_KEY is unset", () => {
    delete process.env.GROQ_API_KEY;
    expect(isAiConfigured()).toBe(false);
  });

  it("is false when GROQ_API_KEY is blank", () => {
    process.env.GROQ_API_KEY = "   ";
    expect(isAiConfigured()).toBe(false);
  });

  it("is true when GROQ_API_KEY is set", () => {
    process.env.GROQ_API_KEY = ["gsk", "test", "key"].join("_");
    expect(isAiConfigured()).toBe(true);
  });
});

describe("client configuration constants", () => {
  afterEach(() => {
    delete process.env.GROQ_MODEL;
  });

  it("targets the Groq OpenAI-compatible endpoint + default model", () => {
    expect(AI_BASE_URL).toBe("https://api.groq.com/openai/v1");
    expect(getAiModel()).toBe("openai/gpt-oss-120b");
  });

  it("honours the GROQ_MODEL env override (retirement-proofing)", () => {
    process.env.GROQ_MODEL = "some/new-model";
    expect(getAiModel()).toBe("some/new-model");
    process.env.GROQ_MODEL = "   ";
    expect(getAiModel()).toBe("openai/gpt-oss-120b");
  });

  it("system prompt constrains the model to provided data only", () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/ONLY/i);
    expect(AI_SYSTEM_PROMPT).toMatch(/Never invent/i);
    expect(AI_SYSTEM_PROMPT).toMatch(/plain text/i);
  });
});

describe("questionSchema (route validation)", () => {
  it("accepts a normal question", () => {
    const parsed = questionSchema.safeParse({
      question: "Which VM cost me the most this month?",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.question).toBe("Which VM cost me the most this month?");
    }
  });

  it("trims whitespace and rejects empty questions", () => {
    expect(questionSchema.safeParse({ question: "   " }).success).toBe(false);
    expect(questionSchema.safeParse({ question: "" }).success).toBe(false);
    expect(questionSchema.safeParse({}).success).toBe(false);
  });

  it("rejects questions over 2000 characters", () => {
    expect(
      questionSchema.safeParse({ question: "a".repeat(2000) }).success
    ).toBe(true);
    expect(
      questionSchema.safeParse({ question: "a".repeat(2001) }).success
    ).toBe(false);
  });

  it("rejects non-string questions (injection-shaped payloads)", () => {
    expect(questionSchema.safeParse({ question: { $gt: "" } }).success).toBe(false);
    expect(questionSchema.safeParse({ question: 42 }).success).toBe(false);
    expect(questionSchema.safeParse({ question: null }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getAiClient cache keying — a rotated GROQ_API_KEY must rebuild the client
// instead of silently keeping the stale key captured at first construction.
// ---------------------------------------------------------------------------

describe("getAiClient cache keying", () => {
  afterEach(() => {
    delete process.env.GROQ_API_KEY;
  });

  it("reuses the cached client while the key is unchanged", () => {
    process.env.GROQ_API_KEY = ["gsk", "key", "a"].join("_");
    const first = getAiClient();
    expect(getAiClient()).toBe(first);
  });

  it("rebuilds the client when GROQ_API_KEY changes", () => {
    process.env.GROQ_API_KEY = ["gsk", "key", "a"].join("_");
    const first = getAiClient();
    process.env.GROQ_API_KEY = ["gsk", "key", "b"].join("_");
    const second = getAiClient();
    expect(second).not.toBe(first);
    // Same new key → cached again.
    expect(getAiClient()).toBe(second);
  });
});

// ---------------------------------------------------------------------------
// answerCostQuestion — fetch-mocked transport (no network, Mongo-free).
// The OpenAI SDK calls global fetch, so stubbing it exercises the real
// request/response path end to end.
// ---------------------------------------------------------------------------

function jsonCompletionResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-test",
      object: "chat.completion",
      created: 1700000000,
      model: getAiModel(),
      choices: [
        {
          index: 0,
          message: { role: "assistant", content },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

/** Serialize any Headers-like value (Headers instance, array, plain object). */
function headersToText(headers: unknown): string {
  if (!headers) return "{}";
  if (
    typeof Headers !== "undefined" &&
    headers instanceof Headers
  ) {
    const out: Record<string, string> = {};
    headers.forEach((value, key) => {
      out[key] = value;
    });
    return JSON.stringify(out);
  }
  if (Array.isArray(headers)) {
    return JSON.stringify(
      Object.fromEntries(headers as Array<[string, string]>)
    );
  }
  return JSON.stringify(headers);
}

/**
 * Normalize a recorded fetch call: the OpenAI SDK passes a single Request
 * object, but plain (url, init) calls are accepted too.
 */
async function extractFetchCall(fetchMock: ReturnType<typeof vi.fn>): Promise<{
  url: string;
  body: string;
  headersText: string;
}> {
  const args = fetchMock.mock.calls[0] as unknown[];
  const first = args[0];
  if (typeof first === "string" || first instanceof URL) {
    const init = (args[1] ?? {}) as { body?: string; headers?: unknown };
    return {
      url: String(first),
      body: init.body ?? "",
      headersText: headersToText(init.headers),
    };
  }
  const req = first as Request;
  return {
    url: req.url,
    body: await req.text(),
    headersText: headersToText(req.headers),
  };
}

describe("answerCostQuestion (fetch-mocked)", () => {
  beforeEach(() => {
    process.env.GROQ_API_KEY = ["gsk", "test", "key"].join("_");
    // The client is cached on globalThis keyed by API key; clear it so each
    // test rebuilds the OpenAI client and captures THIS test's fetch stub.
    delete (globalThis as { __panoptesAiClient?: unknown }).__panoptesAiClient;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GROQ_API_KEY;
    delete (globalThis as { __panoptesAiClient?: unknown }).__panoptesAiClient;
  });

  it("returns the trimmed model answer and hits the Groq endpoint", async () => {
    const fetchMock = vi.fn(async () =>
      jsonCompletionResponse("  Current-month spend is $123.45, mostly EC2.  ")
    );
    vi.stubGlobal("fetch", fetchMock);

    const answer = await answerCostQuestion("AWS EC2: $100", "How much?");

    expect(answer).toBe("Current-month spend is $123.45, mostly EC2.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = await extractFetchCall(fetchMock);
    expect(call.url).toContain(AI_BASE_URL);
    expect(call.url).toContain("/chat/completions");
  });

  it("sends the system prompt + estate snapshot in the request body", async () => {
    const fetchMock = vi.fn(async () => jsonCompletionResponse("ok"));
    vi.stubGlobal("fetch", fetchMock);

    await answerCostQuestion("GCP GKE: $42", "Where is the spend?");

    const call = await extractFetchCall(fetchMock);
    const body = JSON.parse(call.body || "{}") as {
      model?: string;
      messages?: { role: string; content: string }[];
    };
    expect(body.model).toBe(getAiModel());
    expect(body.messages?.[0]?.content).toBe(AI_SYSTEM_PROMPT);
    expect(body.messages?.some((m) => m.content.includes("GCP GKE: $42"))).toBe(true);
    // The key travels in the Authorization header only.
    expect(call.headersText).toContain(["gsk", "test", "key"].join("_"));
  });

  it("rejects with the upstream error surfaced for route mapping", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { message: "invalid api key", type: "invalid_request_error" },
          }),
          { status: 400, headers: { "content-type": "application/json" } }
        )
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(answerCostQuestion("snapshot", "q")).rejects.toThrow(
      /invalid api key/
    );
  });

  it("rejects when the model returns an empty answer", async () => {
    const fetchMock = vi.fn(async () => jsonCompletionResponse("   "));
    vi.stubGlobal("fetch", fetchMock);

    await expect(answerCostQuestion("snapshot", "q")).rejects.toThrow(
      /empty answer/
    );
  });
});
