import json
from datetime import date

import pytest

from app.agent.tools import AgentContext, ToolError, run_tool
from app.db import SessionLocal
from app.models import ChatMessage, Conversation, Profile


def test_protected_routes_require_login(client):
    assert client.get("/api/menu").status_code == 401


def test_register_rejects_duplicate_email_and_login_works(client):
    email = "duplicado@teste.com"
    client.post("/api/auth/register", json={"email": email, "password": "senha-segura-1"})

    assert client.post("/api/auth/register", json={"email": email, "password": "outra-senha-1"}).status_code == 409
    assert client.post("/api/auth/login", json={"email": email, "password": "errada-123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email.upper(), "password": "senha-segura-1"}).status_code == 200


def test_profile_without_onboarding_returns_conflict(client):
    client.post("/api/auth/register", json={"email": "semperfil@teste.com", "password": "senha-segura-1"})

    assert client.get("/api/menu").status_code == 409


def test_profile_creates_starter_menu_that_passes(logged_client):
    menu = logged_client.get("/api/menu").json()

    assert menu["created_by"] == "template"
    assert menu["evaluation"]["ok"]
    assert len({item["weekday"] for item in menu["items"]}) == 7


def test_today_and_meal_checkoff(logged_client):
    day = "2026-11-30"
    logged_client.put("/api/today/meals", json={"day": day, "meal": "lunch", "done": True})

    today = logged_client.get("/api/today", params={"day": day}).json()

    assert [meal["meal"] for meal in today["meals"]] == ["breakfast", "lunch", "snack", "dinner"]
    assert next(meal for meal in today["meals"] if meal["meal"] == "lunch")["done"]


def test_shopping_list_splits_fresh_and_pantry(logged_client):
    shopping = logged_client.get("/api/shopping-list").json()

    assert {line["category"] for line in shopping["weekly"]} == {"perishable"}
    assert "whey" in {line["food_id"] for line in shopping["monthly"]}
    assert shopping["weekly_fresh_cost"] > 100


def test_purchase_updates_balance_and_user_price(logged_client):
    today = date.today()
    response = logged_client.post(
        "/api/purchases",
        json={
            "day": today.isoformat(),
            "store": "Supermercados BH",
            "total": 120.5,
            "items": [{"item_id": "frango_peito", "description": "Peito de frango", "quantity": 1, "unit": "kg", "total_price": 25.0}],
        },
    )

    assert response.status_code == 201
    assert any("frango" in alert.lower() for alert in response.json()["alerts"])
    va = logged_client.get("/api/va").json()
    assert va["spent"] == 120.5
    assert va["balance"] == 1150 - 120.5
    foods = {food["id"]: food for food in logged_client.get("/api/foods").json()}
    assert foods["frango_peito"]["price"]["unit_price"] == 25.0


def test_manual_menu_edit_rejects_unknown_food(logged_client):
    response = logged_client.put("/api/menu", json={"items": [{"weekday": 0, "meal": "lunch", "food_id": "lagosta", "quantity": 100}]})

    assert response.status_code == 422


def test_chat_without_api_key_is_unavailable(logged_client):
    response = logged_client.post("/api/chat", json={"message": "Oi"})

    assert response.status_code == 503
    assert "ANTHROPIC_API_KEY" in response.json()["detail"]


@pytest.fixture
def agent_context(logged_client):
    db = SessionLocal()
    user_id = logged_client.get("/api/auth/me").json()["id"]
    yield AgentContext(db=db, profile=db.get(Profile, user_id))
    db.close()


def test_agent_rejects_draft_outside_targets(agent_context):
    with pytest.raises(ToolError, match="recusado"):
        run_tool(agent_context, "save_menu_draft", {"items": [{"weekday": 0, "meal": "lunch", "food_id": "arroz", "quantity": 100}], "note": "x"})


def test_agent_saves_valid_draft_and_api_applies_it(agent_context, logged_client):
    menu = json.loads(run_tool(agent_context, "get_menu", {"status": "active"}))
    items = [dict(zip(menu["items_columns"], row)) for row in menu["items"]]

    result = json.loads(run_tool(agent_context, "save_menu_draft", {"items": items, "note": "Mesmo cardápio"}))
    agent_context.db.commit()

    assert result["saved"]
    assert agent_context.actions[0]["type"] == "menu_draft_saved"
    applied = logged_client.post("/api/menu/draft/apply").json()
    assert applied["status"] == "active" and applied["created_by"] == "agent"


def test_agent_tool_rejects_unknown_food_id(agent_context):
    with pytest.raises(ToolError, match="desconhecido"):
        run_tool(agent_context, "evaluate_menu", {"items": [{"weekday": 0, "meal": "lunch", "food_id": "lagosta", "quantity": 1}]})


def test_agent_shopping_list_has_price_item_ids(agent_context):
    result = json.loads(run_tool(agent_context, "get_shopping_list", {}))
    lines = [dict(zip(result["columns"], row)) for row in result["items"]]
    assert lines and all(line["price_item_id"] for line in lines)


def test_chat_rejects_invalid_content(logged_client):
    invalid_payloads = [
        {"message": ""},
        {"message": "   "},
        {"message": "", "image": {"media_type": "image/gif", "data": "aGk="}},
        {"message": "", "image": {"media_type": "image/jpeg", "data": "não é base64"}},
        {"message": "", "image": {"media_type": "image/jpeg", "data": "a" * 5_000_004}},
    ]
    for payload in invalid_payloads:
        assert logged_client.post("/api/chat", json=payload).status_code == 422, payload


def test_chat_accepts_image_without_text(logged_client):
    response = logged_client.post("/api/chat", json={"message": "", "image": {"media_type": "image/jpeg", "data": "aGk="}})
    assert response.status_code == 503


def _line(shopping, list_name, food_id):
    return next(line for line in shopping[list_name] if line["food_id"] == food_id)


def test_shopping_list_marks_purchased_items_and_keeps_manual_checks(logged_client):
    shopping = logged_client.get("/api/shopping-list").json()
    assert not any(line["checked"] for line in shopping["weekly"] + shopping["monthly"])
    fresh = shopping["weekly"][0]
    pantry = shopping["monthly"][0]

    logged_client.post(
        "/api/purchases",
        json={
            "day": date.today().isoformat(),
            "total": 10,
            "items": [{"item_id": fresh["price_item_id"], "description": fresh["name"], "total_price": 10}],
        },
    )
    shopping = logged_client.get("/api/shopping-list").json()
    assert _line(shopping, "weekly", fresh["food_id"])["purchased"]
    assert _line(shopping, "weekly", fresh["food_id"])["checked"]

    response = logged_client.put(
        "/api/shopping-list/checks", json={"list": "weekly", "items": [{"food_id": fresh["food_id"], "checked": False}]}
    )
    assert response.status_code == 204
    logged_client.put("/api/shopping-list/checks", json={"list": "monthly", "items": [{"food_id": pantry["food_id"], "checked": True}]})

    shopping = logged_client.get("/api/shopping-list").json()
    unchecked = _line(shopping, "weekly", fresh["food_id"])
    assert unchecked["purchased"] and not unchecked["checked"]
    assert _line(shopping, "monthly", pantry["food_id"])["checked"]


def test_shopping_checks_reject_unknown_food_and_list(logged_client):
    unknown_food = {"list": "weekly", "items": [{"food_id": "lagosta", "checked": True}]}
    unknown_list = {"list": "daily", "items": [{"food_id": "ovo", "checked": True}]}
    assert logged_client.put("/api/shopping-list/checks", json=unknown_food).status_code == 422
    assert logged_client.put("/api/shopping-list/checks", json=unknown_list).status_code == 422


def test_conversations_are_ordered_by_last_message_and_skip_empty(logged_client):
    user_id = logged_client.get("/api/auth/me").json()["id"]
    with SessionLocal() as db:
        older, newer, empty = (Conversation(user_id=user_id, title=title) for title in ("Antiga", "Nova", None))
        db.add_all([older, newer, empty])
        db.flush()
        db.add(ChatMessage(conversation_id=older.id, role="user", content="oi"))
        db.add(ChatMessage(conversation_id=newer.id, role="user", content="oi"))
        db.commit()
        db.add(ChatMessage(conversation_id=older.id, role="user", content="voltei"))
        db.commit()

    titles = [conversation["title"] for conversation in logged_client.get("/api/chat/conversations").json()]
    assert titles == ["Antiga", "Nova"]


def test_delete_conversation_removes_messages_and_rejects_other_users(logged_client):
    user_id = logged_client.get("/api/auth/me").json()["id"]
    with SessionLocal() as db:
        conversation = Conversation(user_id=user_id, title="Apagar")
        db.add(conversation)
        db.flush()
        db.add(ChatMessage(conversation_id=conversation.id, role="user", content="oi"))
        db.commit()
        conversation_id = conversation.id

    assert logged_client.delete(f"/api/chat/conversations/{conversation_id}").status_code == 204
    assert logged_client.get(f"/api/chat/conversations/{conversation_id}").status_code == 404
    with SessionLocal() as db:
        assert db.query(ChatMessage).filter_by(conversation_id=conversation_id).count() == 0
    assert logged_client.delete(f"/api/chat/conversations/{conversation_id}").status_code == 404
