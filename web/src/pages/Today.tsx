import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, type MacroKey, type Today } from "../api";
import { CheckIcon } from "../components/icons";
import { ErrorBox, Loading, Progress } from "../components/ui";
import { brl, int, isoDate, longDate, MEAL_LABELS, monthStart, quantity } from "../format";

export function TodayPage() {
  const now = new Date();
  const day = isoDate(now);
  const queryClient = useQueryClient();
  const today = useQuery({ queryKey: ["today", day], queryFn: () => api.today(day) });
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const va = useQuery({ queryKey: ["va", monthStart(now)], queryFn: () => api.va(monthStart(now)) });
  const draft = useQuery({ queryKey: ["menu", "draft"], queryFn: api.draftMenu });

  const toggle = useMutation({
    mutationFn: ({ meal, done }: { meal: Today["meals"][number]["meal"]; done: boolean }) => api.markMeal(day, meal, done),
    onMutate: ({ meal, done }) => {
      queryClient.setQueryData<Today>(["today", day], (current) =>
        current && { ...current, meals: current.meals.map((m) => (m.meal === meal ? { ...m, done } : m)) },
      );
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ["today", day] }),
  });

  if (today.isPending || profile.isPending) return <Loading />;
  if (today.error || profile.error) return <ErrorBox error={today.error ?? profile.error} />;

  const targets = profile.data.targets;
  const eaten = today.data.meals.filter((meal) => meal.done);
  const sum = (key: MacroKey) => eaten.reduce((total, meal) => total + meal[key], 0);
  const kcal = sum("kcal");

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="eyebrow">{longDate(now)}</p>
          <h1>{greeting(now)}, {profile.data.name.split(" ")[0]}!</h1>
        </div>
      </div>

      {draft.data && (
        <Link to="/semana" className="notice" style={{ textDecoration: "none", color: "inherit" }}>
          <strong>O assistente sugeriu um novo cardápio.</strong> <span className="muted">Toque para revisar na Semana →</span>
        </Link>
      )}

      <section className="card hero stack" style={{ gap: 12 }}>
        <div className="row between">
          <span className="sub">Consumido hoje</span>
          <span className="sub">{int((kcal / targets.kcal.target) * 100)}%</span>
        </div>
        <div>
          <span className="big">{int(kcal)}</span>
          <span className="sub"> / {int(targets.kcal.target)} kcal</span>
        </div>
        <Progress value={kcal} max={targets.kcal.target} />
        <div className="macro-grid">
          <Macro label="Proteína" value={sum("protein_g")} target={targets.protein_g.target} />
          <Macro label="Carbo" value={sum("carbs_g")} target={targets.carbs_g.target} />
          <Macro label="Gordura" value={sum("fat_g")} target={targets.fat_g.target} />
        </div>
      </section>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="stack" style={{ gap: 12 }}>
          <h2>Refeições do dia</h2>
          {today.data.meals.map((meal) => (
            <article key={meal.meal} className={`card meal ${meal.done ? "done" : ""}`}>
              <div className="meal-head">
                <button
                  className="check"
                  role="checkbox"
                  aria-checked={meal.done}
                  aria-label={`Marcar ${MEAL_LABELS[meal.meal]} como feita`}
                  onClick={() => toggle.mutate({ meal: meal.meal, done: !meal.done })}
                >
                  <CheckIcon />
                </button>
                <div style={{ flex: 1 }}>
                  <h3 className="meal-title">{MEAL_LABELS[meal.meal]}</h3>
                  <span className="muted small">
                    {int(meal.kcal)} kcal · {int(meal.protein_g)} g proteína
                  </span>
                </div>
              </div>
              <ul className="item-list">
                {meal.items.map((item) => (
                  <li key={item.food_id}>
                    <span>{item.name}</span>
                    <span className="qty">{quantity(item.quantity, item.unit)}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        <section className="stack" style={{ gap: 12 }}>
          <h2>Vale-alimentação</h2>
          {va.data && (
            <Link to="/va" className="card stack" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="row between">
                <span className="muted strong small">Saldo do mês</span>
                <span className={`pill ${va.data.balance >= 0 ? "ok" : "warn"}`}>{brl(va.data.balance)}</span>
              </div>
              <Progress value={va.data.spent} max={va.data.credited} tone={va.data.projected_spend > va.data.credited ? "over" : undefined} />
              <span className="muted small">
                {brl(va.data.spent)} gastos de {brl(va.data.credited)}
              </span>
            </Link>
          )}
          <Link to="/compras" className="card row between" style={{ textDecoration: "none", color: "inherit" }}>
            <div>
              <h3>Lista de compras</h3>
              <span className="muted small">Feira da semana e mercearia do mês</span>
            </div>
            <span className="pill caja">Abrir →</span>
          </Link>
        </section>
      </div>
    </div>
  );
}

function Macro({ label, value, target }: { label: string; value: number; target: number }) {
  return (
    <div className="macro">
      <span className="label">{label}</span>
      <span className="value">
        {int(value)}
        <span className="small"> / {int(target)} g</span>
      </span>
    </div>
  );
}

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}
