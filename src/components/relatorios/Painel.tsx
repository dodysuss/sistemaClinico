import React, { useCallback, useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Loader2 } from "lucide-react";
import { api, formatCurrency, type ItemPainel, type NumerosPainel, type PainelGestao, type TipoValor } from "../../lib/api";
import { diaBr, erroTexto, hojeSp } from "../../lib/estetica";
import { Janela } from "../Janela";
import { BarrasDeitadas, Carregando, EscolherPeriodo, mostrar, periodoPronto, TabelaRelatorio, useRelatorio, type Periodo } from "./Partes";

const ABAS = [["geral", "Geral"], ["vendas", "Agenda e vendas"], ["financeiro", "Financeiro"]] as const;
type Aba = (typeof ABAS)[number][0];
type Numero = [chave: keyof NumerosPainel, rotulo: string, tipo: TipoValor, lista: string, menosEhMelhor?: boolean];
const NUMEROS: Record<Aba, Numero[]> = {
  geral: [["agendados", "Agendamentos", "numero", "agendados"], ["novos", "Clientes novos", "numero", "novos"], ["vendido", "Vendido", "reais", "vendas"], ["recebido", "Recebido", "reais", "recebido"], ["despesas", "Despesas pagas", "reais", "despesas", true], ["resultado", "Resultado", "reais", ""]],
  vendas: [["agendados", "Agendamentos", "numero", "agendados"], ["atendidos", "Atendidos", "numero", "atendidos"], ["faltas", "Faltas", "numero", "faltas", true], ["cancelados", "Cancelados", "numero", "cancelados", true], ["vendas", "Vendas", "numero", "vendas"], ["vendido", "Vendido", "reais", "vendas"], ["ticket", "Ticket médio", "reais", "vendas"]],
  financeiro: [["recebido", "Recebido", "reais", "recebido"], ["despesas", "Despesas pagas", "reais", "despesas", true], ["taxas", "Taxas de cartão", "reais", "", true], ["resultado", "Resultado", "reais", ""]],
};

const Mudou: React.FC<{ agora: number; antes: number; rotulo: string; menos?: boolean }> = ({ agora, antes, rotulo, menos }) => {
  if (!antes) return <small>{agora ? `Nada no ${rotulo}` : ""}</small>;
  const v = Math.round(((agora - antes) / Math.abs(antes)) * 100);
  const Ic = v >= 0 ? ArrowUpRight : ArrowDownRight;
  return <small><em className={v === 0 ? "" : v > 0 !== Boolean(menos) ? "is-bom" : "is-ruim"}><Ic size={12} aria-hidden="true" />{v > 0 ? "+" : ""}{v.toLocaleString("pt-BR")}%</em> sobre o {rotulo}</small>;
};

/** A lista que forma o número clicado. */
const ListaDoNumero: React.FC<{ titulo: string; qual: string; periodo: Periodo; onClose: () => void }> = ({ titulo, qual, periodo, onClose }) => {
  const { r, carregando, err, setErr } = useRelatorio("painel/lista", { ...periodo, qual });
  return (
    <Janela titulo={titulo} sub={periodo.de === periodo.ate ? diaBr(periodo.de) : `${diaBr(periodo.de)} a ${diaBr(periodo.ate)}`} larga onClose={onClose}>
      <div className="at-modal-body rl-lista">
        {err && <div className="auth-error" role="alert">{err}</div>}
        {carregando ? <Carregando /> : r?.tabelas.map((t) => <TabelaRelatorio key={t.id + t.titulo} t={t} onErro={setErr} semTitulo={r.tabelas.length === 1} />)}
      </div>
    </Janela>
  );
};

const METRICAS = [["agendados", "Agendamentos", "numero"], ["vendido", "Vendido", "reais"], ["recebido", "Recebido", "reais"]] as const;
const curto = (t: TipoValor, v: number) => (t !== "reais" ? String(v) : v >= 100000 ? `${(v / 100000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : Math.round(v / 100).toLocaleString("pt-BR"));

/** Mês em quadradinhos: quanto mais forte a cor, maior o dia. O número vai escrito. */
const Calendario: React.FC<{ dias: PainelGestao["dias"]; onDia: (d: string) => void }> = ({ dias, onDia }) => {
  const [m, setM] = useState(0);
  const [campo, rotulo, tipo] = METRICAS[m];
  const max = Math.max(1, ...dias.map((d) => d[campo]));
  const vazios = dias.length ? new Date(`${dias[0].dia}T12:00:00Z`).getUTCDay() : 0;
  const hoje = hojeSp();
  return (
    <section className="panel rl-painel">
      <div className="rl-topo">
        <h2 className="rel-h2">Dia a dia</h2>
        <div className="rl-abas is-pequena" role="group" aria-label="O que mostrar no calendário">{METRICAS.map((x, i) => <button key={x[0]} type="button" aria-pressed={i === m} className={i === m ? "is-on" : ""} onClick={() => setM(i)}>{x[1]}</button>)}</div>
      </div>
      <div className="rl-cal">
        {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => <span key={d} className="rl-cal-s">{d}</span>)}
        {Array.from({ length: vazios }, (_, i) => <span key={`v${i}`} />)}
        {dias.map((d) => {
          const v = d[campo];
          return (
            <button key={d.dia} type="button" className={d.dia === hoje ? "is-hoje" : ""} style={{ ["--f" as string]: v > 0 ? `${Math.round(12 + (v / max) * 48)}%` : "0%" }} onClick={() => onDia(d.dia)} aria-label={`${diaBr(d.dia)}: ${rotulo} ${mostrar(tipo, v)}. Ver o dia`} title={`${diaBr(d.dia)} · ${rotulo}: ${mostrar(tipo, v)}`}>
              <small>{Number(d.dia.slice(8))}</small><b>{v > 0 ? curto(tipo, v) : ""}</b>
            </button>
          );
        })}
      </div>
      <p className="rel-dica">Toque num dia para ver o que aconteceu nele.{tipo === "reais" ? " Valores em reais, arredondados." : ""}</p>
    </section>
  );
};

/** Receitas e despesas dos últimos 6 meses, lado a lado. */
const SeisMeses: React.FC<{ meses: PainelGestao["meses"] }> = ({ meses }) => {
  const [foco, setFoco] = useState(meses.length - 1);
  const max = Math.max(1, ...meses.flatMap((m) => [m.receitas, m.despesas]));
  const f = meses[foco];
  return (
    <section className="panel rl-painel">
      <div className="rl-topo">
        <h2 className="rel-h2">Últimos 6 meses</h2>
        <span className="rl-legenda"><i className="s1" /> Receitas <i className="s2" /> Despesas e taxas</span>
      </div>
      <div className="rl-seis">
        {meses.map((m, n) => (
          <button key={m.mes} type="button" className={n === foco ? "is-foco" : ""} onMouseEnter={() => setFoco(n)} onFocus={() => setFoco(n)} onClick={() => setFoco(n)} aria-label={`${m.rotulo}: receitas ${formatCurrency(m.receitas)}, despesas ${formatCurrency(m.despesas)}`}>
            <span><i className="s1" style={{ height: `${(m.receitas / max) * 100}%` }} /><i className="s2" style={{ height: `${(m.despesas / max) * 100}%` }} /></span>
            <small>{m.rotulo}</small>
          </button>
        ))}
      </div>
      <dl className="rl-linha" aria-live="polite">
        <div><dt>{f.rotulo}</dt><dd>Receitas <b className="mono">{formatCurrency(f.receitas)}</b></dd></div>
        <div><dt aria-hidden="true">&nbsp;</dt><dd>Despesas <b className="mono">{formatCurrency(f.despesas)}</b></dd></div>
        <div><dt aria-hidden="true">&nbsp;</dt><dd>Sobrou <b className="mono">{formatCurrency(f.receitas - f.despesas)}</b></dd></div>
      </dl>
    </section>
  );
};

const Ranking: React.FC<{ titulo: string; itens: ItemPainel[]; campo?: "n" | "valor"; trocar?: boolean; onAbrir: (chave: string, nome: string) => void; vazio?: string }> = ({ titulo, itens, campo = "valor", trocar, onAbrir, vazio }) => {
  const [c, setC] = useState(campo);
  const [todos, setTodos] = useState(false);
  const ord = [...itens].sort((a, b) => b[c] - a[c]);
  const vis = todos ? ord : ord.slice(0, 7);
  return (
    <section className="panel rl-painel">
      <div className="rl-topo">
        <h2 className="rel-h2">{titulo}</h2>
        {trocar && <div className="rl-abas is-pequena" role="group" aria-label={`${titulo}: medir por`}>{([["valor", "Valor"], ["n", "Quantidade"]] as const).map(([k, r]) => <button key={k} type="button" aria-pressed={c === k} className={c === k ? "is-on" : ""} onClick={() => setC(k)}>{r}</button>)}</div>}
      </div>
      <BarrasDeitadas tipo={c === "n" ? "numero" : "reais"} vazio={vazio} itens={vis.map((i) => ({ rotulo: i.nome, valor: i[c], chave: i.chave }))} onAbrir={(k) => onAbrir(k, itens.find((i) => i.chave === k)?.nome || titulo)} />
      {ord.length > 7 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTodos((v) => !v)}>{todos ? "Mostrar menos" : `Ver os ${ord.length}`}</button>}
    </section>
  );
};

export const Painel: React.FC<{ clinicId?: string }> = ({ clinicId }) => {
  const [aba, setAba] = useState<Aba>("geral");
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoPronto("ate_hoje"));
  const [p, setP] = useState<PainelGestao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [err, setErr] = useState("");
  const [lista, setLista] = useState<{ titulo: string; qual: string; periodo?: Periodo } | null>(null);
  const fechar = useCallback(() => setLista(null), []);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErr("");
    api.relatorios.painel(periodo).then((r) => vivo && setP(r), (e) => vivo && setErr(erroTexto(e, "Não foi possível carregar o painel."))).finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
  }, [periodo, clinicId]);

  const abrir = (tipo: string) => (chave: string, nome: string) => setLista({ titulo: nome, qual: `${tipo}:${chave}` });
  const faixa = (x: Periodo) => `${diaBr(x.de)} a ${diaBr(x.ate)}`;
  return (
    <>
      <div className="fin-abas rl-tres" role="tablist" aria-label="Painéis" data-ajuda="rel-abas">
        {ABAS.map(([id, r]) => <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? "is-on" : ""} onClick={() => setAba(id)}>{r}</button>)}
      </div>
      <div className="la-filtros rl-filtros"><EscolherPeriodo valor={periodo} onChange={setPeriodo} /></div>
      {p && <p className="rl-vs">Comparado com {faixa(p.periodoAntes)} e com o ano anterior.{carregando && <Loader2 size={14} className="wa-spin" aria-label="Carregando" />}</p>}
      {err && <p className="rel-alert" role="alert">{err}</p>}
      {!p ? !err && <Carregando /> : (
        <>
          <div className="rl-nums">
            {NUMEROS[aba].map(([k, r, t, l, menos]) => {
              const dentro = <><span>{r}</span><strong className={`mono${p.atual[k] < 0 ? " is-neg" : ""}`}>{mostrar(t, p.atual[k])}</strong><Mudou agora={p.atual[k]} antes={p.antes[k]} rotulo="período anterior" menos={menos} /><Mudou agora={p.atual[k]} antes={p.ano[k]} rotulo="ano anterior" menos={menos} />{k === "resultado" && <small>Recebido − taxas − despesas, antes do repasse</small>}</>;
              return l ? <button key={k} type="button" onClick={() => setLista({ titulo: r, qual: l })}>{dentro}</button> : <div key={k}>{dentro}</div>;
            })}
            {aba === "financeiro" && ([["receber", "A receber no período", p.aberto.receber, false], ["pagar", "A pagar no período", p.aberto.pagar, false], ["receberVencido", "Recebimentos atrasados", p.aberto.receberVencido, true], ["pagarVencido", "Contas atrasadas", p.aberto.pagarVencido, true]] as const).map(([k, r, v, atraso]) => (
              <button key={k} type="button" onClick={() => setLista({ titulo: r, qual: k })}><span>{r}</span><strong className={`mono${atraso && v ? " is-neg" : ""}`}>{formatCurrency(v)}</strong><small>{atraso ? "Até hoje, de qualquer período" : "Pelo vencimento, ainda em aberto"}</small></button>
            ))}
          </div>
          {aba === "geral" && (
            <>
              {p.dias.length > 0 && p.dias.length <= 62 && <Calendario dias={p.dias} onDia={(d) => setLista({ titulo: "O que aconteceu no dia", qual: "dia", periodo: { de: d, ate: d } })} />}
              <div className="rl-dois">
                <Ranking titulo="Serviços mais agendados" itens={p.servicos} campo="n" onAbrir={abrir("servico")} />
                <Ranking titulo="Mais vendidos" itens={p.itens} trocar onAbrir={abrir("item")} />
              </div>
            </>
          )}
          {aba === "vendas" && (
            <>
              <div className="rl-dois">
                <Ranking titulo="Serviços mais agendados" itens={p.servicos} campo="n" onAbrir={abrir("servico")} />
                <Ranking titulo="Agendamentos por profissional" itens={p.profissionais} campo="n" onAbrir={abrir("profissional")} />
              </div>
              <Ranking titulo="Vendas por item" itens={p.itens} trocar onAbrir={abrir("item")} />
            </>
          )}
          {aba === "financeiro" && (
            <>
              <SeisMeses meses={p.meses} />
              <div className="rl-dois">
                <Ranking titulo="Despesas por categoria" itens={p.despesas} onAbrir={abrir("categoria")} vazio="Nenhuma despesa paga." />
                <Ranking titulo="Recebido por forma" itens={p.formas} onAbrir={abrir("forma")} vazio="Nada recebido." />
              </div>
            </>
          )}
          <p className="rel-dica">Agendamento conta pelo dia marcado, sem faltas e cancelados. Venda conta pelo dia em que foi feita e recebido, pelo dia em que o dinheiro entrou. Transferência entre contas não entra.</p>
        </>
      )}
      {lista && <ListaDoNumero titulo={lista.titulo} qual={lista.qual} periodo={lista.periodo || periodo} onClose={fechar} />}
    </>
  );
};
