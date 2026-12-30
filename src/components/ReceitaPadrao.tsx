import React from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ReceitaItem } from "../lib/api";
import "../styles/receita-padrao.css";

export const RECEITA_VAZIA: ReceitaItem = { medication: "", concentration: "", dosage: "", route: "", frequency: "", duration: "", quantity: "", instructions: "", prescriptionType: "simples" };

const CAMPOS: Array<[keyof ReceitaItem, string, string]> = [
  ["concentration", "Concentração", "Ex.: 500 mg"],
  ["dosage", "Dose", "Ex.: 1 comprimido"],
  ["route", "Via", "Ex.: oral, na pele"],
  ["frequency", "Frequência", "Ex.: de 8 em 8 horas"],
  ["duration", "Duração", "Ex.: 5 dias"],
  ["quantity", "Quantidade", "Ex.: 1 caixa"],
];
const TIPOS: Array<[string, string]> = [
  ["simples", "Receita simples"],
  ["antimicrobiano", "Antibiótico"],
  ["controle_especial_c1", "Controle especial (C1)"],
  ["notificacao_b", "Notificação B"],
  ["notificacao_a", "Notificação A"],
];

/** Os itens que o atendimento já traz prontos. Quem prescreve confere e muda antes de salvar no prontuário. */
export const ReceitaPadrao: React.FC<{ itens: ReceitaItem[]; onMudar: (l: ReceitaItem[]) => void }> = ({ itens, onMudar }) => {
  const mudar = (n: number, p: Partial<ReceitaItem>) => onMudar(itens.map((x, i) => (i === n ? { ...x, ...p } : x)));
  return (
    <div className="rp">
      <p className="field-hint">No atendimento, um toque preenche a receita com estes itens. O profissional confere antes de salvar.</p>
      {itens.map((r, n) => (
        <fieldset key={n} className="rp-item">
          <legend className="sr-only">Item {n + 1} da receita</legend>
          <div className="rp-topo">
            <label>
              <span className="field-label">Medicamento ou produto</span>
              <input className="input" maxLength={160} value={r.medication} onChange={(e) => mudar(n, { medication: e.target.value })} />
            </label>
            <label>
              <span className="field-label">Tipo</span>
              <select className="input" value={r.prescriptionType || "simples"} onChange={(e) => mudar(n, { prescriptionType: e.target.value })}>
                {TIPOS.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
              </select>
            </label>
            <button type="button" className="pulso-icon-btn" aria-label={`Tirar ${r.medication || `item ${n + 1}`}`} onClick={() => onMudar(itens.filter((_, i) => i !== n))}><Trash2 size={16} /></button>
          </div>
          <div className="rp-campos">
            {CAMPOS.map(([k, label, dica]) => (
              <label key={k}>
                <span className="field-label">{label}</span>
                <input className="input" maxLength={k === "route" ? 40 : 60} placeholder={dica} value={String(r[k] || "")} onChange={(e) => mudar(n, { [k]: e.target.value })} />
              </label>
            ))}
          </div>
          <label>
            <span className="field-label">Orientação</span>
            <textarea className="input" rows={2} maxLength={300} value={r.instructions} onChange={(e) => mudar(n, { instructions: e.target.value })} />
          </label>
        </fieldset>
      ))}
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onMudar([...itens, RECEITA_VAZIA])}><Plus size={14} /> {itens.length ? "Outro item" : "Criar receita padrão"}</button>
    </div>
  );
};
