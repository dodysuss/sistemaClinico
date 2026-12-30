/** Aparência dos documentos (PDF e impressão): cores, caixas, espaço, letra, logo e rodapé, iguais em todos. */
import type { CSSProperties } from "react";
import { escapeHtml as e } from "./a4-print";
import { LINHA_DO_TOTAL } from "./parcelas";
import { contraste, misturar, ateLer } from "./paleta";

export type AparenciaDocs = {
  topo: "linha" | "faixa" | "simples";
  cor: string;
  caixas: "antigo" | "sem" | "contorno" | "fundo";
  tamanhoCaixa: "pequena" | "media" | "grande";
  espaco: "junto" | "normal" | "amplo";
  resumo: boolean;
  letra: "moderna" | "classica";
  tamanhoLetra: "pequena" | "media" | "grande";
  logo: "esquerda" | "centro" | "direita" | "nao";
  tamanhoLogo: "pequena" | "media" | "grande";
  rodape: string;
};
/** Igual ao padrão do servidor (server/aparencia-docs.mjs). */
export const APARENCIA_PADRAO: AparenciaDocs = { topo: "linha", cor: "#6b4bb8", caixas: "antigo", tamanhoCaixa: "media", espaco: "normal", resumo: true, letra: "moderna", tamanhoLetra: "media", logo: "esquerda", tamanhoLogo: "media", rodape: "" };

export type ClinicaDoc = { name: string; logoUrl?: string; phone?: string; email?: string; address?: string } | null;
let atual: AparenciaDocs = APARENCIA_PADRAO;
let daClinica: ClinicaDoc = null;
/** Chamada quando o painel abre ou troca de clínica: quem imprime não precisa receber a aparência. */
export function usarAparencia(c: (NonNullable<ClinicaDoc> & { aparenciaDocs?: AparenciaDocs }) | null | undefined) {
  atual = c?.aparenciaDocs || APARENCIA_PADRAO;
  daClinica = c || null;
}
export const aparenciaAtual = () => atual;
export const clinicaAtual = () => daClinica;
/** Escurece a cor escolhida só o bastante para ler no papel branco. */
export const corDeTexto = (cor: string) => ateLer(cor, "#ffffff", "#000000", 4.5);

const PASSO = { pequena: 0, media: 1, grande: 2 } as const;
const VAO = { junto: 0, normal: 1, amplo: 2 } as const;
export function varsDosDocs(a: AparenciaDocs = atual): Record<string, string> {
  const texto = corDeTexto(a.cor);
  return {
    "--doc-cor": a.cor,
    "--doc-texto": texto,
    "--doc-sobre": contraste("#ffffff", a.cor) >= 4.5 ? "#ffffff" : "#17121f",
    "--doc-suave": misturar(a.cor, "#ffffff", 0.88),
    "--doc-linha": misturar(a.cor, "#d9d6df", 0.8),
    "--doc-letra": a.letra === "classica" ? "Georgia, 'Times New Roman', serif" : "'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    "--doc-escala": String([0.92, 1, 1.1][PASSO[a.tamanhoLetra]]),
    "--doc-caixa": `${[8, 14, 20][PASSO[a.tamanhoCaixa]]}px`,
    "--doc-vao": `${[10, 18, 28][VAO[a.espaco]]}px`,
    "--doc-logo": `${[40, 60, 88][PASSO[a.tamanhoLogo]]}px`,
  };
}
export const estiloDosDocs = (a?: AparenciaDocs) => varsDosDocs(a) as CSSProperties;

const CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #e9e6ef; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .folha { width: 210mm; min-height: 297mm; margin: 24px auto; padding: 20mm; background: #fff; color: #1f1b27; font-family: var(--doc-letra); font-size: calc(14px * var(--doc-escala)); line-height: 1.6; box-shadow: 0 8px 32px rgb(23 18 31 / 0.14); }
  .folha.deitada { width: 297mm; min-height: 210mm; }
  .folha.densa { font-size: calc(12px * var(--doc-escala)); line-height: 1.45; }
  .topo { display: flex; align-items: center; justify-content: space-between; gap: 24px; margin-bottom: calc(var(--doc-vao) + 6px); padding-bottom: 16px; }
  .topo-marca { display: flex; align-items: center; gap: 16px; min-width: 0; }
  .topo-marca img { display: block; height: var(--doc-logo); max-width: 240px; object-fit: contain; }
  .topo-nome { font-size: 1.2em; font-weight: 700; line-height: 1.25; }
  .topo-info { font-size: 0.82em; line-height: 1.5; color: #5d5768; }
  .topo-ref { flex: none; font-size: 0.82em; text-align: right; color: #5d5768; }
  .topo-linha { border-bottom: 2px solid var(--doc-cor); }
  .topo-faixa { padding: 18px 22px; border-radius: 12px; background: var(--doc-cor); color: var(--doc-sobre); }
  .topo-faixa .topo-info, .topo-faixa .topo-ref { color: inherit; }
  .topo-faixa img { padding: 6px; border-radius: 8px; background: #fff; }
  .logo-direita { flex-direction: row-reverse; }
  .logo-direita .topo-marca { flex-direction: row-reverse; text-align: right; }
  .logo-direita .topo-ref { text-align: left; }
  .logo-centro, .logo-centro .topo-marca { flex-direction: column; gap: 10px; text-align: center; }
  .logo-centro .topo-ref { text-align: center; }
  .titulo { margin-bottom: var(--doc-vao); }
  .titulo h1 { margin: 0; font-size: 1.7em; line-height: 1.25; letter-spacing: -0.01em; color: var(--doc-texto); text-wrap: balance; }
  .titulo div { margin-top: 4px; color: #5d5768; }
  .caixas { display: grid; gap: var(--doc-vao); margin: 0 0 var(--doc-vao); }
  .caixas.lado { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .caixa { overflow-wrap: anywhere; }
  .caixa > span { display: block; font-size: 0.82em; color: #5d5768; }
  .caixas-contorno .caixa, .caixas-fundo .caixa { padding: var(--doc-caixa) calc(var(--doc-caixa) + 4px); border-radius: 10px; }
  .caixas-contorno .caixa { border: 1px solid var(--doc-linha); }
  .caixas-fundo .caixa { background: var(--doc-suave); }
  .caixas.duas { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* Parte do documento dentro de uma caixa: título, texto ou tabela. A longa continua na outra folha, com a borda fechada. */
  .quadro { margin: 0 0 var(--doc-vao); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  .quadro > :is(h2, h3):first-child { margin: 0 0 8px; padding: 0; border: 0; }
  .quadro > :last-child { margin-bottom: 0; }
  .quadro table { margin: 0 0 8px; }
  .quadro table tr:last-child > * { border-bottom: 0; }
  .quadro thead th, .quadro thead tr:last-child > th { background: none !important; border-bottom: 1.5px solid var(--doc-cor); }
  .respostas { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 28px; margin: 0; }
  .respostas > div { break-inside: avoid; } .respostas .larga { grid-column: 1 / -1; }
  .respostas dt { font-size: 0.82em; color: #5d5768; } .respostas dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; white-space: pre-wrap; }
  /* Modelo antigo: quadros separados, de canto redondo, com fundo leve na cor da clínica. */
  .caixas-antigo .caixa { padding: var(--doc-caixa) calc(var(--doc-caixa) + 2px); border: 1px solid var(--doc-linha); border-radius: 14px; background: var(--doc-suave); break-inside: avoid; }
  .caixas-antigo .caixa.quadro { break-inside: auto; } .caixa.quadro.inteiro { break-inside: avoid !important; }
  .caixas-antigo .titulo { display: flex; flex-direction: column-reverse; padding: 18px 22px; border: 1px solid var(--doc-linha); border-radius: 14px; background: var(--doc-suave); }
  .caixas-antigo .titulo h1 { font-size: 1.5em; }
  .caixas-antigo .titulo div { margin: 0 0 4px; font-size: 0.82em; letter-spacing: 0.06em; text-transform: uppercase; }
  .caixas-antigo h3 { padding-left: 10px; border-left: 3px solid var(--doc-cor); }
  .caixas-antigo thead th { background: var(--doc-suave); }
  .caixas-antigo thead th:first-child { border-top-left-radius: 10px; }
  .caixas-antigo thead th:last-child { border-top-right-radius: 10px; }
  .caixa p:last-child { margin: 0; }
  h2, h3 { margin: calc(var(--doc-vao) + 4px) 0 8px; font-size: 1.08em; line-height: 1.35; color: var(--doc-texto); break-after: avoid; }
  p { margin: 0 0 10px; orphans: 3; widows: 3; }
  .texto { white-space: pre-wrap; overflow-wrap: anywhere; }
  table { width: 100%; margin: 8px 0 var(--doc-vao); border-collapse: collapse; font-size: 0.94em; }
  thead { display: table-header-group; } tfoot { display: table-row-group; } tr { break-inside: avoid; }
  th, td { padding: calc(var(--doc-caixa) * 0.55) 8px; border-bottom: 1px solid var(--doc-linha); text-align: left; vertical-align: top; }
  thead th { border-bottom: 1.5px solid var(--doc-cor); font-size: 0.9em; color: var(--doc-texto); }
  .caixas-fundo thead th { background: var(--doc-suave); }
  .caixas-contorno table { border: 1px solid var(--doc-linha); }
  tfoot td { font-weight: 700; border-bottom: 0; }
  .r, .n { text-align: right; white-space: nowrap; }
  small { color: #5d5768; font-weight: 400; }
  .assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 0 40px; break-inside: avoid; }
  .assinaturas > div { margin-top: 64px; padding-top: 7px; border-top: 1px solid #4b4556; text-align: center; font-size: 0.92em; }
  .assinaturas strong, .assinaturas span { display: block; }
  .assinaturas span { font-size: 0.9em; color: #5d5768; }
  .rodape { margin-top: calc(var(--doc-vao) + 12px); padding-top: 10px; border-top: 1px solid var(--doc-linha); font-size: 0.8em; color: #5d5768; break-inside: avoid; }
  .rodape div { white-space: pre-wrap; }
  @media print { html, body { background: #fff; } .folha, .folha.deitada { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; } }
`;

/**
 * O navegador repete em toda página o que tem posição fixa e o pé da tabela: a rubrica usa o primeiro, e o segundo
 * guarda o lugar dela, para nunca ficar por cima do texto.
 */
const CSS_RUBRICA = `
  .paginas { margin: 0; font-size: inherit; border: 0 !important; } .paginas > tbody > tr { break-inside: auto; } .paginas > * > tr > td { padding: 0; border: 0; font-weight: 400; }
  .rubrica { display: flex; align-items: flex-end; justify-content: flex-end; gap: 10px; height: 14mm; font-size: 10px; line-height: 1.3; color: #5d5768; text-align: right; }
  .rubrica img { display: block; max-width: 34mm; height: 11mm; object-fit: contain; object-position: right bottom; }
  @media print { .paginas > tfoot { display: table-footer-group; } .paginas > tfoot td { height: 16mm; } .rubrica { position: fixed; left: 0; right: 0; bottom: 0; } }
  @page { @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 10px Arial, sans-serif; color: #5d5768; vertical-align: top; padding-top: 4px; } }`;

export interface Folha {
  /** Nome do arquivo ao salvar em PDF. */
  arquivo?: string;
  titulo: string;
  sub?: string;
  /** Número e data, no canto do topo. */
  ref?: string[];
  /** HTML já com os textos escapados. */
  corpo: string;
  rodape?: string;
  css?: string;
  deitada?: boolean;
  /** Assinatura pequena no pé de cada página, com o número da página. */
  rubrica?: { img: string; nome: string };
  /** Tabelas grandes: letra menor e margem mais estreita. */
  densa?: boolean;
  clinica?: ClinicaDoc;
  aparencia?: AparenciaDocs;
}

/** O documento inteiro, com o topo, o título e o rodapé que a clínica escolheu. */
export function montarFolha(o: Folha): string {
  const a = o.aparencia || atual;
  const c = { ...daClinica, ...Object.fromEntries(Object.entries(o.clinica || {}).filter(([, v]) => v)) } as NonNullable<ClinicaDoc>;
  const logo = a.logo !== "nao" && c.logoUrl ? `<img src="${e(new URL(c.logoUrl, window.location.origin).href)}" alt="">` : "";
  const info = [c.address, [c.phone, c.email].filter(Boolean).join(" · ")].filter(Boolean).map((x) => `<div>${e(String(x))}</div>`).join("");
  const vars = Object.entries(varsDosDocs(a)).map(([k, v]) => `${k}: ${v};`).join(" ");
  const dentro = `<header class="topo topo-${a.topo} logo-${a.logo}"><div class="topo-marca">${logo}<div><div class="topo-nome">${e(c.name || "Clínica")}</div><div class="topo-info">${info}</div></div></div>${o.ref?.length ? `<div class="topo-ref">${o.ref.map((r) => `<div>${e(r)}</div>`).join("")}</div>` : ""}</header>
  <div class="titulo"><h1>${e(o.titulo)}</h1>${o.sub ? `<div>${e(o.sub)}</div>` : ""}</div>
  ${o.corpo}
  ${o.rodape || a.rodape ? `<footer class="rodape">${a.rodape ? `<div>${e(a.rodape)}</div>` : ""}${o.rodape ? `<div>${e(o.rodape)}</div>` : ""}</footer>` : ""}`;
  const rubricada = o.rubrica && `<table class="paginas"><tbody><tr><td>${dentro}</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>
  <div class="rubrica"><span>Rubrica de<br>${e(o.rubrica.nome)}</span><img src="${e(o.rubrica.img)}" alt="Rubrica"></div>`;
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(o.arquivo || o.titulo)}</title><style>
  @page { size: A4${o.deitada ? " landscape" : ""}; margin: ${o.densa ? "13mm" : "20mm 20mm 18mm"}; }
  :root { ${vars} }${CSS}${o.rubrica ? CSS_RUBRICA : ""}${o.css || ""}</style></head>
<body><div class="folha caixas-${a.caixas}${o.deitada ? " deitada" : ""}${o.densa ? " densa" : ""}">
  ${rubricada || dentro}
</div></body></html>`;
}

/** Uma parte do documento em sua própria caixa. O corpo já vem com os textos escapados. */
export const quadro = (titulo: string, corpo: string, classe = "") => (corpo ? `<section class="caixa quadro ${classe}">${titulo ? `<h2>${e(titulo)}</h2>` : ""}${corpo}</section>` : "");
/** Caixinha com um dado: rótulo e valor. */
export const caixinha = (rotulo: string, valor: string) => (valor ? `<div class="caixa"><span>${e(rotulo)}</span><strong>${e(valor)}</strong></div>` : "");

/** Texto com **negrito** e linhas em branco vira parágrafos. */
export const paragrafos = (t: string) =>
  t.split(/\n\s*\n/).filter((x) => x.trim()).map((x) => `<p>${x.trim().split("\n").map((l) => (LINHA_DO_TOTAL.test(l) ? `<small>${e(l)}</small>` : e(l))).join("<br/>").replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")}</p>`).join("");

/** Borda e fundo lilás claro nas caixas em qualquer estilo escolhido, também ao imprimir sem gráficos de fundo. */
export const CSS_LILAS = ":root { --doc-suave: #ece6fa; } .caixa, .titulo { -webkit-print-color-adjust: exact; print-color-adjust: exact; }";
export const comCaixasLilas = (a: AparenciaDocs = atual): AparenciaDocs => ({ ...a, caixas: "antigo" });

const TITULO = /^(contrato – |cláusula|\d+[ªº.)]\s?)/i;
/** Documento em texto: linha em maiúsculas ou "Cláusula" abre uma parte. As cláusulas ficam soltas, como no contrato; o resto vai em caixas. */
export function textoEmPartes(texto: string, titulo = ""): string {
  const blocos = texto.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  // O contrato começa repetindo o próprio título.
  if (blocos[0]?.toLowerCase() === titulo.trim().toLowerCase()) blocos.shift();
  const partes: { titulo: string; corpo: string }[] = [{ titulo: "", corpo: "" }];
  for (const b of blocos) {
    const [um, ...resto] = b.split("\n");
    const abre = um.length <= 120 && !/[.;,]$/.test(um) && ((/\p{Lu}{3}/u.test(um) && um === um.toUpperCase()) || (TITULO.test(um) && (resto.length > 0 || um.length < 70)));
    if (abre) partes.push({ titulo: um.replace(/\*\*/g, ""), corpo: resto.length ? paragrafos(resto.join("\n")) : "" });
    else partes[partes.length - 1].corpo += paragrafos(b);
  }
  return partes.map((p) => (!p.titulo ? p.corpo : /^cláusula/i.test(p.titulo) || !p.corpo ? `<h2>${e(p.titulo)}</h2>${p.corpo}` : quadro(p.titulo, p.corpo))).join("");
}
