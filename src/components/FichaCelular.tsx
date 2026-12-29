import React from "react";
import type { CampoModelo } from "../lib/api";
import { respostaTexto } from "../lib/estetica";
import { CamposForm } from "./ficha/CamposForm";

type Respostas = Record<string, unknown>;

/** Primeiro problema das respostas, para avisar antes da assinatura. O servidor confere tudo de novo. */
export function problemaNaFicha(campos: CampoModelo[], valores: Respostas): string {
  const vazio = (f: CampoModelo) => !respostaTexto(f, valores[f.id]).trim();
  for (const f of campos) {
    if (f.type === "titulo") continue;
    if (f.required && vazio(f)) return `Falta responder: “${f.label}”.`;
    if (f.type === "numero" && !vazio(f) && !/^-?\d{1,9}([.,]\d{1,4})?$/.test(String(valores[f.id]).trim())) return `Em “${f.label}”, escreva só o número.`;
  }
  return campos.every((f) => f.type === "titulo" || vazio(f)) ? "Responda ao menos uma pergunta." : "";
}

/** Perguntas da anamnese na página que o paciente abre pelo link. */
export const FichaPerguntas: React.FC<{ campos: CampoModelo[]; valores: Respostas; onChange: (v: Respostas) => void }> = (p) => (
  <div className="as-ficha">
    <CamposForm {...p} prefixo="as-f" />
    {p.campos.some((f) => f.required) && <p className="cl-pt-hint">* precisa de resposta</p>}
  </div>
);

/** As respostas, para conferir antes de assinar. */
export const FichaRespostas: React.FC<{ campos: CampoModelo[]; valores: Respostas }> = ({ campos, valores }) => (
  <dl className="as-doc as-respostas">
    {campos.filter((f) => f.type !== "titulo").map((f) => (
      <div key={f.id}>
        <dt>{f.label}</dt>
        <dd>{respostaTexto(f, valores[f.id]) || "Sem resposta"}</dd>
      </div>
    ))}
  </dl>
);
