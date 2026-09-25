"use client";

/**
 * /copilot — Full-page AI Copilot (Phase 9).
 *
 * This is the DEDICATED AI Copilot page — a full-screen chat interface
 * grounded in the user's real cloud data (costs, resources, security).
 *
 * Different from the floating AiChatPanel widget (bottom-right circle):
 *   - AiChatPanel = quick mini-chat overlay, always visible on dashboard
 *   - This page = focused, full-screen conversation with history sidebar
 *
 * Both use the same POST /api/ai/query backend.
 */

import * as React from "react";
import {
  Sparkles,
  Send,
  RefreshCw,
  User,
  Bot,
  Lightbulb,
  AlertTriangle,
  History,
  Trash2,
  Copy,
  Check,
} from "lucide-react";
import { apiGet, apiPostJSON } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Message {
  role: "user" | "assistant";
  text: string;
  timestamp: Date;
  isError?: boolean;
  sources?: string[];
}

interface HistoryItem {
  id: string;
  question: string;
  answerPreview: string;
  createdAt: string;
}

const SUGGESTED_PROMPTS = [
  "Which service cost me the most this month?",
  "Show me my top 5 most expensive resources.",
  "Are there any security findings I should address today?",
  "Which cloud accounts have the most idle resources?",
  "Summarize my savings opportunities.",
  "How much did my spend change vs last month?",
  "Which VMs have been stopped for more than 7 days?",
  "What are my biggest cost anomalies this week?",
];

function timeStr(d: Date) {
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function CopilotPage() {
  const [messages, setMessages] = React.useState<Message[]>([]);
  const [input, setInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [history, setHistory] = React.useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = React.useState(false);
  const [copiedIdx, setCopiedIdx] = React.useState<number | null>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  // Check AI configuration
  React.useEffect(() => {
    apiGet<{ configured: boolean }>("/api/ai/config")
      .then((d) => setConfigured(d.configured))
      .catch(() => setConfigured(false));
  }, []);

  // Load query history
  React.useEffect(() => {
    apiGet<{ entries: HistoryItem[] }>("/api/ai/history")
      .then((d) => setHistory(d.entries ?? []))
      .catch(() => {});
  }, [messages]); // refresh after each message

  // Scroll to bottom on new messages
  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage(text: string) {
    if (!text.trim() || loading) return;
    const userMsg: Message = {
      role: "user",
      text: text.trim(),
      timestamp: new Date(),
    };
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await apiPostJSON<{
        answer: string;
        dataSources?: { type: string }[];
        limitations?: string[];
      }>("/api/ai/query", { question: text.trim() });

      const assistantMsg: Message = {
        role: "assistant",
        text: res.answer,
        timestamp: new Date(),
        sources: res.dataSources?.map((s) => s.type),
      };
      setMessages((m) => [...m, assistantMsg]);

      if (res.limitations?.length) {
        toast.warning(res.limitations[0]);
      }
    } catch (e: unknown) {
      const errMsg: Message = {
        role: "assistant",
        text:
          e instanceof Error
            ? e.message
            : "Something went wrong. Please try again.",
        timestamp: new Date(),
        isError: true,
      };
      setMessages((m) => [...m, errMsg]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  }

  function clearConversation() {
    setMessages([]);
    toast.success("Conversation cleared");
  }

  async function copyMessage(text: string, idx: number) {
    await navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  }

  // -----------------------------------------------------------------------
  // Not configured state
  // -----------------------------------------------------------------------
  if (configured === false) {
    return (
      <div className="flex flex-col items-center justify-center gap-6 py-20 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-primary/10">
          <Sparkles className="h-8 w-8 text-accent-primary" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold text-foreground">
            AI Copilot — Setup Required
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            The AI Copilot needs an API key to answer questions about your
            cloud. Ask your workspace admin to add the{" "}
            <code className="rounded bg-surface px-1 py-0.5 text-xs font-mono text-accent-primary">
              OPENROUTER_API_KEY
            </code>{" "}
            environment variable.
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4 text-left text-sm text-muted-foreground max-w-sm">
          <p className="mb-2 font-medium text-foreground">What AI Copilot can do:</p>
          <ul className="space-y-1.5">
            {[
              "Answer questions about your cloud costs",
              "Summarize security findings",
              "Explain resource usage patterns",
              "Suggest cost-saving opportunities",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-primary" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-8rem)] gap-4">
      {/* ------------------------------------------------------------------ */}
      {/* History sidebar (collapsible)                                       */}
      {/* ------------------------------------------------------------------ */}
      {showHistory && (
        <aside className="hidden w-64 shrink-0 flex-col rounded-xl border border-border bg-surface lg:flex">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Recent queries
            </span>
            <button
              onClick={() => setShowHistory(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              ×
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {history.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                No history yet
              </p>
            ) : (
              history.map((h) => (
                <button
                  key={h.id}
                  onClick={() => sendMessage(h.question)}
                  className="w-full rounded-md px-3 py-2 text-left text-xs text-muted-foreground hover:bg-surface-hover hover:text-foreground transition-colors line-clamp-2"
                >
                  {h.question}
                </button>
              ))
            )}
          </div>
        </aside>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Main chat area                                                       */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex flex-1 flex-col rounded-xl border border-border bg-surface overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-primary/10">
              <Sparkles className="h-4 w-4 text-accent-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                AI Copilot
              </p>
              <p className="text-[11px] text-muted-foreground">
                Grounded in your cloud data
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowHistory((s) => !s)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors",
                showHistory
                  ? "border-accent-primary/50 bg-accent-primary/10 text-accent-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
            {messages.length > 0 && (
              <button
                onClick={clearConversation}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:text-red-400 hover:border-red-500/50 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Messages area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Welcome / suggestions */}
          {messages.length === 0 && !loading && (
            <div className="flex flex-col items-center gap-6 py-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-accent-primary/20 to-accent-primary/5 ring-1 ring-accent-primary/20">
                <Sparkles className="h-7 w-7 text-accent-primary" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-foreground">
                  Ask me about your cloud
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  I can answer questions about costs, resources, security, and
                  savings — all from your real data.
                </p>
              </div>

              {/* Suggestion chips */}
              <div className="grid max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2 text-left w-full">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => sendMessage(prompt)}
                    className="group flex items-start gap-2.5 rounded-lg border border-border bg-background px-3.5 py-3 text-left text-xs text-muted-foreground hover:border-accent-primary/40 hover:bg-accent-primary/5 hover:text-foreground transition-all"
                  >
                    <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-primary/60 group-hover:text-accent-primary" />
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Message bubbles */}
          {messages.map((msg, i) => (
            <div
              key={i}
              className={cn(
                "flex gap-3",
                msg.role === "user" ? "justify-end" : "justify-start"
              )}
            >
              {msg.role === "assistant" && (
                <div
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full mt-0.5",
                    msg.isError
                      ? "bg-red-500/15"
                      : "bg-accent-primary/10"
                  )}
                >
                  {msg.isError ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
                  ) : (
                    <Bot className="h-3.5 w-3.5 text-accent-primary" />
                  )}
                </div>
              )}

              <div
                className={cn(
                  "group relative max-w-[75%] rounded-2xl px-4 py-3 text-sm",
                  msg.role === "user"
                    ? "rounded-tr-sm bg-accent-primary text-white"
                    : msg.isError
                      ? "rounded-tl-sm border border-red-500/30 bg-red-500/10 text-red-300"
                      : "rounded-tl-sm border border-border bg-background text-foreground"
                )}
              >
                <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>

                {/* Sources */}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1 border-t border-border/40 pt-2">
                    {msg.sources.map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-accent-primary/10 px-2 py-0.5 text-[10px] text-accent-primary"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                )}

                {/* Timestamp + copy */}
                <div className="mt-1.5 flex items-center justify-end gap-2">
                  <span className="text-[10px] opacity-50">
                    {timeStr(msg.timestamp)}
                  </span>
                  {msg.role === "assistant" && !msg.isError && (
                    <button
                      onClick={() => copyMessage(msg.text, i)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      {copiedIdx === i ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {msg.role === "user" && (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-primary/20 mt-0.5">
                  <User className="h-3.5 w-3.5 text-accent-primary" />
                </div>
              )}
            </div>
          ))}

          {/* Typing indicator */}
          {loading && (
            <div className="flex items-center gap-3">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-primary/10">
                <Bot className="h-3.5 w-3.5 text-accent-primary" />
              </div>
              <div className="flex gap-1 rounded-2xl rounded-tl-sm border border-border bg-background px-4 py-3">
                {[0, 1, 2].map((n) => (
                  <span
                    key={n}
                    className="h-1.5 w-1.5 rounded-full bg-muted-foreground/50 animate-bounce"
                    style={{ animationDelay: `${n * 150}ms` }}
                  />
                ))}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input area */}
        <div className="shrink-0 border-t border-border p-4">
          <div className="flex items-end gap-3 rounded-xl border border-border bg-background px-4 py-3 focus-within:border-accent-primary/50 transition-colors">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about your cloud costs, resources, or security…"
              className="min-h-[24px] flex-1 resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              style={{ maxHeight: "120px" }}
              onInput={(e) => {
                const t = e.currentTarget;
                t.style.height = "24px";
                t.style.height = Math.min(t.scrollHeight, 120) + "px";
              }}
            />
            <button
              onClick={() => sendMessage(input)}
              disabled={!input.trim() || loading}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-all",
                input.trim() && !loading
                  ? "bg-accent-primary text-white shadow-sm hover:opacity-90"
                  : "bg-surface text-muted-foreground cursor-not-allowed"
              )}
            >
              {loading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </div>
          <p className="mt-2 text-center text-[10px] text-muted-foreground">
            Responses are grounded in your cached cloud data. Press{" "}
            <kbd className="rounded border border-border px-1 text-[10px]">Enter</kbd>{" "}
            to send, <kbd className="rounded border border-border px-1 text-[10px]">Shift+Enter</kbd> for new line.
          </p>
        </div>
      </div>
    </div>
  );
}
