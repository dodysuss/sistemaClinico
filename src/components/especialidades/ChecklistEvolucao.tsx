import React, { useMemo } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import type { CardioData, FisioData, OdontoData, SpecialtyData, SpecialtyKey } from "../../lib/especialidades";

/** O que não pode faltar na evolução, conforme a especialidade. Só orienta: não bloqueia. */
export const ChecklistEvolucao: React.FC<{
  specialtyKey: SpecialtyKey;
  cidCode?: string;
  soap: { subjective: string; objective: string; assessment: string; plan: string };
  specialtyData: SpecialtyData;
}> = ({
  specialtyKey,
  cidCode,
  soap,
  specialtyData,
}) => {
  const checklist = useMemo(() => {
    const items: Array<{ label: string; ok: boolean }> = [];
    if (specialtyKey === "cardiologia") {
      const c = specialtyData as CardioData;
      items.push({ label: "PA / FC", ok: Boolean(c.paDir || c.paEsq || c.fc || soap.objective.trim()) });
      items.push({ label: "Hipótese ou CID-10", ok: Boolean(cidCode || soap.assessment.trim()) });
      items.push({ label: "Conduta", ok: Boolean(soap.plan.trim()) });
    } else if (specialtyKey === "odontologia") {
      const o = specialtyData as OdontoData;
      const teethMarked = Object.values(o.teeth || {}).some((t) => t && t.status !== "higido");
      items.push({ label: "Dente ou Exame Intraoral", ok: Boolean(teethMarked || soap.objective.trim()) });
      items.push({ label: "Diagnóstico / CID", ok: Boolean(cidCode || soap.assessment.trim()) });
      items.push({ label: "Conduta / Procedimento", ok: Boolean(soap.plan.trim() || teethMarked) });
    } else if (specialtyKey === "fisioterapia") {
      const f = specialtyData as FisioData;
      items.push({ label: "Sessão / Dor (EVA)", ok: Boolean(f.sessaoAtual || typeof f.evaDor === "number") });
      items.push({ label: "Condutas aplicadas", ok: Boolean((f.condutas && f.condutas.length > 0) || soap.plan.trim()) });
    } else {
      items.push({ label: "Queixa / Exame", ok: Boolean(soap.subjective.trim() || soap.objective.trim()) });
      items.push({ label: "Avaliação / CID", ok: Boolean(cidCode || soap.assessment.trim()) });
      items.push({ label: "Plano / Conduta", ok: Boolean(soap.plan.trim()) });
    }
    return items;
  }, [specialtyKey, specialtyData, soap, cidCode]);

  const doneCount = checklist.filter((i) => i.ok).length;

  return (
    <div className="esp-subbox" style={{ marginBottom: 12 }}>
      <div className="esp-subbox-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ShieldCheck size={14} /> O que registrar nesta evolução
        </span>
        <span className="esp-card-sub">
          {doneCount}/{checklist.length} itens preenchidos
        </span>
      </div>

      <div className="esp-chips">
        {checklist.map((item) => (
          <span
            key={item.label}
            className="esp-chip"
            style={{
              cursor: "default",
              borderColor: item.ok ? "rgba(22, 163, 74, 0.45)" : undefined,
              color: item.ok ? "#15803d" : undefined,
            }}
          >
            {item.ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
            {item.label}
          </span>
        ))}
      </div>

    </div>
  );
};
