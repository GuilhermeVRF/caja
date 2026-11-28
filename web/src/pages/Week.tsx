import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Evaluation, type Food, type Meal, type Menu, type MenuItem } from "../api";
import { EditIcon, PlusIcon, TrashIcon } from "../components/icons";
import { ErrorBox, Loading, Progress, useToast } from "../components/ui";
import { brl, int, MEAL_LABELS, MEAL_ORDER, mondayIndex, quantity, WEEKDAYS, WEEKDAYS_SHORT } from "../format";

const CREATED_BY: Record<Menu["created_by"], string> = {
  template: "Cardápio inicial",
  agent: "Sugerido pelo assistente",
  user: "Editado por você",
};

export function WeekPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [weekday, setWeekday] = useState(mondayIndex(new Date()));
  const [editing, setEditing] = useState<MenuItem[] | null>(null);
  const menu = useQuery({ queryKey: ["menu", "active"], queryFn: () => api.menu("active") });
  const draft = useQuery({ queryKey: ["menu", "draft"], queryFn: api.draftMenu });
  const foods = useQuery({ queryKey: ["foods"], queryFn: api.foods, enabled: editing !== null });

  const refresh = () => queryClient.invalidateQueries();
  const apply = useMutation({ mutationFn: api.applyDraft, onSuccess: () => (refresh(), toast("Novo cardápio aplicado!")) });
  const discard = useMutation({ mutationFn: api.discardDraft, onSuccess: () => (refresh(), toast("Rascunho descartado.")) });
  const save = useMutation({
    mutationFn: (items: MenuItem[]) => api.saveMenu(items),
    onSuccess: () => {
      setEditing(null);
      refresh();
      toast("Cardápio salvo.");
    },
  });

  if (menu.isPending) return <Loading />;
  if (menu.error) return <ErrorBox error={menu.error} />;

  const items = editing ?? menu.data.items;
  const dayItems = items.filter((item) => item.weekday === weekday);
  const evaluation = menu.data.evaluation;
  const day = evaluation.days[weekday];

  const updateItem = (target: MenuItem, quantityValue: number | null) =>
    setEditing((current) =>
      (current ?? []).flatMap((item) => (item === target ? (quantityValue ? [{ ...item, quantity: quantityValue }] : []) : [item])),
    );

  const addItem = (meal: Meal, food: Food) =>
    setEditing((current) => [
      ...(current ?? []),
      { weekday, meal, food_id: food.id, food_name: food.name, serving_unit: food.serving_unit, quantity: food.serving_unit === "un" ? 1 : 100 },
    ]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="eyebrow">{CREATED_BY[menu.data.created_by]}</p>
          <h1>Semana</h1>
        </div>
        {editing ? (
          <div className="row">
            <button className="btn ghost small" onClick={() => setEditing(null)}>
              Cancelar
            </button>
            <button className="btn small" disabled={save.isPending} onClick={() => save.mutate(editing)}>
              Salvar
            </button>
          </div>
        ) : (
          <button className="btn secondary small" onClick={() => setEditing(menu.data.items.map((item) => ({ ...item })))}>
            <EditIcon width={16} height={16} /> Editar
          </button>
        )}
      </div>

      {draft.data && !editing && (
        <DraftCard
          draft={draft.data}
          active={evaluation}
          onApply={() => apply.mutate()}
          onDiscard={() => discard.mutate()}
          busy={apply.isPending || discard.isPending}
        />
      )}
      <ErrorBox error={save.error ?? apply.error} />

      <WeekSummary evaluation={evaluation} />

      <div className="chips" role="group" aria-label="Dia da semana">
        {WEEKDAYS_SHORT.map((label, index) => (
          <button key={label} className="chip" aria-pressed={index === weekday} onClick={() => setWeekday(index)}>
            {label}
            <small>{int(evaluation.days[index].kcal)}</small>
          </button>
        ))}
      </div>

      <div className="row between">
        <h2>{WEEKDAYS[weekday]}</h2>
        <span className="muted small strong">
          {int(day.kcal)} kcal · {int(day.protein_g)} g prot · {brl(day.cost)}
        </span>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        {MEAL_ORDER.map((meal) => {
          const mealItems = dayItems.filter((item) => item.meal === meal);
          if (!mealItems.length && !editing) return null;
          return (
            <article key={meal} className="card meal">
              <h3>{MEAL_LABELS[meal]}</h3>
              <ul className="item-list">
                {mealItems.map((item, index) => (
                  <li key={`${item.food_id}-${index}`}>
                    <span>{item.food_name}</span>
                    {editing ? (
                      <span className="stepper">
                        <input
                          className="input"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          value={item.quantity}
                          aria-label={`Quantidade de ${item.food_name}`}
                          onChange={(event) => updateItem(item, Number(event.target.value) || item.quantity)}
                        />
                        <span className="muted small">{item.serving_unit}</span>
                        <button className="icon-btn" aria-label={`Remover ${item.food_name}`} onClick={() => updateItem(item, null)}>
                          <TrashIcon width={18} height={18} />
                        </button>
                      </span>
                    ) : (
                      <span className="qty">{quantity(item.quantity, item.serving_unit)}</span>
                    )}
                  </li>
                ))}
              </ul>
              {editing && foods.data && <AddFood foods={foods.data} onAdd={(food) => addItem(meal, food)} />}
            </article>
          );
        })}
      </div>
      {editing && <p className="muted small">Quantidades em peso cru, como comprado (com osso ou casca). O custo e os macros são recalculados ao salvar.</p>}
    </div>
  );
}

function WeekSummary({ evaluation }: { evaluation: Evaluation }) {
  const rows = [
    { key: "kcal", label: "Calorias", unit: "kcal" },
    { key: "protein_g", label: "Proteína", unit: "g" },
    { key: "carbs_g", label: "Carbo", unit: "g" },
    { key: "fat_g", label: "Gordura", unit: "g" },
  ] as const;
  return (
    <section className="card stack" style={{ gap: 12 }}>
      <div className="row between">
        <h2>Média do dia</h2>
        <span className={`pill ${evaluation.ok ? "ok" : "warn"}`}>{evaluation.ok ? "Dentro das metas" : "Fora das metas"}</span>
      </div>
      {rows.map(({ key, label, unit }) => {
        const check = evaluation.checks[key];
        return (
          <div key={key} className="stack" style={{ gap: 4 }}>
            <div className="row between small">
              <span className="strong">{label}</span>
              <span className="muted">
                {int(check.value)} {unit} · meta {int(check.min)}–{int(check.max)}
              </span>
            </div>
            <Progress value={check.value} max={check.max} tone={check.ok ? "ok" : "over"} />
          </div>
        );
      })}
      <div className="row between" style={{ paddingTop: 4 }}>
        <span className="strong">{brl(evaluation.weekly_cost)}/semana</span>
        <span className={`pill ${evaluation.within_budget ? "ok" : "warn"}`}>
          {brl(evaluation.monthly_cost)}/mês · {int((evaluation.budget_share ?? 0) * 100)}% do limite
        </span>
      </div>
    </section>
  );
}

function DraftCard({
  draft,
  active,
  onApply,
  onDiscard,
  busy,
}: {
  draft: Menu;
  active: Evaluation;
  onApply: () => void;
  onDiscard: () => void;
  busy: boolean;
}) {
  const next = draft.evaluation;
  const delta = (value: number, current: number, format: (n: number) => string) => {
    const diff = value - current;
    return `${format(value)} (${diff >= 0 ? "+" : ""}${format(diff)})`;
  };
  return (
    <section className="card stack notice" style={{ gap: 12 }}>
      <div>
        <span className="pill caja">Rascunho do assistente</span>
        {draft.note && <p style={{ marginTop: 8 }}>{draft.note}</p>}
      </div>
      <div className="small stack" style={{ gap: 4 }}>
        <span>Calorias/dia: {delta(next.average.kcal, active.average.kcal, int)}</span>
        <span>Proteína/dia: {delta(next.average.protein_g, active.average.protein_g, int)} g</span>
        <span>Custo/mês: {delta(next.monthly_cost, active.monthly_cost, brl)}</span>
      </div>
      <div className="row">
        <button className="btn small" disabled={busy} onClick={onApply}>
          Aplicar
        </button>
        <button className="btn ghost small" disabled={busy} onClick={onDiscard}>
          Descartar
        </button>
      </div>
    </section>
  );
}

function AddFood({ foods, onAdd }: { foods: Food[]; onAdd: (food: Food) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button className="btn ghost small" onClick={() => setOpen(true)}>
        <PlusIcon width={16} height={16} /> Adicionar alimento
      </button>
    );
  }
  return (
    <select
      className="select"
      autoFocus
      defaultValue=""
      onChange={(event) => {
        const food = foods.find((candidate) => candidate.id === event.target.value);
        if (food) onAdd(food);
        setOpen(false);
      }}
      onBlur={() => setOpen(false)}
    >
      <option value="" disabled>
        Escolha um alimento…
      </option>
      {foods.map((food) => (
        <option key={food.id} value={food.id}>
          {food.name}
        </option>
      ))}
    </select>
  );
}
