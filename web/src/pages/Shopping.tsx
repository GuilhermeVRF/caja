import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type ShoppingLine } from "../api";
import { CheckIcon } from "../components/icons";
import { PurchaseForm, type PurchasePrefill } from "../components/PurchaseForm";
import { ErrorBox, Loading } from "../components/ui";
import { brl, CATEGORY_LABELS, displayName, monthStart, num, purchaseAmount } from "../format";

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

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Lista de compras</p>
          <h1>Compras</h1>
        </div>
        <button className="btn small" onClick={() => setRegistering(true)}>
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

      <section className="card hero row between">
        <div>
          <span className="sub">Estimativa {tab === "weekly" ? "da semana" : "do mês"}</span>
          <div className="big">{brl(total)}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <span className="sub">Falta comprar</span>
          <div className="strong" style={{ fontSize: "1.2rem" }}>
            {brl(remaining)}
          </div>
        </div>
      </section>

      {Object.entries(groups).map(([category, categoryLines]) => (
        <section key={category} className="card">
          <div className="card-header">
            <h2>{CATEGORY_LABELS[category] ?? category}</h2>
            <span className="muted small strong">{brl(categoryLines.reduce((sum, line) => sum + costOf(line), 0))}</span>
          </div>
          {categoryLines.map((line) => {
            const isChecked = checked.has(line.food_id);
            return (
              <div
                key={line.food_id}
                className={`shop-item ${isChecked ? "checked" : ""}`}
                role="checkbox"
                aria-checked={isChecked}
                tabIndex={0}
                onClick={() => toggle(line.food_id)}
                onKeyDown={(event) => (event.key === " " || event.key === "Enter") && (event.preventDefault(), toggle(line.food_id))}
              >
                <span className="check" aria-hidden="true" aria-checked={isChecked}>
                  <CheckIcon />
                </span>
                <span className="shop-name">
                  <span className="strong">{displayName(line.name)}</span>
                  {line.product && line.category !== "perishable" && (
                    <span className="product">
                      {line.product}
                      {tab === "monthly" && line.packages_per_month ? ` · ${num(line.packages_per_month)} emb.` : ""}
                    </span>
                  )}
                </span>
                <span style={{ textAlign: "right" }}>
                  <span className="strong">{purchaseAmount(amountOf(line), line.unit)}</span>
                  <span className="muted small" style={{ display: "block" }}>
                    {brl(costOf(line))}
                  </span>
                </span>
              </div>
            );
          })}
        </section>
      ))}

      {checked.size > 0 && (
        <button className="btn ghost" onClick={clear}>
          Desmarcar tudo
        </button>
      )}
      <p className="muted small">
        Preços de referência de Belo Horizonte (folheto do Supermercados BH, Mercado Mineiro e DIEESE). Ao registrar compras com
        itens, seus preços reais passam a valer.
      </p>

      {registering && <PurchaseForm prefill={prefill} onClose={() => setRegistering(false)} />}
    </div>
  );
}
