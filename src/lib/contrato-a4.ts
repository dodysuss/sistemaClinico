/**
 * Contrato A4 no modelo do ZapFlow OS: "Contrato de Prestação de Serviços",
 * tema Jurídico Clássico (papel marfim, serifada), com faixa de título, quadro das partes,
 * cláusulas numeradas e assinatura dupla. Aqui com as cláusulas de clínica.
 */
import type { Clausula, ContractDetail } from "./api";
import { escapeHtml, openHtmlPrintWindow } from "./a4-print";
import { riscosDe } from "./riscos-procedimentos";

type ClinicInfo = { name: string; address?: string; city?: string; state?: string; phone?: string; email?: string; cnpj?: string; razaoSocial?: string; responsavel?: string; responsavelRegistro?: string } | null;

const THEME = {
  font: "Georgia, 'Times New Roman', serif",
  pageBg: "#fcfbf8",
  text: "#1c1917",
  accent: "#334155",
  headerBg: "#f4f1ea",
  headerBorder: "#1c1917",
  cardBg: "#f7f5ef",
  cardBorder: "#d6d3cd",
};

const money = (cents: number) => (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBr = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
const e = escapeHtml;

const METHOD_LABEL: Record<string, string> = {
  pix: "Pix",
  cartao_credito: "cartão de crédito",
  cartao_debito: "cartão de débito",
  boleto: "boleto",
  dinheiro: "dinheiro",
  transferencia: "transferência bancária",
};

const CLIENT_LABEL: Record<string, string> = { convenio: "Convênio", empresa: "Empresa" };

function itemsTable(c: ContractDetail): string {
  const isPatient = c.kind === "paciente";
  const rows = c.items
    .map(
      (i) => `<tr>
        <td>${e(i.name)}</td>
        ${isPatient ? `<td class="r">${i.qty}</td>` : ""}
        <td class="r">${money(i.unitCents)}</td>
        ${isPatient ? `<td class="r">${money(i.totalCents ?? i.unitCents * i.qty)}</td>` : ""}
      </tr>`,
    )
    .join("");
  return `<table class="items">
    <thead><tr><th>Serviço</th>${isPatient ? `<th class="r">${c.origem === "venda" ? "Qtd." : "Sessões"}</th>` : ""}<th class="r">${isPatient ? "Valor unitário" : "Valor por atendimento"}</th>${isPatient ? '<th class="r">Subtotal</th>' : ""}</tr></thead>
    <tbody>${rows || `<tr><td colspan="4" class="mini">Sem itens.</td></tr>`}</tbody>
  </table>`;
}

function scheduleTable(c: ContractDetail): string {
  if (!c.schedule?.length) return "";
  // Contrato de uma venda: cada linha diz como foi pago ou quando vence.
  if (c.origem)
    return `<table class="items">
    <thead><tr><th>Pagamento</th><th class="r">Data</th><th class="r">Valor</th></tr></thead>
    <tbody>${c.schedule.map((t) => `<tr><td>${e(t.status === "paid" ? `Pago: ${t.description}` : t.description)}</td><td class="r">${dateBr(t.dueDate)}</td><td class="r">${money(t.amountCents)}</td></tr>`).join("")}</tbody>
  </table>`;
  return `<table class="items">
    <thead><tr><th>Parcela</th><th class="r">Vencimento</th><th class="r">Valor</th></tr></thead>
    <tbody>${c.schedule
      .map((t, i) => `<tr><td>${i + 1}ª</td><td class="r">${dateBr(t.dueDate)}</td><td class="r">${money(t.amountCents)}</td></tr>`)
      .join("")}</tbody>
  </table>`;
}

/** Troca o que está entre {{ }} pelos dados do contrato. Os quadros continuam marcados: viram tabela só no papel. */
export function preencher(texto: string, c: ContractDetail, clinic: string): string {
  const n = c.installments;
  const parcela = n > 1 ? `em ${n} parcelas mensais, a primeira com vencimento em ${dateBr(c.firstDueDate)}` : `em parcela única com vencimento em ${dateBr(c.firstDueDate)}`;
  const sessoes = c.kind === "convenio" || c.origem === "venda" ? 0 : c.items.reduce((s, i) => s + i.qty, 0);
  const valores: Record<string, string> = {
    contrato: c.title,
    paciente: c.patient?.name || c.patientName || c.clientName,
    clinica: clinic,
    total: money(c.totalCents),
    sessoes: sessoes ? `, totalizando ${sessoes} sessão(ões)` : "",
    pagamento: c.origem ? (c.schedule?.length ? ", conforme o quadro abaixo" : "") : `, por ${METHOD_LABEL[c.method] || c.method}, ${parcela}`,
    vigencia: `de ${dateBr(c.startsOn)} ${c.endsOn ? `até ${dateBr(c.endsOn)}` : c.kind === "convenio" ? "por prazo indeterminado" : "até a realização de todas as sessões contratadas"}`,
    teto: c.monthlyCapCents ? `, limitado ao teto mensal de ${money(c.monthlyCapCents)}` : "",
    tipo: (CLIENT_LABEL[c.clientType] || "Contratante").toLowerCase(),
    dia: String(c.billingDay),
    riscos: riscosDe(c.items.map((i) => i.name)),
  };
  return texto.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => valores[k.toLowerCase()] ?? m);
}

/** As cláusulas com as condições extras (o campo de observações do contrato) no fim, prontas para ler ou editar. */
export function clausulasProntas(c: ContractDetail, clinic: string): Clausula[] {
  const l = c.clausulas.map((x) => ({ titulo: preencher(x.titulo, c, clinic), texto: preencher(x.texto, c, clinic) }));
  return c.terms.trim() ? [...l, { titulo: "Disposições Adicionais", texto: c.terms.trim() }] : l;
}

function clausulasHtml(c: ContractDetail, clinic: string): string {
  const paragrafo = (t: string) => (t.trim() ? `<p>${t.trim().split("\n").map(e).join("<br/>").replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")}</p>` : "");
  return clausulasProntas(c, clinic)
    .map((x, n) => {
      const corpo = x.texto
        .split(/(\{\{\s*(?:servicos|pagamentos)\s*\}\})/i)
        .map((t) => (/^\{\{\s*servicos/i.test(t) ? itemsTable(c) : /^\{\{\s*pagamentos/i.test(t) ? scheduleTable(c) : t.split(/\n\s*\n/).map(paragrafo).join("")))
        .join("");
      return `<h3>Cláusula ${n + 1}ª — ${e(x.titulo)}</h3>${corpo}`;
    })
    .join("");
}

export function buildContractHtml(c: ContractDetail, clinic: ClinicInfo): string {
  const clinicName = clinic?.name || "Clínica";
  const clinicAddr = [clinic?.address, clinic?.city && `${clinic.city}${clinic.state ? `/${clinic.state}` : ""}`].filter(Boolean).join(", ");
  const isPatient = c.kind === "paciente";
  const contratante = isPatient ? c.patient?.name || c.patientName || "Paciente" : c.clientName;
  const valor = isPatient ? money(c.totalCents) : c.monthlyCapCents ? `Teto ${money(c.monthlyCapCents)}/mês` : "Conforme tabela";
  const emitido = new Date().toLocaleDateString("pt-BR");

  const contratanteTxt = isPatient
    ? `<strong>CONTRATANTE:</strong> ${e(contratante)}${c.patient?.cpf ? `, inscrito(a) no CPF sob o nº ${e(c.patient.cpf)}` : ""}${/^\d{4}-\d{2}-\d{2}/.test(c.patient?.birthDate || "") ? `, nascido(a) em ${dateBr(c.patient?.birthDate)}` : ""}${c.patient?.address ? `, com endereço em ${e(c.patient.address)}` : ""}${c.patient?.phone ? `, telefone ${e(c.patient.phone)}` : ""}${c.patient?.email ? `, e-mail ${e(c.patient.email)}` : ""}.`
    : `<strong>CONTRATANTE:</strong> ${e(contratante)} (${e(CLIENT_LABEL[c.clientType] || "")})${c.clientDoc ? `, inscrito(a) no CNPJ/CPF sob o nº ${e(c.clientDoc)}` : ""}${c.clientContact ? `, neste ato representado(a) por ${e(c.clientContact)}` : ""}${c.clientEmail ? `, e-mail ${e(c.clientEmail)}` : ""}${c.clientPhone ? `, telefone ${e(c.clientPhone)}` : ""}.`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${e(`Contrato ${c.number} · ${contratante}`)}</title>
  <style>
    @page { size: A4; margin: 22mm 22mm 24mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #e2e8f0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet {
      width: 210mm; min-height: 297mm; margin: 24px auto; padding: 26mm 22mm 28mm;
      background: ${THEME.pageBg}; color: ${THEME.text}; font-family: ${THEME.font};
      font-size: 10.5pt; line-height: 1.52; box-shadow: 0 8px 32px rgba(15, 23, 42, 0.16); position: relative;
    }
    .head { position: absolute; top: 10mm; left: 22mm; right: 22mm; display: flex; justify-content: space-between; align-items: center;
      border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; font-size: 8.5pt; color: #475569; }
    .head strong { color: ${THEME.text}; }
    .foot { position: absolute; bottom: 10mm; left: 22mm; right: 22mm; display: flex; justify-content: space-between;
      border-top: 1px solid #cbd5e1; padding-top: 6px; font-size: 8pt; color: #64748b; }
    .a4-banner { background: ${THEME.headerBg}; color: ${THEME.text}; border-bottom: 3px solid ${THEME.headerBorder}; padding: 18px 22px; border-radius: 10px; margin-bottom: 18px; }
    .a4-banner-sub { opacity: 0.78; font-size: 8.5pt; letter-spacing: 0.08em; text-transform: uppercase; }
    .a4-banner-title { font-size: 16pt; font-weight: 800; margin: 4px 0 0; letter-spacing: -0.02em; }
    .a4-meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 0 0 18px; }
    .a4-meta-card { background: ${THEME.cardBg}; border: 1px solid ${THEME.cardBorder}; border-radius: 8px; padding: 10px 12px; }
    .a4-meta-card span { display: block; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.65; font-weight: 700; }
    .a4-meta-card strong { display: block; font-size: 10.5pt; margin-top: 3px; }
    .a4-callout { background: ${THEME.cardBg}; border: 1px solid ${THEME.cardBorder}; border-left: 3px solid ${THEME.accent}; border-radius: 0 8px 8px 0; padding: 12px 14px; margin: 12px 0; }
    .a4-callout p { margin: 0 0 6px; }
    .a4-callout p:last-child { margin: 0; }
    h3 { font-size: 11pt; font-weight: 800; border-left: 3px solid ${THEME.accent}; padding-left: 10px; margin: 16px 0 8px; text-transform: uppercase; letter-spacing: 0.04em; page-break-after: avoid; }
    p { margin: 0 0 10px; text-align: justify; }
    table.items { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 9.5pt; page-break-inside: avoid; }
    table.items th { text-align: left; background: ${THEME.headerBg}; padding: 6px 8px; border-bottom: 1px solid ${THEME.cardBorder}; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.04em; }
    table.items td { padding: 6px 8px; border-bottom: 1px solid ${THEME.cardBorder}; }
    .r { text-align: right; }
    .mini { font-size: 8pt; color: #64748b; }
    .sign { margin-top: 34px; display: grid; grid-template-columns: 1fr 1fr; gap: 32px; page-break-inside: avoid; }
    .sign div { text-align: center; }
    .sign strong { display: block; border-top: 1px solid #334155; padding-top: 6px; font-size: 9.5pt; }
    .sign span { font-size: 8.5pt; color: #64748b; }
    .place { margin-top: 22px; text-align: right; }
    @media print {
      html, body { background: ${THEME.pageBg}; }
      .sheet { margin: 0; box-shadow: none; width: auto; min-height: 0; padding: 0; }
      .head, .foot { display: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head"><strong>${e(clinicName)}</strong><span>INSTRUMENTO PARTICULAR DE CONTRATO · ${e(c.number)}</span></div>
    <div class="a4-banner">
      <div class="a4-banner-sub">${isPatient ? "Contrato de prestação de serviços e termo de consentimento" : "Instrumento particular de prestação de serviços de saúde"}</div>
      <div class="a4-banner-title">${e(c.title)}</div>
    </div>
    <div class="a4-meta-grid">
      <div class="a4-meta-card"><span>Contratante</span><strong>${e(contratante)}</strong></div>
      <div class="a4-meta-card"><span>Contratada</span><strong>${e(clinicName)}</strong></div>
      <div class="a4-meta-card"><span>${isPatient ? "Valor acordado" : "Valor"}</span><strong>${e(valor)}</strong></div>
    </div>
    <div class="a4-callout">
      <p><strong>CONTRATADA:</strong> ${e(clinic?.razaoSocial || clinicName)}${clinic?.razaoSocial && clinic.razaoSocial !== clinicName ? ` (${e(clinicName)})` : ""}${clinic?.cnpj ? `, CNPJ nº ${e(clinic.cnpj)}` : ""}${clinicAddr ? `, com sede em ${e(clinicAddr)}` : ""}${clinic?.phone ? `, telefone ${e(clinic.phone)}` : ""}${clinic?.email ? `, e-mail ${e(clinic.email)}` : ""}${clinic?.responsavel ? `, responsável técnico(a) ${e(clinic.responsavel)}${clinic.responsavelRegistro ? `, ${e(clinic.responsavelRegistro)}` : ""}` : ""}.</p>
      <p>${contratanteTxt}</p>
    </div>
    <p>As partes acima qualificadas têm, entre si, justo e contratado o presente instrumento, que se regerá pelas cláusulas a seguir.</p>
    ${clausulasHtml(c, clinicName)}
    <p class="place">${e(clinic?.city || "")}${clinic?.city ? ", " : ""}____ de ________________ de ______.</p>
    <div class="sign">
      <div><strong>${e(clinicName)}</strong><span>CONTRATADA</span></div>
      <div><strong>${e(contratante)}</strong><span>CONTRATANTE · Data: ____/____/______</span></div>
    </div>
    ${isPatient ? `<div class="sign">
      <div><strong>Responsável legal, se houver</strong><span>Nome e CPF: ______________________________</span></div>
      <div><strong>Profissional que explicou o procedimento</strong><span>Nome e registro: _________________________</span></div>
    </div>` : ""}
    <div class="sign">
      <div><strong>Testemunha 1</strong><span>Nome e CPF: ______________________________</span></div>
      <div><strong>Testemunha 2</strong><span>Nome e CPF: ______________________________</span></div>
    </div>
    <div class="foot"><span>${e(clinicName)} · Contrato de Prestação de Serviços</span><span>Ref.: ${e(c.number)} · Emitido em ${emitido}</span></div>
  </div>
</body>
</html>`;
}

export function openContract(c: ContractDetail, clinic: ClinicInfo): boolean {
  return openHtmlPrintWindow(buildContractHtml(c, clinic));
}

/** O mesmo contrato em texto corrido, para o paciente ler e assinar pelo celular. */
export function textoDoContrato(c: ContractDetail, clinic: ClinicInfo): string {
  const doc = new DOMParser().parseFromString(buildContractHtml(c, clinic), "text/html");
  // A assinatura e a data do papel dão lugar à assinatura pelo celular.
  doc.querySelectorAll(".head, .foot, .sign, .place, .a4-meta-grid").forEach((el) => el.remove());
  // O destaque vai marcado com ** e a página de assinatura mostra em negrito.
  doc.querySelectorAll("p strong").forEach((el) => { el.textContent = `**${el.textContent}**`; });
  doc.querySelectorAll("p br").forEach((el) => el.replaceWith("\n"));
  const limpo = (el: Element) => (el.textContent || "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  const blocos: string[] = [];
  doc.querySelectorAll(".a4-banner-title, h3, p, table").forEach((el) => {
    if (el.tagName !== "TABLE") return void blocos.push(el.tagName === "H3" ? limpo(el).toUpperCase() : limpo(el));
    const titulos = [...el.querySelectorAll("th")].map(limpo);
    blocos.push([...el.querySelectorAll("tbody tr")].map((tr) => `- ${[...tr.children].map((td, n) => (n && titulos[n] ? `${titulos[n]}: ${limpo(td)}` : limpo(td))).join(" · ")}`).join("\n"));
  });
  return blocos.filter(Boolean).join("\n\n");
}
