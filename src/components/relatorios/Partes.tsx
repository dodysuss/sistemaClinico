import React, { useEffect, useMemo, useState } from "react";
import { CalendarPlus, FileDown, Loader2, MessageCircle, Printer, ShoppingBag } from "lucide-react";
import { api, formatCurrency, type Relatorio, type TabelaRel, type TipoValor, type ValorRel } from "../../lib/api";
import { diaBr, erroTexto, hojeSp, maisDias } from "../../lib/estetica";
import { baixarPlanilha, imprimirTabelas, reaisCsv, type Tabela } from "../../lib/exportar";
import { navigate } from "../../lib/router";
import { Paginacao, usePaginacao } from "../Paginacao";

const numero = (v: number, casas = 2) => v.toLocaleString("pt-BR", { maximumFractionDigits: casas });
export function mostrar(t: TipoValor, v: ValorRel): string {
  if (v === null || v === undefined) return t === "varia" ? "—" : "";
  if (t === "texto") return String(v);
  if (t === "data") return v ? diaBr(String(v)) : "";
  if (t === "reais") return formatCurrency(Number(v));
  if (t === "pct") return `${numero(Number(v), 1)}%`;
  if (t === "varia") return `${Number(v) > 0 ? "+" : ""}${numero(Number(v), 1)}%`;
  return numero(Number(v));
}
const DIREITA = new Set<TipoValor>(["reais", "numero", "pct", "varia"]);

/* ---------- Período ---------- */
export type Periodo = { de: string; ate: string };
const inicioMes = (d: string) => `${d.slice(0, 7)}-01`;
const fimMes = (d: string) => {
  const [a, m] = d.split("-").map(Number);
  return `${d.slice(0, 7)}-${new Date(Date.UTC(a, m, 0)).getUTCDate()}`;
};
const PRONTOS: Array<[string, string, (h: string) => Periodo]> = [
  ["ate_hoje", "Este mês até hoje", (h) => ({ de: inicioMes(h), ate: h })],
  ["mes", "Este mês inteiro", (h) => ({ de: inicioMes(h), ate: fimMes(h) })],
  ["passado", "Mês passado", (h) => { const u = maisDias(inicioMes(h), -1); return { de: inicioMes(u), ate: u }; }],
  ["hoje", "Hoje", (h) => ({ de: h, ate: h })],
  ["7", "Últimos 7 dias", (h) => ({ de: maisDias(h, -6), ate: h })],
  ["30", "Últimos 30 dias", (h) => ({ de: maisDias(h, -29), ate: h })],
  ["90", "Últimos 90 dias", (h) => ({ de: maisDias(h, -89), ate: h })],
  ["ano", "Este ano", (h) => ({ de: `${h.slice(0, 4)}-01-01`, ate: `${h.slice(0, 4)}-12-31` })],
];
export const periodoPronto = (id: string): Periodo => (PRONTOS.find((p) => p[0] === id) || PRONTOS[0])[2](hojeSp());

export const EscolherPeriodo: React.FC<{ valor: Periodo; onChange: (p: Periodo) => void; rotulo?: string }> = ({ valor, onChange, rotulo = "Período" }) => {
  const [livre, setLivre] = useState(false);
  const pronto = PRONTOS.find((p) => { const x = p[2](hojeSp()); return x.de === valor.de && x.ate === valor.ate; })?.[0];
  const datas = livre || !pronto;
  // O período só muda quando as duas datas fazem sentido.
  const mudar = (x: Partial<Periodo>) => {
    const n = { ...valor, ...x };
    if (n.de && n.ate) onChange(n.de <= n.ate ? n : x.de ? { de: n.de, ate: n.de } : { de: n.ate, ate: n.ate });
  };
  return (
    <>
      <label>
        {rotulo}
        <select className="select" value={datas ? "livre" : pronto} onChange={(e) => { setLivre(e.target.value === "livre"); if (e.target.value !== "livre") onChange(periodoPronto(e.target.value)); }}>
          {PRONTOS.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          <option value="livre">Escolher as datas</option>
        </select>
      </label>
      {datas && <label>De<input className="input" type="date" value={valor.de} onChange={(e) => mudar({ de: e.target.value })} /></label>}
      {datas && <label>Até<input className="input" type="date" value={valor.ate} onChange={(e) => mudar({ ate: e.target.value })} /></label>}
    </>
  );
};

/* ---------- Gráficos ---------- */
type Barra = { rotulo: string; valor: number; chave?: string };

/** Barras deitadas, para comparar nomes. O valor fica escrito ao lado. */
export const BarrasDeitadas: React.FC<{ itens: Barra[]; tipo: TipoValor; onAbrir?: (chave: string) => void; vazio?: string }> = ({ itens, tipo, onAbrir, vazio = "Nada neste período." }) => {
  const max = Math.max(1, ...itens.map((i) => i.valor));
  if (!itens.length) return <p className="rl-vazio">{vazio}</p>;
  return (
    <ul className="rl-deitadas">
      {itens.map((i, n) => {
        const dentro = (
          <>
            <span className="rl-dt"><span>{i.rotulo}</span><b className="mono">{mostrar(tipo, i.valor)}</b></span>
            <span className="rl-trilho" aria-hidden="true"><i style={{ width: `${(Math.max(0, i.valor) / max) * 100}%` }} /></span>
          </>
        );
        return <li key={`${i.rotulo}${n}`}>{onAbrir && i.chave ? <button type="button" onClick={() => onAbrir(i.chave as string)}>{dentro}</button> : <div>{dentro}</div>}</li>;
      })}
    </ul>
  );
};

const rotuloCurto = (r: string) => (/^\d{4}-\d{2}-\d{2}$/.test(r) ? `${r.slice(8, 10)}/${r.slice(5, 7)}` : r);

/** Barras em pé, para o tempo. Passar o mouse, tocar ou usar o teclado mostra o valor no alto. */
export const BarrasEmPe: React.FC<{ titulo: string; itens: Barra[]; tipo: TipoValor }> = ({ titulo, itens, tipo }) => {
  const [foco, setFoco] = useState<number | null>(null);
  const alto = Math.max(0, ...itens.map((i) => i.valor));
  const baixo = Math.min(0, ...itens.map((i) => i.valor));
  const faixa = alto - baixo || 1;
  const pulo = Math.ceil(itens.length / 10);
  const f = foco === null ? null : itens[foco];
  return (
    <figure className="rl-graf" onMouseLeave={() => setFoco(null)}>
      <figcaption><strong>{titulo}</strong><span aria-live="polite">{f ? <>{rotuloCurto(f.rotulo)}: <b className="mono">{mostrar(tipo, f.valor)}</b></> : itens.length ? <>Maior: <b className="mono">{mostrar(tipo, alto)}</b></> : ""}</span></figcaption>
      {!itens.length ? <p className="rl-vazio">Nada neste período.</p> : (
        <div className="rl-pe" style={{ gridTemplateColumns: `repeat(${itens.length}, minmax(0, 1fr))` }}>
          {itens.map((i, n) => (
            <button key={i.rotulo} type="button" className={foco === n ? "is-foco" : ""} aria-label={`${rotuloCurto(i.rotulo)}: ${mostrar(tipo, i.valor)}`} onMouseEnter={() => setFoco(n)} onFocus={() => setFoco(n)} onClick={() => setFoco(n)}>
              <span className="rl-area">
                <i className={i.valor < 0 ? "is-neg" : ""} style={{ height: `${(Math.abs(i.valor) / faixa) * 100}%`, bottom: `${((i.valor < 0 ? i.valor - baixo : -baixo) / faixa) * 100}%` }} />
                {baixo < 0 && <em style={{ bottom: `${(-baixo / faixa) * 100}%` }} />}
              </span>
              <small>{itens.length <= 10 || n % pulo === 0 ? rotuloCurto(i.rotulo) : ""}</small>
            </button>
          ))}
        </div>
      )}
    </figure>
  );
};

/* ---------- Tabela ---------- */
const ACAO: Record<string, [string, typeof Printer]> = { whatsapp: ["Chamar no WhatsApp", MessageCircle], agendar: ["Agendar", CalendarPlus], vender: ["Transformar em venda", ShoppingBag] };

export const TabelaRelatorio: React.FC<{ t: TabelaRel; onErro: (m: string) => void; semTitulo?: boolean }> = ({ t, onErro, semTitulo }) => {
  const pag = usePaginacao(t.linhas, t, 25);
  const temAcao = t.linhas.some((l) => l.acoes?.length);
  const agir = async (acao: string, l: TabelaRel["linhas"][number]) => {
    if (acao === "vender") return navigate(`/admin/caixa/orcamento-${l.orcamento}`);
    if (acao === "agendar") return navigate(`/admin/agenda/paciente-${l.paciente}`);
    try {
      const r = await api.whatsapp.startConversation({ patientId: l.paciente });
      navigate(`/admin/conversas?c=${encodeURIComponent(r.conversation.id)}`);
    } catch (e) {
      onErro(erroTexto(e, "Não foi possível abrir a conversa."));
    }
  };
  const nome = t.colunas.findIndex((c) => ["Paciente", "Cliente"].includes(c.n));
  return (
    <section className="rl-tab">
      {!semTitulo && t.titulo && <h2 className="rel-h2">{t.titulo}</h2>}
      <div className="data-table-wrap">
        <table className="data-table rl-tabela">
          <thead><tr>{t.colunas.map((c, i) => <th key={i} className={DIREITA.has(c.t) ? "is-right" : ""}>{c.n}</th>)}{temAcao && <th className="is-right">Fazer</th>}</tr></thead>
          <tbody>
            {pag.itens.map((l, n) => (
              <tr key={n} className={`${l.forte ? "is-forte" : ""}${l.nivel ? " is-sub" : ""}`}>
                {l.c.map((v, i) => {
                  const c = t.colunas[i];
                  const texto = mostrar(c.t, v);
                  return <td key={i} className={`${DIREITA.has(c.t) ? "is-right mono" : c.t === "data" ? "mono" : ""}${c.t === "reais" && Number(v) < 0 ? " is-neg" : ""}`}>{i === nome && l.paciente ? <button type="button" className="rl-link" onClick={() => navigate(`/admin/pacientes/${encodeURIComponent(l.paciente as string)}`)}>{texto}</button> : texto}</td>;
                })}
                {temAcao && (
                  <td className="is-right rl-acoes">
                    {(l.acoes || []).map((a) => { const [rot, Ic] = ACAO[a]; return <button key={a} type="button" className="pulso-icon-btn" title={rot} aria-label={rot} onClick={() => void agir(a, l)}><Ic size={16} /></button>; })}
                  </td>
                )}
              </tr>
            ))}
            {!t.linhas.length && <tr><td colSpan={t.colunas.length + (temAcao ? 1 : 0)} className="rel-empty">{t.vazio}</td></tr>}
          </tbody>
          {t.total && <tfoot><tr>{t.total.map((v, i) => <td key={i} className={DIREITA.has(t.colunas[i].t) ? "is-right mono" : ""}>{i === 0 ? v : v === null ? "" : mostrar(t.colunas[i].t, v)}</td>)}{temAcao && <td />}</tr></tfoot>}
        </table>
      </div>
      {t.linhas.length > 25 && <Paginacao pagina={pag.pagina} paginas={pag.paginas} total={pag.total} porPagina={pag.porPagina} onPagina={pag.setPagina} onPorPagina={pag.setPorPagina} rotulo="linhas" />}
      {t.nota && <p className="rel-dica">{t.nota}</p>}
    </section>
  );
};

/* ---------- Relatório inteiro ---------- */
const paraExportar = (t: TabelaRel, csv: boolean): Tabela => {
  const f = (tipo: TipoValor, v: ValorRel): string => (csv && v !== null && tipo === "reais" ? reaisCsv(Number(v)) : csv && v !== null && (tipo === "numero" || tipo === "pct" || tipo === "varia") ? String(v).replace(".", ",") : mostrar(tipo, v));
  return {
    titulo: t.titulo,
    colunas: t.colunas.map((c) => (csv && c.t === "reais" ? `${c.n} (R$)` : csv && (c.t === "pct" || c.t === "varia") ? `${c.n} (%)` : c.n)),
    linhas: t.linhas.map((l) => l.c.map((v, i) => `${i === 0 && l.nivel ? "   " : ""}${f(t.colunas[i].t, v)}`)),
    n: t.colunas.flatMap((c, i) => (DIREITA.has(c.t) ? [i] : [])),
    total: t.total?.map((v, i) => (i === 0 ? String(v) : v === null ? "" : f(t.colunas[i].t, v))),
  };
};
const cartoesTabela = (r: Relatorio): TabelaRel[] => (r.cartoes.length ? [{ id: "resumo", titulo: "Resumo", colunas: [{ n: "", t: "texto" }, { n: "Valor", t: "texto" }], linhas: r.cartoes.map((c) => ({ c: [c.rotulo, mostrar(c.tipo, c.valor)] })), vazio: "" }] : []);

export const BotoesExportar: React.FC<{ r: Relatorio | null; titulo: string; sub: string; arquivo: string; clinica: string; onErro: (m: string) => void }> = ({ r, titulo, sub, arquivo, clinica, onErro }) => {
  const tudo = (csv: boolean) => [...cartoesTabela(r as Relatorio), ...(r as Relatorio).tabelas].map((t) => paraExportar(t, csv));
  return (
    <div className="page-actions">
      <button type="button" className="btn btn-secondary" disabled={!r} onClick={() => baixarPlanilha(arquivo, tudo(true))}><FileDown size={15} /> Planilha</button>
      <button type="button" className="btn btn-secondary" disabled={!r} onClick={() => !imprimirTabelas({ titulo, sub, clinica, tabelas: tudo(false), pacientes: (r as Relatorio).tabelas.some((t) => t.linhas.some((l) => l.paciente)) }) && onErro("O navegador bloqueou a janela de impressão. Libere as janelas deste endereço e clique de novo.")}><Printer size={15} /> Imprimir</button>
    </div>
  );
};

/** Busca um relatório e guarda o último que valeu: resposta velha não passa por cima da nova. */
export function useRelatorio(nome: string, query: Record<string, string>) {
  const [r, setR] = useState<Relatorio | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [err, setErr] = useState("");
  const chave = JSON.stringify(query);
  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErr("");
    api.relatorios.ver(nome, JSON.parse(chave)).then((x) => vivo && setR(x), (e) => { if (vivo) { setR(null); setErr(erroTexto(e, "Não foi possível carregar o relatório.")); } }).finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
  }, [nome, chave]);
  return { r, carregando, err, setErr };
}

export const CorpoRelatorio: React.FC<{ r: Relatorio; onErro: (m: string) => void }> = ({ r, onErro }) => {
  const g = r.grafico;
  const itens = useMemo(() => g?.itens || [], [g]);
  const [aba, setAba] = useState("");
  const atual = r.tabelas.find((t) => t.id === aba) || r.tabelas[0];
  return (
    <>
      {r.cartoes.length > 0 && (
        <dl className="rl-cartoes">
          {r.cartoes.map((c) => <div key={c.id}><dt>{c.rotulo}</dt><dd className={`mono${c.tipo === "reais" && c.valor < 0 ? " is-neg" : ""}`}>{mostrar(c.tipo, c.valor)}</dd>{c.sub && <small>{c.sub}</small>}</div>)}
        </dl>
      )}
      {g && itens.length > 1 && <div className="panel rl-painel">{g.deitado ? <><h2 className="rel-h2">{g.titulo}</h2><BarrasDeitadas itens={itens} tipo={g.tipo} /></> : <BarrasEmPe titulo={g.titulo} itens={itens} tipo={g.tipo} />}</div>}
      {r.tabelas.length > 1 && (
        <div className="rl-abas" role="tablist" aria-label="Tabelas do relatório">
          {r.tabelas.map((t) => <button key={t.id} type="button" role="tab" aria-selected={t === atual} className={t === atual ? "is-on" : ""} onClick={() => setAba(t.id)}>{t.titulo}</button>)}
        </div>
      )}
      {atual && <TabelaRelatorio key={atual.id} t={atual} onErro={onErro} semTitulo={r.tabelas.length > 1} />}
      {r.nota && <p className="rel-dica">{r.nota}</p>}
    </>
  );
};

export const Carregando: React.FC = () => <p className="wa-wait"><Loader2 size={16} className="wa-spin" /> Carregando…</p>;
