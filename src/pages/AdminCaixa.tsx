import React, { useCallback, useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Eye, EyeOff, ListChecks, Lock, LockOpen, Minus, Plus, Settings2, ShoppingBag, Undo2 } from "lucide-react";
import { api, formatCurrency, type CaixaEstado, type CaixaTipo } from "../lib/api";
import { dataHora, deCentavos, diaBr, erroTexto, paraCentavos } from "../lib/estetica";
import { FORMAS_PAGAMENTO, nomeDaForma } from "../lib/pagamento";
import { navigate } from "../lib/router";
import { Janela } from "../components/Janela";
import { VendaOrcamento } from "../components/VendaOrcamento";
import { Venda } from "../components/Venda";
import { AjustesVenda, CaixaFechado, VendasLista, VendaVer } from "../components/VendasCaixa";
import "../styles/estoque.css";
import "../styles/caixa.css";

const TIPO: Record<CaixaTipo, { titulo: string; dica: string; exemplo: string; sinal: "+" | "-"; Icon: typeof Plus }> = {
  entrada: { titulo: "Entrada", dica: "Dinheiro que entrou fora de um atendimento ou venda. Serviço e produto se vendem em Vender.", exemplo: "Ex.: aluguel da sala", sinal: "+", Icon: Plus },
  despesa: { titulo: "Despesa", dica: "Conta paga pelo caixa. Vai também para o Financeiro.", exemplo: "Ex.: material de limpeza", sinal: "-", Icon: Minus },
  sangria: { titulo: "Sangria", dica: "Dinheiro retirado da gaveta para guardar. Não é despesa.", exemplo: "Ex.: levado para o cofre", sinal: "-", Icon: ArrowUpFromLine },
  reforco: { titulo: "Reforço", dica: "Troco colocado na gaveta. Não é receita.", exemplo: "Ex.: moedas para troco", sinal: "+", Icon: ArrowDownToLine },
};
const TIPOS = Object.keys(TIPO) as CaixaTipo[];
/** Zero é um valor válido aqui (gaveta vazia); texto que não é número, não. */
const valorOuNulo = (v: string) => (/^\s*0*([.,]0{0,2})?\s*$/.test(v) && v.trim() ? 0 : paraCentavos(v) || null);

const NovoLancamento: React.FC<{ inicial: CaixaTipo; onClose: () => void; onSalvo: (e: CaixaEstado, texto: string) => void }> = ({ inicial, onClose, onSalvo }) => {
  const [kind, setKind] = useState<CaixaTipo>(inicial);
  const [valor, setValor] = useState("");
  const [method, setMethod] = useState("dinheiro");
  const [texto, setTexto] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const comForma = kind === "entrada" || kind === "despesa";
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const amountCents = paraCentavos(valor);
      const r = await api.caixa.lancar({ kind, amountCents, method: comForma ? method : undefined, description: texto });
      onSalvo(r, `Lançado: ${TIPO[kind].titulo.toLowerCase()} de ${formatCurrency(amountCents)}.`);
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível lançar."));
      setBusy(false);
    }
  };
  return (
    <Janela titulo="Lançar no caixa" onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        <div className="cx-tipos" role="radiogroup" aria-label="Tipo de lançamento">
          {TIPOS.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={kind === t} className={kind === t ? "is-on" : ""} onClick={() => setKind(t)}>
              {TIPO[t].titulo}
            </button>
          ))}
        </div>
        <p className="at-hint">{TIPO[kind].dica}</p>
        <label className="field-label" htmlFor="cx-valor">Valor (R$)</label>
        <input id="cx-valor" className="input mono" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} autoFocus required />
        {comForma && (
          <>
            <label className="field-label" htmlFor="cx-forma">Forma de pagamento</label>
            <select id="cx-forma" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
              {FORMAS_PAGAMENTO.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </>
        )}
        <label className="field-label" htmlFor="cx-texto">Do que é {!comForma && <small>(opcional)</small>}</label>
        <input id="cx-texto" className="input" maxLength={160} placeholder={TIPO[kind].exemplo} value={texto} onChange={(e) => setTexto(e.target.value)} required={comForma} />
        {err && <div className="auth-error" role="alert">{err}</div>}
        <div className="at-modal-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Lançando..." : "Lançar"}</button>
        </div>
      </form>
    </Janela>
  );
};

const Fechar: React.FC<{ esperado: number; onClose: () => void; onSalvo: (e: CaixaEstado, texto: string) => void }> = ({ esperado, onClose, onSalvo }) => {
  const [valor, setValor] = useState("");
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const contado = valorOuNulo(valor);
  const dif = contado === null ? null : contado - esperado;
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contado === null) return setErr("Conte o dinheiro da gaveta e digite o valor.");
    setBusy(true);
    setErr("");
    try {
      const r = await api.caixa.fechar({ countedCents: contado, note: nota });
      onSalvo(r, dif === 0 ? "Caixa fechado. A gaveta bateu certinho." : `Caixa fechado com ${formatCurrency(Math.abs(dif || 0))} ${(dif || 0) > 0 ? "sobrando" : "faltando"}.`);
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível fechar o caixa."));
      setBusy(false);
    }
  };
  return (
    <Janela titulo="Fechar o caixa" sub="Conte o dinheiro vivo da gaveta, com o troco." onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        <p className="cx-esperado">Deveria ter na gaveta <strong className="mono">{formatCurrency(esperado)}</strong></p>
        <label className="field-label" htmlFor="cx-contado">Quanto tem na gaveta (R$)</label>
        <input id="cx-contado" className="input mono" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} autoFocus required />
        {dif !== null && <p className={`cx-dif ${dif === 0 ? "is-ok" : "is-dif"}`} role="status">{dif === 0 ? "Bateu certinho." : `${dif > 0 ? "Sobra" : "Falta"} ${formatCurrency(Math.abs(dif))}`}</p>}
        <label className="field-label" htmlFor="cx-nota">{dif ? "Motivo da diferença" : <>Observação <small>(opcional)</small></>}</label>
        <input id="cx-nota" className="input" maxLength={400} value={nota} onChange={(e) => setNota(e.target.value)} required={Boolean(dif)} />
        {err && <div className="auth-error" role="alert">{err}</div>}
        <div className="at-modal-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Lock size={15} /> {busy ? "Fechando..." : "Fechar caixa"}</button>
        </div>
      </form>
    </Janela>
  );
};

export const AdminCaixa: React.FC<{ clinicId?: string; abrir?: string | null; cobrir?: boolean }> = ({ clinicId, abrir, cobrir }) => {
  const [coberto, setCoberto] = useState(Boolean(cobrir));
  /** Valores cobertos: para quem atende com a tela virada para o cliente. */
  const moeda = (cents: number) => (coberto ? "R$ ••••" : formatCurrency(cents));
  const [est, setEst] = useState<CaixaEstado | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [janela, setJanela] = useState<CaixaTipo | "fechar" | "vender" | "vendas" | "abertas" | "ajustes" | null>(null);
  const [venda, setVenda] = useState("");
  const [anterior, setAnterior] = useState("");
  const [troco, setTroco] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [orcamento, setOrcamento] = useState("");
  const carregar = useCallback(async () => {
    try {
      setEst(await api.caixa.estado());
    } catch (e) {
      setAviso({ ok: false, texto: erroTexto(e, "Não foi possível abrir o caixa.") });
    }
  }, []);
  useEffect(() => {
    void carregar();
    const t = window.setInterval(() => void carregar(), 60000);
    return () => window.clearInterval(t);
  }, [carregar, clinicId]);

  // Vem do botão + do celular: /admin/caixa/lancar.
  useEffect(() => {
    if (!abrir || !est) return;
    if (abrir === "lancar") {
      if (est.caixa) setJanela("entrada");
      else setAviso({ ok: false, texto: "Abra o caixa primeiro para lançar." });
    }
    // Vem do orçamento (ficha ou relatório): /admin/caixa/orcamento-<id>.
    if (abrir.startsWith("orcamento-")) {
      setOrcamento(abrir.slice(10));
      if (!est.caixa) setAviso({ ok: false, texto: "Abra o caixa primeiro. A venda do orçamento aparece em seguida." });
    }
    navigate("/admin/caixa", { replace: true });
  }, [abrir, est]);

  const pronto = (e: CaixaEstado, texto: string) => {
    setEst(e);
    setJanela(null);
    setVenda("");
    setAnterior("");
    setAviso({ ok: true, texto });
  };
  const agir = async (fn: () => Promise<CaixaEstado>, texto: string) => {
    setBusy(true);
    try {
      pronto(await fn(), texto);
    } catch (e) {
      setAviso({ ok: false, texto: erroTexto(e, "Não foi possível concluir.") });
    } finally {
      setBusy(false);
    }
  };

  const cx = est?.caixa;
  const trocoTexto = troco ?? (est?.ultimoContadoCents ? deCentavos(est.ultimoContadoCents) : "0,00");
  const formas = cx ? [...new Set(["dinheiro", "pix", "cartao_debito", "cartao_credito", ...Object.keys(cx.porForma)])] : [];

  return (
    <div className="cx">
      <div className="page-head">
        <div>
          <h1 className="page-title">Caixa</h1>
          <p className="page-sub">{cx ? `Aberto em ${dataHora(cx.openedAt)} por ${cx.openedBy}.` : "Abra com o troco, lance o que entra e sai, e confira a gaveta no fim do dia."}</p>
        </div>
        {est && (
          <div className="page-actions" data-ajuda="caixa-acoes">
            <button type="button" className="btn btn-ghost" aria-pressed={coberto} onClick={() => setCoberto(!coberto)}>{coberto ? <Eye size={15} /> : <EyeOff size={15} />} {coberto ? "Mostrar valores" : "Esconder valores"}</button>
            {est.gestao && <button type="button" className="btn btn-secondary" onClick={() => setJanela("ajustes")}><Settings2 size={15} /> Ajustes</button>}
            <button type="button" className="btn btn-secondary" onClick={() => setJanela("vendas")}><ListChecks size={15} /> Vendas</button>
            {cx && (
              <>
                <button type="button" className="btn btn-secondary" onClick={() => setJanela("fechar")}><Lock size={15} /> Fechar caixa</button>
                <button type="button" className="btn btn-secondary" onClick={() => setJanela("entrada")}><Plus size={15} /> Lançar</button>
                <button type="button" className="btn btn-primary" onClick={() => setJanela("vender")}><ShoppingBag size={15} /> Vender</button>
              </>
            )}
          </div>
        )}
      </div>

      {aviso && (
        <div className={`fin-notice is-${aviso.ok ? "ok" : "err"}`} role={aviso.ok ? "status" : "alert"}>
          <span>{aviso.texto}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
        </div>
      )}

      {est && est.emAberto.n > 0 && (
        <button type="button" className={`cx-abertas${est.emAberto.vencidas ? " is-venceu" : ""}`} onClick={() => setJanela("abertas")}>
          <span><strong>{est.emAberto.n} {est.emAberto.n === 1 ? "venda em aberto" : "vendas em aberto"}</strong>{est.emAberto.vencidas > 0 && ` · ${est.emAberto.vencidas} ${est.emAberto.vencidas === 1 ? "vencida" : "vencidas"}`}</span>
          <b className="mono">{moeda(est.emAberto.cents)}</b>
        </button>
      )}

      {!est && !aviso && <div className="panel">Carregando o caixa...</div>}

      {est && !cx && (
        <form
          className="panel cx-abrir"
          data-ajuda="caixa-saldo"
          onSubmit={(e) => {
            e.preventDefault();
            const v = valorOuNulo(trocoTexto);
            if (v === null) return setAviso({ ok: false, texto: "Digite quanto tem de troco na gaveta (pode ser 0,00)." });
            void agir(() => api.caixa.abrir({ openingCents: v }), "Caixa aberto. Bom trabalho!");
            setTroco(null);
          }}
        >
          <LockOpen size={26} aria-hidden="true" />
          <h2>O caixa está fechado</h2>
          <p>Conte o dinheiro que já está na gaveta para dar troco.</p>
          <label className="field-label" htmlFor="cx-troco">Troco na gaveta (R$)</label>
          <input id="cx-troco" className="input mono" inputMode="decimal" value={trocoTexto} onChange={(e) => setTroco(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={busy}>Abrir caixa</button>
        </form>
      )}

      {cx && (
        <>
          {cx.deOutroDia && <div className="cx-alerta" role="alert">Este caixa ficou aberto desde {diaBr(cx.openedAt)}. Confira a gaveta e feche antes de começar o dia.</div>}
          <div className="cx-topo">
            <section className="panel cx-saldo" data-ajuda="caixa-saldo" aria-label="Dinheiro na gaveta">
              <span>Dinheiro na gaveta</span>
              <strong className="mono">{moeda(cx.gavetaCents)}</strong>
              <dl>
                <div><dt>Troco inicial</dt><dd className="mono">{moeda(cx.openingCents)}</dd></div>
                <div><dt>Entrou em dinheiro</dt><dd className="mono">{moeda(cx.porForma.dinheiro || 0)}</dd></div>
                <div><dt>Reforços</dt><dd className="mono">{moeda(cx.reforcoCents)}</dd></div>
                <div><dt>Sangrias</dt><dd className="mono">{moeda(-cx.sangriaCents)}</dd></div>
                <div><dt>Despesas (todas as formas)</dt><dd className="mono">{moeda(-cx.despesaCents)}</dd></div>
              </dl>
            </section>
            <section className="panel cx-entradas" data-ajuda="caixa-formas" aria-label="Entradas por forma de pagamento">
              <span>Recebido neste caixa</span>
              <strong className="mono">{moeda(cx.entradasCents)}</strong>
              <ul>
                {formas.map((m) => (
                  <li key={m} className={cx.porForma[m] ? "is-on" : ""}><span>{nomeDaForma(m)}</span><b className="mono">{moeda(cx.porForma[m] || 0)}</b></li>
                ))}
              </ul>
              <dl>
                <div><dt>Vendas e atendimentos</dt><dd className="mono">{cx.nVendas}</dd></div>
                <div><dt>Valor médio</dt><dd className="mono">{moeda(cx.ticketCents)}</dd></div>
                {Boolean(cx.taxasCents) && <div><dt>Depois das taxas</dt><dd className="mono">{moeda(cx.entradasCents - (cx.taxasCents || 0))}</dd></div>}
              </dl>
              <button type="button" className="btn btn-secondary" onClick={() => navigate("/admin/atendimentos")}>Receber um atendimento</button>
            </section>
          </div>

          <section className="panel cx-lista" aria-label="Movimento do caixa">
            <h2>Movimento</h2>
            {cx.itens.length === 0 ? (
              <p className="cx-vazio">Nada entrou nem saiu ainda. O que for recebido nos atendimentos aparece aqui sozinho.</p>
            ) : (
              <ul>
                {cx.itens.map((i) => {
                  const t = TIPO[i.kind];
                  return (
                    <li key={i.id}>
                      <span className="mono cx-hora">{i.dia !== cx.itens[0].dia ? `${diaBr(i.dia).slice(0, 5)} ` : ""}{i.hora}</span>
                      <span className="cx-quem">
                        {i.vendaId ? <button type="button" className="cx-link" onClick={() => setVenda(i.vendaId as string)} aria-label={`Ver a venda: ${i.texto}`}>{i.texto}</button> : <strong>{i.texto}</strong>}
                        <small>{[i.recebimento ? "Parte de uma venda" : i.vendaId ? "Venda" : i.kind === "entrada" && !i.moveId ? "Recebimento" : t.titulo, i.detalhe, t.sinal && (i.kind === "entrada" || i.kind === "despesa") ? `${nomeDaForma(i.method)}${i.parcelas && i.parcelas > 1 ? ` ${i.parcelas}x` : ""}` : "", i.por].filter(Boolean).join(" · ")}</small>
                      </span>
                      <strong className={`mono cx-v ${t.sinal === "-" ? "is-sai" : "is-entra"}`}>{t.sinal === "-" ? "−" : "+"} {moeda(i.amountCents)}</strong>
                      {i.moveId ? (
                        <button type="button" className="pulso-icon-btn" disabled={busy} title="Desfazer" aria-label={`Desfazer ${t.titulo.toLowerCase()} de ${moeda(i.amountCents)}: ${i.texto}`} onClick={() => window.confirm(i.recebimento ? "Desfazer este recebimento? O valor volta a ficar em aberto na venda." : i.vendaId ? "Desfazer a venda inteira? Todos os pagamentos dela saem do caixa e os produtos voltam para o estoque." : `Desfazer "${i.texto}"? O valor sai do caixa${i.kind === "entrada" || i.kind === "despesa" ? " e do Financeiro" : ""}.`) && void agir(() => api.caixa.desfazer(i.moveId as string), i.recebimento ? "Recebimento desfeito. O valor voltou para as vendas em aberto." : i.vendaId ? "Venda desfeita." : "Lançamento desfeito.")}>
                          <Undo2 size={16} />
                        </button>
                      ) : <span />}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      {est && est.historico.length > 0 && (
        <section className="panel cx-hist" aria-label="Fechamentos anteriores">
          <h2>Fechamentos anteriores</h2>
          <ul>
            {est.historico.map((h) => {
              const dif = h.countedCents - h.expectedCents;
              return (
                <li key={h.id}>
                  <span className="cx-quem"><button type="button" className="cx-link" onClick={() => setAnterior(h.id)} aria-label={`Ver o caixa fechado em ${dataHora(h.closedAt)}`}>{dataHora(h.closedAt)}</button><small>Fechado por {h.closedBy}{h.note ? ` · ${h.note}` : ""}</small></span>
                  <span className="cx-hist-n"><small>Recebido</small><b className="mono">{moeda(h.incomeCents)}</b></span>
                  <span className="cx-hist-n"><small>Gaveta</small><b className="mono">{moeda(h.countedCents)}</b></span>
                  <span className={`badge ${dif === 0 ? "badge-ok" : "badge-warn"}`}>{dif === 0 ? "Bateu" : `${dif > 0 ? "Sobrou" : "Faltou"} ${moeda(Math.abs(dif))}`}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(janela === "vendas" || janela === "abertas") && !venda && <VendasLista emAberto={janela === "abertas"} onVer={setVenda} onClose={() => setJanela(null)} />}
      {janela === "ajustes" && <AjustesVenda onClose={() => setJanela(null)} onSalvo={(texto) => { setJanela(null); setAviso({ ok: true, texto }); }} />}
      {anterior && !venda && est && <CaixaFechado id={anterior} podeReabrir={!cx && est.historico[0]?.id === anterior} onVer={setVenda} onClose={() => setAnterior("")} onSalvo={pronto} />}
      {venda && <VendaVer id={venda} caixaDesde={cx?.openedAt || null} onClose={() => setVenda("")} onSalvo={pronto} />}
      {cx && janela && janela in TIPO && <NovoLancamento inicial={janela as CaixaTipo} onClose={() => setJanela(null)} onSalvo={pronto} />}
      {cx && janela === "vender" && <Venda onClose={() => setJanela(null)} onSalvo={pronto} />}
      {cx && orcamento && <VendaOrcamento id={orcamento} onClose={() => setOrcamento("")} onSalvo={(e, t) => { setOrcamento(""); pronto(e, t); }} />}
      {cx && janela === "fechar" && <Fechar esperado={cx.gavetaCents} onClose={() => setJanela(null)} onSalvo={pronto} />}
    </div>
  );
};
