import { api, formatCurrency, type AssinaturaEnvio, type ContractClinic, type ContractDetail, type PagamentoCombinado } from "./api";
import { parcelar } from "./parcelas";
import { comoPaga, dadosDoContratante, textoDoContrato } from "./contrato-a4";

/** Manda o contrato, com os termos e a assinatura da clínica, para o paciente assinar pelo WhatsApp com selfie. Nulo se a pessoa desistir. */
export async function enviarContrato(c: ContractDetail, clinic: ContractClinic | null): Promise<AssinaturaEnvio | null> {
  if (!c.patientId) throw new Error("Este contrato não é de um paciente.");
  const falta = clinic?.assinatura ? "" : "\n\nAtenção: a assinatura da clínica ainda não foi salva e não vai aparecer. A gestão salva em Configurações, Documentos e PDFs.";
  if (!window.confirm(`Mandar este contrato para ${c.patientName || "o paciente"} assinar pelo WhatsApp?${falta}`)) return null;
  return api.assinaturas.criar({ patientId: c.patientId, title: c.title.slice(0, 140), days: 7, contractId: c.id, text: textoDoContrato(c, clinic), assinadoPelaClinica: Boolean(clinic?.assinatura) });
}

export interface OrcamentoParaAssinar {
  id: string;
  title: string;
  summary?: string;
  items: Array<{ name: string; description?: string; qty?: number; unitCents?: number; unit_cents?: number; serviceId?: string | null }>;
  totalCents: number;
  discountCents?: number;
  finalCents: number;
  guaranteeText?: string;
  installmentsLabel?: string;
}

/** O que o paciente lê e assina de uma vez: o orçamento, o contrato e os termos dos procedimentos. */
export async function textoDoOrcamento(o: OrcamentoParaAssinar, pagamento: PagamentoCombinado): Promise<{ texto: string; paciente: string; assinada: boolean }> {
  const { contract: c, clinic } = await api.assinaturas.previaDoOrcamento(o.id, pagamento);
  const paciente = c.patient?.name || c.patientName;
  const dados = dadosDoContratante(c).join(" · ");
  const valor = (i: OrcamentoParaAssinar["items"][number]) => Number(i.unitCents ?? i.unit_cents ?? 0) * Math.max(1, Number(i.qty) || 1);
  const soma = o.items.reduce((s, i) => s + valor(i), 0);
  /** Parcelado, o destaque é a parcela; o total do item vai pequeno na linha de baixo. */
  const preco = (i: OrcamentoParaAssinar["items"][number]) => {
    const p = parcelar(valor(i), soma, o.finalCents, pagamento);
    return p ? `**${p.destaque}**\n* ${p.total}` : valor(i) ? formatCurrency(valor(i)) : "incluso";
  };
  const texto = [
    "ORÇAMENTO",
    `**Paciente:** ${paciente}${dados ? ` · ${dados}` : ""}`,
    `**Tratamento:** ${o.title}${o.summary ? `\n${o.summary}` : ""}`,
    "PROCEDIMENTOS",
    o.items.map((i) => `- ${i.name}${i.description ? ` (${i.description})` : ""} · Qtd.: ${Math.max(1, Number(i.qty) || 1)} · Valor: ${preco(i)}`).join("\n"),
    "PAGAMENTO",
    [o.discountCents ? `Desconto: ${formatCurrency(o.discountCents)}` : "", `**Forma de pagamento:** ${comoPaga(c)}`, `* Valor total: ${formatCurrency(o.finalCents)}`].filter(Boolean).join("\n"),
    o.guaranteeText || "",
    "Ao aceitar e assinar este orçamento, o paciente contrata os procedimentos acima e assina, de uma só vez, o contrato e os termos de consentimento abaixo.",
    textoDoContrato(c, clinic),
  ].filter(Boolean).join("\n\n");
  return { texto, paciente, assinada: Boolean(clinic.assinatura) };
}

export async function enviarOrcamento(patientId: string, o: OrcamentoParaAssinar, pagamento: PagamentoCombinado): Promise<AssinaturaEnvio> {
  const { texto, paciente, assinada } = await textoDoOrcamento(o, pagamento);
  return api.assinaturas.criar({ patientId, title: `Orçamento e contrato – ${paciente}`.slice(0, 140), days: 7, text: texto, assinadoPelaClinica: assinada, proposalId: o.id, pagamento });
}
