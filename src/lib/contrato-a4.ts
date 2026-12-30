/**
 * Contrato de prestação de serviços em A4: partes, cláusulas numeradas, quadros de valores e assinaturas.
 * Cores, caixas e espaço vêm da aparência que a clínica escolheu (aparencia.ts).
 */
import type { Clausula, ContractDetail } from "./api";
import { escapeHtml, openHtmlPrintWindow } from "./a4-print";
import { montarFolha, aparenciaAtual, paragrafos, type AparenciaDocs } from "./aparencia";
import { riscosDe } from "./riscos-procedimentos";

type ClinicInfo = { name: string; address?: string; city?: string; state?: string; phone?: string; email?: string; logoUrl?: string; assinatura?: string; cnpj?: string; razaoSocial?: string; responsavel?: string; responsavelRegistro?: string } | null;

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
  return clausulasProntas(c, clinic)
    .map((x, n) => {
      const corpo = x.texto
        .split(/(\{\{\s*(?:servicos|pagamentos)\s*\}\})/i)
        .map((t) => (/^\{\{\s*servicos/i.test(t) ? itemsTable(c) : /^\{\{\s*pagamentos/i.test(t) ? scheduleTable(c) : paragrafos(t)))
        .join("");
      return `<h3>Cláusula ${n + 1}ª — ${e(x.titulo)}</h3>${corpo}`;
    })
    .join("");
}

/** Um termo por procedimento, antes das assinaturas: quem assina o contrato assina todos. */
function termosHtml(c: ContractDetail): string {
  if (!c.termos.length) return "";
  return `<h3 class="anexo">Termos de consentimento dos procedimentos</h3>
    <p>Os termos abaixo fazem parte deste contrato. Uma única assinatura vale para o contrato e para todos eles.</p>
    ${c.termos.map((t, n) => `<section class="termo"><h3>Termo ${n + 1} — ${e(t.titulo)}</h3>${paragrafos(t.texto)}</section>`).join("")}`;
}

export function buildContractHtml(c: ContractDetail, clinic: ClinicInfo, aparencia: AparenciaDocs = aparenciaAtual()): string {
  const clinicName = clinic?.name || "Clínica";
  const clinicAddr = [clinic?.address, clinic?.city && `${clinic.city}${clinic.state ? `/${clinic.state}` : ""}`].filter(Boolean).join(", ");
  const isPatient = c.kind === "paciente";
  const contratante = isPatient ? c.patient?.name || c.patientName || "Paciente" : c.clientName;
  const valor = isPatient ? money(c.totalCents) : c.monthlyCapCents ? `Teto ${money(c.monthlyCapCents)}/mês` : "Conforme tabela";
  const emitido = new Date().toLocaleDateString("pt-BR");

  const contratanteTxt = isPatient
    ? `<strong>CONTRATANTE:</strong> ${e(contratante)}${c.patient?.cpf ? `, inscrito(a) no CPF sob o nº ${e(c.patient.cpf)}` : ""}${/^\d{4}-\d{2}-\d{2}/.test(c.patient?.birthDate || "") ? `, nascido(a) em ${dateBr(c.patient?.birthDate)}` : ""}${c.patient?.address ? `, com endereço em ${e(c.patient.address)}` : ""}${c.patient?.phone ? `, telefone ${e(c.patient.phone)}` : ""}${c.patient?.email ? `, e-mail ${e(c.patient.email)}` : ""}.`
    : `<strong>CONTRATANTE:</strong> ${e(contratante)} (${e(CLIENT_LABEL[c.clientType] || "")})${c.clientDoc ? `, inscrito(a) no CNPJ/CPF sob o nº ${e(c.clientDoc)}` : ""}${c.clientContact ? `, neste ato representado(a) por ${e(c.clientContact)}` : ""}${c.clientEmail ? `, e-mail ${e(c.clientEmail)}` : ""}${c.clientPhone ? `, telefone ${e(c.clientPhone)}` : ""}.`;

  const caixa = (t: string, v: string) => `<div class="caixa"><span>${t}</span><strong>${e(v)}</strong></div>`;
  const assina = (nome: string, papel: string) => `<div><strong>${e(nome)}</strong><span>${papel}</span></div>`;
  const quemAssina = clinic?.responsavel && clinic.responsavel !== clinicName ? ` · ${e(clinic.responsavel)}` : "";
  const daClinica = clinic?.assinatura
    ? `<div class="assinada"><img src="${e(clinic.assinatura)}" alt="Assinatura da clínica"><strong>${e(clinicName)}</strong><span>CONTRATADA${quemAssina}</span></div>`
    : assina(clinicName, "CONTRATADA");
  const nomeCpf = "Nome e CPF: ____________________________";
  return montarFolha({
    arquivo: `Contrato ${c.number} · ${contratante}`,
    titulo: c.title,
    sub: isPatient ? "Contrato de prestação de serviços e termo de consentimento" : "Instrumento particular de prestação de serviços de saúde",
    ref: [`Contrato ${c.number}`, `Emitido em ${emitido}`],
    clinica: { name: clinicName, address: clinicAddr, phone: clinic?.phone, email: clinic?.email, logoUrl: clinic?.logoUrl },
    aparencia,
    css: `.place { margin: calc(var(--doc-vao) + 14px) 0 0; text-align: right; } table { break-inside: avoid; } .assinada { position: relative; } .assinada img { position: absolute; left: 50%; bottom: calc(100% - 10px); max-width: 90%; max-height: 66px; transform: translateX(-50%); } .anexo { font-size: 1.35em; break-before: page; }`,
    corpo: `${aparencia.resumo ? `<div class="caixas lado resumo">${caixa("Contratante", contratante)}${caixa("Contratada", clinicName)}${caixa(isPatient ? "Valor acordado" : "Valor", valor)}</div>` : ""}
    <div class="caixas">
      <div class="caixa"><p><strong>CONTRATADA:</strong> ${e(clinic?.razaoSocial || clinicName)}${clinic?.razaoSocial && clinic.razaoSocial !== clinicName ? ` (${e(clinicName)})` : ""}${clinic?.cnpj ? `, CNPJ nº ${e(clinic.cnpj)}` : ""}${clinicAddr ? `, com sede em ${e(clinicAddr)}` : ""}${clinic?.phone ? `, telefone ${e(clinic.phone)}` : ""}${clinic?.email ? `, e-mail ${e(clinic.email)}` : ""}${clinic?.responsavel ? `, responsável técnico(a) ${e(clinic.responsavel)}${clinic.responsavelRegistro ? `, ${e(clinic.responsavelRegistro)}` : ""}` : ""}.</p></div>
      <div class="caixa"><p>${contratanteTxt}</p></div>
    </div>
    <p>As partes acima qualificadas têm, entre si, justo e contratado o presente instrumento, que se regerá pelas cláusulas a seguir.</p>
    ${clausulasHtml(c, clinicName)}
    ${termosHtml(c)}
    <p class="place">${e(clinic?.city || "")}${clinic?.city ? ", " : ""}____ de ________________ de ______.</p>
    <div class="assinaturas">
      ${daClinica}${assina(contratante, "CONTRATANTE · Data: ____/____/______")}
      ${isPatient ? assina("Responsável legal, se houver", nomeCpf) + assina("Profissional que explicou o procedimento", "Nome e registro: _______________________") : ""}
    </div>`,
  });
}

export function openContract(c: ContractDetail, clinic: ClinicInfo): boolean {
  return openHtmlPrintWindow(buildContractHtml(c, clinic));
}

/** O mesmo contrato em texto corrido, para o paciente ler e assinar pelo celular. */
export function textoDoContrato(c: ContractDetail, clinic: ClinicInfo): string {
  const doc = new DOMParser().parseFromString(buildContractHtml(c, clinic), "text/html");
  // A assinatura e a data do papel dão lugar à assinatura pelo celular.
  doc.querySelectorAll(".topo, .rodape, .assinaturas, .place, .resumo").forEach((el) => el.remove());
  // O destaque vai marcado com ** e a página de assinatura mostra em negrito.
  doc.querySelectorAll("p strong").forEach((el) => { el.textContent = `**${el.textContent}**`; });
  doc.querySelectorAll("p br").forEach((el) => el.replaceWith("\n"));
  const limpo = (el: Element) => (el.textContent || "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  const blocos: string[] = [];
  doc.querySelectorAll(".titulo h1, h3, p, table").forEach((el) => {
    if (el.tagName !== "TABLE") return void blocos.push(el.tagName === "H3" ? limpo(el).toUpperCase() : limpo(el));
    const titulos = [...el.querySelectorAll("th")].map(limpo);
    blocos.push([...el.querySelectorAll("tbody tr")].map((tr) => `- ${[...tr.children].map((td, n) => (n && titulos[n] ? `${titulos[n]}: ${limpo(td)}` : limpo(td))).join(" · ")}`).join("\n"));
  });
  if (clinic?.assinatura) blocos.push(`**Pela CONTRATADA:** assinado por ${clinic.responsavel || clinic.razaoSocial || clinic.name}, em ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`);
  return blocos.filter(Boolean).join("\n\n");
}
