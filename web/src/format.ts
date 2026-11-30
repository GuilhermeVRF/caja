import type { Meal } from "./api";

export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: "Café da manhã",
  lunch: "Almoço",
  snack: "Lanche",
  dinner: "Jantar",
};

export const MEAL_ORDER: Meal[] = ["breakfast", "lunch", "snack", "dinner"];

export const WEEKDAYS_SHORT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

export const CATEGORY_LABELS: Record<string, string> = {
  perishable: "Feira e açougue",
  pantry: "Mercearia",
  supplement: "Suplementos",
  other: "Outros",
  not_itemized: "Sem detalhamento",
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

export const brl = (value: number) => currency.format(value);
export const int = (value: number) => integer.format(value);
export const num = (value: number) => decimal.format(value);

export function quantity(value: number, unit: string | undefined): string {
  if (unit === "un") return `${num(value)} ${value === 1 ? "unidade" : "unidades"}`;
  if (unit === "ml") return value >= 1000 ? `${num(value / 1000)} L` : `${int(value)} ml`;
  return value >= 1000 ? `${num(value / 1000)} kg` : `${int(value)} g`;
}

export function purchaseAmount(value: number, unit: string): string {
  if (unit === "un") return `${num(Math.ceil(value * 10) / 10)} un`;
  if (unit === "L") return value < 1 ? `${int(value * 1000)} ml` : `${num(value)} L`;
  return value < 1 ? `${int(Math.round(value * 1000 / 10) * 10)} g` : `${num(value)} kg`;
}

export function isoDate(date: Date): string {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

export function monthStart(date: Date): string {
  return isoDate(new Date(date.getFullYear(), date.getMonth(), 1));
}

export function mondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function longDate(date: Date): string {
  return date.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
}

/** Short date for lists: time for today, "ontem", or day and month. */
export function relativeDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000,
  );
  if (days === 0) return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "ontem";
  return date.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}

export function monthName(iso: string): string {
  const [year, month] = iso.split("-").map(Number);
  const name = new Date(year, month - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function displayName(name: string): string {
  return name.replace(/\s*\([^)]*\)$/, "");
}
