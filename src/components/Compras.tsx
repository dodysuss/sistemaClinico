import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApagarRegistro } from "./ApagarRegistro";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Download, FileUp, Loader2, PackagePlus, Plus, Trash2, Undo2, UserPlus } from "lucide-react";
import { api, ApiError, formatCurrency, type Compra, type CompraDetalhe, type EstoqueEstado, type FornecedorInput, type PrecoRever } from "../lib/api";
import { deCentavos, diaBr, erroTexto, hojeSp, maisDias, numeroBr, paraCentavos } from "../lib/estetica";
import { baixarPlanilha, reaisCsv } from "../lib/exportar";
import { lerNota } from "../lib/nfe";
import { FORMAS_PAGAMENTO, nomeDaForma } from "../lib/pagamento";
import { FormFornecedor } from "./Fornecedores";
import { FormProduto, precoSugerido } from "./FormProduto";
import { Campo, Formulario } from "./Formulario";
import { Janela } from "./Janela";
import { Paginacao, usePaginacao } from "./Paginacao";
import "../styles/caixa.css";
import "../styles/compras.css";

const mesBr = (v: string) => v.split("-").reverse().join("/");
const soNumero = (v: string) => v.replace(/[^\d.,]/g, "").slice(0, 12);
const emNumero = (v: string) => Number(v.trim().replace(",", ".")) || 0;
const nomeDe = (p: { name: string; brand: string }) => [p.name, p.brand].filter(Boolean).join(" · ");
/** Mesmo dia do mês, `n` meses depois: dia 31 vira o último dia quando o mês é menor. */
function maisMeses(dia: string, n: number) {
  const [a, m, d] = dia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

interface Linha {
  id: number;
  produtoId: string;
  embalagens: string;
  valor: string;
  lote: string;
  validade: string;
  /** O que veio escrito na nota, quando a compra começou pelo XML. */
  daNota?: { codigo: string; ean: string; nome: string; unidade: string; qtd: number; fator: string };
}
type Parcela = { vence: string; valor: string };
let contador = 0;
const linhaNova = (): Linha => ({ id: ++contador, produtoId: "", embalagens: "1", valor: "", lote: "", validade: "" });
const qtdTexto = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

const NovaCompra: React.FC<{ e: EstoqueEstado; onEstado: (e: EstoqueEstado) => void; onVoltar: () => void; onSalva: (c: CompraDetalhe, precos: PrecoRever[]) => void }> = ({ e, onEstado, onVoltar, onSalva }) => {
  const hoje = hojeSp();
  const [f, setF] = useState({ fornecedorId: "", nota: "", serie: "", chave: "", emitidaEm: hoje, chegouEm: hoje, note: "", frete: "", imposto: "", outros: "", desconto: "" });
  const [linhas, setLinhas] = useState<Linha[]>([linhaNova()]);
  const [pg, setPg] = useState({ modo: "pagar" as "pagar" | "pago" | "nao", method: "pix", n: 1, primeira: maisDias(hoje, 30), pagoEm: hoje });
  const [manual, setManual] = useState<Parcela[] | null>(null);
  const [mexeu, setMexeu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [avisos, setAvisos] = useState<string[]>([]);
  const [fornNovo, setFornNovo] = useState<Partial<FornecedorInput> | null>(null);
  const [daNota, setDaNota] = useState<Partial<FornecedorInput> | null>(null);
  const [prodNovo, setProdNovo] = useState<Linha | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const set = (x: Partial<typeof f>) => {
    setMexeu(true);
    setF((v) => ({ ...v, ...x }));
  };
  const mudar = (id: number, x: Partial<Linha>) => {
    setMexeu(true);
    setLinhas((l) => l.map((i) => (i.id === id ? { ...i, ...x } : i)));
  };
  const ativos = e.produtos.filter((p) => p.active);
  const produto = (id: string) => ativos.find((p) => p.id === id);

  const itensCents = linhas.reduce((n, l) => n + paraCentavos(l.valor), 0);
  const total = itensCents + paraCentavos(f.frete) + paraCentavos(f.imposto) + paraCentavos(f.outros) - paraCentavos(f.desconto);
  const parcelas = useMemo<Parcela[]>(() => {
    if (manual) return manual;
    const cada = Math.floor(Math.max(0, total) / pg.n);
    return Array.from({ length: pg.n }, (_, i) => ({ vence: maisMeses(pg.primeira || hoje, i), valor: deCentavos(i ? cada : Math.max(0, total) - cada * (pg.n - 1)) }));
  }, [manual, total, pg.n, pg.primeira, hoje]);
  const somaParcelas = parcelas.reduce((n, p) => n + paraCentavos(p.valor), 0);
  const mudarParcela = (i: number, x: Partial<Parcela>) => setManual(parcelas.map((p, k) => (k === i ? { ...p, ...x } : p)));

  const abrirXml = async (arq: File | undefined) => {
    if (!arq) return;
    setBusy(true);
    setErr("");
    try {
      const n = await lerNota(arq);
      const c = await api.estoque.conferirNota({ doc: n.fornecedor.doc, paraDoc: n.paraDoc, chave: n.chave, nota: n.nota, serie: n.serie, itens: n.itens.map((i) => ({ codigo: i.codigo, ean: i.ean })) });
      setMexeu(true);
      setF((v) => ({ ...v, fornecedorId: c.fornecedorId || "", nota: n.nota, serie: n.serie, chave: n.chave.length === 44 ? n.chave : "", emitidaEm: n.emitidaEm || v.emitidaEm, frete: deCentavos(n.freteCents), imposto: deCentavos(n.impostoCents), outros: deCentavos(n.outrosCents), desconto: deCentavos(n.descontoCents) }));
      setLinhas(n.itens.map((i, k) => {
        const fator = c.itens[k]?.fator || 1;
        return { id: ++contador, produtoId: c.itens[k]?.produtoId || "", embalagens: qtdTexto(i.qtd * fator), valor: deCentavos(i.valorCents), lote: i.lote, validade: i.validade, daNota: { codigo: i.codigo, ean: i.ean, nome: i.nome, unidade: i.unidade, qtd: i.qtd, fator: qtdTexto(fator) } };
      }));
      setManual(n.parcelas.length ? n.parcelas.map((p) => ({ vence: p.vence, valor: deCentavos(p.valorCents) })) : null);
      if (n.parcelas.length) setPg((v) => ({ ...v, modo: "pagar", n: n.parcelas.length, primeira: n.parcelas[0].vence }));
      setDaNota(c.fornecedorId ? null : n.fornecedor);
      const faltam = c.itens.filter((i) => !i).length;
      setAvisos([
        c.repetida ? `Atenção: esta nota já foi lançada na compra nº ${c.repetida}.` : "",
        c.outraEmpresa ? "Atenção: esta nota foi emitida para outro CNPJ, não o da clínica." : "",
        `Nota lida. ${faltam ? `Escolha o produto do estoque em ${faltam === 1 ? "1 item" : `${faltam} itens`}: na próxima nota deste fornecedor ele já vem preenchido.` : "Todos os produtos foram reconhecidos."} Confira tudo antes de confirmar.`,
      ].filter(Boolean));
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível ler este arquivo."));
    } finally {
      setBusy(false);
      if (arquivo.current) arquivo.current.value = "";
    }
  };

  const enviar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (pg.modo === "pagar" && total > 0 && somaParcelas !== total) return setErr("A soma das parcelas é diferente do total. Acerte os valores ou divida de novo.");
    setBusy(true);
    setErr("");
    try {
      const r = await api.estoque.comprar({
        fornecedorId: f.fornecedorId, nota: f.nota, serie: f.serie, chave: f.chave, emitidaEm: f.emitidaEm, chegouEm: f.chegouEm, note: f.note,
        freteCents: paraCentavos(f.frete), impostoCents: paraCentavos(f.imposto), outrosCents: paraCentavos(f.outros), descontoCents: paraCentavos(f.desconto),
        itens: linhas.map((l) => ({ produtoId: l.produtoId, embalagens: l.embalagens, valorCents: paraCentavos(l.valor), lote: l.lote, validade: l.validade, codigo: l.daNota?.codigo, fator: l.daNota ? emNumero(l.daNota.fator) : undefined })),
        pagamento: pg.modo === "nao" || total <= 0 ? undefined : pg.modo === "pago" ? { method: pg.method, pago: true, pagoEm: pg.pagoEm } : { method: pg.method, parcelas: parcelas.map((p) => ({ vence: p.vence, valorCents: paraCentavos(p.valor) })) },
      });
      onEstado(r);
      onSalva(r.compra, r.precos);
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível registrar a compra."));
      setBusy(false);
    }
  };
  const dinheiro = (k: "frete" | "imposto" | "outros" | "desconto", label: string, dica?: string) => (
    <Campo id={`cp-${k}`} label={label} dica={dica}><input id={`cp-${k}`} className="input mono" inputMode="decimal" placeholder="0,00" value={f[k]} onChange={(x) => set({ [k]: x.target.value })} /></Campo>
  );

  return (
    <form className="cp-nova" onSubmit={(ev) => void enviar(ev)} onKeyDown={(ev) => ev.key === "Enter" && (ev.target as HTMLElement).tagName === "INPUT" && ev.preventDefault()}>
      <div className="cp-topo">
        <button type="button" className="btn btn-ghost" onClick={() => (!mexeu || window.confirm("Sair sem registrar esta compra?")) && onVoltar()}><ArrowLeft size={16} /> Voltar</button>
        <input ref={arquivo} type="file" accept=".xml,text/xml,application/xml" className="sr-only" aria-label="Arquivo XML da nota" tabIndex={-1} onChange={(x) => void abrirXml(x.target.files?.[0])} />
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => arquivo.current?.click()}><FileUp size={16} /> Preencher com o XML da nota</button>
      </div>
      {avisos.map((a) => <p key={a} className={a.startsWith("Atenção") ? "cp-alerta" : "et-aviso"} role="status">{a}</p>)}

      <section className="panel cp-bloco">
        <h2>Nota</h2>
        <div className="es-campos">
          <Campo id="cp-forn" label="Fornecedor">
            <div className="cp-com-botao">
              <select id="cp-forn" className="select" value={f.fornecedorId} onChange={(x) => set({ fornecedorId: x.target.value })}><option value="">Não informado</option>{e.fornecedores.filter((x) => x.active || x.id === f.fornecedorId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              <button type="button" className="btn btn-secondary" onClick={() => setFornNovo(daNota || {})}><UserPlus size={16} /> Novo</button>
            </div>
            {daNota && !f.fornecedorId && <span className="field-hint">A nota é de <b>{daNota.name}</b>, que ainda não está cadastrado. Toque em Novo: os dados já vêm preenchidos.</span>}
          </Campo>
          <Campo id="cp-nota" label="Número da nota (opcional)"><input id="cp-nota" className="input mono" maxLength={20} value={f.nota} onChange={(x) => set({ nota: x.target.value })} /></Campo>
          <Campo id="cp-emi" label="Data da compra"><input id="cp-emi" type="date" className="input" required max={hoje} value={f.emitidaEm} onChange={(x) => set({ emitidaEm: x.target.value })} /></Campo>
          <Campo id="cp-che" label="Chegou em"><input id="cp-che" type="date" className="input" required max={hoje} value={f.chegouEm} onChange={(x) => set({ chegouEm: x.target.value })} /></Campo>
          <Campo id="cp-obs" label="Observação (opcional)" largo><input id="cp-obs" className="input" maxLength={500} value={f.note} onChange={(x) => set({ note: x.target.value })} /></Campo>
        </div>
      </section>

      <section className="panel cp-bloco">
        <h2>Produtos</h2>
        <ol className="cp-itens">
          {linhas.map((l, i) => {
            const p = produto(l.produtoId);
            const qtd = emNumero(l.embalagens);
            return (
              <li key={l.id}>
                {l.daNota && <p className="cp-danota"><b>Na nota:</b> {l.daNota.nome} · {numeroBr(l.daNota.qtd)} {l.daNota.unidade}</p>}
                <div className="cp-item">
                  <Campo id={`cp-p-${l.id}`} label={`Produto ${i + 1}`}>
                    <div className="cp-com-botao">
                      <select id={`cp-p-${l.id}`} className="select" required value={l.produtoId} onChange={(x) => mudar(l.id, { produtoId: x.target.value })}><option value="">Escolha o produto</option>{ativos.map((x) => <option key={x.id} value={x.id}>{nomeDe(x)}</option>)}</select>
                      {!l.produtoId && <button type="button" className="btn btn-secondary" onClick={() => setProdNovo(l)} aria-label={`Cadastrar o produto ${i + 1}`}><PackagePlus size={16} /> Novo</button>}
                    </div>
                  </Campo>
                  {l.daNota && (
                    <Campo id={`cp-f-${l.id}`} label={`Cada ${l.daNota.unidade || "item"} da nota tem`} dica={p?.packName ? `Em ${p.packName}` : "Em embalagens do estoque"}>
                      <input id={`cp-f-${l.id}`} className="input mono" inputMode="decimal" required value={l.daNota.fator} onChange={(x) => { const fator = soNumero(x.target.value); mudar(l.id, { daNota: { ...l.daNota!, fator }, embalagens: qtdTexto(l.daNota!.qtd * emNumero(fator)) }); }} />
                    </Campo>
                  )}
                  <Campo id={`cp-q-${l.id}`} label={`Quantidade${p?.packName ? ` (${p.packName})` : ""}`} dica={p && p.packSize !== 1 && qtd ? `${numeroBr(qtd * p.packSize)} ${p.unit} no total` : undefined}><input id={`cp-q-${l.id}`} className="input mono" inputMode="decimal" required value={l.embalagens} onChange={(x) => mudar(l.id, { embalagens: soNumero(x.target.value) })} /></Campo>
                  <Campo id={`cp-v-${l.id}`} label="Valor total (R$)" dica={qtd > 0 && qtd !== 1 && paraCentavos(l.valor) ? `${formatCurrency(Math.round(paraCentavos(l.valor) / qtd))} cada` : undefined}><input id={`cp-v-${l.id}`} className="input mono" inputMode="decimal" placeholder="0,00" value={l.valor} onChange={(x) => mudar(l.id, { valor: x.target.value })} /></Campo>
                  <Campo id={`cp-l-${l.id}`} label="Lote (opcional)"><input id={`cp-l-${l.id}`} className="input mono" maxLength={60} value={l.lote} onChange={(x) => mudar(l.id, { lote: x.target.value })} /></Campo>
                  <Campo id={`cp-d-${l.id}`} label="Validade (opcional)"><input id={`cp-d-${l.id}`} type="month" className="input" placeholder="AAAA-MM" value={l.validade} onChange={(x) => mudar(l.id, { validade: x.target.value })} /></Campo>
                  <button type="button" className="pulso-icon-btn cp-tirar" disabled={linhas.length === 1} onClick={() => setLinhas((v) => v.filter((x) => x.id !== l.id))} aria-label={`Tirar o produto ${i + 1}`} title="Tirar"><Trash2 size={16} /></button>
                </div>
              </li>
            );
          })}
        </ol>
        <button type="button" className="btn btn-secondary cp-mais" onClick={() => { setMexeu(true); setLinhas((l) => [...l, linhaNova()]); }}><Plus size={16} /> Adicionar produto</button>
      </section>

      <section className="panel cp-bloco">
        <h2>Valores da nota</h2>
        <div className="es-campos">
          {dinheiro("frete", "Frete (R$)")}
          {dinheiro("imposto", "Impostos (R$)", "Só os somados ao total, como IPI e ST.")}
          {dinheiro("outros", "Outros custos (R$)")}
          {dinheiro("desconto", "Desconto (R$)")}
        </div>
        <p className="cp-total"><span>Produtos <b className="mono">{formatCurrency(itensCents)}</b></span><strong>Total <b className="mono">{formatCurrency(total)}</b></strong></p>
        <p className="field-hint">Frete, impostos e desconto são divididos entre os produtos pelo valor de cada um. Assim o custo no estoque é o que você pagou de verdade.</p>
      </section>

      <section className="panel cp-bloco">
        <h2>Pagamento</h2>
        <div className="cx-tipos cp-modos" role="radiogroup" aria-label="Como fica no Financeiro">
          {([["pagar", "Vou pagar"], ["pago", "Já paguei"], ["nao", "Não lançar"]] as const).map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={pg.modo === id} className={pg.modo === id ? "is-on" : ""} onClick={() => setPg((v) => ({ ...v, modo: id }))}>{label}</button>)}
        </div>
        {pg.modo !== "nao" && (
          <div className="es-campos">
            <Campo id="cp-forma" label="Forma"><select id="cp-forma" className="select" value={pg.method} onChange={(x) => setPg((v) => ({ ...v, method: x.target.value }))}>{FORMAS_PAGAMENTO.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Campo>
            {pg.modo === "pago" ? (
              <Campo id="cp-pago" label="Pago em"><input id="cp-pago" type="date" className="input" required max={hoje} value={pg.pagoEm} onChange={(x) => setPg((v) => ({ ...v, pagoEm: x.target.value }))} /></Campo>
            ) : (
              <>
                <Campo id="cp-n" label="Parcelas"><select id="cp-n" className="select" value={pg.n} onChange={(x) => { setManual(null); setPg((v) => ({ ...v, n: Number(x.target.value) })); }}>{Array.from({ length: 24 }, (_, i) => <option key={i} value={i + 1}>{i ? `${i + 1} vezes` : "1 vez"}</option>)}</select></Campo>
                <Campo id="cp-1a" label="Primeiro vencimento"><input id="cp-1a" type="date" className="input" required value={pg.primeira} onChange={(x) => { setManual(null); setPg((v) => ({ ...v, primeira: x.target.value })); }} /></Campo>
              </>
            )}
          </div>
        )}
        {pg.modo === "pagar" && total > 0 && (
          <>
            <ol className="cp-parcelas">
              {parcelas.map((p, i) => (
                <li key={i}>
                  <span>{i + 1}ª</span>
                  <input type="date" className="input" required aria-label={`Vencimento da parcela ${i + 1}`} value={p.vence} onChange={(x) => mudarParcela(i, { vence: x.target.value })} />
                  <input className="input mono" inputMode="decimal" required aria-label={`Valor da parcela ${i + 1}`} value={p.valor} onChange={(x) => mudarParcela(i, { valor: x.target.value })} />
                </li>
              ))}
            </ol>
            {somaParcelas !== total && <p className="cp-alerta">As parcelas somam {formatCurrency(somaParcelas)}, e a compra é de {formatCurrency(total)}. <button type="button" className="et-usar" onClick={() => setManual(null)}>Dividir de novo</button></p>}
          </>
        )}
        {pg.modo === "nao" && <p className="field-hint">A compra entra só no estoque. Nada aparece em contas a pagar.</p>}
      </section>

      {err && <p className="anx-err" role="alert">{err}</p>}
      <footer className="cp-fim">
        <span>Ao confirmar, os produtos entram no estoque{pg.modo === "pagar" && total > 0 ? " e as parcelas vão para contas a pagar" : ""}.</span>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Check size={16} />} Confirmar compra</button>
      </footer>

      {fornNovo && <Fora><FormFornecedor f={null} inicial={fornNovo} onClose={() => setFornNovo(null)} onSalvo={(novo) => { onEstado(novo); set({ fornecedorId: novo.id }); setFornNovo(null); }} /></Fora>}
      {prodNovo && <Fora><FormProduto p={null} acrescimo={e.acrescimo} inicial={{ name: (prodNovo.daNota?.nome || "").slice(0, 100), codigo: prodNovo.daNota?.ean || "" }} onClose={() => setProdNovo(null)} onSalvo={(novo) => { onEstado(novo); mudar(prodNovo.id, { produtoId: novo.id }); setProdNovo(null); }} /></Fora>}
    </form>
  );
};

/** Segura o envio e a digitação da janela, para não chegarem ao formulário da compra que está atrás. */
const Fora: React.FC<{ children: React.ReactNode }> = ({ children }) => createPortal(<div className="et" onSubmit={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>{children}</div>, document.body);

const Precos: React.FC<{ precos: PrecoRever[]; acrescimo: number; onClose: () => void; onSalvo: (e: EstoqueEstado, aviso: string) => void }> = ({ precos, acrescimo, onClose, onSalvo }) => {
  const [pct, setPct] = useState(String(acrescimo));
  const [novos, setNovos] = useState<Record<string, string>>({});
  // Já vem marcado o que ficou mais caro; o preço que você mantém não muda.
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(precos.map((p) => [p.produtoId, !p.preco || (p.custoAntes > 0 && p.custo > p.custoAntes)])));
  const sugestao = (p: PrecoRever) => novos[p.produtoId] ?? deCentavos(precoSugerido(p.custo, Number(pct) || 0));
  return (
    <Formulario titulo="Rever preços de venda" sub="Marque só os que você quer mudar no Caixa." larga botao="Salvar preços" onClose={onClose} enviar={async () => onSalvo(await api.estoque.precos({ acrescimo: Number(pct) || 0, precos: precos.filter((p) => on[p.produtoId]).map((p) => ({ produtoId: p.produtoId, precoCents: paraCentavos(sugestao(p)) })) }), "Preços salvos.")}>
      <Campo id="pr-pct" label="Acréscimo sobre o custo (%)" dica="100% dobra o custo. Fica guardado para as próximas compras."><input id="pr-pct" className="input mono" inputMode="numeric" required value={pct} onChange={(x) => { setPct(x.target.value.replace(/\D/g, "").slice(0, 4)); setNovos({}); }} /></Campo>
      <ul className="cp-precos es-largo">
        {precos.map((p) => (
          <li key={p.produtoId}>
            <label className="et-check"><input type="checkbox" checked={on[p.produtoId]} onChange={(x) => setOn((v) => ({ ...v, [p.produtoId]: x.target.checked }))} /> <span><strong>{p.name}</strong><small>Custo {p.custoAntes && p.custoAntes !== p.custo ? `era ${formatCurrency(p.custoAntes)}, agora ` : ""}{formatCurrency(p.custo)} · {p.preco ? `vendido por ${formatCurrency(p.preco)}` : "ainda não está à venda"}</small></span></label>
            <input className="input mono" inputMode="decimal" aria-label={`Novo preço de ${p.name}`} disabled={!on[p.produtoId]} value={on[p.produtoId] ? sugestao(p) : deCentavos(p.preco)} onChange={(x) => setNovos((v) => ({ ...v, [p.produtoId]: x.target.value }))} />
          </li>
        ))}
      </ul>
    </Formulario>
  );
};

const Detalhe: React.FC<{ id: string; onClose: () => void; onMudou: (e: EstoqueEstado, aviso: string) => void }> = ({ id, onClose, onMudou }) => {
  const [c, setC] = useState<CompraDetalhe | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.estoque.compra(id).then((r) => setC(r.compra), (x) => setErr(erroTexto(x, "Não foi possível abrir a compra.")));
  }, [id]);
  const cancelar = async (pagas = false) => {
    if (!pagas && !window.confirm("Cancelar esta compra? Os produtos saem do estoque e as contas dela são canceladas. A compra continua no histórico.")) return;
    setBusy(true);
    setErr("");
    try {
      onMudou(await api.estoque.cancelarCompra(id, pagas), "Compra cancelada.");
    } catch (x) {
      if (!pagas && x instanceof ApiError && x.code === "HAS_PAYMENTS" && window.confirm("Esta compra já tem pagamento registrado. Cancelar os pagamentos também? O dinheiro volta a aparecer no saldo da conta.")) return void cancelar(true);
      setErr(erroTexto(x, "Não foi possível cancelar."));
      setBusy(false);
    }
  };
  const valores = c ? ([["Produtos", c.itensCents], ["Frete", c.freteCents], ["Impostos", c.impostoCents], ["Outros custos", c.outrosCents], ["Desconto", -c.descontoCents]] as const).filter((v, i) => !i || v[1]) : [];
  return (
    <Janela titulo={c ? `Compra nº ${c.n}` : "Compra"} sub={c ? [c.fornecedor || "Fornecedor não informado", c.nota && `nota ${c.nota}`, diaBr(c.emitidaEm)].filter(Boolean).join(" · ") : undefined} larga onClose={onClose}>
      <div className="at-modal-body">
        {err && <p className="anx-err" role="alert">{err}</p>}
        {!c ? !err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : (
          <>
            {c.canceladaEm && <p className="cp-alerta">Cancelada em {diaBr(c.canceladaEm)} por {c.canceladaPor}.</p>}
            <ul className="es-linhas">
              {c.linhas.map((l, i) => (
                <li key={i}>
                  <span><strong>{l.name}</strong><br /><span className="es-fraco">{[`${numeroBr(l.embalagens)} ${l.packName || "un"}`, l.lote && `lote ${l.lote}`, l.validade && `validade ${mesBr(l.validade)}`].filter(Boolean).join(" · ")}</span></span>
                  <span className="cp-custo"><b className="mono">{formatCurrency(l.valorCents)}</b>{l.custoCents !== l.valorCents && <small>custo final {formatCurrency(l.custoCents)}</small>}</span>
                </li>
              ))}
            </ul>
            <dl className="vd-soma">
              {valores.map(([nome, v]) => <div key={nome}><dt>{nome}</dt><dd className="mono">{formatCurrency(v)}</dd></div>)}
              <div><dt>Total</dt><dd className="mono">{formatCurrency(c.totalCents)}</dd></div>
            </dl>
            {c.parcelas.length > 0 && (
              <ul className="es-linhas">
                {c.parcelas.map((p, i) => <li key={p.id}><span>Parcela {i + 1} · {nomeDaForma(p.method)}<br /><span className="es-fraco">{p.pagaEm ? `Paga em ${diaBr(p.pagaEm)}` : `Vence em ${diaBr(p.vence)}`}</span></span><span className="cp-custo"><b className="mono">{formatCurrency(p.valorCents)}</b>{p.pagaEm ? <span className="badge badge-ok">Paga</span> : <span className="badge badge-warn">Em aberto</span>}</span></li>)}
              </ul>
            )}
            <p className="es-fraco">{[c.note, c.chave && `Chave da nota: ${c.chave}`, `Registrada por ${c.por} em ${diaBr(c.em)}, chegou em ${diaBr(c.chegouEm)}.`, c.abertoCents ? "Para pagar, abra Financeiro > A pagar e receber." : ""].filter(Boolean).map((t) => <span key={t} className="cp-linha">{t}</span>)}</p>
            <footer className="at-modal-foot"><ApagarRegistro tipo="compra" id={id} nome={`compra nº ${c.n}`} texto className="btn btn-ghost" onApagado={() => void api.estoque.ver().then((r) => onMudou(r, "Compra apagada. Está na lixeira se precisar de volta."), onClose)} />{!c.canceladaEm && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void cancelar()}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Undo2 size={16} />} Cancelar compra</button>}</footer>
          </>
        )}
      </div>
    </Janela>
  );
};

/** Aba Compras do Estoque. */
export const Compras: React.FC<{ e: EstoqueEstado | null; fornecedorInicial: string; onEstado: (e: EstoqueEstado) => void; onAviso: (t: string) => void }> = ({ e, fornecedorInicial, onEstado, onAviso }) => {
  const [filtro, setFiltro] = useState({ de: "", ate: "", fornecedor: fornecedorInicial });
  const [d, setD] = useState<{ compras: Compra[]; totalCents: number; abertoCents: number } | null>(null);
  const [err, setErr] = useState("");
  const [nova, setNova] = useState(false);
  const [aberta, setAberta] = useState("");
  const [precos, setPrecos] = useState<PrecoRever[]>([]);
  const chave = JSON.stringify(filtro);
  const carregar = useCallback(() => api.estoque.compras(JSON.parse(chave)).then((r) => { setD(r); setErr(""); }, (x) => setErr(erroTexto(x, "Não foi possível carregar as compras."))), [chave]);
  useEffect(() => void carregar(), [carregar]);
  const pag = usePaginacao(d?.compras || [], chave);

  if (nova && e) return <NovaCompra e={e} onEstado={onEstado} onVoltar={() => setNova(false)} onSalva={(c, p) => { setNova(false); setPrecos(p); void carregar(); onAviso(`Compra nº ${c.n} registrada: ${formatCurrency(c.totalCents)}.${c.abertoCents ? ` ${c.parcelas.length === 1 ? "A conta está" : `As ${c.parcelas.length} parcelas estão`} em contas a pagar.` : ""}`); window.scrollTo(0, 0); }} />;
  const baixar = () => d && baixarPlanilha("compras", [{ colunas: ["Nº", "Data", "Fornecedor", "Nota", "Itens", "Total", "Em aberto", "Situação"], n: [4, 5, 6], linhas: d.compras.map((c) => [c.n, diaBr(c.emitidaEm), c.fornecedor, c.nota, c.itens, reaisCsv(c.totalCents), reaisCsv(c.abertoCents), c.canceladaEm ? "Cancelada" : c.abertoCents ? "Em aberto" : c.noFinanceiro ? "Paga" : "Fora do financeiro"]) }]);
  return (
    <section className="panel sv-panel">
      <div className="cp-barra">
        <div className="la-filtros">
          <label>De<input type="date" className="input" value={filtro.de} max={filtro.ate || undefined} onChange={(x) => setFiltro((v) => ({ ...v, de: x.target.value }))} /></label>
          <label>Até<input type="date" className="input" value={filtro.ate} min={filtro.de || undefined} onChange={(x) => setFiltro((v) => ({ ...v, ate: x.target.value }))} /></label>
          <label>Fornecedor<select className="select" value={filtro.fornecedor} onChange={(x) => setFiltro((v) => ({ ...v, fornecedor: x.target.value }))}><option value="">Todos</option>{e?.fornecedores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        </div>
        <div className="asp-linha">
          {Boolean(d?.compras.length) && <button type="button" className="btn btn-secondary" onClick={baixar}><Download size={16} /> Planilha</button>}
          <button type="button" className="btn btn-primary" disabled={!e} onClick={() => { onAviso(""); setNova(true); }}><Plus size={16} /> Nova compra</button>
        </div>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      {!d ? !err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : d.compras.length === 0 ? <p className="asp-vazio">{filtro.de || filtro.ate || filtro.fornecedor ? "Nenhuma compra com estes filtros." : "Nenhuma compra ainda. Toque em Nova compra para registrar uma nota com vários produtos."}</p> : (
        <>
          <p className="la-totais"><span>Comprado: <b className="mono">{formatCurrency(d.totalCents)}</b> · a pagar <b className="mono">{formatCurrency(d.abertoCents)}</b></span></p>
          <ul className="cp-lista">
            {pag.itens.map((c) => (
              <li key={c.id}>
                <button type="button" className={c.canceladaEm ? "is-off" : ""} onClick={() => setAberta(c.id)}>
                  <time className="mono">{diaBr(c.emitidaEm)}</time>
                  <span><strong>{c.fornecedor || "Fornecedor não informado"}</strong><small>{[`Compra nº ${c.n}`, c.nota && `nota ${c.nota}`, c.itens === 1 ? "1 produto" : `${c.itens} produtos`].filter(Boolean).join(" · ")}</small></span>
                  <span className="cp-custo"><b className="mono">{formatCurrency(c.totalCents)}</b>{c.canceladaEm ? <span className="badge badge-neutral">Cancelada</span> : c.abertoCents ? <span className="badge badge-warn">Falta {formatCurrency(c.abertoCents)}</span> : c.noFinanceiro ? <span className="badge badge-ok">Paga</span> : null}</span>
                </button>
              </li>
            ))}
          </ul>
          <Paginacao pagina={pag.pagina} paginas={pag.paginas} total={pag.total} porPagina={pag.porPagina} onPagina={pag.setPagina} onPorPagina={pag.setPorPagina} rotulo="compras" />
        </>
      )}
      {aberta && <Detalhe id={aberta} onClose={() => setAberta("")} onMudou={(novo, aviso) => { onEstado(novo); onAviso(aviso); setAberta(""); void carregar(); }} />}
      {precos.length > 0 && e && <Precos precos={precos} acrescimo={e.acrescimo ?? 100} onClose={() => setPrecos([])} onSalvo={(novo, aviso) => { onEstado(novo); onAviso(aviso); setPrecos([]); }} />}
    </section>
  );
};
