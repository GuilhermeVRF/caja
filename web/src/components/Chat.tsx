import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { api, type ChatReply } from "../api";
import { CollapseIcon, SendIcon, SparkIcon } from "./icons";
import { MarkdownMessage } from "./MarkdownMessage";

const CONVERSATION_KEY = "caja.conversation";
const SUGGESTIONS = [
  "Troca o fígado de quarta por outra carne",
  "Quanto ainda tenho de VA este mês?",
  "Gastei R$ 118,40 no BH hoje",
  "Deixa o café da manhã mais barato",
];

interface Message {
  role: "user" | "assistant";
  text: string;
  actions?: ChatReply["actions"];
}

function readConversationId(): number | null {
  try {
    const saved = localStorage.getItem(CONVERSATION_KEY);
    return saved ? Number(saved) : null;
  } catch {
    return null;
  }
}

function saveConversationId(id: number | null) {
  try {
    if (id === null) localStorage.removeItem(CONVERSATION_KEY);
    else localStorage.setItem(CONVERSATION_KEY, String(id));
  } catch {
    // Storage unavailable (private mode); the conversation just won't survive a reload.
  }
}

export function Chat({ variant, onCollapse }: { variant: "panel" | "page"; onCollapse?: () => void }) {
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<number | null>(readConversationId);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (conversationId === null) return;
    api
      .conversation(conversationId)
      .then((conversation) => setMessages(conversation.messages))
      .catch(() => {
        saveConversationId(null);
        setConversationId(null);
      });
    // Load the saved conversation once on mount; later turns update state directly.
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || sending) return;
    setDraft("");
    setError(null);
    setMessages((current) => [...current, { role: "user", text: message }]);
    setSending(true);
    try {
      const reply = await api.chat(message, conversationId);
      setConversationId(reply.conversation_id);
      saveConversationId(reply.conversation_id);
      setMessages((current) => [...current, { role: "assistant", text: reply.reply, actions: reply.actions }]);
      if (reply.actions.length) {
        queryClient.invalidateQueries();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível falar com o assistente.");
    } finally {
      setSending(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send(draft);
    }
  };

  const newConversation = () => {
    saveConversationId(null);
    setConversationId(null);
    setMessages([]);
    setError(null);
  };

  return (
    <section className={`chat ${variant === "page" ? "chat-page" : ""}`} aria-label="Assistente do Cajá">
      <header className="chat-header">
        <div className="row">
          <SparkIcon width={22} height={22} />
          <h2>Assistente</h2>
        </div>
        <div className="row">
          {messages.length > 0 && (
            <button className="btn ghost small" onClick={newConversation}>
              Nova conversa
            </button>
          )}
          {onCollapse && (
            <button className="icon-btn" onClick={onCollapse} aria-label="Recolher assistente" title="Recolher assistente">
              <CollapseIcon size={20} />
            </button>
          )}
        </div>
      </header>

      <div className="chat-log" ref={logRef} aria-live="polite">
        {messages.length === 0 && (
          <div className="stack">
            <p className="muted">
              Peça ajustes no cardápio ou conte suas compras. Eu confiro macros e custo antes de sugerir qualquer mudança.
            </p>
            <div className="suggestions">
              {SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} className="suggestion" onClick={() => send(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((message, index) => (
          <div key={index} className={`bubble ${message.role}`}>
            {message.role === "assistant" ? <MarkdownMessage text={message.text} /> : message.text}
            {message.actions?.map((action, actionIndex) => (
              <ActionChip key={actionIndex} action={action} />
            ))}
          </div>
        ))}
        {sending && <div className="bubble assistant typing">Pensando…</div>}
        {error && <div className="error">{error}</div>}
      </div>

      <form className="chat-form" onSubmit={onSubmit}>
        <textarea
          className="textarea"
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Escreva para o assistente…"
          aria-label="Mensagem"
        />
        <button className="btn" type="submit" disabled={sending || !draft.trim()} aria-label="Enviar">
          <SendIcon width={20} height={20} />
        </button>
      </form>
    </section>
  );
}

function ActionChip({ action }: { action: ChatReply["actions"][number] }) {
  if (action.type === "menu_draft_saved") {
    return (
      <div style={{ marginTop: 8 }}>
        <Link className="pill caja" to="/semana">
          Rascunho salvo · ver na Semana →
        </Link>
      </div>
    );
  }
  if (action.type === "purchase_registered") {
    return (
      <div style={{ marginTop: 8 }}>
        <Link className="pill ok" to="/va">
          Compra registrada · ver VA →
        </Link>
      </div>
    );
  }
  return null;
}
