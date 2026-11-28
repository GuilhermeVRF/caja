import { useState, type FormEvent } from "react";
import type { Goal, ProfileInput } from "../api";
import { ErrorBox } from "./ui";

const GOALS: { value: Goal; label: string }[] = [
  { value: "maintain", label: "Manter e comer melhor" },
  { value: "lose", label: "Perder gordura" },
  { value: "gain", label: "Ganhar massa" },
  { value: "recomp", label: "Recomposição" },
];

const ACTIVITY: { value: number; label: string }[] = [
  { value: 1.2, label: "Sedentário" },
  { value: 1.375, label: "Treino 1–3x/semana" },
  { value: 1.55, label: "Treino 3–5x/semana" },
  { value: 1.725, label: "Treino 6–7x/semana" },
  { value: 1.9, label: "Atleta / trabalho físico" },
];

export const EMPTY_PROFILE: ProfileInput = {
  name: "",
  sex: "M",
  birth_date: "",
  weight_kg: 70,
  height_cm: 170,
  activity_factor: 1.55,
  goal: "maintain",
  meals_per_day: 4,
  restrictions: [],
  preferences: [],
  va_monthly: 1150,
  target_use_pct: 90,
};

const toList = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export function ProfileForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: ProfileInput;
  submitLabel: string;
  onSubmit: (profile: ProfileInput) => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const [restrictions, setRestrictions] = useState(initial.restrictions.join(", "));
  const [preferences, setPreferences] = useState(initial.preferences.join(", "));
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof ProfileInput>(key: K, value: ProfileInput[K]) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ ...form, restrictions: toList(restrictions), preferences: toList(preferences) });
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" style={{ gap: 16 }} onSubmit={submit}>
      <section className="card form-grid">
        <h2>Sobre você</h2>
        <div className="field">
          <label htmlFor="name">Como quer ser chamado?</label>
          <input id="name" className="input" required value={form.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div className="form-grid two">
          <div className="field">
            <label>Sexo biológico</label>
            <div className="choice-group">
              {(["M", "F"] as const).map((sex) => (
                <button key={sex} type="button" className="choice" aria-pressed={form.sex === sex} onClick={() => set("sex", sex)}>
                  {sex === "M" ? "Masculino" : "Feminino"}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="birth">Data de nascimento</label>
            <input id="birth" className="input" type="date" required value={form.birth_date} onChange={(e) => set("birth_date", e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="weight">Peso (kg)</label>
            <input id="weight" className="input" type="number" inputMode="decimal" step="0.1" min={31} max={299} required value={form.weight_kg} onChange={(e) => set("weight_kg", Number(e.target.value))} />
          </div>
          <div className="field">
            <label htmlFor="height">Altura (cm)</label>
            <input id="height" className="input" type="number" inputMode="numeric" min={121} max={229} required value={form.height_cm} onChange={(e) => set("height_cm", Number(e.target.value))} />
          </div>
        </div>
      </section>

      <section className="card form-grid">
        <h2>Objetivo e rotina</h2>
        <div className="field">
          <label>Objetivo</label>
          <div className="choice-group">
            {GOALS.map((goal) => (
              <button key={goal.value} type="button" className="choice" aria-pressed={form.goal === goal.value} onClick={() => set("goal", goal.value)}>
                {goal.label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="activity">Nível de atividade</label>
          <select id="activity" className="select" value={form.activity_factor} onChange={(e) => set("activity_factor", Number(e.target.value))}>
            {ACTIVITY.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-grid two">
          <div className="field">
            <label htmlFor="restrictions">Restrições</label>
            <input id="restrictions" className="input" placeholder="ex.: lactose, glúten" value={restrictions} onChange={(e) => setRestrictions(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="preferences">Gosta de</label>
            <input id="preferences" className="input" placeholder="ex.: arroz, feijão, ovos" value={preferences} onChange={(e) => setPreferences(e.target.value)} />
          </div>
        </div>
      </section>

      <section className="card form-grid">
        <h2>Vale-alimentação</h2>
        <div className="form-grid two">
          <div className="field">
            <label htmlFor="va">Valor mensal (R$)</label>
            <input id="va" className="input" type="number" inputMode="decimal" step="0.01" min={1} required value={form.va_monthly} onChange={(e) => set("va_monthly", Number(e.target.value))} />
          </div>
          <div className="field">
            <label htmlFor="use">Usar no cardápio até</label>
            <select id="use" className="select" value={form.target_use_pct} onChange={(e) => set("target_use_pct", Number(e.target.value))}>
              {[70, 80, 90, 100].map((pct) => (
                <option key={pct} value={pct}>
                  {pct}% do VA
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="muted small">A folga cobre variação de preço e compras fora do cardápio.</p>
      </section>

      <ErrorBox error={error} />
      <button className="btn block" disabled={busy}>
        {busy ? "Salvando…" : submitLabel}
      </button>
    </form>
  );
}
