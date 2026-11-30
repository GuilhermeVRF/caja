"""Chat with the Cajá agent."""

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select

from app.agent.runner import IMAGE_PLACEHOLDER, AgentUnavailable, run_turn
from app.models import ChatMessage, Conversation
from app.schemas import ChatIn, ChatOut
from app.security import CurrentProfile, DbSession

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post("", response_model=ChatOut)
def send_message(payload: ChatIn, profile: CurrentProfile, db: DbSession) -> ChatOut:
    """Send a message to the agent, creating a conversation when none is given."""
    conversation = _conversation(db, profile.user_id, payload.conversation_id)
    try:
        reply, actions = run_turn(db, profile, conversation, payload.message, payload.image)
    except AgentUnavailable as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(error)) from None
    return ChatOut(conversation_id=conversation.id, reply=reply, actions=actions)


def _conversation(db: DbSession, user_id: int, conversation_id: int | None) -> Conversation:
    if conversation_id is None:
        conversation = Conversation(user_id=user_id)
        db.add(conversation)
        db.commit()
        return conversation
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversa não encontrada.")
    return conversation


@router.get("/conversations")
def list_conversations(profile: CurrentProfile, db: DbSession) -> list[dict]:
    """List the 30 conversations with the most recent activity; empty ones are left out."""
    last_message_at = func.max(ChatMessage.created_at).label("last_message_at")
    rows = db.execute(
        select(Conversation, last_message_at)
        .join(ChatMessage)
        .where(Conversation.user_id == profile.user_id)
        .group_by(Conversation.id)
        .order_by(last_message_at.desc(), Conversation.id.desc())
        .limit(30)
    )
    return [
        {"id": conversation.id, "title": conversation.title, "created_at": conversation.created_at, "last_message_at": last}
        for conversation, last in rows
    ]


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conversation_id: int, profile: CurrentProfile, db: DbSession) -> None:
    """Delete a conversation and its messages; purchases and drafts made in it are kept."""
    db.delete(_conversation(db, profile.user_id, conversation_id))
    db.commit()


@router.get("/conversations/{conversation_id}")
def read_conversation(conversation_id: int, profile: CurrentProfile, db: DbSession) -> dict:
    """Return the visible messages (user text and assistant text) of a conversation."""
    conversation = _conversation(db, profile.user_id, conversation_id)
    messages = []
    for message in conversation.messages:
        text = _visible_text(message.role, message.content)
        if text:
            messages.append({"role": message.role, "text": text})
    return {"id": conversation.id, "title": conversation.title, "messages": messages}


def _visible_text(role: str, content: list | str) -> str:
    if isinstance(content, str):
        return _strip_date_prefix(role, content)
    texts = []
    for block in content:
        if block.get("type") != "text":
            continue
        text = block.get("text", "")
        texts.append("📷 Cupom fiscal" if text == IMAGE_PLACEHOLDER else _strip_date_prefix(role, text))
    return "\n\n".join(text for text in texts if text).strip()


def _strip_date_prefix(role: str, text: str) -> str:
    if role == "user" and text.startswith("[Hoje:"):
        return text.split("\n", 1)[1] if "\n" in text else ""
    return text
