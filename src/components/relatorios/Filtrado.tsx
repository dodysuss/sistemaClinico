import React, { useEffect, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { api, type ItemLista } from "../../lib/api";
import { diaBr, hojeSp, maisDias } from "../../lib/estetica";
import { FORMAS_PAGAMENTO } from "../../lib/pagamento";
import { BotoesExportar, Carregando, CorpoRelatorio, EscolherPeriodo, periodoPronto, useRelatorio, type Periodo } from "./Partes";

type Opcoes = Array<[string, string]>;
type Filtro = { id: string; rotulo: string; todos?: string; opcoes: Opcoes | "profissionais" | "servicos" | "categorias" | "marcas" };
export type TipoRelatorio = { titulo: string; sub: string; periodo?: string; mes?: boolean; dois?: boolean; busca?: string; filtros?: Filtro[]; inicial?: Record<string, string> };

const SIT_AGENDA: Opcoes = [["scheduled", "Agendado"], ["confirmed", "Confirmado"], ["waiting", "Na recepção"], ["in_progress", "Em atendimento"], ["completed", "Atendido"], ["no_show", "Faltou"], ["cancelled", "Cancelado"]];
const MESES: Opcoes = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"].map((m, i) => [String(i + 1).padStart(2, "0"), m]);

export const RELATORIOS: Record<string, TipoRelatorio> = {
  vendas: { titulo: "Vendas", sub: "Quanto foi vendido, com desconto, custo e o que ainda falta receber.", periodo: "mes", busca: "Cliente ou item", filtros: [
    { id: "situacao", rotulo: "Situação", todos: "Todas", opcoes: [["paga", "Paga"], ["parcial", "Paga em parte"], ["aberta", "Em aberto"]] },
    { id: "forma", rotulo: "Forma", todos: "Todas", opcoes: FORMAS_PAGAMENTO.map((f) => [f.id, f.label]) },
    { id: "profissional", rotulo: "Profissional", todos: "Todos", opcoes: "profissionais" },
    { id: "onde", rotulo: "Onde", todos: "Todos os lugares", opcoes: [["caixa", "Caixa"], ["atendimento", "Agenda"], ["plano", "Planos"], ["orcamento", "Orçamentos"], ["vale", "Vales-presente"], ["avulsa", "Cobranças"]] },
  ] },
  clientes: { titulo: "Clientes que mais compram", sub: "Os 20 primeiros e o ticket médio.", periodo: "ano" },
  agenda: { titulo: "Agenda", sub: "Atendimentos, faltas e o valor previsto e recebido.", periodo: "mes", busca: "Paciente", filtros: [
    { id: "situacao", rotulo: "Situação", todos: "Todas", opcoes: SIT_AGENDA },
    { id: "profissional", rotulo: "Profissional", todos: "Todos", opcoes: "profissionais" },
    { id: "servico", rotulo: "Serviço", todos: "Todos", opcoes: "servicos" },
  ] },
  demonstrativo: { titulo: "Demonstrativo", sub: "Receitas, despesas e resultado, mês a mês.", mes: true, inicial: { meses: "6", por: "pagamento" }, filtros: [
    { id: "meses", rotulo: "Quantos meses", opcoes: [["3", "3 meses"], ["6", "6 meses"], ["12", "12 meses"]] },
    { id: "por", rotulo: "Contar por", opcoes: [["pagamento", "Dia do pagamento"], ["vencimento", "Vencimento"]] },
  ] },
  comparar: { titulo: "Comparar períodos", sub: "Dois períodos lado a lado: dinheiro, atendimentos, itens e origem dos clientes.", periodo: "mes", dois: true },
  estoque: { titulo: "Estoque", sub: "Quanto vale o que está guardado e o que precisa comprar.", busca: "Produto", filtros: [
    { id: "situacao", rotulo: "Situação", todos: "Todas", opcoes: [["minimo", "No mínimo"], ["sem", "Sem estoque"], ["ok", "Em dia"]] },
    { id: "categoria", rotulo: "Categoria", todos: "Todas", opcoes: "categorias" },
    { id: "marca", rotulo: "Marca", todos: "Todas", opcoes: "marcas" },
  ] },
  planos: { titulo: "Planos vendidos", sub: "Sessões usadas e restantes, validade e o que falta receber.", busca: "Paciente ou plano", inicial: { situacao: "ativo" }, filtros: [
    { id: "situacao", rotulo: "Situação", todos: "Todas", opcoes: [["ativo", "Em uso"], ["vencendo", "Vence em 15 dias"], ["vencido", "Vencido"], ["concluido", "Concluído"], ["cancelado", "Cancelado"]] },
  ] },
  retornos: { titulo: "Quem precisa voltar", sub: "Pelo prazo de retorno de cada serviço, sem horário marcado.", inicial: { dias: "30" }, filtros: [
    { id: "situacao", rotulo: "Mostrar", todos: "Todos", opcoes: [["atrasados", "Já passou da hora"], ["proximos", "Ainda vai vencer"]] },
    { id: "dias", rotulo: "Até quando", opcoes: [["7", "Próximos 7 dias"], ["30", "Próximos 30 dias"], ["60", "Próximos 60 dias"], ["90", "Próximos 90 dias"]] },
    { id: "servico", rotulo: "Serviço", todos: "Todos", opcoes: "servicos" },
  ] },
  orcamentos: { titulo: "Orçamentos", sub: "Quanto foi orçado, quanto foi aprovado e o que virou venda.", periodo: "90", busca: "Paciente ou orçamento", filtros: [
    { id: "situacao", rotulo: "Situação", todos: "Todas", opcoes: [["draft", "Rascunho"], ["sent", "Enviado"], ["viewed", "Visto"], ["accepted", "Aprovado"], ["vendido", "Virou venda"], ["declined", "Recusado"], ["expired", "Vencido"]] },
    { id: "profissional", rotulo: "Profissional", todos: "Todos", opcoes: "profissionais" },
  ] },
  relacionamento: { titulo: "Relacionamento", sub: "Aniversários, quem sumiu, de onde vieram os novos e as mensagens enviadas.", periodo: "mes", inicial: { mes: hojeSp().slice(5, 7), sumido: "90" }, filtros: [
    { id: "mes", rotulo: "Aniversários de", opcoes: MESES },
    { id: "sumido", rotulo: "Sem vir há", opcoes: [["60", "60 dias"], ["90", "90 dias"], ["180", "6 meses"], ["365", "1 ano"]] },
  ] },
  auditoria: { titulo: "Quem mudou o quê", sub: "Mudanças na agenda, nas vendas, nas fichas, nos contratos e no dinheiro, com o antes e o depois.", periodo: "7", busca: "Quem mudou ou paciente", filtros: [
    { id: "area", rotulo: "Onde", todos: "Em tudo", opcoes: [["agenda", "Agenda"], ["venda", "Vendas, planos e orçamentos"], ["ficha", "Fichas"], ["contrato", "Contratos e documentos"], ["dinheiro", "Lançamentos"], ["compra", "Compras"]] },
    { id: "excluidos", rotulo: "Mostrar", todos: "Todas as mudanças", opcoes: [["1", "Só excluídos e cancelados"]] },
  ] },
};
/** O endereço e o servidor usam nomes diferentes só aqui. */
const ROTA: Record<string, string> = { planos: "pacotes" };

const anterior = (p: Periodo): Periodo => {
  const n = Math.round((Date.parse(p.ate) - Date.parse(p.de)) / 86_400_000) + 1;
  const mesInteiro = p.de.endsWith("-01") && maisDias(p.ate, 1).endsWith("-01") && p.de.slice(0, 7) === p.ate.slice(0, 7);
  const ate = maisDias(p.de, -1);
  return mesInteiro ? { de: `${ate.slice(0, 7)}-01`, ate } : { de: maisDias(p.de, -n), ate };
};
const anoPassado = (p: Periodo): Periodo => {
  const f = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4).replace("-02-29", "-02-28")}`;
  return { de: f(p.de), ate: f(p.ate) };
};

export const RelatorioFiltrado: React.FC<{ id: string; clinica: string }> = ({ id, clinica }) => {
  const def = RELATORIOS[id];
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoPronto(def.periodo || "mes"));
  const [outro, setOutro] = useState<"antes" | "ano" | "livre">("antes");
  const [livre, setLivre] = useState<Periodo>(() => periodoPronto("passado"));
  const [mes, setMes] = useState(() => hojeSp().slice(0, 7));
  const [f, setF] = useState<Record<string, string>>(def.inicial || {});
  const [digitado, setDigitado] = useState("");
  const [q, setQ] = useState("");
  const [ops, setOps] = useState<Record<string, Opcoes>>({});

  useEffect(() => {
    const t = window.setTimeout(() => setQ(digitado.trim()), 350);
    return () => window.clearTimeout(t);
  }, [digitado]);
  useEffect(() => {
    const usa = (x: string) => def.filtros?.some((y) => y.opcoes === x);
    const juntar = (x: Record<string, Opcoes>) => setOps((o) => ({ ...o, ...x }));
    if (usa("profissionais") || usa("servicos")) api.relatorios.opcoes().then((r) => juntar({ profissionais: r.profissionais.map((x) => [x.id, x.name]), servicos: r.servicos.map((x) => [x.id, x.name]) }), () => undefined);
    const nomes = (l: ItemLista[]): Opcoes => l.map((i) => [i.name, i.mae ? `${i.mae} › ${i.name}` : i.name]);
    if (usa("categorias")) api.cadastros.listar("categoria").then((r) => juntar({ categorias: nomes(r.itens) }), () => undefined);
    if (usa("marcas")) api.cadastros.listar("marca").then((r) => juntar({ marcas: nomes(r.itens) }), () => undefined);
  }, [def]);

  const p2 = outro === "antes" ? anterior(periodo) : outro === "ano" ? anoPassado(periodo) : livre;
  const query = useMemo(() => {
    const r: Record<string, string> = {};
    if (def.periodo) Object.assign(r, periodo);
    if (def.dois) Object.assign(r, { de2: p2.de, ate2: p2.ate });
    if (def.mes) r.mes = mes;
    for (const [k, v] of Object.entries(f)) if (v) r[k] = v;
    if (q) r.q = q;
    return r;
  }, [def, periodo, p2.de, p2.ate, mes, f, q]);
  const { r, carregando, err, setErr } = useRelatorio(ROTA[id] || id, query);
  const faixa = (x: Periodo) => `${diaBr(x.de)} a ${diaBr(x.ate)}`;
  const sub = def.dois ? `Período A: ${faixa(periodo)} · Período B: ${faixa(p2)}` : def.periodo ? faixa(periodo) : def.mes ? `Até ${mes.split("-").reverse().join("/")}` : `Em ${diaBr(hojeSp())}`;

  return (
    <>
      <div className="rl-cab">
        <div><h2>{def.titulo}</h2><p>{def.sub}</p></div>
        <BotoesExportar r={r} titulo={def.titulo} sub={sub} arquivo={`${id}-${hojeSp()}`} clinica={clinica} onErro={setErr} />
      </div>
      <div className="la-filtros rl-filtros">
        {def.periodo && <EscolherPeriodo valor={periodo} onChange={setPeriodo} rotulo={def.dois ? "Período A" : "Período"} />}
        {def.dois && (
          <>
            <label>Comparar com<select className="select" value={outro} onChange={(e) => setOutro(e.target.value as typeof outro)}><option value="antes">Período anterior</option><option value="ano">Mesmo período do ano passado</option><option value="livre">Outro período</option></select></label>
            {outro === "livre" && <EscolherPeriodo valor={livre} onChange={setLivre} rotulo="Período B" />}
          </>
        )}
        {def.mes && <label>Até o mês<input className="input" type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} /></label>}
        {def.filtros?.map((x) => (
          <label key={x.id}>{x.rotulo}
            <select className="select" value={f[x.id] || ""} onChange={(e) => setF((v) => ({ ...v, [x.id]: e.target.value }))}>
              {x.todos && <option value="">{x.todos}</option>}
              {(typeof x.opcoes === "string" ? ops[x.opcoes] || [] : x.opcoes).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
          </label>
        ))}
        {def.busca && <label>Buscar<span className="rl-busca"><Search size={15} aria-hidden="true" /><input className="input" type="search" placeholder={def.busca} value={digitado} onChange={(e) => setDigitado(e.target.value)} /></span></label>}
      </div>
      {def.dois && <p className="rl-vs"><b>A</b> {faixa(periodo)} · <b>B</b> {faixa(p2)}</p>}
      {err && <p className="rel-alert" role="alert">{err}</p>}
      {r ? <div className={`rl-corpo${carregando ? " is-carregando" : ""}`} aria-busy={carregando}><CorpoRelatorio r={r} onErro={setErr} /></div> : !err && <Carregando />}
      {r && carregando && <span className="sr-only" role="status"><Loader2 size={1} /> Atualizando</span>}
    </>
  );
};
