import React, { useState } from "react";
import { Loader2, Save } from "lucide-react";
import type { ConfiguracoesClinica } from "../../lib/api";
import { erroTexto } from "../../lib/estetica";

export type Avisar = (tone: "ok" | "err", text: string) => void;
export interface PainelProps {
  dados: ConfiguracoesClinica;
  onDados: (d: ConfiguracoesClinica) => void;
  avisar: Avisar;
}

/** Envia, atualiza a tela e avisa. Devolve false se não deu certo. */
export function useSalvar(onDados: (d: ConfiguracoesClinica) => void, avisar: Avisar) {
  const [busy, setBusy] = useState(false);
  const salvar = async (fn: () => Promise<ConfiguracoesClinica>, texto: string) => {
    setBusy(true);
    try {
      onDados(await fn());
      avisar("ok", texto);
      return true;
    } catch (e) {
      avisar("err", erroTexto(e, "Não deu para salvar. Tente de novo."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, salvar };
}

export const BarraSalvar: React.FC<{ busy: boolean; texto?: string }> = ({ busy, texto = "Salvar" }) => (
  <div className="cf-salvar"><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} {texto}</button></div>
);

/** Liga e desliga com explicação ao lado. */
export const Chave: React.FC<{ titulo: string; texto: string; ligado: boolean; onChange: (v: boolean) => void }> = ({ titulo, texto, ligado, onChange }) => (
  <label className="cf-chave">
    <span><strong>{titulo}</strong><small>{texto}</small></span>
    <input type="checkbox" role="switch" checked={ligado} onChange={(e) => onChange(e.target.checked)} />
  </label>
);
