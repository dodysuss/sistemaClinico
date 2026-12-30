import React, { useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import type { AssinaturaEnvio } from "../lib/api";

/** Resultado do envio do link: saiu pelo WhatsApp da clínica ou a equipe precisa mandar por conta própria. */
export const AvisoDeEnvio: React.FC<{ envio: AssinaturaEnvio }> = ({ envio }) => {
  const [copia, setCopia] = useState("Copiar link");
  return (
    <div className={`asp-aviso${envio.enviado && !envio.soLocal ? "" : " is-warn"}`} role="status">
      <p>
        <strong>{envio.enviado ? "Link enviado pelo WhatsApp." : `O WhatsApp da clínica não enviou: ${envio.erro}`}</strong>
        {!envio.enviado && " Copie o link ou envie pelo seu WhatsApp. Por segurança, ele não aparece de novo."}
      </p>
      {envio.soLocal ? (
        <p>Este link só abre neste computador. Para o paciente abrir, o sistema precisa de um endereço na internet (PULSO_PUBLIC_URL).</p>
      ) : (
        envio.semHttps && <p>O endereço do sistema está sem HTTPS: a câmera não abre direto na página e o paciente vai precisar usar “Tirar foto pelo celular”.</p>
      )}
      <div className="asp-linha">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void (navigator.clipboard?.writeText(envio.link) ?? Promise.reject()).then(() => setCopia("Copiado"), () => setCopia("Não deu para copiar"))}
        >
          <Copy size={14} /> {copia}
        </button>
        {!envio.enviado && envio.whatsappUrl && (
          <a className="btn btn-primary btn-sm" href={envio.whatsappUrl} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={14} /> Abrir no meu WhatsApp
          </a>
        )}
      </div>
    </div>
  );
};
