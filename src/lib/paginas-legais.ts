/**
 * Páginas que todo site da clínica tem, com os dados do cadastro: privacidade, termos, cancelamento e contato.
 * Se a clínica publicar uma página própria com o mesmo endereço, vale a dela.
 */
import lista from "../../server/dados/site-legais.json";
import type { PublicClinicPayload } from "./api";
import type { PaginaDoSite } from "./site";

export interface PaginaLegal { endereco: string; titulo: string; descricao: string }
export type SecaoLegal = { titulo: string; texto: string };
export const PAGINAS_LEGAIS: PaginaLegal[] = lista;
export const paginaLegalDe = (endereco: string) => PAGINAS_LEGAIS.find((p) => p.endereco === endereco) || null;
/** Data da última mudança destes textos. */
export const LEGAIS_ATUALIZADAS = "30/12/2026";

export const enderecoCompleto = (d: PublicClinicPayload) => {
  const cidade = [d.clinic.city, d.clinic.state].filter(Boolean).join("/");
  return [d.clinic.address, cidade].filter(Boolean).join(", ");
};
export const cnpjBr = (v = "") => v.replace(/\D/g, "").replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

function empresa(d: PublicClinicPayload): string {
  const { clinic: c } = d;
  const e = c.empresa;
  return [
    `**Nome:** ${c.name}`,
    e?.razaoSocial && e.razaoSocial !== c.name ? `**Razão social:** ${e.razaoSocial}` : "",
    e?.cnpj ? `**CNPJ:** ${cnpjBr(e.cnpj)}` : "",
    enderecoCompleto(d) ? `**Endereço:** ${enderecoCompleto(d)}` : "",
    e?.responsavel ? `**Responsável técnico:** ${e.responsavel}${e.registro ? `, ${e.registro}` : ""}` : "",
  ].filter(Boolean).join("\n");
}
function contato(d: PublicClinicPayload): string {
  const { clinic: c } = d;
  const [fone, zap] = [c.phone || "", c.whatsapp || ""].map(foneBr);
  return [
    fone ? `**Telefone:** ${fone}` : "",
    zap && zap !== fone ? `**WhatsApp:** ${zap}` : "",
    c.email ? `**E-mail:** ${c.email}` : "",
    c.openingHoursLabel ? `**Horário:** ${c.openingHoursLabel}` : "",
  ].filter(Boolean).join("\n");
}
export function foneBr(v: string): string {
  const n = v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return n.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
}

/** O que falta no cadastro para a página de contato ficar completa. */
export function faltaNoCadastro(d: PublicClinicPayload): string[] {
  const { clinic: c } = d;
  const e = c.empresa;
  return [[c.address, "endereço"], [c.phone || c.whatsapp, "telefone"], [c.email, "e-mail"], [e?.razaoSocial, "razão social"], [e?.cnpj, "CNPJ"], [e?.responsavel, "responsável técnico"], [e?.registro, "registro no conselho"]].filter(([v]) => !v).map(([, n]) => String(n));
}

export function secoesLegais(endereco: string, d: PublicClinicPayload): SecaoLegal[] {
  const { clinic: c } = d;
  const falar = contato(d) || "Fale com a recepção da clínica.";
  const parcelado = d.services.some((s) => (s.parcelas || 0) > 1);
  if (endereco === "politica-de-privacidade") return [
    { titulo: "Quem cuida dos seus dados", texto: `${c.name} é a controladora dos dados que você informa neste site e no atendimento, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018, LGPD).\n\n${empresa(d)}` },
    { titulo: "Quais dados coletamos", texto: "- **Cadastro:** nome, telefone, e-mail, CPF e data de nascimento.\n- **Agendamento e pagamento:** procedimento, dia, horário, valores e forma de pagamento.\n- **Saúde:** o que você responde na pré-triagem e o que é registrado no atendimento, como queixas, alergias, medicamentos, fotos e prontuário.\n- **Documentos assinados pelo celular:** o documento, a assinatura, a selfie, o nome, o CPF, a data, o endereço IP e o tipo do aparelho.\n- **Conversas:** as mensagens trocadas com a clínica pelo WhatsApp.\n\nVocê pode ler o site sem se identificar. Os dados só são pedidos quando você agenda, conversa ou é atendido." },
    { titulo: "Para que usamos", texto: "- Marcar, confirmar e lembrar o seu horário.\n- Fazer o atendimento com segurança e manter o prontuário.\n- Cobrar, emitir recibo e contrato.\n- Comprovar quem assinou cada documento.\n- Cumprir obrigações da lei.\n\nAs bases legais são a execução do serviço que você pediu, a tutela da saúde, o cumprimento de obrigação legal e, quando necessário, o seu consentimento (LGPD, arts. 7º e 11). Propaganda por mensagem só é enviada com o seu consentimento, que você pode retirar quando quiser." },
    { titulo: "Com quem compartilhamos", texto: "Não vendemos os seus dados. Eles podem passar por:\n\n- WhatsApp (Meta), quando você conversa com a clínica por lá.\n- Provedor de inteligência artificial, se o atendimento automático do WhatsApp estiver ligado.\n- Bancos e operadoras de cartão, para o pagamento.\n- Laboratórios, contador ou outros profissionais, quando for necessário para o serviço ou para cumprir a lei.\n- Autoridades, quando a lei obrigar.\n\nAlguns desses serviços podem guardar dados fora do Brasil." },
    { titulo: "Cookies e anúncios", texto: "Este site não usa cookies de propaganda nem de rastreamento. O navegador guarda só o que a página precisa para funcionar.\n\nVocê pode chegar aqui por um anúncio do Google. Nesse caso, o Google trata os dados do seu clique na página dele, conforme a política em policies.google.com/privacy. Em adssettings.google.com você escolhe se quer ver anúncios personalizados.\n\nNão enviamos ao Google o seu nome, telefone, e-mail nem informações de saúde. Se passarmos a usar cookies de medição ou de anúncio, esta página será atualizada e o seu consentimento será pedido antes." },
    { titulo: "Por quanto tempo guardamos", texto: "O prontuário é guardado por pelo menos 20 anos depois do último registro (Lei nº 13.787/2018). Os outros dados ficam enquanto você for paciente e pelo prazo que a lei exigir, como o fiscal. Depois disso, são apagados." },
    { titulo: "Como protegemos", texto: "O acesso da equipe é separado por função e fica registrado. Documentos assinados, selfies e fotos de antes e depois são guardados com criptografia. Nenhum sistema é totalmente livre de riscos: se houver um incidente que possa prejudicar você, vamos avisar você e a Autoridade Nacional de Proteção de Dados (ANPD)." },
    { titulo: "Seus direitos", texto: "Você pode pedir, sem custo:\n\n- A confirmação de que temos dados seus e uma cópia deles.\n- A correção de dados errados.\n- A exclusão do que não precisa ser guardado por lei.\n- A informação de com quem os dados foram compartilhados.\n- A retirada do consentimento.\n\nSe não ficar satisfeito com a resposta, você pode reclamar à ANPD, em gov.br/anpd." },
    { titulo: "Crianças e adolescentes", texto: "O agendamento para menores de 18 anos deve ser feito pelo responsável legal, que também autoriza o uso dos dados." },
    { titulo: "Fale sobre privacidade", texto: falar },
  ];
  if (endereco === "termos-de-uso") return [
    { titulo: "Sobre este site", texto: `Este site apresenta os serviços de ${c.name} e permite pedir o agendamento. Ao usar o site, você concorda com estes termos.\n\n${empresa(d)}` },
    { titulo: "Informação não é consulta", texto: "Os textos e as fotos são informativos. Eles não substituem a avaliação de um profissional habilitado nem servem para diagnóstico. Todo procedimento depende de avaliação presencial, e o profissional pode não indicar o que você pediu.\n\n**Em caso de emergência, ligue 192 (SAMU) ou procure um pronto-socorro.**" },
    { titulo: "Resultados", texto: "Os resultados variam de pessoa para pessoa e não são garantidos. Depoimentos e fotos mostram casos individuais. Todo procedimento tem riscos e cuidados, explicados antes da realização no termo de consentimento." },
    { titulo: "Agendamento", texto: "Informe dados verdadeiros e atualizados. O horário fica reservado quando você recebe a confirmação. A clínica pode precisar mudar um horário e, nesse caso, avisa você e oferece outro." },
    { titulo: "Preços e pagamento", texto: `Os preços do site são em reais e podem mudar sem afetar o que já foi contratado.${parcelado ? " Quando aparece o valor da parcela, o preço total está logo abaixo, marcado com asterisco." : ""} O valor final é o do orçamento, feito depois da avaliação. Nada é cobrado sem a sua aprovação.${c.depositRequired ? "\n\nAlguns agendamentos pedem um sinal por Pix. O valor aparece antes de você confirmar e é descontado do preço do procedimento." : ""}` },
    { titulo: "Remarcação, cancelamento e reembolso", texto: "As regras estão na página Cancelamento e Reembolso deste site e no contrato assinado." },
    { titulo: "Uso correto do site", texto: "Não é permitido usar dados de outra pessoa sem autorização, fazer agendamentos falsos, tentar entrar em áreas restritas ou atrapalhar o funcionamento do site." },
    { titulo: "Conteúdo do site", texto: "A marca, os textos e as imagens pertencem à clínica ou são usados com autorização. Para reproduzir, peça antes." },
    { titulo: "Links para outros sites", texto: "Alguns links levam a serviços de outras empresas, como WhatsApp e Google Maps, que têm as próprias regras e políticas." },
    { titulo: "Lei aplicável e mudanças", texto: "Valem as leis brasileiras, incluindo o Código de Defesa do Consumidor. Estes termos podem ser atualizados, e a versão em vigor é sempre a desta página. Qualquer questão pode ser levada ao foro do domicílio do consumidor." },
    { titulo: "Contato", texto: falar },
  ];
  if (endereco === "cancelamento-e-reembolso") return [
    { titulo: "Como remarcar", texto: "Você pode remarcar pelo link que recebe na confirmação ou falando com a clínica, com pelo menos 12 horas de antecedência e sem custo." },
    ...(c.depositRequired ? [{ titulo: "Sinal do agendamento", texto: `O sinal reserva o seu horário e é descontado do valor do procedimento.${c.depositPolicy ? `\n\n${c.depositPolicy}` : ""}` }] : []),
    { titulo: "Faltas e avisos em cima da hora", texto: "Faltar ou avisar com menos de 12 horas pode contar como sessão realizada, conforme o contrato. Isso não vale para motivo de saúde ou emergência comprovada." },
    { titulo: "Desistência em até 7 dias", texto: "Se você contratou fora da clínica, por telefone, mensagem ou internet, pode desistir em até 7 dias da contratação e receber de volta tudo o que pagou, sem multa (art. 49 do Código de Defesa do Consumidor)." },
    { titulo: "Desistência depois de 7 dias", texto: "Você pode desistir do tratamento a qualquer momento, por escrito, inclusive por mensagem. A clínica calcula o que já foi realizado e o que deve ser devolvido, conforme o contrato assinado. Se a desistência for por motivo de saúde comprovado, não há multa." },
    { titulo: "Se a clínica cancelar", texto: "Se a clínica não puder atender, você escolhe entre um novo horário e a devolução do que pagou pelo serviço não realizado." },
    { titulo: "Prazo e forma do reembolso", texto: "A devolução é feita em até 30 dias do pedido, por Pix ou transferência. Em compras no cartão, pode ser feito o estorno, e o prazo para aparecer na fatura depende da administradora." },
    { titulo: "Como pedir", texto: `Informe o seu nome completo e o procedimento contratado.\n\n${falar}` },
  ];
  if (endereco === "quem-somos-e-contato") {
    const equipe = d.professionals.filter((p) => p.name).map((p) => `- **${p.name}**${[p.role, p.registry].filter(Boolean).map((x) => `, ${x}`).join("")}`).join("\n");
    return [
      { titulo: "Quem somos", texto: `${c.name}${c.specialty ? ` atua em ${c.specialty}` : ""}${c.city ? `, em ${[c.city, c.state].filter(Boolean).join("/")}` : ""}.${c.tagline ? `\n\n${c.tagline}` : ""}` },
      { titulo: "Dados da empresa", texto: empresa(d) },
      ...(equipe ? [{ titulo: "Equipe", texto: equipe }] : []),
      { titulo: "Fale com a gente", texto: falar },
      { titulo: "Como funciona a cobrança", texto: `Você recebe um orçamento com o preço total, as parcelas e a forma de pagamento antes de contratar. ${c.depositRequired ? "O sinal do agendamento, quando existe, aparece antes da confirmação e é descontado do preço." : "O agendamento pelo site não gera cobrança."}` },
    ];
  }
  return [];
}

/** Página do editor já preenchida com o texto automático, para a clínica mudar o que quiser. */
export function paginaParaEditar(p: PaginaLegal, d: PublicClinicPayload, novoId: (prefixo: string) => string): PaginaDoSite {
  return {
    id: novoId("p"), titulo: p.titulo, endereco: p.endereco, descricao: p.descricao, noMenu: false, publicada: true,
    blocos: secoesLegais(p.endereco, d).map((s) => ({ id: novoId("b"), tipo: "texto", oculto: false, dados: { titulo: s.titulo, texto: s.texto.replace(/\*\*/g, "") } })),
  };
}
