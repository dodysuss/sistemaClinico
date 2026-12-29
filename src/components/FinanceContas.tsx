import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Banknote, CreditCard, Landmark, Percent, Plus, Smartphone, Undo2 } from "lucide-react";
import { api, formatCurrency, type ContaFinanceira, type ContasEstado, type ExtratoConta, type LinhaExtrato } from "../lib/api";
import { somaDias } from "../lib/agenda";
import { deCentavos, diaBr, erroTexto, paraCentavos } from "../lib/estetica";
import { nomeDaForma } from "../lib/pagamento";
import { Campo, Formulario } from "./Formulario";
import "../styles/estetica.css";
import "../styles/estoque.css";
import "../styles/contas.css";

const TIPOS: Array<{ id: ContaFinanceira["kind"]; label: string; Icon: typeof Landmark }> = [
  { id: "banco", label: "Banco", Icon: Landmark },
  { id: "digital", label: "Conta digital", Icon: Smartphone },
  { id: "maquininha", label: "Maquininha", Icon: CreditCard },
  { id: "dinheiro", label: "Dinheiro ou cofre", Icon: Banknote },
];
const hojeSp = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const saldoDigitado = (v: string) => (v.trim().startsWith("-") ? -paraCentavos(v.replace("-", "")) : paraCentavos(v));
const saldoTexto = (c: number) => (c < 0 ? `-${deCentavos(-c)}` : deCentavos(c) || "0,00");
const nomeTipo = (k: string) => TIPOS.find((t) => t.id === k)?.label || "Banco";

type Salvo = (e: ContasEstado, aviso: string) => void;

const EditarConta: React.FC<{ conta: ContaFinanceira | null; onClose: () => void; onSalvo: Salvo }> = ({ conta, onClose, onSalvo }) => {
  const [name, setName] = useState(conta?.name || "");
  const [kind, setKind] = useState(conta?.kind || "banco");
  const [saldo, setSaldo] = useState("");
  const [ativa, setAtiva] = useState(conta?.active ?? true);
  return (
    <Formulario
      titulo={conta ? "Editar conta" : "Nova conta"}
      botao="Salvar conta"
      onClose={onClose}
      enviar={async () => {
        const r = conta ? await api.contas.salvar(conta.id, { name, kind, active: ativa }) : await api.contas.criar({ name, kind, saldoCents: saldoDigitado(saldo) });
        onSalvo(r, conta ? "Conta salva." : "Conta criada.");
      }}
    >
      <Campo id="ct-nome" label="Nome">
        <input id="ct-nome" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Banco principal" autoFocus required />
      </Campo>
      <Campo id="ct-tipo" label="Tipo">
        <select id="ct-tipo" className="select" value={kind} onChange={(e) => setKind(e.target.value as ContaFinanceira["kind"])}>
          {TIPOS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </Campo>
      {!conta && (
        <Campo id="ct-saldo" label="Saldo agora (R$)" dica="Veja no aplicativo do banco. O sistema soma e desconta a partir deste valor." largo>
          <input id="ct-saldo" className="input mono" inputMode="text" placeholder="0,00" value={saldo} onChange={(e) => setSaldo(e.target.value)} required />
        </Campo>
      )}
      {conta && <label className="et-check"><input type="checkbox" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} /> Conta em uso</label>}
    </Formulario>
  );
};

const TaxasEPrazos: React.FC<{ estado: ContasEstado; onClose: () => void; onSalvo: Salvo }> = ({ estado, onClose, onSalvo }) => {
  const [l, setL] = useState(() => estado.formas.map((f) => ({ ...f, taxa: f.feePct ? String(f.feePct).replace(".", ",") : "", prazo: f.days ? String(f.days) : "", vezes: Object.fromEntries(Object.entries(f.taxas || {}).map(([n, v]) => [n, String(v).replace(".", ",")])) as Record<string, string> })));
  const muda = (i: number, v: Partial<(typeof l)[number]>) => setL((x) => x.map((f, k) => (k === i ? { ...f, ...v } : f)));
  return (
    <Formulario
      titulo="Taxas e prazos"
      sub="Vale para os próximos recebimentos. O que já entrou não muda."
      larga
      botao="Salvar taxas"
      onClose={onClose}
      enviar={async () => onSalvo(await api.contas.formas(l.map((f) => ({ method: f.method, accountId: f.accountId, feePct: Number(f.taxa.replace(",", ".")) || 0, days: Number(f.prazo) || 0, mensal: f.mensal, taxas: Object.fromEntries(Object.entries(f.vezes).filter(([, v]) => v.trim()).map(([n, v]) => [n, Number(v.replace(",", "."))])) }))), "Taxas e prazos salvos.")}
    >
      <div className="es-largo ct-formas">
        {l.map((f, i) => {
          const nome = nomeDaForma(f.method);
          return (
            <fieldset key={f.method}>
              <legend>{nome}</legend>
              <label>Vai para a conta
                <select className="select" aria-label={`Conta de ${nome}`} value={f.accountId || ""} onChange={(e) => muda(i, { accountId: e.target.value || null })}>
                  <option value="">Sem conta</option>
                  {estado.contas.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label>Taxa (%)
                <input className="input mono" inputMode="decimal" aria-label={`Taxa de ${nome} (%)`} placeholder="0" value={f.taxa} onChange={(e) => muda(i, { taxa: e.target.value.replace(/[^\d.,]/g, "").slice(0, 5) })} />
              </label>
              <label>Prazo (dias)
                <input className="input mono" inputMode="numeric" aria-label={`Prazo de ${nome} (dias)`} placeholder="0" value={f.prazo} onChange={(e) => muda(i, { prazo: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
              </label>
              {f.method === "cartao_credito" && (
                <details className="ct-vezes">
                  <summary>Parcelado</summary>
                  <label className="et-check"><input type="checkbox" checked={Boolean(f.mensal)} onChange={(e) => muda(i, { mensal: e.target.checked })} /> A maquininha paga uma parte por mês</label>
                  <p className="field-hint">Taxa de cada número de parcelas. Em branco, usa a taxa do crédito.</p>
                  <div>
                    {Array.from({ length: 11 }, (_, k) => String(k + 2)).map((n) => (
                      <label key={n}>{n}x (%)
                        <input className="input mono" inputMode="decimal" aria-label={`Taxa em ${n} vezes (%)`} placeholder={f.taxa || "0"} value={f.vezes[n] || ""} onChange={(e) => muda(i, { vezes: { ...f.vezes, [n]: e.target.value.replace(/[^\d.,]/g, "").slice(0, 5) } })} />
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </fieldset>
          );
        })}
      </div>
    </Formulario>
  );
};

const Transferir: React.FC<{ contas: ContaFinanceira[]; onClose: () => void; onSalvo: Salvo }> = ({ contas, onClose, onSalvo }) => {
  const [de, setDe] = useState(contas[0]?.id || "");
  const [para, setPara] = useState(contas[1]?.id || "");
  const [valor, setValor] = useState("");
  const [note, setNote] = useState("");
  return (
    <Formulario titulo="Transferir entre contas" sub="Só registra aqui. A transferência de verdade é feita no banco." botao="Registrar" onClose={onClose} enviar={async () => onSalvo(await api.contas.transferir({ deId: de, paraId: para, amountCents: paraCentavos(valor), note }), "Transferência registrada.")}>
      <Campo id="tr-de" label="Sai de">
        <select id="tr-de" className="select" value={de} onChange={(e) => setDe(e.target.value)}>{contas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </Campo>
      <Campo id="tr-para" label="Vai para">
        <select id="tr-para" className="select" value={para} onChange={(e) => setPara(e.target.value)}>{contas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </Campo>
      <Campo id="tr-valor" label="Valor (R$)">
        <input id="tr-valor" className="input mono" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} required />
      </Campo>
      <Campo id="tr-obs" label="Observação (opcional)">
        <input id="tr-obs" className="input" maxLength={160} value={note} onChange={(e) => setNote(e.target.value)} />
      </Campo>
    </Formulario>
  );
};

const Acertar: React.FC<{ conta: ContaFinanceira; onClose: () => void; onSalvo: Salvo }> = ({ conta, onClose, onSalvo }) => {
  const [saldo, setSaldo] = useState(saldoTexto(conta.saldoCents));
  const [note, setNote] = useState("");
  return (
    <Formulario titulo="Acertar saldo" sub={conta.name} botao="Acertar" onClose={onClose} enviar={async () => {
      const r = await api.contas.acertar(conta.id, { saldoCents: saldoDigitado(saldo), note });
      onSalvo(r, r.diferencaCents ? `Saldo acertado. Diferença de ${formatCurrency(r.diferencaCents)} registrada no extrato.` : "O saldo já batia.");
    }}>
      <Campo id="ac-saldo" label="Saldo no banco agora (R$)">
        <input id="ac-saldo" className="input mono" value={saldo} onChange={(e) => setSaldo(e.target.value)} autoFocus required />
      </Campo>
      <Campo id="ac-obs" label="Motivo (opcional)">
        <input id="ac-obs" className="input" maxLength={160} placeholder="Ex.: tarifa do banco" value={note} onChange={(e) => setNote(e.target.value)} />
      </Campo>
    </Formulario>
  );
};

const Corrigir: React.FC<{ linha: LinhaExtrato; contaId: string; contas: ContaFinanceira[]; onClose: () => void; onSalvo: Salvo }> = ({ linha, contaId, contas, onClose, onSalvo }) => {
  const [conta, setConta] = useState(contaId === "sem" ? "" : contaId);
  const [taxa, setTaxa] = useState(deCentavos(linha.taxaCents));
  const [dia, setDia] = useState(linha.dia);
  return (
    <Formulario titulo="Corrigir lançamento" sub={`${linha.texto} · ${formatCurrency(linha.brutoCents)}`} botao="Salvar" onClose={onClose} enviar={async () => onSalvo(await api.contas.corrigir(linha.id, { accountId: conta || null, ...(linha.receita ? { feeCents: paraCentavos(taxa), dia } : {}) }), "Lançamento corrigido.")}>
      <Campo id="co-conta" label="Conta" largo>
        <select id="co-conta" className="select" value={conta} onChange={(e) => setConta(e.target.value)}>
          <option value="">Sem conta</option>
          {contas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Campo>
      {linha.receita && (
        <>
          <Campo id="co-taxa" label="Taxa cobrada (R$)"><input id="co-taxa" className="input mono" inputMode="decimal" placeholder="0,00" value={taxa} onChange={(e) => setTaxa(e.target.value)} /></Campo>
          <Campo id="co-dia" label="Dia em que cai"><input id="co-dia" type="date" className="input" value={dia} onChange={(e) => setDia(e.target.value)} required /></Campo>
        </>
      )}
    </Formulario>
  );
};

const PERIODOS = [
  { id: "mes", label: "Este mês" },
  { id: "30", label: "30 dias" },
  { id: "cair", label: "A cair" },
] as const;

/** Contas da clínica: saldo de cada uma, extrato, transferência, acerto e a taxa de cada forma de pagamento. */
export const FinanceContas: React.FC = () => {
  const [estado, setEstado] = useState<ContasEstado | null>(null);
  const [aviso, setAviso] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [aberta, setAberta] = useState<string>("");
  const [per, setPer] = useState<(typeof PERIODOS)[number]["id"]>("mes");
  const [ext, setExt] = useState<ExtratoConta | null>(null);
  const [janela, setJanela] = useState<"" | "nova" | "editar" | "taxas" | "transferir" | "acertar">("");
  const [corrigindo, setCorrigindo] = useState<LinhaExtrato | null>(null);

  useEffect(() => {
    api.contas.estado().then((r) => {
      setEstado(r);
      setAberta((a) => a || r.contas.find((c) => c.active)?.id || "");
    }, (e) => setAviso({ tone: "err", text: erroTexto(e, "Não foi possível carregar as contas.") }));
  }, []);

  const carregarExtrato = useCallback(() => {
    if (!aberta) return undefined;
    let vivo = true;
    const h = hojeSp();
    const [de, ate] = per === "mes" ? [`${h.slice(0, 7)}-01`, h] : per === "30" ? [somaDias(h, -29), h] : [somaDias(h, 1), somaDias(h, 366)];
    api.contas.extrato(aberta, { de, ate }).then((r) => vivo && setExt(r), (e) => vivo && setAviso({ tone: "err", text: erroTexto(e, "Não foi possível carregar o extrato.") }));
    return () => {
      vivo = false;
    };
  }, [aberta, per]);
  useEffect(() => carregarExtrato(), [carregarExtrato, estado]);

  const salvo: Salvo = (e, text) => {
    setEstado(e);
    setAviso({ tone: "ok", text });
    setJanela("");
    setCorrigindo(null);
    if (!aberta) setAberta(e.contas[0]?.id || "");
  };
  const desfazer = async (l: LinhaExtrato) => {
    if (!window.confirm(`Desfazer "${l.texto}" de ${formatCurrency(l.brutoCents)}?`)) return;
    try {
      salvo(await api.contas.desfazer(l.id), "Movimento desfeito.");
    } catch (e) {
      setAviso({ tone: "err", text: erroTexto(e, "Não foi possível desfazer.") });
    }
  };

  if (!estado) return <div className="panel ct-vazio">{aviso?.text || "Carregando contas..."}</div>;
  const ativas = estado.contas.filter((c) => c.active);
  const conta = estado.contas.find((c) => c.id === aberta) || null;
  const total = ativas.reduce((n, c) => n + c.saldoCents, 0);
  const cair = ativas.reduce((n, c) => n + c.aCairCents, 0);

  return (
    <div className="ct">
      {aviso && (
        <div className={`fin-notice is-${aviso.tone}`} role={aviso.tone === "err" ? "alert" : "status"}>
          <span>{aviso.text}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
        </div>
      )}
      {estado.contas.length === 0 ? (
        <section className="panel ct-comeco">
          <Landmark size={28} />
          <h2>Cadastre a primeira conta</h2>
          <p>Informe o saldo de hoje. Daqui em diante, cada recebimento e cada despesa paga atualiza o saldo sozinho.</p>
          <button type="button" className="btn btn-primary" onClick={() => setJanela("nova")}><Plus size={16} /> Nova conta</button>
        </section>
      ) : (
        <>
          <div className="ct-topo">
            <div>
              <span>Saldo de todas as contas</span>
              <strong className="mono">{formatCurrency(total)}</strong>
              {cair > 0 && <small>e mais {formatCurrency(cair)} a cair</small>}
            </div>
            <div className="ct-acoes">
              <button type="button" className="btn btn-secondary" onClick={() => setJanela("taxas")}><Percent size={15} /> Taxas e prazos</button>
              {ativas.length > 1 && <button type="button" className="btn btn-secondary" onClick={() => setJanela("transferir")}><ArrowLeftRight size={15} /> Transferir</button>}
              <button type="button" className="btn btn-primary" onClick={() => setJanela("nova")}><Plus size={15} /> Nova conta</button>
            </div>
          </div>
          <div className="ct-cards" role="group" aria-label="Contas">
            {estado.contas.map((c) => {
              const { Icon } = TIPOS.find((t) => t.id === c.kind) || TIPOS[0];
              return (
                <button key={c.id} type="button" aria-pressed={c.id === aberta} className={`ct-card${c.id === aberta ? " is-on" : ""}`} onClick={() => setAberta(c.id)}>
                  <span><Icon size={16} /> {c.name}</span>
                  <strong className={`mono${c.saldoCents < 0 ? " is-neg" : ""}`}>{formatCurrency(c.saldoCents)}</strong>
                  <small>{!c.active ? "Arquivada" : c.aCairCents ? `${formatCurrency(c.aCairCents)} a cair` : nomeTipo(c.kind)}</small>
                </button>
              );
            })}
            {estado.semConta.n > 0 && (
              <button type="button" aria-pressed={aberta === "sem"} className={`ct-card is-sem${aberta === "sem" ? " is-on" : ""}`} onClick={() => setAberta("sem")}>
                <span>Sem conta</span>
                <strong className="mono">{formatCurrency(estado.semConta.cents)}</strong>
                <small>{estado.semConta.n} {estado.semConta.n === 1 ? "lançamento" : "lançamentos"} para organizar</small>
              </button>
            )}
          </div>

          <section className="panel ct-extrato" aria-label="Extrato">
            <header>
              <h2>{conta ? conta.name : "Lançamentos sem conta"}</h2>
              <div className="cx-tipos" role="radiogroup" aria-label="Período do extrato">
                {PERIODOS.map((p) => <button key={p.id} type="button" role="radio" aria-checked={per === p.id} className={per === p.id ? "is-on" : ""} onClick={() => setPer(p.id)}>{p.label}</button>)}
              </div>
              {conta && (
                <div className="ct-acoes">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela("acertar")}>Acertar saldo</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJanela("editar")}>Editar</button>
                </div>
              )}
            </header>
            {ext && ext.linhas.length === 0 && <p className="ct-vazio">{per === "cair" ? "Nada a cair." : "Nenhum lançamento neste período."}</p>}
            {ext && ext.linhas.length > 0 && (
              <ul className="ct-linhas">
                {ext.linhas.map((l) => (
                  <li key={`${l.id}-${l.parte || 0}`}>
                    <time className="mono">{diaBr(l.dia).slice(0, 5)}</time>
                    <span className="ct-quem">
                      <strong>{l.texto}</strong>
                      <small>{[l.detalhe, l.method && nomeDaForma(l.method), l.parte ? `parte ${l.parte} de ${l.parcelas}` : l.parcelas && l.parcelas > 1 ? `${l.parcelas}x` : "", l.taxaCents ? `taxa ${formatCurrency(l.taxaCents)}` : ""].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="ct-valor">
                      <b className={`mono ${l.valorCents < 0 ? "is-sai" : "is-entra"}`}>{l.valorCents < 0 ? "-" : "+"} {formatCurrency(Math.abs(l.valorCents))}</b>
                      {conta && <small className="mono">saldo {formatCurrency(l.saldoCents)}</small>}
                    </span>
                    {l.tipo === "lancamento" ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCorrigindo(l)} aria-label={`Corrigir ${l.texto}`}>{conta ? "Corrigir" : "Escolher conta"}</button>
                    ) : (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void desfazer(l)} aria-label={`Desfazer ${l.texto}`}><Undo2 size={14} /> Desfazer</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {conta && <p className="ct-rodape">Conta o que foi pago desde {diaBr(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(conta.desde)))}, quando ela foi cadastrada. Sangria e reforço do Caixa não aparecem aqui: registre em Transferir.</p>}
          </section>
        </>
      )}
      {(janela === "nova" || (janela === "editar" && conta)) && <EditarConta conta={janela === "editar" ? conta : null} onClose={() => setJanela("")} onSalvo={salvo} />}
      {janela === "taxas" && <TaxasEPrazos estado={estado} onClose={() => setJanela("")} onSalvo={salvo} />}
      {janela === "transferir" && <Transferir contas={ativas} onClose={() => setJanela("")} onSalvo={salvo} />}
      {janela === "acertar" && conta && <Acertar conta={conta} onClose={() => setJanela("")} onSalvo={salvo} />}
      {corrigindo && <Corrigir linha={corrigindo} contaId={aberta} contas={ativas} onClose={() => setCorrigindo(null)} onSalvo={salvo} />}
    </div>
  );
};

/** Escolha da conta em um lançamento pago; vazio usa a regra da forma de pagamento. */
export const EscolherConta: React.FC<{ id: string; valor: string; onChange: (v: string) => void }> = ({ id, valor, onChange }) => {
  const [contas, setContas] = useState<ContaFinanceira[]>([]);
  useEffect(() => {
    api.contas.estado().then((r) => setContas(r.contas.filter((c) => c.active)), () => undefined);
  }, []);
  if (!contas.length) return null;
  return (
    <div className="es-campo">
      <label className="field-label" htmlFor={id}>Conta</label>
      <select id={id} className="select" value={valor} onChange={(e) => onChange(e.target.value)}>
        <option value="">Automática</option>
        {contas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  );
};
