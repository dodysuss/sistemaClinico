/** Orçamento e documentos de texto (termo, contrato do modelo) em folha A4, para imprimir ou salvar em PDF. */
import type { PublicProposalResponse } from "./api";
import { formatCurrency, formatDateBr } from "./api";
import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";
import { caixinha, comCaixasLilas, CSS_LILAS, montarFolha, paragrafos, quadro, textoEmPartes, type AparenciaDocs } from "./aparencia";

type P = PublicProposalResponse["proposal"];
export interface OrcamentoDoc {
  proposal: Omit<P, "id" | "token" | "status" | "viewedAt" | "acceptedAt">;
  clinic: { name: string; address?: string; city?: string; state?: string; phone?: string; email?: string; logoUrl?: string };
  patient: { name: string };
  professional: { name: string; registry?: string } | null;
}

export function buildOrcamentoHtml(d: OrcamentoDoc, aparencia?: AparenciaDocs): string {
  const o = d.proposal;
  const m = (c: number) => e(formatCurrency(c));
  const linhas = o.items.map((i) => {
    const qtd = Math.max(1, Number(i.qty) || 1);
    const total = Number(i.total_cents ?? i.totalCents ?? 0) || Number(i.unit_cents ?? i.unitCents ?? 0) * qtd;
    return `<tr><td>${e(i.name)}${i.description ? `<br><small>${e(i.description)}</small>` : ""}</td><td class="r">${qtd}</td><td class="r">${total ? m(total) : "Incluso"}</td></tr>`;
  }).join("");
  const quem = d.professional ? [d.professional.name, d.professional.registry].filter(Boolean).join(" · ") : "";
  return montarFolha({
    arquivo: `Orçamento ${d.patient.name}`,
    titulo: o.title,
    sub: "Orçamento",
    ref: o.sentAt ? [`Emitido em ${formatDateBr(o.sentAt)}`] : [],
    clinica: { ...d.clinic, address: [d.clinic.address, d.clinic.city && `${d.clinic.city}${d.clinic.state ? `/${d.clinic.state}` : ""}`].filter(Boolean).join(", ") },
    aparencia,
    corpo: `<div class="caixas lado">${caixinha("Paciente", d.patient.name)}${caixinha("Profissional", quem)}${caixinha("Válido até", o.validUntil ? formatDateBr(o.validUntil) : "")}</div>
      ${quadro("Sobre o tratamento", o.summary ? paragrafos(o.summary) : "", "inteiro")}
      ${quadro("Procedimentos", `<table><thead><tr><th>Serviço</th><th class="r">Qtd.</th><th class="r">Valor</th></tr></thead><tbody>${linhas}</tbody></table>`)}
      ${quadro("Pagamento", `<table class="soma"><tbody>${o.discountCents > 0 ? `<tr><td>Soma dos itens</td><td class="r">${m(o.totalCents)}</td></tr><tr><td>Desconto</td><td class="r">- ${m(o.discountCents)}</td></tr>` : ""}${o.depositCents > 0 ? `<tr><td>Entrada, abatida do total</td><td class="r">${m(o.depositCents)}</td></tr>` : ""}${o.installmentsLabel ? `<tr><td>Condições</td><td class="r condicoes">${e(o.installmentsLabel)}</td></tr>` : ""}<tr class="total"><td>Total</td><td class="r">${m(o.finalCents)}</td></tr></tbody></table>`, "inteiro")}
      ${quadro("Acompanhamento", o.guaranteeText ? `<p>${e(o.guaranteeText)}</p>` : "", "inteiro")}`,
    css: ".soma .total td { font-size: 1.25em; font-weight: 700; color: var(--doc-texto); } .soma .condicoes { white-space: normal; }",
  });
}
export const imprimirOrcamento = (d: OrcamentoDoc) => openHtmlPrintWindow(buildOrcamentoHtml(d));

/** `contrato`: caixas sempre lilás, como no contrato. */
type TextoDoc = { titulo: string; texto: string; paciente?: string; contrato?: boolean };
/** Termo, contrato do modelo ou contrato em texto: linhas em maiúsculas e cláusulas viram títulos. */
export function buildTextoHtml(d: TextoDoc, aparencia?: AparenciaDocs): string {
  return montarFolha({ titulo: d.titulo, sub: d.paciente, corpo: textoEmPartes(d.texto, d.titulo), ...(d.contrato ? { aparencia: comCaixasLilas(aparencia), css: CSS_LILAS } : { aparencia }) });
}
export const imprimirTexto = (d: TextoDoc) => openHtmlPrintWindow(buildTextoHtml(d));
