import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowUp,
  Bot,
  Check,
  CircleHelp,
  Clock3,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { sendAIChatMessage, type AIChatMessage } from "../api/aiApi";

type ChatMessage = AIChatMessage & {
  id: string;
  createdAt: string;
};

const STORAGE_KEY = "aerovision-ai-conversation";
const suggestions = [
  "Explain how a jet engine works.",
  "Teach me how to read a METAR report.",
  "Explain how air traffic control works.",
  "What happens during each phase of flight?",
  "Explain the difference between IFR and VFR.",
];

function readConversation(): ChatMessage[] {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (message): message is ChatMessage =>
        message !== null &&
        typeof message === "object" &&
        typeof message.id === "string" &&
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string" &&
        typeof message.createdAt === "string"
    );
  } catch {
    return [];
  }
}

function createMessage(role: ChatMessage["role"], content: string): ChatMessage {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    role,
    content,
    createdAt: new Date().toISOString(),
  };
}

function buildRequestHistory(
  history: ChatMessage[],
  latestMessage: ChatMessage
): AIChatMessage[] {
  const recentMessages = [...history, latestMessage].slice(-20);
  let remainingCharacters = 24000;
  const requestMessages: AIChatMessage[] = [];

  for (const message of recentMessages.reverse()) {
    const content = message.content.slice(-Math.min(8000, remainingCharacters));
    if (content.trim()) {
      requestMessages.unshift({ role: message.role, content });
      remainingCharacters -= content.length;
    }

    if (remainingCharacters <= 0) break;
  }

  return requestMessages;
}

export default function AviationAI() {
  const [messages, setMessages] = useState<ChatMessage[]>(readConversation);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const messageEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  async function submitMessage(text: string) {
    const content = text.trim();
    if (!content || loading) return;

    const userMessage = createMessage("user", content);
    const conversation = buildRequestHistory(messages, userMessage);

    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setError("");
    setLoading(true);

    try {
      const result = await sendAIChatMessage(conversation);
      setMessages((current) => [...current, createMessage("assistant", result.reply)]);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The AI service request failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitMessage(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitMessage(draft);
    }
  }

  function startNewChat() {
    setMessages([]);
    setDraft("");
    setError("");
  }

  return (
    <main className="page-shell">
      <div className="mx-auto max-w-7xl">
        <header className="mb-7 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow">AeroVision intelligence</p>
            <h1 className="page-title mt-2">Aviation AI</h1>
            <p className="page-copy mt-2 max-w-2xl">
              Explore aviation with an assistant built for learning, research, and clear explanations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-sky-100 bg-white/80 px-3 py-2 text-xs font-bold text-slate-600 shadow-sm">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              Server-powered assistant
            </span>
            <button
              type="button"
              onClick={startNewChat}
              disabled={loading}
              className="secondary-button inline-flex items-center justify-center gap-2 py-2.5 text-sm"
              aria-label="Start a new chat"
            >
              <Plus size={16} />
              New chat
            </button>
          </div>
        </header>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section className="aviation-panel flex min-h-[620px] flex-col overflow-hidden" aria-label="Aviation AI conversation">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-7">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                  <Bot size={21} />
                </span>
                <div>
                  <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">Aviation assistant</h2>
                  <p className="text-xs text-slate-500">Aviation concepts, made clear</p>
                </div>
              </div>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={startNewChat}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label="Clear conversation"
                >
                  <Trash2 size={15} />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              )}
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-4 py-6 sm:px-7" aria-live="polite">
              {messages.length === 0 && (
                <div className="mx-auto max-w-xl py-5 text-center sm:py-10">
                  <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-[var(--color-aviation-sky)]">
                    <Sparkles size={25} />
                  </span>
                  <h3 className="mt-5 text-xl font-extrabold tracking-tight text-[var(--color-aviation-midnight)]">
                    Your aviation learning companion
                  </h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                    Ask about aircraft, flight operations, weather, navigation, airports, or any aviation term.
                    I can help unpack the basics or explore the technical detail.
                  </p>
                  <div className="mt-6 flex items-start gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-left text-xs leading-5 text-slate-500">
                    <CircleHelp className="mt-0.5 shrink-0 text-sky-600" size={16} />
                    <span>
                      Answers are educational. This chat does not provide live operational data or replace current official aviation sources.
                    </span>
                  </div>
                </div>
              )}

              {messages.map((message) => (
                <article
                  key={message.id}
                  className={`flex gap-3 ${message.role === "user" ? "flex-row-reverse" : ""}`}
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      message.role === "user"
                        ? "bg-[var(--color-aviation-sky)] text-white"
                        : "border border-sky-100 bg-sky-50 text-sky-700"
                    }`}
                    aria-hidden="true"
                  >
                    {message.role === "user" ? <MessageCircle size={17} /> : <Bot size={18} />}
                  </span>
                  <div className={`max-w-[85%] sm:max-w-[78%] ${message.role === "user" ? "text-right" : ""}`}>
                    <div
                      className={`rounded-2xl px-4 py-3 text-left text-sm leading-6 ${
                        message.role === "user"
                          ? "rounded-tr-sm bg-[var(--color-aviation-sky)] text-white"
                          : "rounded-tl-sm border border-slate-100 bg-white text-slate-700 shadow-sm"
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    </div>
                    <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                      <Clock3 size={11} />
                      {message.role === "user" ? "You" : "Aviation AI"} ·{" "}
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </article>
              ))}

              {loading && (
                <div className="flex items-center gap-3" role="status" aria-label="Aviation AI is responding">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-100 bg-sky-50 text-sky-700">
                    <Bot size={18} />
                  </span>
                  <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-slate-100 bg-white px-4 py-3 shadow-sm">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-sky-400" />
                    <span className="h-2 w-2 animate-pulse rounded-full bg-sky-400 [animation-delay:150ms]" />
                    <span className="h-2 w-2 animate-pulse rounded-full bg-sky-400 [animation-delay:300ms]" />
                    <span className="ml-1 text-xs text-slate-500">Thinking through your question…</span>
                  </div>
                </div>
              )}
              <div ref={messageEndRef} />
            </div>

            {error && (
              <div className="mx-4 mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-7" role="alert">
                <p className="font-bold">Unable to get a response</p>
                <p className="mt-1">{error}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="border-t border-slate-100 bg-white/60 p-4 sm:px-7 sm:py-5">
              <label htmlFor="aviation-ai-message" className="sr-only">
                Ask Aviation AI a question
              </label>
              <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm transition focus-within:border-sky-300 focus-within:ring-4 focus-within:ring-sky-100">
                <textarea
                  id="aviation-ai-message"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={loading}
                  rows={1}
                  maxLength={8000}
                  placeholder="Ask an aviation question…"
                  className="max-h-36 min-h-11 flex-1 resize-y border-0 bg-transparent px-2 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:ring-0 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={loading || !draft.trim()}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--color-aviation-sky)] text-white transition hover:bg-[#125f9e] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                  aria-label="Send message"
                  title="Send message"
                >
                  <ArrowUp size={19} />
                </button>
              </div>
              <p className="mt-2 text-center text-[10px] text-slate-400">
                Enter to send · Shift + Enter for a new line
              </p>
            </form>
          </section>

          <aside className="space-y-5">
            <section className="aviation-panel p-5">
              <div className="flex items-center gap-2">
                <Sparkles size={17} className="text-[var(--color-aviation-sky)]" />
                <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">Suggested questions</h2>
              </div>
              <div className="mt-4 space-y-2">
                {suggestions.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => void submitMessage(question)}
                    disabled={loading}
                    className="group flex w-full items-start justify-between gap-3 rounded-xl border border-slate-100 bg-white/70 p-3 text-left text-xs font-semibold leading-5 text-slate-600 transition hover:border-sky-200 hover:bg-sky-50/70 hover:text-[var(--color-aviation-sky)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>{question}</span>
                    <ArrowUp className="mt-0.5 shrink-0 -rotate-45 opacity-0 transition group-hover:opacity-100" size={14} />
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-sky-100 bg-sky-50/70 p-5">
              <div className="flex items-center gap-2">
                <Check size={17} className="text-sky-700" />
                <h2 className="text-sm font-extrabold text-[var(--color-aviation-midnight)]">A note on live data</h2>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600">
                This assistant answers from general aviation knowledge. It does not retrieve live flights, METARs, TAFs, NOTAMs, or airport conditions.
              </p>
              <p className="mt-3 border-t border-sky-100 pt-3 text-xs leading-5 text-slate-600">
                For operational decisions, verify current information with official aviation sources and qualified professionals.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
