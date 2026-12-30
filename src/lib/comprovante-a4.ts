/** Documento assinado pelo paciente, com a rubrica em cada página e as provas da assinatura no fim, em folha A4. */
import type { AssinaturaComprovante } from "./api";
import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";
import { comCaixasLilas, CSS_LILAS, montarFolha, quadro, textoEmPartes, type AparenciaDocs } from "./aparencia";
import { prepararAssinatura } from "./assinatura-img";

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "medium", timeZone: "America/Sao_Paulo" }) : "—");
const cpf = (v: string) => v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");

export function buildComprovanteHtml(c: AssinaturaComprovante, rubrica = c.signatureImage, aparencia?: AparenciaDocs): string {
  const linha = (t: string, v: string) => `<tr><th>${e(t)}</th><td>${e(v)}</td></tr>`;
  return montarFolha({
    arquivo: `${c.title} (assinado)`.replace(/\//g, "-"),
    titulo: c.title,
    sub: c.text ? "Documento assinado eletronicamente" : "Comprovante de assinatura",
    ref: [`Assinado em ${new Date(c.signedAt || Date.now()).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`],
    clinica: { name: c.clinicName },
    aparencia: comCaixasLilas(aparencia),
    // Arquivo PDF enviado para assinar não sai nesta folha: só o comprovante, sem rubrica.
    rubrica: c.rubrica && c.text ? { img: rubrica, nome: c.signerName || c.patientName } : undefined,
    css: `${CSS_LILAS}
  .selo { margin: 0 0 var(--doc-vao); padding: 10px 14px; border-radius: 10px; font-weight: 600; background: #e7f6ec; color: #14612f; }
  .selo.ruim { background: #fdeaea; color: #9b1c1c; }
  th { width: 180px; font-weight: 600; } td { overflow-wrap: anywhere; }
  .provas { display: flex; gap: 28px; align-items: flex-start; break-inside: avoid; } figure { margin: 0; } figcaption { margin-top: 6px; font-size: 0.85em; color: #5d5768; }
  .provas img { display: block; max-width: 100%; max-height: 240px; border-radius: 10px; background: #fff; }`,
    rodape: "Assinatura eletrônica com registro de provas (Lei 14.063/2020 e MP 2.200-2/2001, art. 10, § 2º). Não usa certificado ICP-Brasil.",
    corpo: `${c.text ? textoEmPartes(c.text, c.title) : ""}
<div class="selo${c.integro ? "" : " ruim"}">${c.integro ? "Conferido: nada mudou desde a assinatura." : "Atenção: o registro não confere com o que foi assinado."}</div>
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
</div>`, "inteiro")}`,
  });
}

export async function abrirAssinado(c: AssinaturaComprovante): Promise<void> {
  // Sem as sobras em volta do traço, a rubrica pequena continua legível.
  const rubrica = await prepararAssinatura(c.signatureImage).catch(() => c.signatureImage);
  if (!openHtmlPrintWindow(buildComprovanteHtml(c, rubrica))) throw new Error("O navegador bloqueou a janela. Libere os pop-ups do sistema.");
}
