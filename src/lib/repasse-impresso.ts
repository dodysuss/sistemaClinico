import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";
import { formatCurrency, type RepasseDetalhe } from "./api";
import { diaBr } from "./estetica";
import { nomeDaForma } from "./pagamento";

/** Comprovante do repasse em A4, com a conta de cada recebimento e lugar para assinar. Devolve false se o navegador bloquear a janela. */
export function imprimirRepasse(r: RepasseDetalhe, clinica: string): boolean {
  const m = (c: number) => e(formatCurrency(c));
  const linhas = r.itens.map((i) => `<tr><td>${diaBr(i.dia)}</td><td>${e(i.texto)}</td><td class="n">${m(i.bruto)}</td><td class="n">${m(i.taxa)}</td><td class="n">${m(i.custo)}</td><td class="n">${String(i.pct).replace(".", ",")}%</td><td class="n">${m(i.repasse)}</td></tr>`).join("");
  const pago = r.lancado ? `Pago em ${diaBr(new Date(r.em).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }))} por ${e(nomeDaForma(r.method))}.` : "";
  return openHtmlPrintWindow(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Repasse ${e(r.name)}</title><style>
    @page { size: A4; margin: 14mm; }
    body { margin: 16px; font: 12px/1.45 system-ui, sans-serif; color: #111; }
    h1 { margin: 0; font-size: 19px; } p { margin: 3px 0; } header { margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
    th, td { padding: 6px 5px; border-bottom: 1px solid #ccc; text-align: left; vertical-align: top; } th { font-size: 11px; color: #555; }
    .n { text-align: right; white-space: nowrap; } tfoot td { font-weight: 700; border-bottom: 0; }
    .total { margin: 18px 0 60px; font-size: 16px; } .ass { width: 300px; border-top: 1px solid #111; padding-top: 5px; text-align: center; }
    footer { margin-top: 24px; color: #555; font-size: 11px; } @media print { body { margin: 0; } }
  </style></head><body><header><h1>Comprovante de repasse</h1><p>${e(clinica)}</p><p><strong>${e(r.name)}</strong> · recebimentos de ${diaBr(r.de)} a ${diaBr(r.ate)}</p></header>
  <table><thead><tr><th>Dia</th><th>Recebimento</th><th class="n">Recebido</th><th class="n">Taxa</th><th class="n">Custo</th><th class="n">Comissão</th><th class="n">Repasse</th></tr></thead><tbody>${linhas}</tbody>
  <tfoot><tr><td></td><td>Total</td><td class="n">${m(r.bruto)}</td><td class="n">${m(r.taxa)}</td><td class="n">${m(r.custo)}</td><td></td><td class="n">${m(r.repasse)}</td></tr></tfoot></table>
  <p class="total">Valor do repasse: <strong>${m(r.repasse)}</strong>. ${pago}</p><div class="ass">${e(r.name)}</div>
  <footer>Contém dados de pacientes: guarde com cuidado.</footer></body></html>`);
}
