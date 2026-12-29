import React from "react";
import type { Endereco } from "../lib/api";
import { Campo } from "./Formulario";

export const ENDERECO_VAZIO: Endereco = { cep: "", rua: "", numero: "", complemento: "", bairro: "", cidade: "", uf: "" };
const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

/** Endereço separado por campos, para fornecedor e para a clínica. */
export const CamposEndereco: React.FC<{ prefixo: string; valor: Endereco; onChange: (e: Endereco) => void }> = ({ prefixo, valor, onChange }) => {
  const campo = (k: keyof Endereco, label: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Campo id={`${prefixo}-${k}`} label={label}><input id={`${prefixo}-${k}`} className="input" maxLength={max} value={valor[k]} onChange={(e) => onChange({ ...valor, [k]: e.target.value })} {...extra} /></Campo>
  );
  return (
    <>
      {campo("cep", "CEP", 9, { inputMode: "numeric", placeholder: "00000-000" })}
      {campo("rua", "Rua ou avenida", 120)}
      {campo("numero", "Número", 20)}
      {campo("complemento", "Complemento", 60)}
      {campo("bairro", "Bairro", 80)}
      {campo("cidade", "Cidade", 80)}
      <Campo id={`${prefixo}-uf`} label="Estado"><select id={`${prefixo}-uf`} className="select" value={valor.uf} onChange={(e) => onChange({ ...valor, uf: e.target.value })}><option value="">Escolha</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Campo>
    </>
  );
};
