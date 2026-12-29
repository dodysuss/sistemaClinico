import React, { useState } from "react";
import { Download, Loader2, MessageCircle, Send } from "lucide-react";
import { api, formatCurrency, formatDateBr, type ArquivoEnviado } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import { nomeDaForma } from "../lib/pagamento";
import { AvisoArquivo } from "./AvisoArquivo";
import { Janela } from "./Janela";

export type PagamentoDaFicha = { id: string; type?: string; description: string; amountCents: number; method?: string; status: string; dueDate?: string | null; paidAt?: string | null };

/** Um pagamento da ficha: os dados e o recibo, em PDF ou pelo WhatsApp do paciente. */
export const PagamentoJanela: React.FC<{ pagamento: PagamentoDaFicha; phone?: string | null; onClose: () => void }> = ({ pagamento: t, phone, onClose }) => {
  const [busy, setBusy] = useState<"" | "pdf" | "wa">("");
  const [confirmar, setConfirmar] = useState(false);
  const [envio, setEnvio] = useState<ArquivoEnviado | null>(null);
  const [err, setErr] = useState("");
  const pago = t.status === "paid" && t.type !== "expense";
  const situacao = t.status === "paid" ? "Pago" : t.status === "cancelled" ? "Cancelado" : "Pendente";

  const fazer = async (qual: "pdf" | "wa", fn: () => Promise<void>) => {
    setBusy(qual);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const baixar = () =>
    void fazer("pdf", async () => {
      const url = URL.createObjectURL(await api.recibos.pdf(t.id));
      const a = document.createElement("a");
      a.href = url;
      a.download = `recibo-${(t.paidAt || t.dueDate || "").slice(0, 10) || "pagamento"}.pdf`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  const enviar = () =>
    void fazer("wa", async () => {
      setEnvio(await api.recibos.enviar(t.id));
      setConfirmar(false);
    });

  return (
    <Janela titulo={formatCurrency(t.amountCents)} sub={t.description} onClose={onClose}>
      <div className="at-modal-body">
        <dl className="pg-dados">
          <div><dt>Situação</dt><dd>{situacao}</dd></div>
          <div><dt>Forma</dt><dd>{nomeDaForma(t.method)}</dd></div>
          {t.paidAt && t.status === "paid" ? <div><dt>Pago em</dt><dd>{formatDateBr(t.paidAt)}</dd></div> : <div><dt>Vencimento</dt><dd>{t.dueDate ? formatDateBr(t.dueDate) : "Sem data"}</dd></div>}
        </dl>
        {err && <p className="anx-err" role="alert">{err}</p>}
        {envio && <AvisoArquivo nome="O recibo" envio={envio} baixar={baixar} />}
        {!pago ? (
          <p className="field-hint">{t.status === "cancelled" ? "Cobrança cancelada não tem recibo." : "O recibo fica disponível depois que o pagamento entra."}</p>
        ) : confirmar ? (
          <div className="pg-acoes">
            <p>Enviar o recibo para {phone}?</p>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmar(false)}>Voltar</button>
            <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={enviar}>
              {busy === "wa" ? <Loader2 size={16} className="wa-spin" /> : <Send size={16} />} Enviar
            </button>
          </div>
        ) : (
          <div className="pg-acoes">
            <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={baixar}>
              {busy === "pdf" ? <Loader2 size={16} className="wa-spin" /> : <Download size={16} />} Recibo em PDF
            </button>
            <button type="button" className="btn btn-primary" disabled={!phone || Boolean(busy)} onClick={() => { setEnvio(null); setConfirmar(true); }}>
              <MessageCircle size={16} /> Enviar pelo WhatsApp
            </button>
            {!phone && <p className="field-hint">Para enviar, cadastre o telefone do paciente.</p>}
          </div>
        )}
      </div>
    </Janela>
  );
};
