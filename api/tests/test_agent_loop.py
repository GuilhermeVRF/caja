from types import SimpleNamespace

from app.agent import runner
from app.config import get_settings
from app.db import SessionLocal
from app.models import ChatMessage, Conversation, Profile
from app.routers.chat import _visible_text
from app.schemas import ImageIn

PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


class FakeBlock(SimpleNamespace):
    def model_dump(self, **_):
        return {key: value for key, value in vars(self).items()}


def _response(stop_reason, *blocks):
    return SimpleNamespace(stop_reason=stop_reason, content=list(blocks))


def test_turn_runs_tool_then_persists_history(logged_client, monkeypatch):
    replies = iter(
        [
            _response("tool_use", FakeBlock(type="tool_use", id="toolu_1", name="get_va_balance", input={"month": None})),
            _response("end_turn", FakeBlock(type="text", text="Seu saldo está ótimo.")),
        ]
    )
    sent = []

    def fake_create(_client, messages):
        sent.append(messages)
        return next(replies)

    monkeypatch.setattr(runner, "_create_message", fake_create)
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    user_id = logged_client.get("/api/auth/me").json()["id"]

    with SessionLocal() as db:
        conversation = Conversation(user_id=user_id)
        db.add(conversation)
        db.commit()
        reply, actions = runner.run_turn(db, db.get(Profile, user_id), conversation, "Quanto sobra do VA?")
        stored = db.query(ChatMessage).filter_by(conversation_id=conversation.id).order_by(ChatMessage.id).all()

    assert reply == "Seu saldo está ótimo."
    assert actions == []
    assert [message.role for message in stored] == ["user", "assistant", "user", "assistant"]
    tool_result = sent[1][-1]["content"][0]
    assert tool_result["type"] == "tool_result" and "balance" in tool_result["content"]


def test_refusal_does_not_persist_turn(logged_client, monkeypatch):
    monkeypatch.setattr(runner, "_create_message", lambda *_: _response("refusal"))
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    user_id = logged_client.get("/api/auth/me").json()["id"]

    with SessionLocal() as db:
        conversation = Conversation(user_id=user_id)
        db.add(conversation)
        db.commit()
        try:
            runner.run_turn(db, db.get(Profile, user_id), conversation, "?")
        except runner.AgentUnavailable:
            pass
        assert db.query(ChatMessage).filter_by(conversation_id=conversation.id).count() == 0


def test_image_is_sent_to_model_but_not_stored(logged_client, monkeypatch):
    sent = []

    def fake_create(_client, messages):
        sent.append(messages)
        return _response("end_turn", FakeBlock(type="text", text="| item | valor |"))

    monkeypatch.setattr(runner, "_create_message", fake_create)
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    user_id = logged_client.get("/api/auth/me").json()["id"]

    with SessionLocal() as db:
        conversation = Conversation(user_id=user_id)
        db.add(conversation)
        db.commit()
        runner.run_turn(db, db.get(Profile, user_id), conversation, "", ImageIn(media_type="image/png", data=PIXEL))
        stored = db.query(ChatMessage).filter_by(conversation_id=conversation.id).order_by(ChatMessage.id).all()
        title = conversation.title

    first_block = sent[0][-1]["content"][0]
    assert first_block["type"] == "image" and first_block["source"]["data"] == PIXEL
    assert PIXEL not in str(stored[0].content)
    assert stored[0].content[0] == {"type": "text", "text": runner.IMAGE_PLACEHOLDER}
    assert title == "Cupom fiscal"
    assert _visible_text("user", stored[0].content) == "📷 Cupom fiscal"


def test_visible_text_strips_date_prefix_from_blocks():
    content = [{"type": "text", "text": runner.IMAGE_PLACEHOLDER}, {"type": "text", "text": "[Hoje: 2026-11-30]\nfoi no BH"}]
    assert _visible_text("user", content) == "📷 Cupom fiscal\n\nfoi no BH"
    assert _visible_text("user", "[Hoje: 2026-11-30]\noi") == "oi"


def test_request_drops_thinking_blocks_with_edited_prefix(monkeypatch):
    captured = {}

    class FakeMessages:
        def create(self, **kwargs):
            captured.update(kwargs)
            return _response("end_turn")

    client = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    runner._create_message(client, [{"role": "user", "content": "oi"}])

    assert captured["thinking"]["block_binding"] == {"prefix_mismatch_behavior": "drop_block"}
    assert runner.THINKING_BINDING_BETA in captured["betas"]
