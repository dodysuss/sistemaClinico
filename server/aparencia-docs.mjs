/** Aparência dos documentos da clínica e o topo dos PDFs que o servidor monta. */
import fs from "node:fs";
import path from "node:path";
import { safeJsonParse } from "./db.mjs";
import { ehPng, falha, limpo } from "./rotas-util.mjs";
import { decryptSecret, encryptSecret } from "./secrets.mjs";

const OPCOES = {
  topo: ["linha", "faixa", "simples"],
  caixas: ["antigo", "sem", "contorno", "fundo"],
  tamanhoCaixa: ["pequena", "media", "grande"],
  espaco: ["junto", "normal", "amplo"],
  letra: ["moderna", "classica"],
  tamanhoLetra: ["pequena", "media", "grande"],
  logo: ["esquerda", "centro", "direita", "nao"],
  tamanhoLogo: ["pequena", "media", "grande"],
};
/** Igual ao padrão da tela (src/lib/aparencia.ts). */
const PADRAO = { topo: "linha", cor: "#6b4bb8", caixas: "antigo", tamanhoCaixa: "media", espaco: "normal", resumo: true, letra: "moderna", tamanhoLetra: "media", logo: "esquerda", tamanhoLogo: "media", rodape: "" };
const COR = /^#[0-9a-f]{6}$/i;

export const aparenciaDocs = (clinic) => ({ ...PADRAO, ...safeJsonParse(clinic?.docs_aparencia_json, {}) });

/** Confere o que veio da tela. O que não veio fica como está. */
export function lerAparencia(b, atual) {
  const r = { ...atual };
  for (const [k, l] of Object.entries(OPCOES)) {
    if (b[k] === undefined) continue;
    if (!l.includes(b[k])) throw falha(400, "Escolha uma das opções da lista.", "INVALID_OPTION");
    r[k] = b[k];
  }
  if (b.cor !== undefined) {
    if (!COR.test(String(b.cor))) throw falha(400, "Escolha a cor dos documentos.", "INVALID_COLOR");
    r.cor = b.cor.toLowerCase();
  }
  if (b.resumo !== undefined) r.resumo = Boolean(b.resumo);
  if (b.rodape !== undefined) r.rodape = limpo(b.rodape, 300);
  return r;
}

const PNG = "data:image/png;base64,";
/** Assinatura da clínica que sai nos contratos. Fica cifrada no banco e nunca em /midia, que é pública. */
export const assinaturaDaClinica = (clinic) => decryptSecret(clinic?.assinatura_secret);
export function lerAssinatura(png) {
  if (!png) return "";
  const buf = Buffer.from(String(png).startsWith(PNG) ? String(png).slice(PNG.length) : "", "base64");
  if (!buf.length || buf.length > 400_000 || !ehPng(buf)) throw falha(400, "Desenhe a assinatura de novo ou envie outra imagem.", "INVALID_SIGNATURE");
  return encryptSecret(PNG + buf.toString("base64"));
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const luz = (c) => c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
/** Contraste da cor com o branco. */
const comBranco = (c) => 1.05 / (luz(c) + 0.05);

let pastaDaMidia = "";
export const usarPastaDaMidia = (dir) => { pastaDaMidia = dir; };
/** Só a logo que a clínica subiu, em JPG ou PNG: o PDF do servidor não aceita WEBP. */
function logoDe(c) {
  const m = String(c.logo_url || "").match(/^\/midia\/([\w-]+\/img_[\w-]+\.(jpg|png))$/);
  if (!m || !pastaDaMidia) return null;
  try {
    const buf = fs.readFileSync(path.join(pastaDaMidia, m[1]));
    return buf.length <= 5_000_000 ? { buf, tipo: m[2] === "png" ? "PNG" : "JPEG" } : null;
  } catch {
    return null;
  }
}

/** Letra, cor e medidas para o jsPDF. */
export function estiloPdf(c) {
  const a = aparenciaDocs(c);
  let texto = rgb(a.cor);
  while (comBranco(texto) < 4.5) texto = texto.map((v) => Math.floor(v * 0.94));
  return { a, fonte: a.letra === "classica" ? "times" : "helvetica", escala: { pequena: 0.92, media: 1, grande: 1.1 }[a.tamanhoLetra], vao: { junto: 0.6, normal: 1, amplo: 1.4 }[a.espaco], cor: rgb(a.cor), texto };
}

/** Caixas do jsPDF: abre, escreve e, ao fechar, desenha o fundo por baixo do que foi escrito. */
export function caixasPdf(d, c, { E, D, comoContrato = false }) {
  const { a, cor } = estiloPdf(c);
  // Com borda e fundo lilás claro, em qualquer estilo escolhido, igual ao contrato.
  if (comoContrato) a.caixas = "antigo";
  const claro = (peso, base) => cor.map((v, i) => Math.round(v * (1 - peso) + base[i] * peso));
  const com = a.caixas !== "sem";
  const pad = com ? { pequena: 3.5, media: 5, grande: 6.5 }[a.tamanhoCaixa] : 0;
  const vao = { junto: 3, normal: 5, amplo: 8 }[a.espaco];
  let topo = 0;
  let desde = 0;
  const ops = () => d.internal.pages[d.getCurrentPageInfo().pageNumber];
  return {
    pad,
    /** Recebe a altura livre e devolve a linha do primeiro texto. */
    abrir(y) {
      topo = y;
      desde = ops().length;
      return y + pad + 4;
    },
    /** Recebe a linha seguinte à última escrita e devolve a altura livre depois da caixa. */
    fechar(y) {
      const fim = y - 3 + pad;
      if (com) {
        const l = ops();
        const antes = l.length;
        if (a.caixas !== "contorno") d.setFillColor(...(comoContrato ? [236, 230, 250] : claro(0.88, [255, 255, 255])));
        d.setDrawColor(...claro(0.8, [217, 214, 223])).setLineWidth(0.25);
        d.roundedRect(E, topo, D - E, fim - topo, 3.5, 3.5, { antigo: "FD", contorno: "S", fundo: "F" }[a.caixas]);
        l.splice(desde, 0, ...l.splice(antes));
      }
      return fim + vao;
    },
  };
}

/** Topo com logo, nome e dados da clínica. Devolve a altura em que o documento continua. */
export function topoPdf(d, c, linhas, { E, D, y, letras }) {
  const { a, fonte, escala, cor } = estiloPdf(c);
  const faixa = a.topo === "faixa";
  const pad = faixa ? 6 : 0;
  const centro = a.logo === "centro";
  const logo = a.logo === "nao" ? null : logoDe(c);
  let img = null;
  if (logo) {
    try {
      const p = d.getImageProperties(logo.buf);
      const alto = { pequena: 11, media: 16, grande: 23 }[a.tamanhoLogo];
      const k = Math.min(alto / p.height, 60 / p.width);
      img = { ...logo, w: p.width * k, h: p.height * k };
    } catch {
      // Imagem que o PDF não lê: o documento sai só com o nome.
    }
  }
  const largura = D - E - pad * 2 - (img && !centro ? img.w + 6 : 0);
  const partes = linhas.map(([t, op]) => [letras(t), { ...op, tam: op.tam * escala }]).filter(([t]) => t).map(([t, op]) => {
    d.setFont(fonte, op.forte ? "bold" : "normal").setFontSize(op.tam);
    const l = d.splitTextToSize(t, largura);
    return { l, op, h: l.length * op.tam * 0.3528 * 1.4 };
  });
  const altoTexto = partes.reduce((s, p) => s + p.h, 0);
  const alto = (centro ? altoTexto + (img ? img.h + 4 : 0) : Math.max(altoTexto, img?.h || 0)) + pad * 2;
  const topo = y - 5;
  if (faixa) d.setFillColor(...cor).roundedRect(E, topo, D - E, alto, 3, 3, "F");
  if (img) {
    const x = centro ? (E + D - img.w) / 2 : a.logo === "direita" ? D - pad - img.w : E + pad;
    const iy = centro ? topo + pad : topo + (alto - img.h) / 2;
    if (faixa) d.setFillColor(255).roundedRect(x - 1.5, iy - 1.5, img.w + 3, img.h + 3, 1.5, 1.5, "F");
    d.addImage(img.buf, img.tipo, x, iy, img.w, img.h, "logo", "FAST");
  }
  let ty = topo + (centro ? pad + (img ? img.h + 4 : 0) : (alto - altoTexto) / 2);
  const x = centro ? (E + D) / 2 : a.logo === "direita" ? D - pad - (img ? img.w + 6 : 0) : E + pad + (img ? img.w + 6 : 0);
  const sobre = comBranco(cor) >= 4.5 ? 255 : 25;
  for (const { l, op, h } of partes) {
    d.setFont(fonte, op.forte ? "bold" : "normal").setFontSize(op.tam).setTextColor(faixa ? sobre : op.cor);
    d.text(l, x, ty + op.tam * 0.3528, { align: centro ? "center" : a.logo === "direita" ? "right" : "left", lineHeightFactor: 1.4 });
    ty += h;
  }
  y = topo + alto + 4;
  if (a.topo === "linha") d.setLineWidth(0.6).setDrawColor(...cor).line(E, y, D, y).setLineWidth(0.2);
  return y;
}
