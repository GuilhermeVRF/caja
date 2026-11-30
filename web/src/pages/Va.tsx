import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import {
  ChevronIcon,
  ChevronLeftIcon,
  DaysIcon,
  EmptyBagIcon,
  PlannedIcon,
  StoreIcon,
  TrashIcon,
  TrendIcon,
  WalletIcon,
} from "../components/icons";
import type { LucideIcon } from "lucide-react";
import { PurchaseForm } from "../components/PurchaseForm";
import { ErrorBox, Loading, Progress, Sheet, useConfirm, useToast } from "../components/ui";
import { brl, CATEGORY_LABELS, monthName, monthStart } from "../format";

function shiftMonth(iso: string, delta: number): string {
  const [year, month] = iso.split("-").map(Number);
  return monthStart(new Date(year, month - 1 + delta, 1));
}

export function VaPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [month, setMonth] = useState(monthStart(new Date()));
  const [registering, setRegistering] = useState(false);
  const [editingCredit, setEditingCredit] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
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
  const leftover = data.credited - data.projected_spend;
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
            <ChevronLeftIcon />
          </button>
          <button className="icon-btn" aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronIcon />
          </button>
        </div>
      </div>

      <section className="card hero stack" style={{ gap: 10 }}>
        <span className="sub with-icon">
          <WalletIcon size={16} /> Saldo
        </span>
        <span className="big">{brl(data.balance)}</span>
        <Progress value={data.spent} max={data.credited} tone={over ? "over" : undefined} />
        <span className="sub small">
          {brl(data.spent)} gastos de{" "}
          <button className="link-btn" style={{ color: "inherit", textDecoration: "underline" }} onClick={() => setEditingCredit(true)}>
            {brl(data.credited)}
          </button>
        </span>
      </section>

      {data.spent > 0 && (
        <p className={over ? "error" : "muted"} style={{ padding: over ? undefined : "0 4px" }}>
          {over
            ? `No ritmo atual, o gasto chega a ${brl(data.projected_spend)}, acima do VA.`
            : `No ritmo atual, sobram ${brl(leftover)} no fim do mês.`}
        </p>
      )}

      <div className="row between">
        <p className="section-label" style={{ margin: "0 4px" }}>
          Compras
        </p>
        <button className="link-btn" onClick={() => setRegistering(true)}>
          + Registrar
        </button>
      </div>
      <div className="group">
        {purchases.data?.length === 0 && (
          <div className="empty">
            <EmptyBagIcon size={36} strokeWidth={1.5} />
            <span>Nenhuma compra neste mês.</span>
            <span className="small">Dica: conte ao assistente "gastei R$ 120 no BH hoje".</span>
          </div>
        )}
        {purchases.data?.map((purchase) => (
          <div key={purchase.id} className="group-row">
            <StoreIcon size={18} color="var(--muted)" aria-hidden="true" />
            <span className="grow">
              <span className="title">{purchase.store ?? "Compra"}</span>
              <span className="meta" style={{ display: "block" }}>
                {new Date(`${purchase.day}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" })}
                {!purchase.paid_with_va && " · fora do VA"}
              </span>
            </span>
            <span className="title">{brl(Number(purchase.total))}</span>
            <button
              className="icon-btn"
              aria-label="Remover compra"
              style={{ color: "var(--muted)" }}
              onClick={async () => {
                const confirmed = await confirm({
                  title: "Remover esta compra?",
                  message: `${purchase.store ?? "Compra"} · ${brl(Number(purchase.total))}. O saldo do VA e a lista de compras são recalculados.`,
                  confirmLabel: "Remover",
                  tone: "danger",
                });
                if (confirmed) remove.mutate(purchase.id);
              }}
            >
              <TrashIcon width={16} height={16} />
            </button>
          </div>
        ))}
      </div>

      <button className="summary-line" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)}>
        <span className="strong">Detalhes do mês</span>
        <ChevronIcon width={18} height={18} className={`chevron ${showDetails ? "open" : ""}`} />
      </button>
      {showDetails && (
        <section className="card stack">
          <Stat icon={TrendIcon} label="Projeção de gasto" value={brl(data.projected_spend)} />
          {data.planned_monthly_cost !== null && (
            <Stat icon={PlannedIcon} label="Planejado pelo cardápio" value={brl(data.planned_monthly_cost)} />
          )}
          <Stat icon={DaysIcon} label="Dias decorridos" value={`${data.elapsed_days} de ${data.days_in_month}`} />
          {breakdown.length > 0 && <p className="section-label" style={{ margin: "8px 0 0" }}>Por categoria</p>}
          {breakdown.map(([category, value]) => (
            <Stat key={category} label={CATEGORY_LABELS[category] ?? category} value={brl(value)} />
          ))}
        </section>
      )}

      {registering && <PurchaseForm onClose={() => setRegistering(false)} />}
      {editingCredit && <CreditSheet month={month} current={data.credited} onClose={() => setEditingCredit(false)} />}
    </div>
  );
}

function Stat({ label, value, icon: Icon }: { label: string; value: string; icon?: LucideIcon }) {
  return (
    <div className="row between">
      <span className="muted with-icon">
        {Icon && <Icon size={16} aria-hidden="true" />}
        {label}
      </span>
      <span className="strong">{value}</span>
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
