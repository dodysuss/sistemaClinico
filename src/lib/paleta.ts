/** Paletas do site e das páginas do paciente. As cores ficam em styles/tokens.css, em .cl[data-palette]. */
export type Paleta = "rose" | "azul" | "verde" | "vinho" | "grafite";

/** `chave` é o que fica gravado na clínica; `id` é o nome da paleta no CSS. */
export const PALETAS: Array<{ id: Paleta; chave: string; label: string; cor: string }> = [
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

export const paletaDe = (valor?: string | null): Paleta => paletaConhecida(valor) || "azul";
