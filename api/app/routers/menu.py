"""Weekly menu, today's meals, shopping list and foods catalogue."""

from datetime import date

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import delete, select

from app import nutrition
from app.models import Food, MealLog, Menu
from app.schemas import FoodOut, MealLogIn, MenuItemOut, MenuOut, MenuUpdate, ShoppingChecksIn
from app.security import CurrentProfile, DbSession
from app.services import (
    activate_menu,
    annotate_shopping_status,
    current_prices,
    evaluate_entries,
    get_menu,
    load_foods,
    menu_entries,
    replace_menu_items,
    save_shopping_checks,
    week_start,
)

router = APIRouter(prefix="/api", tags=["menu"])


@router.get("/foods", response_model=list[FoodOut])
def list_foods(profile: CurrentProfile, db: DbSession) -> list[FoodOut]:
    """List foods with macros and the current price used for cost estimates."""
    prices = current_prices(db, profile.user_id)
    foods = db.scalars(select(Food).order_by(Food.name))
    return [
        FoodOut(
            id=food.id,
            name=food.name,
            category=food.category,
            serving_unit=food.serving_unit,
            kcal=float(food.kcal),
            protein_g=float(food.protein_g),
            carbs_g=float(food.carbs_g),
            fat_g=float(food.fat_g),
            edible_fraction=float(food.edible_fraction),
            unit_weight_g=float(food.unit_weight_g) if food.unit_weight_g is not None else None,
            price=_price_dict(prices.get(food.price_item_id)),
        )
        for food in foods
    ]


def _price_dict(price: nutrition.PriceData | None) -> dict | None:
    if price is None:
        return None
    return {
        "product": price.product,
        "package": price.package,
        "package_price": price.package_price,
        "unit_price": price.unit_price,
        "unit": price.unit,
        "source": price.source,
        "reference_date": price.reference_date.isoformat(),
    }


@router.get("/menu", response_model=MenuOut)
def read_menu(
    profile: CurrentProfile,
    db: DbSession,
    menu_status: str = Query("active", alias="status", pattern="^(active|draft)$"),
) -> MenuOut:
    """Return the active (or draft) menu with its evaluation."""
    menu = get_menu(db, profile.user_id, menu_status)
    if menu is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nenhum cardápio encontrado.")
    return menu_out(db, profile, menu)


@router.put("/menu", response_model=MenuOut)
def update_menu(payload: MenuUpdate, profile: CurrentProfile, db: DbSession) -> MenuOut:
    """Replace the items of the active menu with a manual edit."""
    entries = _validated_entries(db, payload)
    menu = get_menu(db, profile.user_id, "active")
    if menu is None:
        menu = Menu(user_id=profile.user_id, status="active", created_by="user")
        db.add(menu)
    replace_menu_items(menu, entries)
    menu.created_by = "user"
    db.commit()
    return menu_out(db, profile, menu)


@router.post("/menu/evaluate")
def evaluate_draft(payload: MenuUpdate, profile: CurrentProfile, db: DbSession) -> dict:
    """Evaluate items without saving them."""
    return evaluate_entries(db, profile, _validated_entries(db, payload))


@router.post("/menu/draft/apply", response_model=MenuOut)
def apply_draft(profile: CurrentProfile, db: DbSession) -> MenuOut:
    """Promote the latest draft (usually proposed by the agent) to active."""
    draft = get_menu(db, profile.user_id, "draft")
    if draft is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Não há rascunho para aplicar.")
    activate_menu(db, profile.user_id, draft)
    db.commit()
    return menu_out(db, profile, draft)


@router.delete("/menu/draft", status_code=status.HTTP_204_NO_CONTENT)
def discard_draft(profile: CurrentProfile, db: DbSession) -> None:
    draft = get_menu(db, profile.user_id, "draft")
    if draft is not None:
        draft.status = "archived"
        db.commit()


def _validated_entries(db: DbSession, payload: MenuUpdate) -> list[nutrition.MenuEntry]:
    foods = load_foods(db)
    unknown = sorted({item.food_id for item in payload.items if item.food_id not in foods})
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Alimentos desconhecidos: {', '.join(unknown)}")
    return [nutrition.MenuEntry(item.weekday, item.meal, item.food_id, item.quantity) for item in payload.items]


def menu_out(db: DbSession, profile: CurrentProfile, menu: Menu) -> MenuOut:
    return MenuOut(
        id=menu.id,
        status=menu.status,
        created_by=menu.created_by,
        note=menu.note,
        items=[
            MenuItemOut(
                id=item.id,
                weekday=item.weekday,
                meal=item.meal,
                food_id=item.food_id,
                quantity=float(item.quantity),
                food_name=item.food.name,
                serving_unit=item.food.serving_unit,
            )
            for item in menu.items
        ],
        evaluation=evaluate_entries(db, profile, menu_entries(menu)),
    )


@router.get("/today")
def today(profile: CurrentProfile, db: DbSession, day: date | None = None) -> dict:
    """Return the meals of a day from the active menu and which were eaten."""
    day = day or date.today()
    menu = get_menu(db, profile.user_id, "active")
    if menu is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nenhum cardápio ativo.")
    foods = load_foods(db)
    done = set(db.scalars(select(MealLog.meal).where(MealLog.user_id == profile.user_id, MealLog.day == day)))
    meals: dict[str, dict] = {}
    for item in menu.items:
        if item.weekday != day.weekday():
            continue
        meal = meals.setdefault(
            item.meal,
            {"meal": item.meal, "done": item.meal in done, "items": [], **{macro: 0.0 for macro in nutrition.MACROS}},
        )
        macros = nutrition.item_macros(foods[item.food_id], float(item.quantity))
        meal["items"].append(
            {"food_id": item.food_id, "name": item.food.name, "quantity": float(item.quantity), "unit": item.food.serving_unit}
        )
        for macro, value in macros.items():
            meal[macro] += value
    ordered = [meals[meal] for meal in ("breakfast", "lunch", "snack", "dinner") if meal in meals]
    for meal in ordered:
        for macro in nutrition.MACROS:
            meal[macro] = round(meal[macro], 1)
    evaluation = evaluate_entries(db, profile, menu_entries(menu))
    return {"day": day.isoformat(), "weekday": day.weekday(), "meals": ordered, "totals": evaluation["days"][day.weekday()]}


@router.put("/today/meals", status_code=status.HTTP_204_NO_CONTENT)
def mark_meal(payload: MealLogIn, profile: CurrentProfile, db: DbSession) -> None:
    db.execute(
        delete(MealLog).where(MealLog.user_id == profile.user_id, MealLog.day == payload.day, MealLog.meal == payload.meal)
    )
    if payload.done:
        db.add(MealLog(user_id=profile.user_id, day=payload.day, meal=payload.meal))
    db.commit()


@router.get("/shopping-list")
def shopping_list(profile: CurrentProfile, db: DbSession) -> dict:
    """Split the active menu into a monthly pantry list and a weekly fresh list."""
    menu = get_menu(db, profile.user_id, "active")
    if menu is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nenhum cardápio ativo.")
    today = date.today()
    lines = nutrition.shopping_list(menu_entries(menu), load_foods(db), current_prices(db, profile.user_id))
    weekly = [line for line in lines if line["category"] == "perishable"]
    monthly = [line for line in lines if line["category"] != "perishable"]
    annotate_shopping_status(db, profile.user_id, "weekly", weekly, today)
    annotate_shopping_status(db, profile.user_id, "monthly", monthly, today)
    return {
        "weekly": weekly,
        "monthly": monthly,
        "weekly_fresh_cost": round(sum(line["weekly_cost"] or 0 for line in weekly), 2),
        "monthly_pantry_cost": round(sum(line["monthly_cost"] or 0 for line in monthly), 2),
        "week_of": week_start(today).isoformat(),
    }


@router.put("/shopping-list/checks", status_code=status.HTTP_204_NO_CONTENT)
def save_checks(payload: ShoppingChecksIn, profile: CurrentProfile, db: DbSession) -> None:
    """Check or uncheck shopping-list lines for the current week or month."""
    known = load_foods(db)
    unknown = sorted({item.food_id for item in payload.items if item.food_id not in known})
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"food_id desconhecido: {', '.join(unknown)}")
    checks = {item.food_id: item.checked for item in payload.items}
    save_shopping_checks(db, profile.user_id, payload.list, checks, date.today())
    db.commit()
