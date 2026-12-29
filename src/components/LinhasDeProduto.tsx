import React from "react";
import { Plus, X } from "lucide-react";
import type { EstoqueProduto } from "../lib/api";

export type LinhaProduto = { produtoId: string; qty: string };

/** Lista de "produto + quantidade": itens de um kit ou materiais de um serviço. */
export const LinhasDeProduto: React.FC<{ titulo: string; dica?: string; linhas: LinhaProduto[]; opcoes: EstoqueProduto[]; inteiro?: boolean; onMudar: (l: LinhaProduto[]) => void }> = ({ titulo, dica, linhas, opcoes, inteiro, onMudar }) => {
  const mudar = (i: number, x: Partial<LinhaProduto>) => onMudar(linhas.map((l, n) => (n === i ? { ...l, ...x } : l)));
  return (
    <div className="lp" role="group" aria-label={titulo}>
      <span className="field-label">{titulo}</span>
      {linhas.map((l, i) => (
        <div key={i} className="lp-linha">
          <select className="input" aria-label={`Produto ${i + 1}`} value={l.produtoId} onChange={(e) => mudar(i, { produtoId: e.target.value })}>
            <option value="">Escolha o produto</option>
            {opcoes.filter((p) => p.id === l.produtoId || !linhas.some((x) => x.produtoId === p.id)).map((p) => <option key={p.id} value={p.id}>{[p.name, p.brand].filter(Boolean).join(" · ")}</option>)}
          </select>
          <label><input className="input mono" inputMode={inteiro ? "numeric" : "decimal"} aria-label={`Quantidade ${i + 1}`} value={l.qty} onChange={(e) => mudar(i, { qty: e.target.value.replace(inteiro ? /\D/g : /[^\d.,]/g, "").slice(0, 8) })} /> {opcoes.find((p) => p.id === l.produtoId)?.unit || "un"}</label>
          <button type="button" className="pulso-icon-btn" onClick={() => onMudar(linhas.filter((_, n) => n !== i))} aria-label={`Tirar o produto ${i + 1}`}><X size={16} /></button>
        </div>
      ))}
      {opcoes.length > linhas.length && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onMudar([...linhas, { produtoId: "", qty: "1" }])}><Plus size={14} /> Adicionar produto</button>}
      {dica && <span className="field-hint">{dica}</span>}
    </div>
  );
};
