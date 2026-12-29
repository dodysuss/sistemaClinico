/**
 * Texto dos contratos, cláusula por cláusula. Cada contrato guarda uma cópia quando nasce: mudar o padrão da clínica
 * não muda o que já foi combinado. O que está entre {{ }} é preenchido na hora de mostrar (src/lib/contrato-a4.ts);
 * {{servicos}} e {{pagamentos}} viram quadros. {{riscos}} traz os riscos dos procedimentos contratados (src/lib/riscos-procedimentos.ts).
 * **trecho** sai em destaque: cláusula que limita direito do consumidor precisa disso (CDC, art. 54, § 4º).
 * Uma linha "( ) Autorizo ( ) Não autorizo" é uma escolha: no papel se marca à caneta; no celular, a página exige a resposta.
 */
import { safeJsonParse } from "./db.mjs";
import { falha } from "./rotas-util.mjs";

const PACIENTE = [
  {
    titulo: "Do Objeto",
    texto: `Este contrato tem por objeto a prestação, pela CONTRATADA ao CONTRATANTE, dos serviços estéticos abaixo, referentes a {{contrato}}{{sessoes}}:

{{servicos}}

Este documento reúne o contrato e o termo de consentimento livre e esclarecido. Ao assinar, o CONTRATANTE concorda com os dois.`,
  },
  {
    titulo: "Do Valor e da Forma de Pagamento",
    texto: `Pelos serviços contratados, o CONTRATANTE pagará à CONTRATADA o valor total de {{total}}{{pagamento}}.

{{pagamentos}}

**O atraso no pagamento gera multa de 2% sobre a parcela vencida, juros de 1% ao mês, calculados por dia de atraso, e correção pelo IPCA. Enquanto houver parcela vencida, a CONTRATADA pode suspender a marcação de novas sessões.** O atendimento de intercorrências não é suspenso por falta de pagamento.`,
  },
  {
    titulo: "Da Vigência e do Prazo para Usar as Sessões",
    texto: `Este contrato vigora {{vigencia}}.

**Quando houver data de término, as sessões que sobrarem por motivo do CONTRATANTE ainda podem ser usadas em até 60 dias depois dela. Passado esse prazo, o contrato se encerra e o saldo é calculado como na cláusula Da Desistência do Contratante.** Se a demora for da CONTRATADA, o prazo é estendido pelo mesmo tempo.`,
  },
  {
    titulo: "Do Agendamento, Faltas e Remarcações",
    texto: `As sessões são marcadas conforme a agenda da CONTRATADA. Para remarcar ou cancelar, o CONTRATANTE deve avisar com pelo menos 12 horas de antecedência, por mensagem ou telefone.

**A falta ou o cancelamento com menos de 12 horas conta como sessão realizada, salvo motivo de saúde ou emergência comprovada.** Atraso que impeça o atendimento completo pode reduzir a sessão ou levar à remarcação.

Se o cancelamento for da CONTRATADA, a sessão é remarcada sem custo e não é descontada.`,
  },
  {
    titulo: "Da Avaliação e das Informações de Saúde",
    texto: `O CONTRATANTE declara que informou, de forma verdadeira e completa, suas doenças, alergias, gravidez ou amamentação, medicamentos e suplementos em uso, cirurgias, procedimentos estéticos anteriores, implantes, tendência a queloide e reações que já teve. Compromete-se a avisar a CONTRATADA de qualquer mudança antes de cada sessão.

**O CONTRATANTE está ciente de que esconder ou errar essas informações aumenta os riscos e pode ser considerado na apuração da responsabilidade por eventual dano.**

A CONTRATADA pode pedir exames ou parecer médico e adiar ou não realizar o procedimento quando houver contraindicação ou risco.`,
  },
  {
    titulo: "Do Consentimento Livre e Esclarecido",
    texto: `O CONTRATANTE declara que, antes de assinar:

a) recebeu do profissional, em linguagem que entendeu, explicações sobre como cada procedimento é feito, sua finalidade, os benefícios esperados, os riscos, as contraindicações, os cuidados e as alternativas, inclusive a de não fazer o procedimento;

b) teve tempo e oportunidade para tirar dúvidas, e elas foram respondidas;

c) decidiu por vontade própria, sem pressão.

**Com isso, o CONTRATANTE autoriza a realização dos procedimentos contratados. Pode retirar este consentimento a qualquer momento antes ou durante o procedimento, desde que a interrupção seja segura.** O acerto financeiro segue a cláusula Da Desistência do Contratante.

As regiões tratadas, o profissional responsável, os produtos, as quantidades e os lotes são registrados no prontuário. Procedimento, região ou produto diferente do combinado exige nova explicação e novo consentimento.

Retirar o consentimento não prejudica a continuidade dos cuidados. O CONTRATANTE pode ter um acompanhante no atendimento, salvo quando o profissional entender que isso traz risco à saúde, à intimidade ou à segurança.

**Se ainda houver dúvida, o CONTRATANTE não deve assinar.**`,
  },
  {
    titulo: "Dos Efeitos e Riscos dos Procedimentos",
    texto: `Todo procedimento estético tem riscos, mesmo quando feito com a técnica correta. O CONTRATANTE declara que foi informado dos seguintes:

{{riscos}}

**Podem ocorrer também reações que não dá para prever, inclusive alergia grave.**`,
  },
  {
    titulo: "Dos Resultados",
    texto: `O resultado depende da resposta de cada organismo, da idade, dos hábitos, dos cuidados em casa e do número de sessões. **A CONTRATADA se compromete a usar técnica, produtos e cuidados adequados, e não promete resultado específico, simetria perfeita nem duração exata do efeito.**

Fotos de outras pessoas e simulações, inclusive em 3D, são apenas ilustrativas e não representam promessa de resultado.`,
  },
  {
    titulo: "Dos Cuidados Antes e Depois",
    texto: `O CONTRATANTE compromete-se a seguir as orientações recebidas, comparecer aos retornos e não usar, por conta própria, medicamentos, massagens ou outros procedimentos na região tratada durante a recuperação.

**O descumprimento das orientações pode prejudicar o resultado e aumentar os riscos, e será considerado na apuração da responsabilidade por eventual dano.**`,
  },
  {
    titulo: "Das Intercorrências e Urgências",
    texto: `**O CONTRATANTE deve avisar a CONTRATADA imediatamente e procurar um serviço de urgência se tiver dor forte, mudança na cor da pele, alteração na visão, falta de ar, inchaço que avança, febre, secreção ou qualquer reação fora do esperado.** Em emergência, deve ligar para o SAMU, no 192, sem esperar resposta da CONTRATADA.

A CONTRATADA avaliará a intercorrência, dará orientação e fará os encaminhamentos necessários. Se surgir urgência durante o procedimento, o CONTRATANTE autoriza as medidas imediatas para proteger a sua saúde.

O CONTRATANTE deve permitir a avaliação presencial e, se for atendido em outro local, informar o que foi feito, para que o acompanhamento continue com segurança.`,
  },
  {
    titulo: "Dos Retoques e do que Não Está Incluído",
    texto: `O valor contratado inclui apenas os serviços e as quantidades do quadro da cláusula Do Objeto. **Retoques, sessões extras, produtos adicionais, exames e medicamentos são cobrados à parte, com valor informado e aceito antes**, salvo quando estiverem no quadro ou forem necessários para corrigir falha do serviço da CONTRATADA.`,
  },
  {
    titulo: "Da Responsabilidade Técnica",
    texto: `Os serviços são prestados por profissionais habilitados, dentro da competência definida por seus conselhos, com produtos regularizados na Anvisa quando exigido.

A responsabilidade da CONTRATADA e dos profissionais segue a lei. Nenhuma cláusula deste contrato retira direitos que a lei garante ao CONTRATANTE.`,
  },
  {
    titulo: "Da Desistência do Contratante",
    texto: `O CONTRATANTE pode desistir a qualquer momento, por escrito, inclusive por mensagem ou e-mail. Vale a data do envio.

1. Direito de arrependimento. **Se a contratação foi feita fora da clínica, por telefone, mensagem ou internet, o CONTRATANTE pode desistir em até 7 dias da assinatura e receber de volta tudo o que pagou, sem multa** (art. 49 do Código de Defesa do Consumidor).

2. Desistência nos demais casos. **Do valor pago serão descontadas as sessões já realizadas, pelo valor proporcional deste contrato, e multa de 10% sobre o valor das sessões ainda não realizadas.** O restante é devolvido. As parcelas que ainda vencem são canceladas, exceto o necessário para cobrir esses descontos.

3. Material já aberto ou comprado. **Se a CONTRATADA já tiver aberto, preparado ou comprado produto exclusivo para o CONTRATANTE, sem possibilidade de uso ou devolução, poderá descontar o custo comprovado no lugar da multa, quando ele for maior.** Os dois não são cobrados juntos.

4. Motivo de saúde. Se houver contraindicação, gravidez ou outro motivo de saúde comprovado que impeça o tratamento, não há multa. São descontadas apenas as sessões realizadas.

5. Devolução. O valor é devolvido em até 30 dias do pedido, por Pix ou transferência para o CONTRATANTE. No cartão, pode ser feito o estorno, e o prazo para aparecer na fatura depende da administradora.

6. As sessões são pessoais e só podem ser passadas a outra pessoa com acordo escrito da CONTRATADA, avaliação e novo contrato.`,
  },
  {
    titulo: "Da Rescisão pela Contratada",
    texto: `A CONTRATADA pode encerrar este contrato, com aviso por escrito, quando houver:

a) contraindicação ou risco à saúde do CONTRATANTE;

b) informação de saúde falsa ou escondida, ou descumprimento repetido das orientações;

c) atraso de pagamento superior a 30 dias, depois de aviso com prazo de 10 dias para regularizar;

d) agressão, ameaça ou assédio contra a equipe ou outros clientes.

As sessões não realizadas são devolvidas em até 30 dias. **Nos casos b, c e d, aplica-se a multa de 10% sobre o valor das sessões não realizadas.** Se a CONTRATADA encerrar por qualquer outro motivo, devolve o valor das sessões não realizadas e paga ao CONTRATANTE a mesma multa de 10%.`,
  },
  {
    titulo: "Do Prontuário e das Fotos de Acompanhamento",
    texto: `O atendimento é registrado em prontuário, guardado com sigilo pelo prazo legal, nos termos da lei e do Estatuto dos Direitos do Paciente (Lei nº 15.378/2026). As fotos de antes, durante e depois fazem parte do prontuário e servem para planejar, acompanhar e comprovar o tratamento. **Essas fotos não são usadas em divulgação sem a autorização da cláusula Do Uso de Imagem em Divulgação.**

O CONTRATANTE pode ter acesso ao seu prontuário e pedir cópia, sem precisar justificar.`,
  },
  {
    titulo: "Da Proteção de Dados Pessoais",
    texto: `A CONTRATADA trata os dados pessoais e de saúde do CONTRATANTE para prestar o atendimento, manter o prontuário, cobrar, cumprir a lei e se defender em processos, conforme a Lei nº 13.709/2018 (LGPD). O acesso é restrito a pessoas autorizadas, e os dados não são vendidos.

Os dados podem ser compartilhados, no limite do necessário, com fornecedores de sistema e de pagamento, laboratórios, serviços de saúde e autoridades, quando a lei exigir.

O CONTRATANTE pode pedir acesso, correção e informações sobre seus dados. A exclusão não alcança o que a lei manda guardar, como o prontuário.`,
  },
  {
    titulo: "Do Uso de Imagem em Divulgação",
    texto: `Esta autorização é opcional e gratuita. **Recusar não muda o preço nem o atendimento.** Pode ser cancelada a qualquer momento, por escrito; a CONTRATADA deixa de usar as imagens e retira as publicações dos seus próprios canais em até 10 dias.

Uso das minhas fotos e vídeos de antes e depois em redes sociais, site e apresentações da CONTRATADA:

( ) Autorizo, sem mostrar meu rosto ( ) Autorizo, inclusive com meu rosto ( ) Não autorizo`,
  },
  {
    titulo: "Do Menor de Idade ou Pessoa Representada",
    texto: `Se o CONTRATANTE for menor de 18 anos ou não puder decidir sozinho, este contrato só vale com a assinatura do responsável legal, que declara ter esse poder, ter recebido as explicações e autorizar os procedimentos. A vontade da pessoa atendida também deve ser respeitada.`,
  },
  {
    titulo: "Da Assinatura Eletrônica e das Comunicações",
    texto: `As partes aceitam a assinatura eletrônica deste documento, com confirmação de identidade, desenho da assinatura, selfie, data, hora e registro do aparelho, como prova de autoria e integridade, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001.

Avisos podem ser feitos pelo telefone, WhatsApp ou e-mail informados neste contrato. Cada parte deve avisar se mudar seus contatos. Combinados diferentes deste contrato só valem por escrito. Tolerar um descumprimento não significa abrir mão do direito.`,
  },
  {
    titulo: "Do Foro",
    texto: `As partes buscarão primeiro uma solução por conversa. Se não houver acordo, fica eleito o foro da comarca da sede da {{clinica}}, **sem prejuízo do direito do CONTRATANTE de propor ação no foro do seu próprio domicílio**.

O CONTRATANTE declara que leu este documento por inteiro, inclusive os trechos em destaque, que tirou suas dúvidas e que pode receber uma cópia.`,
  },
];

/** O texto de antes de 29/12/2026. Só para contrato que não guardou cópia: não pode mudar. */
const PACIENTE_ANTIGO = [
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

/** Contrato de antes desta opção não tem cópia: vale o texto daquela época. */
export function clausulasDe(c) {
  const l = safeJsonParse(c.clausulas_json || "", null);
  return Array.isArray(l) && l.length ? l : c.kind === "convenio" ? CONVENIO : PACIENTE_ANTIGO;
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

/**
 * Linha de escolha do documento: "( ) Autorizo ( ) Não autorizo". Devolve as opções, ou null se a linha for texto comum.
 * A página de assinatura usa a mesma regra (src/components/TextoDoDocumento.tsx).
 */
export function opcoesDaLinha(linha) {
  if (!/^\s*\( \) /.test(linha) || !/autorizo/i.test(linha)) return null;
  const l = linha.split("( ) ").map((x) => x.trim()).filter(Boolean);
  return l.length > 1 ? l : null;
}

/** Marca com X o que o paciente escolheu. Sem resposta, não assina: nada é presumido. */
export function marcarEscolhas(texto, escolhas) {
  const lista = Array.isArray(escolhas) ? escolhas : [];
  let n = 0;
  return texto
    .split("\n")
    .map((linha) => {
      const opcoes = opcoesDaLinha(linha);
      if (!opcoes) return linha;
      const v = lista[n++];
      if (!Number.isInteger(v) || v < 0 || v >= opcoes.length) throw falha(400, "Falta marcar a sua escolha no documento.", "REQUIRED_FIELD");
      return opcoes.map((o, i) => `(${i === v ? "X" : " "}) ${o}`).join(" ");
    })
    .join("\n");
}
