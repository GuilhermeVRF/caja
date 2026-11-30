import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { api, type ChatImage, type ChatReply, type ConversationSummary } from "../api";
import { relativeDay } from "../format";
import { CameraIcon, CloseIcon, CollapseIcon, HistoryIcon, SendIcon, SparkIcon, TrashIcon } from "./icons";
import { MarkdownMessage } from "./MarkdownMessage";
import { useConfirm } from "./ui";

const CONVERSATION_KEY = "caja.conversation";
/** Stored instead of an id after "Nova conversa", so this device stays on a blank chat. */
const NEW_CONVERSATION = "new";
const IMAGE_MAX_SIDE = 1600;
const IMAGE_QUALITY = 0.85;
const SUGGESTIONS = [
  "Troca o fígado de quarta por outra carne",
  "Quanto ainda tenho de VA este mês?",
  "Gastei R$ 118,40 no BH hoje",
  "Deixa o café da manhã mais barato",
];

interface Message {
  role: "user" | "assistant";
  text: string;
  imageUrl?: string;
  actions?: ChatReply["actions"];
}

interface Attachment {
  image: ChatImage;
  previewUrl: string;
}

/** Shrink a photo to a JPEG small enough to send (a few hundred KB) while keeping receipts legible. */
async function prepareImage(file: File): Promise<Attachment> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Não consegui abrir essa imagem."));
      element.src = sourceUrl;
    });
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const previewUrl = canvas.toDataURL("image/jpeg", IMAGE_QUALITY);
    return {
      image: { media_type: "image/jpeg", data: previewUrl.split(",", 2)[1] },
      previewUrl,
    };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

/** The conversation this device had open: an id, a blank chat started on purpose, or nothing saved. */
function readSavedConversation(): number | typeof NEW_CONVERSATION | null {
  try {
    const saved = localStorage.getItem(CONVERSATION_KEY);
    if (saved === NEW_CONVERSATION) return NEW_CONVERSATION;
    return saved ? Number(saved) : null;
  } catch {
    return null;
  }
}

function saveConversation(value: number | typeof NEW_CONVERSATION) {
  try {
    localStorage.setItem(CONVERSATION_KEY, String(value));
  } catch {
    // Storage unavailable (private mode); the chat falls back to the most recent conversation.
  }
}

export function Chat({ variant, onCollapse }: { variant: "panel" | "page"; onCollapse?: () => void }) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const history = useQuery({
    queryKey: ["conversations"],
    queryFn: api.conversations,
    enabled: showHistory,
  });
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const openConversation = async (id: number) => {
    const conversation = await api.conversation(id);
    setConversationId(conversation.id);
    setMessages(conversation.messages);
    saveConversation(conversation.id);
  };

  const openLatestConversation = async () => {
    const [latest] = await api.conversations();
    if (latest) await openConversation(latest.id);
  };

  useEffect(() => {
    // On mount, reopen this device's conversation; without one, continue the most recent from any device.
    const saved = readSavedConversation();
    if (saved === NEW_CONVERSATION) return;
    const load = saved === null ? openLatestConversation() : openConversation(saved).catch(openLatestConversation);
    load.catch(() => {
      // Leave the chat blank; sending a message starts a new conversation.
    });
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({
      top: logRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, sending]);

  const send = async (text: string) => {
    const message = text.trim();
    const sentAttachment = attachment;
    if ((!message && !sentAttachment) || sending) return;
    setDraft("");
    setAttachment(null);
    setError(null);
    setMessages((current) => [...current, { role: "user", text: message, imageUrl: sentAttachment?.previewUrl }]);
    setSending(true);
    try {
      const reply = await api.chat(message, conversationId, sentAttachment?.image);
      setConversationId(reply.conversation_id);
      saveConversation(reply.conversation_id);
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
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

  const onPickImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setAttachment(await prepareImage(file));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui abrir essa imagem.");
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
    saveConversation(NEW_CONVERSATION);
    setConversationId(null);
    setMessages([]);
    setError(null);
    setShowHistory(false);
  };

  const deleteConversation = async (id: number) => {
    const confirmed = await confirm({
      title: "Apagar esta conversa?",
      message: "As mensagens são apagadas de vez. Compras e rascunhos feitos nela continuam salvos.",
      confirmLabel: "Apagar",
      tone: "danger",
    });
    if (!confirmed) return;
    setError(null);
    try {
      await api.deleteConversation(id);
      queryClient.setQueryData<ConversationSummary[]>(["conversations"], (current) =>
        current?.filter((conversation) => conversation.id !== id),
      );
      if (id === conversationId) {
        saveConversation(NEW_CONVERSATION);
        setConversationId(null);
        setMessages([]);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui apagar essa conversa.");
    }
  };

  const pickConversation = async (id: number) => {
    setError(null);
    try {
      await openConversation(id);
      setShowHistory(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui abrir essa conversa.");
    }
  };

  return (
    <section className={`chat ${variant === "page" ? "chat-page" : ""}`} aria-label="Assistente do Cajá">
      <header className="chat-header">
        <div className="row">
          <SparkIcon width={22} height={22} />
          <h2>Assistente</h2>
        </div>
        <div className="row">
          {(messages.length > 0 || showHistory) && (
            <button className="btn ghost small" onClick={newConversation}>
              Nova conversa
            </button>
          )}
          <button
            className="icon-btn"
            onClick={() => setShowHistory((open) => !open)}
            aria-pressed={showHistory}
            aria-label="Conversas anteriores"
            title="Conversas anteriores"
          >
            <HistoryIcon size={20} />
          </button>
          {onCollapse && (
            <button className="icon-btn" onClick={onCollapse} aria-label="Recolher assistente" title="Recolher assistente">
              <CollapseIcon size={20} />
            </button>
          )}
        </div>
      </header>

      {showHistory ? (
        <div className="chat-log">
          <p className="section-label">Conversas anteriores</p>
          {history.isPending && <p className="muted">Carregando…</p>}
          {history.error && <div className="error">Não consegui carregar as conversas.</div>}
          {history.data?.length === 0 && <p className="muted">Nenhuma conversa ainda.</p>}
          {history.data && history.data.length > 0 && (
            <div className="group">
              {history.data.map((conversation) => (
                <div
                  key={conversation.id}
                  className={`group-row conversation-row ${conversation.id === conversationId ? "current" : ""}`}
                >
                  <button className="conversation-open" onClick={() => pickConversation(conversation.id)}>
                    <span className="grow title">{conversation.title || "Sem título"}</span>
                    <span className="meta">{relativeDay(conversation.last_message_at)}</span>
                  </button>
                  <button
                    className="icon-btn"
                    onClick={() => deleteConversation(conversation.id)}
                    aria-label={`Apagar a conversa ${conversation.title || "sem título"}`}
                    title="Apagar conversa"
                  >
                    <TrashIcon size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {error && <div className="error">{error}</div>}
        </div>
      ) : (
        <div className="chat-log" ref={logRef} aria-live="polite">
          {messages.length === 0 && (
            <div className="stack">
              <p className="muted">
                Peça ajustes no cardápio ou conte suas compras. Pode mandar a foto do cupom fiscal que eu monto a compra
                cruzando com sua lista. Eu confiro macros e custo antes de sugerir qualquer mudança.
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
              {message.imageUrl && <img className="bubble-image" src={message.imageUrl} alt="Foto enviada" />}
              {message.role === "assistant" ? <MarkdownMessage text={message.text} /> : message.text}
              {message.actions?.map((action, actionIndex) => (
                <ActionChip key={actionIndex} action={action} />
              ))}
            </div>
          ))}
          {sending && <div className="bubble assistant typing">Pensando…</div>}
          {error && <div className="error">{error}</div>}
        </div>
      )}

      {!showHistory && attachment && (
        <div className="chat-attachment">
          <img src={attachment.previewUrl} alt="Foto anexada" />
          <button
            type="button"
            className="icon-btn"
            onClick={() => setAttachment(null)}
            aria-label="Remover foto"
            title="Remover foto"
          >
            <CloseIcon size={18} />
          </button>
        </div>
      )}

      <form className="chat-form" onSubmit={onSubmit} hidden={showHistory}>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={onPickImage} />
        <button
          type="button"
          className="icon-btn"
          onClick={() => fileRef.current?.click()}
          disabled={sending}
          aria-label="Enviar foto do cupom fiscal"
          title="Enviar foto do cupom fiscal"
        >
          <CameraIcon size={22} />
        </button>
        <textarea
          className="textarea"
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={attachment ? "Algo a acrescentar? (opcional)" : "Escreva para o assistente…"}
          aria-label="Mensagem"
        />
        <button className="btn" type="submit" disabled={sending || (!draft.trim() && !attachment)} aria-label="Enviar">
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
