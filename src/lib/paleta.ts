/** Paletas do site e das páginas do paciente. As cores ficam em styles/tokens.css, em .cl[data-palette]. */
import type { CSSProperties } from "react";

export type Paleta = "roxo" | "rose" | "azul" | "verde" | "vinho" | "grafite";

/** `chave` é o que fica gravado na clínica; `id` é o nome da paleta no CSS. */
export const PALETAS: Array<{ id: Paleta; chave: string; label: string; cor: string }> = [
  { id: "roxo", chave: "roxo", label: "Roxo e lilás", cor: "#6b4bb8" },
  { id: "rose", chave: "rose", label: "Rosé", cor: "#93575c" },
  { id: "azul", chave: "azul", label: "Azul Clínico", cor: "#1a5cff" },
  { id: "verde", chave: "esmeralda", label: "Esmeralda Saúde", cor: "#0f766e" },
  { id: "vinho", chave: "vinho", label: "Vinho Boutique", cor: "#7a1f3d" },
  { id: "grafite", chave: "grafite", label: "Grafite Editorial", cor: "#1f2937" },
];

/** Nomes de versões anteriores que ainda podem estar gravados. */
const ANTIGOS: Record<string, Paleta> = { verde: "verde", botanico: "verde", editorial: "grafite" };

export function paletaConhecida(valor?: string | null): Paleta | null {
  const v = String(valor || "").trim().toLowerCase();
  return PALETAS.find((p) => p.chave === v)?.id || ANTIGOS[v] || null;
}

export const paletaDe = (valor?: string | null): Paleta => paletaConhecida(valor) || "roxo";

/* ---- Cores próprias: gravadas em `palette` como "propria:#principal:#escura:#fundo" ---- */
export type CoresProprias = { cor: string; escura: string; suave: string };
const PROPRIA = /^propria:(#[0-9a-f]{6}):(#[0-9a-f]{6}):(#[0-9a-f]{6})$/;

export function coresProprias(valor?: string | null): CoresProprias | null {
  const m = String(valor || "").trim().toLowerCase().match(PROPRIA);
  return m ? { cor: m[1], escura: m[2], suave: m[3] } : null;
}
export const gravarCores = (c: CoresProprias) => `propria:${c.cor}:${c.escura}:${c.suave}`.toLowerCase();

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
export const misturar = (a: string, b: string, p: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * p));
const luz = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contraste = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** Puxa a cor para `alvo` aos poucos até dar para ler sobre `fundo`. */
export const ateLer = (c: string, fundo: string, alvo: string, minimo: number) => {
  let r = c;
  for (let p = 0.04; contraste(r, fundo) < minimo && p <= 1; p += 0.04) r = misturar(c, alvo, p);
  return r;
};
const BRANCO = "#ffffff";
const PRETO = "#000000";

/** As cores escolhidas, ajustadas só o necessário para o texto continuar legível. */
export function coresLegiveis(c: CoresProprias): CoresProprias {
  const suave = ateLer(c.suave, PRETO, BRANCO, 17);
  return { suave, escura: ateLer(c.escura, BRANCO, PRETO, 9), cor: ateLer(ateLer(c.cor, BRANCO, PRETO, 4.5), suave, PRETO, 4.5) };
}
/** Escura e fundo que combinam com a cor principal. */
export const combinar = (cor: string): CoresProprias => coresLegiveis({ cor, escura: misturar(cor, PRETO, 0.55), suave: misturar(cor, BRANCO, 0.93) });

/** O que vai no elemento .cl: a paleta pronta ou as cores próprias da clínica. */
export function visualDaPaleta(valor?: string | null): { "data-palette": string; style?: CSSProperties } {
  const p = coresProprias(valor);
  if (!p) return { "data-palette": paletaDe(valor) };
  const c = coresLegiveis(p);
  const tinta = misturar(c.escura, PRETO, 0.45);
  const alfa = (a: number) => `rgba(${rgb(tinta).join(", ")}, ${a})`;
  return {
    "data-palette": "propria",
    style: {
      "--cl-cor": c.cor, "--cl-escura": c.escura, "--cl-suave": c.suave, "--cl-tinta": tinta, "--cl-tinta-2": alfa(0.78), "--cl-tinta-3": alfa(0.66),
      "--cl-brilho": ateLer(misturar(c.cor, BRANCO, 0.6), c.escura, BRANCO, 7), "--cl-borda": alfa(0.12),
    } as CSSProperties,
  };
}
