"""Purchases, meal-voucher balance and user prices."""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.models import Price, Purchase, PurchaseItem, VaMonth
from app.schemas import PriceIn, PurchaseCreated, PurchaseIn, PurchaseOut, VaCreditIn
from app.security import CurrentProfile, DbSession
from app.services import (
    evaluate_entries,
    get_menu,
    menu_entries,
    month_start,
    purchase_alerts,
    record_receipt_prices,
    spending_breakdown,
    va_balance,
)

router = APIRouter(prefix="/api", tags=["va"])


@router.get("/purchases", response_model=list[PurchaseOut])
def list_purchases(profile: CurrentProfile, db: DbSession, month: date | None = None) -> list[Purchase]:
    query = select(Purchase).where(Purchase.user_id == profile.user_id).order_by(Purchase.day.desc(), Purchase.id.desc())
    if month:
        first_day = month_start(month)
        next_month = date(first_day.year + first_day.month // 12, first_day.month % 12 + 1, 1)
        query = query.where(Purchase.day >= first_day, Purchase.day < next_month)
    return list(db.scalars(query))


@router.post("/purchases", response_model=PurchaseCreated, status_code=status.HTTP_201_CREATED)
def create_purchase(payload: PurchaseIn, profile: CurrentProfile, db: DbSession) -> PurchaseCreated:
    """Register a purchase; linked items also feed the user's price history."""
    purchase = register_purchase(db, profile, payload)
    alerts = purchase_alerts(db, profile.user_id, purchase, _planned_weekly_cost(db, profile))
    record_receipt_prices(db, profile.user_id, purchase)
    db.commit()
    return PurchaseCreated(purchase=PurchaseOut.model_validate(purchase), alerts=alerts)


def register_purchase(db: DbSession, profile: CurrentProfile, payload: PurchaseIn) -> Purchase:
    purchase = Purchase(
        user_id=profile.user_id,
        day=payload.day,
        store=payload.store,
        total=payload.total,
        paid_with_va=payload.paid_with_va,
        notes=payload.notes,
        items=[PurchaseItem(**item.model_dump()) for item in payload.items],
    )
    db.add(purchase)
    db.flush()
    return purchase


def _planned_weekly_cost(db: DbSession, profile: CurrentProfile) -> float | None:
    menu = get_menu(db, profile.user_id, "active")
    if menu is None:
        return None
    return evaluate_entries(db, profile, menu_entries(menu))["weekly_cost"]


@router.delete("/purchases/{purchase_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_purchase(purchase_id: int, profile: CurrentProfile, db: DbSession) -> None:
    purchase = db.get(Purchase, purchase_id)
    if purchase is None or purchase.user_id != profile.user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Compra não encontrada.")
    db.delete(purchase)
    db.commit()


@router.get("/va")
def read_va(profile: CurrentProfile, db: DbSession, month: date | None = None) -> dict:
    """Balance, projection, category breakdown and plan comparison for a month."""
    month = month_start(month or date.today())
    balance = va_balance(db, profile, month)
    planned_monthly = None
    menu = get_menu(db, profile.user_id, "active")
    if menu is not None:
        planned_monthly = evaluate_entries(db, profile, menu_entries(menu))["monthly_cost"]
    return {
        **balance,
        "planned_monthly_cost": planned_monthly,
        "breakdown": spending_breakdown(db, profile.user_id, month)["by_category"],
    }


@router.put("/va/credit", status_code=status.HTTP_204_NO_CONTENT)
def set_month_credit(payload: VaCreditIn, profile: CurrentProfile, db: DbSession) -> None:
    """Override the VA amount credited in a specific month."""
    first_day = month_start(payload.month)
    credit = db.get(VaMonth, (profile.user_id, first_day))
    if credit is None:
        db.add(VaMonth(user_id=profile.user_id, month=first_day, credited=payload.credited))
    else:
        credit.credited = payload.credited
    db.commit()


@router.post("/prices", status_code=status.HTTP_201_CREATED)
def add_price(payload: PriceIn, profile: CurrentProfile, db: DbSession) -> dict:
    """Record a price the user saw in store; it overrides survey data for them."""
    unit_price = (payload.package_price / payload.package_qty).quantize(Decimal("0.01"))
    price = Price(
        **payload.model_dump(),
        user_id=profile.user_id,
        unit_price=unit_price,
        statistic="informado",
        url=None,
        origin="manual",
    )
    db.add(price)
    db.commit()
    return {"id": price.id, "unit_price": float(unit_price)}
