from types import SimpleNamespace

from app.agent import runner
from app.config import get_settings
from app.db import SessionLocal
from app.models import ChatMessage, Conversation, Profile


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
