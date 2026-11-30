export type Meal = "breakfast" | "lunch" | "snack" | "dinner";
export type Goal = "lose" | "maintain" | "gain" | "recomp";
export type MacroKey = "kcal" | "protein_g" | "carbs_g" | "fat_g";

export interface User {
  id: number;
  email: string;
  has_profile: boolean;
}

export interface Range {
  target: number;
  min: number;
  max: number;
}

export interface ProfileInput {
  name: string;
  sex: "M" | "F";
  birth_date: string;
  weight_kg: number;
  height_cm: number;
  activity_factor: number;
  goal: Goal;
  meals_per_day: number;
  restrictions: string[];
  preferences: string[];
  va_monthly: number;
  target_use_pct: number;
}

export interface Profile extends ProfileInput {
  targets: { bmr: number; tdee: number } & Record<MacroKey, Range>;
}

export interface Check {
  value: number;
  min: number;
  max: number;
  ok: boolean;
}

export interface DayTotals extends Record<MacroKey, number> {
  weekday: number;
  items: number;
  cost: number;
}

export interface Evaluation {
  days: DayTotals[];
  average: Record<MacroKey, number>;
  checks: Record<MacroKey, Check>;
  weekly_cost: number;
  monthly_cost: number;
  monthly_budget: number;
  budget_share: number | null;
  within_budget: boolean;
  missing_prices: string[];
  complete_week: boolean;
  ok: boolean;
}

export interface MenuItem {
  id?: number;
  weekday: number;
  meal: Meal;
  food_id: string;
  quantity: number;
  food_name?: string;
  serving_unit?: string;
}

export interface Menu {
  id: number;
  status: "active" | "draft";
  created_by: "template" | "agent" | "user";
  note: string | null;
  items: MenuItem[];
  evaluation: Evaluation;
}

export interface Food {
  id: string;
  name: string;
  category: "pantry" | "perishable" | "supplement";
  serving_unit: "g" | "ml" | "un";
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  price: { product: string; unit_price: number; unit: string; source: string; reference_date: string } | null;
}

export interface TodayMeal extends Record<MacroKey, number> {
  meal: Meal;
  done: boolean;
  items: { food_id: string; name: string; quantity: number; unit: string }[];
}

export interface Today {
  day: string;
  weekday: number;
  meals: TodayMeal[];
  totals: DayTotals;
}

export interface ShoppingLine {
  food_id: string;
  price_item_id: string;
  name: string;
  category: Food["category"];
  unit: string;
  weekly_amount: number;
  monthly_amount: number;
  weekly_cost: number | null;
  monthly_cost: number | null;
  product: string | null;
  package: string | null;
  package_price: number | null;
  packages_per_month: number | null;
  price_source: string | null;
  /** A purchase in the current week (fresh) or month (pantry) included this item. */
  purchased: boolean;
  /** Manual check for the period, or `purchased` when the user never toggled it. */
  checked: boolean;
}

export type ShoppingListName = "weekly" | "monthly";

export interface ShoppingList {
  weekly: ShoppingLine[];
  monthly: ShoppingLine[];
  weekly_fresh_cost: number;
  monthly_pantry_cost: number;
  week_of: string;
}

export interface PurchaseItemInput {
  item_id: string | null;
  description: string;
  quantity: number | null;
  unit: "kg" | "L" | "un" | null;
  total_price: number;
}

export interface PurchaseInput {
  day: string;
  store: string | null;
  total: number;
  paid_with_va: boolean;
  notes: string | null;
  items: PurchaseItemInput[];
}

export interface Purchase extends PurchaseInput {
  id: number;
}

export interface VaSummary {
  month: string;
  credited: number;
  spent: number;
  balance: number;
  projected_spend: number;
  days_in_month: number;
  elapsed_days: number;
  alerts: string[];
  planned_monthly_cost: number | null;
  breakdown: Record<string, number>;
}

export interface ConversationSummary {
  id: number;
  title: string | null;
  created_at: string;
  last_message_at: string;
}

export interface ChatImage {
  media_type: "image/jpeg";
  data: string;
}

export interface ChatReply {
  conversation_id: number;
  reply: string;
  actions: { type: string; menu_id?: number; note?: string; purchase_id?: number; total?: number }[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    throw new ApiError(response.status, await errorMessage(response));
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) return validationMessage(body.detail);
  } catch {
    // Non-JSON error body (proxy or network); fall through to the generic message.
  }
  return "Algo deu errado. Tente de novo.";
}

const FIELD_LABELS: Record<string, string> = {
  email: "Informe um e-mail válido.",
  password: "A senha precisa ter de 8 a 128 caracteres.",
  birth_date: "Confira a data de nascimento.",
  weight_kg: "Confira o peso.",
  height_cm: "Confira a altura.",
  va_monthly: "Confira o valor do VA.",
  total: "Confira o total da compra.",
};

function validationMessage(detail: { loc?: (string | number)[] }[]): string {
  for (const error of detail) {
    const field = error.loc?.find((part) => typeof part === "string" && part in FIELD_LABELS);
    if (typeof field === "string") return FIELD_LABELS[field];
  }
  return "Confira os campos preenchidos.";
}

const send = <T>(method: string, path: string, body?: unknown) =>
  request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  me: () => request<User>("/auth/me"),
  register: (email: string, password: string) => send<User>("POST", "/auth/register", { email, password }),
  login: (email: string, password: string) => send<User>("POST", "/auth/login", { email, password }),
  logout: () => send<void>("POST", "/auth/logout"),

  profile: () => request<Profile>("/profile"),
  saveProfile: (profile: ProfileInput) => send<Profile>("PUT", "/profile", profile),

  foods: () => request<Food[]>("/foods"),
  menu: (status: "active" | "draft" = "active") => request<Menu>(`/menu?status=${status}`),
  draftMenu: () =>
    request<Menu>("/menu?status=draft").catch((error) => {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }),
  saveMenu: (items: MenuItem[]) => send<Menu>("PUT", "/menu", { items }),
  applyDraft: () => send<Menu>("POST", "/menu/draft/apply"),
  discardDraft: () => send<void>("DELETE", "/menu/draft"),

  today: (day?: string) => request<Today>(`/today${day ? `?day=${day}` : ""}`),
  markMeal: (day: string, meal: Meal, done: boolean) => send<void>("PUT", "/today/meals", { day, meal, done }),

  shoppingList: () => request<ShoppingList>("/shopping-list"),
  saveShoppingChecks: (list: ShoppingListName, items: { food_id: string; checked: boolean }[]) =>
    send<void>("PUT", "/shopping-list/checks", { list, items }),

  purchases: (month: string) => request<Purchase[]>(`/purchases?month=${month}`),
  createPurchase: (purchase: PurchaseInput) =>
    send<{ purchase: Purchase; alerts: string[] }>("POST", "/purchases", purchase),
  deletePurchase: (id: number) => send<void>("DELETE", `/purchases/${id}`),
  va: (month: string) => request<VaSummary>(`/va?month=${month}`),
  setCredit: (month: string, credited: number) => send<void>("PUT", "/va/credit", { month, credited }),

  chat: (message: string, conversationId: number | null, image?: ChatImage) =>
    send<ChatReply>("POST", "/chat", { message, conversation_id: conversationId, image: image ?? null }),
  conversations: () => request<ConversationSummary[]>("/chat/conversations"),
  deleteConversation: (id: number) => send<void>("DELETE", `/chat/conversations/${id}`),
  conversation: (id: number) =>
    request<{ id: number; messages: { role: "user" | "assistant"; text: string }[] }>(`/chat/conversations/${id}`),
};
