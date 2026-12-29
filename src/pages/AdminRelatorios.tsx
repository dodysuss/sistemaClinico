import React from "react";
import { type AdminContextResponse } from "../lib/api";
import { navigate } from "../lib/router";
import { Painel } from "../components/relatorios/Painel";
import { RELATORIOS, RelatorioFiltrado } from "../components/relatorios/Filtrado";
import { RelatorioMes } from "../components/relatorios/RelatorioMes";
import "../styles/contas.css";
import "../styles/relatorios.css";

const GRUPOS: Array<[string, Array<[string, string]>]> = [
  ["Visão geral", [["", "Painel"], ["mes", "Resumo do mês"], ["comparar", "Comparar períodos"]]],
  ["Vendas", [["vendas", "Vendas"], ["clientes", "Quem mais compra"], ["orcamentos", "Orçamentos"], ["planos", "Planos vendidos"]]],
  ["Clientes e agenda", [["agenda", "Agenda"], ["retornos", "Quem precisa voltar"], ["relacionamento", "Relacionamento"]]],
  ["Dinheiro e estoque", [["demonstrativo", "Demonstrativo"], ["estoque", "Estoque"]]],
  ["Segurança", [["auditoria", "Quem mudou o quê"]]],
];

/** Painéis e relatórios da gestão. O endereço guarda qual está aberto. */
export const AdminRelatorios: React.FC<{ context: AdminContextResponse; aba?: string }> = ({ context, aba }) => {
  const atual = aba === "mes" || (aba && Object.hasOwn(RELATORIOS, aba)) ? aba : "";
  const ir = (id: string) => navigate(`/admin/relatorios${id ? `/${id}` : ""}`);
  return (
    <div className="rel-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Relatórios</h1>
          <p className="page-sub">Os números da clínica. Clique num número do painel para ver a lista que o forma.</p>
        </div>
      </div>
      <div className="rl-grade">
        <nav className="rl-menu" aria-label="Relatórios" data-ajuda="rel-menu">
          {GRUPOS.map(([g, l]) => (
            <div key={g}><span>{g}</span>{l.map(([id, n]) => <button key={id} type="button" className={id === atual ? "is-on" : ""} aria-current={id === atual ? "page" : undefined} onClick={() => ir(id)}>{n}</button>)}</div>
          ))}
        </nav>
        <label className="rl-menu-cel">Relatório
          <select className="select" value={atual} onChange={(e) => ir(e.target.value)}>
            {GRUPOS.map(([g, l]) => <optgroup key={g} label={g}>{l.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</optgroup>)}
          </select>
        </label>
        <div className="rel-page rl-conteudo">
          {atual === "" ? <Painel clinicId={context.clinic?.id} /> : atual === "mes" ? <RelatorioMes context={context} /> : <RelatorioFiltrado key={`${atual}${context.clinic?.id}`} id={atual} clinica={context.clinic?.name || "Clínica"} />}
        </div>
      </div>
    </div>
  );
};

export default AdminRelatorios;
