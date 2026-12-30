import React from "react";
import { LINHA_DO_TOTAL } from "../lib/parcelas";

/** Mesma regra do servidor (opcoesDaLinha em server/contrato-texto.mjs). */
export function opcoesDaLinha(linha: string): string[] | null {
  if (!/^\s*\( \) /.test(linha) || !/autorizo/i.test(linha)) return null;
  const l = linha.split("( ) ").map((x) => x.trim()).filter(Boolean);
  return l.length > 1 ? l : null;
}
export const quantasEscolhas = (texto: string) => texto.split("\n").filter((l) => opcoesDaLinha(l)).length;

/** Negrito do que vem entre **. O texto entra como texto, nunca como HTML. */
export const comDestaque = (t: string) =>
  t.split(new RegExp(LINHA_DO_TOTAL.source, "gm")).map((l, n) => (n % 2 ? <small key={n}>{l}</small> : <React.Fragment key={n}>{(n ? l.replace(/^\n/, "") : l).split(/\*\*([\s\S]+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x))}</React.Fragment>));

/** O documento em texto na página do paciente, com as escolhas ("( ) Autorizo ( ) Não autorizo") como botões. */
export const TextoDoDocumento: React.FC<{ texto: string; escolhas: number[]; onEscolher: (n: number, v: number) => void }> = ({ texto, escolhas, onEscolher }) => {
  const partes: Array<{ texto: string } | { opcoes: string[]; n: number }> = [];
  let solto: string[] = [];
  let n = 0;
  const soltar = () => {
    if (solto.join("").trim()) partes.push({ texto: solto.join("\n").trim() });
    solto = [];
  };
  for (const linha of texto.split("\n")) {
    const opcoes = opcoesDaLinha(linha);
    if (!opcoes) {
      solto.push(linha);
      continue;
    }
    soltar();
    partes.push({ opcoes, n: n++ });
  }
  soltar();
  return (
    <div className="as-texto">
      {partes.map((p, i) =>
        "texto" in p ? (
          <React.Fragment key={i}>{comDestaque(p.texto)}</React.Fragment>
        ) : (
          <div key={i} id={`as-escolha-${p.n}`} className="as-escolha" role="group" aria-label="Sua escolha">
            {p.opcoes.map((o, v) => (
              <button key={o} type="button" className="cl-pt-toggle-chip" aria-pressed={escolhas[p.n] === v} onClick={() => onEscolher(p.n, v)}>{o}</button>
            ))}
          </div>
        ),
      )}
    </div>
  );
};
