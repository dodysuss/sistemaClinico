import React, { useCallback, useEffect, useState } from "react";
import { ApagarRegistro } from "./ApagarRegistro";
import { ChevronDown, HandCoins, Printer, Settings2, Undo2 } from "lucide-react";
import { api, formatCurrency, type RepasseProfissional, type RepassesEstado } from "../lib/api";
import { dataHora, diaBr, erroTexto } from "../lib/estetica";
import { FORMAS_PAGAMENTO, nomeDaForma } from "../lib/pagamento";
import { imprimirRepasse } from "../lib/repasse-impresso";
import { EscolherConta } from "./FinanceContas";
import { Campo, Formulario } from "./Formulario";
import "../styles/estetica.css";
import "../styles/contas.css";

const hojeSp = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const pct = (n: number) => `${String(n).replace(".", ",")}%`;
const CUSTO: Record<RepassesEstado["config"]["custo"], string> = {
  nao: "Não descontar",
  cadastro: "Descontar o custo cadastrado no serviço",
  estoque: "Descontar o que saiu do estoque",
};

const Pagar: React.FC<{ p: RepasseProfissional; de: string; ate: string; onClose: () => void; onPago: (e: RepassesEstado) => void }> = ({ p, de, ate, onClose, onPago }) => {
  const [method, setMethod] = useState("pix");
  const [conta, setConta] = useState("");
  const [fora, setFora] = useState(false);
  return (
    <Formulario titulo={`Pagar ${formatCurrency(p.repasse)}`} sub={`${p.name} · ${diaBr(de)} a ${diaBr(ate)} · ${p.itens.length} ${p.itens.length === 1 ? "recebimento" : "recebimentos"}`} botao={fora ? "Marcar como pago" : "Registrar pagamento"} onClose={onClose} enviar={async () => onPago(await api.repasses.pagar({ professionalId: p.id, de, ate, totalCents: p.repasse, method, accountId: conta || undefined, lancar: !fora }))}>
      {!fora && (
        <>
          <Campo id="rp-forma" label="Como foi pago">
            <select id="rp-forma" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>{FORMAS_PAGAMENTO.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
          </Campo>
          <EscolherConta id="rp-conta" valor={conta} onChange={setConta} />
        </>
      )}
      <label className="et-check es-largo"><input type="checkbox" checked={fora} onChange={(e) => setFora(e.target.checked)} /> Já paguei antes: só marcar, sem lançar despesa</label>
      <p className="es-largo at-hint">{fora ? "Os recebimentos saem da lista e nada muda no saldo." : "O sistema registra a despesa e dá baixa na lista. O pagamento de verdade você faz no banco."}{!fora && method === "dinheiro" ? " Se o dinheiro sair da gaveta, registre também uma sangria no Caixa." : ""}</p>
    </Formulario>
  );
};

const Regras: React.FC<{ config: RepassesEstado["config"]; onClose: () => void; onSalvo: () => void }> = ({ config, onClose, onSalvo }) => {
  const [taxa, setTaxa] = useState(config.descontaTaxa);
  const [custo, setCusto] = useState(config.custo);
  const [produto, setProduto] = useState(config.produtoPct ? String(config.produtoPct).replace(".", ",") : "");
  return (
    <Formulario titulo="Regras do repasse" sub="Vale para o que ainda não foi pago." botao="Salvar regras" onClose={onClose} enviar={async () => {
      await api.repasses.config({ descontaTaxa: taxa, custo, produtoPct: Number(produto.replace(",", ".")) || 0 });
      onSalvo();
    }}>
      <label className="et-check es-largo"><input type="checkbox" checked={taxa} onChange={(e) => setTaxa(e.target.checked)} /> Descontar a taxa do cartão antes da comissão</label>
      <fieldset className="es-largo rp-custo">
        <legend className="field-label">Custo do atendimento</legend>
        {(Object.keys(CUSTO) as Array<keyof typeof CUSTO>).map((k) => (
          <label key={k} className="et-check"><input type="radio" name="rp-custo" checked={custo === k} onChange={() => setCusto(k)} /> {CUSTO[k]}</label>
        ))}
        <span className="field-hint">{custo === "estoque" ? "Usa o preço de compra do lote (ou o custo informado no serviço, se a compra não tem valor): materiais do serviço e injetáveis do mapa ligado ao atendimento." : custo === "cadastro" ? "É o Custo de cada serviço, em Serviços." : "A comissão é calculada sobre todo o valor recebido."}</span>
      </fieldset>
      <Campo id="rp-produto" label="Comissão de produto vendido (%)" dica="Vale para o produto que teve um profissional escolhido na venda." largo>
        <input id="rp-produto" className="input mono" inputMode="decimal" placeholder="0" value={produto} onChange={(e) => setProduto(e.target.value.replace(/[^\d.,]/g, "").slice(0, 5))} />
      </Campo>
    </Formulario>
  );
};

/** Repasse da equipe: quanto cada profissional tem a receber, com a conta aberta, o pagamento e o comprovante. */
export const FinanceRepasse: React.FC<{ clinica: string; onMudou: () => void }> = ({ clinica, onMudou }) => {
  const [de, setDe] = useState(() => `${hojeSp().slice(0, 7)}-01`);
  const [ate, setAte] = useState(hojeSp);
  const [d, setD] = useState<RepassesEstado | null>(null);
  const [aviso, setAviso] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [aberto, setAberto] = useState("");
  const [pagando, setPagando] = useState<RepasseProfissional | null>(null);
  const [regras, setRegras] = useState(false);

  const carregar = useCallback(async () => {
    if (!de || !ate || de > ate) return;
    try {
      setD(await api.repasses.estado({ de, ate }));
    } catch (e) {
      setAviso({ tone: "err", text: erroTexto(e, "Não foi possível carregar o repasse.") });
    }
  }, [de, ate]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const comprovante = async (id: string) => {
    try {
      if (!imprimirRepasse(await api.repasses.um(id), clinica)) setAviso({ tone: "err", text: "O navegador bloqueou a janela. Libere os pop-ups do sistema." });
    } catch (e) {
      setAviso({ tone: "err", text: erroTexto(e, "Não foi possível abrir o comprovante.") });
    }
  };
  const desfazer = async (id: string, nome: string, valor: number) => {
    if (!window.confirm(`Desfazer o repasse de ${formatCurrency(valor)} de ${nome}? A despesa sai do financeiro e os recebimentos voltam para a lista.`)) return;
    try {
      await api.repasses.desfazer(id);
      setAviso({ tone: "ok", text: "Repasse desfeito." });
      await carregar();
      onMudou();
    } catch (e) {
      setAviso({ tone: "err", text: erroTexto(e, "Não foi possível desfazer.") });
    }
  };

  const desconta = d ? [d.config.descontaTaxa && "taxa do cartão", d.config.custo === "cadastro" && "custo do serviço", d.config.custo === "estoque" && "material do estoque"].filter(Boolean).join(" e ") : "";
  return (
    <div className="ct">
      {aviso && (
        <div className={`fin-notice is-${aviso.tone}`} role={aviso.tone === "err" ? "alert" : "status"}>
          <span>{aviso.text}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
        </div>
      )}
      <section className="panel rp-filtro">
        <label>De<input type="date" className="input" value={de} max={ate} onChange={(e) => setDe(e.target.value)} /></label>
        <label>Até<input type="date" className="input" value={ate} min={de} onChange={(e) => setAte(e.target.value)} /></label>
        <p>{desconta ? `Antes da comissão, desconta: ${desconta}.` : "Comissão sobre todo o valor recebido."}</p>
        <button type="button" className="btn btn-secondary" disabled={!d} onClick={() => setRegras(true)}><Settings2 size={15} /> Regras</button>
      </section>

      {d?.profissionais.map((p) => (
        <section key={p.id} className="panel rp-prof">
          <header>
            <div className="rp-nome">
              <strong>{p.name}</strong>
              <small>{p.itens.some((i) => i.varia) ? "Comissão varia por serviço" : `Comissão de ${pct(p.pct)}`}</small>
            </div>
            <div className="rp-valor">
              <strong className="mono">{formatCurrency(p.repasse)}</strong>
              <small>a pagar no período</small>
            </div>
            <button type="button" className="btn btn-primary" disabled={!p.itens.length} onClick={() => setPagando(p)} aria-label={`Pagar repasse de ${p.name}`}><HandCoins size={16} /> Pagar</button>
          </header>
          {p.itens.length > 0 && (
            <>
              <button type="button" className="rp-conta" aria-expanded={aberto === p.id} onClick={() => setAberto(aberto === p.id ? "" : p.id)}>
                <span>Recebido {formatCurrency(p.bruto)}{p.taxa > 0 && ` − taxas ${formatCurrency(p.taxa)}`}{p.custo > 0 && ` − custos ${formatCurrency(p.custo)}`}</span>
                <span>{p.itens.length} {p.itens.length === 1 ? "recebimento" : "recebimentos"} <ChevronDown size={16} /></span>
              </button>
              {aberto === p.id && (
                <ul className="ct-linhas">
                  {p.itens.map((i) => (
                    <li key={i.id}>
                      <time className="mono">{diaBr(i.dia).slice(0, 5)}</time>
                      <span className="ct-quem">
                        <strong>{i.texto}</strong>
                        <small>{[`recebido ${formatCurrency(i.bruto)}`, i.taxa ? `taxa ${formatCurrency(i.taxa)}` : "", i.custo ? `custo ${formatCurrency(i.custo)}` : "", pct(i.pct)].filter(Boolean).join(" · ")}</small>
                      </span>
                      <span className="ct-valor"><b className="mono">{formatCurrency(i.repasse)}</b></span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {p.antes.n > 0 && p.antes.desde && (
            <p className="rp-antes">Antes deste período há {formatCurrency(p.antes.cents)} sem repasse registrado. <button type="button" onClick={() => setDe(p.antes.desde as string)}>Incluir desde {diaBr(p.antes.desde)}</button></p>
          )}
        </section>
      ))}

      {d && d.pagos.length > 0 && (
        <section className="panel ct-extrato">
          <header><h2>Repasses pagos</h2></header>
          <ul className="ct-linhas rp-pagos">
            {d.pagos.map((r) => (
              <li key={r.id}>
                <span className="ct-quem">
                  <strong>{r.name}</strong>
                  <small>{diaBr(r.de)} a {diaBr(r.ate)} · {r.lancado ? [nomeDaForma(r.method), r.conta].filter(Boolean).join(", ") : r.repasse ? "pago por fora" : "sem valor"} · {dataHora(r.em)}</small>
                </span>
                <span className="ct-valor"><b className="mono">{formatCurrency(r.repasse)}</b></span>
                <span className="rp-botoes">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void comprovante(r.id)} aria-label={`Comprovante de ${r.name}`}><Printer size={14} /> Comprovante</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void desfazer(r.id, r.name, r.repasse)} aria-label={`Desfazer repasse de ${r.name}`}><Undo2 size={14} /> Desfazer</button>
                  <ApagarRegistro tipo="repasse" id={r.id} nome={`repasse de ${r.name}`} onApagado={() => void carregar()} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pagando && <Pagar p={pagando} de={de} ate={ate} onClose={() => setPagando(null)} onPago={(e) => {
        setAviso({ tone: "ok", text: `Repasse de ${pagando.name} registrado: ${formatCurrency(pagando.repasse)}.` });
        setPagando(null);
        setD(e);
        onMudou();
      }} />}
      {regras && d && <Regras config={d.config} onClose={() => setRegras(false)} onSalvo={() => {
        setRegras(false);
        setAviso({ tone: "ok", text: "Regras salvas." });
        void carregar();
        onMudou();
      }} />}
    </div>
  );
};
