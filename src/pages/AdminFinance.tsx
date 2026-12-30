import React, { useCallback, useEffect, useState } from "react";
import { aparenciaAtual, estiloDosDocs } from "../lib/aparencia";
import { FinancePainelView } from "../components/FinancePainel";
import { FinancePeriodo } from "../components/FinancePeriodo";
import { EscolherConta, FinanceContas } from "../components/FinanceContas";
import { FinanceRepasse } from "../components/FinanceRepasse";
import { FinanceLancamentos, OpcoesCategoria } from "../components/FinanceLancamentos";
import { navigate } from "../lib/router";
import "../styles/caixa.css";
import { Paginacao, usePaginacao } from "../components/Paginacao";
import { PixDaClinica } from "../components/PixDaClinica";
import { GastosIaCard } from "../components/GastosIaCard";
import { ReceberComo } from "../components/FormaPagamento";
import { FORMAS_PAGAMENTO, nomeDaForma } from "../lib/pagamento";
import {
  Check,
  CheckCircle2,
  Copy,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api, ApiError, formatCurrency, formatDateBr, type AdminContextResponse, type CategoriaFinanceira, type FinancePainel } from "../lib/api";
import { reaisToCents } from "../lib/money";

const ABAS = [
  { id: "", label: "Resumo" },
  { id: "lancamentos", label: "A pagar e receber" },
  { id: "contas", label: "Contas bancárias" },
  { id: "repasse", label: "Repasse" },
];

const hoje = () => new Date().toISOString().slice(0, 10);

interface FinanceTx {
  id: string;
  patientName?: string;
  professionalName?: string;
  type: "income" | "expense";
  category?: string;
  description: string;
  amountCents: number;
  method?: string;
  status: "paid" | "pending" | "cancelled";
  dueDate?: string;
  paidAt?: string | null;
}

interface PixChargeResult {
  transaction?: FinanceTx;
  pix?: {
    payload: string;
    qrDataUrl?: string;
    txid?: string;
    amountCents?: number;
  };
}

export const AdminFinance: React.FC<{
  context: AdminContextResponse | null;
  /** Parte aberta: lancamentos, contas, repasse ou (vazio) o resumo. */
  aba?: string | null;
  onRefreshContext?: () => void;
}> = ({ context, aba, onRefreshContext }) => {
  const parte = ABAS.find((a) => a.id === aba)?.id || "";
  const [painel, setPainel] = useState<FinancePainel | null>(null);
  const [txs, setTxs] = useState<FinanceTx[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");

  // Novo lançamento
  const [txType, setTxType] = useState<"income" | "expense">("income");
  const [txDesc, setTxDesc] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txMethod, setTxMethod] = useState("dinheiro");
  const [txVence, setTxVence] = useState("");
  const [txConta, setTxConta] = useState("");
  const [txCategoria, setTxCategoria] = useState("consulta");
  const [cats, setCats] = useState<CategoriaFinanceira[]>([]);
  useEffect(() => {
    if (parte === "") api.lancamentos.categorias().then((r) => setCats(r.categorias), () => undefined);
  }, [parte, context?.clinic?.id]);
  const [txStatus, setTxStatus] = useState<"paid" | "pending">("paid");

  // Gerador Pix EMVCo ao vivo
  const [pixDesc, setPixDesc] = useState("Sinal de Consulta · Clínica");
  const [pixAmount, setPixAmount] = useState("150,00");
  const [pixResult, setPixResult] = useState<PixChargeResult | null>(null);
  const [pixBusy, setPixBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const falhou = (err: unknown, text: string) => setNotice({ tone: "err", text: err instanceof ApiError ? err.message : text });
  const [copiedPix, setCopiedPix] = useState(false);
  const [receiptTx, setReceiptTx] = useState<FinanceTx | null>(null);
  const [baixaTx, setBaixaTx] = useState<FinanceTx | null>(null);
  const pagTx = usePaginacao(txs, `${kindFilter}|${statusFilter}`, 15);

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      api.growth
        .financePainel()
        .then(setPainel)
        .catch(() => setPainel(null));
      const txRes = await api.growth.listTransactions({
        kind: kindFilter || undefined,
        status: statusFilter || undefined,
        limit: 500,
      });
      setTxs((txRes.transactions as FinanceTx[]) || []);
    } finally {
      setLoading(false);
    }
  }, [kindFilter, statusFilter]);

  useEffect(() => {
    if (parte === "") void loadFinance();
  }, [loadFinance, context?.clinic?.id, parte]);

  const handlePayTx = async (id: string, method: string) => {
    try {
      await api.growth.payTransaction(id, { method });
      setBaixaTx(null);
      setNotice({ tone: "ok", text: "Marcado como pago." });
      await loadFinance();
      onRefreshContext?.();
    } catch (err) {
      falhou(err, "Não foi possível marcar como pago.");
    }
  };

  const handleDeleteTx = async (id: string, label: string) => {
    if (!window.confirm(`Excluir o lançamento "${label}"? Ele sai do extrato e dos totais.`)) return;
    try {
      await api.growth.deleteTransaction(id);
      setNotice({ tone: "ok", text: "Lançamento excluído." });
      await loadFinance();
      onRefreshContext?.();
    } catch (err) {
      falhou(err, "Não foi possível excluir.");
    }
  };

  const handleCreateTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = reaisToCents(txAmount);
    if (!txDesc.trim()) return;
    if (amountCents <= 0) {
      setNotice({ tone: "err", text: "Digite o valor, por exemplo 250,00." });
      return;
    }
    try {
      await api.growth.createTransaction({
      type: txType,
      description: txDesc.trim(),
      amountCents,
      method: txMethod,
      status: txStatus,
      dueDate: txStatus === "pending" && txVence ? txVence : undefined,
      category: txCategoria,
      accountId: txStatus === "paid" && txConta ? txConta : undefined,
      });
    } catch (err) {
      falhou(err, "Não foi possível lançar.");
      return;
    }
    setNotice({ tone: "ok", text: `${txType === "expense" ? "Despesa" : "Receita"} lançada: ${formatCurrency(amountCents)}.` });
    setTxDesc("");
    setTxAmount("");
    await loadFinance();
    onRefreshContext?.();
  };

  const handleGeneratePix = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = reaisToCents(pixAmount);
    if (amountCents <= 0) {
      setNotice({ tone: "err", text: "Digite o valor da cobrança, por exemplo 150,00." });
      return;
    }
    setPixBusy(true);
    try {
      const res = (await api.growth.createPixCharge({
        description: pixDesc.trim() || "Cobrança Pix",
        amountCents,
      })) as unknown as PixChargeResult;
      setPixResult(res);
      await loadFinance();
    } catch (err) {
      falhou(err, "Não foi possível gerar o Pix.");
    } finally {
      setPixBusy(false);
    }
  };

  const handleCopyPix = () => {
    const code = pixResult?.pix?.payload;
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedPix(true);
    window.setTimeout(() => setCopiedPix(false), 1800);
  };

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div className="page-head">
        <div>
          <h1 className="page-title">Financeiro</h1>
          <p className="page-sub">{parte === "lancamentos" ? "O que vence, o que já venceu e o que foi pago." : parte === "contas" ? "O saldo de cada conta e o que ainda vai cair." : parte === "repasse" ? "Quanto cada profissional tem a receber e o que já foi pago." : "Quanto entrou, quanto sobrou, o que falta receber e quem pagou por último."}</p>
        </div>
        {parte === "" && (
          <div className="page-actions">
            <button type="button" className="btn btn-secondary" onClick={loadFinance}>
              <RefreshCw size={15} /> Atualizar
            </button>
          </div>
        )}
      </div>

      <nav className="fin-abas" aria-label="Partes do financeiro" data-ajuda="fin-abas">
        {ABAS.map((a) => (
          <button key={a.id} type="button" aria-current={parte === a.id ? "page" : undefined} className={parte === a.id ? "is-on" : ""} onClick={() => navigate(`/admin/financeiro${a.id ? `/${a.id}` : ""}`)}>
            {a.label}
          </button>
        ))}
      </nav>
      {parte === "lancamentos" && <FinanceLancamentos key={context?.clinic?.id} clinica={context?.clinic?.name || "Clínica"} onMudou={() => onRefreshContext?.()} />}
      {parte === "contas" && <FinanceContas key={context?.clinic?.id} />}
      {parte === "repasse" && <FinanceRepasse key={context?.clinic?.id} clinica={context?.clinic?.name || "Clínica"} onMudou={loadFinance} />}

      {parte === "" && (
        <>
      <FinancePeriodo versao={txs} />
      {painel && <FinancePainelView p={painel} />}

      {notice && (
        <div className={`fin-notice is-${notice.tone}`} role={notice.tone === "err" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNotice(null)} aria-label="Fechar aviso">
            ×
          </button>
        </div>
      )}

      <div className="split-8-4">
        <div style={{ display: "grid", gap: 14 }}>
          <form
            className="panel inline-form-grid fin-entry"
            data-ajuda="fin-lancar"
            onSubmit={handleCreateTx}
          >
            <div>
              <label className="field-label">Tipo</label>
              <select
                className="select"
                value={txType}
                onChange={(e) => {
                  setTxType(e.target.value as "income" | "expense");
                  setTxCategoria(e.target.value === "expense" ? "despesa_operacional" : "consulta");
                }}
              >
                <option value="income">Receita</option>
                <option value="expense">Despesa</option>
              </select>
            </div>
            <div>
              <label className="field-label">Descrição</label>
              <input
                className="input"
                placeholder="Ex: Consulta avulsa / Aluguel sala"
                value={txDesc}
                onChange={(e) => setTxDesc(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="field-label">Valor (R$)</label>
              <input
                className="input mono"
                placeholder="250,00"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="field-label">Forma</label>
              <select className="select" value={txMethod} onChange={(e) => setTxMethod(e.target.value)}>
                {FORMAS_PAGAMENTO.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Status</label>
              <select
                className="select"
                value={txStatus}
                onChange={(e) => setTxStatus(e.target.value as "paid" | "pending")}
              >
                <option value="paid">Pago</option>
                <option value="pending">Pendente</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="fin-categoria">Categoria</label>
              <select id="fin-categoria" className="select" value={txCategoria} onChange={(e) => setTxCategoria(e.target.value)}>
                <OpcoesCategoria categorias={cats} type={txType} />
              </select>
            </div>
            {txStatus === "paid" && <EscolherConta id="fin-conta" valor={txConta} onChange={setTxConta} />}
            {txStatus === "pending" && (
              <div>
                <label className="field-label" htmlFor="fin-vence">{txType === "expense" ? "Pagar até" : "Receber até"}</label>
                <input id="fin-vence" type="date" className="input" value={txVence} onChange={(e) => setTxVence(e.target.value)} required />
              </div>
            )}
            <button type="submit" className="btn btn-primary">
              <Plus size={15} /> Lançar
            </button>
          </form>

          <div className="data-table-wrap">
            <div className="fin-table-head">
              <strong>Extrato <span className="fin-count">{txs.length}</span></strong>
              <div style={{ display: "flex", gap: 8 }}>
                <select
                  className="select"
                  style={{ width: "auto" }}
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value)}
                >
                  <option value="">Receitas e Despesas</option>
                  <option value="income">Somente Receitas</option>
                  <option value="expense">Somente Despesas</option>
                </select>
                <select
                  className="select"
                  style={{ width: "auto" }}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">Todos os status</option>
                  <option value="paid">Pagos</option>
                  <option value="pending">Pendentes</option>
                </select>
              </div>
            </div>

            {loading ? (
              <div style={{ padding: 24, color: "var(--tinta-2)" }}>Carregando extrato...</div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: "left", padding: "10px 14px" }}>Descrição</th>
                    <th style={{ textAlign: "left", padding: "10px 14px" }}>Data</th>
                    <th style={{ textAlign: "left", padding: "10px 14px" }}>Situação</th>
                    <th style={{ textAlign: "right", padding: "10px 14px" }}>Valor</th>
                    <th style={{ textAlign: "right", padding: "10px 14px" }}><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pagTx.itens.map((t) => (
                    <tr key={t.id} style={{ borderTop: "1px solid var(--borda)" }}>
                      <td style={{ padding: "10px 14px" }}>
                        <div style={{ fontWeight: 600 }}>{t.description}</div>
                        <div style={{ fontSize: 12, color: "var(--tinta-2)" }}>
                          {t.patientName ? `${t.patientName} · ` : ""}
                          {nomeDaForma(t.method)}
                        </div>
                      </td>
                      <td className="mono" style={{ padding: "10px 14px", fontSize: 12 }}>
                        {t.dueDate ? formatDateBr(t.dueDate) : "—"}
                      </td>
                      <td style={{ padding: "10px 14px" }}>
                        {t.status === "cancelled" ? (
                          <span className="badge">Cancelado</span>
                        ) : t.status === "pending" ? (
                          t.dueDate && t.dueDate.slice(0, 10) < hoje() ? (
                            <span className="badge badge-err">Atrasado</span>
                          ) : (
                            <span className="badge badge-warn">{t.type === "expense" ? "A pagar" : "A receber"}</span>
                          )
                        ) : (
                          <span className="badge badge-ok">{t.type === "expense" ? "Pago" : "Recebido"}</span>
                        )}
                      </td>
                      <td
                        className="mono"
                        style={{
                          padding: "10px 14px",
                          textAlign: "right",
                          fontWeight: 700,
                          color: t.type === "expense" ? "var(--perigo)" : "var(--tinta)",
                        }}
                      >
                        {t.type === "expense" ? "-" : "+"}
                        {formatCurrency(t.amountCents)}
                      </td>
                      <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <div className="fin-actions">
                          {t.status === "pending" ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm fin-act"
                              onClick={() => setBaixaTx(t)}
                              title={t.type === "expense" ? "Marcar esta despesa como paga" : "Marcar como recebido"}
                            >
                              <CheckCircle2 size={14} /> {t.type === "expense" ? "Paguei" : "Recebi"}
                            </button>
                          ) : t.type === "expense" || t.status === "cancelled" ? (
                            <span className="fin-act" aria-hidden="true" />
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm fin-act"
                              onClick={() => setReceiptTx(t)}
                            >
                              <Printer size={14} /> Recibo
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm fin-del"
                            onClick={() => handleDeleteTx(t.id, t.description)}
                            aria-label={`Excluir lançamento ${t.description}`}
                            title="Excluir"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Paginacao
              pagina={pagTx.pagina}
              paginas={pagTx.paginas}
              total={pagTx.total}
              porPagina={pagTx.porPagina}
              onPagina={pagTx.setPagina}
              onPorPagina={pagTx.setPorPagina}
              rotulo="lançamentos"
            />
          </div>
        </div>

        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
        <PixDaClinica />
        <GastosIaCard />
        <aside className="panel fin-pix" style={{ padding: 20, display: "grid", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <QrCode size={18} />
            <h2 style={{ margin: 0, fontSize: 17 }}>Cobrança avulsa</h2>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: "var(--tinta-2)", textAlign: "center" }}>
            Valor e descrição, e sai o QR com o copia e cola. A cobrança entra no extrato como "a receber" até alguém clicar em "Recebi".
          </p>
          <form onSubmit={handleGeneratePix} style={{ display: "grid", gap: 10 }}>
            <div>
              <label className="field-label">Descrição da cobrança</label>
              <input
                className="input"
                value={pixDesc}
                onChange={(e) => setPixDesc(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="field-label">Valor (R$)</label>
              <input
                className="input mono"
                value={pixAmount}
                onChange={(e) => setPixAmount(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={pixBusy}>
              <QrCode size={15} /> {pixBusy ? "Gerando..." : "Gerar QR Code"}
            </button>
          </form>

          {pixResult?.pix && (
            <div
              style={{
                borderTop: "1px solid var(--borda)",
                paddingTop: 14,
                display: "grid",
                gap: 10,
                justifyItems: "center",
              }}
            >
              {pixResult.pix.qrDataUrl && (
                <img
                  src={pixResult.pix.qrDataUrl}
                  alt="QR Code Pix EMVCo" width={196} height={196}
                  className="pix-qr-img"
                />
              )}
              <div className="mono" style={{ fontSize: 12, color: "var(--tinta-2)" }}>
                TXID: {pixResult.pix.txid || "—"}
              </div>
              <textarea
                className="textarea mono"
                rows={3}
                readOnly
                value={pixResult.pix.payload}
                style={{ fontSize: 11 }}
              />
              <button type="button" className="btn btn-secondary" style={{ width: "100%" }} onClick={handleCopyPix}>
                {copiedPix ? <Check size={14} /> : <Copy size={14} />}
                {copiedPix ? "Copia e Cola copiado!" : "Copiar código Pix"}
              </button>
            </div>
          )}
        </aside>
        </div>
      </div>
        </>
      )}

      {baixaTx && (
        <ReceberComo
          titulo={baixaTx.description}
          valorCents={baixaTx.amountCents}
          sugestao={baixaTx.method}
          despesa={baixaTx.type === "expense"}
          onConfirmar={(m) => handlePayTx(baixaTx.id, m)}
          onFechar={() => setBaixaTx(null)}
        />
      )}

      {receiptTx && (
        <div className="print-a4-overlay">
          <div className="print-a4-toolbar no-print">
            <strong>Recibo de Pagamento</strong>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
                <Printer size={14} /> Imprimir
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReceiptTx(null)}>
                Fechar
              </button>
            </div>
          </div>
          <div className={`print-a4-sheet dc-recibo dc-topo-${aparenciaAtual().topo} dc-logo-${aparenciaAtual().logo}`} style={estiloDosDocs()}>
            <div className="print-a4-header">
              <div className="print-a4-clinic">
                {context?.clinic?.logoUrl && aparenciaAtual().logo !== "nao" && <img src={context.clinic.logoUrl} alt="" />}
                <strong>{context?.clinic?.name || "Clínica"}</strong>
                <div>{context?.clinic?.address}</div>
              </div>
              <div className="print-a4-meta">
                <div>Data: {formatDateBr(receiptTx.paidAt || receiptTx.dueDate || new Date().toISOString())}</div>
              </div>
            </div>
            <h1 className="print-a4-doc-type">Recibo de Pagamento</h1>
            <div className="print-a4-body">
              <p>
                Recebemos de <strong>{receiptTx.patientName || "Paciente"}</strong> a importância de{" "}
                <strong>{formatCurrency(receiptTx.amountCents)}</strong> referente a{" "}
                <strong>{receiptTx.description}</strong> ({nomeDaForma(receiptTx.method)}).
              </p>
            </div>
            <div className="print-a4-sign">
              <div className="print-a4-sign-line">{context?.clinic?.name || "Clínica"}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
