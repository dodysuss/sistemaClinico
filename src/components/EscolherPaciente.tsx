import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../lib/api";
import "../styles/estoque.css";

export interface PacienteEscolhido { id: string; name: string }
const simples = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Campo de busca de paciente por nome ou telefone, com o escolhido à vista. */
export const EscolherPaciente: React.FC<{ id: string; label: string; dica?: string; valor: PacienteEscolhido | null; onChange: (p: PacienteEscolhido | null) => void }> = ({ id, label, dica, valor, onChange }) => {
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<Array<PacienteEscolhido & { phone?: string }>>([]);
  useEffect(() => {
    const q = busca.trim();
    if (q.length < 2) return setAchados([]);
    let vivo = true;
    const t = window.setTimeout(() => {
      api.admin.listPatients({ q, limit: 60 }).then((r) => {
        // A busca do servidor olha a ficha toda; aqui só interessa nome ou telefone.
        const fone = q.replace(/\D/g, "");
        const bate = (p: (typeof achados)[number]) => simples(p.name).includes(simples(q)) || (fone.length > 2 && String(p.phone || "").includes(fone));
        if (vivo) setAchados(((r.patients as typeof achados) || []).filter(bate).slice(0, 6));
      }, () => undefined);
    }, 250);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [busca]);
  return (
    <>
      <label className="field-label" htmlFor={id}>{label}</label>
      {valor ? (
        <span className="vd-pac"><strong>{valor.name}</strong><button type="button" className="pulso-icon-btn" onClick={() => onChange(null)} aria-label="Tirar o paciente"><X size={15} /></button></span>
      ) : (
        <>
          <input id={id} className="input" value={busca} placeholder="Nome ou telefone" onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
          {achados.length > 0 && <ul className="vd-achados">{achados.map((p) => <li key={p.id}><button type="button" onClick={() => { onChange({ id: p.id, name: p.name }); setBusca(""); }}>{p.name}<small>{p.phone}</small></button></li>)}</ul>}
          {dica && <span className="field-hint">{dica}</span>}
        </>
      )}
    </>
  );
};
