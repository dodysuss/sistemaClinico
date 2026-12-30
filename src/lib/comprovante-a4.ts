/** Comprovante da assinatura do paciente, em folha A4 para imprimir ou salvar em PDF. */
import type { AssinaturaComprovante } from "./api";
import { escapeHtml as e } from "./a4-print";
import { montarFolha, paragrafos, quadro, type AparenciaDocs } from "./aparencia";

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "medium", timeZone: "America/Sao_Paulo" }) : "—");
const cpf = (v: string) => v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");

export function buildComprovanteHtml(c: AssinaturaComprovante, aparencia?: AparenciaDocs): string {
  const linha = (t: string, v: string) => `<tr><th>${e(t)}</th><td>${e(v)}</td></tr>`;
  return montarFolha({
    titulo: "Comprovante de assinatura",
    sub: c.title,
    clinica: { name: c.clinicName },
    aparencia,
    css: `
  .selo { margin: 0 0 var(--doc-vao); padding: 10px 14px; border-radius: 10px; font-weight: 600; background: #e7f6ec; color: #14612f; }
  .selo.ruim { background: #fdeaea; color: #9b1c1c; }
  th { width: 180px; font-weight: 600; } td { overflow-wrap: anywhere; }
  .provas { display: flex; gap: 28px; align-items: flex-start; break-inside: avoid; } figure { margin: 0; } figcaption { margin-top: 6px; font-size: 0.85em; color: #5d5768; }
  .provas img { display: block; max-width: 100%; max-height: 240px; border-radius: 10px; background: #fff; }`,
    rodape: "Assinatura eletrônica com registro de provas (Lei 14.063/2020 e MP 2.200-2/2001, art. 10, § 2º). Não usa certificado ICP-Brasil.",
    corpo: `<div class="selo${c.integro ? "" : " ruim"}">${c.integro ? "Conferido: nada mudou desde a assinatura." : "Atenção: o registro não confere com o que foi assinado."}</div>
${quadro("Dados da assinatura", `<table>
  ${linha("Documento", c.title)}
  ${linha("Paciente", c.patientName)}
  ${linha("Assinado por", `${c.signerName} · CPF ${cpf(c.signerCpf)}${c.signerRelation === "responsavel" ? " · responsável legal" : ""}`)}
  ${linha("Data e hora", `${quando(c.signedAt)} (horário de Brasília)`)}
  ${linha("Identidade", c.identityCheck === "cpf" ? "Confirmada pelo CPF do cadastro" : "Confirmada pela data de nascimento do cadastro")}
  ${linha("Endereço IP", c.ip)}
  ${linha("Aparelho", c.userAgent)}
  ${c.consent.map((t, i) => linha(i ? "" : "Aceites", t)).join("")}
  ${linha("Hash do documento", c.docSha256)}
  ${linha("Hash da prova", c.evidenceSha256)}
</table>`)}
${quadro("Assinaturas e selfie", `<div class="provas">
  ${c.daClinica ? `<figure><img src="${e(c.daClinica.png)}" alt="Assinatura da clínica"><figcaption>Assinatura da clínica: ${e(c.daClinica.nome)}</figcaption></figure>` : ""}
  <figure><img src="${e(c.signatureImage)}" alt="Assinatura"><figcaption>${c.daClinica ? "Assinatura do paciente" : "Assinatura"}</figcaption></figure>
  <figure><img src="${e(c.selfieImage)}" alt="Selfie"><figcaption>Selfie</figcaption></figure>
</div>`, "inteiro")}
${quadro("Texto assinado", c.text ? paragrafos(c.text) : "")}`,
  });
}
