/**
 * Contrato de prestação de serviços em A4: partes, cláusulas numeradas, quadros de valores e assinaturas.
 * Cores, caixas e espaço vêm da aparência que a clínica escolheu (aparencia.ts).
 */
import { parcelar } from "./parcelas";
import type { Clausula, ContractDetail } from "./api";
import { escapeHtml, openHtmlPrintWindow } from "./a4-print";
import { comCaixasLilas, CSS_LILAS, montarFolha, aparenciaAtual, paragrafos, type AparenciaDocs } from "./aparencia";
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

const cpfBr = (v?: string) => (v || "").replace(/\D/g, "").replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") || v || "";

/** Quantos dias o contrato vale, contando do início. */
export const diasDoContrato = (c: Pick<ContractDetail, "startsOn" | "endsOn">) => (c.endsOn ? Math.round((Date.parse(c.endsOn) - Date.parse(c.startsOn)) / 86_400_000) : 0);
/** CPF e nascimento do contratante, para aparecer junto do nome. */
export const dadosDoContratante = (c: ContractDetail) =>
  [c.patient?.cpf && `CPF ${cpfBr(c.patient.cpf)}`, /^\d{4}-\d{2}-\d{2}/.test(c.patient?.birthDate || "") && `Nascimento: ${dateBr(c.patient?.birthDate)}`].filter(Boolean) as string[];

const maisMeses = (dia: string, n: number) => {
  const [a, m, d] = dia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
};
type Parcela = Pick<ContractDetail["schedule"][number], "amountCents" | "dueDate">;
/** As parcelas do contrato. No rascunho elas ainda não existem no Financeiro: saem do que foi combinado. */
function parcelasDe(c: ContractDetail): Parcela[] {
  if (c.origem || c.schedule?.length) return c.schedule || [];
  const base = Math.floor(c.totalCents / c.installments);
  return Array.from({ length: c.installments }, (_, i) => ({ amountCents: i ? base : c.totalCents - base * (c.installments - 1), dueDate: maisMeses(c.firstDueDate || c.startsOn, i) }));
}
/** Na prévia que vai com o orçamento a assinatura ainda não aconteceu: o vencimento conta a partir dela. */
function quandoVence(c: ContractDetail, dia: string | null, n: number): string {
  if (!c.previa || !c.combinado || (c.combinado.primeira && (n > 0 || !c.combinado.entradaCents))) return dateBr(dia);
  const [a, m] = (dia || "").split("-").map(Number);
  const [a0, m0] = c.startsOn.split("-").map(Number);
  const meses = (a - a0) * 12 + m - m0;
  return meses < 1 ? "na assinatura" : `${meses} ${meses === 1 ? "mês" : "meses"} depois da assinatura`;
}
/** "12x de R$ 100,00": quando a divisão deixa centavos, eles ficam na primeira. */
const vezes = (n: number, l: Parcela[]) => {
  const [um, resto] = [l[0].amountCents, l[l.length - 1].amountCents];
  return Math.abs(um - resto) >= n ? `${n} parcelas` : um === resto ? `${n}x de ${money(resto)}` : `${n}x de ${money(resto)} (a primeira de ${money(um)})`;
};
/** Como o contratante paga, em uma linha: "12x de R$ 100,00, cartão de crédito". */
export function comoPaga(c: ContractDetail): string {
  const l = parcelasDe(c);
  if (!l.length) return "";
  if (!c.origem) return c.installments > 1 ? `${vezes(c.installments, l)}, ${METHOD_LABEL[c.method] || c.method}` : `À vista, ${METHOD_LABEL[c.method] || c.method}`;
  const [t] = c.schedule;
  const forma = METHOD_LABEL[c.combinado?.method || t.method] || "outra forma";
  if (c.combinado && t.status !== "paid") {
    const { parcelas: n, entradaCents } = c.combinado;
    const resto = entradaCents && l.length > 1 ? l.slice(1) : l;
    const depois = c.combinado.method === "cartao_credito" && n > 1 ? `${n}x de ${money(Math.round(resto[0].amountCents / n))}` : resto.length > 1 ? vezes(resto.length, resto) : `${resto === l ? "à vista, " : ""}${money(resto[0].amountCents)}`;
    return `${resto === l ? "" : `entrada de ${money(l[0].amountCents)} e mais `}${depois}, ${forma.toLowerCase()}`.replace(/^./, (x) => x.toUpperCase());
  }
  if (l.length > 1) return vezes(l.length, l);
  return t.parcelas > 1 ? `${t.parcelas}x de ${money(Math.round(t.amountCents / t.parcelas))}, ${forma}` : t.status === "paid" ? `À vista, ${forma}` : `A receber em ${dateBr(t.dueDate)}`;
}

const CLIENT_LABEL: Record<string, string> = { convenio: "Convênio", empresa: "Empresa" };

function itemsTable(c: ContractDetail): string {
  const isPatient = c.kind === "paciente";
  const prazo = isPatient && c.items.some((i) => i.validDays);
  // Parcelado: a parcela em destaque e o total do item pequeno embaixo.
  const totalDe = (i: ContractDetail["items"][number]) => i.totalCents ?? i.unitCents * i.qty;
  const soma = c.items.reduce((s, i) => s + totalDe(i), 0);
  const emParcelas = isPatient && Boolean(parcelar(soma, soma, c.totalCents, c.combinado));
  const valorDoItem = (i: ContractDetail["items"][number]) => {
    const p = parcelar(totalDe(i), soma, c.totalCents, c.combinado);
    return p ? `<strong>${p.destaque}</strong> <small>* ${p.total}</small>` : money(totalDe(i));
  };
  const rows = c.items
    .map(
      (i) => `<tr>
        <td>${e(i.name)}</td>
        ${isPatient ? `<td class="r">${i.qty}</td>` : ""}
        ${prazo ? `<td class="r">${i.validDays || diasDoContrato(c) || "—"}${i.validDays || diasDoContrato(c) ? " dias" : ""}</td>` : ""}
        ${emParcelas ? `<td class="r parcelado">${valorDoItem(i)}</td>` : `<td class="r">${money(i.unitCents)}</td>
        ${isPatient ? `<td class="r">${money(totalDe(i))}</td>` : ""}`}
      </tr>`,
    )
    .join("");
  return `<table class="items">
    <thead><tr><th>Serviço</th>${isPatient ? `<th class="r">${c.origem === "venda" ? "Qtd." : "Sessões"}</th>` : ""}${prazo ? '<th class="r">Validade</th>' : ""}${emParcelas ? '<th class="r">Valor</th>' : `<th class="r">${isPatient ? "Valor unitário" : "Valor por atendimento"}</th>${isPatient ? '<th class="r">Subtotal</th>' : ""}`}</tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="mini">Sem itens.</td></tr>`}</tbody>
  </table>`;
}

function scheduleTable(c: ContractDetail): string {
  const parcelas = parcelasDe(c);
  if (!parcelas.length || c.kind === "convenio") return "";
  // Contrato de uma venda: cada linha diz como foi pago ou quando vence.
  if (c.origem)
    return `<table class="items">
    <thead><tr><th>Pagamento</th><th class="r">Data</th><th class="r">Valor</th></tr></thead>
    <tbody>${c.schedule.map((t, n) => `<tr><td>${e(t.status === "paid" ? `Pago: ${t.description}` : t.description)}${t.parcelas > 1 ? ` de ${money(Math.round(t.amountCents / t.parcelas))}` : ""}</td><td class="r">${e(quandoVence(c, t.dueDate, n))}</td><td class="r">${money(t.amountCents)}</td></tr>`).join("")}</tbody>
  </table>`;
  return `<table class="items">
    <thead><tr><th>Parcela</th><th class="r">Vencimento</th><th class="r">Valor</th></tr></thead>
    <tbody>${parcelas
      .map((t, i) => `<tr><td>${i + 1}ª de ${parcelas.length}</td><td class="r">${dateBr(t.dueDate)}</td><td class="r">${money(t.amountCents)}</td></tr>`)
      .join("")}</tbody>
  </table>`;
}

/** Troca o que está entre {{ }} pelos dados do contrato. Os quadros continuam marcados: viram tabela só no papel. */
export function preencher(texto: string, c: ContractDetail, clinic: string): string {
  const n = c.installments;
  const lista = c.kind === "paciente" ? parcelasDe(c) : [];
  const parcela = n > 1 && lista.length > 1 ? `em ${vezes(n, lista).replace("x de", " parcelas mensais de")}, a primeira com vencimento em ${dateBr(c.firstDueDate)}` : `em parcela única com vencimento em ${dateBr(c.firstDueDate)}`;
  const dias = diasDoContrato(c);
  const prazos = c.items.filter((i) => i.validDays && i.validDays !== dias).map((i) => `${i.name}, ${i.validDays} dias`);
  const sessoes = c.kind === "convenio" || c.origem === "venda" ? 0 : c.items.reduce((s, i) => s + i.qty, 0);
  const valores: Record<string, string> = {
    contrato: c.descricao || c.title,
    paciente: c.patient?.name || c.patientName || c.clientName,
    clinica: clinic,
    total: money(c.totalCents),
    sessoes: sessoes ? `, totalizando ${sessoes} sessão(ões)` : "",
    pagamento: c.origem ? (lista.length ? `, ${comoPaga(c).replace(/^[AÀE]/, (x) => x.toLowerCase())}, conforme o quadro abaixo` : "") : `, por ${METHOD_LABEL[c.method] || c.method}, ${parcela}`,
    vigencia: c.kind === "convenio"
      ? `de ${dateBr(c.startsOn)} ${c.endsOn ? `até ${dateBr(c.endsOn)}` : "por prazo indeterminado"}`
      : c.endsOn
        ? `a partir ${c.previa ? "do dia da assinatura" : `de ${dateBr(c.startsOn)}`} e é válido por ${dias} dias${c.previa ? "" : `, até ${dateBr(c.endsOn)}`}${prazos.length ? `. Estes procedimentos têm prazo próprio, contado da mesma data: ${prazos.join("; ")}` : ""}`
        : `de ${dateBr(c.startsOn)} até a realização de todas as sessões contratadas`,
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

  const contratanteTxt = isPatient
    ? `<strong>CONTRATANTE:</strong> ${e(contratante)}${c.patient?.cpf ? `, inscrito(a) no CPF sob o nº ${e(c.patient.cpf)}` : ""}${/^\d{4}-\d{2}-\d{2}/.test(c.patient?.birthDate || "") ? `, nascido(a) em ${dateBr(c.patient?.birthDate)}` : ""}${c.patient?.address ? `, com endereço em ${e(c.patient.address)}` : ""}${c.patient?.phone ? `, telefone ${e(c.patient.phone)}` : ""}${c.patient?.email ? `, e-mail ${e(c.patient.email)}` : ""}.`
    : `<strong>CONTRATANTE:</strong> ${e(contratante)} (${e(CLIENT_LABEL[c.clientType] || "")})${c.clientDoc ? `, inscrito(a) no CNPJ/CPF sob o nº ${e(c.clientDoc)}` : ""}${c.clientContact ? `, neste ato representado(a) por ${e(c.clientContact)}` : ""}${c.clientEmail ? `, e-mail ${e(c.clientEmail)}` : ""}${c.clientPhone ? `, telefone ${e(c.clientPhone)}` : ""}.`;

  const caixa = (t: string, v: string, ...mais: string[]) => `<div class="caixa"><span>${t}</span><strong>${e(v)}</strong>${mais.filter(Boolean).map((x) => `<span class="mais">${e(x)}</span>`).join("")}</div>`;
  const feito = c.createdAt ? new Date(c.createdAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : dateBr(c.startsOn);
  const emitido = isPatient ? feito : new Date().toLocaleDateString("pt-BR");
  const dias = diasDoContrato(c);
  const assina = (nome: string, papel: string) => `<div><strong>${e(nome)}</strong><span>${papel}</span></div>`;
  const quemAssina = clinic?.responsavel && clinic.responsavel !== clinicName ? ` · ${e(clinic.responsavel)}` : "";
  const daClinica = clinic?.assinatura
    ? `<div class="assinada"><img src="${e(clinic.assinatura)}" alt="Assinatura da clínica"><strong>${e(clinicName)}</strong><span>CONTRATADA${quemAssina}</span></div>`
    : assina(clinicName, "CONTRATADA");
  // Paciente assina só pelo celular: nada de linha para caneta. Convênio e empresa não têm esse link.
  const online = `<section class="online"><h3>Assinaturas eletrônicas</h3><div class="caixas duas">
      <div class="caixa"><span>CONTRATADA</span><strong>${e(clinicName)}</strong>${clinic?.assinatura ? `<img src="${e(clinic.assinatura)}" alt="Assinatura da clínica"><span>Assinado eletronicamente${quemAssina}</span>` : ""}</div>
      <div class="caixa"><span>CONTRATANTE</span><strong>${e(contratante)}</strong><p>${c.assinadoEm ? `Assinado pelo celular em ${new Date(c.assinadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}. A assinatura e a rubrica em cada página estão no documento assinado.` : "Assina pelo link enviado no WhatsApp, com o dedo e uma selfie. A assinatura sai também como rubrica em cada página do documento assinado."}</p></div>
    </div></section>`;
  return montarFolha({
    arquivo: isPatient ? c.title.replace(/\//g, "-") : `Contrato ${c.number} · ${contratante}`,
    titulo: c.title,
    sub: isPatient ? "Contrato de prestação de serviços e termo de consentimento" : "Instrumento particular de prestação de serviços de saúde",
    ref: [`Contrato ${c.number}`, `Emitido em ${emitido}`],
    clinica: { name: clinicName, address: clinicAddr, phone: clinic?.phone, email: clinic?.email, logoUrl: clinic?.logoUrl },
    // As caixas do contrato têm sempre borda e fundo lilás claro, em qualquer estilo escolhido nas configurações.
    aparencia: comCaixasLilas(aparencia),
    css: `${CSS_LILAS} .caixa .mais { margin-top: 2px; font-size: 0.92em; color: inherit; } .place { margin: calc(var(--doc-vao) + 14px) 0 0; text-align: right; } table { break-inside: avoid; } .assinada { position: relative; } .assinada img { position: absolute; left: 50%; bottom: calc(100% - 10px); max-width: 90%; max-height: 66px; transform: translateX(-50%); } .online { break-inside: avoid; } .online img { display: block; height: 64px; max-width: 100%; margin: 10px 0 4px; object-fit: contain; object-position: left; } .online .caixa p { margin-top: 8px; } .anexo { font-size: 1.35em; break-before: page; }`,
    corpo: `${aparencia.resumo ? `<div class="caixas duas resumo">${caixa("Contratante", contratante, ...(isPatient ? dadosDoContratante(c) : []))}${caixa("Contratada", clinicName, clinic?.cnpj ? `CNPJ ${clinic.cnpj}` : "", clinic?.responsavel || "")}${caixa(isPatient ? "Valor e pagamento" : "Valor", valor, isPatient ? comoPaga(c) : "")}${caixa("Vigência", `Feito em ${feito}`, feito === dateBr(c.startsOn) ? "" : `Começa em ${dateBr(c.startsOn)}`, dias ? `Válido por ${dias} dias, até ${dateBr(c.endsOn)}` : isPatient ? "" : "Prazo indeterminado")}</div>` : ""}
    <div class="caixas">
      <div class="caixa"><p><strong>CONTRATADA:</strong> ${e(clinic?.razaoSocial || clinicName)}${clinic?.razaoSocial && clinic.razaoSocial !== clinicName ? ` (${e(clinicName)})` : ""}${clinic?.cnpj ? `, CNPJ nº ${e(clinic.cnpj)}` : ""}${clinicAddr ? `, com sede em ${e(clinicAddr)}` : ""}${clinic?.phone ? `, telefone ${e(clinic.phone)}` : ""}${clinic?.email ? `, e-mail ${e(clinic.email)}` : ""}${clinic?.responsavel ? `, responsável técnico(a) ${e(clinic.responsavel)}${clinic.responsavelRegistro ? `, ${e(clinic.responsavelRegistro)}` : ""}` : ""}.</p></div>
      <div class="caixa"><p>${contratanteTxt}</p></div>
    </div>
    <p>As partes acima qualificadas têm, entre si, justo e contratado o presente instrumento, que se regerá pelas cláusulas a seguir.</p>
    ${clausulasHtml(c, clinicName)}
    ${termosHtml(c)}
    ${isPatient ? online : `<p class="place">${e(clinic?.city || "")}${clinic?.city ? ", " : ""}____ de ________________ de ______.</p>
    <div class="assinaturas">${daClinica}${assina(contratante, "CONTRATANTE · Data: ____/____/______")}</div>`}`,
  });
}

export function openContract(c: ContractDetail, clinic: ClinicInfo): boolean {
  return openHtmlPrintWindow(buildContractHtml(c, clinic));
}

/** O mesmo contrato em texto corrido, para o paciente ler e assinar pelo celular. */
export function textoDoContrato(c: ContractDetail, clinic: ClinicInfo): string {
  const doc = new DOMParser().parseFromString(buildContractHtml(c, clinic), "text/html");
  // A assinatura e a data do papel dão lugar à assinatura pelo celular.
  doc.querySelectorAll(".topo, .rodape, .assinaturas, .online, .place, .resumo").forEach((el) => el.remove());
  // O destaque vai marcado com ** e a página de assinatura mostra em negrito.
  doc.querySelectorAll("p strong").forEach((el) => { el.textContent = `**${el.textContent}**`; });
  doc.querySelectorAll("p br").forEach((el) => el.replaceWith("\n"));
  const limpo = (el: Element) => (el.textContent || "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  const blocos: string[] = [];
  doc.querySelectorAll(".titulo h1, h3, p, table").forEach((el) => {
    if (el.tagName !== "TABLE") return void blocos.push(el.tagName === "H3" ? limpo(el).toUpperCase() : limpo(el));
    const titulos = [...el.querySelectorAll("th")].map(limpo);
    blocos.push([...el.querySelectorAll("tbody tr")].map((tr) => `- ${[...tr.children].map((td, n) => (n && titulos[n] ? `${titulos[n]}: ${limpo(td)}` : limpo(td))).join(" · ")}`).join("\n").replace(/ (\* Valor total: )/g, "\n$1"));
  });
  if (clinic?.assinatura) blocos.push(`**Pela CONTRATADA:** assinado por ${clinic.responsavel || clinic.razaoSocial || clinic.name}, em ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`);
  return blocos.filter(Boolean).join("\n\n");
}
