import React from "react";
import { Plus, X } from "lucide-react";
import type { Periodo } from "../../lib/expediente";

const MAX = 5;
const somar = (h: string, min: number) => {
  const t = Math.min(23 * 60 + 59, Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5)) + min);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/** Períodos de atendimento de um dia: das 8h às 12h, das 13h às 18h… */
export const Periodos: React.FC<{ rotulo: string; valor: Periodo[]; onChange: (p: Periodo[]) => void }> = ({ rotulo, valor, onChange }) => {
  const mudar = (i: number, k: keyof Periodo, v: string) => onChange(valor.map((p, n) => (n === i ? { ...p, [k]: v } : p)));
  const ultimo = valor[valor.length - 1];
  return (
    <div className="cf-periodos">
      {valor.map((p, i) => (
        <span key={i} className="cf-periodo">
          <input type="time" className="input" required aria-label={`${rotulo}, início do período ${i + 1}`} value={p.start} onChange={(e) => mudar(i, "start", e.target.value)} />
          <i>às</i>
          <input type="time" className="input" required aria-label={`${rotulo}, fim do período ${i + 1}`} value={p.end} onChange={(e) => mudar(i, "end", e.target.value)} />
          {valor.length > 1 && <button type="button" className="pulso-icon-btn" aria-label={`Tirar o período ${i + 1} de ${rotulo}`} onClick={() => onChange(valor.filter((_, n) => n !== i))}><X size={15} /></button>}
        </span>
      ))}
      {valor.length < MAX && ultimo?.end < "22:30" && (
        <button type="button" className="btn btn-ghost btn-sm" aria-label={`Mais um período em ${rotulo}`} onClick={() => onChange([...valor, { start: somar(ultimo.end, 60), end: somar(ultimo.end, 180) }])}><Plus size={14} /> Período</button>
      )}
    </div>
  );
};
