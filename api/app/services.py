"""Database-backed helpers shared by routers and the agent tools."""

import calendar
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app import nutrition
from app.models import Food, Menu, MenuItem, Price, Profile, Purchase, PurchaseItem, ShoppingCheck, VaMonth

WEEKLY_OVERSPEND_ALERT = 1.20
PRICE_INCREASE_ALERT = 0.15


def brl(value: float) -> str:
    """Format a value as Brazilian currency for user-facing messages (R$ 1.234,56)."""
    formatted = f"{value:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return f"R$ {formatted}"


def age_on(birth_date: date, today: date) -> int:
    """Return age in full years at ``today``."""
    before_birthday = (today.month, today.day) < (birth_date.month, birth_date.day)
    return today.year - birth_date.year - int(before_birthday)


def profile_targets(profile: Profile, today: date | None = None) -> dict:
    """Compute the targets for a stored profile."""
    return nutrition.compute_targets(
        sex=profile.sex,
        age=age_on(profile.birth_date, today or date.today()),
        weight_kg=float(profile.weight_kg),
        height_cm=float(profile.height_cm),
        activity_factor=float(profile.activity_factor),
        goal=profile.goal,
    )


def load_foods(db: Session) -> dict[str, nutrition.FoodData]:
    """Load every food as a plain dataclass keyed by id."""
    return {food.id: to_food_data(food) for food in db.scalars(select(Food))}


def to_food_data(food: Food) -> nutrition.FoodData:
    return nutrition.FoodData(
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
        density_g_per_l=float(food.density_g_per_l) if food.density_g_per_l is not None else None,
        price_item_id=food.price_item_id,
    )


def current_prices(db: Session, user_id: int) -> dict[str, nutrition.PriceData]:
    """Return the latest price per item, preferring the user's own receipts.

    A receipt or manual price registered by the user always wins over public
    survey data for the same item, regardless of date.
    """
    rows = db.scalars(
        select(Price)
        .where((Price.user_id == user_id) | (Price.user_id.is_(None)))
        .order_by(Price.item_id, Price.user_id.is_(None), Price.reference_date.desc(), Price.id.desc())
    )
    latest: dict[str, nutrition.PriceData] = {}
    for row in rows:
        if row.item_id not in latest:
            latest[row.item_id] = to_price_data(row)
    return latest


def to_price_data(price: Price) -> nutrition.PriceData:
    return nutrition.PriceData(
        item_id=price.item_id,
        product=price.product,
        package=price.package,
        package_qty=float(price.package_qty),
        unit=price.unit,
        package_price=float(price.package_price),
        unit_price=float(price.unit_price),
        source=price.source,
        reference_date=price.reference_date,
    )


def get_menu(db: Session, user_id: int, status: str) -> Menu | None:
    """Return the most recent menu with the given status."""
    return db.scalars(
        select(Menu).where(Menu.user_id == user_id, Menu.status == status).order_by(Menu.id.desc()).limit(1)
    ).first()


def menu_entries(menu: Menu) -> list[nutrition.MenuEntry]:
    return [
        nutrition.MenuEntry(weekday=item.weekday, meal=item.meal, food_id=item.food_id, quantity=float(item.quantity))
        for item in menu.items
    ]


def evaluate_entries(db: Session, profile: Profile, entries: list[nutrition.MenuEntry]) -> dict:
    """Evaluate menu entries for a user against their targets and VA budget."""
    budget = float(profile.va_monthly) * profile.target_use_pct / 100
    return nutrition.evaluate_menu(
        entries=entries,
        foods=load_foods(db),
        prices=current_prices(db, profile.user_id),
        targets=profile_targets(profile),
        monthly_budget=budget,
    )


def replace_menu_items(menu: Menu, entries: list[nutrition.MenuEntry]) -> None:
    menu.items = [
        MenuItem(weekday=entry.weekday, meal=entry.meal, food_id=entry.food_id, quantity=Decimal(str(entry.quantity)))
        for entry in entries
    ]


def activate_menu(db: Session, user_id: int, menu: Menu) -> None:
    """Archive the current active menu and make ``menu`` the active one."""
    for previous in db.scalars(select(Menu).where(Menu.user_id == user_id, Menu.status == "active")):
        if previous.id != menu.id:
            previous.status = "archived"
    menu.status = "active"


def month_start(day: date) -> date:
    return day.replace(day=1)


def week_start(day: date) -> date:
    """Monday of the week containing ``day``."""
    return day - timedelta(days=day.weekday())


def shopping_period(list_name: str, today: date) -> tuple[date, date]:
    """First and last day of the current period of a shopping list (week or month)."""
    if list_name == "weekly":
        start = week_start(today)
        return start, start + timedelta(days=6)
    start = month_start(today)
    return start, start.replace(day=calendar.monthrange(start.year, start.month)[1])


def annotate_shopping_status(db: Session, user_id: int, list_name: str, lines: list[dict], today: date) -> None:
    """Add ``purchased`` and ``checked`` to each shopping-list line, in place.

    A line counts as purchased when a purchase in the period has an item with
    its ``price_item_id``. ``checked`` follows the user's manual check for the
    period when there is one, and ``purchased`` otherwise.
    """
    start, end = shopping_period(list_name, today)
    purchased = set(
        db.scalars(
            select(PurchaseItem.item_id)
            .join(Purchase)
            .where(Purchase.user_id == user_id, Purchase.day >= start, Purchase.day <= end, PurchaseItem.item_id.is_not(None))
        )
    )
    manual = {
        check.food_id: check.checked
        for check in db.scalars(
            select(ShoppingCheck).where(
                ShoppingCheck.user_id == user_id, ShoppingCheck.list == list_name, ShoppingCheck.period_start == start
            )
        )
    }
    for line in lines:
        line["purchased"] = line["price_item_id"] in purchased
        line["checked"] = manual.get(line["food_id"], line["purchased"])


def save_shopping_checks(db: Session, user_id: int, list_name: str, checks: dict[str, bool], today: date) -> None:
    """Store manual checks for the current period, replacing earlier ones for the same foods."""
    start, _ = shopping_period(list_name, today)
    rows = [
        {"user_id": user_id, "list": list_name, "period_start": start, "food_id": food_id, "checked": checked}
        for food_id, checked in checks.items()
    ]
    statement = insert(ShoppingCheck).values(rows)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=["user_id", "list", "period_start", "food_id"],
            set_={"checked": statement.excluded.checked, "updated_at": func.now()},
        )
    )


def va_balance(db: Session, profile: Profile, month: date, today: date | None = None) -> dict:
    """Summarise meal-voucher credit, spending and projection for a month.

    The projection assumes spending continues at the average daily pace of the
    elapsed days in the month.
    """
    today = today or date.today()
    first_day = month_start(month)
    days_in_month = calendar.monthrange(first_day.year, first_day.month)[1]
    last_day = first_day.replace(day=days_in_month)

    override = db.get(VaMonth, (profile.user_id, first_day))
    credited = float(override.credited) if override else float(profile.va_monthly)
    spent = float(
        db.scalar(
            select(func.coalesce(func.sum(Purchase.total), 0)).where(
                Purchase.user_id == profile.user_id,
                Purchase.paid_with_va.is_(True),
                Purchase.day.between(first_day, last_day),
            )
        )
    )

    if today < first_day:
        elapsed_days = 0
    elif today > last_day:
        elapsed_days = days_in_month
    else:
        elapsed_days = today.day
    projected = spent / elapsed_days * days_in_month if elapsed_days else spent

    alerts = []
    if projected > credited:
        alerts.append(f"No ritmo atual, o gasto do mês vai a {brl(projected)}, acima do VA de {brl(credited)}.")
    return {
        "month": first_day.isoformat(),
        "credited": round(credited, 2),
        "spent": round(spent, 2),
        "balance": round(credited - spent, 2),
        "projected_spend": round(projected, 2),
        "days_in_month": days_in_month,
        "elapsed_days": elapsed_days,
        "alerts": alerts,
    }


def purchase_alerts(db: Session, user_id: int, purchase: Purchase, planned_weekly_cost: float | None) -> list[str]:
    """Return alerts triggered by a newly registered purchase."""
    alerts = []
    if planned_weekly_cost and float(purchase.total) > planned_weekly_cost * WEEKLY_OVERSPEND_ALERT:
        alerts.append(
            f"Compra de {brl(float(purchase.total))} ficou mais de 20% acima do planejado "
            f"para a semana ({brl(planned_weekly_cost)})."
        )
    for item in purchase.items:
        if not item.item_id or not item.quantity:
            continue
        previous = db.scalars(
            select(Price)
            .where(
                Price.item_id == item.item_id,
                (Price.user_id == user_id) | (Price.user_id.is_(None)),
                Price.reference_date < purchase.day,
            )
            .order_by(Price.user_id.is_(None), Price.reference_date.desc(), Price.id.desc())
            .limit(1)
        ).first()
        if previous is None:
            continue
        paid_unit_price = float(item.total_price) / float(item.quantity)
        increase = paid_unit_price / float(previous.unit_price) - 1
        if increase > PRICE_INCREASE_ALERT:
            alerts.append(
                f"{item.description}: {brl(paid_unit_price)}/{item.unit}, {increase:.0%} acima da "
                f"última referência ({brl(float(previous.unit_price))})."
            )
    return alerts


def record_receipt_prices(db: Session, user_id: int, purchase: Purchase) -> None:
    """Append receipt prices for purchase items linked to a known price item."""
    for item in purchase.items:
        if not item.item_id or not item.quantity or not item.unit:
            continue
        unit_price = Decimal(str(item.total_price)) / Decimal(str(item.quantity))
        db.add(
            Price(
                item_id=item.item_id,
                user_id=user_id,
                product=item.description,
                package=None,
                package_qty=item.quantity,
                unit=item.unit,
                package_price=item.total_price,
                unit_price=unit_price.quantize(Decimal("0.01")),
                statistic="cupom",
                source=purchase.store or "Compra registrada",
                url=None,
                reference_date=purchase.day,
                origin="receipt",
            )
        )


def spending_breakdown(db: Session, user_id: int, month: date) -> dict:
    """Group a month's purchase items by food category."""
    first_day = month_start(month)
    last_day = first_day.replace(day=calendar.monthrange(first_day.year, first_day.month)[1])
    item_to_category = {food.price_item_id: food.category for food in db.scalars(select(Food))}
    totals: dict[str, float] = {}
    rows = db.execute(
        select(PurchaseItem.item_id, PurchaseItem.total_price)
        .join(Purchase)
        .where(Purchase.user_id == user_id, Purchase.day.between(first_day, last_day))
    )
    for item_id, total_price in rows:
        category = item_to_category.get(item_id or "", "other")
        totals[category] = totals.get(category, 0.0) + float(total_price)
    purchases_total = float(
        db.scalar(
            select(func.coalesce(func.sum(Purchase.total), 0)).where(
                Purchase.user_id == user_id, Purchase.day.between(first_day, last_day)
            )
        )
    )
    itemized = sum(totals.values())
    if purchases_total > itemized:
        totals["not_itemized"] = purchases_total - itemized
    return {"month": first_day.isoformat(), "total": round(purchases_total, 2), "by_category": {k: round(v, 2) for k, v in totals.items()}}
