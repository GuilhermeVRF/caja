import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type Meal, type MacroKey, type Today } from "../api";
import { CarbsIcon, CheckIcon, ChevronIcon, FatIcon, FlameIcon, MEAL_ICONS, ProteinIcon, UserIcon } from "../components/icons";
import { ErrorBox, Loading, Progress } from "../components/ui";
import { displayName, int, isoDate, longDate, MEAL_LABELS, quantity } from "../format";

export function TodayPage() {
  const now = new Date();
  const day = isoDate(now);
  const queryClient = useQueryClient();
  const [opened, setOpened] = useState<Meal | null>(null);
  const today = useQuery({ queryKey: ["today", day], queryFn: () => api.today(day) });
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const draft = useQuery({ queryKey: ["menu", "draft"], queryFn: api.draftMenu });

  const toggle = useMutation({
    mutationFn: ({ meal, done }: { meal: Meal; done: boolean }) => api.markMeal(day, meal, done),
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
  const meals = today.data.meals;
  const eaten = meals.filter((meal) => meal.done);
  const sum = (key: MacroKey) => eaten.reduce((total, meal) => total + meal[key], 0);
  const kcal = sum("kcal");
  const nextMeal = meals.find((meal) => !meal.done)?.meal ?? null;
  const expanded = opened ?? nextMeal;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="eyebrow">{longDate(now)}</p>
          <h1>
            {greeting(now)}, {profile.data.name.split(" ")[0]}
          </h1>
        </div>
        <Link to="/perfil" className="icon-btn" aria-label="Perfil">
          <UserIcon />
        </Link>
      </div>

      {draft.data && (
        <Link to="/semana" className="notice small" style={{ textDecoration: "none", color: "inherit" }}>
          <strong>Novo cardápio sugerido.</strong> Revisar na Semana →
        </Link>
      )}

      <section className="card hero stack" style={{ gap: 10 }}>
        <span className="sub with-icon">
          <FlameIcon size={16} /> Consumido hoje
        </span>
        <div>
          <span className="big">{int(kcal)}</span>
          <span className="sub"> de {int(targets.kcal.target)} kcal</span>
        </div>
        <Progress value={kcal} max={targets.kcal.target} />
        <span className="sub small macro-line">
          <span className="with-icon" title="Proteína">
            <ProteinIcon size={14} /> P {int(sum("protein_g"))}/{targets.protein_g.target} g
          </span>
          <span className="with-icon" title="Carboidrato">
            <CarbsIcon size={14} /> C {int(sum("carbs_g"))}/{targets.carbs_g.target} g
          </span>
          <span className="with-icon" title="Gordura">
            <FatIcon size={14} /> G {int(sum("fat_g"))}/{targets.fat_g.target} g
          </span>
        </span>
      </section>

      <p className="section-label">Refeições</p>
      <div className="group">
        {meals.map((meal) => {
          const isOpen = expanded === meal.meal;
          const MealIcon = MEAL_ICONS[meal.meal];
          return (
            <div key={meal.meal}>
              <div className={`group-row ${meal.done ? "done" : ""}`}>
                <button
                  className="check small"
                  role="checkbox"
                  aria-checked={meal.done}
                  aria-label={`Marcar ${MEAL_LABELS[meal.meal]} como feita`}
                  onClick={() => toggle.mutate({ meal: meal.meal, done: !meal.done })}
                >
                  <CheckIcon />
                </button>
                <button
                  className="grow row between"
                  style={{ border: 0, background: "none", padding: 0, cursor: "pointer", textAlign: "left" }}
                  aria-expanded={isOpen}
                  onClick={() => setOpened(isOpen ? null : meal.meal)}
                >
                  <span className="title with-icon">
                    <MealIcon size={18} color={meal.done ? "var(--muted)" : "var(--orange-strong)"} aria-hidden="true" />
                    {MEAL_LABELS[meal.meal]}
                  </span>
                  <span className="row meta">
                    {int(meal.kcal)} kcal
                    <ChevronIcon width={18} height={18} className={`chevron ${isOpen ? "open" : ""}`} />
                  </span>
                </button>
              </div>
              {isOpen && (
                <div className="group-details">
                  {meal.items.map((item) => (
                    <p key={item.food_id}>
                      {displayName(item.name)} <span className="muted">· {quantity(item.quantity, item.unit)}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}
