import React from "react";
import { PackagePlus, Plus, X } from "lucide-react";
import { formatCurrency, type EstoqueProduto, type MaterialDoServico, type PontoUnidade } from "../lib/api";

/** `custo` nulo = ninguém mexeu: vale o preço da última compra. `nome` presente = material novo, ainda fora do estoque. */
export type LinhaMaterial = { produtoId: string; nome?: string; unidade: PontoUnidade; qty: string; custo: string | null };

const num = (v: string) => {
  const n = Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v);
  return Number.isFinite(n) ? n : 0;
};
const reais = (centavos: number) => (centavos ? (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false }) : "");
const limpar = (v: string, n: number) => v.replace(/[^\d.,]/g, "").slice(0, n);

export const linhasDe = (lista: MaterialDoServico[]): LinhaMaterial[] =>
  lista.map((m) => ({ produtoId: m.produtoId, unidade: "un", qty: String(m.qty).replace(".", ","), custo: m.custoCents === undefined ? null : reais(m.custoCents) }));

const custoTexto = (l: LinhaMaterial, produtos: EstoqueProduto[]) => l.custo ?? reais(produtos.find((p) => p.id === l.produtoId)?.custoUn || 0);
const totalDaLinha = (l: LinhaMaterial, produtos: EstoqueProduto[]) => num(custoTexto(l, produtos)) * 100 * num(l.qty);
export const somaDosMateriais = (linhas: LinhaMaterial[], produtos: EstoqueProduto[]) => Math.round(linhas.reduce((n, l) => n + totalDaLinha(l, produtos), 0));

/** O que vai para o servidor. Linha ainda sem material escolhido não conta. */
export const materiaisParaSalvar = (linhas: LinhaMaterial[], produtos: EstoqueProduto[]) =>
  linhas.filter((l) => l.produtoId || l.nome?.trim()).map((l) => {
    const custo = custoTexto(l, produtos).trim();
    return { ...(l.nome === undefined ? { produtoId: l.produtoId } : { novo: { nome: l.nome.trim(), unidade: l.unidade } }), qty: l.qty, custoCents: custo ? num(custo) * 100 : null };
  });

export const MateriaisDoServico: React.FC<{ linhas: LinhaMaterial[]; produtos: EstoqueProduto[]; onMudar: (l: LinhaMaterial[]) => void }> = ({ linhas, produtos, onMudar }) => {
  const mudar = (i: number, x: Partial<LinhaMaterial>) => onMudar(linhas.map((l, n) => (n === i ? { ...l, ...x } : l)));
  const opcoes = produtos.filter((p) => p.active || linhas.some((l) => l.produtoId === p.id));
  const livres = opcoes.filter((p) => !linhas.some((l) => l.produtoId === p.id));
  return (
    <div className="lp" role="group" aria-label="Materiais usados em cada atendimento">
      {linhas.map((l, i) => {
        const p = produtos.find((x) => x.id === l.produtoId);
        const un = l.nome === undefined ? p?.unit || "un" : l.unidade;
        return (
          <div key={i} className="mt-linha">
            <label className="mt-nome">
              <span>{l.nome === undefined ? "Material" : "Material novo"}</span>
              {l.nome === undefined ? (
                <select className="input" value={l.produtoId} onChange={(e) => mudar(i, { produtoId: e.target.value, custo: null })}>
                  <option value="">Escolha o material</option>
                  {opcoes.filter((x) => x.id === l.produtoId || livres.includes(x)).map((x) => <option key={x.id} value={x.id}>{[x.name, x.brand].filter(Boolean).join(" · ")}</option>)}
                </select>
              ) : (
                <input className="input" maxLength={100} placeholder="Ex.: Luva descartável" value={l.nome} onChange={(e) => mudar(i, { nome: e.target.value })} />
              )}
            </label>
            {l.nome !== undefined && (
              <label>
                <span>Unidade</span>
                <select className="input" value={l.unidade} onChange={(e) => mudar(i, { unidade: e.target.value as PontoUnidade })}>
                  {(["un", "mL", "mg", "U"] as const).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>
            )}
            <label><span>Quantidade ({un})</span><input className="input mono" inputMode="decimal" value={l.qty} onChange={(e) => mudar(i, { qty: limpar(e.target.value, 8) })} /></label>
            <label><span>Custo por {un} (R$)</span><input className="input mono" inputMode="decimal" placeholder="0,00" value={custoTexto(l, produtos)} onChange={(e) => mudar(i, { custo: limpar(e.target.value, 12) })} /></label>
            <span className="mt-total"><span>Total</span><strong>{formatCurrency(Math.round(totalDaLinha(l, produtos)))}</strong></span>
            <button type="button" className="pulso-icon-btn" onClick={() => onMudar(linhas.filter((_, n) => n !== i))} aria-label={`Tirar o material ${i + 1}`} title="Tirar"><X size={16} /></button>
          </div>
        );
      })}
      <div className="mt-botoes">
        {livres.length > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onMudar([...linhas, { produtoId: "", unidade: "un", qty: "1", custo: null }])}><Plus size={14} /> Adicionar material</button>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onMudar([...linhas, { produtoId: "", nome: "", unidade: "un", qty: "1", custo: "" }])}><PackagePlus size={14} /> Material novo</button>
      </div>
      <span className="field-hint">Ao concluir o atendimento, o material sai do estoque sozinho. Injetável só entra no custo: a baixa dele é pelo mapa do paciente. Material novo também é cadastrado no Estoque.</span>
    </div>
  );
};
