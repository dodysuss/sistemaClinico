import React from "react";
import { Plus, X } from "lucide-react";
import { formatCurrency, type PagamentoInput } from "../lib/api";
import { deCentavos, paraCentavos } from "../lib/estetica";
import { FORMAS_PAGAMENTO } from "../lib/pagamento";

export type LinhaPagamento = { method: string; valor: string; parcelas: number };
export const PAGAMENTO_INICIAL: LinhaPagamento[] = [{ method: "dinheiro", valor: "", parcelas: 1 }];

/** Quanto vai em cada forma. Pagando tudo, a última leva o que falta; em aberto, cada uma tem o seu valor. */
export const valoresPagos = (pagos: LinhaPagamento[], total: number, livre: boolean) => {
  const digitados = pagos.map((p) => paraCentavos(p.valor));
  return livre ? digitados : [...digitados.slice(0, -1), total - digitados.slice(0, -1).reduce((n, v) => n + v, 0)];
};
export const paraEnviar = (pagos: LinhaPagamento[], valores: number[], pagoEm: string, hoje: string): PagamentoInput[] =>
  pagos.map((p, i) => ({ method: p.method, amountCents: valores[i], parcelas: p.method === "cartao_credito" ? p.parcelas : 1, pagoEm: pagoEm && pagoEm !== hoje ? pagoEm : undefined })).filter((p) => p.amountCents > 0);

/** Formas de pagamento da venda, com parcelas no crédito e divisão em mais de uma. */
export const Pagamentos: React.FC<{ pagos: LinhaPagamento[]; onChange: (p: LinhaPagamento[]) => void; total: number; livre: boolean }> = ({ pagos, onChange, total, livre }) => {
  const valores = valoresPagos(pagos, total, livre);
  const mudar = (i: number, x: Partial<LinhaPagamento>) => onChange(pagos.map((p, n) => (n === i ? { ...p, ...x } : p)));
  const dividir = () => {
    const u = pagos[pagos.length - 1];
    onChange([...pagos.slice(0, -1), livre ? u : { ...u, valor: deCentavos(Math.floor(Math.max(0, valores[pagos.length - 1]) / 2)) }, { method: "pix", valor: "", parcelas: 1 }]);
  };
  return (
    <>
      {pagos.map((p, i) => {
        const n = pagos.length > 1 ? ` ${i + 1}` : "";
        return (
          <div key={i} className={`vd-pago${p.method === "cartao_credito" ? " tem-parcela" : ""}`}>
            <select className="select" aria-label={`Forma de pagamento${n}`} value={p.method} onChange={(e) => mudar(i, { method: e.target.value, parcelas: 1 })}>
              {FORMAS_PAGAMENTO.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
            {p.method === "cartao_credito" && (
              <select className="select" aria-label={`Parcelas${n}`} value={p.parcelas} onChange={(e) => mudar(i, { parcelas: Number(e.target.value) })}>
                {Array.from({ length: 12 }, (_, k) => k + 1).map((k) => <option key={k} value={k}>{k === 1 ? "À vista" : `${k}x`}</option>)}
              </select>
            )}
            {livre || i < pagos.length - 1
              ? <input className="input mono" inputMode="decimal" placeholder="0,00" aria-label={`Valor pago${n} (R$)`} value={p.valor} onChange={(e) => mudar(i, { valor: e.target.value })} />
              : <strong className="mono">{formatCurrency(Math.max(0, valores[i]))}</strong>}
            {pagos.length > 1 && <button type="button" className="pulso-icon-btn" onClick={() => onChange(pagos.filter((_, k) => k !== i))} aria-label={`Tirar a forma ${i + 1}`}><X size={15} /></button>}
          </div>
        );
      })}
      {pagos.length < 3 && <button type="button" className="btn btn-ghost btn-sm vd-dividir" onClick={dividir}><Plus size={14} /> Dividir em outra forma</button>}
    </>
  );
};
