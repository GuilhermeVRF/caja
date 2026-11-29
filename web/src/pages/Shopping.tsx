import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type ShoppingLine } from "../api";
import { BasketIcon, CATEGORY_ICONS, CheckIcon } from "../components/icons";
import { PurchaseForm, type PurchasePrefill } from "../components/PurchaseForm";
import { ErrorBox, Loading, Progress } from "../components/ui";
import { brl, CATEGORY_LABELS, displayName, monthStart, purchaseAmount } from "../format";

type Tab = "weekly" | "monthly";

function useCheckedItems(storageKey: string) {
  const [checked, setChecked] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...checked]));
    } catch {
      // Storage unavailable; checks just won't persist across reloads.
    }
  }, [checked, storageKey]);

  const toggle = (id: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return { checked, toggle, clear: () => setChecked(new Set()) };
}

export function ShoppingPage() {
  const [tab, setTab] = useState<Tab>("weekly");
  const [registering, setRegistering] = useState(false);
  const list = useQuery({ queryKey: ["shopping"], queryFn: api.shoppingList });
  const periodKey = tab === "weekly" ? list.data?.week_of ?? "" : monthStart(new Date());
  const { checked, toggle, clear } = useCheckedItems(`caja.shopping.${tab}.${periodKey}`);

  if (list.isPending) return <Loading />;
  if (list.error) return <ErrorBox error={list.error} />;

  const lines = tab === "weekly" ? list.data.weekly : list.data.monthly;
  const amountOf = (line: ShoppingLine) => (tab === "weekly" ? line.weekly_amount : line.monthly_amount);
  const costOf = (line: ShoppingLine) => (tab === "weekly" ? line.weekly_cost : line.monthly_cost) ?? 0;
  const total = lines.reduce((sum, line) => sum + costOf(line), 0);
  const remaining = lines.filter((line) => !checked.has(line.food_id)).reduce((sum, line) => sum + costOf(line), 0);

  const groups = lines.reduce<Record<string, ShoppingLine[]>>((acc, line) => {
    (acc[line.category] ??= []).push(line);
    return acc;
  }, {});

  const prefill: PurchasePrefill[] = lines
    .filter((line) => checked.has(line.food_id))
    .map((line) => ({
      item_id: line.price_item_id,
      description: line.product ?? line.name,
      quantity: amountOf(line),
      unit: line.unit as PurchasePrefill["unit"],
      estimated_price: costOf(line),
    }));

  const checkedCount = lines.filter((line) => checked.has(line.food_id)).length;
  const quantityOf = (line: ShoppingLine) => {
    if (tab === "monthly" && line.packages_per_month && line.package) {
      return `${Math.max(1, Math.ceil(line.packages_per_month - 0.05))} × ${line.package}`;
    }
    return purchaseAmount(amountOf(line), line.unit);
  };

  return (
    <div className="page">
      <div className="page-header">
        <h1>Compras</h1>
        <button className="btn ghost small" onClick={() => setRegistering(true)}>
          Registrar compra
        </button>
      </div>

      <div className="segmented" style={{ justifySelf: "start" }}>
        <button aria-pressed={tab === "weekly"} onClick={() => setTab("weekly")}>
          Feira da semana
        </button>
        <button aria-pressed={tab === "monthly"} onClick={() => setTab("monthly")}>
          Mercearia do mês
        </button>
      </div>

      <section className="card hero stack" style={{ gap: 10 }}>
        <span className="sub with-icon">
          <BasketIcon size={16} /> Falta comprar
        </span>
        <span className="big">{brl(remaining)}</span>
        <Progress value={checkedCount} max={lines.length} />
        <span className="sub small">
          {checkedCount} de {lines.length} itens · estimativa de {brl(total)}
        </span>
      </section>

      {Object.entries(groups).map(([category, categoryLines]) => {
        const CategoryIcon = CATEGORY_ICONS[category];
        return (
          <section key={category} className="stack" style={{ gap: 16 }}>
            <p className="section-label with-icon">
              {CategoryIcon && <CategoryIcon size={14} />}
              {CATEGORY_LABELS[category] ?? category}
            </p>
            <div className="group">
              {categoryLines.map((line) => {
                const isChecked = checked.has(line.food_id);
                return (
                  <div
                    key={line.food_id}
                    className={`group-row ${isChecked ? "checked" : ""}`}
                    role="checkbox"
                    aria-checked={isChecked}
                    tabIndex={0}
                    onClick={() => toggle(line.food_id)}
                    onKeyDown={(event) => (event.key === " " || event.key === "Enter") && (event.preventDefault(), toggle(line.food_id))}
                  >
                    <span className="check small" aria-hidden="true" aria-checked={isChecked}>
                      <CheckIcon />
                    </span>
                    <span className="grow title">{displayName(line.name)}</span>
                    <span className="meta">{quantityOf(line)}</span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {checked.size > 0 && (
        <button className="link-btn" style={{ justifySelf: "center" }} onClick={clear}>
          Desmarcar tudo
        </button>
      )}

      {registering && <PurchaseForm prefill={prefill} onClose={() => setRegistering(false)} />}
    </div>
  );
}
