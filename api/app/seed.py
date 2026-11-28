"""Import reference data (foods, survey prices, starter menu) from ``data/``.

Run with ``python -m app.seed``; it is idempotent.
"""

import csv
import json
import logging
from datetime import date
from decimal import Decimal
from functools import lru_cache

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal
from app.models import Food, Menu, MenuItem, Price
from app.nutrition import MenuEntry

logger = logging.getLogger(__name__)

FOODS_FILE = "alimentos.json"
PRICES_FILE = "precos_bh_2026-11.csv"
MENU_FILE = "cardapio.json"

PANTRY_FOODS = {"arroz", "feijao", "macarrao", "leite", "oleo", "manteiga", "cafe", "sal", "molho_tomate"}
SUPPLEMENT_FOODS = {"whey", "creatina"}
UNIT_SERVED_FOODS = {"ovo"}
LIQUID_FOODS = {"leite", "oleo"}
MEAL_NAMES = {"cafe_da_manha": "breakfast", "almoco": "lunch", "lanche_pos_treino": "snack", "jantar": "dinner"}
SLOT_KEYS = {"PROTEINA_ALMOCO", "PROTEINA_JANTAR"}
VEGETABLE_SLOTS = {"LEGUME_ALMOCO", "LEGUME_JANTAR"}


def main() -> None:
    """Upsert foods and insert missing survey prices."""
    logging.basicConfig(level=logging.INFO)
    with SessionLocal() as db:
        foods = upsert_foods(db)
        prices = insert_survey_prices(db)
        db.commit()
    logger.info("Seed finished: %s foods upserted, %s prices inserted", foods, prices)


def upsert_foods(db: Session) -> int:
    raw_foods = _read_json(FOODS_FILE)["alimentos"]
    for food_id, raw in raw_foods.items():
        food = db.get(Food, food_id) or Food(id=food_id)
        food.name = raw["nome"]
        food.category = _category(food_id)
        food.serving_unit = "un" if food_id in UNIT_SERVED_FOODS else "ml" if food_id in LIQUID_FOODS else "g"
        food.kcal = Decimal(str(raw["kcal"]))
        food.protein_g = Decimal(str(raw["prot_g"]))
        food.carbs_g = Decimal(str(raw["carb_g"]))
        food.fat_g = Decimal(str(raw["gord_g"]))
        food.edible_fraction = Decimal(str(raw["aproveitamento"]))
        food.unit_weight_g = _optional_decimal(raw.get("peso_unidade_g"))
        food.density_g_per_l = _optional_decimal(raw.get("densidade_por_litro"))
        food.price_item_id = raw["preco_ref"]
        db.merge(food)
    return len(raw_foods)


def _category(food_id: str) -> str:
    if food_id in SUPPLEMENT_FOODS:
        return "supplement"
    if food_id in PANTRY_FOODS:
        return "pantry"
    return "perishable"


def _optional_decimal(value: float | None) -> Decimal | None:
    return Decimal(str(value)) if value is not None else None


def insert_survey_prices(db: Session) -> int:
    """Insert CSV prices that are not stored yet (matched by item, date and source)."""
    inserted = 0
    with (get_settings().data_dir / PRICES_FILE).open(encoding="utf-8") as file:
        for row in csv.DictReader(file):
            reference_date = _parse_reference_date(row["data_referencia"])
            exists = db.scalar(
                select(Price.id).where(
                    Price.item_id == row["item_id"],
                    Price.user_id.is_(None),
                    Price.reference_date == reference_date,
                    Price.source == row["fonte"],
                )
            )
            if exists:
                continue
            db.add(
                Price(
                    item_id=row["item_id"],
                    user_id=None,
                    product=row["produto"],
                    package=row["embalagem"],
                    package_qty=Decimal(row["qtd_embalagem"]),
                    unit=row["unidade"],
                    package_price=Decimal(row["preco_embalagem"]),
                    unit_price=Decimal(row["preco_por_unidade_base"]),
                    statistic=row["estatistica"],
                    source=row["fonte"],
                    url=row["url"] or None,
                    reference_date=reference_date,
                    origin="survey",
                )
            )
            inserted += 1
    return inserted


def _parse_reference_date(raw: str) -> date:
    """Parse "2026-11-27", "2026-11-30 (validade)" or "2026-10" into a date."""
    text = raw.strip()[:10]
    if len(text) == 7:
        text = f"{text}-01"
    return date.fromisoformat(text)


def apply_template(menu: Menu) -> None:
    """Fill a menu with the starter weekly menu from ``cardapio.json``."""
    menu.items = [
        MenuItem(weekday=entry.weekday, meal=entry.meal, food_id=entry.food_id, quantity=Decimal(str(entry.quantity)))
        for entry in template_entries()
    ]


@lru_cache
def template_entries() -> tuple[MenuEntry, ...]:
    """Expand the rotation-based starter menu into concrete entries."""
    menu = _read_json(MENU_FILE)
    entries = []
    for weekday, rotation in enumerate(menu["rotacao_semanal"]):
        for meal_key, meal in menu["refeicoes_base"].items():
            meal_name = MEAL_NAMES[meal_key]
            for key, amount in meal["itens"].items():
                if key in SLOT_KEYS:
                    entries.extend(
                        MenuEntry(weekday, meal_name, food_id, food_amount)
                        for food_id, food_amount in rotation[key].items()
                    )
                elif key in VEGETABLE_SLOTS:
                    entries.append(MenuEntry(weekday, meal_name, rotation[key], amount))
                else:
                    entries.append(MenuEntry(weekday, meal_name, key, amount))
    return tuple(entries)


def _read_json(name: str) -> dict:
    with (get_settings().data_dir / name).open(encoding="utf-8") as file:
        return json.load(file)


if __name__ == "__main__":
    main()
