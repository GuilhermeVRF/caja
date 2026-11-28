"""Evaluate the weekly menu against nutrition targets and the meal-voucher budget.

Reads data/cardapio.json, data/alimentos.json and data/precos_bh_2026-11.csv and
prints daily macros, weekly cost, monthly projection and the weekly shopping list.
"""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
MONTHLY_BUDGET = 1150.00
WEEKS_PER_MONTH = 4.33
LIQUID_FOODS = {"leite", "oleo"}
UNIT_FOODS = {"ovo"}
SLOT_KEYS = {"PROTEINA_ALMOCO", "PROTEINA_JANTAR"}
VEGETABLE_SLOTS = {"LEGUME_ALMOCO", "LEGUME_JANTAR"}


def main() -> int:
    """Run the evaluation and return a process exit code (1 if any check fails)."""
    menu = _load_json("cardapio.json")
    foods = _load_json("alimentos.json")["alimentos"]
    prices = _load_prices()

    weekly_quantities = _expand_week(menu)
    daily_totals = [_day_macros(day, foods) for day in weekly_quantities.values()]
    shopping_list = _aggregate_week(weekly_quantities)
    weekly_cost = _print_shopping_list(shopping_list, foods, prices)

    targets = menu["_meta"]["metas"]
    macros_ok = _print_macros(daily_totals, targets)
    budget_ok = _print_budget(weekly_cost)
    return 0 if macros_ok and budget_ok else 1


def _load_json(name: str) -> dict:
    with (DATA_DIR / name).open(encoding="utf-8") as file:
        return json.load(file)


def _load_prices() -> dict[str, float]:
    """Map each price item_id to its price per base unit (kg, L or unit)."""
    with (DATA_DIR / "precos_bh_2026-11.csv").open(encoding="utf-8") as file:
        return {row["item_id"]: float(row["preco_por_unidade_base"]) for row in csv.DictReader(file)}


def _expand_week(menu: dict) -> dict[str, dict[str, float]]:
    """Resolve rotation slots into concrete food quantities for each weekday."""
    week = {}
    for rotation in menu["rotacao_semanal"]:
        day = defaultdict(float)
        for meal in menu["refeicoes_base"].values():
            for key, amount in meal["itens"].items():
                if key in SLOT_KEYS:
                    for food_id, food_amount in rotation[key].items():
                        day[food_id] += food_amount
                elif key in VEGETABLE_SLOTS:
                    day[rotation[key]] += amount
                else:
                    day[key] += amount
        week[rotation["dia"]] = dict(day)
    return week


def _day_macros(day: dict[str, float], foods: dict) -> dict[str, float]:
    """Sum kcal and macros of one day using the edible portion of each food."""
    totals = defaultdict(float)
    for food_id, amount in day.items():
        food = foods[food_id]
        edible_grams = _to_grams(food_id, amount, food) * food["aproveitamento"]
        for field in ("kcal", "prot_g", "carb_g", "gord_g"):
            totals[field] += food[field] * edible_grams / 100
    return dict(totals)


def _to_grams(food_id: str, amount: float, food: dict) -> float:
    if food_id in UNIT_FOODS:
        return amount * food["peso_unidade_g"]
    if food_id == "oleo":
        return amount * food["densidade_por_litro"] / 1000
    return amount


def _aggregate_week(week: dict[str, dict[str, float]]) -> dict[str, float]:
    totals = defaultdict(float)
    for day in week.values():
        for food_id, amount in day.items():
            totals[food_id] += amount
    return dict(totals)


def _print_shopping_list(shopping_list: dict[str, float], foods: dict, prices: dict[str, float]) -> float:
    """Print the weekly purchase quantities with cost and return the weekly total."""
    print("\n=== Weekly shopping list ===")
    total = 0.0
    for food_id, amount in sorted(shopping_list.items(), key=lambda item: item[0]):
        food = foods[food_id]
        base_quantity, unit = _to_purchase_unit(food_id, amount, food)
        cost = base_quantity * prices[food["preco_ref"]]
        total += cost
        print(f"{food['nome']:<34} {base_quantity:8.2f} {unit:<3} R$ {cost:7.2f}")
    print(f"{'TOTAL':<34} {'':12} R$ {total:7.2f}")
    return total


def _to_purchase_unit(food_id: str, amount: float, food: dict) -> tuple[float, str]:
    """Convert a menu quantity into the unit used by the price table."""
    if food_id in UNIT_FOODS:
        return amount, "un"
    if food_id in LIQUID_FOODS:
        return amount / 1000, "L"
    if "peso_unidade_g" in food:
        return amount / food["peso_unidade_g"], "un"
    return amount / 1000, "kg"


def _print_macros(daily_totals: list[dict[str, float]], targets: dict[str, dict[str, float]]) -> bool:
    """Print the average day versus target ranges; return True when all are inside."""
    print("\n=== Average day vs targets ===")
    all_ok = True
    for field, target in targets.items():
        average = sum(day[field] for day in daily_totals) / len(daily_totals)
        within = target["min"] <= average <= target["max"]
        all_ok &= within
        status = "OK" if within else "OUT"
        print(
            f"{field:<7} avg {average:7.1f}  target {target['alvo']:6.0f} "
            f"[{target['min']:.0f}-{target['max']:.0f}] {status}"
        )
    kcal_range = [round(day["kcal"]) for day in daily_totals]
    print(f"kcal per day: min {min(kcal_range)} / max {max(kcal_range)}")
    return all_ok


def _print_budget(weekly_cost: float) -> bool:
    monthly_cost = weekly_cost * WEEKS_PER_MONTH
    share = monthly_cost / MONTHLY_BUDGET
    print("\n=== Budget ===")
    print(f"weekly R$ {weekly_cost:.2f} | monthly (x{WEEKS_PER_MONTH}) R$ {monthly_cost:.2f} | {share:.1%} of R$ {MONTHLY_BUDGET:.2f}")
    return monthly_cost <= MONTHLY_BUDGET


if __name__ == "__main__":
    sys.exit(main())
