"""Nutrition targets, menu evaluation and shopping list (pure functions, no I/O)."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

WEEKS_PER_MONTH = 4.33
MACROS = ("kcal", "protein_g", "carbs_g", "fat_g")
GOAL_KCAL_FACTOR = {"lose": 0.85, "maintain": 1.0, "gain": 1.10, "recomp": 1.0}
PROTEIN_G_PER_KG = {"lose": (2.0, 2.4), "maintain": (1.8, 2.2), "gain": (1.8, 2.2), "recomp": (2.0, 2.4)}
FAT_G_PER_KG = (0.8, 1.13)
FAT_TARGET_G_PER_KG = 0.93
KCAL_TOLERANCE = 0.05
CARBS_TOLERANCE = 0.11


@dataclass(frozen=True)
class FoodData:
    id: str
    name: str
    category: str
    serving_unit: str
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float
    edible_fraction: float
    unit_weight_g: float | None
    density_g_per_l: float | None
    price_item_id: str


@dataclass(frozen=True)
class PriceData:
    item_id: str
    product: str
    package: str | None
    package_qty: float
    unit: str
    package_price: float
    unit_price: float
    source: str
    reference_date: date


@dataclass(frozen=True)
class MenuEntry:
    weekday: int
    meal: str
    food_id: str
    quantity: float


def compute_targets(
    sex: str,
    age: int,
    weight_kg: float,
    height_cm: float,
    activity_factor: float,
    goal: str,
) -> dict:
    """Compute daily energy and macro targets with acceptable ranges.

    Uses Mifflin-St Jeor for basal metabolic rate, multiplies by the activity
    factor and adjusts by goal. Protein and fat scale with body weight and
    carbohydrates fill the remaining calories.

    Args:
        sex: "M" or "F".
        age: Age in full years.
        weight_kg: Body weight in kilograms.
        height_cm: Height in centimetres.
        activity_factor: Multiplier over BMR (1.2 sedentary to 1.9 very active).
        goal: One of "lose", "maintain", "gain", "recomp".

    Returns:
        Dict with "bmr", "tdee" and, for each macro, {"target", "min", "max"}.
    """
    sex_offset = 5 if sex == "M" else -161
    bmr = 10 * weight_kg + 6.25 * height_cm - 5 * age + sex_offset
    tdee = bmr * activity_factor
    kcal = tdee * GOAL_KCAL_FACTOR[goal]

    protein_min, protein_max = (factor * weight_kg for factor in PROTEIN_G_PER_KG[goal])
    fat_min, fat_max = (factor * weight_kg for factor in FAT_G_PER_KG)
    fat_target = FAT_TARGET_G_PER_KG * weight_kg
    carbs_target = (kcal - protein_min * 4 - fat_target * 9) / 4

    return {
        "bmr": round(bmr),
        "tdee": round(tdee),
        "kcal": _range(kcal, kcal * (1 - KCAL_TOLERANCE), kcal * (1 + KCAL_TOLERANCE)),
        "protein_g": _range(protein_min, protein_min, protein_max),
        "carbs_g": _range(carbs_target, carbs_target * (1 - CARBS_TOLERANCE), carbs_target * (1 + CARBS_TOLERANCE)),
        "fat_g": _range(fat_target, fat_min, fat_max),
    }


def _range(target: float, minimum: float, maximum: float) -> dict:
    return {"target": round(target), "min": round(minimum), "max": round(maximum)}


def evaluate_menu(
    entries: list[MenuEntry],
    foods: dict[str, FoodData],
    prices: dict[str, PriceData],
    targets: dict,
    monthly_budget: float,
) -> dict:
    """Evaluate a weekly menu against macro targets and the monthly budget.

    Args:
        entries: Menu items for weekdays 0 (Monday) to 6 (Sunday).
        foods: Foods by id; every entry's food_id must be present.
        prices: Current price per price item id.
        targets: Output of ``compute_targets``.
        monthly_budget: Meal-voucher amount available per month.

    Returns:
        Dict with per-day totals, the average day, per-macro checks, weekly and
        monthly cost, budget share, foods without price and an overall "ok".

    Raises:
        KeyError: If an entry references an unknown food.
    """
    days = _daily_totals(entries, foods, prices)
    filled_days = [day for day in days if day["items"] > 0]
    average = {
        macro: round(sum(day[macro] for day in filled_days) / len(filled_days), 1) if filled_days else 0.0
        for macro in MACROS
    }
    checks = {
        macro: {
            "value": average[macro],
            "min": targets[macro]["min"],
            "max": targets[macro]["max"],
            "ok": targets[macro]["min"] <= average[macro] <= targets[macro]["max"],
        }
        for macro in MACROS
    }
    weekly_cost = round(sum(day["cost"] for day in days), 2)
    monthly_cost = round(weekly_cost * WEEKS_PER_MONTH, 2)
    missing_prices = sorted({entry.food_id for entry in entries if foods[entry.food_id].price_item_id not in prices})
    within_budget = monthly_cost <= monthly_budget
    return {
        "days": days,
        "average": average,
        "checks": checks,
        "weekly_cost": weekly_cost,
        "monthly_cost": monthly_cost,
        "monthly_budget": monthly_budget,
        "budget_share": round(monthly_cost / monthly_budget, 3) if monthly_budget else None,
        "within_budget": within_budget,
        "missing_prices": missing_prices,
        "complete_week": len(filled_days) == 7,
        "ok": all(check["ok"] for check in checks.values()) and within_budget and len(filled_days) == 7,
    }


def _daily_totals(entries: list[MenuEntry], foods: dict[str, FoodData], prices: dict[str, PriceData]) -> list[dict]:
    days = [{"weekday": weekday, "items": 0, "cost": 0.0, **{macro: 0.0 for macro in MACROS}} for weekday in range(7)]
    for entry in entries:
        food = foods[entry.food_id]
        day = days[entry.weekday]
        day["items"] += 1
        for macro, value in item_macros(food, entry.quantity).items():
            day[macro] += value
        day["cost"] += item_cost(food, entry.quantity, prices)
    for day in days:
        for key in (*MACROS, "cost"):
            day[key] = round(day[key], 2 if key == "cost" else 1)
    return days


def item_macros(food: FoodData, quantity: float) -> dict[str, float]:
    """Return kcal and macros of a menu quantity, using only the edible part."""
    edible_grams = to_grams(food, quantity) * food.edible_fraction
    return {
        "kcal": food.kcal * edible_grams / 100,
        "protein_g": food.protein_g * edible_grams / 100,
        "carbs_g": food.carbs_g * edible_grams / 100,
        "fat_g": food.fat_g * edible_grams / 100,
    }


def to_grams(food: FoodData, quantity: float) -> float:
    """Convert a quantity in the food's serving unit to grams as purchased."""
    if food.serving_unit == "un":
        return quantity * (food.unit_weight_g or 0)
    if food.serving_unit == "ml" and food.density_g_per_l:
        return quantity * food.density_g_per_l / 1000
    return quantity


def item_cost(food: FoodData, quantity: float, prices: dict[str, PriceData]) -> float:
    """Return the consumption cost of a quantity, or 0 when the price is unknown."""
    price = prices.get(food.price_item_id)
    if price is None:
        return 0.0
    return to_purchase_unit(food, quantity, price.unit) * price.unit_price


def to_purchase_unit(food: FoodData, quantity: float, price_unit: str) -> float:
    """Convert a menu quantity into the unit used by the price (kg, L or un)."""
    if price_unit == "un":
        if food.serving_unit == "un":
            return quantity
        return to_grams(food, quantity) / (food.unit_weight_g or 1)
    if food.serving_unit == "un":
        return to_grams(food, quantity) / 1000
    return quantity / 1000


def shopping_list(entries: list[MenuEntry], foods: dict[str, FoodData], prices: dict[str, PriceData]) -> list[dict]:
    """Aggregate a weekly menu into purchase quantities, packages and cost.

    Returns:
        One dict per food, sorted by category then name, with weekly and
        monthly quantities in the price unit, the number of packages per
        month and the consumption cost.
    """
    weekly_quantity: dict[str, float] = defaultdict(float)
    for entry in entries:
        weekly_quantity[entry.food_id] += entry.quantity

    lines = []
    for food_id, quantity in weekly_quantity.items():
        food = foods[food_id]
        price = prices.get(food.price_item_id)
        unit = price.unit if price else ("un" if food.serving_unit == "un" else "kg")
        weekly_amount = to_purchase_unit(food, quantity, unit)
        monthly_amount = weekly_amount * WEEKS_PER_MONTH
        lines.append(
            {
                "food_id": food_id,
                "price_item_id": food.price_item_id,
                "name": food.name,
                "category": food.category,
                "unit": unit,
                "weekly_amount": round(weekly_amount, 3),
                "monthly_amount": round(monthly_amount, 3),
                "weekly_cost": round(weekly_amount * price.unit_price, 2) if price else None,
                "monthly_cost": round(monthly_amount * price.unit_price, 2) if price else None,
                "product": price.product if price else None,
                "package": price.package if price else None,
                "package_price": price.package_price if price else None,
                "packages_per_month": round(monthly_amount / price.package_qty, 2) if price else None,
                "price_source": price.source if price else None,
            }
        )
    return sorted(lines, key=lambda line: (line["category"], line["name"]))
