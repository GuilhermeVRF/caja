"""Tools exposed to the Cajá agent and their handlers.

Every handler goes through the same validation and services as the REST API;
the agent never touches the database directly.
"""

import json
from dataclasses import dataclass, field
from datetime import date

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import nutrition
from app.models import Food, Menu, Profile, Purchase
from app.routers.va import register_purchase
from app.schemas import MenuItemIn, PurchaseIn
from app.services import (
    annotate_shopping_status,
    current_prices,
    evaluate_entries,
    get_menu,
    load_foods,
    menu_entries,
    month_start,
    profile_targets,
    purchase_alerts,
    record_receipt_prices,
    replace_menu_items,
    spending_breakdown,
    va_balance,
)


class ToolError(Exception):
    """Error reported back to the model as an ``is_error`` tool result."""


@dataclass
class AgentContext:
    db: Session
    profile: Profile
    actions: list[dict] = field(default_factory=list)


MONTH_PROPERTY = {
    "anyOf": [{"type": "string"}, {"type": "null"}],
    "description": "Primeiro dia do mês no formato AAAA-MM-DD, ou null para o mês atual.",
}
MENU_ITEMS_PROPERTY = {
    "type": "array",
    "description": "Todos os itens da semana. Quantidade na unidade do alimento: g (peso cru, como comprado), ml ou un.",
    "items": {
        "type": "object",
        "properties": {
            "weekday": {"type": "integer", "description": "0 = segunda ... 6 = domingo"},
            "meal": {"type": "string", "enum": ["breakfast", "lunch", "snack", "dinner"]},
            "food_id": {"type": "string"},
            "quantity": {"type": "number"},
        },
        "required": ["weekday", "meal", "food_id", "quantity"],
        "additionalProperties": False,
    },
}

TOOLS = [
    {
        "name": "get_profile",
        "description": "Perfil do usuário (dados físicos, objetivo, restrições, preferências), metas diárias com faixas aceitas e orçamento do VA.",
        "input_schema": {"type": "object", "properties": {}, "required": [], "additionalProperties": False},
        "strict": True,
    },
    {
        "name": "list_foods",
        "description": "Catálogo de alimentos disponíveis: id, nome, categoria, unidade de porção, macros por 100 g/ml e preço atual. Só estes food_id podem entrar em cardápios.",
        "input_schema": {"type": "object", "properties": {}, "required": [], "additionalProperties": False},
        "strict": True,
    },
    {
        "name": "get_shopping_list",
        "description": "Lista de compras derivada do cardápio ativo: price_item_id, nome, categoria, unidade de compra, quantidade semanal, produto/embalagem de referência e checked (já comprado ou marcado na semana, para perecíveis, ou no mês, para os demais). Use para cruzar itens de um cupom fiscal com o que estava planejado e para dizer o que falta comprar.",
        "input_schema": {"type": "object", "properties": {}, "required": [], "additionalProperties": False},
        "strict": True,
    },
    {
        "name": "get_menu",
        "description": "Cardápio ativo (ou rascunho) da semana, com a avaliação de macros por dia, média, custo semanal e mensal.",
        "input_schema": {
            "type": "object",
            "properties": {"status": {"type": "string", "enum": ["active", "draft"]}},
            "required": ["status"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "name": "evaluate_menu",
        "description": "Calcula macros por dia, média semanal, custo e se o cardápio cabe nas faixas e no orçamento. Não salva nada.",
        "input_schema": {
            "type": "object",
            "properties": {"items": MENU_ITEMS_PROPERTY},
            "required": ["items"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "name": "save_menu_draft",
        "description": "Salva um cardápio semanal completo como rascunho para o usuário revisar e aplicar no app. Recusado se não passar na avaliação.",
        "input_schema": {
            "type": "object",
            "properties": {
                "items": MENU_ITEMS_PROPERTY,
                "note": {"type": "string", "description": "Resumo curto do que mudou, mostrado ao usuário."},
            },
            "required": ["items", "note"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "name": "get_va_balance",
        "description": "Saldo do vale-alimentação no mês: creditado, gasto, saldo, projeção de gasto, gasto planejado pelo cardápio e gasto por categoria.",
        "input_schema": {
            "type": "object",
            "properties": {"month": MONTH_PROPERTY},
            "required": ["month"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "name": "list_purchases",
        "description": "Compras registradas no mês, com itens.",
        "input_schema": {
            "type": "object",
            "properties": {"month": MONTH_PROPERTY},
            "required": ["month"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "name": "register_purchase",
        "description": "Registra uma compra informada pelo usuário. Itens com item_id, quantidade e unidade também atualizam o histórico de preços dele.",
        "input_schema": {
            "type": "object",
            "properties": {
                "day": {"type": "string", "description": "Data da compra, AAAA-MM-DD."},
                "store": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                "total": {"type": "number"},
                "paid_with_va": {"type": "boolean"},
                "items": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "item_id": {
                                "anyOf": [{"type": "string"}, {"type": "null"}],
                                "description": "price_item_id do catálogo, se o item corresponder a um alimento.",
                            },
                            "description": {"type": "string"},
                            "quantity": {"anyOf": [{"type": "number"}, {"type": "null"}]},
                            "unit": {"anyOf": [{"type": "string", "enum": ["kg", "L", "un"]}, {"type": "null"}]},
                            "total_price": {"type": "number"},
                        },
                        "required": ["item_id", "description", "quantity", "unit", "total_price"],
                        "additionalProperties": False,
                    },
                },
            },
            "required": ["day", "store", "total", "paid_with_va", "items"],
            "additionalProperties": False,
        },
        "strict": True,
    },
]


def run_tool(context: AgentContext, name: str, tool_input: dict) -> str:
    """Execute a tool and return its JSON result.

    Raises:
        ToolError: For unknown tools, invalid input or a rejected action.
    """
    handler = HANDLERS.get(name)
    if handler is None:
        raise ToolError(f"Ferramenta desconhecida: {name}")
    try:
        result = handler(context, tool_input)
    except ValidationError as error:
        raise ToolError(f"Entrada inválida: {error.errors(include_url=False)}") from None
    return json.dumps(result, ensure_ascii=False, default=str)


def _get_profile(context: AgentContext, _: dict) -> dict:
    profile = context.profile
    return {
        "name": profile.name,
        "sex": profile.sex,
        "birth_date": profile.birth_date,
        "weight_kg": float(profile.weight_kg),
        "height_cm": profile.height_cm,
        "activity_factor": float(profile.activity_factor),
        "goal": profile.goal,
        "meals_per_day": profile.meals_per_day,
        "restrictions": profile.restrictions,
        "preferences": profile.preferences,
        "va_monthly": float(profile.va_monthly),
        "target_use_pct": profile.target_use_pct,
        "menu_budget_monthly": float(profile.va_monthly) * profile.target_use_pct / 100,
        "targets": profile_targets(profile),
    }


def _list_foods(context: AgentContext, _: dict) -> dict:
    prices = current_prices(context.db, context.profile.user_id)
    foods = []
    for food in context.db.scalars(select(Food).order_by(Food.id)):
        price = prices.get(food.price_item_id)
        foods.append(
            {
                "food_id": food.id,
                "name": food.name,
                "category": food.category,
                "serving_unit": food.serving_unit,
                "unit_weight_g": float(food.unit_weight_g) if food.unit_weight_g is not None else None,
                "edible_fraction": float(food.edible_fraction),
                "per_100": [float(food.kcal), float(food.protein_g), float(food.carbs_g), float(food.fat_g)],
                "price_item_id": food.price_item_id,
                "price": f"R$ {price.unit_price:.2f}/{price.unit} ({price.source}, {price.reference_date})" if price else None,
            }
        )
    return {"columns_per_100": ["kcal", "protein_g", "carbs_g", "fat_g"], "foods": foods}


def _get_shopping_list(context: AgentContext, _: dict) -> dict:
    menu = get_menu(context.db, context.profile.user_id, "active")
    if menu is None:
        raise ToolError("Não há cardápio ativo, então não há lista de compras. Use list_foods para cruzar os itens.")
    lines = nutrition.shopping_list(menu_entries(menu), load_foods(context.db), current_prices(context.db, context.profile.user_id))
    today = date.today()
    for list_name in ("weekly", "monthly"):
        list_lines = [line for line in lines if (line["category"] == "perishable") == (list_name == "weekly")]
        annotate_shopping_status(context.db, context.profile.user_id, list_name, list_lines, today)
    keys = ("price_item_id", "name", "category", "unit", "weekly_amount", "product", "package", "checked")
    return {"columns": list(keys), "items": [[line[key] for key in keys] for line in lines]}


def _get_menu(context: AgentContext, tool_input: dict) -> dict:
    menu = get_menu(context.db, context.profile.user_id, tool_input["status"])
    if menu is None:
        raise ToolError(f"Não há cardápio com status {tool_input['status']}.")
    return {
        "menu_id": menu.id,
        "note": menu.note,
        "items": [[item.weekday, item.meal, item.food_id, float(item.quantity)] for item in menu.items],
        "items_columns": ["weekday", "meal", "food_id", "quantity"],
        "evaluation": _compact_evaluation(evaluate_entries(context.db, context.profile, menu_entries(menu))),
    }


def _evaluate_menu(context: AgentContext, tool_input: dict) -> dict:
    entries = _parse_items(context, tool_input["items"])
    return _compact_evaluation(evaluate_entries(context.db, context.profile, entries))


def _save_menu_draft(context: AgentContext, tool_input: dict) -> dict:
    entries = _parse_items(context, tool_input["items"])
    evaluation = evaluate_entries(context.db, context.profile, entries)
    if not evaluation["ok"]:
        raise ToolError(
            "Cardápio recusado: precisa ter os 7 dias, ficar nas faixas de macros e no orçamento. "
            f"Avaliação: {json.dumps(_compact_evaluation(evaluation), ensure_ascii=False)}"
        )
    previous = get_menu(context.db, context.profile.user_id, "draft")
    if previous is not None:
        previous.status = "archived"
    menu = Menu(user_id=context.profile.user_id, status="draft", created_by="agent", note=tool_input["note"][:500])
    replace_menu_items(menu, entries)
    context.db.add(menu)
    context.db.flush()
    context.actions.append({"type": "menu_draft_saved", "menu_id": menu.id, "note": menu.note})
    return {"saved": True, "menu_id": menu.id, "status": "draft", "evaluation": _compact_evaluation(evaluation)}


def _parse_items(context: AgentContext, raw_items: list[dict]) -> list[nutrition.MenuEntry]:
    items = [MenuItemIn.model_validate(raw) for raw in raw_items]
    known = load_foods(context.db)
    unknown = sorted({item.food_id for item in items if item.food_id not in known})
    if unknown:
        raise ToolError(f"food_id desconhecido: {', '.join(unknown)}. Use list_foods.")
    return [nutrition.MenuEntry(item.weekday, item.meal, item.food_id, item.quantity) for item in items]


def _compact_evaluation(evaluation: dict) -> dict:
    return {
        "ok": evaluation["ok"],
        "complete_week": evaluation["complete_week"],
        "checks": evaluation["checks"],
        "per_day": [
            {key: day[key] for key in ("weekday", "kcal", "protein_g", "carbs_g", "fat_g", "cost")}
            for day in evaluation["days"]
        ],
        "weekly_cost": evaluation["weekly_cost"],
        "monthly_cost": evaluation["monthly_cost"],
        "monthly_budget": evaluation["monthly_budget"],
        "within_budget": evaluation["within_budget"],
        "missing_prices": evaluation["missing_prices"],
    }


def _get_va_balance(context: AgentContext, tool_input: dict) -> dict:
    month = _parse_month(tool_input["month"])
    balance = va_balance(context.db, context.profile, month)
    menu = get_menu(context.db, context.profile.user_id, "active")
    if menu is not None:
        balance["planned_monthly_cost"] = evaluate_entries(context.db, context.profile, menu_entries(menu))["monthly_cost"]
    balance["breakdown"] = spending_breakdown(context.db, context.profile.user_id, month)["by_category"]
    return balance


def _list_purchases(context: AgentContext, tool_input: dict) -> list[dict]:
    first_day = _parse_month(tool_input["month"])
    next_month = date(first_day.year + first_day.month // 12, first_day.month % 12 + 1, 1)
    purchases = context.db.scalars(
        select(Purchase)
        .where(Purchase.user_id == context.profile.user_id, Purchase.day >= first_day, Purchase.day < next_month)
        .order_by(Purchase.day)
    )
    return [
        {
            "id": purchase.id,
            "day": purchase.day,
            "store": purchase.store,
            "total": float(purchase.total),
            "paid_with_va": purchase.paid_with_va,
            "items": [[item.description, item.quantity and float(item.quantity), item.unit, float(item.total_price)] for item in purchase.items],
        }
        for purchase in purchases
    ]


def _register_purchase(context: AgentContext, tool_input: dict) -> dict:
    payload = PurchaseIn.model_validate(tool_input)
    purchase = register_purchase(context.db, context.profile, payload)
    menu = get_menu(context.db, context.profile.user_id, "active")
    planned_weekly = evaluate_entries(context.db, context.profile, menu_entries(menu))["weekly_cost"] if menu else None
    alerts = purchase_alerts(context.db, context.profile.user_id, purchase, planned_weekly)
    record_receipt_prices(context.db, context.profile.user_id, purchase)
    context.actions.append({"type": "purchase_registered", "purchase_id": purchase.id, "total": float(purchase.total)})
    return {
        "registered": True,
        "purchase_id": purchase.id,
        "alerts": alerts,
        "balance": va_balance(context.db, context.profile, purchase.day),
    }


def _parse_month(raw: str | None) -> date:
    if raw is None:
        return month_start(date.today())
    try:
        return month_start(date.fromisoformat(raw))
    except ValueError:
        raise ToolError(f"Mês inválido: {raw}. Use AAAA-MM-DD.") from None


HANDLERS = {
    "get_profile": _get_profile,
    "list_foods": _list_foods,
    "get_shopping_list": _get_shopping_list,
    "get_menu": _get_menu,
    "evaluate_menu": _evaluate_menu,
    "save_menu_draft": _save_menu_draft,
    "get_va_balance": _get_va_balance,
    "list_purchases": _list_purchases,
    "register_purchase": _register_purchase,
}
