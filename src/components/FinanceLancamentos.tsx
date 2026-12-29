import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ApagarRegistro } from "./ApagarRegistro";
import { CheckCircle2, FileDown, Loader2, Pencil, Plus, Printer, Tags, Trash2, Undo2 } from "lucide-react";
import { api, formatCurrency, type CategoriaFinanceira, type Lancamento, type LancamentosResposta, type TipoLancamento } from "../lib/api";
import { deCentavos, diaBr, erroTexto, hojeSp, maisDias, paraCentavos } from "../lib/estetica";
import { baixarPlanilha, imprimirTabelas, reaisCsv } from "../lib/exportar";
import { FORMAS_PAGAMENTO, nomeDaForma } from "../lib/pagamento";
import { EscolherPaciente, type PacienteEscolhido } from "./EscolherPaciente";
import { EscolherConta } from "./FinanceContas";
import { Campo, Formulario } from "./Formulario";
import { Janela } from "./Janela";
import { Paginacao, usePaginacao } from "./Paginacao";
import "../styles/estetica.css";
import "../styles/estoque.css";
import "../styles/contas.css";

export const FREQUENCIAS: Array<{ id: string; label: string }> = [
  { id: "mensal", label: "Todo mês" },
  { id: "semanal", label: "Toda semana" },
  { id: "quinzenal", label: "A cada 14 dias" },
  { id: "bimestral", label: "A cada 2 meses" },
  { id: "trimestral", label: "A cada 3 meses" },
  { id: "semestral", label: "A cada 6 meses" },
  { id: "anual", label: "Todo ano" },
];
const ORIGEM: Record<Lancamento["origem"], string> = { manual: "", caixa: "Caixa", repasse: "Repasse", estoque: "Estoque", plano: "Plano", contrato: "Contrato", orcamento: "Orçamento", atendimento: "Agenda" };

/** Categorias em uso para um <select>, com as subcategorias recuadas. */
export const OpcoesCategoria: React.FC<{ categorias: CategoriaFinanceira[]; type?: string; atual?: string; todas?: boolean }> = ({ categorias, type, atual, todas }) => (
  <>
    {categorias
      .filter((c) => (!type || c.type === type) && (todas || (c.id !== "repasse" && (c.active || c.id === atual))))
      .map((c) => <option key={c.id} value={c.id}>{c.parentId ? "\u00a0\u00a0\u00a0› " : ""}{c.name}{!type ? (c.type === "expense" ? " (despesa)" : " (receita)") : ""}</option>)}
  </>
);

/* ---------- Nova conta e edição ---------- */
const ContaForm: React.FC<{ conta: Lancamento | null; tipo: TipoLancamento; categorias: CategoriaFinanceira[]; fornecedores: LancamentosResposta["fornecedores"]; onClose: () => void; onSalvo: (t: string) => void }> = ({ conta, tipo, categorias, fornecedores, onClose, onSalvo }) => {
  const [type, setType] = useState<TipoLancamento>(conta?.type || tipo);
  const [description, setDescription] = useState(conta?.description || "");
  const [valor, setValor] = useState(conta ? deCentavos(conta.amountCents) : "");
  const [vence, setVence] = useState(conta?.vence || hojeSp());
  const [categoria, setCategoria] = useState(conta?.categoria || (tipo === "expense" ? "despesa_operacional" : "avulso"));
  const [fornecedor, setFornecedor] = useState(conta?.fornecedorId || "");
  const [paciente, setPaciente] = useState<PacienteEscolhido | null>(conta?.pacienteId ? { id: conta.pacienteId, name: conta.paciente } : null);
  const [note, setNote] = useState(conta?.note || "");
  const [modo, setModo] = useState<"unica" | "repetir" | "parcelar">("unica");
  const [freq, setFreq] = useState("mensal");
  const [vezes, setVezes] = useState("12");
  const [pago, setPago] = useState(false);
  const [method, setMethod] = useState("pix");
  const [contaId, setContaId] = useState("");
  const [proximas, setProximas] = useState(false);
  const travada = Boolean(conta && conta.origem !== "manual");
  const cents = paraCentavos(valor);
  const n = Number(vezes) || 0;
  const despesa = type === "expense";
  return (
    <Formulario
      titulo={conta ? "Editar conta" : despesa ? "Nova conta a pagar" : "Nova conta a receber"}
      sub={travada ? `Veio de: ${ORIGEM[conta!.origem]}. Valor e descrição se mudam por lá.` : undefined}
      larga
      botao={conta ? "Salvar conta" : "Criar conta"}
      onClose={onClose}
      enviar={async () => {
        const base = { vence, note, fornecedorId: despesa ? fornecedor || null : undefined, ...(travada ? {} : { description, amountCents: cents, categoria, pacienteId: despesa ? undefined : paciente?.id || null }) };
        if (conta) {
          const r = await api.lancamentos.salvar(conta.id, { ...base, abrangencia: proximas ? "proximas" : "esta" });
          onSalvo(r.mudadas > 1 ? `${r.mudadas} contas atualizadas.` : "Conta salva.");
        } else {
          const r = await api.lancamentos.criar({ ...base, type, modo, freq, vezes: n, method, pago, accountId: contaId || undefined, pagoEm: pago ? (vence < hojeSp() ? vence : hojeSp()) : undefined });
          onSalvo(r.criadas > 1 ? `${r.criadas} contas criadas, a primeira vence em ${diaBr(vence)}.` : "Conta criada.");
        }
      }}
    >
      {!conta && (
        <div className="cx-tipos is-2 es-largo" role="radiogroup" aria-label="Tipo da conta">
          {([["expense", "A pagar"], ["income", "A receber"]] as const).map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={type === id} className={type === id ? "is-on" : ""} onClick={() => { setType(id); setCategoria(id === "expense" ? "despesa_operacional" : "avulso"); }}>{l}</button>)}
        </div>
      )}
      <Campo id="la-desc" label="Do que é" largo>
        <input id="la-desc" className="input" value={description} maxLength={160} disabled={travada} placeholder={despesa ? "Ex.: Aluguel da sala" : "Ex.: Parceria com salão"} onChange={(e) => setDescription(e.target.value)} required />
      </Campo>
      <Campo id="la-valor" label={modo === "parcelar" ? "Valor total (R$)" : "Valor (R$)"}>
        <input id="la-valor" className="input mono" inputMode="decimal" placeholder="0,00" disabled={travada} value={valor} onChange={(e) => setValor(e.target.value)} required />
      </Campo>
      <Campo id="la-vence" label={modo === "unica" ? "Vencimento" : "Primeiro vencimento"}>
        <input id="la-vence" type="date" className="input" value={vence} onChange={(e) => setVence(e.target.value)} required />
      </Campo>
      <Campo id="la-cat" label="Categoria">
        <select id="la-cat" className="select" value={categoria} disabled={travada} onChange={(e) => setCategoria(e.target.value)}><OpcoesCategoria categorias={categorias} type={type} atual={conta?.categoria} /></select>
      </Campo>
      {despesa ? (
        <Campo id="la-forn" label="Fornecedor (opcional)" dica={fornecedores.length ? undefined : "Cadastre fornecedores em Estoque."}>
          <select id="la-forn" className="select" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}>
            <option value="">Nenhum</option>
            {fornecedores.filter((f) => f.active || f.id === conta?.fornecedorId).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Campo>
      ) : !travada && (
        <div className="es-campo"><EscolherPaciente id="la-pac" label="Paciente (opcional)" valor={paciente} onChange={setPaciente} /></div>
      )}
      {!conta && (
        <>
          <div className="es-largo es-campo">
            <span className="field-label" id="la-modo">Esta conta</span>
            <div className="cx-tipos la-modo" role="radiogroup" aria-labelledby="la-modo">
              {([["unica", "É única"], ["repetir", "Se repete"], ["parcelar", "É parcelada"]] as const).map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={modo === id} className={modo === id ? "is-on" : ""} onClick={() => setModo(id)}>{l}</button>)}
            </div>
          </div>
          {modo === "repetir" && (
            <Campo id="la-freq" label="De quanto em quanto tempo">
              <select id="la-freq" className="select" value={freq} onChange={(e) => setFreq(e.target.value)}>{FREQUENCIAS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
            </Campo>
          )}
          {modo !== "unica" && (
            <Campo id="la-vezes" label={modo === "repetir" ? "Quantas vezes criar" : "Quantas parcelas"} dica={modo === "repetir" ? `Cria ${n || "…"} contas de ${formatCurrency(cents)}, uma para cada vencimento.` : cents && n > 1 ? `${n} parcelas de cerca de ${formatCurrency(Math.floor(cents / n))}, uma por mês.` : "Uma por mês."}>
              <input id="la-vezes" className="input mono" inputMode="numeric" value={vezes} onChange={(e) => setVezes(e.target.value.replace(/\D/g, "").slice(0, 2))} required />
            </Campo>
          )}
          <label className="et-check es-largo"><input type="checkbox" checked={pago} onChange={(e) => setPago(e.target.checked)} /> {modo === "unica" ? (despesa ? "Já paguei" : "Já recebi") : despesa ? "A primeira já foi paga" : "A primeira já foi recebida"}</label>
          {pago && (
            <>
              <Campo id="la-forma" label="Forma"><select id="la-forma" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>{FORMAS_PAGAMENTO.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></Campo>
              <EscolherConta id="la-conta" valor={contaId} onChange={setContaId} />
            </>
          )}
        </>
      )}
      <Campo id="la-note" label="Observação (opcional)" largo>
        <input id="la-note" className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Campo>
      {conta?.serie && !conta.resto && conta.serie.n < conta.serie.total && <label className="et-check es-largo"><input type="checkbox" checked={proximas} onChange={(e) => setProximas(e.target.checked)} /> Mudar também as próximas em aberto</label>}
    </Formulario>
  );
};

/* ---------- Pagamento ---------- */
const PagarForm: React.FC<{ conta: Lancamento; onClose: () => void; onSalvo: (t: string) => void }> = ({ conta, onClose, onSalvo }) => {
  const despesa = conta.type === "expense";
  const [valor, setValor] = useState(deCentavos(conta.amountCents));
  const [juros, setJuros] = useState("");
  const [abate, setAbate] = useState("");
  const [method, setMethod] = useState(conta.method || "pix");
  const [dia, setDia] = useState(hojeSp);
  const [contaId, setContaId] = useState("");
  const [venceResto, setVenceResto] = useState(() => maisDias(conta.vence > hojeSp() ? conta.vence : hojeSp(), 30));
  const pago = paraCentavos(valor);
  const falta = Math.max(0, conta.amountCents - pago);
  const total = pago + paraCentavos(juros) - paraCentavos(abate);
  return (
    <Formulario
      titulo={despesa ? "Pagar conta" : "Receber conta"}
      sub={`${conta.description} · ${formatCurrency(conta.amountCents)} · vence em ${diaBr(conta.vence)}`}
      botao={despesa ? "Confirmar pagamento" : "Confirmar recebimento"}
      onClose={onClose}
      enviar={async () => {
        const r = await api.lancamentos.pagar(conta.id, { principalCents: pago, jurosCents: paraCentavos(juros), descontoCents: paraCentavos(abate), method, pagoEm: dia, accountId: contaId || undefined, venceResto: falta ? venceResto : undefined });
        onSalvo(`${despesa ? "Pagamento" : "Recebimento"} de ${formatCurrency(r.lancamento.amountCents)} registrado.${r.resto ? ` Faltam ${formatCurrency(r.resto.amountCents)}, com vencimento em ${diaBr(r.resto.vence)}.` : ""}`);
      }}
    >
      <Campo id="pg-valor" label={despesa ? "Quanto da conta foi pago (R$)" : "Quanto da conta foi recebido (R$)"} dica="Se foi só uma parte, o que falta continua em aberto." largo>
        <input id="pg-valor" className="input mono" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required />
      </Campo>
      <Campo id="pg-juros" label="Juros e multa (R$)"><input id="pg-juros" className="input mono" inputMode="decimal" placeholder="0,00" value={juros} onChange={(e) => setJuros(e.target.value)} /></Campo>
      <Campo id="pg-abate" label="Desconto (R$)"><input id="pg-abate" className="input mono" inputMode="decimal" placeholder="0,00" value={abate} onChange={(e) => setAbate(e.target.value)} /></Campo>
      <Campo id="pg-forma" label="Forma"><select id="pg-forma" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>{FORMAS_PAGAMENTO.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></Campo>
      <Campo id="pg-dia" label="Dia do pagamento"><input id="pg-dia" type="date" className="input" max={hojeSp()} value={dia} onChange={(e) => setDia(e.target.value)} required /></Campo>
      <EscolherConta id="pg-conta" valor={contaId} onChange={setContaId} />
      {falta > 0 && pago > 0 && <Campo id="pg-resto" label={`Os ${formatCurrency(falta)} que faltam vencem em`}><input id="pg-resto" type="date" className="input" value={venceResto} onChange={(e) => setVenceResto(e.target.value)} required /></Campo>}
      <p className="es-largo cx-esperado"><span>{despesa ? "Sai da conta" : "Entra na conta"}</span><strong className="mono">{formatCurrency(Math.max(0, total))}</strong></p>
      {despesa && method === "dinheiro" && <p className="es-largo at-hint">Se o dinheiro sair da gaveta, registre também uma sangria no Caixa.</p>}
    </Formulario>
  );
};

/* ---------- Categorias ---------- */
const Categorias: React.FC<{ lista: CategoriaFinanceira[]; onMudou: (l: CategoriaFinanceira[]) => void; onClose: () => void }> = ({ lista, onMudou, onClose }) => {
  const [type, setType] = useState<TipoLancamento>("expense");
  const [nome, setNome] = useState("");
  const [mae, setMae] = useState("");
  const [editando, setEditando] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState("");
  const fazer = async (f: () => Promise<{ categorias: CategoriaFinanceira[] }>) => {
    setErr("");
    try {
      onMudou((await f()).categorias);
      return true;
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível salvar."));
      return false;
    }
  };
  const desta = lista.filter((c) => c.type === type);
  return (
    <Janela titulo="Categorias" sub="Servem para as contas, o extrato e os relatórios." larga onClose={onClose}>
      <div className="at-modal-body">
        <div className="cx-tipos is-2" role="radiogroup" aria-label="Tipo de categoria">
          {([["expense", "Despesas"], ["income", "Receitas"]] as const).map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={type === id} className={type === id ? "is-on" : ""} onClick={() => { setType(id); setMae(""); setEditando(null); }}>{l}</button>)}
        </div>
        <form className="es-campos la-nova-cat" onSubmit={async (e) => {
          e.preventDefault();
          if (await fazer(() => api.lancamentos.criarCategoria({ type, name: nome, parentId: mae || undefined }))) setNome("");
        }}>
          <Campo id="ca-nome" label="Nova categoria"><input id="ca-nome" className="input" maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} required /></Campo>
          <Campo id="ca-mae" label="Dentro de">
            <select id="ca-mae" className="select" value={mae} onChange={(e) => setMae(e.target.value)}>
              <option value="">Nenhuma (principal)</option>
              {desta.filter((c) => !c.parentId && c.active && c.id !== "repasse").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Campo>
          <button type="submit" className="btn btn-primary"><Plus size={15} /> Adicionar</button>
        </form>
        {err && <p className="anx-err" role="alert">{err}</p>}
        <ul className="la-cats">
          {desta.map((c) => (
            <li key={c.id} className={`${c.parentId ? "is-sub" : ""}${c.active ? "" : " is-off"}`}>
              {editando?.id === c.id ? (
                <form onSubmit={async (e) => {
                  e.preventDefault();
                  if (await fazer(() => api.lancamentos.salvarCategoria(c.id, { name: editando.name }))) setEditando(null);
                }}>
                  <input className="input" aria-label={`Nome de ${c.name}`} maxLength={60} value={editando.name} autoFocus onChange={(e) => setEditando({ id: c.id, name: e.target.value })} />
                  <button type="submit" className="btn btn-primary btn-sm">Salvar</button>
                </form>
              ) : (
                <>
                  <span><strong>{c.name}</strong>{!c.active && <small>fora de uso</small>}{c.fixa && <small>usada pelo sistema</small>}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando({ id: c.id, name: c.name })} aria-label={`Renomear ${c.name}`}><Pencil size={14} /></button>
                  {!c.fixa && (c.uso === 0 && !lista.some((x) => x.parentId === c.id) ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fazer(() => api.lancamentos.apagarCategoria(c.id))}>Apagar</button>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fazer(() => api.lancamentos.salvarCategoria(c.id, { active: !c.active }))}>{c.active ? "Tirar de uso" : "Voltar a usar"}</button>
                  ))}
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Janela>
  );
};

const ApagarSerie: React.FC<{ conta: Lancamento; onClose: () => void; onApagar: (proximas: boolean) => void }> = ({ conta, onClose, onApagar }) => (
  <Janela titulo="Apagar conta" sub={`${conta.description} · ${conta.serie!.n} de ${conta.serie!.total}`} onClose={onClose}>
    <div className="at-modal-body la-apagar">
      <button type="button" className="btn btn-secondary" onClick={() => onApagar(false)}>Apagar só esta</button>
      <button type="button" className="btn btn-secondary" onClick={() => onApagar(true)}>Apagar esta e as próximas em aberto</button>
    </div>
  </Janela>
);

/* ---------- Tela ---------- */
const PERIODOS = [
  { id: "mes", label: "Este mês" },
  { id: "prox", label: "Próximo mês" },
  { id: "30", label: "Próximos 30 dias" },
  { id: "passado", label: "Mês passado" },
  { id: "tudo", label: "Todas as datas" },
  { id: "datas", label: "Escolher datas" },
];
function datasDe(p: string): { de: string; ate: string } {
  const h = hojeSp();
  const mes = (n: number) => {
    const d = new Date(`${h.slice(0, 7)}-01T12:00:00Z`);
    const ini = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
    return { de: ini.toISOString().slice(0, 10), ate: new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0)).toISOString().slice(0, 10) };
  };
  return p === "prox" ? mes(1) : p === "passado" ? mes(-1) : p === "30" ? { de: h, ate: maisDias(h, 30) } : p === "tudo" ? { de: "", ate: "" } : mes(0);
}

/** Contas a pagar e a receber: o que venceu, o que vem, pagamento em partes, repetição e categorias. */
export const FinanceLancamentos: React.FC<{ clinica: string; onMudou: () => void }> = ({ clinica, onMudou }) => {
  const [type, setType] = useState<"expense" | "income" | "">("expense");
  const [situacao, setSituacao] = useState("");
  const [por, setPor] = useState("vencimento");
  const [periodo, setPeriodo] = useState("mes");
  const [datas, setDatas] = useState(() => datasDe("mes"));
  const [categoria, setCategoria] = useState("");
  const [fornecedor, setFornecedor] = useState("");
  const [q, setQ] = useState("");
  const [d, setD] = useState<LancamentosResposta | null>(null);
  const [cats, setCats] = useState<CategoriaFinanceira[]>([]);
  const [aviso, setAviso] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [janela, setJanela] = useState<"" | "nova" | "categorias">("");
  const [editando, setEditando] = useState<Lancamento | null>(null);
  const [pagando, setPagando] = useState<Lancamento | null>(null);
  const [apagando, setApagando] = useState<Lancamento | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    api.lancamentos.categorias().then((r) => setCats(r.categorias), () => undefined);
  }, []);
  const filtro = useMemo(() => ({ type, situacao, por, ...datas, categoria, fornecedor, q }), [type, situacao, por, datas, categoria, fornecedor, q]);
  useEffect(() => {
    let vivo = true;
    const t = window.setTimeout(() => {
      api.lancamentos.listar(filtro).then((r) => vivo && setD(r), (e) => vivo && setAviso({ tone: "err", text: erroTexto(e, "Não foi possível carregar as contas.") }));
    }, 150);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [filtro, versao]);

  const mudou = useCallback((text: string) => {
    setAviso({ tone: "ok", text });
    setJanela("");
    setEditando(null);
    setPagando(null);
    setApagando(null);
    setVersao((v) => v + 1);
    onMudou();
  }, [onMudou]);
  const tentar = async (f: () => Promise<string>) => {
    try {
      mudou(await f());
    } catch (e) {
      setApagando(null);
      setAviso({ tone: "err", text: erroTexto(e, "Não deu certo. Tente de novo.") });
    }
  };
  const apagar = (l: Lancamento, proximas: boolean) => tentar(async () => {
    const r = await api.lancamentos.apagar(l.id, proximas);
    return r.apagadas > 1 ? `${r.apagadas} contas apagadas.` : "Conta apagada.";
  });
  const pag = usePaginacao(d?.lancamentos || [], filtro, 25);
  const atalho = (t: "expense" | "income", s: string, de: string, ate: string) => {
    setType(t);
    setSituacao(s);
    setPor("vencimento");
    setCategoria("");
    setFornecedor("");
    setQ("");
    setPeriodo(de || ate ? "datas" : "tudo");
    setDatas({ de, ate });
  };
  const hoje = hojeSp();

  const tabela = () => {
    const l = d?.lancamentos || [];
    return {
      colunas: ["Vencimento", "Pagamento", "Tipo", "Descrição", "Categoria", "Fornecedor ou paciente", "Situação", "Forma", "Valor (R$)"],
      linhas: l.map((x) => [diaBr(x.vence), diaBr(x.pagoEm), x.type === "expense" ? "Despesa" : "Receita", x.serie ? `${x.description} (${x.serie.n}/${x.serie.total})` : x.description, x.categoriaNome, x.fornecedor || x.paciente, { aberta: "Em aberto", vencida: "Vencida", paga: x.type === "expense" ? "Paga" : "Recebida", cancelada: "Cancelada" }[x.situacao], x.status === "paid" ? nomeDaForma(x.method) : "", reaisCsv(x.type === "expense" && !type ? -x.amountCents : x.amountCents)]),
      n: [8],
    };
  };
  const quando = datas.de || datas.ate ? `${datas.de ? diaBr(datas.de) : "início"} a ${datas.ate ? diaBr(datas.ate) : "hoje em diante"}` : "Todas as datas";
  const lados = d ? ([["expense", "A pagar", d.resumo.pagar], ["income", "A receber", d.resumo.receber]] as const) : [];

  return (
    <div className="ct la">
      {aviso && (
        <div className={`fin-notice is-${aviso.tone}`} role={aviso.tone === "err" ? "alert" : "status"}>
          <span>{aviso.text}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
        </div>
      )}
      <div className="la-resumo" data-ajuda="fin-vencer">
        {lados.map(([t, titulo, r]) => (
          <section key={t} className="panel la-lado" aria-label={titulo}>
            <header><h2>{titulo}</h2><strong className="mono">{formatCurrency(r.abertas.cents)}</strong></header>
            <div>
              {([["Vencidas", r.vencidas, "vencidas", "", ""], ["Hoje", r.hoje, "abertas", hoje, hoje], ["Próximos 7 dias", r.semana, "abertas", maisDias(hoje, 1), maisDias(hoje, 7)]] as const).map(([l, s, sit, de, ate]) => (
                <button key={l} type="button" className={l === "Vencidas" && s.n ? "is-venceu" : ""} onClick={() => atalho(t, sit, de, ate)}>
                  <span>{l}</span><b className="mono">{formatCurrency(s.cents)}</b><small>{s.n} {s.n === 1 ? "conta" : "contas"}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="la-barra">
        <button type="button" className="btn btn-primary" onClick={() => setJanela("nova")}><Plus size={15} /> Nova conta</button>
        <button type="button" className="btn btn-secondary" onClick={() => setJanela("categorias")}><Tags size={15} /> Categorias</button>
        <button type="button" className="btn btn-secondary" disabled={!d?.lancamentos.length} onClick={() => baixarPlanilha(`contas-${datas.de || "todas"}`, [tabela()])}><FileDown size={15} /> Planilha</button>
        <button type="button" className="btn btn-secondary" disabled={!d?.lancamentos.length} onClick={() => !imprimirTabelas({ titulo: type === "expense" ? "Contas a pagar" : type === "income" ? "Contas a receber" : "Contas a pagar e a receber", sub: quando, clinica, tabelas: [tabela()], pacientes: true }) && setAviso({ tone: "err", text: "O navegador bloqueou a janela. Libere os pop-ups do sistema." })}><Printer size={15} /> Imprimir</button>
      </div>

      <section className="panel ct-extrato" aria-label="Contas">
        <div className="la-filtros">
          <label>Tipo<select className="select" value={type} onChange={(e) => { setType(e.target.value as typeof type); setCategoria(""); setFornecedor(""); }}><option value="expense">A pagar</option><option value="income">A receber</option><option value="">As duas</option></select></label>
          <label>Situação<select className="select" value={situacao} onChange={(e) => setSituacao(e.target.value)}><option value="">Todas</option><option value="abertas">Em aberto</option><option value="vencidas">Vencidas</option><option value="pagas">Pagas</option></select></label>
          <label>Período<select className="select" value={periodo} onChange={(e) => { setPeriodo(e.target.value); if (e.target.value !== "datas") setDatas(datasDe(e.target.value)); }}>{PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
          <label>Data que vale<select className="select" value={por} onChange={(e) => setPor(e.target.value)}><option value="vencimento">Vencimento</option><option value="pagamento">Pagamento</option></select></label>
          {periodo === "datas" && (
            <>
              <label>De<input type="date" className="input" value={datas.de} max={datas.ate || undefined} onChange={(e) => setDatas((x) => ({ ...x, de: e.target.value }))} /></label>
              <label>Até<input type="date" className="input" value={datas.ate} min={datas.de || undefined} onChange={(e) => setDatas((x) => ({ ...x, ate: e.target.value }))} /></label>
            </>
          )}
          <label>Categoria<select className="select" value={categoria} onChange={(e) => setCategoria(e.target.value)}><option value="">Todas</option><OpcoesCategoria categorias={cats} type={type} todas /></select></label>
          {type !== "income" && Boolean(d?.fornecedores.length) && <label>Fornecedor<select className="select" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}><option value="">Todos</option>{d!.fornecedores.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
          <label>Buscar<input className="input" value={q} placeholder="Descrição ou nome" onChange={(e) => setQ(e.target.value)} /></label>
        </div>
        {d && (
          <p className="la-totais">
            {(type ? [type] : (["income", "expense"] as const)).map((t) => {
              const s = t === "income" ? d.totais.receita : d.totais.despesa;
              return <span key={t}>{t === "income" ? "Receitas" : "Despesas"}: <b className="mono">{formatCurrency(s.total.cents)}</b> · em aberto <b className="mono">{formatCurrency(s.abertas.cents)}</b> · {t === "income" ? "recebido" : "pago"} <b className="mono">{formatCurrency(s.pagas.cents)}</b></span>;
            })}
          </p>
        )}
        {!d ? !aviso && <p className="ct-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : d.lancamentos.length === 0 ? <p className="ct-vazio">Nenhuma conta com estes filtros.</p> : (
          <ul className="ct-linhas la-linhas">
            {pag.itens.map((l) => {
              const despesa = l.type === "expense";
              return (
                <li key={l.id}>
                  <time className="mono" title={por === "pagamento" ? "Pagamento" : "Vencimento"}>{diaBr(por === "pagamento" ? l.pagoEm : l.vence).slice(0, 5)}<small>{(por === "pagamento" ? l.pagoEm : l.vence)?.slice(0, 4)}</small></time>
                  <span className="ct-quem">
                    <strong>{l.description}</strong>
                    <small>{[l.categoriaNome, l.fornecedor || l.paciente, l.serie && `${l.serie.tipo === "parcelar" ? "parcela" : "repetição"} ${l.serie.n} de ${l.serie.total}`, l.resto && "restante", l.status === "paid" && `${nomeDaForma(l.method)}${l.conta ? `, ${l.conta}` : ""}`, l.jurosCents && `juros ${formatCurrency(l.jurosCents)}`, l.abateCents && `desconto ${formatCurrency(l.abateCents)}`, l.note].filter(Boolean).join(" · ")}</small>
                  </span>
                  <span className="ct-valor">
                    <b className={`mono ${despesa ? "is-sai" : "is-entra"}`}>{despesa ? "-" : "+"} {formatCurrency(l.amountCents)}</b>
                    {l.situacao === "vencida" ? <span className="badge badge-err">Venceu</span> : l.situacao === "aberta" ? <span className="badge badge-warn">{l.vence === hoje ? "Vence hoje" : "Em aberto"}</span> : <span className="badge badge-ok">{despesa ? "Paga" : "Recebida"}{por === "vencimento" && ` ${diaBr(l.pagoEm).slice(0, 5)}`}</span>}
                  </span>
                  <span className="la-acoes">
                    {l.status === "pending" ? (
                      l.origem === "caixa" ? <small>Receba em Caixa</small> : (
                        <>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPagando(l)} aria-label={`${despesa ? "Pagar" : "Receber"} ${l.description}`}><CheckCircle2 size={14} /> {despesa ? "Pagar" : "Receber"}</button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando(l)} aria-label={`Editar ${l.description}`}><Pencil size={14} /></button>
                          {l.origem === "manual" && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Apagar ${l.description}`} onClick={() => l.serie && !l.resto && l.serie.n < l.serie.total ? setApagando(l) : window.confirm(`Apagar a conta "${l.description}" de ${formatCurrency(l.amountCents)}?`) && void apagar(l, false)}><Trash2 size={14} /></button>}
                        </>
                      )
                    ) : ["caixa", "repasse", "atendimento"].includes(l.origem) ? <small>{ORIGEM[l.origem]}</small> : (
                      <button type="button" className="btn btn-ghost btn-sm" aria-label={`Desfazer pagamento de ${l.description}`} onClick={() => window.confirm(`Desfazer o pagamento de ${formatCurrency(l.amountCents)}? A conta volta a ficar em aberto.`) && void tentar(async () => {
                        await api.lancamentos.desfazer(l.id);
                        return "Pagamento desfeito.";
                      })}><Undo2 size={14} /> Desfazer</button>
                    )}
                    {(l.status === "paid" || (l.origem !== "manual" && l.origem !== "caixa")) && <ApagarRegistro tipo="lancamento" id={l.id} nome={l.description} onApagado={() => void tentar(async () => "Apagado. Está na lixeira se precisar de volta.")} />}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {d?.cortado && <p className="field-hint">Mostrando as primeiras 2.000 contas. Escolha um período menor para ver o resto.</p>}
        {d && d.lancamentos.length > 0 && <Paginacao pagina={pag.pagina} paginas={pag.paginas} total={pag.total} porPagina={pag.porPagina} onPagina={pag.setPagina} onPorPagina={pag.setPorPagina} rotulo="contas" />}
      </section>

      {(janela === "nova" || editando) && d && <ContaForm conta={editando} tipo={type || "expense"} categorias={cats} fornecedores={d.fornecedores} onClose={() => { setJanela(""); setEditando(null); }} onSalvo={mudou} />}
      {pagando && <PagarForm conta={pagando} onClose={() => setPagando(null)} onSalvo={mudou} />}
      {apagando && <ApagarSerie conta={apagando} onClose={() => setApagando(null)} onApagar={(p) => void apagar(apagando, p)} />}
      {janela === "categorias" && <Categorias lista={cats} onMudou={(l) => { setCats(l); setVersao((v) => v + 1); }} onClose={() => setJanela("")} />}
    </div>
  );
};
