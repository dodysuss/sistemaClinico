import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";
import { montarFolha } from "./aparencia";
import { formatCurrency, type RepasseDetalhe } from "./api";
import { diaBr } from "./estetica";
import { nomeDaForma } from "./pagamento";

/** Comprovante do repasse em A4, com a conta de cada recebimento e lugar para assinar. Devolve false se o navegador bloquear a janela. */
export function imprimirRepasse(r: RepasseDetalhe, clinica: string): boolean {
  const m = (c: number) => e(formatCurrency(c));
  const linhas = r.itens.map((i) => `<tr><td>${diaBr(i.dia)}</td><td>${e(i.texto)}</td><td class="n">${m(i.bruto)}</td><td class="n">${m(i.taxa)}</td><td class="n">${m(i.custo)}</td><td class="n">${String(i.pct).replace(".", ",")}%</td><td class="n">${m(i.repasse)}</td></tr>`).join("");
  const pago = r.lancado ? `Pago em ${diaBr(new Date(r.em).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }))} por ${e(nomeDaForma(r.method))}.` : "";
  return openHtmlPrintWindow(montarFolha({
    arquivo: `Repasse ${r.name}`,
    titulo: "Comprovante de repasse",
    sub: `${r.name} · recebimentos de ${diaBr(r.de)} a ${diaBr(r.ate)}`,
    clinica: { name: clinica },
    densa: true,
    corpo: `<table><thead><tr><th>Dia</th><th>Recebimento</th><th class="n">Recebido</th><th class="n">Taxa</th><th class="n">Custo</th><th class="n">Comissão</th><th class="n">Repasse</th></tr></thead><tbody>${linhas}</tbody>
  <tfoot><tr><td></td><td>Total</td><td class="n">${m(r.bruto)}</td><td class="n">${m(r.taxa)}</td><td class="n">${m(r.custo)}</td><td></td><td class="n">${m(r.repasse)}</td></tr></tfoot></table>
      <p>Valor do repasse: <strong>${m(r.repasse)}</strong>. ${pago}</p><div class="assinaturas"><div>${e(r.name)}</div></div>`,
    rodape: "Contém dados de pacientes: guarde com cuidado.",
  }));
}
