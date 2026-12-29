import React from "react";
import type { DadosProfissionalInput, ProfissionalDados } from "../lib/api";
import { CboPicker } from "./CboPicker";

export const UFS = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"];
const CONSELHOS = ["CRM", "CRO", "CREFITO", "CRF", "CRBM", "COREN"];

export const dadosVazios = (): DadosProfissionalInput => ({
  cboCode: "",
  professionalRole: "",
  council: "",
  councilUf: "",
  councilNumber: "",
  cpf: "",
});

export const dadosDe = (p?: Partial<ProfissionalDados> | null): DadosProfissionalInput => ({
  cboCode: p?.cboLiberado ? p.cboCode || "" : "",
  professionalRole: p?.role || "",
  council: p?.council || "",
  councilUf: p?.councilUf || "",
  councilNumber: p?.councilNumber || "",
  cpf: p?.cpf || "",
});

const so = (v: string) => v.replace(/\D/g, "");

export function cpfValido(v: string) {
  const c = so(v);
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n: number) => {
    const s = [...c.slice(0, n)].reduce((t, d, i) => t + Number(d) * (n + 1 - i), 0);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

const fmtCpf = (v: string) => {
  const c = so(v).slice(0, 11);
  return c.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1-$2");
};

/**
 * Dados do profissional para a agenda e o prontuário:
 * CBO (lista liberada), conselho e CPF.
 */
export const DadosProfissional: React.FC<{
  value: DadosProfissionalInput;
  onChange: (next: DadosProfissionalInput) => void;
  idPrefix: string;
}> = ({ value: d, onChange, idPrefix }) => {
  const set = (patch: Partial<DadosProfissionalInput>) => onChange({ ...d, ...patch });
  // Esteticista (família 3221) não tem conselho profissional.
  const semConselho = so(d.cboCode).startsWith("3221");
  const cpfErro = d.cpf && so(d.cpf).length === 11 && !cpfValido(d.cpf);

  return (
    <div className="dp">
      <div className="dp-grid">
        <div className="field dp-wide">
          <label className="field-label" htmlFor={`${idPrefix}-cbo`}>Profissão (CBO)</label>
          <CboPicker
            id={`${idPrefix}-cbo`}
            required
            value={d.cboCode}
            onChange={(cboCode, info) =>
              set({
                cboCode,
                council: info ? info.grupo.conselho : d.council,
                ...(info && !info.grupo.conselho ? { councilUf: "", councilNumber: "" } : {}),
                professionalRole: d.professionalRole || info?.descricao || "",
              })
            }
          />
        </div>
        <div className="field dp-wide">
          <label className="field-label" htmlFor={`${idPrefix}-esp`}>Como aparece na agenda e no site</label>
          <input id={`${idPrefix}-esp`} className="input" placeholder="Ex.: Estética facial e corporal" maxLength={120} value={d.professionalRole} onChange={(e) => set({ professionalRole: e.target.value })} />
        </div>
        {!semConselho && <>
        <div className="field">
          <label className="field-label" htmlFor={`${idPrefix}-cons`}>Conselho</label>
          <select id={`${idPrefix}-cons`} className="select" value={d.council} onChange={(e) => set({ council: e.target.value })}>
            <option value="">—</option>
            {CONSELHOS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${idPrefix}-uf`}>UF</label>
          <select id={`${idPrefix}-uf`} className="select" value={d.councilUf} onChange={(e) => set({ councilUf: e.target.value })}>
            <option value="">—</option>
            {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${idPrefix}-num`}>Nº no conselho</label>
          <input id={`${idPrefix}-num`} className="input mono" maxLength={15} placeholder="123456" value={d.councilNumber} onChange={(e) => set({ councilNumber: e.target.value.toUpperCase() })} />
        </div>
        </>}
        <div className="field">
          <label className="field-label" htmlFor={`${idPrefix}-cpf`}>CPF <small>(opcional)</small></label>
          <input id={`${idPrefix}-cpf`} className={`input mono${cpfErro ? " is-invalid" : ""}`} inputMode="numeric" placeholder="000.000.000-00" value={fmtCpf(d.cpf)} onChange={(e) => set({ cpf: so(e.target.value).slice(0, 11) })} aria-invalid={Boolean(cpfErro)} />
          {cpfErro && <span className="field-hint dp-err">CPF não confere.</span>}
        </div>
      </div>
    </div>
  );
};
