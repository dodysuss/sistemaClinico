import React, { useCallback, useEffect, useState } from "react";
import { ApagarRegistro } from "../components/ApagarRegistro";
import { Copy, Gift, Loader2, Percent, Plus, Save, Tag, Ticket } from "lucide-react";
import { api, formatCurrency, type AdminContextResponse, type Voucher, type VoucherKind, type VoucherUso } from "../lib/api";
import { dataHora, diaBr, erroTexto, paraCentavos } from "../lib/estetica";
import { nomeDaForma } from "../lib/pagamento";
import type { Access } from "../lib/spaces";
import { Janela } from "../components/Janela";

const TIPOS: Array<{ id: VoucherKind; label: string; dica: string; Icon: typeof Tag }> = [
  { id: "desconto_pct", label: "Desconto em %", dica: "Abate uma porcentagem.", Icon: Percent },
  { id: "desconto_valor", label: "Desconto em R$", dica: "Abate um valor fixo.", Icon: Tag },
  { id: "procedimento", label: "Procedimento", dica: "O procedimento sai de graça.", Icon: Ticket },
  { id: "presente", label: "Vale-presente", dica: "Tem saldo: o paciente gasta aos poucos.", Icon: Gift },
];
const STATUS: Record<Voucher["status"], { l: string; c: string }> = {
  ativo: { l: "Ativo", c: "badge-ok" },
  agendado: { l: "Começa depois", c: "badge-info" },
  esgotado: { l: "Esgotado", c: "badge-neutral" },
  vencido: { l: "Vencido", c: "badge-warn" },
  desativado: { l: "Desativado", c: "badge-neutral" },
};
const valeQuanto = (v: Voucher) =>
  v.kind === "desconto_pct" ? `${v.percent}% de desconto` : v.kind === "desconto_valor" ? `${formatCurrency(v.amountCents)} de desconto` : v.kind === "presente" ? `Saldo de ${formatCurrency(v.balanceCents)} (vale ${formatCurrency(v.amountCents)})` : "Procedimento grátis";
const dia = (soma: number) => new Date(Date.now() + soma * 86400000).toLocaleDateString("en-CA");

const NovoVoucher: React.FC<{ context: AdminContextResponse; onClose: () => void; onSaved: (v: Voucher[]) => void }> = ({ context, onClose, onSaved }) => {
  const [kind, setKind] = useState<VoucherKind>("desconto_pct");
  const [f, setF] = useState({ title: "", percent: "10", valor: "", serviceId: "", validFrom: dia(0), validUntil: dia(90), quantity: "1", perPatient: "1", code: "", giftFrom: "", giftTo: "", saleMethod: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const presente = kind === "presente";
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await api.vouchers.criar({
        kind,
        title: f.title,
        percent: kind === "desconto_pct" ? Number(f.percent) : undefined,
        amountCents: kind === "desconto_valor" || presente ? paraCentavos(f.valor) : undefined,
        serviceId: f.serviceId || undefined,
        validFrom: f.validFrom,
        validUntil: f.validUntil,
        quantity: Number(f.quantity),
        perPatient: Number(f.perPatient) || 0,
        code: f.code || undefined,
        ...(presente ? { giftFrom: f.giftFrom, giftTo: f.giftTo, saleMethod: f.saleMethod || undefined } : {}),
      });
      onSaved(r.vouchers);
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível criar o voucher."));
      setBusy(false);
    }
  };
  return (
    <Janela larga titulo="Novo voucher" onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        <div className="es-tipos" role="radiogroup" aria-label="Tipo de voucher">
          {TIPOS.map(({ id, label, dica, Icon }) => (
            <button key={id} type="button" role="radio" aria-checked={kind === id} className={`es-tipo${kind === id ? " is-on" : ""}`} onClick={() => { setKind(id); set({ serviceId: id === "procedimento" ? context.services[0]?.id || "" : "" }); }}>
              <Icon size={18} /><strong>{label}</strong><span>{dica}</span>
            </button>
          ))}
        </div>
        <div className="es-campos">
          <div className="es-campo es-largo">
            <label className="field-label" htmlFor="vc-nome">Nome</label>
            <input id="vc-nome" className="input" required maxLength={120} placeholder={presente ? "Ex.: Vale-presente Dia das Mães" : "Ex.: Primeira visita"} value={f.title} onChange={(e) => set({ title: e.target.value })} />
          </div>
          {kind === "desconto_pct" && <div className="es-campo"><label className="field-label" htmlFor="vc-pct">Desconto (%)</label><input id="vc-pct" className="input mono" inputMode="numeric" value={f.percent} onChange={(e) => set({ percent: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></div>}
          {(kind === "desconto_valor" || presente) && <div className="es-campo"><label className="field-label" htmlFor="vc-valor">Valor (R$)</label><input id="vc-valor" className="input mono" inputMode="decimal" placeholder="0,00" value={f.valor} onChange={(e) => set({ valor: e.target.value })} /></div>}
          <div className="es-campo">
            <label className="field-label" htmlFor="vc-serv">{kind === "procedimento" ? "Procedimento" : "Vale para"}</label>
            <select id="vc-serv" className="select" value={f.serviceId} onChange={(e) => set({ serviceId: e.target.value })}>
              {kind !== "procedimento" && <option value="">Qualquer procedimento ou plano</option>}
              {context.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="es-campo"><label className="field-label" htmlFor="vc-de">Vale a partir de</label><input id="vc-de" type="date" className="input" required value={f.validFrom} onChange={(e) => set({ validFrom: e.target.value })} /></div>
          <div className="es-campo"><label className="field-label" htmlFor="vc-ate">Vale até</label><input id="vc-ate" type="date" className="input" required min={f.validFrom} value={f.validUntil} onChange={(e) => set({ validUntil: e.target.value })} /></div>
          <div className="es-campo">
            <label className="field-label" htmlFor="vc-qtd">{presente ? "Quantos vales criar" : "Quantas vezes pode ser usado"}</label>
            <input id="vc-qtd" className="input mono" inputMode="numeric" value={f.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
          </div>
          {!presente && <div className="es-campo"><label className="field-label" htmlFor="vc-pp">Usos por paciente</label><input id="vc-pp" className="input mono" inputMode="numeric" value={f.perPatient} onChange={(e) => set({ perPatient: e.target.value.replace(/\D/g, "").slice(0, 4) })} /><span className="field-hint">0 = sem limite.</span></div>}
          {(!presente || f.quantity === "1") && <div className="es-campo"><label className="field-label" htmlFor="vc-cod">Código (opcional)</label><input id="vc-cod" className="input mono" maxLength={24} placeholder="Criado sozinho" value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} /></div>}
          {presente && (
            <>
              <div className="es-campo"><label className="field-label" htmlFor="vc-gde">De (opcional)</label><input id="vc-gde" className="input" maxLength={120} value={f.giftFrom} onChange={(e) => set({ giftFrom: e.target.value })} /></div>
              <div className="es-campo"><label className="field-label" htmlFor="vc-gpara">Para (opcional)</label><input id="vc-gpara" className="input" maxLength={120} value={f.giftTo} onChange={(e) => set({ giftTo: e.target.value })} /></div>
              <div className="es-campo es-largo">
                <label className="field-label" htmlFor="vc-pago">O vale foi vendido?</label>
                <select id="vc-pago" className="select" value={f.saleMethod} onChange={(e) => set({ saleMethod: e.target.value })}>
                  <option value="">Não, é cortesia</option>
                  {["pix", "dinheiro", "cartao_debito", "cartao_credito", "transferencia"].map((m) => <option key={m} value={m}>Sim, recebido em {nomeDaForma(m)}</option>)}
                </select>
                <span className="field-hint">Se foi vendido, o valor entra no caixa hoje.</span>
              </div>
            </>
          )}
        </div>
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} Criar</button>
        </footer>
      </form>
    </Janela>
  );
};

/** Cupons de desconto, de procedimento e vales-presente. */
export const AdminVouchers: React.FC<{ context: AdminContextResponse; accesses: Access[] }> = ({ context, accesses }) => {
  const isGestao = accesses.includes("gestao");
  const [lista, setLista] = useState<Voucher[] | null>(null);
  const [novo, setNovo] = useState(false);
  const [criados, setCriados] = useState<Voucher[]>([]);
  const [usos, setUsos] = useState<(Voucher & { uses: VoucherUso[] }) | null>(null);
  const [copiado, setCopiado] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      setLista((await api.vouchers.listar()).vouchers);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar os vouchers."));
      setLista((l) => l || []);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const fazer = async (fn: () => Promise<unknown>) => {
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    }
  };
  const copiar = (t: string, id: string) => void navigator.clipboard?.writeText(t).then(() => { setCopiado(id); window.setTimeout(() => setCopiado(""), 1800); }, () => setErr("Não deu para copiar."));

  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Vouchers</h1>
          <p className="page-sub">Cupons de desconto, de procedimento ou de presente. Para usar, digite o código ao receber o atendimento ou ao vender um plano.</p>
        </div>
        {isGestao && <div className="page-actions"><button type="button" className="btn btn-primary" onClick={() => setNovo(true)}><Plus size={16} /> Novo voucher</button></div>}
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      {criados.length > 0 && (
        <div className="asp-aviso" role="status">
          <p><strong>{criados.length === 1 ? "Voucher criado:" : `${criados.length} vales criados:`}</strong> <span className="mono">{criados.map((v) => v.code).join(", ")}</span></p>
          <div className="asp-linha"><button type="button" className="btn btn-ghost btn-sm" onClick={() => copiar(criados.map((v) => v.code).join("\n"), "novos")}><Copy size={14} /> {copiado === "novos" ? "Copiado" : "Copiar"}</button></div>
        </div>
      )}
      <section className="panel sv-panel">
        {lista === null ? (
          <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
        ) : lista.length === 0 ? (
          <p className="asp-vazio">Nenhum voucher ainda.</p>
        ) : (
          <ul className="sv-list">
            {lista.map((v) => (
              <li key={v.id} className={`es-item${v.status === "ativo" || v.status === "agendado" ? "" : " is-off"}`}>
                <div className="sv-main">
                  <strong>{v.title}</strong>
                  <span className="es-fraco">{valeQuanto(v)}{v.serviceName ? ` · ${v.serviceName}` : ""}{v.giftTo ? ` · para ${v.giftTo}` : ""}</span>
                  <div className="sv-meta">
                    <span className={`badge ${STATUS[v.status].c}`}>{STATUS[v.status].l}</span>
                    <span>{diaBr(v.validFrom)} a {diaBr(v.validUntil)}</span>
                    {v.kind !== "presente" && <span>{v.used} de {v.maxUses} usados</span>}
                  </div>
                </div>
                <div className="asp-linha">
                  <button type="button" className="es-codigo mono" title="Copiar código" onClick={() => copiar(v.code, v.id)}>{copiado === v.id ? "Copiado" : v.code} <Copy size={13} /></button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fazer(async () => setUsos((await api.vouchers.ver(v.id)).voucher))}>Usos</button>
                  {isGestao && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fazer(async () => { await api.vouchers.ativo(v.id, v.status === "desativado"); await load(); })}>{v.status === "desativado" ? "Ativar" : "Desativar"}</button>}
                  <ApagarRegistro tipo="voucher" id={v.id} nome={v.title} onApagado={() => void load()} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {novo && <NovoVoucher context={context} onClose={() => setNovo(false)} onSaved={(v) => { setNovo(false); setCriados(v); void load(); }} />}
      {usos && (
        <Janela titulo={usos.title} sub={`${usos.code} · ${valeQuanto(usos)}`} onClose={() => setUsos(null)}>
          <div className="at-modal-body">
            {usos.uses.length === 0 ? <p className="asp-vazio">Ninguém usou ainda.</p> : (
              <ul className="es-linhas">
                {usos.uses.map((u) => (
                  <li key={u.id}>
                    <span><strong>{u.patientName}</strong> · {formatCurrency(u.amountCents)}{u.onPlan ? " em um plano" : ""}<br /><span className="es-fraco">{dataHora(u.at)} · {u.usedBy}{u.valid ? "" : " · desfeito"}</span></span>
                    {u.valid && !u.onPlan && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { if (window.confirm("Desfazer este uso? O desconto sai do atendimento.")) void fazer(async () => { await api.vouchers.desfazer(u.id); setUsos((await api.vouchers.ver(usos.id)).voucher); await load(); }); }}>Desfazer</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Janela>
      )}
    </div>
  );
};
