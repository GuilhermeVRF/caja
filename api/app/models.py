"""SQLAlchemy ORM models.

Quantities in menus follow the food's ``serving_unit``: grams as purchased
(with bone/peel), units for eggs and millilitres for liquids.
"""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

MEALS = ("breakfast", "lunch", "snack", "dinner")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    profile: Mapped["Profile | None"] = relationship(back_populates="user", uselist=False)


class Profile(Base):
    __tablename__ = "profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    sex: Mapped[str] = mapped_column(String(1))
    birth_date: Mapped[date] = mapped_column(Date)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(5, 1))
    height_cm: Mapped[int] = mapped_column(Integer)
    activity_factor: Mapped[Decimal] = mapped_column(Numeric(3, 2))
    goal: Mapped[str] = mapped_column(String(20))
    meals_per_day: Mapped[int] = mapped_column(Integer, default=4)
    restrictions: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    preferences: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    va_monthly: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    target_use_pct: Mapped[int] = mapped_column(Integer, default=90)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    user: Mapped[User] = relationship(back_populates="profile")

    __table_args__ = (
        CheckConstraint("sex IN ('M', 'F')", name="ck_profiles_sex"),
        CheckConstraint("goal IN ('lose', 'maintain', 'gain', 'recomp')", name="ck_profiles_goal"),
    )


class Food(Base):
    __tablename__ = "foods"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(20))
    serving_unit: Mapped[str] = mapped_column(String(4))
    kcal: Mapped[Decimal] = mapped_column(Numeric(7, 2))
    protein_g: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    carbs_g: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    fat_g: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    edible_fraction: Mapped[Decimal] = mapped_column(Numeric(3, 2), default=Decimal("1"))
    unit_weight_g: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    density_g_per_l: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    price_item_id: Mapped[str] = mapped_column(String(40))

    __table_args__ = (
        CheckConstraint("category IN ('pantry', 'perishable', 'supplement')", name="ck_foods_category"),
        CheckConstraint("serving_unit IN ('g', 'ml', 'un')", name="ck_foods_serving_unit"),
    )


class Price(Base):
    """Price history; rows are never updated, only appended."""

    __tablename__ = "prices"

    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[str] = mapped_column(String(40), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    product: Mapped[str] = mapped_column(String(200))
    package: Mapped[str | None] = mapped_column(String(80))
    package_qty: Mapped[Decimal] = mapped_column(Numeric(10, 3))
    unit: Mapped[str] = mapped_column(String(4))
    package_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    unit_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    statistic: Mapped[str | None] = mapped_column(String(80))
    source: Mapped[str] = mapped_column(String(200))
    url: Mapped[str | None] = mapped_column(Text)
    reference_date: Mapped[date] = mapped_column(Date)
    origin: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("unit IN ('kg', 'L', 'un')", name="ck_prices_unit"),
        CheckConstraint("origin IN ('survey', 'receipt', 'manual')", name="ck_prices_origin"),
    )


class Menu(Base):
    __tablename__ = "menus"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10))
    created_by: Mapped[str] = mapped_column(String(10))
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    items: Mapped[list["MenuItem"]] = relationship(
        back_populates="menu", cascade="all, delete-orphan", order_by="MenuItem.id"
    )

    __table_args__ = (
        CheckConstraint("status IN ('draft', 'active', 'archived')", name="ck_menus_status"),
        CheckConstraint("created_by IN ('template', 'agent', 'user')", name="ck_menus_created_by"),
    )


class MenuItem(Base):
    __tablename__ = "menu_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    menu_id: Mapped[int] = mapped_column(ForeignKey("menus.id", ondelete="CASCADE"), index=True)
    weekday: Mapped[int] = mapped_column(Integer)
    meal: Mapped[str] = mapped_column(String(10))
    food_id: Mapped[str] = mapped_column(ForeignKey("foods.id"))
    quantity: Mapped[Decimal] = mapped_column(Numeric(8, 2))

    menu: Mapped[Menu] = relationship(back_populates="items")
    food: Mapped[Food] = relationship()

    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_menu_items_weekday"),
        CheckConstraint("meal IN ('breakfast', 'lunch', 'snack', 'dinner')", name="ck_menu_items_meal"),
        CheckConstraint("quantity > 0", name="ck_menu_items_quantity"),
    )


class MealLog(Base):
    """Marks a meal of a given day as eaten."""

    __tablename__ = "meal_logs"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    meal: Mapped[str] = mapped_column(String(10), primary_key=True)


class Purchase(Base):
    __tablename__ = "purchases"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    store: Mapped[str | None] = mapped_column(String(120))
    total: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    paid_with_va: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    items: Mapped[list["PurchaseItem"]] = relationship(
        back_populates="purchase", cascade="all, delete-orphan", order_by="PurchaseItem.id"
    )

    __table_args__ = (CheckConstraint("total >= 0", name="ck_purchases_total"),)


class PurchaseItem(Base):
    __tablename__ = "purchase_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_id: Mapped[int] = mapped_column(ForeignKey("purchases.id", ondelete="CASCADE"), index=True)
    item_id: Mapped[str | None] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200))
    quantity: Mapped[Decimal | None] = mapped_column(Numeric(10, 3))
    unit: Mapped[str | None] = mapped_column(String(4))
    total_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))

    purchase: Mapped[Purchase] = relationship(back_populates="items")


class ShoppingCheck(Base):
    """A manual check on a shopping-list line for one period.

    Overrides the status derived from purchases: ``checked=False`` keeps a
    bought item unchecked, ``checked=True`` marks one bought elsewhere.
    """

    __tablename__ = "shopping_checks"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    list: Mapped[str] = mapped_column(String(10), primary_key=True)
    period_start: Mapped[date] = mapped_column(Date, primary_key=True)
    food_id: Mapped[str] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), primary_key=True)
    checked: Mapped[bool] = mapped_column(Boolean)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (CheckConstraint("list IN ('weekly', 'monthly')", name="ck_shopping_checks_list"),)


class VaMonth(Base):
    """Meal-voucher credit for a month, overriding the profile default."""

    __tablename__ = "va_months"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    month: Mapped[date] = mapped_column(Date, primary_key=True)
    credited: Mapped[Decimal] = mapped_column(Numeric(10, 2))


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    messages: Mapped[list["ChatMessage"]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan", order_by="ChatMessage.id"
    )


class ChatMessage(Base):
    """One API message, stored verbatim so thinking blocks can be replayed unchanged."""

    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(10))
    content: Mapped[list | str] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    conversation: Mapped[Conversation] = relationship(back_populates="messages")


__all__ = [
    "MEALS",
    "ChatMessage",
    "Conversation",
    "Food",
    "MealLog",
    "Menu",
    "MenuItem",
    "Price",
    "Profile",
    "Purchase",
    "PurchaseItem",
    "ShoppingCheck",
    "User",
    "VaMonth",
]
