import React, { useEffect, useState } from "react";
import { api, formatCurrency, type FinancePeriodo as Dados } from "../lib/api";
import { somaDias } from "../lib/agenda";
import { diaBr } from "../lib/estetica";

type Modo = "dia" | "semana" | "mes";
const MODOS: Array<{ id: Modo; label: string }> = [
  { id: "dia", label: "Hoje" },
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mês" },
];
const hojeSp = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
function periodo(modo: Modo): { de: string; ate: string } {
  const h = hojeSp();
  if (modo === "dia") return { de: h, ate: h };
  if (modo === "semana") {
    const de = somaDias(h, -new Date(`${h}T12:00:00Z`).getUTCDay());
    return { de, ate: somaDias(de, 6) };
  }
  return { de: `${h.slice(0, 7)}-01`, ate: h };
}

const Ranking: React.FC<{ titulo: string; vazio: string; itens: Dados["servicos"]; unidade: [string, string] }> = ({ titulo, vazio, itens, unidade }) => {
  const maior = Math.max(1, ...itens.map((s) => s.cents));
  return (
    <>
      <h3>{titulo}</h3>
      {itens.length === 0 ? <p>{vazio}</p> : (
        <ol>
          {itens.map((s) => (
            <li key={s.id}>
              <span>{s.name} <small>{s.n} {s.n === 1 ? unidade[0] : unidade[1]}</small></span>
              <b className="mono">{formatCurrency(s.cents)}</b>
              <i aria-hidden="true"><em style={{ width: `${(s.cents / maior) * 100}%` }} /></i>
            </li>
          ))}
        </ol>
      )}
    </>
  );
};

/** Entrou, saiu e sobrou no dia, na semana ou no mês, com os serviços e os produtos que mais venderam. */
export const FinancePeriodo: React.FC<{ versao: unknown }> = ({ versao }) => {
  const [modo, setModo] = useState<Modo>("dia");
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.growth
      .financePeriodo(periodo(modo))
      .then((r) => {
        if (!vivo) return;
        setD(r);
        setErro(false);
      })
      .catch(() => vivo && setErro(true));
    return () => {
      vivo = false;
    };
  }, [modo, versao]);

  return (
    <section className="panel fpe" aria-label="Resumo por período" data-ajuda="fin-periodo">
      <header>
        <div>
          <h2>Resumo por período</h2>
          <p>{d ? (d.de === d.ate ? diaBr(d.de) : `${diaBr(d.de)} a ${diaBr(d.ate)}`) : "Carregando..."}</p>
        </div>
        <div className="cx-tipos" role="radiogroup" aria-label="Período">
          {MODOS.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={modo === m.id} className={modo === m.id ? "is-on" : ""} onClick={() => setModo(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </header>
      {erro && <p role="alert">Não foi possível carregar o período. Tente de novo.</p>}
      {d && !erro && (
        <div className="fpe-corpo">
          <dl>
            <div><dt>Faturamento bruto</dt><dd className="mono">{formatCurrency(d.receitaCents)}</dd></div>
            <div><dt>Despesas pagas</dt><dd className="mono">{formatCurrency(d.despesaCents)}</dd></div>
            {d.taxasCents > 0 && <div><dt>Taxas de cartão</dt><dd className="mono">{formatCurrency(d.taxasCents)}</dd></div>}
            <div><dt>Lucro líquido</dt><dd className={`mono ${d.resultadoCents < 0 ? "is-neg" : "is-pos"}`}>{formatCurrency(d.resultadoCents)}</dd></div>
          </dl>
          <div>
            <Ranking titulo="Serviços que mais venderam" vazio="Nenhum serviço recebido neste período." itens={d.servicos} unidade={["recebimento", "recebimentos"]} />
            {d.produtos.length > 0 && <Ranking titulo="Produtos que mais venderam" vazio="" itens={d.produtos} unidade={["vendido", "vendidos"]} />}
          </div>
        </div>
      )}
    </section>
  );
};
