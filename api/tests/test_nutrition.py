from app import nutrition
from app.db import SessionLocal
from app.seed import template_entries
from app.services import current_prices, load_foods


def test_targets_match_planning_profile():
    targets = nutrition.compute_targets(sex="M", age=21, weight_kg=75, height_cm=172, activity_factor=1.55, goal="maintain")

    assert targets["bmr"] == 1725
    assert targets["kcal"]["target"] == 2674
    assert targets["protein_g"] == {"target": 135, "min": 135, "max": 165}
    assert targets["fat_g"]["min"] == 60


def test_goal_lose_reduces_calories_and_raises_protein():
    maintain = nutrition.compute_targets("M", 21, 75, 172, 1.55, "maintain")
    lose = nutrition.compute_targets("M", 21, 75, 172, 1.55, "lose")

    assert lose["kcal"]["target"] < maintain["kcal"]["target"]
    assert lose["protein_g"]["min"] > maintain["protein_g"]["min"]


def test_starter_menu_fits_targets_and_budget():
    with SessionLocal() as db:
        foods, prices = load_foods(db), current_prices(db, user_id=0)
    targets = nutrition.compute_targets("M", 21, 75, 172, 1.55, "maintain")

    evaluation = nutrition.evaluate_menu(list(template_entries()), foods, prices, targets, monthly_budget=1035)

    assert evaluation["ok"], evaluation["checks"]
    assert 180 < evaluation["weekly_cost"] < 200
    assert evaluation["missing_prices"] == []


def test_incomplete_week_is_not_ok():
    with SessionLocal() as db:
        foods, prices = load_foods(db), current_prices(db, user_id=0)
    targets = nutrition.compute_targets("M", 21, 75, 172, 1.55, "maintain")
    monday_only = [entry for entry in template_entries() if entry.weekday == 0]

    evaluation = nutrition.evaluate_menu(monday_only, foods, prices, targets, monthly_budget=1035)

    assert not evaluation["complete_week"]
    assert not evaluation["ok"]


def test_unit_priced_vegetable_converts_grams_to_units():
    lettuce = nutrition.FoodData("alface", "Alface", "perishable", "g", 9, 0.6, 1.7, 0.1, 0.85, 300, None, "alface")

    assert nutrition.to_purchase_unit(lettuce, 150, "un") == 0.5
