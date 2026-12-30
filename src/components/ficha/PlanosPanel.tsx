import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ApagarRegistro } from "../ApagarRegistro";
import { Check, Copy, Loader2, Plus, Printer, QrCode, ShoppingBag, Undo2, X } from "lucide-react";
import { api, formatCurrency, type Plano, type PlanoVendido } from "../../lib/api";
import { diaBr, erroTexto, paraCentavos } from "../../lib/estetica";
import { nomeDaForma } from "../../lib/pagamento";
import { imprimirPlano } from "../../lib/ficha-a4";
import { FormaPagamento, ReceberComo } from "../FormaPagamento";

const STATUS: Record<PlanoVendido["status"], { l: string; c: string }> = {
  ativo: { l: "Ativo", c: "badge-ok" },
  concluido: { l: "Concluído", c: "badge-info" },
  vencido: { l: "Vencido", c: "badge-warn" },
  cancelado: { l: "Cancelado", c: "badge-neutral" },
};
const hojeLocal = () => new Date().toLocaleDateString("en-CA");

/** Venda de um plano para um paciente: desconto, voucher, parcelas e forma de pagamento. */
export const VenderPlano: React.FC<{ patientId: string; planoInicial?: string; onClose: () => void; onDone: (v: PlanoVendido) => void }> = ({ patientId, planoInicial, onClose, onDone }) => {
  const [planos, setPlanos] = useState<Plano[] | null>(null);
  const [planId, setPlanId] = useState(planoInicial || "");
  const [desconto, setDesconto] = useState("");
  const [codigo, setCodigo] = useState("");
  const [voucher, setVoucher] = useState<{ title: string; discountCents: number; code: string; base: number } | null>(null);
  const [parcelas, setParcelas] = useState(1);
  const [metodo, setMetodo] = useState("pix");
  const [primeira, setPrimeira] = useState(hojeLocal);
  const [paga, setPaga] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.planos.listar().then((r) => {
      setPlanos(r.planos);
      setPlanId((id) => id || r.planos[0]?.id || "");
    }).catch((e) => { setErr(erroTexto(e, "Não foi possível carregar os planos.")); setPlanos([]); });
  }, []);

  const plano = planos?.find((p) => p.id === planId);
  const base = Math.max(0, (plano?.priceCents || 0) - paraCentavos(desconto));
  // Mudou o preço depois de conferir: o desconto do voucher precisa ser recalculado.
  const valido = voucher && voucher.base === base ? voucher : null;
  const final = Math.max(0, base - (valido?.discountCents || 0));
  useEffect(() => setParcelas((n) => Math.min(n, plano?.maxInstallments || 1)), [plano]);

  const conferir = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api.vouchers.conferir({ code: codigo.trim(), patientId, baseCents: base });
      setVoucher({ title: r.title, discountCents: r.discountCents, code: codigo.trim(), base });
    } catch (e) {
      setVoucher(null);
      setErr(erroTexto(e, "Não deu para conferir o voucher."));
    } finally {
      setBusy(false);
    }
  };
  const vender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plano) return;
    if (codigo.trim() && !valido) return setErr("Confira o voucher antes de vender, ou apague o código.");
    setBusy(true);
    setErr("");
    try {
      const { venda } = await api.planos.vender({ patientId, planId: plano.id, discountCents: paraCentavos(desconto), voucherCode: valido?.code, installments: parcelas, method: metodo, firstDue: primeira, firstPaid: paga });
      onDone(venda);
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível vender o plano."));
      setBusy(false);
    }
  };

  if (planos === null) return <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>;
  if (!planos.length) return <p className="es-caixa">{err || "Nada à venda. A gestão cria em Planos ou em Pacotes."}</p>;
  return (
    <form className="es-caixa" onSubmit={vender}>
      <div className="es-campos">
        <div className="es-campo es-largo">
          <label className="field-label" htmlFor="vp-plano">Plano ou pacote</label>
          <select id="vp-plano" className="select" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            {(["plano", "pacote"] as const).map((k) => {
              const l = planos.filter((p) => p.kind === k);
              return l.length > 0 && <optgroup key={k} label={k === "plano" ? "Planos" : "Pacotes"}>{l.map((p) => <option key={p.id} value={p.id}>{p.name} · {formatCurrency(p.priceCents)}</option>)}</optgroup>;
            })}
          </select>
          {plano && <span className="field-hint">{plano.items.map((i) => `${i.sessions}× ${i.name}`).join(" + ")}{plano.validityDays ? ` · vale ${plano.validityDays} dias` : " · sem prazo"}</span>}
        </div>
        <div className="es-campo">
          <label className="field-label" htmlFor="vp-desc">Desconto (R$)</label>
          <input id="vp-desc" className="input mono" inputMode="decimal" placeholder="0,00" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
        </div>
        <div className="es-campo">
          <label className="field-label" htmlFor="vp-cod">Voucher</label>
          <div className="es-junto">
            <input id="vp-cod" className="input mono" placeholder="Código" value={codigo} onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setVoucher(null); }} />
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy || codigo.trim().length < 4} onClick={() => void conferir()}>Conferir</button>
          </div>
          {valido && <span className="field-hint">{valido.title}: menos {formatCurrency(valido.discountCents)}</span>}
        </div>
        <div className="es-campo">
          <label className="field-label" htmlFor="vp-parc">Parcelas</label>
          <select id="vp-parc" className="select" value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
            {Array.from({ length: plano?.maxInstallments || 1 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}x de {formatCurrency(Math.round(final / n))}</option>)}
          </select>
        </div>
        <div className="es-campo">
          <label className="field-label" htmlFor="vp-prim">Primeiro vencimento</label>
          <input id="vp-prim" type="date" className="input" value={primeira} onChange={(e) => setPrimeira(e.target.value)} required />
        </div>
      </div>
      <FormaPagamento valor={metodo} onChange={setMetodo} comTransferencia />
      <label className="es-check"><input type="checkbox" checked={paga} onChange={(e) => setPaga(e.target.checked)} /> A primeira parcela já foi paga</label>
      <p className="es-total">Total: <strong className="mono">{formatCurrency(final)}</strong></p>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <div className="asp-linha">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !plano}>{busy ? <Loader2 size={15} className="wa-spin" /> : <ShoppingBag size={15} />} Vender</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  );
};

/** Planos do paciente: sessões usadas e restantes, parcelas e venda. */
export const PlanosPanel: React.FC<{ patientId: string; appointmentId?: string; canMoney: boolean; isGestao: boolean; onChanged?: () => void }> = ({ patientId, appointmentId, canMoney, isGestao, onChanged }) => {
  const [vendas, setVendas] = useState<PlanoVendido[] | null>(null);
  const [vendendo, setVendendo] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [pix, setPix] = useState<{ tx: string; payload: string; qrDataUrl: string; amountCents: number } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [receber, setReceber] = useState<{ venda: string; tx: PlanoVendido["installments"][number] } | null>(null);

  const load = useCallback(async () => {
    try {
      setVendas((await api.planos.vendas(patientId)).vendas);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar os planos."));
      setVendas((v) => v || []);
    }
  }, [patientId]);
  useEffect(() => {
    setVendas(null);
    setVendendo(false);
    setPix(null);
    void load();
  }, [load]);

  const fazer = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
      await load();
      onChanged?.();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const ordenadas = useMemo(() => [...(vendas || [])].sort((a, b) => Number(b.status === "ativo") - Number(a.status === "ativo")), [vendas]);

  return (
    <section className="p360-section" aria-label="Planos do paciente">
      <div className="asp-topo">
        <div>
          <h3>Planos e pacotes</h3>
          <p>Sessões compradas, usadas e o que falta pagar.</p>
        </div>
        {canMoney && !vendendo && <button type="button" className="btn btn-primary btn-sm" onClick={() => setVendendo(true)}><Plus size={14} /> Vender plano ou pacote</button>}
      </div>
      {vendendo && <VenderPlano patientId={patientId} onClose={() => setVendendo(false)} onDone={() => { setVendendo(false); void load(); onChanged?.(); }} />}
      {err && <p className="anx-err" role="alert">{err}</p>}

      {vendas === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : ordenadas.length === 0 ? (
        !vendendo && <p className="asp-vazio">Este paciente não tem planos nem pacotes.</p>
      ) : (
        <ul className="es-lista">
          {ordenadas.map((v) => (
            <li key={v.id} className="es-card es-card-corpo">
              <div className="es-linha-topo">
                <span className="es-card-nome">
                  <strong>{v.name}</strong>
                  <span>
                    Vendido em {diaBr(v.startsOn)} por {v.soldBy} · {v.expiresOn ? `vale até ${diaBr(v.expiresOn)}` : "sem prazo"}
                    {v.status === "cancelado" && v.cancelReason ? ` · cancelado: ${v.cancelReason}` : ""}
                  </span>
                </span>
                <span className={`badge ${STATUS[v.status].c}`}>{STATUS[v.status].l}</span>
              </div>

              {v.items.map((i) => (
                <div key={i.id} className="es-sessoes">
                  <div className="es-sessoes-txt">
                    <strong>{i.name}</strong>
                    <span>{i.usadas} de {i.sessions} usadas · {i.restantes === 1 ? "resta 1" : `restam ${i.restantes}`}</span>
                    <span className="es-barra" aria-hidden="true"><span style={{ width: `${(i.usadas / Math.max(1, i.sessions)) * 100}%` }} /></span>
                  </div>
                  {v.status === "ativo" && i.restantes > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        if (window.confirm(`Usar 1 sessão de ${i.name}${appointmentId ? " neste atendimento" : " com a data de hoje"}?`)) void fazer(v.id, () => api.planos.usar(v.id, { itemId: i.id, appointmentId }));
                      }}
                    >
                      <Check size={14} /> Usar sessão
                    </button>
                  )}
                </div>
              ))}

              {v.sessions.some((s) => s.valid) && (
                <details className="es-det">
                  <summary>Sessões usadas</summary>
                  <ul className="es-linhas">
                    {v.sessions.filter((s) => s.valid).map((s) => (
                      <li key={s.id}>
                        <span>{diaBr(s.usedOn)} · {v.items.find((i) => i.id === s.itemId)?.name} · {s.usedBy}</span>
                        {v.status !== "cancelado" && (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => { if (window.confirm("Devolver esta sessão ao plano?")) void fazer(v.id, () => api.planos.desfazer(v.id, s.id)); }}>
                            <Undo2 size={14} /> Desfazer
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {canMoney && (
                <details className="es-det" open={v.installments.some((t) => t.status === "pending")}>
                  <summary>Pagamento: {formatCurrency(v.paidCents)} de {formatCurrency(v.finalCents)}{v.discountCents ? ` (desconto de ${formatCurrency(v.discountCents)})` : ""}</summary>
                  {v.naVenda && <p className="field-hint">Pago em uma venda do orçamento. O que falta receber está em Caixa › Vendas.</p>}
                  <ul className="es-linhas">
                    {v.installments.filter((t) => t.status !== "cancelled").map((t) => (
                      <li key={t.id}>
                        <span>
                          <strong className="mono">{formatCurrency(t.amountCents)}</strong> · {t.status === "paid" ? `pago em ${diaBr(t.paidAt)} · ${nomeDaForma(t.method)}` : `vence ${diaBr(t.dueDate)}`}
                          {t.status === "pending" && t.dueDate && t.dueDate.slice(0, 10) < hojeLocal() && <span className="badge badge-err"> atrasada</span>}
                        </span>
                        {t.status === "pending" && (
                          <span className="asp-linha">
                            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => void fazer(v.id, async () => { setCopiado(false); setPix({ tx: t.id, ...(await api.planos.pix(v.id, t.id)) }); })}><QrCode size={14} /> Pix</button>
                            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => setReceber({ venda: v.id, tx: t })}>Recebi</button>
                          </span>
                        )}
                        {pix?.tx === t.id && t.status === "pending" && (
                          <div className="es-pix">
                            <img src={pix.qrDataUrl} alt={`QR Code do Pix de ${formatCurrency(pix.amountCents)}`} width={180} height={180} />
                            <div>
                              <code className="pg-pix-code">{pix.payload}</code>
                              <div className="asp-linha">
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(pix.payload).then(() => setCopiado(true), () => undefined)}><Copy size={14} /> {copiado ? "Copiado" : "Copiar"}</button>
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPix(null)}><X size={14} /> Fechar</button>
                              </div>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="asp-linha"><button type="button" className="btn btn-secondary btn-sm" onClick={() => !imprimirPlano(v, canMoney) && setErr("O navegador bloqueou a janela. Libere os pop-ups do sistema.")}><Printer size={14} /> Ver em PDF</button><ApagarRegistro tipo="plano" id={v.id} nome={v.name} texto onApagado={() => { void load(); onChanged?.(); }} /></div>
              {isGestao && v.status !== "cancelado" && (
                <div className="asp-linha">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      const d = window.prompt("Nova validade (dia/mês/ano). Deixe vazio para ficar sem prazo.", diaBr(v.expiresOn));
                      if (d === null) return;
                      const m = d.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
                      if (d.trim() && !m) return setErr("Escreva a data assim: 31/12/2027.");
                      void fazer(v.id, () => api.planos.validade(v.id, m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""));
                    }}
                  >
                    Mudar validade
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      const motivo = window.prompt("Por que o plano está sendo cancelado? As parcelas em aberto são canceladas; o que já foi pago continua no caixa.");
                      if (motivo) void fazer(v.id, () => api.planos.cancelar(v.id, motivo));
                    }}
                  >
                    Cancelar plano
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {receber && (
        <ReceberComo
          titulo={receber.tx.description}
          valorCents={receber.tx.amountCents}
          sugestao={receber.tx.method}
          onFechar={() => setReceber(null)}
          onConfirmar={async (m) => {
            const r = receber;
            setReceber(null);
            await fazer(r.venda, () => api.planos.recebido(r.venda, r.tx.id, m));
          }}
        />
      )}
    </section>
  );
};

