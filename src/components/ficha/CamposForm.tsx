import React from "react";
import type { CampoModelo } from "../../lib/api";

/** Formulário montado a partir dos campos de um modelo (anamnese, contrato ou termo). */
export const CamposForm: React.FC<{
  campos: CampoModelo[];
  valores: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  prefixo?: string;
}> = ({ campos, valores, onChange, prefixo = "cf" }) => {
  const set = (id: string, v: unknown) => onChange({ ...valores, [id]: v });
  return (
    <div className="es-campos">
      {campos.map((f) => {
        const id = `${prefixo}-${f.id}`;
        const v = valores[f.id];
        const nome = (
          <>
            {f.label}
            {f.required && <span className="es-obrig" title="Obrigatório"> *</span>}
          </>
        );
        if (f.type === "titulo") return <h4 key={f.id} className="es-campo-titulo">{f.label}</h4>;
        if (f.type === "sim_nao" || f.type === "escolha" || f.type === "multipla") {
          const opcoes = f.type === "sim_nao" ? [["sim", "Sim"], ["nao", "Não"]] : (f.options || []).map((o) => [o, o]);
          const lista = Array.isArray(v) ? (v as string[]) : [];
          const marcado = (o: string) => (f.type === "multipla" ? lista.includes(o) : v === o);
          return (
            <fieldset key={f.id} className="es-campo es-largo">
              <legend className="field-label">{nome}</legend>
              <div className="es-opcoes">
                {opcoes.map(([o, l]) => (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={marcado(o)}
                    className={`ex-chip${marcado(o) ? " is-on" : ""}`}
                    onClick={() => set(f.id, f.type === "multipla" ? (lista.includes(o) ? lista.filter((x) => x !== o) : [...lista, o]) : v === o ? "" : o)}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </fieldset>
          );
        }
        return (
          <div key={f.id} className={`es-campo${f.type === "paragrafo" ? " es-largo" : ""}`}>
            <label className="field-label" htmlFor={id}>{nome}</label>
            {f.type === "paragrafo" ? (
              <textarea id={id} className="input" rows={3} maxLength={4000} value={String(v ?? "")} onChange={(e) => set(f.id, e.target.value)} />
            ) : (
              <input
                id={id}
                className="input"
                type={f.type === "data" ? "date" : "text"}
                inputMode={f.type === "numero" ? "decimal" : undefined}
                maxLength={f.type === "data" ? undefined : 500}
                value={String(v ?? "")}
                onChange={(e) => set(f.id, e.target.value)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};
