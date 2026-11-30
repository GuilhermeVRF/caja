import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { api, type ChatImage, type ChatReply } from "../api";
import { CameraIcon, CloseIcon, CollapseIcon, SendIcon, SparkIcon } from "./icons";
import { MarkdownMessage } from "./MarkdownMessage";

const CONVERSATION_KEY = "caja.conversation";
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
    return { image: { media_type: "image/jpeg", data: previewUrl.split(",", 2)[1] }, previewUrl };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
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
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

      {attachment && (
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

      <form className="chat-form" onSubmit={onSubmit}>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={onPickImage}
        />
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
