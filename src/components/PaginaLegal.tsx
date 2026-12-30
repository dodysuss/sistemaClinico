import React from "react";
import type { PublicClinicPayload } from "../lib/api";
import { LEGAIS_ATUALIZADAS, secoesLegais, type PaginaLegal as Pagina } from "../lib/paginas-legais";
import "../styles/pagina-legal.css";

/** Linhas com "- " viram lista e **trecho** vira negrito. */
const comNegrito = (t: string) => t.split("**").map((x, n) => (n % 2 ? <strong key={n}>{x}</strong> : x));
const Texto: React.FC<{ texto: string }> = ({ texto }) => (
  <>
    {texto.split(/\n\s*\n/).map((bloco, n) => {
      const linhas = bloco.split("\n");
      const itens = linhas.filter((l) => l.startsWith("- "));
      const antes = linhas.filter((l) => !l.startsWith("- "));
      return (
        <React.Fragment key={n}>
          {antes.length > 0 && <p>{antes.map((l, i) => <React.Fragment key={i}>{i > 0 && <br />}{comNegrito(l)}</React.Fragment>)}</p>}
          {itens.length > 0 && <ul>{itens.map((l, i) => <li key={i}>{comNegrito(l.slice(2))}</li>)}</ul>}
        </React.Fragment>
      );
    })}
  </>
);

export const PaginaLegal: React.FC<{ pagina: Pagina; d: PublicClinicPayload }> = ({ pagina, d }) => (
  <article className="cl-legal">
    <header>
      <h1>{pagina.titulo}</h1>
      <p>Última atualização: {LEGAIS_ATUALIZADAS}</p>
    </header>
    {secoesLegais(pagina.endereco, d).map((s, n) => (
      <section key={s.titulo}>
        <h2>{n + 1}. {s.titulo}</h2>
        <Texto texto={s.texto} />
      </section>
    ))}
  </article>
);
