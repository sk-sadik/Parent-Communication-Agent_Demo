import { FormEvent, useState } from "react";
import { Send } from "lucide-react";
import { ApiError } from "../api/client";
import {
  useAssistantChat,
  useAssistantFaq,
  useAssistantFaqAnswer,
  useAssistantStatus,
} from "../api/hooks";

interface MessageItem {
  role: "user" | "assistant";
  content: string;
  source?: "database" | "llm" | "builtin";
  basedOn?: string[];
  llmUnavailable?: boolean;
  offlineSuggestions?: Array<{ id: number; question: string }>;
}

export function AssistantPage() {
  const statusQuery = useAssistantStatus();
  const faqQuery = useAssistantFaq();
  const chatMutation = useAssistantChat();
  const faqAnswerMutation = useAssistantFaqAnswer();

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const status = statusQuery.data;
  const configured = status?.configured ?? false;
  const recordSuggestions =
    status?.suggested_question_groups?.records ?? status?.suggested_questions ?? [];
  const storedAttributes = status?.attributes ?? [];

  const categories = faqQuery.data?.categories ?? [];
  const studyAndMarks =
    categories.find((c) => c.category === "Study and marks")?.items ?? [];
  const parentsAndComm =
    categories.find((c) => c.category === "Parents and communication")?.items ?? [];

  const busy = chatMutation.isPending || faqAnswerMutation.isPending;

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Enter a question.");
      return;
    }
    setError(null);
    const nextMessages: MessageItem[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");

    try {
      const apiMessages = nextMessages.map(({ role, content }) => ({ role, content }));
      const res = await chatMutation.mutateAsync(apiMessages);
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: res.answer,
          source: res.source,
          basedOn: res.based_on ?? [],
          llmUnavailable: res.llm_unavailable,
          offlineSuggestions: res.offline_suggestions ?? [],
        },
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Unable to reach assistant.");
    }
  };

  const handleFaqChipClick = async (faqId: number, question: string) => {
    setError(null);
    const nextMessages: MessageItem[] = [...messages, { role: "user", content: question }];
    setMessages(nextMessages);

    try {
      const res = await faqAnswerMutation.mutateAsync(faqId);
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: res.answer,
          source: res.source ?? "builtin",
          basedOn: [],
          llmUnavailable: false,
          offlineSuggestions: [],
        },
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Unable to load built-in answer.");
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  if (statusQuery.isLoading || faqQuery.isLoading) {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 space-y-3">
        <div className="h-4 w-48 bg-gray-200 rounded animate-pulse" />
        <div className="h-24 w-full bg-gray-100 rounded animate-pulse" />
      </div>
    );
  }

  if (statusQuery.isError) {
    return (
      <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
        Unable to load assistant status.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 bg-white border border-[#E5E7EB] rounded-[6px] flex flex-col min-h-[560px]">
        <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1F2937]">Assistant</h2>
          {!configured && (
            <span className="text-xs font-medium px-2.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded">
              Offline built-in mode
            </span>
          )}
        </div>

        <div className="flex-1 p-4 space-y-3 overflow-y-auto">
          {!configured && (
            <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-[6px] p-4 text-sm text-[#1F2937]">
              Built-in answers are available. Add a Gemini API key for open-ended questions.
            </div>
          )}

          {messages.length === 0 && configured && (
            <div className="text-sm text-gray-600">
              Ask a general question about teaching, study techniques, or parenting, query your stored student records, or click a built-in question on the right.
            </div>
          )}

          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-[6px] px-3.5 py-2.5 text-sm whitespace-pre-wrap border ${
                m.role === "user"
                  ? "bg-[#1F3A5F] text-white border-[#1F3A5F] ml-10"
                  : "bg-[#F7F8FA] text-[#1F2937] border-[#E5E7EB] mr-10"
              }`}
            >
              <div>{m.content}</div>

              {m.role === "assistant" &&
                m.offlineSuggestions &&
                m.offlineSuggestions.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {m.offlineSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleFaqChipClick(s.id, s.question)}
                        className="text-left px-2.5 py-1.5 text-xs text-[#1F3A5F] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50 disabled:opacity-60"
                      >
                        {s.question}
                      </button>
                    ))}
                  </div>
                )}

              {m.role === "assistant" && m.source === "builtin" && (
                <div className="mt-2 pt-1.5 border-t border-[#E5E7EB] text-xs text-gray-500">
                  {m.llmUnavailable
                    ? "Language model unavailable. Showing a built-in answer."
                    : "Built-in answer"}
                </div>
              )}

              {m.role === "assistant" &&
                m.source === "database" &&
                m.basedOn &&
                m.basedOn.length > 0 && (
                  <div className="mt-2 pt-1.5 border-t border-[#E5E7EB] text-xs text-gray-500">
                    Based on: {m.basedOn.join(", ")}
                  </div>
                )}
            </div>
          ))}

          {busy && (
            <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-[6px] px-3.5 py-2.5 text-sm text-gray-500 mr-10">
              Thinking...
            </div>
          )}
        </div>

        <div className="p-3 border-t border-[#E5E7EB]">
          {error && <p className="text-xs text-red-700 mb-2">{error}</p>}
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
              placeholder={
                configured
                  ? "Ask a general question or query student records"
                  : "Ask a built-in question (e.g. tips to improve marks)"
              }
              aria-label="Ask a question"
              className="flex-1 h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] disabled:bg-[#F7F8FA] disabled:text-gray-500 focus:border-[#1F3A5F] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47] disabled:opacity-50"
            >
              <Send size={16} strokeWidth={1.5} />
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>

      <div className="space-y-4">
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4 space-y-4">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-[#1F2937]">About your records</h3>
            <div className="space-y-2">
              {recordSuggestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={!configured || busy}
                  onClick={() => void sendMessage(q)}
                  className="w-full text-left px-3 py-2 text-xs text-[#1F2937] bg-[#F7F8FA] border border-[#E5E7EB] rounded-[4px] hover:bg-gray-100 disabled:opacity-60"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#E5E7EB]">
            <h3 className="text-sm font-semibold text-[#1F2937]">Study and marks</h3>
            <div className="space-y-2">
              {studyAndMarks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFaqChipClick(item.id, item.question)}
                  className="w-full text-left px-3 py-2 text-xs text-[#1F2937] bg-[#F7F8FA] border border-[#E5E7EB] rounded-[4px] hover:bg-gray-100 disabled:opacity-60"
                >
                  {item.question}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#E5E7EB]">
            <h3 className="text-sm font-semibold text-[#1F2937]">Parents and communication</h3>
            <div className="space-y-2">
              {parentsAndComm.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFaqChipClick(item.id, item.question)}
                  className="w-full text-left px-3 py-2 text-xs text-[#1F2937] bg-[#F7F8FA] border border-[#E5E7EB] rounded-[4px] hover:bg-gray-100 disabled:opacity-60"
                >
                  {item.question}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4 space-y-2">
          <h3 className="text-sm font-semibold text-[#1F2937]">Stored parameters</h3>
          <ul className="divide-y divide-[#E5E7EB] text-xs">
            {storedAttributes.map((attr) => (
              <li key={attr.key} className="py-1.5 flex items-center justify-between">
                <span className="font-medium text-[#1F2937]">{attr.label}</span>
                <span className="text-gray-500">{attr.data_type}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
