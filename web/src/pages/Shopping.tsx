import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ShoppingLine, type ShoppingList, type ShoppingListName } from "../api";
import { BasketIcon, CATEGORY_ICONS, CheckIcon } from "../components/icons";
import { PurchaseForm, type PurchasePrefill } from "../components/PurchaseForm";
import { ErrorBox, Loading, Progress } from "../components/ui";
import { brl, CATEGORY_LABELS, displayName, purchaseAmount } from "../format";

export function ShoppingPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<ShoppingListName>("weekly");
  const [registering, setRegistering] = useState(false);
  const list = useQuery({ queryKey: ["shopping"], queryFn: api.shoppingList });

  const saveChecks = useMutation({
    mutationFn: ({ list: name, items }: { list: ShoppingListName; items: { food_id: string; checked: boolean }[] }) =>
      api.saveShoppingChecks(name, items),
    onMutate: ({ list: name, items }) => {
      const changes = new Map(items.map((item) => [item.food_id, item.checked]));
      queryClient.setQueryData<ShoppingList>(["shopping"], (current) =>
        current && {
          ...current,
          [name]: current[name].map((line) =>
            changes.has(line.food_id) ? { ...line, checked: changes.get(line.food_id)! } : line,
          ),
        },
      );
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ["shopping"] }),
  });

  if (list.isPending) return <Loading />;
  if (list.error) return <ErrorBox error={list.error} />;

  const lines = tab === "weekly" ? list.data.weekly : list.data.monthly;
  const amountOf = (line: ShoppingLine) => (tab === "weekly" ? line.weekly_amount : line.monthly_amount);
  const costOf = (line: ShoppingLine) => (tab === "weekly" ? line.weekly_cost : line.monthly_cost) ?? 0;
  const total = lines.reduce((sum, line) => sum + costOf(line), 0);
  const checkedLines = lines.filter((line) => line.checked);
  const remaining = lines.filter((line) => !line.checked).reduce((sum, line) => sum + costOf(line), 0);
  const toggle = (line: ShoppingLine) => saveChecks.mutate({ list: tab, items: [{ food_id: line.food_id, checked: !line.checked }] });
  const clear = () =>
    saveChecks.mutate({ list: tab, items: checkedLines.map((line) => ({ food_id: line.food_id, checked: false })) });

  const groups = lines.reduce<Record<string, ShoppingLine[]>>((acc, line) => {
    (acc[line.category] ??= []).push(line);
    return acc;
  }, {});

  const prefill: PurchasePrefill[] = checkedLines
    .filter((line) => !line.purchased)
    .map((line) => ({
      item_id: line.price_item_id,
      description: line.product ?? line.name,
      quantity: amountOf(line),
      unit: line.unit as PurchasePrefill["unit"],
      estimated_price: costOf(line),
    }));

  const checkedCount = checkedLines.length;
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
                const isChecked = line.checked;
                return (
                  <div
                    key={line.food_id}
                    className={`group-row ${isChecked ? "checked" : ""}`}
                    role="checkbox"
                    aria-checked={isChecked}
                    tabIndex={0}
                    onClick={() => toggle(line)}
                    onKeyDown={(event) => (event.key === " " || event.key === "Enter") && (event.preventDefault(), toggle(line))}
                  >
                    <span className="check small" aria-hidden="true" aria-checked={isChecked}>
                      <CheckIcon />
                    </span>
                    <span className="grow title">{displayName(line.name)}</span>
                    {line.purchased && <span className="pill ok">Comprado</span>}
                    <span className="meta">{quantityOf(line)}</span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {checkedCount > 0 && (
        <button className="link-btn" style={{ justifySelf: "center" }} onClick={clear}>
          Desmarcar tudo
        </button>
      )}

      {registering && <PurchaseForm prefill={prefill} onClose={() => setRegistering(false)} />}
    </div>
  );
}
