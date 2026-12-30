import { ReceitaPadrao } from "../components/ReceitaPadrao";
import type { ReceitaItem } from "../lib/api";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { api, formatCurrency, type AdminContextResponse, type Plano, type PlanoVendido, type TipoPlano } from "../lib/api";
import { deCentavos, diaBr, erroTexto, paraCentavos } from "../lib/estetica";
import type { Access } from "../lib/spaces";
import { Janela } from "../components/Janela";
import { PatientDrawer360 } from "../components/PatientDrawer360";

type ItemEd = { serviceId: string; name: string; sessions: string };

const TEXTO = {
  plano: { um: "plano", titulo: "Planos", sub: "Planos de tratamento com várias sessões. A venda é feita na ficha do paciente, aba Planos e pacotes.", ex: "Ex.: Plano pele saudável" },
  pacote: { um: "pacote", titulo: "Pacotes", sub: "Junte os serviços cadastrados em um pacote com preço próprio. A venda é feita na ficha do paciente, aba Planos e pacotes.", ex: "Ex.: Pacote limpeza de pele" },
} as const;

const simples = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Os serviços cadastrados, para marcar os que entram no pacote. */
const ServicosDoPacote: React.FC<{ context: AdminContextResponse; itens: ItemEd[]; onChange: (l: ItemEd[]) => void }> = ({ context, itens, onChange }) => {
  const [q, setQ] = useState("");
  const servicos = context.services.filter((s) => !q || simples(s.name).includes(simples(q)) || itens.some((i) => i.serviceId === s.id));
  // Item escrito à mão ou de serviço que saiu do cadastro: continua no pacote até alguém tirar.
  const soltos = itens.filter((i) => !context.services.some((s) => s.id === i.serviceId));
  const sessoes = (i: ItemEd) => (
    <span className="es-junto es-sess">
      <input className="input mono" inputMode="numeric" aria-label={`Sessões de ${i.name}`} value={i.sessions} onChange={(e) => onChange(itens.map((x) => (x === i ? { ...x, sessions: e.target.value.replace(/\D/g, "").slice(0, 3) } : x)))} />
      sessões
    </span>
  );
  if (!context.services.length && !soltos.length) return <p className="field-hint">Cadastre os serviços primeiro, em Serviços. Eles aparecem aqui sozinhos.</p>;
  return (
    <>
      {context.services.length > 8 && <input className="input" type="search" placeholder="Buscar serviço" aria-label="Buscar serviço" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="pk-servicos">
        {servicos.map((s) => {
          const i = itens.find((x) => x.serviceId === s.id);
          return (
            <li key={s.id}>
              <label className="es-check"><input type="checkbox" checked={Boolean(i)} onChange={() => onChange(i ? itens.filter((x) => x !== i) : [...itens, { serviceId: s.id, name: s.name, sessions: "1" }])} /> {s.name}</label>
              {i ? sessoes(i) : <span className="es-fraco mono">{formatCurrency(s.priceCents)}</span>}
            </li>
          );
        })}
        {soltos.map((i, n) => (
          <li key={`solto-${n}`}>
            <label className="es-check"><input type="checkbox" checked onChange={() => onChange(itens.filter((x) => x !== i))} /> {i.name}</label>
            {sessoes(i)}
          </li>
        ))}
        {!servicos.length && !soltos.length && <li className="es-fraco">Nenhum serviço com esse nome.</li>}
      </ul>
    </>
  );
};

const PlanoModal: React.FC<{ plano: Plano | null; kind: TipoPlano; context: AdminContextResponse; onClose: () => void; onSaved: () => void }> = ({ plano, kind: inicial, context, onClose, onSaved }) => {
  const [kind, setKind] = useState<TipoPlano>(inicial);
  const t = TEXTO[kind];
  const [name, setName] = useState(plano?.name || "");
  const [description, setDescription] = useState(plano?.description || "");
  const [itens, setItens] = useState<ItemEd[]>(() => (plano?.items || []).map((i) => ({ serviceId: i.serviceId || "", name: i.name, sessions: String(i.sessions) })).concat(plano || inicial === "pacote" ? [] : [{ serviceId: context.services[0]?.id || "", name: "", sessions: "10" }]));
  /** null = ainda não mexeram no preço: o pacote segue a soma dos serviços. */
  const [precoEd, setPrecoEd] = useState<string | null>(plano ? deCentavos(plano.priceCents) : null);
  const [validade, setValidade] = useState(String(plano?.validityDays ?? 180));
  const [parcelas, setParcelas] = useState(String(plano?.maxInstallments ?? 6));
  const [receita, setReceita] = useState<ReceitaItem[]>(plano?.receita || []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const mudar = (i: number, p: Partial<ItemEd>) => setItens((l) => l.map((x, n) => (n === i ? { ...x, ...p } : x)));
  const avulso = itens.reduce((s, i) => s + (context.services.find((x) => x.id === i.serviceId)?.priceCents || 0) * (Number(i.sessions) || 0), 0);
  const preco = precoEd ?? (kind === "pacote" && avulso > 0 ? deCentavos(avulso) : "");

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itens.length) return setErr("Marque ao menos um serviço.");
    if (receita.some((r) => !r.medication.trim() && (r.dosage || r.instructions || r.frequency))) return setErr("Há um item da receita padrão sem o nome do medicamento.");
    setBusy(true);
    setErr("");
    const body = {
      kind,
      name,
      description,
      items: itens.map((i) => ({ serviceId: i.serviceId || null, name: i.serviceId ? context.services.find((s) => s.id === i.serviceId)?.name || i.name : i.name, sessions: Number(i.sessions) })),
      priceCents: paraCentavos(preco),
      validityDays: Number(validade) || 0,
      maxInstallments: Number(parcelas) || 1,
      receita: receita.filter((r) => r.medication.trim()),
      active: plano?.active !== false,
    };
    try {
      if (plano) await api.planos.salvar(plano.id, body);
      else await api.planos.criar(body);
      onSaved();
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível salvar."));
      setBusy(false);
    }
  };
  return (
    <Janela larga titulo={`${plano ? "Editar" : "Novo"} ${t.um}`} sub={plano?.sold ? "Quem já comprou continua com as condições da compra." : undefined} onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        {plano && (
          <div className="es-campo">
            <label className="field-label" htmlFor="pl-tipo">Cadastro</label>
            <select id="pl-tipo" className="select" value={kind} onChange={(e) => setKind(e.target.value as TipoPlano)}>
              <option value="plano">Plano</option>
              <option value="pacote">Pacote</option>
            </select>
          </div>
        )}
        <label className="field-label" htmlFor="pl-nome">Nome</label>
        <input id="pl-nome" className="input" required maxLength={140} placeholder={t.ex} value={name} onChange={(e) => setName(e.target.value)} />
        <span className="field-label">{kind === "pacote" ? "Serviços do pacote" : "O que está incluído"}</span>
        {kind === "pacote" ? <ServicosDoPacote context={context} itens={itens} onChange={setItens} /> : <>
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
        </>}
        <div className="es-campos">
          <div className="es-campo">
            <label className="field-label" htmlFor="pl-preco">Valor do {t.um} (R$)</label>
            <input id="pl-preco" className="input mono" inputMode="decimal" required placeholder="0,00" value={preco} onChange={(e) => setPrecoEd(e.target.value)} />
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
        <h3 className="sv-secao">Receita padrão</h3>
        <ReceitaPadrao itens={receita} onMudar={setReceita} />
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

/** Catálogo de planos ou de pacotes (cadastros separados) e quem está usando cada um. */
export const AdminPlanos: React.FC<{ kind: TipoPlano; context: AdminContextResponse; accesses: Access[] }> = ({ kind, context, accesses }) => {
  const t = TEXTO[kind];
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
      setPlanos(p.planos.filter((x) => x.kind === kind));
      setVendas(v.vendas.filter((x) => x.kind === kind));
      setErr("");
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar."));
      setPlanos((l) => l || []);
    }
  }, [kind]);
  useEffect(() => void load(), [load]);
  const visiveis = useMemo(() => vendas.filter((v) => v.status === filtro), [vendas, filtro]);

  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">{t.titulo}</h1>
          <p className="page-sub">{t.sub}</p>
        </div>
        {isGestao && <div className="page-actions"><button type="button" className="btn btn-primary" onClick={() => setEditor({ plano: null })}><Plus size={16} /> Novo {t.um}</button></div>}
      </div>
      <div className="seg-tabs" role="tablist" aria-label={t.titulo}>
        <button type="button" role="tab" aria-selected={aba === "catalogo"} className={`seg-tab${aba === "catalogo" ? " is-active" : ""}`} onClick={() => setAba("catalogo")}>À venda</button>
        <button type="button" role="tab" aria-selected={aba === "vendidos"} className={`seg-tab${aba === "vendidos" ? " is-active" : ""}`} onClick={() => setAba("vendidos")}>Vendidos</button>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <section className="panel sv-panel">
        {planos === null ? (
          <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
        ) : aba === "catalogo" ? (
          planos.length === 0 ? (
            <p className="asp-vazio">Nenhum {t.um} ainda.{isGestao ? ` Crie o primeiro em Novo ${t.um}.` : ""}</p>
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
              <p className="asp-vazio">Nenhum {t.um} aqui.</p>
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
      {editor && <PlanoModal plano={editor.plano} kind={kind} context={context} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void load(); }} />}
      {ficha && <PatientDrawer360 patientId={ficha} context={context} initialTab="planos" onClose={() => setFicha("")} onChanged={() => void load()} />}
    </div>
  );
};
