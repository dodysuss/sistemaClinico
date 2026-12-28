import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ChevronDown, Gift, History, Loader2, Minus, PackagePlus, Pencil, Plus, Save, Search, Truck, Undo2 } from "lucide-react";
import { api, formatCurrency, type EstoqueEstado, type EstoqueFornecedor, type EstoqueKit, type EstoqueLote, type EstoqueMovimento, type EstoqueProduto, type PontoTipo, type PontoUnidade } from "../lib/api";
import { PONTO_TIPOS, dataHora, deCentavos, erroTexto, numeroBr, paraCentavos } from "../lib/estetica";
import { nomeDaForma } from "../lib/pagamento";
import type { Access } from "../lib/spaces";
import { Janela } from "../components/Janela";
import { LinhasDeProduto, type LinhaProduto } from "../components/LinhasDeProduto";
import "../styles/estoque.css";

type Salvo = (e: EstoqueEstado, aviso: string) => void;
type Filtro = "todos" | "baixo" | "vencendo" | "vencido";
const UNIDADES: Array<{ id: PontoUnidade; label: string }> = [
  { id: "U", label: "Unidades (U)" },
  { id: "mL", label: "Mililitros (mL)" },
  { id: "mg", label: "Miligramas (mg)" },
  { id: "un", label: "Itens (un)" },
];
const TIPO_MOV: Record<EstoqueMovimento["kind"], string> = { entrada: "Entrada", uso: "Uso", perda: "Perda", contagem: "Contagem", aplicacao: "Aplicação em paciente", venda: "Venda", servico: "Usado em serviço" };
const nomeDe = (p: Pick<EstoqueProduto, "name" | "brand">) => [p.name, p.brand].filter(Boolean).join(" · ");
const mesBr = (v: string) => v.split("-").reverse().join("/");
const loteNome = (l: EstoqueLote) => (l.lote ? `Lote ${l.lote}` : "Sem lote");
const soNumero = (v: string) => v.replace(/[^\d.,]/g, "").slice(0, 10);
const emNumero = (v: string) => Number(v.trim().replace(",", ".")) || 0;

/** Janela com formulário: cuida do envio, do erro e do botão. */
const Formulario: React.FC<{ titulo: string; sub?: string; larga?: boolean; botao: string; onClose: () => void; enviar: () => Promise<void>; children: React.ReactNode }> = ({ titulo, sub, larga, botao, onClose, enviar, children }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Janela titulo={titulo} sub={sub} larga={larga} onClose={onClose}>
      <form
        className="at-modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await enviar();
          } catch (x) {
            setErr(erroTexto(x, "Não deu certo. Tente de novo."));
            setBusy(false);
          }
        }}
      >
        <div className="es-campos">{children}</div>
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} {botao}</button>
        </footer>
      </form>
    </Janela>
  );
};
const Campo: React.FC<{ id: string; label: string; dica?: string; largo?: boolean; children: React.ReactNode }> = ({ id, label, dica, largo, children }) => (
  <div className={`es-campo${largo ? " es-largo" : ""}`}>
    <label className="field-label" htmlFor={id}>{label}</label>
    {children}
    {dica && <span className="field-hint">{dica}</span>}
  </div>
);

const FormProduto: React.FC<{ p: EstoqueProduto | null; onClose: () => void; onSalvo: Salvo }> = ({ p, onClose, onSalvo }) => {
  const [f, setF] = useState({ name: p?.name || "", brand: p?.brand || "", tipo: (p?.tipo || "") as PontoTipo | "", unit: (p?.unit || "un") as PontoUnidade, packName: p?.packName || "", packSize: numeroBr(p?.packSize || 1).replace(/\./g, ""), minimo: p?.minimo ? numeroBr(p.minimo).replace(/\./g, "") : "", active: p?.active ?? true, venda: deCentavos(p?.precoVenda || 0), codigo: p?.codigo || "" });
  const set = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));
  const vendavel = !f.tipo && f.unit === "un";
  const body = { ...f, precoVenda: vendavel ? paraCentavos(f.venda) : 0 };
  return (
    <Formulario titulo={p ? "Editar produto" : "Novo produto"} larga botao="Salvar" onClose={onClose} enviar={async () => onSalvo(p ? await api.estoque.salvarProduto(p.id, body) : await api.estoque.criarProduto(body), "Produto salvo.")}>
      <Campo id="et-nome" label="Nome"><input id="et-nome" className="input" required maxLength={100} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Toxina botulínica 100 U" /></Campo>
      <Campo id="et-marca" label="Marca (opcional)"><input id="et-marca" className="input" maxLength={60} value={f.brand} onChange={(e) => set({ brand: e.target.value })} /></Campo>
      <Campo id="et-tipo" label="É injetável?" dica="Injetável aparece no mapa e pede lote e validade.">
        <select id="et-tipo" className="select" value={f.tipo} onChange={(e) => { const tipo = e.target.value as PontoTipo | ""; const u = PONTO_TIPOS.find((t) => t.id === tipo)?.unidade; set({ tipo, ...(u && !p ? { unit: u } : {}) }); }}>
          <option value="">Não, é material de uso</option>
          {PONTO_TIPOS.map((t) => <option key={t.id} value={t.id}>Sim: {t.label}</option>)}
        </select>
      </Campo>
      <Campo id="et-un" label="Unidade de uso"><select id="et-un" className="select" value={f.unit} onChange={(e) => set({ unit: e.target.value as PontoUnidade })}>{UNIDADES.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></Campo>
      <Campo id="et-emb" label="Embalagem"><input id="et-emb" className="input" maxLength={30} value={f.packName} onChange={(e) => set({ packName: e.target.value })} placeholder="Ex.: frasco, seringa, caixa" /></Campo>
      <Campo id="et-porem" label={`Quanto vem em cada (${f.unit})`}><input id="et-porem" className="input mono" inputMode="decimal" required value={f.packSize} onChange={(e) => set({ packSize: soNumero(e.target.value) })} /></Campo>
      <Campo id="et-min" label={`Avisar quando chegar a (${f.unit})`} dica="Vazio = sem aviso."><input id="et-min" className="input mono" inputMode="decimal" value={f.minimo} onChange={(e) => set({ minimo: soNumero(e.target.value) })} /></Campo>
      {vendavel && <Campo id="et-venda" label="Preço de venda por item (R$)" dica="Vazio = não é vendido no Caixa."><input id="et-venda" className="input mono" inputMode="decimal" placeholder="0,00" value={f.venda} onChange={(e) => set({ venda: e.target.value })} /></Campo>}
      {vendavel && <Campo id="et-cod" label="Código de barras (opcional)" dica="Use o leitor ou digite."><input id="et-cod" className="input mono" maxLength={40} value={f.codigo} onChange={(e) => set({ codigo: e.target.value })} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} /></Campo>}
      {p && <label className="et-check"><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> Produto em uso</label>}
    </Formulario>
  );
};

const FormEntrada: React.FC<{ estado: EstoqueEstado; inicial: string; gestao: boolean; onClose: () => void; onSalvo: Salvo }> = ({ estado, inicial, gestao, onClose, onSalvo }) => {
  const ativos = estado.produtos.filter((p) => p.active);
  const [f, setF] = useState({ produtoId: inicial || ativos[0]?.id || "", embalagens: "1", lote: "", validade: "", fornecedorId: "", valor: "", fin: "nao" as "nao" | "pago" | "pagar", method: "pix", vence: "" });
  const set = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));
  const p = ativos.find((x) => x.id === f.produtoId);
  const total = p ? emNumero(f.embalagens) * p.packSize : 0;
  const enviar = async () => {
    const e = await api.estoque.entrada({
      produtoId: f.produtoId,
      embalagens: f.embalagens,
      lote: f.lote,
      validade: f.validade,
      fornecedorId: f.fornecedorId || undefined,
      ...(gestao ? { totalCents: paraCentavos(f.valor), pagamento: f.fin === "nao" ? undefined : { pago: f.fin === "pago", method: f.method, vence: f.vence } } : {}),
    });
    onSalvo(e, `Entrada de ${numeroBr(total)} ${p?.unit || ""} registrada.`);
  };
  return (
    <Formulario titulo="Entrada de mercadoria" sub="Cada compra vira um lote com saldo próprio." larga botao="Registrar entrada" onClose={onClose} enviar={enviar}>
      <Campo id="en-prod" label="Produto" largo><select id="en-prod" className="select" value={f.produtoId} onChange={(e) => set({ produtoId: e.target.value })}>{ativos.map((x) => <option key={x.id} value={x.id}>{nomeDe(x)}</option>)}</select></Campo>
      <Campo id="en-qtd" label={`Quantidade (${p?.packName || "embalagens"})`} dica={p && p.packSize !== 1 ? `São ${numeroBr(total)} ${p.unit} no total.` : undefined}><input id="en-qtd" className="input mono" inputMode="decimal" required value={f.embalagens} onChange={(e) => set({ embalagens: soNumero(e.target.value) })} /></Campo>
      <Campo id="en-lote" label={p?.tipo ? "Lote" : "Lote (opcional)"}><input id="en-lote" className="input mono" maxLength={60} required={Boolean(p?.tipo)} value={f.lote} onChange={(e) => set({ lote: e.target.value })} /></Campo>
      <Campo id="en-val" label={p?.tipo ? "Validade" : "Validade (opcional)"}><input id="en-val" type="month" className="input" placeholder="AAAA-MM" required={Boolean(p?.tipo)} value={f.validade} onChange={(e) => set({ validade: e.target.value })} /></Campo>
      <Campo id="en-forn" label="Fornecedor"><select id="en-forn" className="select" value={f.fornecedorId} onChange={(e) => set({ fornecedorId: e.target.value })}><option value="">Não informado</option>{estado.fornecedores.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Campo>
      {gestao && (
        <>
          <Campo id="en-valor" label="Valor total da compra (R$)"><input id="en-valor" className="input mono" inputMode="decimal" placeholder="0,00" value={f.valor} onChange={(e) => set({ valor: e.target.value })} /></Campo>
          <Campo id="en-fin" label="Lançar no Financeiro?">
            <select id="en-fin" className="select" value={f.fin} onChange={(e) => set({ fin: e.target.value as typeof f.fin })}>
              <option value="nao">Não lançar</option>
              <option value="pago">Sim, já paguei</option>
              <option value="pagar">Sim, vou pagar depois</option>
            </select>
          </Campo>
          {f.fin !== "nao" && <Campo id="en-forma" label="Forma de pagamento"><select id="en-forma" className="select" value={f.method} onChange={(e) => set({ method: e.target.value })}>{["pix", "dinheiro", "cartao_debito", "cartao_credito", "transferencia"].map((m) => <option key={m} value={m}>{nomeDaForma(m)}</option>)}</select></Campo>}
          {f.fin === "pagar" && <Campo id="en-vence" label="Vence em"><input id="en-vence" type="date" className="input" required value={f.vence} onChange={(e) => set({ vence: e.target.value })} /></Campo>}
        </>
      )}
    </Formulario>
  );
};

/** Saída (uso ou perda) e contagem do lote. */
const FormLote: React.FC<{ p: EstoqueProduto; l: EstoqueLote; modo: "saida" | "contar"; onClose: () => void; onSalvo: Salvo }> = ({ p, l, modo, onClose, onSalvo }) => {
  const [kind, setKind] = useState<"uso" | "perda">(l.situacao === "vencido" ? "perda" : "uso");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState(l.situacao === "vencido" ? "Venceu" : "");
  const contar = modo === "contar";
  const enviar = async () => onSalvo(contar ? await api.estoque.contar({ loteId: l.id, contado: qty, note }) : await api.estoque.saida({ loteId: l.id, kind, qty, note }), contar ? "Saldo corrigido." : "Saída registrada.");
  return (
    <Formulario titulo={contar ? "Contar estoque" : "Dar saída"} sub={`${nomeDe(p)} · ${loteNome(l)} · saldo ${numeroBr(l.saldo)} ${p.unit}`} botao={contar ? "Corrigir saldo" : "Dar saída"} onClose={onClose} enviar={enviar}>
      {!contar && (
        <div className="cx-tipos et-dois es-largo" role="radiogroup" aria-label="Tipo de saída">
          <button type="button" role="radio" aria-checked={kind === "uso"} className={kind === "uso" ? "is-on" : ""} onClick={() => setKind("uso")}>Uso</button>
          <button type="button" role="radio" aria-checked={kind === "perda"} className={kind === "perda" ? "is-on" : ""} onClick={() => setKind("perda")}>Perda</button>
        </div>
      )}
      <Campo id="lt-qtd" label={contar ? `Quanto tem de verdade (${p.unit})` : `Quantidade (${p.unit})`} largo><input id="lt-qtd" className="input mono" inputMode="decimal" required autoFocus value={qty} onChange={(e) => setQty(soNumero(e.target.value))} /></Campo>
      <Campo id="lt-nota" label={contar || kind === "perda" ? "Motivo" : "Observação (opcional)"} largo><input id="lt-nota" className="input" maxLength={200} required={contar || kind === "perda"} value={note} onChange={(e) => setNote(e.target.value)} placeholder={contar ? "Ex.: conferência do mês" : kind === "perda" ? "Ex.: quebrou, venceu, sobrou no frasco" : ""} /></Campo>
    </Formulario>
  );
};

const Fornecedores: React.FC<{ lista: EstoqueFornecedor[]; onClose: () => void; onSalvo: Salvo }> = ({ lista, onClose, onSalvo }) => {
  const [ed, setEd] = useState<EstoqueFornecedor | "novo" | null>(null);
  if (ed) return <FormFornecedor f={ed === "novo" ? null : ed} onClose={() => setEd(null)} onSalvo={(e, a) => { onSalvo(e, a); setEd(null); }} />;
  return (
    <Janela titulo="Fornecedores" onClose={onClose}>
      <div className="at-modal-body">
        {lista.length === 0 ? <p className="asp-vazio">Nenhum fornecedor ainda.</p> : (
          <ul className="es-linhas">
            {lista.map((f) => (
              <li key={f.id}>
                <span><strong>{f.name}</strong>{!f.active && " (inativo)"}<br /><span className="es-fraco">{[f.phone, f.email].filter(Boolean).join(" · ") || "Sem contato"}</span></span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEd(f)}><Pencil size={14} /> Editar</button>
              </li>
            ))}
          </ul>
        )}
        <footer className="at-modal-foot"><button type="button" className="btn btn-primary" onClick={() => setEd("novo")}><Plus size={16} /> Novo fornecedor</button></footer>
      </div>
    </Janela>
  );
};
const FormFornecedor: React.FC<{ f: EstoqueFornecedor | null; onClose: () => void; onSalvo: Salvo }> = ({ f, onClose, onSalvo }) => {
  const [v, setV] = useState({ name: f?.name || "", doc: f?.doc || "", phone: f?.phone || "", email: f?.email || "", note: f?.note || "", active: f?.active ?? true });
  const campo = (k: "name" | "doc" | "phone" | "email" | "note", label: string, max: number) => (
    <Campo id={`fo-${k}`} label={label}><input id={`fo-${k}`} className="input" maxLength={max} required={k === "name"} value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></Campo>
  );
  return (
    <Formulario titulo={f ? "Editar fornecedor" : "Novo fornecedor"} larga botao="Salvar" onClose={onClose} enviar={async () => onSalvo(f ? await api.estoque.salvarFornecedor(f.id, v) : await api.estoque.criarFornecedor(v), "Fornecedor salvo.")}>
      {campo("name", "Nome", 120)}
      {campo("doc", "CNPJ ou CPF (opcional)", 18)}
      {campo("phone", "Telefone (opcional)", 20)}
      {campo("email", "E-mail (opcional)", 160)}
      {campo("note", "Observação (opcional)", 400)}
      {f && <label className="et-check"><input type="checkbox" checked={v.active} onChange={(e) => setV((x) => ({ ...x, active: e.target.checked }))} /> Fornecedor em uso</label>}
    </Formulario>
  );
};

const Kits: React.FC<{ estado: EstoqueEstado; onClose: () => void; onSalvo: Salvo }> = ({ estado, onClose, onSalvo }) => {
  const [ed, setEd] = useState<EstoqueKit | "novo" | null>(null);
  if (ed) return <FormKit k={ed === "novo" ? null : ed} produtos={estado.produtos} onClose={() => setEd(null)} onSalvo={(e, a) => { onSalvo(e, a); setEd(null); }} />;
  return (
    <Janela titulo="Kits" sub="Produtos vendidos juntos no Caixa, por um preço só." onClose={onClose}>
      <div className="at-modal-body">
        {estado.kits.length === 0 ? <p className="asp-vazio">Nenhum kit ainda.</p> : (
          <ul className="es-linhas">
            {estado.kits.map((k) => (
              <li key={k.id}>
                <span>
                  <strong>{k.name}</strong> · <b className="mono">{formatCurrency(k.preco)}</b>{!k.active && " (fora de venda)"}
                  {k.active && k.itens.some((i) => !i.emUso) && <> <span className="badge badge-warn">Tem produto fora de uso</span></>}
                  <br /><span className="es-fraco">{k.itens.map((i) => `${i.qty}x ${i.nome}`).join(" + ")}</span>
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEd(k)}><Pencil size={14} /> Editar</button>
              </li>
            ))}
          </ul>
        )}
        <footer className="at-modal-foot"><button type="button" className="btn btn-primary" onClick={() => setEd("novo")}><Plus size={16} /> Novo kit</button></footer>
      </div>
    </Janela>
  );
};
const FormKit: React.FC<{ k: EstoqueKit | null; produtos: EstoqueProduto[]; onClose: () => void; onSalvo: Salvo }> = ({ k, produtos, onClose, onSalvo }) => {
  const [name, setName] = useState(k?.name || "");
  const [preco, setPreco] = useState(deCentavos(k?.preco || 0));
  const [active, setActive] = useState(k?.active ?? true);
  const [itens, setItens] = useState<LinhaProduto[]>(k ? k.itens.map((i) => ({ produtoId: i.produtoId, qty: String(i.qty) })) : [{ produtoId: "", qty: "1" }]);
  // Só compara quando todos os itens têm preço próprio.
  const comPreco = itens.every((i) => !i.produtoId || produtos.find((p) => p.id === i.produtoId)?.precoVenda);
  const separado = !comPreco ? 0 : itens.reduce((n, i) => n + (produtos.find((p) => p.id === i.produtoId)?.precoVenda || 0) * (Number(i.qty) || 0), 0);
  const enviar = async () =>
    onSalvo(await api.estoque.salvarKit(k?.id || "", { name, preco: paraCentavos(preco), active, itens: itens.filter((i) => i.produtoId).map((i) => ({ produtoId: i.produtoId, qty: Number(i.qty) })) }), "Kit salvo.");
  return (
    <Formulario titulo={k ? "Editar kit" : "Novo kit"} larga botao="Salvar kit" onClose={onClose} enviar={enviar}>
      <Campo id="kt-nome" label="Nome"><input id="kt-nome" className="input" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Kit pós-peeling" /></Campo>
      <Campo id="kt-preco" label="Preço do kit (R$)" dica={separado > 0 ? `Separado sairia por ${formatCurrency(separado)}.` : undefined}><input id="kt-preco" className="input mono" inputMode="decimal" required placeholder="0,00" value={preco} onChange={(e) => setPreco(e.target.value)} /></Campo>
      <div className="es-largo"><LinhasDeProduto titulo="Produtos do kit" linhas={itens} opcoes={produtos.filter((p) => (p.active && p.unit === "un" && !p.tipo) || itens.some((i) => i.produtoId === p.id))} inteiro onMudar={setItens} /></div>
      {k && <label className="et-check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Kit à venda</label>}
    </Formulario>
  );
};

const Historico: React.FC<{ titulo: string; produtoId?: string; loteId?: string; onClose: () => void; onMudou: Salvo }> = ({ titulo, produtoId, loteId, onClose, onMudou }) => {
  const [movs, setMovs] = useState<EstoqueMovimento[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => api.estoque.movimentos({ produtoId, loteId }).then((r) => setMovs(r.movimentos), (e) => { setErr(erroTexto(e, "Não foi possível carregar.")); setMovs([]); }), [produtoId, loteId]);
  useEffect(() => void load(), [load]);
  const desfazer = async (m: EstoqueMovimento) => {
    if (!window.confirm(m.kind === "entrada" ? "Desfazer esta entrada? Se ela foi lançada no Financeiro, a despesa é cancelada." : "Desfazer este movimento?")) return;
    setErr("");
    try {
      onMudou(await api.estoque.desfazer(m.id), "Movimento desfeito.");
      await load();
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível desfazer."));
    }
  };
  return (
    <Janela titulo="Movimentos" sub={titulo} larga onClose={onClose}>
      <div className="at-modal-body">
        {err && <p className="anx-err" role="alert">{err}</p>}
        {movs === null ? <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : movs.length === 0 ? <p className="asp-vazio">Nenhum movimento ainda.</p> : (
          <ul className="es-linhas et-movs">
            {movs.map((m) => (
              <li key={m.id} className={m.desfeito ? "is-off" : ""}>
                <span>
                  <strong>{TIPO_MOV[m.kind]}</strong>{!produtoId && !loteId && ` · ${m.produto}`}{m.lote && ` · lote ${m.lote}`}{m.paciente && ` · ${m.paciente}`}{m.desfeito && " · desfeito"}
                  <br /><span className="es-fraco">{[dataHora(m.em), m.por, m.note, m.custoCents ? formatCurrency(m.custoCents) : ""].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="et-mov-fim">
                  <b className="mono">{m.qty > 0 ? "+" : ""}{numeroBr(m.qty)} {m.unit}</b>
                  {m.podeDesfazer && <button type="button" className="pulso-icon-btn" onClick={() => void desfazer(m)} aria-label={`Desfazer ${TIPO_MOV[m.kind].toLowerCase()}`} title="Desfazer"><Undo2 size={15} /></button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Janela>
  );
};

type Aberta =
  | { t: "produto"; p: EstoqueProduto | null }
  | { t: "entrada"; id: string }
  | { t: "lote"; p: EstoqueProduto; l: EstoqueLote; modo: "saida" | "contar" }
  | { t: "historico"; titulo: string; produtoId?: string; loteId?: string }
  | { t: "fornecedores" }
  | { t: "kits" };

/** Produtos, lotes, validade e movimentos do estoque. */
export const AdminEstoque: React.FC<{ accesses: Access[] }> = ({ accesses }) => {
  const gestao = accesses.includes("gestao");
  const recebe = gestao || accesses.includes("recepcao");
  const [e, setE] = useState<EstoqueEstado | null>(null);
  const [err, setErr] = useState("");
  const [aviso, setAviso] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState("");
  const [janela, setJanela] = useState<Aberta | null>(null);
  const fechar = useCallback(() => setJanela(null), []);
  useEffect(() => {
    api.estoque.ver().then(setE, (x) => setErr(erroTexto(x, "Não foi possível carregar o estoque.")));
  }, []);
  const salvo: Salvo = (novo, texto) => {
    setE(novo);
    setAviso(texto);
  };
  const salvoFecha: Salvo = (novo, texto) => {
    salvo(novo, texto);
    fechar();
  };

  const tem = (p: EstoqueProduto, s: EstoqueLote["situacao"]) => p.lotes.some((l) => l.situacao === s);
  const passa = (p: EstoqueProduto, f: Filtro) => (f === "todos" ? true : f === "baixo" ? p.baixo : tem(p, f));
  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (e?.produtos || []).filter((p) => passa(p, filtro) && (!t || `${nomeDe(p)} ${p.lotes.map((l) => l.lote).join(" ")}`.toLowerCase().includes(t)));
  }, [e, filtro, busca]);
  const conta = (f: Filtro) => (e?.produtos || []).filter((p) => passa(p, f)).length;

  return (
    <div className="page sv-page et">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Estoque</h1>
          <p className="page-sub">A baixa é automática ao vender no Caixa, concluir um serviço ou aplicar um injetável.{gestao && e?.valorCents ? ` Você tem ${formatCurrency(e.valorCents)} em estoque.` : ""}</p>
        </div>
        <div className="page-actions">
          {gestao && <button type="button" className="btn btn-secondary" onClick={() => setJanela({ t: "fornecedores" })}><Truck size={16} /> Fornecedores</button>}
          {gestao && <button type="button" className="btn btn-secondary" onClick={() => setJanela({ t: "kits" })}><Gift size={16} /> Kits</button>}
          {gestao && <button type="button" className="btn btn-secondary" onClick={() => setJanela({ t: "produto", p: null })}><PackagePlus size={16} /> Produto</button>}
          {recebe && Boolean(e?.produtos.some((p) => p.active)) && <button type="button" className="btn btn-primary" onClick={() => setJanela({ t: "entrada", id: "" })}><ArrowDownToLine size={16} /> Entrada</button>}
        </div>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      {aviso && <p className="et-aviso" role="status">{aviso}</p>}

      <section className="panel sv-panel" data-ajuda="estoque-lista">
        <div className="et-filtros">
          <div className="et-busca"><Search size={16} aria-hidden="true" /><input className="input" value={busca} onChange={(x) => setBusca(x.target.value)} placeholder="Produto, marca ou lote" aria-label="Buscar no estoque" /></div>
          <div className="es-opcoes" role="group" aria-label="Mostrar" data-ajuda="estoque-filtros">
            {([["todos", "Todos"], ["baixo", "Acabando"], ["vencendo", "Vencendo"], ["vencido", "Vencidos"]] as const).map(([id, label]) => (
              <button key={id} type="button" className={`ex-chip${filtro === id ? " is-on" : ""}`} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{label} ({conta(id)})</button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela({ t: "historico", titulo: "Todos os produtos" })}><History size={15} /> Movimentos</button>
        </div>
        {!e ? !err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : lista.length === 0 ? (
          <p className="asp-vazio">{e.produtos.length === 0 ? (gestao ? "Nenhum produto ainda. Comece em Produto e depois registre a Entrada." : "A gestão ainda não cadastrou produtos.") : "Nenhum produto neste filtro."}</p>
        ) : (
          <ul className="sv-list">
            {lista.map((p) => (
              <li key={p.id} className={`et-prod${p.active ? "" : " is-off"}`}>
                <button type="button" className="et-topo" aria-expanded={aberto === p.id} onClick={() => setAberto(aberto === p.id ? "" : p.id)}>
                  <span className="sv-main">
                    <strong>{nomeDe(p)}</strong>
                    <span className="et-selos">
                      {!p.active && <span className="badge badge-neutral">Fora de uso</span>}
                      {p.precoVenda > 0 && <span className="badge badge-neutral">À venda por {formatCurrency(p.precoVenda)}</span>}
                      {p.baixo && <span className="badge badge-warn">Acabando</span>}
                      {tem(p, "vencido") && <span className="badge badge-err">Tem lote vencido</span>}
                      {tem(p, "vencendo") && <span className="badge badge-warn">Vence em breve</span>}
                    </span>
                  </span>
                  <span className="et-saldo"><b className="mono">{numeroBr(p.saldo)} {p.unit}</b>{p.saldo > 0 && p.packName && p.packSize !== 1 && <small>{numeroBr(Math.round((p.saldo / p.packSize) * 10) / 10)} × {p.packName}</small>}</span>
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
                {aberto === p.id && (
                  <div className="et-corpo">
                    {p.lotes.length === 0 ? <p className="asp-vazio">Sem saldo. Registre uma entrada.</p> : (
                      <ul className="es-linhas">
                        {p.lotes.map((l) => (
                          <li key={l.id}>
                            <span>
                              <strong>{loteNome(l)}</strong> · <b className="mono">{numeroBr(l.saldo)} {p.unit}</b>
                              {l.saldo < 0 && <> <span className="badge badge-err">Confira a contagem</span></>}
                              {l.situacao === "vencido" && <> <span className="badge badge-err">Vencido</span></>}
                              {l.situacao === "vencendo" && <> <span className="badge badge-warn">Vence em breve</span></>}
                              <br /><span className="es-fraco">{[l.validade && `Validade ${mesBr(l.validade)}`, l.fornecedor, l.valorCents ? formatCurrency(l.valorCents) : ""].filter(Boolean).join(" · ") || "Sem validade"}</span>
                            </span>
                            <span className="asp-linha">
                              {l.saldo > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setJanela({ t: "lote", p, l, modo: "saida" })}><Minus size={14} /> Dar saída</button>}
                              {gestao && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela({ t: "lote", p, l, modo: "contar" })}>Contar</button>}
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela({ t: "historico", titulo: `${nomeDe(p)} · ${loteNome(l)}`, loteId: l.id })}>Movimentos</button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="asp-linha">
                      {recebe && p.active && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela({ t: "entrada", id: p.id })}><ArrowDownToLine size={14} /> Entrada</button>}
                      {gestao && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela({ t: "produto", p })}><Pencil size={14} /> Editar</button>}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela({ t: "historico", titulo: nomeDe(p), produtoId: p.id })}><History size={14} /> Histórico do produto</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {janela?.t === "produto" && <FormProduto p={janela.p} onClose={fechar} onSalvo={salvoFecha} />}
      {janela?.t === "entrada" && e && <FormEntrada estado={e} inicial={janela.id} gestao={gestao} onClose={fechar} onSalvo={salvoFecha} />}
      {janela?.t === "lote" && <FormLote p={janela.p} l={janela.l} modo={janela.modo} onClose={fechar} onSalvo={salvoFecha} />}
      {janela?.t === "historico" && <Historico {...janela} onClose={fechar} onMudou={salvo} />}
      {janela?.t === "kits" && e && <Kits estado={e} onClose={fechar} onSalvo={salvo} />}
      {janela?.t === "fornecedores" && e && <Fornecedores lista={e.fornecedores} onClose={fechar} onSalvo={salvo} />}
    </div>
  );
};
