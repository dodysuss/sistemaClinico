import React, { useEffect, useMemo, useState } from "react";
import { CalendarCheck, Gift, Loader2, Minus, Package, Plus, Search, SlidersHorizontal, Sparkles, Trash2, X } from "lucide-react";
import { api, formatCurrency, type AtendimentoAReceber, type CaixaCatalogo, type CaixaEstado, type VendaKind } from "../lib/api";
import { diaBr, erroTexto, hojeSp, maisDias, paraCentavos } from "../lib/estetica";
import { Janela } from "./Janela";
import { PAGAMENTO_INICIAL, Pagamentos, paraEnviar, valoresPagos } from "./Pagamentos";

type Item = { chave: string; kind: VendaKind; id: string; name: string; preco: number; tem: number; detalhe: string; codigo?: string; usa: Array<{ produtoId: string; qty: number }>; profissional?: string };
type Desconto = { valor: string; pct: boolean };
type Linha = { qty: number; preco: string; desconto: Desconto; prof: string; aberta: boolean };
const SEM_DESCONTO: Desconto = { valor: "", pct: false };
const simples = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const descontoDe = (d: Desconto, base: number) => (d.pct ? Math.round((base * (Number(d.valor.replace(",", ".")) || 0)) / 100) : paraCentavos(d.valor));
const ICONE = { kit: Gift, produto: Package, servico: Sparkles, atendimento: CalendarCheck };
const NOVA: Linha = { qty: 1, preco: "", desconto: SEM_DESCONTO, prof: "", aberta: false };

const CampoDesconto: React.FC<{ id: string; label: string; valor: Desconto; onChange: (d: Desconto) => void }> = ({ id, label, valor, onChange }) => (
  <div className="es-campo">
    <label className="field-label" htmlFor={id}>{label}</label>
    <div className="vd-desc">
      <input id={id} className="input mono" inputMode="decimal" placeholder={valor.pct ? "0" : "0,00"} value={valor.valor} onChange={(e) => onChange({ ...valor, valor: e.target.value })} />
      <select className="select" aria-label={`${label}: em reais ou por cento`} value={valor.pct ? "pct" : "reais"} onChange={(e) => onChange({ valor: "", pct: e.target.value === "pct" })}>
        <option value="reais">R$</option>
        <option value="pct">%</option>
      </select>
    </div>
  </div>
);

/** Venda no balcão: serviços, atendimentos a receber, produtos e kits juntos, paga na hora ou em parte. */
export const Venda: React.FC<{ onClose: () => void; onSalvo: (e: CaixaEstado, texto: string) => void }> = ({ onClose, onSalvo }) => {
  const hoje = hojeSp();
  const [cat, setCat] = useState<CaixaCatalogo | null>(null);
  const [busca, setBusca] = useState("");
  const [grupo, setGrupo] = useState<"" | "servico" | "produto">("");
  const [linhas, setLinhas] = useState<Record<string, Linha>>({});
  const [desconto, setDesconto] = useState(SEM_DESCONTO);
  const [pagos, setPagos] = useState(PAGAMENTO_INICIAL);
  const [entregue, setEntregue] = useState("");
  const [pagoEm, setPagoEm] = useState("");
  const [emAberto, setEmAberto] = useState(false);
  const [vence, setVence] = useState(() => maisDias(hoje, 30));
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [paciente, setPaciente] = useState<{ id: string; name: string } | null>(null);
  const [aReceber, setAReceber] = useState<AtendimentoAReceber[]>([]);
  const [buscaPac, setBuscaPac] = useState("");
  const [achados, setAchados] = useState<Array<{ id: string; name: string; phone?: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.caixa.catalogo().then(setCat, (e) => setErr(erroTexto(e, "Não foi possível abrir a venda.")));
  }, []);
  useEffect(() => {
    const q = buscaPac.trim();
    if (q.length < 2) return setAchados([]);
    let vivo = true;
    const t = window.setTimeout(() => {
      api.admin.listPatients({ q, limit: 60 }).then((r) => {
        // A busca do servidor olha a ficha toda; aqui só interessa nome ou telefone.
        const fone = q.replace(/\D/g, "");
        const bate = (p: (typeof achados)[number]) => simples(p.name).includes(simples(q)) || (fone.length > 2 && String(p.phone || "").includes(fone));
        if (vivo) setAchados(((r.patients as typeof achados) || []).filter(bate).slice(0, 6));
      }, () => undefined);
    }, 250);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [buscaPac]);
  const pacienteId = paciente?.id;
  useEffect(() => {
    setAReceber([]);
    // Atendimento é de um paciente só: trocando o paciente, sai da venda.
    setLinhas((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !k.startsWith("atendimento:"))));
    if (!pacienteId) return;
    let vivo = true;
    api.caixa.atendimentos(pacienteId).then((r) => vivo && setAReceber(r.atendimentos), (e) => vivo && setErr(erroTexto(e, "Não foi possível ver o que o paciente tem a pagar.")));
    return () => { vivo = false; };
  }, [pacienteId]);

  const itens = useMemo<Item[]>(() => [
    ...aReceber.map((a) => ({ chave: `atendimento:${a.id}`, kind: "atendimento" as const, id: a.id, name: a.name, preco: a.preco, tem: 1, detalhe: [`${diaBr(a.dia).slice(0, 5)} ${a.hora}`, a.profissional, a.jaPago ? `já pagou ${formatCurrency(a.jaPago)}` : ""].filter(Boolean).join(" · "), usa: [], profissional: a.profissional })),
    ...(cat?.servicos || []).map((s) => ({ chave: `servico:${s.id}`, kind: "servico" as const, id: s.id, name: s.name, preco: s.preco, tem: 999, detalhe: [s.categoria, `${s.minutos} min`].filter(Boolean).join(" · "), usa: [] })),
    ...(cat?.kits || []).map((k) => ({ chave: `kit:${k.id}`, kind: "kit" as const, id: k.id, name: k.name, preco: k.preco, tem: k.tem, detalhe: k.itens.map((i) => `${i.qty > 1 ? `${i.qty}x ` : ""}${i.nome}`).join(" + ") + (k.tem ? "" : " · acabou"), usa: k.itens })),
    ...(cat?.produtos || []).map((p) => ({ chave: `produto:${p.id}`, kind: "produto" as const, id: p.id, name: p.name, preco: p.preco, tem: p.tem, detalhe: p.tem > 0 ? `${p.tem} no estoque` : "Acabou", codigo: p.codigo, usa: [{ produtoId: p.id, qty: 1 }] })),
  ], [cat, aReceber]);
  const lista = itens.filter((i) => i.kind !== "atendimento" && (!grupo || (grupo === "servico") === (i.kind === "servico")) && simples(`${i.name} ${i.detalhe} ${i.codigo || ""}`).includes(simples(busca.trim())));
  const carrinho = itens.filter((i) => linhas[i.chave]);

  /** Kit e produto solto dividem o mesmo estoque: conta o que já está na venda. */
  const cabeMais = (i: Item) => {
    const usado = new Map<string, number>();
    for (const c of carrinho) for (const u of c.usa) usado.set(u.produtoId, (usado.get(u.produtoId) || 0) + u.qty * linhas[c.chave].qty);
    return i.tem > (linhas[i.chave]?.qty || 0) && i.usa.every((u) => {
      const p = cat?.produtos.find((x) => x.id === u.produtoId);
      return !p || (usado.get(u.produtoId) || 0) + u.qty <= p.tem;
    });
  };
  const mudar = (i: Item, x: Partial<Linha>) => setLinhas((l) => ({ ...l, [i.chave]: { ...(l[i.chave] || NOVA), ...x } }));
  const somar = (i: Item, n: number) => setLinhas((l) => {
    const qty = (l[i.chave]?.qty || 0) + n;
    const { [i.chave]: atual, ...resto } = l;
    return qty > 0 ? { ...l, [i.chave]: { ...(atual || NOVA), qty } } : resto;
  });

  const precoDe = (i: Item) => (linhas[i.chave].preco.trim() ? paraCentavos(linhas[i.chave].preco) : i.preco);
  const cheioDe = (i: Item) => precoDe(i) * linhas[i.chave].qty;
  const descDe = (i: Item) => descontoDe(linhas[i.chave].desconto, cheioDe(i));
  const bruto = carrinho.reduce((n, i) => n + cheioDe(i), 0);
  const sub = carrinho.reduce((n, i) => n + cheioDe(i) - descDe(i), 0);
  const geral = descontoDe(desconto, sub);
  const total = Math.max(0, sub - geral);
  const valores = valoresPagos(pagos, total, emAberto);
  const recebido = valores.reduce((n, v) => n + v, 0);
  const falta = total - recebido;
  const emDinheiro = pagos.reduce((n, p, i) => n + (p.method === "dinheiro" ? valores[i] : 0), 0);
  const troco = paraCentavos(entregue) - emDinheiro;
  const taxas = pagos.reduce((n, p, i) => n + Math.round((Math.max(0, valores[i]) * (cat?.taxas[p.method]?.[p.method === "cartao_credito" ? p.parcelas : 1] ?? cat?.taxas[p.method]?.[1] ?? 0)) / 100), 0);

  const vender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (total <= 0) return setErr("O desconto precisa ser menor que o total.");
    if (emAberto && !paciente) return setErr("Para deixar em aberto, escolha o paciente.");
    if (emAberto ? falta < 0 : valores.some((v) => v <= 0)) return setErr(emAberto ? "O valor recebido passa do total." : "Confira quanto foi pago em cada forma.");
    setBusy(true);
    setErr("");
    try {
      const r = await api.caixa.vender({
        itens: carrinho.map((i) => ({ kind: i.kind, id: i.id, qty: linhas[i.chave].qty, precoCents: linhas[i.chave].preco.trim() ? precoDe(i) : undefined, descontoCents: descDe(i), professionalId: linhas[i.chave].prof || undefined })),
        discountCents: geral,
        totalCents: total,
        patientId: paciente?.id,
        pagamentos: paraEnviar(pagos, valores, pagoEm, hoje),
        emAberto,
        vence: emAberto && falta > 0 ? vence : undefined,
        campos,
      });
      const comTroco = emDinheiro > 0 && troco > 0 ? ` Troco: ${formatCurrency(troco)}.` : "";
      onSalvo(r, r.venda.faltaCents > 0 ? `Venda registrada. Ficam ${formatCurrency(r.venda.faltaCents)} a receber de ${paciente?.name}.${comTroco}` : `Venda de ${formatCurrency(total)} registrada.${comTroco}`);
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível vender."));
      setBusy(false);
    }
  };

  const botao = (i: Item) => {
    const Icone = ICONE[i.kind];
    return (
      <li key={i.chave}>
        <button type="button" disabled={!cabeMais(i)} onClick={() => somar(i, 1)} aria-label={`Colocar ${i.name} na venda`}>
          <Icone size={18} aria-hidden="true" />
          <span><strong>{i.name}</strong><small>{i.detalhe}</small></span>
          <b className="mono">{formatCurrency(i.preco)}</b>
        </button>
      </li>
    );
  };

  return (
    <Janela titulo="Nova venda" larga onClose={onClose}>
      <form className="at-modal-body vd" onSubmit={vender}>
        {!cat ? !err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : (
          <>
            <div className="es-campo">
              <label className="field-label" htmlFor="vd-pac">Paciente (opcional)</label>
              {paciente ? (
                <span className="vd-pac"><strong>{paciente.name}</strong><button type="button" className="pulso-icon-btn" onClick={() => setPaciente(null)} aria-label="Tirar o paciente"><X size={15} /></button></span>
              ) : (
                <>
                  <input id="vd-pac" className="input" autoComplete="off" placeholder="Nome ou telefone" value={buscaPac} onChange={(e) => setBuscaPac(e.target.value)} />
                  {achados.length > 0 && <ul className="vd-achados">{achados.map((p) => <li key={p.id}><button type="button" onClick={() => { setPaciente({ id: p.id, name: p.name }); setBuscaPac(""); }}>{p.name}<small>{p.phone}</small></button></li>)}</ul>}
                  <span className="field-hint">Com o paciente, aparecem os atendimentos dele que faltam pagar.</span>
                </>
              )}
            </div>
            {aReceber.some((a) => !linhas[`atendimento:${a.id}`]) && (
              <>
                <h3>Atendimentos a receber</h3>
                <ul className="vd-lista" aria-label="Atendimentos a receber">{itens.filter((i) => i.kind === "atendimento" && !linhas[i.chave]).map(botao)}</ul>
              </>
            )}

            <div className="vd-filtro">
              <div className="et-busca">
                <Search size={16} aria-hidden="true" />
                <input
                  className="input"
                  aria-label="Buscar serviço, produto ou kit"
                  placeholder="Serviço, produto ou código de barras"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    // O leitor de código de barras digita o código e aperta Enter.
                    e.preventDefault();
                    const c = busca.trim();
                    const i = (c && itens.find((x) => x.codigo === c)) || (lista.length === 1 ? lista[0] : null);
                    if (!i) return;
                    if (cabeMais(i)) { somar(i, 1); setErr(""); } else setErr(`${i.name}: não tem mais no estoque.`);
                    setBusca("");
                  }}
                />
              </div>
              <div className="cx-tipos" role="radiogroup" aria-label="Mostrar">
                {([["", "Tudo"], ["servico", "Serviços"], ["produto", "Produtos"]] as const).map(([k, l]) => (
                  <button key={k} type="button" role="radio" aria-checked={grupo === k} className={grupo === k ? "is-on" : ""} onClick={() => setGrupo(k)}>{l}</button>
                ))}
              </div>
            </div>
            <ul className="vd-lista" aria-label="À venda">
              {lista.map(botao)}
              {lista.length === 0 && <li className="asp-vazio">{busca ? "Nada com esse nome." : "Nada à venda ainda. O preço fica no cadastro do serviço ou do produto."}</li>}
            </ul>
          </>
        )}

        {cat && carrinho.length > 0 && (
          <>
            <h3>Nesta venda</h3>
            <ul className="vd-carrinho" aria-label="Itens da venda">
              {carrinho.map((i, n) => {
                const l = linhas[i.chave];
                const comProf = i.kind !== "atendimento";
                return (
                  <li key={i.chave}>
                    <span className="vd-nome">{i.name}{i.profissional && <small>{i.profissional}</small>}</span>
                    <span className="vd-qtd">
                      <button type="button" className="pulso-icon-btn" onClick={() => somar(i, -1)} aria-label={l.qty === 1 ? `Tirar ${i.name}` : `Menos um ${i.name}`}>{l.qty === 1 ? <Trash2 size={15} /> : <Minus size={15} />}</button>
                      {i.kind !== "atendimento" && (
                        <>
                          <b className="mono">{l.qty}</b>
                          <button type="button" className="pulso-icon-btn" disabled={!cabeMais(i)} onClick={() => somar(i, 1)} aria-label={`Mais um ${i.name}`}><Plus size={15} /></button>
                        </>
                      )}
                      <button type="button" className={`pulso-icon-btn${l.aberta ? " is-on" : ""}`} aria-expanded={l.aberta} onClick={() => mudar(i, { aberta: !l.aberta })} aria-label={`Ajustar ${i.name}`} title={cat.gestao ? "Preço, desconto e profissional" : "Desconto e profissional"}><SlidersHorizontal size={15} /></button>
                    </span>
                    <b className="mono">{formatCurrency(cheioDe(i) - descDe(i))}{descDe(i) > 0 && <s>{formatCurrency(cheioDe(i))}</s>}</b>
                    {(l.aberta || i.kind === "servico") && (
                      <div className="vd-ajuste es-campos">
                        {comProf && (
                          <div className="es-campo">
                            <label className="field-label" htmlFor={`vd-prof-${n}`}>{i.kind === "servico" ? "Quem faz" : "Quem vendeu"}</label>
                            <select id={`vd-prof-${n}`} className="select" value={l.prof} onChange={(e) => mudar(i, { prof: e.target.value })}>
                              <option value="">Sem comissão</option>
                              {cat.profissionais.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          </div>
                        )}
                        {l.aberta && cat.gestao && (
                          <div className="es-campo">
                            <label className="field-label" htmlFor={`vd-preco-${n}`}>Preço de cada (R$)</label>
                            <input id={`vd-preco-${n}`} className="input mono" inputMode="decimal" placeholder={(i.preco / 100).toFixed(2).replace(".", ",")} value={l.preco} onChange={(e) => mudar(i, { preco: e.target.value })} />
                          </div>
                        )}
                        {l.aberta && <CampoDesconto id={`vd-desc-${n}`} label="Desconto neste item" valor={l.desconto} onChange={(d) => mudar(i, { desconto: d })} />}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="es-campos">
              <CampoDesconto id="vd-desc" label="Desconto na venda" valor={desconto} onChange={setDesconto} />
              {cat.campos.map((c) => (
                <div key={c.id} className="es-campo">
                  <label className="field-label" htmlFor={`vd-${c.id}`}>{c.name}{c.required ? "" : " (opcional)"}</label>
                  {c.type === "lista" ? (
                    <select id={`vd-${c.id}`} className="select" required={c.required} value={campos[c.id!] || ""} onChange={(e) => setCampos({ ...campos, [c.id!]: e.target.value })}>
                      <option value="">Escolha</option>
                      {c.options.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input id={`vd-${c.id}`} className="input" type={c.type === "data" ? "date" : "text"} inputMode={c.type === "numero" ? "decimal" : undefined} maxLength={200} required={c.required} value={campos[c.id!] || ""} onChange={(e) => setCampos({ ...campos, [c.id!]: e.target.value })} />
                  )}
                </div>
              ))}
            </div>
            {!cat.gestao && cat.limiteDesconto < 100 && <p className="field-hint">Seu desconto vai até {String(cat.limiteDesconto).replace(".", ",")}%. Mais que isso, a gestão precisa registrar.</p>}

            <dl className="vd-soma">
              {bruto !== total && <><div><dt>Itens</dt><dd className="mono">{formatCurrency(bruto)}</dd></div><div><dt>Descontos</dt><dd className="mono">- {formatCurrency(bruto - total)}</dd></div></>}
              <div><dt>Total</dt><dd className="mono">{formatCurrency(total)}</dd></div>
            </dl>

            <h3>Pagamento</h3>
            <label className="et-check"><input type="checkbox" checked={emAberto} onChange={(e) => setEmAberto(e.target.checked)} /> Receber só uma parte agora, ou nada</label>
            <Pagamentos pagos={pagos} onChange={setPagos} total={total} livre={emAberto} />
            <div className="es-campos">
              {emAberto && falta > 0 && (
                <div className="es-campo">
                  <label className="field-label" htmlFor="vd-vence">Restam {formatCurrency(falta)}, para</label>
                  <input id="vd-vence" className="input" type="date" min={hoje} required value={vence} onChange={(e) => setVence(e.target.value)} />
                </div>
              )}
              <div className="es-campo">
                <label className="field-label" htmlFor="vd-dia">Dia em que recebeu</label>
                <input id="vd-dia" className="input" type="date" max={hoje} min={maisDias(hoje, -90)} value={pagoEm || hoje} onChange={(e) => setPagoEm(e.target.value)} />
                {pagoEm && pagoEm !== hoje && <span className="field-hint">Vai para o Financeiro nesse dia e não entra no caixa aberto.</span>}
              </div>
            </div>
            {emDinheiro > 0 && (
              <div className="vd-troco">
                <label className="field-label" htmlFor="vd-entregue">Recebeu em dinheiro (R$)</label>
                <input id="vd-entregue" className="input mono" inputMode="decimal" placeholder="Para calcular o troco" value={entregue} onChange={(e) => setEntregue(e.target.value)} />
                {paraCentavos(entregue) > 0 && <strong role="status" className={troco < 0 ? "is-falta" : ""}>{troco < 0 ? `Falta ${formatCurrency(-troco)}` : `Troco ${formatCurrency(troco)}`}</strong>}
              </div>
            )}
            {taxas > 0 && <p className="field-hint">Depois da taxa da maquininha, entram cerca de {formatCurrency(recebido - taxas)}.</p>}
          </>
        )}
        {err && <div className="auth-error" role="alert">{err}</div>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !carrinho.length}>{busy ? "Registrando..." : !carrinho.length ? "Escolha os itens" : recebido > 0 ? `Receber ${formatCurrency(recebido)}` : "Deixar em aberto"}</button>
        </footer>
      </form>
    </Janela>
  );
};
