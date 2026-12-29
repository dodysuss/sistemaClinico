/** Comprovante da assinatura do paciente, em folha A4 para imprimir ou salvar em PDF. */
import type { AssinaturaComprovante } from "./api";
import { escapeHtml as e } from "./a4-print";

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "medium", timeZone: "America/Sao_Paulo" }) : "—");
const cpf = (v: string) => v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");

export function buildComprovanteHtml(c: AssinaturaComprovante): string {
  const linha = (t: string, v: string) => `<tr><th>${e(t)}</th><td>${e(v)}</td></tr>`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Comprovante de assinatura</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font: 14px/1.5 system-ui, sans-serif; color: #111827; max-width: 760px; margin: 24px auto; padding: 0 16px; }
  h1 { font-size: 22px; margin: 0; } h2 { font-size: 15px; margin: 24px 0 8px; }
  .selo { padding: 10px 14px; border-radius: 8px; margin: 16px 0; font-weight: 600; background: #e7f6ec; color: #14612f; }
  .selo.ruim { background: #fdeaea; color: #9b1c1c; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; vertical-align: top; padding: 6px 0; border-bottom: 1px solid #e5e7eb; }
  th { width: 180px; font-weight: 600; } td { overflow-wrap: anywhere; }
  .provas { display: flex; gap: 20px; align-items: flex-start; break-inside: avoid; } figure { margin: 0; } figcaption { font-size: 12px; color: #4b5563; }
  .provas img { border: 1px solid #d1d5db; border-radius: 8px; background: #fff; display: block; max-height: 240px; max-width: 100%; }
  .texto { white-space: pre-wrap; border: 1px solid #d1d5db; border-radius: 8px; padding: 14px; }
  .rodape { margin-top: 24px; font-size: 12px; color: #4b5563; }
</style></head><body>
<h1>Comprovante de assinatura</h1>
<p style="margin:4px 0 0">${e(c.clinicName)}</p>
<div class="selo${c.integro ? "" : " ruim"}">${c.integro ? "Conferido: nada mudou desde a assinatura." : "Atenção: o registro não confere com o que foi assinado."}</div>
<table>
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
</table>
<h2>Provas</h2>
<div class="provas">
  <figure><img src="${e(c.signatureImage)}" alt="Assinatura"><figcaption>Assinatura</figcaption></figure>
  <figure><img src="${e(c.selfieImage)}" alt="Selfie"><figcaption>Selfie</figcaption></figure>
</div>
${c.text ? `<h2>Texto assinado</h2><div class="texto">${e(c.text).replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")}</div>` : ""}
<p class="rodape">Assinatura eletrônica com registro de provas (Lei 14.063/2020 e MP 2.200-2/2001, art. 10, § 2º). Não usa certificado ICP-Brasil.</p>
</body></html>`;
}
