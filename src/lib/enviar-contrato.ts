import { api, type AssinaturaEnvio, type ContractClinic, type ContractDetail } from "./api";
import { textoDoContrato } from "./contrato-a4";

/** Manda o contrato, com os termos e a assinatura da clínica, para o paciente assinar pelo WhatsApp com selfie. Nulo se a pessoa desistir. */
export async function enviarContrato(c: ContractDetail, clinic: ContractClinic | null): Promise<AssinaturaEnvio | null> {
  if (!c.patientId) throw new Error("Este contrato não é de um paciente.");
  const falta = clinic?.assinatura ? "" : "\n\nAtenção: a assinatura da clínica ainda não foi salva e não vai aparecer. A gestão salva em Configurações, Documentos e PDFs.";
  if (!window.confirm(`Mandar este contrato para ${c.patientName || "o paciente"} assinar pelo WhatsApp?${falta}`)) return null;
  return api.assinaturas.criar({ patientId: c.patientId, title: `Contrato ${c.number}: ${c.title}`.slice(0, 140), days: 7, text: textoDoContrato(c, clinic), assinadoPelaClinica: Boolean(clinic?.assinatura) });
}
