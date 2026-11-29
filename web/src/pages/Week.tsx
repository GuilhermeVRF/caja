import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Evaluation, type Food, type Meal, type Menu, type MenuItem } from "../api";
import { ChevronIcon, EditIcon, IconBadge, MEAL_ICONS, OkIcon, PlusIcon, TrashIcon, WarnIcon } from "../components/icons";
import { ErrorBox, Loading, Progress, useToast } from "../components/ui";
import { brl, displayName, int, MEAL_LABELS, MEAL_ORDER, mondayIndex, quantity, WEEKDAYS, WEEKDAYS_SHORT } from "../format";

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
  const [openMeal, setOpenMeal] = useState<Meal | null>("breakfast");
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

  const updateItem = (target: MenuItem, quantityValue: number | null) =>
    setEditing((current) =>
      (current ?? []).flatMap((item) => (item === target ? (quantityValue ? [{ ...item, quantity: quantityValue }] : []) : [item])),
    );

  const addItem = (meal: Meal, food: Food) =>
    setEditing((current) => [
      ...(current ?? []),
      { weekday, meal, food_id: food.id, food_name: food.name, serving_unit: food.serving_unit, quantity: food.serving_unit === "un" ? 1 : 100 },
    ]);

  const todayIndex = mondayIndex(new Date());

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
          <button className="btn ghost small" onClick={() => setEditing(menu.data.items.map((item) => ({ ...item })))}>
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
          <button
            key={label}
            className={`chip ${index === todayIndex ? "today" : ""}`}
            aria-pressed={index === weekday}
            aria-label={WEEKDAYS[index]}
            onClick={() => setWeekday(index)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="group">
        {MEAL_ORDER.map((meal) => {
          const mealItems = dayItems.filter((item) => item.meal === meal);
          if (!mealItems.length && !editing) return null;
          const isOpen = editing !== null || openMeal === meal;
          return (
            <div key={meal}>
              <button className="group-row" aria-expanded={isOpen} onClick={() => setOpenMeal(isOpen ? null : meal)}>
                <IconBadge icon={MEAL_ICONS[meal]} />
                <span className="grow title">{MEAL_LABELS[meal]}</span>
                <span className="meta">{mealItems.length} {mealItems.length === 1 ? "item" : "itens"}</span>
                <ChevronIcon width={18} height={18} className={`chevron ${isOpen ? "open" : ""}`} />
              </button>
              {isOpen && (
                <div className="group-details">
                  {mealItems.map((item, index) => (
                    <div key={`${item.food_id}-${index}`} className="row between" style={{ padding: "4px 0" }}>
                      <span>{displayName(item.food_name ?? "")}</span>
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
                        <span className="muted">{quantity(item.quantity, item.serving_unit)}</span>
                      )}
                    </div>
                  ))}
                  {editing && foods.data && <AddFood foods={foods.data} onAdd={(food) => addItem(meal, food)} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {editing && <p className="muted small">Quantidades em peso cru, como comprado. Macros e custo são recalculados ao salvar.</p>}
    </div>
  );
}

function WeekSummary({ evaluation }: { evaluation: Evaluation }) {
  const [open, setOpen] = useState(false);
  const rows = [
    { key: "kcal", label: "Calorias", unit: "kcal" },
    { key: "protein_g", label: "Proteína", unit: "g" },
    { key: "carbs_g", label: "Carboidrato", unit: "g" },
    { key: "fat_g", label: "Gordura", unit: "g" },
  ] as const;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <button className="summary-line" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="with-icon strong" style={{ gap: 8 }}>
          {evaluation.ok ? <OkIcon size={20} color="var(--leaf)" /> : <WarnIcon size={20} color="var(--danger)" />}
          {evaluation.ok ? "Dentro das metas" : "Fora das metas"}
        </span>
        <span className="row muted small">
          {brl(evaluation.weekly_cost)}/semana
          <ChevronIcon width={18} height={18} className={`chevron ${open ? "open" : ""}`} />
        </span>
      </button>
      {open && (
        <section className="card stack" style={{ gap: 12 }}>
          {rows.map(({ key, label, unit }) => {
            const check = evaluation.checks[key];
            return (
              <div key={key} className="stack" style={{ gap: 4 }}>
                <div className="row between small">
                  <span>{label}</span>
                  <span className="muted">
                    {int(check.value)} {unit} · meta {int(check.min)}–{int(check.max)}
                  </span>
                </div>
                <Progress value={check.value} max={check.max} tone={check.ok ? "ok" : "over"} />
              </div>
            );
          })}
          <p className="muted small">
            Média por dia. Custo estimado de {brl(evaluation.monthly_cost)}/mês ({int((evaluation.budget_share ?? 0) * 100)}% do limite do VA).
          </p>
        </section>
      )}
    </div>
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
  const signed = (diff: number, format: (n: number) => string) => `${diff >= 0 ? "+" : "−"}${format(Math.abs(diff))}`;
  return (
    <section className="notice stack" style={{ gap: 10 }}>
      <p>
        <strong>Sugestão do assistente.</strong> {draft.note}
      </p>
      <p className="muted small">
        {signed(next.average.kcal - active.average.kcal, int)} kcal/dia · {signed(next.monthly_cost - active.monthly_cost, brl)}/mês
      </p>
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
