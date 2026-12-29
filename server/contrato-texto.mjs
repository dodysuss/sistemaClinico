/**
 * Texto dos contratos, cláusula por cláusula. Cada contrato guarda uma cópia quando nasce: mudar o padrão da clínica
 * não muda o que já foi combinado. O que está entre {{ }} é preenchido na hora de mostrar (src/lib/contrato-a4.ts);
 * {{servicos}} e {{pagamentos}} viram quadros.
 */
import { safeJsonParse } from "./db.mjs";
import { falha } from "./rotas-util.mjs";

const PACIENTE = [
  {
    titulo: "Do Objeto",
    texto: "O presente instrumento tem por objeto a prestação, pela CONTRATADA ao CONTRATANTE, dos serviços de saúde abaixo descritos, referentes a {{contrato}}{{sessoes}}:\n\n{{servicos}}",
  },
  {
    titulo: "Do Valor e da Forma de Pagamento",
    texto: "Pelos serviços contratados, o CONTRATANTE pagará à CONTRATADA o valor total de {{total}}{{pagamento}}.\n\n{{pagamentos}}\n\nO atraso no pagamento de qualquer parcela autoriza a CONTRATADA a suspender o agendamento de novas sessões até a regularização.",
  },
  {
    titulo: "Do Agendamento, Faltas e Remarcações",
    texto: "As sessões serão agendadas conforme a disponibilidade da agenda da CONTRATADA. Remarcações devem ser solicitadas com antecedência mínima de 12 (doze) horas. A falta sem aviso prévio será considerada sessão realizada, para fins de contagem do pacote.",
  },
  {
    titulo: "Da Vigência",
    texto: "Este contrato vigora {{vigencia}}. Sessões não realizadas dentro da vigência por motivo do CONTRATANTE não geram direito a reembolso, salvo acordo por escrito entre as partes.",
  },
  {
    titulo: "Da Responsabilidade Técnica",
    texto: "A CONTRATADA compromete-se a prestar os serviços com zelo e técnica, por profissionais habilitados nos respectivos conselhos. O CONTRATANTE declara ter recebido as orientações sobre o tratamento e compromete-se a informar alterações no seu estado de saúde, alergias e medicamentos em uso.",
  },
  {
    titulo: "Da Confidencialidade e Proteção de Dados",
    texto: "Os dados pessoais e de saúde do CONTRATANTE serão tratados exclusivamente para a prestação dos serviços, guarda do prontuário e obrigações legais, com sigilo profissional e em observância à Lei Geral de Proteção de Dados (Lei nº 13.709/2018).",
  },
  {
    titulo: "Da Rescisão e do Foro",
    texto: "Qualquer das partes pode rescindir este contrato mediante aviso por escrito. Em caso de rescisão pelo CONTRATANTE, serão devidas as sessões já realizadas, calculadas pelo valor unitário. Fica eleito o foro da comarca da sede da {{clinica}} para dirimir eventuais controvérsias.",
  },
];

const CONVENIO = [
  {
    titulo: "Do Objeto",
    texto: "O presente instrumento tem por objeto a prestação, pela CONTRATADA, de serviços de saúde aos beneficiários indicados pelo CONTRATANTE ({{tipo}}), referentes a {{contrato}}, conforme a tabela de preços abaixo:\n\n{{servicos}}",
  },
  {
    titulo: "Do Encaminhamento e do Atendimento",
    texto: "Os beneficiários serão atendidos mediante agendamento, conforme a disponibilidade da agenda da CONTRATADA. Cada atendimento será registrado em nome do CONTRATANTE e comporá a produção do mês.",
  },
  {
    titulo: "Do Faturamento e do Pagamento",
    texto: "A CONTRATADA apresentará, ao fim de cada mês, a relação dos atendimentos realizados e o valor correspondente pela tabela acima{{teto}}. O CONTRATANTE efetuará o pagamento até o dia {{dia}} do mês seguinte, por transferência bancária ou Pix.",
  },
  {
    titulo: "Da Vigência e do Reajuste",
    texto: "Este contrato vigora {{vigencia}}, podendo ser prorrogado por termo aditivo. Os valores da tabela poderão ser reajustados anualmente, mediante comum acordo.",
  },
  {
    titulo: "Da Responsabilidade Técnica",
    texto: "A CONTRATADA responde pela qualidade técnica dos serviços, prestados por profissionais habilitados, e manterá o prontuário de cada beneficiário pelo prazo legal.",
  },
  {
    titulo: "Da Confidencialidade e Proteção de Dados",
    texto: "As partes tratarão os dados pessoais e de saúde dos beneficiários apenas para a execução deste contrato, com sigilo profissional e em observância à Lei Geral de Proteção de Dados (Lei nº 13.709/2018). Relatórios de faturamento conterão apenas os dados necessários à conferência.",
  },
  {
    titulo: "Da Rescisão e do Foro",
    texto: "Qualquer das partes pode rescindir este contrato mediante aviso prévio escrito de 30 (trinta) dias, sendo devidos os atendimentos já realizados. Fica eleito o foro da comarca da sede da {{clinica}} para dirimir eventuais controvérsias.",
  },
];

/** Cláusulas de um contrato novo: as da clínica, se ela tiver um texto próprio. Convênio usa sempre o texto do sistema. */
export function clausulasPadrao(clinic, kind) {
  if (kind === "convenio") return CONVENIO;
  const dela = safeJsonParse(clinic.contrato_clausulas_json || "", null);
  return Array.isArray(dela) && dela.length ? dela : PACIENTE;
}
export const textoDoSistema = (kind = "paciente") => (kind === "convenio" ? CONVENIO : PACIENTE);

/** Contrato de antes desta opção não tem cópia: vale o texto do sistema. */
export function clausulasDe(c) {
  const l = safeJsonParse(c.clausulas_json || "", null);
  return Array.isArray(l) && l.length ? l : c.kind === "convenio" ? CONVENIO : PACIENTE;
}

export function lerClausulas(lista) {
  if (!Array.isArray(lista) || !lista.length) throw falha(400, "O contrato precisa de ao menos uma cláusula.", "INVALID_CLAUSES");
  if (lista.length > 40) throw falha(400, "São no máximo 40 cláusulas.", "INVALID_CLAUSES");
  return lista.map((x, i) => {
    // Quebra de linha fica; os outros caracteres de controle, não.
    const texto = String(x?.texto ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim();
    const titulo = String(x?.titulo ?? "").replace(/\s+/g, " ").trim();
    if (!titulo || !texto) throw falha(400, `Escreva o título e o texto da cláusula ${i + 1}.`, "INVALID_CLAUSES");
    if (titulo.length > 160 || texto.length > 12000) throw falha(400, `A cláusula ${i + 1} está comprida demais.`, "INVALID_CLAUSES");
    return { titulo, texto };
  });
}
