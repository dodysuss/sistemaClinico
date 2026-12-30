/** Fichas (anamnese, avaliação, evolução) e plano de tratamento do paciente em folha A4. */
import type { Anamnese, PlanoVendido } from "./api";
import { formatCurrency } from "./api";
import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";
import { caixinha, montarFolha, quadro, type AparenciaDocs } from "./aparencia";
import { FICHA_LABEL, dataHora, diaBr, respostaTexto } from "./estetica";
import { nomeDaForma } from "./pagamento";

export function buildFichaHtml(a: Anamnese, paciente: string, aparencia?: AparenciaDocs): string {
  // Cada título da ficha abre uma caixa.
  const partes: Array<{ titulo: string; campos: string }> = [{ titulo: "Respostas", campos: "" }];
  for (const f of a.fields) {
    if (f.type === "titulo") { partes.push({ titulo: f.label, campos: "" }); continue; }
    const r = respostaTexto(f, a.answers[f.id]) || "Não respondido";
    partes[partes.length - 1].campos += `<div${r.length > 60 || f.label.length > 60 ? ' class="larga"' : ""}><dt>${e(f.label)}</dt><dd>${e(r)}</dd></div>`;
  }
  return montarFolha({
    arquivo: `${a.name} · ${paciente}`,
    titulo: a.name,
    sub: FICHA_LABEL[a.kind],
    aparencia,
    rodape: "Contém dados de saúde do paciente: guarde com cuidado.",
    corpo: `<div class="caixas lado">${caixinha("Paciente", paciente)}${caixinha("Preenchida em", dataHora(a.createdAt))}${caixinha(a.peloPaciente ? "Respondida por" : "Preenchida por", a.createdBy)}</div>
      ${quadro("Alertas", a.alerts.length ? `<ul class="alertas">${a.alerts.map((t) => `<li>${e(t)}</li>`).join("")}</ul>` : "", "inteiro")}
      ${partes.map((p) => quadro(p.titulo, p.campos && `<dl class="respostas">${p.campos}</dl>`)).join("")}`,
    css: ".alertas { margin: 0; padding-left: 18px; font-weight: 600; }",
  });
}
export const imprimirFicha = (a: Anamnese, paciente: string) => openHtmlPrintWindow(buildFichaHtml(a, paciente));

export function buildPlanoHtml(v: PlanoVendido, comValores: boolean, aparencia?: AparenciaDocs): string {
  const m = (c: number) => e(formatCurrency(c));
  const usadas = v.sessions.filter((s) => s.valid);
  const parcelas = v.installments.filter((t) => t.status !== "cancelled");
  return montarFolha({
    arquivo: `Plano ${v.name} · ${v.patientName}`,
    titulo: v.name,
    sub: "Plano de tratamento",
    aparencia,
    corpo: `<div class="caixas lado">${caixinha("Paciente", v.patientName)}${caixinha("Início", diaBr(v.startsOn))}${caixinha("Validade", v.expiresOn ? diaBr(v.expiresOn) : "Sem prazo")}</div>
      ${quadro("Procedimentos", `<table><thead><tr><th>Procedimento</th><th class="r">Sessões</th><th class="r">Feitas</th><th class="r">Restantes</th></tr></thead><tbody>${v.items.map((i) => `<tr><td>${e(i.name)}</td><td class="r">${i.sessions}</td><td class="r">${i.usadas}</td><td class="r">${i.restantes}</td></tr>`).join("")}</tbody></table>`)}
      ${quadro("Sessões feitas", usadas.length ? `<table><thead><tr><th>Data</th><th>Procedimento</th></tr></thead><tbody>${usadas.map((s) => `<tr><td>${diaBr(s.usedOn)}</td><td>${e(v.items.find((i) => i.id === s.itemId)?.name || "")}</td></tr>`).join("")}</tbody></table>` : "")}
      ${comValores ? quadro("Pagamento", `<table class="soma"><tbody>${v.discountCents > 0 ? `<tr><td>Desconto</td><td class="r">- ${m(v.discountCents)}</td></tr>` : ""}${v.naVenda ? "" : parcelas.map((t) => `<tr><td>${t.status === "paid" ? `Pago em ${diaBr(t.paidAt)} · ${e(nomeDaForma(t.method))}` : `Vence em ${diaBr(t.dueDate)}`}</td><td class="r">${m(t.amountCents)}</td></tr>`).join("")}<tr class="total"><td>Total</td><td class="r">${m(v.finalCents)}</td></tr></tbody></table>`) : ""}`,
    css: ".soma .total td { font-size: 1.25em; font-weight: 700; color: var(--doc-texto); }",
  });
}
export const imprimirPlano = (v: PlanoVendido, comValores: boolean) => openHtmlPrintWindow(buildPlanoHtml(v, comValores));
