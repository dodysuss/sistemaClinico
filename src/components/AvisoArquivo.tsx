import React from "react";
import { Download, MessageCircle } from "lucide-react";
import type { ArquivoEnviado } from "../lib/api";

/** Resultado do envio de um arquivo pelo WhatsApp. Se a clínica não enviou, dá para mandar por conta própria. */
export const AvisoArquivo: React.FC<{ nome: string; envio: ArquivoEnviado; baixar?: () => void; url?: string }> = ({ nome, envio, baixar, url }) => (
  <div className={`asp-aviso${envio.enviado ? "" : " is-warn"}`} role="status">
    <p>
      <strong>{envio.enviado ? `${nome} foi enviado pelo WhatsApp.` : `O WhatsApp da clínica não enviou: ${envio.erro}`}</strong>
      {!envio.enviado && " Se preferir, baixe o arquivo, abra a conversa e anexe por lá."}
    </p>
    {!envio.enviado && (
      <div className="asp-linha">
        {url ? (
          <a className="btn btn-ghost btn-sm" href={url} download={nome}><Download size={14} /> Baixar arquivo</a>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={baixar}><Download size={14} /> Baixar arquivo</button>
        )}
        <a className="btn btn-ghost btn-sm" href={envio.whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} /> Abrir a conversa</a>
      </div>
    )}
  </div>
);
