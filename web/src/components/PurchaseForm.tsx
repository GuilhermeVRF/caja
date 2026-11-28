import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, type PurchaseItemInput } from "../api";
import { brl, isoDate } from "../format";
import { PlusIcon, TrashIcon } from "./icons";
import { ErrorBox, Sheet, useToast } from "./ui";

interface ItemRow {
  item_id: string | null;
  description: string;
  quantity: string;
  unit: "kg" | "L" | "un";
  total_price: string;
}

export interface PurchasePrefill {
  item_id: string;
  description: string;
  quantity: number;
  unit: "kg" | "L" | "un";
  estimated_price: number;
}

const toNumber = (text: string) => Number(text.replace(",", "."));

export function PurchaseForm({ prefill = [], onClose }: { prefill?: PurchasePrefill[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [day, setDay] = useState(isoDate(new Date()));
  const [store, setStore] = useState("Supermercados BH");
  const [total, setTotal] = useState("");
  const [paidWithVa, setPaidWithVa] = useState(true);
  const [rows, setRows] = useState<ItemRow[]>(
    prefill.map((item) => ({
      item_id: item.item_id,
      description: item.description,
      quantity: String(Number(item.quantity.toFixed(3))),
      unit: item.unit,
      total_price: item.estimated_price.toFixed(2),
    })),
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const itemsTotal = rows.reduce((sum, row) => sum + (toNumber(row.total_price) || 0), 0);

  const updateRow = (index: number, patch: Partial<ItemRow>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const items: PurchaseItemInput[] = rows
        .filter((row) => row.description.trim() && toNumber(row.total_price) > 0)
        .map((row) => ({
          item_id: row.item_id,
          description: row.description.trim(),
          quantity: toNumber(row.quantity) || null,
          unit: toNumber(row.quantity) ? row.unit : null,
          total_price: toNumber(row.total_price),
        }));
      const result = await api.createPurchase({
        day,
        store: store.trim() || null,
        total: toNumber(total) || itemsTotal,
        paid_with_va: paidWithVa,
        notes: null,
        items,
      });
      queryClient.invalidateQueries();
      toast(result.alerts[0] ?? "Compra registrada!");
      onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Registrar compra" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="form-grid two">
          <div className="field">
            <label htmlFor="purchase-day">Data</label>
            <input id="purchase-day" className="input" type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="purchase-store">Loja</label>
            <input id="purchase-store" className="input" value={store} onChange={(e) => setStore(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="purchase-total">Total pago (R$)</label>
            <input
              id="purchase-total"
              className="input"
              inputMode="decimal"
              placeholder={itemsTotal ? itemsTotal.toFixed(2) : "0,00"}
              required={!itemsTotal}
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Forma de pagamento</label>
            <div className="choice-group">
              <button type="button" className="choice" aria-pressed={paidWithVa} onClick={() => setPaidWithVa(true)}>
                VA
              </button>
              <button type="button" className="choice" aria-pressed={!paidWithVa} onClick={() => setPaidWithVa(false)}>
                Outro
              </button>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="row between">
            <h3>Itens (opcional)</h3>
            {rows.length > 0 && <span className="muted small">Soma: {brl(itemsTotal)}</span>}
          </div>
          <p className="muted small">Itens com quantidade atualizam seus preços de referência, deixando o custo do cardápio mais fiel.</p>
          {rows.map((row, index) => (
            <div key={index} className="card stack" style={{ padding: 12 }}>
              <div className="row">
                <input
                  className="input"
                  aria-label="Descrição"
                  placeholder="Descrição"
                  value={row.description}
                  onChange={(e) => updateRow(index, { description: e.target.value })}
                />
                <button type="button" className="icon-btn" aria-label="Remover item" onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
                  <TrashIcon width={18} height={18} />
                </button>
              </div>
              <div className="row">
                <input className="input" aria-label="Quantidade" inputMode="decimal" placeholder="Qtd" value={row.quantity} onChange={(e) => updateRow(index, { quantity: e.target.value })} />
                <select className="select" aria-label="Unidade" value={row.unit} onChange={(e) => updateRow(index, { unit: e.target.value as ItemRow["unit"] })} style={{ width: 90 }}>
                  <option value="kg">kg</option>
                  <option value="L">L</option>
                  <option value="un">un</option>
                </select>
                <input className="input" aria-label="Preço pago" inputMode="decimal" placeholder="R$" value={row.total_price} onChange={(e) => updateRow(index, { total_price: e.target.value })} />
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setRows((current) => [...current, { item_id: null, description: "", quantity: "", unit: "un", total_price: "" }])}
          >
            <PlusIcon width={16} height={16} /> Adicionar item
          </button>
        </div>

        <ErrorBox error={error} />
        <button className="btn block" disabled={busy}>
          {busy ? "Salvando…" : "Registrar compra"}
        </button>
      </form>
    </Sheet>
  );
}
