import React, { useState } from "react";
import { Eye, Loader2, Send } from "lucide-react";
import { formatCurrency, type AssinaturaEnvio, type PagamentoCombinado } from "../lib/api";
import { enviarOrcamento, textoDoOrcamento, type OrcamentoParaAssinar } from "../lib/enviar-contrato";
import { imprimirTexto } from "../lib/orcamento-a4";
import { erroTexto, hojeSp, paraCentavos } from "../lib/estetica";
import { AvisoDeEnvio } from "./AvisoDeEnvio";
import { Janela } from "./Janela";

const FORMAS = [["pix", "Pix"], ["cartao_credito", "Cartão de crédito"], ["cartao_debito", "Cartão de débito"], ["dinheiro", "Dinheiro"], ["transferencia", "Transferência"]] as const;

/** Combina o pagamento e manda o orçamento: quando o paciente assina, nasce o contrato em rascunho; a venda entra quando a gestão aprova. */
export const EnviarOrcamento: React.FC<{ patientId: string; orcamento: OrcamentoParaAssinar; onClose: () => void; onEnviado: () => void }> = ({ patientId, orcamento: o, onClose, onEnviado }) => {
  const [method, setMethod] = useState("pix");
  const [parcelas, setParcelas] = useState("1");
  const [entrada, setEntrada] = useState("");
  const [primeira, setPrimeira] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [envio, setEnvio] = useState<AssinaturaEnvio | null>(null);
  const n = Math.max(1, Number(parcelas) || 1);
  const entradaCents = paraCentavos(entrada) || 0;
  const resto = o.finalCents - entradaCents;
  const pagamento: PagamentoCombinado = { method, parcelas: n, entradaCents, primeira };
  const fazer = async (qual: string, fn: () => Promise<void>) => {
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
  const ver = () => fazer("ver", async () => {
    const { texto, paciente } = await textoDoOrcamento(o, pagamento);
    if (!imprimirTexto({ titulo: "Orçamento e contrato", texto, paciente, contrato: true })) throw new Error("O navegador bloqueou a janela. Libere os pop-ups do sistema.");
  });
  const enviar = () => fazer("enviar", async () => {
    setEnvio(await enviarOrcamento(patientId, o, pagamento));
    onEnviado();
  });

  return (
    <Janela titulo="Enviar orçamento para assinar" sub={`${o.title} · ${formatCurrency(o.finalCents)}`} onClose={onClose}>
      <div className="at-modal-body">
        {envio ? (
          <>
            <AvisoDeEnvio envio={envio} />
            <p className="field-hint">Quando o paciente assinar, o contrato aparece em rascunho na tela Hoje. A venda e as parcelas entram depois que você aprovar.</p>
          </>
        ) : (
          <>
            <div className="es-campos">
              <div className="es-campo">
                <label className="field-label" htmlFor="eo-forma">Forma de pagamento</label>
                <select id="eo-forma" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {FORMAS.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
                </select>
              </div>
              <div className="es-campo">
                <label className="field-label" htmlFor="eo-n">Parcelas</label>
                <input id="eo-n" className="input mono" inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value.replace(/\D/g, "").slice(0, 2))} />
              </div>
              <div className="es-campo">
                <label className="field-label" htmlFor="eo-entrada">Entrada (opcional)</label>
                <input id="eo-entrada" className="input mono" inputMode="decimal" placeholder="0,00" value={entrada} onChange={(e) => setEntrada(e.target.value)} />
              </div>
              <div className="es-campo">
                <label className="field-label" htmlFor="eo-venc">1º vencimento (opcional)</label>
                <input id="eo-venc" className="input" type="date" min={hojeSp()} value={primeira} onChange={(e) => setPrimeira(e.target.value)} />
              </div>
            </div>
            <p className="field-hint">
              {resto > 0 ? `${entradaCents ? `Entrada de ${formatCurrency(entradaCents)} e ` : ""}${n}x de ${formatCurrency(Math.floor(resto / n))}. ` : ""}
              {primeira ? "O link vale até o 1º vencimento." : entradaCents ? "Entrada no dia da assinatura e parcelas a partir do mês seguinte." : "Sem data, a primeira vence no dia da assinatura."}
            </p>
            <p className="field-hint">O paciente recebe um link só, com o orçamento, o contrato e os termos, e assina tudo de uma vez com selfie.</p>
          </>
        )}
        {err && <p className="anx-err" role="alert">{err}</p>}
      <footer className="at-modal-foot">
        {envio ? <button type="button" className="btn btn-primary" onClick={onClose}>Fechar</button> : (
          <>
            <button type="button" className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => void ver()}>{busy === "ver" ? <Loader2 size={15} className="wa-spin" /> : <Eye size={15} />} Ver antes</button>
            <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void enviar()}>{busy === "enviar" ? <Loader2 size={15} className="wa-spin" /> : <Send size={15} />} Enviar pelo WhatsApp</button>
          </>
        )}
      </footer>
      </div>
    </Janela>
  );
};
