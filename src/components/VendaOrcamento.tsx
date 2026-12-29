import React, { useEffect, useState } from "react";
import { api, formatCurrency, type CaixaCatalogo, type CaixaEstado, type OrcamentoParaVender } from "../lib/api";
import { erroTexto, hojeSp, maisDias } from "../lib/estetica";
import { Campo } from "./Formulario";
import { Janela } from "./Janela";
import { PAGAMENTO_INICIAL, Pagamentos, paraEnviar, valoresPagos } from "./Pagamentos";

/** Orçamento aprovado vira venda: mostra o que já foi pago e recebe o que falta. */
export const VendaOrcamento: React.FC<{ id: string; onClose: () => void; onSalvo: (e: CaixaEstado, texto: string) => void }> = ({ id, onClose, onSalvo }) => {
  const hoje = hojeSp();
  const [o, setO] = useState<OrcamentoParaVender | null>(null);
  const [lista, setLista] = useState<CaixaCatalogo["campos"]>([]);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [pagos, setPagos] = useState(PAGAMENTO_INICIAL);
  const [emAberto, setEmAberto] = useState(false);
  const [vence, setVence] = useState(() => maisDias(hoje, 30));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let vivo = true;
    Promise.all([api.caixa.orcamento(id), api.caixa.catalogo()]).then(([x, c]) => { if (vivo) { setO(x); setLista(c.campos); } }, (e) => vivo && setErr(erroTexto(e, "Não foi possível abrir o orçamento.")));
    return () => { vivo = false; };
  }, [id]);
  const falta = o ? o.totalCents - o.jaPagoCents : 0;
  const valores = valoresPagos(pagos, falta, emAberto);
  const recebe = valores.reduce((n, v) => n + v, 0);
  const resta = falta - recebe;
  const vender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!o) return;
    if (falta > 0 && (emAberto ? resta < 0 : valores.some((v) => v <= 0))) return setErr("Confira quanto foi pago em cada forma.");
    setBusy(true);
    setErr("");
    try {
      const r = await api.caixa.venderOrcamento(id, { pagamentos: falta > 0 ? paraEnviar(pagos, valores, "", hoje) : [], emAberto, vence: resta > 0 ? vence : undefined, campos });
      onSalvo(r, r.venda.faltaCents ? `Orçamento de ${o.paciente} virou venda. Ficam ${formatCurrency(r.venda.faltaCents)} a receber.` : `Orçamento de ${o.paciente} virou venda.`);
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível vender."));
      setBusy(false);
    }
  };
  return (
    <Janela titulo="Transformar em venda" sub={o ? `${o.title} · ${o.paciente}` : undefined} larga onClose={onClose}>
      <form className="at-modal-body" onSubmit={vender}>
        {!o ? !err && <p className="asp-vazio">Carregando…</p> : (
          <>
            <ul className="cx-det" aria-label="Itens do orçamento">
              {o.itens.map((i, n) => <li key={n}><span className="cx-quem"><strong>{i.qty > 1 ? `${i.qty}x ` : ""}{i.name}</strong></span><b className="mono">{formatCurrency(i.preco * i.qty)}</b></li>)}
            </ul>
            <dl className="vd-soma">
              {o.descontoCents > 0 && <div><dt>Desconto do orçamento</dt><dd className="mono">− {formatCurrency(o.descontoCents)}</dd></div>}
              <div><dt>Total</dt><dd className="mono">{formatCurrency(o.totalCents)}</dd></div>
              {o.jaPagoCents > 0 && <div><dt>Já pago</dt><dd className="mono">{formatCurrency(o.jaPagoCents)}</dd></div>}
              {o.jaPagoCents > 0 && <div><dt>Falta</dt><dd className="mono">{formatCurrency(falta)}</dd></div>}
            </dl>
            {falta > 0 ? (
              <>
                <h3>Pagamento</h3>
                <label className="et-check"><input type="checkbox" checked={emAberto} onChange={(e) => setEmAberto(e.target.checked)} /> Receber só uma parte ou deixar em aberto</label>
                <Pagamentos pagos={pagos} onChange={setPagos} total={falta} livre={emAberto} />
                {emAberto && resta > 0 && <div className="es-campos"><Campo id="vo-vence" label={`Restam ${formatCurrency(resta)}, para`}><input id="vo-vence" className="input" type="date" min={hoje} required value={vence} onChange={(e) => setVence(e.target.value)} /></Campo></div>}
              </>
            ) : <p className="field-hint">Este orçamento já está todo pago.</p>}
            {lista.length > 0 && (
              <div className="es-campos">
                {lista.filter((c) => c.active !== false).map((c) => (
                  <Campo key={c.id} id={`vo-${c.id}`} label={c.required ? c.name : `${c.name} (opcional)`}>
                    {c.type === "lista"
                      ? <select id={`vo-${c.id}`} className="select" required={c.required} value={campos[c.id as string] || ""} onChange={(e) => setCampos((v) => ({ ...v, [c.id as string]: e.target.value }))}><option value="">Escolha</option>{c.options.map((x) => <option key={x}>{x}</option>)}</select>
                      : <input id={`vo-${c.id}`} className="input" type={c.type === "data" ? "date" : "text"} inputMode={c.type === "numero" ? "decimal" : undefined} maxLength={200} required={c.required} value={campos[c.id as string] || ""} onChange={(e) => setCampos((v) => ({ ...v, [c.id as string]: e.target.value }))} />}
                  </Campo>
                ))}
              </div>
            )}
            <p className="field-hint">A venda não marca horários nem baixa o estoque: isso acontece no atendimento.</p>
          </>
        )}
        {err && <div className="auth-error" role="alert">{err}</div>}
        <div className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !o}>{recebe > 0 ? `Receber ${formatCurrency(recebe)} e vender` : "Vender"}</button>
        </div>
      </form>
    </Janela>
  );
};
