import React, { useRef, useState } from "react";
import { Loader2, PenLine, Save, Trash2, Upload } from "lucide-react";
import { api } from "../../lib/api";
import { erroTexto } from "../../lib/estetica";
import { prepararAssinatura } from "../../lib/assinatura-img";
import { Quadro } from "../QuadroAssinatura";
import { useSalvar, type PainelProps } from "./Partes";

/** Assinatura da clínica: feita uma vez, sai sozinha em todos os contratos. */
export const AssinaturaClinica: React.FC<PainelProps> = ({ dados, onDados, avisar }) => {
  const [nova, setNova] = useState(!dados.assinatura);
  const [png, setPng] = useState("");
  const arquivo = useRef<HTMLInputElement>(null);
  const { busy, salvar } = useSalvar(onDados, avisar);
  const guardar = async (origem: string | Blob) => {
    try {
      const pronta = await prepararAssinatura(origem);
      if (await salvar(() => api.configuracoes.assinatura(pronta), "Assinatura salva. Ela sai sozinha nos contratos.")) { setNova(false); setPng(""); }
    } catch (e) {
      avisar("err", erroTexto(e, "Não deu para ler a imagem. Use PNG ou JPG."));
    }
  };
  return (
    <section className="panel cf-cartao">
      <h3>Sua assinatura nos contratos</h3>
      <p className="cf-dica">Faça uma vez. Ela sai sozinha no lugar da clínica em todo contrato impresso ou enviado pelo WhatsApp{dados.empresa.responsavelNome ? `, com o nome de ${dados.empresa.responsavelNome}` : ""}. Qualquer pessoa da recepção que emitir um contrato vai emitir já assinado.</p>
      {nova ? <Quadro onMudou={setPng} /> : <div className="cf-assinatura"><img src={dados.assinatura} alt="Sua assinatura" /></div>}
      <div className="cf-docs-fim">
        {nova ? (
          <>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => arquivo.current?.click()}><Upload size={16} /> Enviar foto da assinatura</button>
            <span className="cf-link">
              {dados.assinatura && <button type="button" className="btn btn-ghost" onClick={() => { setNova(false); setPng(""); }}>Cancelar</button>}
              <button type="button" className="btn btn-primary" disabled={busy || !png} onClick={() => void guardar(png)}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} Salvar assinatura</button>
            </span>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => window.confirm("Tirar a sua assinatura? Os próximos contratos saem com a linha em branco. Os que já foram enviados não mudam.") && void salvar(() => api.configuracoes.assinatura(""), "Assinatura retirada.").then((ok) => ok && setNova(true))}><Trash2 size={16} /> Tirar</button>
            <button type="button" className="btn btn-secondary" onClick={() => setNova(true)}><PenLine size={16} /> Trocar assinatura</button>
          </>
        )}
      </div>
      <input ref={arquivo} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void guardar(f); }} />
    </section>
  );
};
