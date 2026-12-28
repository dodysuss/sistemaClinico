import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { api, formatCurrency, type AdminContextResponse, type Plano, type PlanoVendido } from "../lib/api";
import { deCentavos, diaBr, erroTexto, paraCentavos } from "../lib/estetica";
import type { Access } from "../lib/spaces";
import { Janela } from "../components/Janela";
import { PatientDrawer360 } from "../components/PatientDrawer360";

type ItemEd = { serviceId: string; name: string; sessions: string };

const PlanoModal: React.FC<{ plano: Plano | null; context: AdminContextResponse; onClose: () => void; onSaved: () => void }> = ({ plano, context, onClose, onSaved }) => {
  const [name, setName] = useState(plano?.name || "");
  const [description, setDescription] = useState(plano?.description || "");
  const [itens, setItens] = useState<ItemEd[]>(() => (plano?.items || []).map((i) => ({ serviceId: i.serviceId || "", name: i.name, sessions: String(i.sessions) })).concat(plano ? [] : [{ serviceId: context.services[0]?.id || "", name: "", sessions: "10" }]));
  const [preco, setPreco] = useState(plano ? deCentavos(plano.priceCents) : "");
  const [validade, setValidade] = useState(String(plano?.validityDays ?? 180));
  const [parcelas, setParcelas] = useState(String(plano?.maxInstallments ?? 6));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const mudar = (i: number, p: Partial<ItemEd>) => setItens((l) => l.map((x, n) => (n === i ? { ...x, ...p } : x)));
  const avulso = itens.reduce((s, i) => s + (context.services.find((x) => x.id === i.serviceId)?.priceCents || 0) * (Number(i.sessions) || 0), 0);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const body = {
      name,
      description,
      items: itens.map((i) => ({ serviceId: i.serviceId || null, name: i.serviceId ? context.services.find((s) => s.id === i.serviceId)?.name || i.name : i.name, sessions: Number(i.sessions) })),
      priceCents: paraCentavos(preco),
      validityDays: Number(validade) || 0,
      maxInstallments: Number(parcelas) || 1,
      active: plano?.active !== false,
    };
    try {
      if (plano) await api.planos.salvar(plano.id, body);
      else await api.planos.criar(body);
      onSaved();
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível salvar o plano."));
      setBusy(false);
    }
  };
  return (
    <Janela larga titulo={plano ? "Editar plano" : "Novo plano"} sub={plano?.sold ? "Quem já comprou continua com as condições da compra." : undefined} onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        <label className="field-label" htmlFor="pl-nome">Nome</label>
        <input id="pl-nome" className="input" required maxLength={140} placeholder="Ex.: Pacote limpeza de pele" value={name} onChange={(e) => setName(e.target.value)} />
        <span className="field-label">O que está incluído</span>
        {itens.map((i, n) => (
          <div key={n} className="es-pergunta">
            <span className="es-junto">
              <select className="select" aria-label={`Procedimento ${n + 1}`} value={i.serviceId} onChange={(e) => mudar(n, { serviceId: e.target.value })}>
                {context.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="">Outro (escrever)</option>
              </select>
              {!i.serviceId && <input className="input" aria-label={`Nome do procedimento ${n + 1}`} placeholder="Nome" maxLength={140} value={i.name} onChange={(e) => mudar(n, { name: e.target.value })} />}
            </span>
            <span className="es-junto es-sess">
              <input className="input mono" inputMode="numeric" aria-label={`Sessões do procedimento ${n + 1}`} value={i.sessions} onChange={(e) => mudar(n, { sessions: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
              sessões
            </span>
            <button type="button" className="pulso-icon-btn" aria-label="Tirar procedimento" disabled={itens.length === 1} onClick={() => setItens((l) => l.filter((_, x) => x !== n))}><Trash2 size={16} /></button>
          </div>
        ))}
        <div><button type="button" className="btn btn-secondary btn-sm" onClick={() => setItens((l) => [...l, { serviceId: context.services[0]?.id || "", name: "", sessions: "1" }])}><Plus size={14} /> Adicionar procedimento</button></div>
        <div className="es-campos">
          <div className="es-campo">
            <label className="field-label" htmlFor="pl-preco">Valor do plano (R$)</label>
            <input id="pl-preco" className="input mono" inputMode="decimal" required placeholder="0,00" value={preco} onChange={(e) => setPreco(e.target.value)} />
            {avulso > 0 && <span className="field-hint">Avulso sairia por {formatCurrency(avulso)}.</span>}
          </div>
          <div className="es-campo">
            <label className="field-label" htmlFor="pl-val">Validade em dias</label>
            <input id="pl-val" className="input mono" inputMode="numeric" value={validade} onChange={(e) => setValidade(e.target.value.replace(/\D/g, "").slice(0, 4))} />
            <span className="field-hint">0 = sem prazo.</span>
          </div>
          <div className="es-campo">
            <label className="field-label" htmlFor="pl-parc">Parcelas, no máximo</label>
            <input id="pl-parc" className="input mono" inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value.replace(/\D/g, "").slice(0, 2))} />
          </div>
        </div>
        <label className="field-label" htmlFor="pl-desc">Descrição (opcional)</label>
        <textarea id="pl-desc" className="input" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} Salvar</button>
        </footer>
      </form>
    </Janela>
  );
};

const FILTROS = [["ativo", "Ativos"], ["vencido", "Vencidos"], ["concluido", "Concluídos"], ["cancelado", "Cancelados"]] as const;

/** Catálogo de planos e pacotes e quem está usando cada um. */
export const AdminPlanos: React.FC<{ context: AdminContextResponse; accesses: Access[] }> = ({ context, accesses }) => {
  const isGestao = accesses.includes("gestao");
  const [aba, setAba] = useState<"vendidos" | "catalogo">(isGestao ? "catalogo" : "vendidos");
  const [planos, setPlanos] = useState<Plano[] | null>(null);
  const [vendas, setVendas] = useState<PlanoVendido[]>([]);
  const [filtro, setFiltro] = useState<PlanoVendido["status"]>("ativo");
  const [editor, setEditor] = useState<{ plano: Plano | null } | null>(null);
  const [ficha, setFicha] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const [p, v] = await Promise.all([api.planos.listar(true), api.planos.vendas()]);
      setPlanos(p.planos);
      setVendas(v.vendas);
      setErr("");
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar os planos."));
      setPlanos((l) => l || []);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const visiveis = useMemo(() => vendas.filter((v) => v.status === filtro), [vendas, filtro]);

  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Planos e pacotes</h1>
          <p className="page-sub">Venda várias sessões de uma vez e acompanhe quantas faltam. A venda é feita na ficha do paciente, aba Planos.</p>
        </div>
        {isGestao && <div className="page-actions"><button type="button" className="btn btn-primary" onClick={() => setEditor({ plano: null })}><Plus size={16} /> Novo plano</button></div>}
      </div>
      <div className="seg-tabs" role="tablist" aria-label="Planos">
        <button type="button" role="tab" aria-selected={aba === "catalogo"} className={`seg-tab${aba === "catalogo" ? " is-active" : ""}`} onClick={() => setAba("catalogo")}>À venda</button>
        <button type="button" role="tab" aria-selected={aba === "vendidos"} className={`seg-tab${aba === "vendidos" ? " is-active" : ""}`} onClick={() => setAba("vendidos")}>Vendidos</button>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <section className="panel sv-panel">
        {planos === null ? (
          <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
        ) : aba === "catalogo" ? (
          planos.length === 0 ? (
            <p className="asp-vazio">Nenhum plano ainda.{isGestao ? " Crie o primeiro em Novo plano." : ""}</p>
          ) : (
            <ul className="sv-list">
              {planos.map((p) => (
                <li key={p.id} className={`es-item${p.active ? "" : " is-off"}`}>
                  <div className="sv-main">
                    <strong>{p.name}</strong>
                    <span className="es-fraco">{p.items.map((i) => `${i.sessions}× ${i.name}`).join(" + ")}</span>
                    <div className="sv-meta">
                      <span>{p.validityDays ? `Vale ${p.validityDays} dias` : "Sem prazo"}</span>
                      <span>Até {p.maxInstallments}x</span>
                      <span>{p.sold} vendidos</span>
                      {!p.active && <span>Fora de venda</span>}
                    </div>
                  </div>
                  <div className="asp-linha">
                    <strong className="mono">{formatCurrency(p.priceCents)}</strong>
                    {p.items.length === 1 && p.items[0].sessions > 1 && <span className="es-fraco">{formatCurrency(Math.round(p.priceCents / p.items[0].sessions))} por sessão</span>}
                    {isGestao && (
                      <>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditor({ plano: p })}><Pencil size={14} /> Editar</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void api.planos.salvar(p.id, { name: p.name, description: p.description, items: p.items, priceCents: p.priceCents, validityDays: p.validityDays, maxInstallments: p.maxInstallments, active: !p.active }).then(load, (e) => setErr(erroTexto(e, "Não deu certo.")))}>{p.active ? "Tirar de venda" : "Voltar a vender"}</button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <>
            <div className="es-opcoes" role="group" aria-label="Situação">
              {FILTROS.map(([k, l]) => <button key={k} type="button" aria-pressed={filtro === k} className={`ex-chip${filtro === k ? " is-on" : ""}`} onClick={() => setFiltro(k)}>{l} ({vendas.filter((v) => v.status === k).length})</button>)}
            </div>
            {visiveis.length === 0 ? (
              <p className="asp-vazio">Nenhum plano aqui.</p>
            ) : (
              <ul className="sv-list">
                {visiveis.map((v) => (
                  <li key={v.id} className="es-item">
                    <div className="sv-main">
                      <button type="button" className="es-link" onClick={() => setFicha(v.patientId)}>{v.patientName}</button>
                      <span className="es-fraco">{v.name}: {v.items.map((i) => `${i.name} ${i.usadas}/${i.sessions}`).join(" · ")}</span>
                    </div>
                    <div className="sv-money">
                      {v.finalCents !== null && <strong className="mono">{formatCurrency(v.paidCents || 0)} de {formatCurrency(v.finalCents)}</strong>}
                      <span>{v.expiresOn ? `vale até ${diaBr(v.expiresOn)}` : "sem prazo"}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      {editor && <PlanoModal plano={editor.plano} context={context} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void load(); }} />}
      {ficha && <PatientDrawer360 patientId={ficha} context={context} initialTab="planos" onClose={() => setFicha("")} onChanged={() => void load()} />}
    </div>
  );
};
