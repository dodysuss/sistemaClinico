import React, { useState } from "react";
import { Check, Plus } from "lucide-react";
import type { CampoModelo } from "../../lib/api";
import { PERGUNTAS_PRONTAS } from "../../lib/perguntas-prontas";

/** Perguntas comuns por assunto: um toque coloca no modelo. */
export const PerguntasProntas: React.FC<{ usados: Set<string>; vagas: number; onAdd: (c: CampoModelo[]) => void }> = ({ usados, vagas, onAdd }) => {
  const [aberto, setAberto] = useState(PERGUNTAS_PRONTAS[0].id);
  const grupo = PERGUNTAS_PRONTAS.find((g) => g.id === aberto)!;
  const faltam = grupo.perguntas.filter((q) => !usados.has(q.id));
  const todas: CampoModelo[] = [...(usados.has(grupo.id) ? [] : [{ id: grupo.id, label: grupo.nome, type: "titulo" as const }]), ...faltam];
  return (
    <details className="es-caixa pp-caixa">
      <summary>Perguntas prontas</summary>
      <div className="es-linha-topo">
        <div className="pp-assunto">
          <label className="field-label" htmlFor="pp-assunto">Assunto</label>
          <select id="pp-assunto" className="select" value={aberto} onChange={(e) => setAberto(e.target.value)}>
            {PERGUNTAS_PRONTAS.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={!faltam.length || todas.length > vagas} onClick={() => onAdd(todas)}><Plus size={14} /> Adicionar todas</button>
      </div>
      <div className="es-opcoes">
        {grupo.perguntas.map((q) => {
          const ja = usados.has(q.id);
          return (
            <button key={q.id} type="button" className="ex-chip" disabled={ja || vagas < 1} aria-label={ja ? `${q.label} (já está na ficha)` : `Adicionar: ${q.label}`} onClick={() => onAdd([q])}>
              {ja ? <Check size={14} /> : <Plus size={14} />} {q.label}
            </button>
          );
        })}
      </div>
    </details>
  );
};
