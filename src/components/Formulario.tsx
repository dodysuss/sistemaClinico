import React, { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { erroTexto } from "../lib/estetica";
import { Janela } from "./Janela";

/** Janela com formulário: cuida do envio, do erro e do botão. */
export const Formulario: React.FC<{ titulo: string; sub?: string; larga?: boolean; botao: string; onClose: () => void; enviar: () => Promise<void>; children: React.ReactNode }> = ({ titulo, sub, larga, botao, onClose, enviar, children }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Janela titulo={titulo} sub={sub} larga={larga} onClose={onClose}>
      <form
        className="at-modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await enviar();
          } catch (x) {
            setErr(erroTexto(x, "Não deu certo. Tente de novo."));
            setBusy(false);
          }
        }}
      >
        <div className="es-campos">{children}</div>
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} {botao}</button>
        </footer>
      </form>
    </Janela>
  );
};

export const Campo: React.FC<{ id: string; label: string; dica?: string; largo?: boolean; children: React.ReactNode }> = ({ id, label, dica, largo, children }) => (
  <div className={`es-campo${largo ? " es-largo" : ""}`}>
    <label className="field-label" htmlFor={id}>{label}</label>
    {children}
    {dica && <span className="field-hint">{dica}</span>}
  </div>
);
