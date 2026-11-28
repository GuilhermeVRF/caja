import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { TrashIcon } from "../components/icons";
import { PurchaseForm } from "../components/PurchaseForm";
import { ErrorBox, Loading, Progress, Sheet, useToast } from "../components/ui";
import { brl, CATEGORY_LABELS, monthName, monthStart } from "../format";

function shiftMonth(iso: string, delta: number): string {
  const [year, month] = iso.split("-").map(Number);
  return monthStart(new Date(year, month - 1 + delta, 1));
}

export function VaPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [month, setMonth] = useState(monthStart(new Date()));
  const [registering, setRegistering] = useState(false);
  const [editingCredit, setEditingCredit] = useState(false);
  const va = useQuery({ queryKey: ["va", month], queryFn: () => api.va(month) });
  const purchases = useQuery({ queryKey: ["purchases", month], queryFn: () => api.purchases(month) });
  const remove = useMutation({
    mutationFn: api.deletePurchase,
    onSuccess: () => {
      queryClient.invalidateQueries();
      toast("Compra removida.");
    },
  });

  if (va.isPending) return <Loading />;
  if (va.error) return <ErrorBox error={va.error} />;

  const data = va.data;
  const over = data.projected_spend > data.credited;
  const breakdown = Object.entries(data.breakdown).sort((a, b) => b[1] - a[1]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Vale-alimentação</p>
          <h1>{monthName(month)}</h1>
        </div>
        <div className="row">
          <button className="icon-btn" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}>
            ‹
          </button>
          <button className="icon-btn" aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}>
            ›
          </button>
        </div>
      </div>

      <section className="card hero stack" style={{ gap: 12 }}>
        <span className="sub">Saldo disponível</span>
        <span className="big">{brl(data.balance)}</span>
        <Progress value={data.spent} max={data.credited} tone={over ? "over" : undefined} />
        <div className="row between sub small">
          <span>{brl(data.spent)} gastos</span>
          <button className="pill" style={{ border: 0, cursor: "pointer" }} onClick={() => setEditingCredit(true)}>
            de {brl(data.credited)} ✎
          </button>
        </div>
      </section>

      {data.alerts.map((alert) => (
        <div key={alert} className="error">
          {alert}
        </div>
      ))}

      <div className="grid-2">
        <section className="card stack">
          <h2>Ritmo do mês</h2>
          <Stat label="Projeção de gasto" value={brl(data.projected_spend)} tone={over ? "warn" : "ok"} />
          {data.planned_monthly_cost !== null && <Stat label="Planejado pelo cardápio" value={brl(data.planned_monthly_cost)} />}
          <Stat label="Dias decorridos" value={`${data.elapsed_days} de ${data.days_in_month}`} />
        </section>
        <section className="card stack">
          <h2>Por categoria</h2>
          {breakdown.length === 0 && <p className="muted small">Registre compras com itens para ver a divisão.</p>}
          {breakdown.map(([category, value]) => (
            <div key={category} className="stack" style={{ gap: 4 }}>
              <div className="row between small">
                <span className="strong">{CATEGORY_LABELS[category] ?? category}</span>
                <span>{brl(value)}</span>
              </div>
              <Progress value={value} max={data.spent || 1} />
            </div>
          ))}
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <h2>Compras</h2>
          <button className="btn small" onClick={() => setRegistering(true)}>
            Registrar
          </button>
        </div>
        {purchases.data?.length === 0 && (
          <div className="empty">
            <span>Nenhuma compra neste mês.</span>
            <span className="small">Você também pode contar ao assistente: "gastei R$ 120 no BH hoje".</span>
          </div>
        )}
        {purchases.data?.map((purchase) => (
          <div key={purchase.id} className="list-row">
            <div>
              <span className="strong">{purchase.store ?? "Compra"}</span>
              <span className="muted small" style={{ display: "block" }}>
                {new Date(`${purchase.day}T12:00:00`).toLocaleDateString("pt-BR")} · {purchase.items.length} itens
                {!purchase.paid_with_va && " · fora do VA"}
              </span>
            </div>
            <div className="row">
              <span className="strong">{brl(Number(purchase.total))}</span>
              <button
                className="icon-btn"
                aria-label="Remover compra"
                onClick={() => window.confirm("Remover esta compra?") && remove.mutate(purchase.id)}
              >
                <TrashIcon width={18} height={18} />
              </button>
            </div>
          </div>
        ))}
      </section>

      {registering && <PurchaseForm onClose={() => setRegistering(false)} />}
      {editingCredit && <CreditSheet month={month} current={data.credited} onClose={() => setEditingCredit(false)} />}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" }) {
  return (
    <div className="row between">
      <span className="muted">{label}</span>
      {tone ? <span className={`pill ${tone}`}>{value}</span> : <span className="strong">{value}</span>}
    </div>
  );
}

function CreditSheet({ month, current, onClose }: { month: string; current: number; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(String(current));
  const save = useMutation({
    mutationFn: () => api.setCredit(month, Number(value.replace(",", "."))),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["va"] });
      onClose();
    },
  });
  return (
    <Sheet title="Valor creditado no mês" onClose={onClose}>
      <p className="muted small">Use quando o VA do mês vier diferente do valor padrão do perfil.</p>
      <input className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Valor creditado" />
      <ErrorBox error={save.error} />
      <button className="btn block" disabled={save.isPending} onClick={() => save.mutate()}>
        Salvar
      </button>
    </Sheet>
  );
}
