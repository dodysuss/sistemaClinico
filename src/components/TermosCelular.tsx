import React from "react";
import type { TermoDoLink } from "../lib/api";

type Respostas = Record<string, unknown>;
const rotulo = (t: TermoDoLink, v: unknown) => (v === "sim" ? (t.ciencia ? "Li e estou ciente" : "Concordo") : v === "nao" ? "Não concordo" : "Sem resposta");

/** Primeiro termo sem resposta. O servidor confere de novo. */
export const problemaNosTermos = (termos: TermoDoLink[], v: Respostas) => {
  const falta = termos.find((t) => !v[t.category]);
  return falta ? `Falta responder: “${falta.titulo}”.` : "";
};

/** Termos de privacidade na página do link: uma resposta para cada um, sem nada marcado antes. */
export const TermosPerguntas: React.FC<{ termos: TermoDoLink[]; valores: Respostas; onChange: (v: Respostas) => void }> = ({ termos, valores, onChange }) => (
  <>
    {termos.map((t) => (
      <article key={t.category} className="as-termo">
        <h2>{t.titulo}</h2>
        <p className="as-texto">{t.texto}</p>
        {t.category === "privacy_notice" && <a href="/privacidade.html" target="_blank" rel="noopener noreferrer">Ler o aviso de privacidade completo</a>}
        <div className="as-termo-op" role="group" aria-label={t.titulo}>
          {(t.ciencia ? ["sim"] : ["sim", "nao"]).map((v) => (
            <button key={v} type="button" className="cl-pt-toggle-chip" aria-pressed={valores[t.category] === v} onClick={() => onChange({ ...valores, [t.category]: v })}>
              {rotulo(t, v)}
            </button>
          ))}
        </div>
      </article>
    ))}
  </>
);

export const TermosRespostas: React.FC<{ termos: TermoDoLink[]; valores: Respostas }> = ({ termos, valores }) => (
  <dl className="as-doc as-respostas">
    {termos.map((t) => (
      <div key={t.category}>
        <dt>{t.titulo}</dt>
        <dd>{rotulo(t, valores[t.category])}</dd>
      </div>
    ))}
  </dl>
);
