import React, { useEffect, useId } from "react";
import { X } from "lucide-react";

/** Janela padrão (título, conteúdo e rodapé), fecha com Esc. */
export const Janela: React.FC<{ titulo: string; sub?: string; larga?: boolean; onClose: () => void; children: React.ReactNode }> = ({ titulo, sub, larga, onClose, children }) => {
  const id = useId();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="at-modal-backdrop">
      <div className={`at-modal${larga ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <header className="at-modal-head">
          <div>
            <h2 id={id}>{titulo}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="pulso-icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </header>
        {children}
      </div>
    </div>
  );
};
