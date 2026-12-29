import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";

/** Uma tabela pronta para virar planilha ou folha impressa. `n` marca as colunas de número. */
export interface Tabela {
  titulo?: string;
  colunas: string[];
  linhas: Array<Array<string | number>>;
  n?: number[];
  total?: Array<string | number>;
}

export const reaisCsv = (c: number) => (c / 100).toFixed(2).replace(".", ",");

function celula(v: string | number) {
  let t = String(v);
  // Texto que começa com = + - @ viraria fórmula ao abrir no Excel; número negativo continua número.
  if (/^[=+\-@\t]/.test(t) && !/^-?[\d.,]+$/.test(t)) t = `'${t}`;
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Planilha (CSV com ; para abrir direto no Excel em português). */
export function baixarPlanilha(nome: string, tabelas: Tabela[]) {
  const linhas = tabelas.flatMap((t, i) => [...(i ? [[]] : []), ...(t.titulo ? [[t.titulo]] : []), t.colunas, ...t.linhas, ...(t.total ? [t.total] : [])]);
  const url = URL.createObjectURL(new Blob(["\ufeff" + linhas.map((l) => l.map(celula).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nome}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Relatório em folha A4 (dá para salvar em PDF). Devolve false se o navegador bloquear a janela. */
export function imprimirTabelas(o: { titulo: string; sub: string; clinica: string; tabelas: Tabela[]; pacientes?: boolean }): boolean {
  const tabela = (t: Tabela) => {
    const td = (tag: string) => (v: string | number, i: number) => `<${tag}${t.n?.includes(i) ? ' class="n"' : ""}>${e(String(v))}</${tag}>`;
    return `${t.titulo ? `<h2>${e(t.titulo)}</h2>` : ""}<table><thead><tr>${t.colunas.map(td("th")).join("")}</tr></thead><tbody>${t.linhas.map((l) => `<tr>${l.map(td("td")).join("")}</tr>`).join("") || `<tr><td colspan="${t.colunas.length}">Nada neste período.</td></tr>`}</tbody>${t.total ? `<tfoot><tr>${t.total.map(td("td")).join("")}</tr></tfoot>` : ""}</table>`;
  };
  const deitada = o.tabelas.some((t) => t.colunas.length > 7);
  return openHtmlPrintWindow(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(o.titulo)}</title><style>
    @page { size: A4${deitada ? " landscape" : ""}; margin: 12mm; }
    body { margin: 16px; font: 11.5px/1.4 system-ui, sans-serif; color: #111; }
    h1 { margin: 0; font-size: 19px; } h2 { margin: 18px 0 6px; font-size: 14px; } p { margin: 3px 0; } header { margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tfoot { display: table-row-group; } tr { break-inside: avoid; }
    th, td { padding: 5px; border-bottom: 1px solid #ccc; text-align: left; vertical-align: top; } th { font-size: 10.5px; color: #555; }
    .n { text-align: right; white-space: nowrap; } tfoot td { font-weight: 700; border-bottom: 0; }
    footer { margin-top: 20px; color: #555; font-size: 10.5px; } @media print { body { margin: 0; } }
  </style></head><body><header><h1>${e(o.titulo)}</h1><p>${e(o.clinica)}</p><p>${e(o.sub)}</p></header>${o.tabelas.map(tabela).join("")}
  <footer>Emitido em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.${o.pacientes ? " Contém dados de pacientes: guarde com cuidado." : ""}</footer></body></html>`);
}
