"use client";

/**
 * AiChatPanel — AI Cost Assistant (Phase 2 Module A, spec §1.5).
 *
 * Floating launcher bottom-right; opens a right-side Sheet chat transcript.
 * Answers come from POST /api/ai/query, grounded in the user's cached cloud
 * data. Rendering is PLAIN TEXT only — assistant output is inserted as text
 * nodes (whitespace-pre-wrap), never parsed as HTML/markdown.
 *
 * Capability probe: GET /api/ai/config decides what the panel shows. The
 * launcher button ALWAYS renders (discoverability); when the assistant is
 * unconfigured the opened panel shows a friendly setup notice instead of
 * the chat. A 503 on query is handled defensively too.
 */

import * as React from "react";
import { Loader2, SendHorizonal, Sparkles, TriangleAlert } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  ApiClientError,
  apiGet,
  apiPostJSON,
  type AiConfigResponse,
  type AiQueryResponse,
} from "@/lib/api";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  /** True when this assistant message is an error notice. */
  isError?: boolean;
}

const SUGGESTIONS = [
  "Which service cost me the most this month?",
  "Why did my spend jump recently?",
  "Summarize my cloud costs over the last 6 months.",
];

export default function AiChatPanel({
  initialConfigured,
}: {
  /**
   * AI config probe resolved server-side (requireDashboardContext). When
   * provided, the /api/ai/config probe is skipped entirely; undefined
   * keeps the client-side probe.
   */
  initialConfigured?: boolean;
}) {
  const [configured, setConfigured] = React.useState<boolean | null>(
    initialConfigured === undefined ? null : initialConfigured
  );
  const [open, setOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const transcriptRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  // Capability probe — decides what the opened panel shows; the launcher
  // button itself always renders. Skipped when the SSR layout already
  // resolved the probe.
  React.useEffect(() => {
    if (initialConfigured !== undefined) return;
    let cancelled = false;
    apiGet<AiConfigResponse>("/api/ai/config")
      .then((res) => {
        if (!cancelled) setConfigured(res.configured === true);
      })
      .catch(() => {
        if (!cancelled) setConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialConfigured]);

  // Keep the newest message in view.
  React.useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  const send = React.useCallback(
    async (raw: string) => {
      const question = raw.trim();
      if (!question || loading) return;

      setInput("");
      setMessages((prev) => [...prev, { role: "user", text: question }]);
      setLoading(true);

      try {
        const res = await apiPostJSON<AiQueryResponse>("/api/ai/query", {
          question,
        });
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: res.answer },
        ]);
      } catch (err) {
        let text = "The assistant hit a problem — try again shortly.";
        if (err instanceof ApiClientError) {
          if (err.status === 503) {
            text = "The AI assistant is not configured on this deployment.";
          } else if (err.status === 429) {
            text = "You've sent a lot of questions — give it a minute.";
          } else {
            text = err.message;
          }
        }
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text, isError: true },
        ]);
      } finally {
        setLoading(false);
        inputRef.current?.focus();
      }
    },
    [loading]
  );

  // The launcher always renders; `configured` only switches the panel
  // content between the chat and the setup notice.
  const unconfigured = configured === false;

  return (
    <>
      {/* Floating launcher */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open the AI cost assistant"
        aria-haspopup="dialog"
        className={cn(
          "fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full",
          "border border-border bg-card text-accent-primary",
          "shadow-popover",
          "transition-colors hover:border-border hover:text-accent-primary-hover hover:bg-muted",
          "focus-visible:ring-2 focus-visible:ring-ring"
        )}
      >
        <Sparkles aria-hidden="true" className="h-5 w-5" />
        {/* quiet activity pulse — hidden while the assistant is unconfigured */}
        {!unconfigured ? (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-accent-success ring-2 ring-background"
          />
        ) : null}
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 bg-surface p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b border-border px-5 pb-4 pt-5 text-left">
            <SheetTitle className="flex items-center gap-2 text-base">
              <Sparkles aria-hidden="true" className="h-4 w-4 text-accent-primary" />
              Cost Assistant
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs">
              {unconfigured
                ? "The AI assistant needs a GROQ API key before it can answer."
                : "Answers grounded in your cached cloud data — never live API calls."}
            </SheetDescription>
          </SheetHeader>

          {unconfigured ? (
            /* Unconfigured notice — friendly, actionable, no broken chat UI. */
            <div className="flex flex-1 flex-col justify-center gap-4 px-6 py-4 text-center">
              <span
                aria-hidden="true"
                className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-warning-border bg-warning-muted text-warning"
              >
                <TriangleAlert className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium text-foreground">
                AI assistant is not configured
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Add <code className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-xs text-foreground">GROQ_API_KEY</code>{" "}
                to this deployment&apos;s environment to enable it. The button
                stays here — questions will work as soon as the key is set.
              </p>
            </div>
          ) : (
            <>
          {/* Transcript */}
          <div
            ref={transcriptRef}
            role="log"
            aria-live="polite"
            aria-label="Assistant conversation"
            className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
          >
            {messages.length === 0 && !loading ? (
              <div className="flex h-full flex-col justify-center gap-4 text-center">
                <span
                  aria-hidden="true"
                  className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-accent-primary/25 bg-accent-primary/10 text-accent-primary"
                >
                  <Sparkles className="h-5 w-5" />
                </span>
                <p className="text-sm text-muted-foreground">
                  Ask about your spend, services or anomalies — for example:
                </p>
                <div className="flex flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      className={cn(
                        "rounded-lg border border-border bg-surface-hover/50 px-3 py-2 text-left text-xs text-foreground",
                        "transition-colors hover:border-accent-primary/40 hover:bg-surface-hover",
                        "focus-visible:ring-2 focus-visible:ring-ring"
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  className={cn(
                    "max-w-[92%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words",
                    m.role === "user"
                      ? "ml-auto rounded-br-sm border border-accent-primary/25 bg-accent-primary/10 text-foreground"
                      : "mr-auto rounded-bl-sm border border-border bg-surface-hover/60 text-foreground",
                    m.role === "assistant" && "border-l-2 border-l-accent-primary/60",
                    m.isError && "border-l-error text-foreground"
                  )}
                >
                  {m.text}
                </div>
              ))
            )}

            {loading ? (
              <div
                className="mr-auto flex w-fit items-center gap-2 rounded-lg rounded-bl-sm border border-border border-l-2 border-l-accent-primary/60 bg-surface-hover/60 px-3.5 py-2.5 text-sm text-muted-foreground"
                aria-label="Assistant is thinking"
              >
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-accent-primary" />
                Thinking…
              </div>
            ) : null}
          </div>

          {/* Composer */}
          <form
            className="border-t border-border px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <div className="flex items-end gap-2 rounded-lg border border-border bg-background/60 p-2 transition-colors focus-within:border-accent-primary/50">
              <label htmlFor="ai-question" className="sr-only">
                Ask the cost assistant
              </label>
              <textarea
                id="ai-question"
                ref={inputRef}
                rows={2}
                maxLength={2000}
                placeholder="Ask about your cloud spend…"
                value={input}
                disabled={loading}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                className="max-h-32 flex-1 resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={loading || input.trim().length === 0}
                aria-label="Send question"
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                  "bg-accent-primary text-primary-foreground transition-colors",
                  "hover:bg-accent-primary-hover disabled:cursor-not-allowed disabled:opacity-40",
                  "focus-visible:ring-2 focus-visible:ring-ring"
                )}
              >
                <SendHorizonal aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
              Enter to send · Shift+Enter for a new line · 10 questions/min
            </p>
          </form>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
