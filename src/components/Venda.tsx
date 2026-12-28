import React, { useEffect, useMemo, useState } from "react";
import { Gift, Loader2, Minus, Package, Plus, Search, Trash2, X } from "lucide-react";
import { api, formatCurrency, type CaixaCatalogo, type CaixaEstado } from "../lib/api";
import { deCentavos, erroTexto, paraCentavos } from "../lib/estetica";
import { FORMAS_PAGAMENTO } from "../lib/pagamento";
import { Janela } from "./Janela";

type Item = { chave: string; kind: "produto" | "kit"; id: string; name: string; preco: number; tem: number; detalhe: string; usa: Array<{ produtoId: string; qty: number }> };
type Pagamento = { method: string; valor: string };
const simples = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Venda de produtos e kits no balcão: escolhe, cobra e o estoque baixa sozinho. */
export const Venda: React.FC<{ onClose: () => void; onSalvo: (e: CaixaEstado, texto: string) => void }> = ({ onClose, onSalvo }) => {
  const [cat, setCat] = useState<CaixaCatalogo | null>(null);
  const [busca, setBusca] = useState("");
  const [qtds, setQtds] = useState<Record<string, number>>({});
  const [desconto, setDesconto] = useState("");
  const [pagos, setPagos] = useState<Pagamento[]>([{ method: "dinheiro", valor: "" }]);
  const [entregue, setEntregue] = useState("");
  const [paciente, setPaciente] = useState<{ id: string; name: string } | null>(null);
  const [buscaPac, setBuscaPac] = useState("");
  const [achados, setAchados] = useState<Array<{ id: string; name: string; phone?: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.caixa.catalogo().then(setCat, (e) => { setErr(erroTexto(e, "Não foi possível abrir os produtos.")); setCat({ produtos: [], kits: [] }); });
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

  const itens = useMemo<Item[]>(() => [
    ...(cat?.kits || []).map((k) => ({ chave: `kit:${k.id}`, kind: "kit" as const, id: k.id, name: k.name, preco: k.preco, tem: k.tem, detalhe: k.itens.map((i) => `${i.qty > 1 ? `${i.qty}x ` : ""}${i.nome}`).join(" + "), usa: k.itens })),
    ...(cat?.produtos || []).map((p) => ({ chave: `produto:${p.id}`, kind: "produto" as const, id: p.id, name: p.name, preco: p.preco, tem: p.tem, detalhe: p.codigo, usa: [{ produtoId: p.id, qty: 1 }] })),
  ], [cat]);
  const lista = itens.filter((i) => simples(`${i.name} ${i.detalhe}`).includes(simples(busca.trim())));
  const carrinho = itens.filter((i) => qtds[i.chave]);

  /** Kit e produto solto dividem o mesmo estoque: conta o que já está na venda. */
  const cabeMais = (i: Item) => {
    const usado = new Map<string, number>();
    for (const c of carrinho) for (const u of c.usa) usado.set(u.produtoId, (usado.get(u.produtoId) || 0) + u.qty * qtds[c.chave]);
    return i.tem > (qtds[i.chave] || 0) && i.usa.every((u) => {
      const p = cat?.produtos.find((x) => x.id === u.produtoId);
      return !p || (usado.get(u.produtoId) || 0) + u.qty <= p.tem;
    });
  };
  const mudar = (i: Item, n: number) => setQtds((q) => ({ ...q, [i.chave]: Math.max(0, (q[i.chave] || 0) + n) }));

  const bruto = carrinho.reduce((n, i) => n + i.preco * qtds[i.chave], 0);
  const descontoCents = paraCentavos(desconto);
  const total = Math.max(0, bruto - descontoCents);
  // Uma forma só paga tudo; dividindo, a última leva o que falta.
  const antes = pagos.slice(0, -1).reduce((n, p) => n + paraCentavos(p.valor), 0);
  const valorDe = (i: number) => (i === pagos.length - 1 ? total - antes : paraCentavos(pagos[i].valor));
  const emDinheiro = pagos.reduce((n, p, i) => n + (p.method === "dinheiro" ? valorDe(i) : 0), 0);
  const troco = paraCentavos(entregue) - emDinheiro;
  const pagar = (i: number, x: Partial<Pagamento>) => setPagos((ps) => ps.map((p, n) => (n === i ? { ...p, ...x } : p)));

  const vender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (descontoCents >= bruto) return setErr("O desconto precisa ser menor que o total.");
    if (pagos.some((_, i) => valorDe(i) <= 0)) return setErr("Confira quanto foi pago em cada forma.");
    setBusy(true);
    setErr("");
    try {
      const r = await api.caixa.vender({
        itens: carrinho.map((i) => ({ kind: i.kind, id: i.id, qty: qtds[i.chave] })),
        discountCents: descontoCents,
        totalCents: total,
        patientId: paciente?.id,
        pagamentos: pagos.map((p, i) => ({ method: p.method, amountCents: valorDe(i) })),
      });
      onSalvo(r, `Venda de ${formatCurrency(total)} registrada. O estoque já baixou.${emDinheiro > 0 && troco > 0 ? ` Troco: ${formatCurrency(troco)}.` : ""}`);
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível vender."));
      setBusy(false);
    }
  };

  return (
    <Janela titulo="Vender produtos" larga onClose={onClose}>
      <form className="at-modal-body vd" onSubmit={vender}>
        {!cat ? <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : itens.length === 0 ? (
          !err && <p className="asp-vazio">Nenhum produto à venda. A gestão coloca o preço de venda no cadastro do produto, em Estoque.</p>
        ) : (
          <>
            <div className="et-busca">
              <Search size={16} aria-hidden="true" />
              <input
                className="input"
                autoFocus
                aria-label="Buscar produto ou kit"
                placeholder="Nome ou código de barras"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  // O leitor de código de barras digita o código e aperta Enter.
                  e.preventDefault();
                  const c = busca.trim();
                  const p = cat.produtos.find((x) => c && x.codigo === c);
                  const i = (p && itens.find((x) => x.chave === `produto:${p.id}`)) || (lista.length === 1 ? lista[0] : null);
                  if (!i) return;
                  if (cabeMais(i)) { mudar(i, 1); setErr(""); } else setErr(`${i.name}: não tem mais no estoque.`);
                  setBusca("");
                }}
              />
            </div>
            <ul className="vd-lista" aria-label="Produtos à venda">
              {lista.map((i) => (
                <li key={i.chave}>
                  <button type="button" disabled={!cabeMais(i)} onClick={() => mudar(i, 1)} aria-label={`Colocar ${i.name} na venda`}>
                    {i.kind === "kit" ? <Gift size={18} aria-hidden="true" /> : <Package size={18} aria-hidden="true" />}
                    <span><strong>{i.name}</strong><small>{i.kind === "kit" ? i.detalhe : i.tem > 0 ? `${i.tem} no estoque` : "Acabou"}{i.kind === "kit" && i.tem === 0 ? " · acabou" : ""}</small></span>
                    <b className="mono">{formatCurrency(i.preco)}</b>
                  </button>
                </li>
              ))}
              {lista.length === 0 && <li className="asp-vazio">Nada com esse nome.</li>}
            </ul>
          </>
        )}

        {carrinho.length > 0 && (
          <>
            <h3>Nesta venda</h3>
            <ul className="vd-carrinho" aria-label="Itens da venda">
              {carrinho.map((i) => (
                <li key={i.chave}>
                  <span className="vd-nome">{i.name}</span>
                  <span className="vd-qtd">
                    <button type="button" className="pulso-icon-btn" onClick={() => mudar(i, -1)} aria-label={qtds[i.chave] === 1 ? `Tirar ${i.name}` : `Menos um ${i.name}`}>{qtds[i.chave] === 1 ? <Trash2 size={15} /> : <Minus size={15} />}</button>
                    <b className="mono">{qtds[i.chave]}</b>
                    <button type="button" className="pulso-icon-btn" disabled={!cabeMais(i)} onClick={() => mudar(i, 1)} aria-label={`Mais um ${i.name}`}><Plus size={15} /></button>
                  </span>
                  <b className="mono">{formatCurrency(i.preco * qtds[i.chave])}</b>
                </li>
              ))}
            </ul>

            <div className="es-campos">
              <div className="es-campo">
                <label className="field-label" htmlFor="vd-pac">Paciente (opcional)</label>
                {paciente ? (
                  <span className="vd-pac"><strong>{paciente.name}</strong><button type="button" className="pulso-icon-btn" onClick={() => setPaciente(null)} aria-label="Tirar o paciente"><X size={15} /></button></span>
                ) : (
                  <>
                    <input id="vd-pac" className="input" autoComplete="off" placeholder="Nome ou telefone" value={buscaPac} onChange={(e) => setBuscaPac(e.target.value)} />
                    {achados.length > 0 && <ul className="vd-achados">{achados.map((p) => <li key={p.id}><button type="button" onClick={() => { setPaciente({ id: p.id, name: p.name }); setBuscaPac(""); }}>{p.name}<small>{p.phone}</small></button></li>)}</ul>}
                  </>
                )}
              </div>
              <div className="es-campo">
                <label className="field-label" htmlFor="vd-desc">Desconto (R$)</label>
                <input id="vd-desc" className="input mono" inputMode="decimal" placeholder="0,00" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
              </div>
            </div>

            <h3>Pagamento</h3>
            {pagos.map((p, i) => (
              <div key={i} className="vd-pago">
                <select className="select" aria-label={`Forma de pagamento${pagos.length > 1 ? ` ${i + 1}` : ""}`} value={p.method} onChange={(e) => pagar(i, { method: e.target.value })}>
                  {FORMAS_PAGAMENTO.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
                {i < pagos.length - 1
                  ? <input className="input mono" inputMode="decimal" placeholder="0,00" aria-label={`Valor na forma ${i + 1} (R$)`} value={p.valor} onChange={(e) => pagar(i, { valor: e.target.value })} />
                  : <strong className="mono">{formatCurrency(Math.max(0, valorDe(i)))}</strong>}
                {pagos.length > 1 && <button type="button" className="pulso-icon-btn" onClick={() => setPagos((ps) => ps.filter((_, n) => n !== i))} aria-label={`Tirar a forma ${i + 1}`}><X size={15} /></button>}
              </div>
            ))}
            {pagos.length < 3 && <button type="button" className="btn btn-ghost btn-sm vd-dividir" onClick={() => setPagos((ps) => [...ps.slice(0, -1), { ...ps[ps.length - 1], valor: deCentavos(Math.floor(Math.max(0, valorDe(ps.length - 1)) / 2)) }, { method: "pix", valor: "" }])}><Plus size={14} /> Dividir em outra forma</button>}
            {emDinheiro > 0 && (
              <div className="vd-troco">
                <label className="field-label" htmlFor="vd-entregue">Recebeu em dinheiro (R$)</label>
                <input id="vd-entregue" className="input mono" inputMode="decimal" placeholder="Para calcular o troco" value={entregue} onChange={(e) => setEntregue(e.target.value)} />
                {paraCentavos(entregue) > 0 && <strong role="status" className={troco < 0 ? "is-falta" : ""}>{troco < 0 ? `Falta ${formatCurrency(-troco)}` : `Troco ${formatCurrency(troco)}`}</strong>}
              </div>
            )}
          </>
        )}
        {err && <div className="auth-error" role="alert">{err}</div>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !carrinho.length}>{busy ? "Registrando..." : carrinho.length ? `Receber ${formatCurrency(total)}` : "Escolha os produtos"}</button>
        </footer>
      </form>
    </Janela>
  );
};
