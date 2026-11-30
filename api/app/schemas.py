"""Request and response schemas."""

import base64
import binascii
from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

Meal = Literal["breakfast", "lunch", "snack", "dinner"]
Goal = Literal["lose", "maintain", "gain", "recomp"]


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    has_profile: bool


class ProfileIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    sex: Literal["M", "F"]
    birth_date: date
    weight_kg: float = Field(gt=30, lt=300)
    height_cm: int = Field(gt=120, lt=230)
    activity_factor: float = Field(ge=1.2, le=1.9)
    goal: Goal
    meals_per_day: int = Field(default=4, ge=2, le=7)
    restrictions: list[str] = Field(default_factory=list)
    preferences: list[str] = Field(default_factory=list)
    va_monthly: float = Field(gt=0, lt=100000)
    target_use_pct: int = Field(default=90, ge=50, le=100)


class ProfileOut(ProfileIn):
    model_config = ConfigDict(from_attributes=True)

    targets: dict


class FoodOut(BaseModel):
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
    price: dict | None


class MenuItemIn(BaseModel):
    weekday: int = Field(ge=0, le=6)
    meal: Meal
    food_id: str
    quantity: float = Field(gt=0, le=5000)


class MenuItemOut(MenuItemIn):
    id: int
    food_name: str
    serving_unit: str


class MenuOut(BaseModel):
    id: int
    status: str
    created_by: str
    note: str | None
    items: list[MenuItemOut]
    evaluation: dict


class MenuUpdate(BaseModel):
    items: list[MenuItemIn] = Field(min_length=1, max_length=400)


class MealLogIn(BaseModel):
    day: date
    meal: Meal
    done: bool


ShoppingListName = Literal["weekly", "monthly"]


class ShoppingCheckIn(BaseModel):
    food_id: str = Field(min_length=1, max_length=40)
    checked: bool


class ShoppingChecksIn(BaseModel):
    """Manual checks for the current period of one shopping list."""

    list: ShoppingListName
    items: list[ShoppingCheckIn] = Field(min_length=1, max_length=200)


class PurchaseItemIn(BaseModel):
    item_id: str | None = None
    description: str = Field(min_length=1, max_length=200)
    quantity: float | None = Field(default=None, gt=0)
    unit: Literal["kg", "L", "un"] | None = None
    total_price: float = Field(ge=0)


class PurchaseIn(BaseModel):
    day: date
    store: str | None = Field(default=None, max_length=120)
    total: float = Field(ge=0, lt=100000)
    paid_with_va: bool = True
    notes: str | None = None
    items: list[PurchaseItemIn] = Field(default_factory=list, max_length=200)


class PurchaseItemOut(PurchaseItemIn):
    model_config = ConfigDict(from_attributes=True)

    id: int


class PurchaseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    day: date
    store: str | None
    total: float
    paid_with_va: bool
    notes: str | None
    items: list[PurchaseItemOut]


class PurchaseCreated(BaseModel):
    purchase: PurchaseOut
    alerts: list[str]


class VaCreditIn(BaseModel):
    month: date
    credited: float = Field(ge=0, lt=100000)


class PriceIn(BaseModel):
    item_id: str
    product: str = Field(min_length=1, max_length=200)
    package: str | None = None
    package_qty: Decimal = Field(gt=0)
    unit: Literal["kg", "L", "un"]
    package_price: Decimal = Field(gt=0)
    reference_date: date
    source: str = Field(default="Preço informado", max_length=200)


class ImageIn(BaseModel):
    """A photo attached to a chat message, such as a store receipt."""

    media_type: Literal["image/jpeg", "image/png", "image/webp"]
    data: str = Field(min_length=1, max_length=5_000_000, description="Base64 without the data: prefix.")

    @field_validator("data")
    @classmethod
    def _valid_base64(cls, value: str) -> str:
        try:
            base64.b64decode(value, validate=True)
        except binascii.Error:
            raise ValueError("Imagem inválida: esperado base64.") from None
        return value


class ChatIn(BaseModel):
    message: str = Field(default="", max_length=4000)
    conversation_id: int | None = None
    image: ImageIn | None = None

    @model_validator(mode="after")
    def _require_content(self) -> "ChatIn":
        if not self.message.strip() and self.image is None:
            raise ValueError("Envie uma mensagem ou uma imagem.")
        return self


class ChatOut(BaseModel):
    conversation_id: int
    reply: str
    actions: list[dict]
