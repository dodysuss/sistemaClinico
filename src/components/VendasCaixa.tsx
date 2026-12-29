import React, { useCallback, useEffect, useState } from "react";
import { ApagarRegistro } from "./ApagarRegistro";
import { ArrowDown, ArrowUp, Loader2, Plus, Undo2 } from "lucide-react";
import { api, formatCurrency, type AjustesDaVenda, type CaixaAnterior, type CaixaEstado, type CampoDaVenda, type VendaDetalhe, type VendaResumo } from "../lib/api";
import { dataHora, diaBr, erroTexto, hojeSp, maisDias } from "../lib/estetica";
import { nomeDaForma } from "../lib/pagamento";
import { Campo, Formulario } from "./Formulario";
import { Janela } from "./Janela";
import { PAGAMENTO_INICIAL, Pagamentos, paraEnviar, valoresPagos } from "./Pagamentos";

type Salvo = (e: CaixaEstado, texto: string) => void;
const Carregando = () => <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>;

const Situacao: React.FC<{ v: VendaResumo }> = ({ v }) => {
  if (v.desfeita) return <span className="badge">Desfeita</span>;
  if (!v.faltaCents) return <span className="badge badge-ok">Paga</span>;
  const venceu = Boolean(v.vence && v.vence < hojeSp());
  return <span className="badge badge-warn">{venceu ? "Venceu" : "Vence"} {diaBr(v.vence).slice(0, 5)}</span>;
};

/** Vendas em aberto e vendas por período. */
export const VendasLista: React.FC<{ emAberto: boolean; onVer: (id: string) => void; onClose: () => void }> = ({ emAberto, onVer, onClose }) => {
  const [abertas, setAbertas] = useState(emAberto);
  const [de, setDe] = useState(() => maisDias(hojeSp(), -30));
  const [ate, setAte] = useState(hojeSp);
  const [lista, setLista] = useState<VendaResumo[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let vivo = true;
    setErr("");
    api.caixa.vendas(abertas ? { abertas: "1" } : { de, ate }).then((r) => vivo && setLista(r.vendas), (e) => { if (vivo) { setLista([]); setErr(erroTexto(e, "Não foi possível carregar as vendas.")); } });
    return () => { vivo = false; };
  }, [abertas, de, ate]);
  return (
    <Janela titulo="Vendas" larga onClose={onClose}>
      <div className="at-modal-body">
        <div className="cx-tipos is-2" role="radiogroup" aria-label="Quais vendas">
          {([[true, "Em aberto"], [false, "Todas"]] as const).map(([v, l]) => <button key={l} type="button" role="radio" aria-checked={abertas === v} className={abertas === v ? "is-on" : ""} onClick={() => { setLista(null); setAbertas(v); }}>{l}</button>)}
        </div>
        {!abertas && (
          <div className="es-campos">
            <Campo id="vl-de" label="De"><input id="vl-de" className="input" type="date" max={ate} value={de} onChange={(e) => e.target.value && setDe(e.target.value)} /></Campo>
            <Campo id="vl-ate" label="Até"><input id="vl-ate" className="input" type="date" min={de} value={ate} onChange={(e) => e.target.value && setAte(e.target.value)} /></Campo>
          </div>
        )}
        {err && <div className="auth-error" role="alert">{err}</div>}
        {!lista ? <Carregando /> : lista.length === 0 ? !err && <p className="asp-vazio">{abertas ? "Nenhuma venda em aberto." : "Nenhuma venda neste período."}</p> : (
          <ul className="cx-vendas">
            {lista.map((v) => (
              <li key={v.id}>
                <button type="button" onClick={() => onVer(v.id)}>
                  <span className="cx-quem"><strong>{v.paciente || "Sem paciente"}</strong><small>{diaBr(v.dia).slice(0, 5)} · {v.texto}</small></span>
                  <span className="cx-vendas-v"><b className="mono">{formatCurrency(v.faltaCents || v.totalCents)}</b><Situacao v={v} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {lista && lista.length > 0 && <p className="field-hint">{lista.length} {lista.length === 1 ? "venda" : "vendas"} · {abertas ? `faltam ${formatCurrency(lista.reduce((n, v) => n + v.faltaCents, 0))}` : formatCurrency(lista.filter((v) => !v.desfeita).reduce((n, v) => n + v.totalCents, 0))}</p>}
      </div>
    </Janela>
  );
};

/** Detalhes da venda: itens, campos, pagamentos, receber o que falta e desfazer. */
export const VendaVer: React.FC<{ id: string; caixaDesde: string | null; onClose: () => void; onSalvo: Salvo }> = ({ id, caixaDesde, onClose, onSalvo }) => {
  const hoje = hojeSp();
  const [v, setV] = useState<VendaDetalhe | null>(null);
  const [recebendo, setRecebendo] = useState(false);
  const [pagos, setPagos] = useState(PAGAMENTO_INICIAL);
  const [parte, setParte] = useState(false);
  const [vence, setVence] = useState("");
  const [pagoEm, setPagoEm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api.caixa.venda(id).then((r) => { setV(r.venda); setVence(r.venda.vence && r.venda.vence >= hojeSp() ? r.venda.vence : maisDias(hojeSp(), 30)); }, (e) => setErr(erroTexto(e, "Não foi possível abrir a venda.")));
  }, [id]);
  const agir = async (fn: () => Promise<CaixaEstado>, texto: (r: CaixaEstado) => string) => {
    setBusy(true);
    setErr("");
    try {
      const r = await fn();
      onSalvo(r, texto(r));
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível concluir."));
      setBusy(false);
    }
  };
  const valores = valoresPagos(pagos, v?.faltaCents || 0, parte);
  const recebe = valores.reduce((n, x) => n + x, 0);
  const resta = (v?.faltaCents || 0) - recebe;
  const receber = (e: React.FormEvent) => {
    e.preventDefault();
    if (recebe <= 0 || resta < 0 || (!parte && valores.some((x) => x <= 0))) return setErr("Confira quanto foi pago em cada forma.");
    void agir(() => api.caixa.receber(id, { pagamentos: paraEnviar(pagos, valores, pagoEm, hoje), vence: resta > 0 ? vence : undefined }), () => (resta > 0 ? `Recebido ${formatCurrency(recebe)}. Ainda faltam ${formatCurrency(resta)}.` : `Recebido ${formatCurrency(recebe)}. Venda paga.`));
  };
  const deOutroCaixa = Boolean(v && caixaDesde && v.em < caixaDesde);
  const desfazer = () => window.confirm(`Desfazer a venda inteira? Os pagamentos saem do Financeiro, os produtos voltam para o estoque e os atendimentos voltam a ficar sem pagar.${deOutroCaixa ? " Se devolver dinheiro da gaveta agora, lance também uma sangria." : ""}`) && void agir(() => api.caixa.desfazerVenda(id), () => "Venda desfeita.");
  return (
    <Janela titulo={v?.paciente || "Venda"} sub={v ? `${dataHora(v.em)} · registrada por ${v.por}` : undefined} larga onClose={onClose}>
      <form className="at-modal-body" onSubmit={receber}>
        {!v ? !err && <Carregando /> : (
          <>
            <ul className="cx-det" aria-label="Itens">
              {v.itens.map((i, n) => (
                <li key={n}>
                  <span className="cx-quem"><strong>{i.qty > 1 ? `${i.qty}x ` : ""}{i.name}</strong><small>{[i.profissional, i.preco !== i.lista ? `preço mudado de ${formatCurrency(i.lista)} para ${formatCurrency(i.preco)}` : ""].filter(Boolean).join(" · ")}</small></span>
                  <b className="mono">{formatCurrency(i.netCents)}</b>
                </li>
              ))}
            </ul>
            <dl className="vd-soma">
              {v.descontoCents > 0 && <div><dt>Desconto dado</dt><dd className="mono">{formatCurrency(v.descontoCents)}</dd></div>}
              <div><dt>Total</dt><dd className="mono">{formatCurrency(v.totalCents)}</dd></div>
            </dl>
            {v.campos.length > 0 && <dl className="vd-soma" aria-label="Campos da venda">{v.campos.map((c) => <div key={c.id}><dt>{c.name}</dt><dd>{c.type === "data" ? diaBr(c.value) : c.value}</dd></div>)}</dl>}
            <h3>Pagamentos</h3>
            <ul className="cx-det" aria-label="Pagamentos">
              {v.pagamentos.map((p, n) => <li key={n}><span className="cx-quem"><strong>{nomeDaForma(p.method)}{p.parcelas > 1 ? ` em ${p.parcelas}x` : ""}</strong><small>{dataHora(p.em)}</small></span><b className="mono">{formatCurrency(p.amountCents)}</b></li>)}
              {v.pagamentos.length === 0 && <li className="asp-vazio">{v.desfeita ? "Venda desfeita." : "Nada recebido ainda."}</li>}
              {v.faltaCents > 0 && <li><span className="cx-quem"><strong>Falta receber</strong><small>Para {diaBr(v.vence)}</small></span><b className="mono cx-falta">{formatCurrency(v.faltaCents)}</b></li>}
            </ul>
            {recebendo && (
              <>
                <h3>Receber agora</h3>
                <label className="et-check"><input type="checkbox" checked={parte} onChange={(e) => setParte(e.target.checked)} /> Receber só uma parte</label>
                <Pagamentos pagos={pagos} onChange={setPagos} total={v.faltaCents} livre={parte} />
                <div className="es-campos">
                  {parte && resta > 0 && <Campo id="vv-vence" label={`Restam ${formatCurrency(resta)}, para`}><input id="vv-vence" className="input" type="date" min={hoje} required value={vence} onChange={(e) => setVence(e.target.value)} /></Campo>}
                  <Campo id="vv-dia" label="Dia em que recebeu"><input id="vv-dia" className="input" type="date" min={maisDias(hoje, -90)} max={hoje} value={pagoEm || hoje} onChange={(e) => setPagoEm(e.target.value)} /></Campo>
                </div>
              </>
            )}
          </>
        )}
        {err && <div className="auth-error" role="alert">{err}</div>}
        <footer className="at-modal-foot cx-rodape">
          {v && !recebendo && <ApagarRegistro tipo="venda" id={id} nome="venda" texto className="btn btn-ghost" onApagado={() => void agir(() => api.caixa.estado(), () => "Venda apagada. Está na lixeira se precisar de volta.")} />}
          {v?.podeDesfazer && !recebendo && <button type="button" className="btn btn-ghost" disabled={busy} onClick={desfazer}><Undo2 size={15} /> Desfazer venda</button>}
          <button type="button" className="btn btn-secondary" onClick={recebendo ? () => setRecebendo(false) : onClose}>{recebendo ? "Voltar" : "Fechar"}</button>
          {/* key separa os dois botões: sem ela, o clique que abre o formulário já o enviaria. */}
          {recebendo && <button key="enviar" type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Registrando..." : `Receber ${formatCurrency(Math.max(0, recebe))}`}</button>}
          {v && v.faltaCents > 0 && !recebendo && <button key="abrir" type="button" className="btn btn-primary" disabled={!caixaDesde} title={caixaDesde ? undefined : "Abra o caixa para receber"} onClick={() => setRecebendo(true)}>{caixaDesde ? "Receber o que falta" : "Abra o caixa para receber"}</button>}
        </footer>
      </form>
    </Janela>
  );
};

const TIPOS: Array<[CampoDaVenda["type"], string]> = [["texto", "Texto"], ["lista", "Lista de opções"], ["numero", "Número"], ["data", "Data"]];

/** Ajustes da gestão: até quanto a recepção dá de desconto e os campos extras da venda. */
export const AjustesVenda: React.FC<{ onClose: () => void; onSalvo: (texto: string) => void }> = ({ onClose, onSalvo }) => {
  const [a, setA] = useState<AjustesDaVenda | null>(null);
  const [limite, setLimite] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    api.caixa.ajustes().then((r) => { setA(r); setLimite(String(r.limiteDesconto).replace(".", ",")); }, (e) => setErr(erroTexto(e, "Não foi possível abrir os ajustes.")));
  }, []);
  if (!a) return <Janela titulo="Ajustes da venda" larga onClose={onClose}><div className="at-modal-body">{err ? <div className="auth-error" role="alert">{err}</div> : <Carregando />}</div></Janela>;
  const campos = (f: (c: CampoDaVenda[]) => CampoDaVenda[]) => setA({ ...a, campos: f(a.campos) });
  const muda = (i: number, x: Partial<CampoDaVenda>) => campos((l) => l.map((c, n) => (n === i ? { ...c, ...x } : c)));
  const mover = (i: number, d: number) => campos((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  return (
    <Formulario titulo="Ajustes da venda" larga botao="Salvar ajustes" onClose={onClose} enviar={async () => {
      await api.caixa.salvarAjustes({ limiteDesconto: Number(limite.replace(",", ".")), campos: a.campos });
      onSalvo("Ajustes da venda salvos.");
    }}>
      <Campo id="av-limite" label="Desconto máximo da recepção (%)" dica="100 deixa sem limite. A gestão não tem limite.">
        <input id="av-limite" className="input mono" inputMode="decimal" required value={limite} onChange={(e) => setLimite(e.target.value.replace(/[^\d.,]/g, "").slice(0, 5))} />
      </Campo>
      <div className="es-largo av-campos">
        <h3>Campos da venda</h3>
        <p className="field-hint">Perguntas que aparecem em toda venda. Não use para dados de saúde: a recepção vê as vendas. Informação de saúde fica no prontuário.</p>
        {a.campos.map((c, i) => (
          <fieldset key={c.id || `novo-${i}`} className={c.active ? "" : "is-off"}>
            <legend>{c.name || "Novo campo"}{c.active ? "" : " (fora de uso)"}</legend>
            <label>Nome<input className="input" maxLength={60} required value={c.name} onChange={(e) => muda(i, { name: e.target.value })} /></label>
            <label>Tipo<select className="select" value={c.type} onChange={(e) => muda(i, { type: e.target.value as CampoDaVenda["type"] })}>{TIPOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {c.type === "lista" && <label className="is-todo">Opções, uma por linha<textarea className="input" rows={3} value={c.options.join("\n")} onChange={(e) => muda(i, { options: e.target.value.split("\n") })} /></label>}
            <div className="is-todo">
              <label className="et-check"><input type="checkbox" checked={c.required} onChange={(e) => muda(i, { required: e.target.checked })} /> Obrigatório</label>
              <span>
                <button type="button" className="pulso-icon-btn" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Subir ${c.name}`}><ArrowUp size={15} /></button>
                <button type="button" className="pulso-icon-btn" disabled={i === a.campos.length - 1} onClick={() => mover(i, 1)} aria-label={`Descer ${c.name}`}><ArrowDown size={15} /></button>
                {c.id ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => muda(i, { active: !c.active })}>{c.active ? "Tirar de uso" : "Voltar a usar"}</button> : <button type="button" className="btn btn-ghost btn-sm" onClick={() => campos((l) => l.filter((_, n) => n !== i))}>Tirar</button>}
              </span>
            </div>
          </fieldset>
        ))}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => campos((l) => [...l, { name: "", type: "texto", options: [], required: false, active: true }])}><Plus size={14} /> Novo campo</button>
      </div>
    </Formulario>
  );
};

/** Resumo de um caixa já fechado; o último pode ser reaberto pela gestão. */
export const CaixaFechado: React.FC<{ id: string; podeReabrir: boolean; onVer: (vendaId: string) => void; onClose: () => void; onSalvo: Salvo }> = ({ id, podeReabrir, onVer, onClose, onSalvo }) => {
  const [c, setC] = useState<CaixaAnterior | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.caixa.anterior(id).then((r) => setC(r.caixa), (e) => setErr(erroTexto(e, "Não foi possível abrir este caixa.")));
  }, [id]);
  const reabrir = useCallback(async () => {
    if (!window.confirm("Reabrir este caixa? A contagem do fechamento é apagada e você vai fechar de novo. Fica registrado na auditoria.")) return;
    setBusy(true);
    try {
      onSalvo(await api.caixa.reabrir(), "Caixa reaberto. Corrija o que faltava e feche de novo.");
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível reabrir."));
      setBusy(false);
    }
  }, [onSalvo]);
  return (
    <Janela titulo="Caixa fechado" sub={c ? `${dataHora(c.openedAt)} a ${dataHora(c.closedAt)} · fechado por ${c.closedBy}` : undefined} larga onClose={onClose}>
      <div className="at-modal-body">
        {!c ? !err && <Carregando /> : (
          <>
            <dl className="vd-soma">
              <div><dt>Recebido</dt><dd className="mono">{formatCurrency(c.entradasCents)}</dd></div>
              <div><dt>Vendas</dt><dd className="mono">{c.nVendas}</dd></div>
              <div><dt>Valor médio</dt><dd className="mono">{formatCurrency(c.ticketCents)}</dd></div>
              <div><dt>Contado na gaveta</dt><dd className="mono">{formatCurrency(c.countedCents)}</dd></div>
              {c.countedCents !== c.expectedCents && <div><dt>Diferença</dt><dd className="mono cx-falta">{formatCurrency(c.countedCents - c.expectedCents)}</dd></div>}
              {c.note && <div><dt>Observação</dt><dd>{c.note}</dd></div>}
            </dl>
            <ul className="cx-det" aria-label="Movimento">
              {c.itens.length === 0 && <li className="asp-vazio">Sem movimento.</li>}
              {c.itens.map((i) => {
                const sai = i.kind === "despesa" || i.kind === "sangria";
                return (
                  <li key={i.id}>
                    <span className="cx-quem">{i.vendaId ? <button type="button" className="cx-link" onClick={() => onVer(i.vendaId as string)}>{i.texto}</button> : <strong>{i.texto}</strong>}<small>{[i.hora, i.detalhe, nomeDaForma(i.method)].filter(Boolean).join(" · ")}</small></span>
                    <b className={`mono cx-v ${sai ? "is-sai" : "is-entra"}`}>{sai ? "−" : "+"} {formatCurrency(i.amountCents)}</b>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {err && <div className="auth-error" role="alert">{err}</div>}
        <footer className="at-modal-foot cx-rodape">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Fechar</button>
          {c && podeReabrir && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void reabrir()}>Reabrir caixa</button>}
        </footer>
      </div>
    </Janela>
  );
};
