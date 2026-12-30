/**
 * Modelos que toda clínica recebe na primeira vez, para não começar do zero.
 * São ponto de partida: a clínica revisa com o responsável técnico e o advogado antes de usar.
 */
import { FAMILIAS } from "./procedimentos.mjs";

const c = (id, label, type, extra = {}) => ({ id, label, type, ...extra });
const simNao = (id, label, alerta = false) => c(id, label, "sim_nao", alerta ? { alerta: true } : {});

/** Perguntas das anamneses prontas que são do profissional: não vão no link que o paciente responde. */
export const SO_DA_EQUIPE = new Set(["fototipo", "alteracoes", "avaliacao", "tricoscopia"]);

const SEGURANCA = [
  c("t_seg", "Segurança", "titulo"),
  simNao("gestante", "Está grávida ou pode estar?", true),
  simNao("amamentando", "Está amamentando?", true),
  simNao("alergias", "Tem alguma alergia?", true),
  c("alergias_quais", "Quais alergias?", "texto"),
  c("medicamentos", "Medicamentos e suplementos em uso", "paragrafo"),
  simNao("anticoagulante", "Usa anticoagulante, AAS ou anti-inflamatório?", true),
  simNao("isotretinoina", "Usou isotretinoína nos últimos 6 meses?", true),
];

const PELE = [
  c("fototipo", "Fototipo (Fitzpatrick)", "escolha", { options: ["I", "II", "III", "IV", "V", "VI"] }),
  c("tipo_pele", "Tipo de pele", "escolha", { options: ["Normal", "Seca", "Oleosa", "Mista", "Sensível"] }),
];

const RODAPE = "\n\n{{clinica.cidade}}, {{data.hoje}}.\n\nPaciente: {{paciente.nome}}\nCPF: {{paciente.cpf}}";

const tcle = (name, procedimento, efeitos, cuidados) => ({
  kind: "tcle",
  area: "",
  name,
  fields: [c("regioes", "Regiões tratadas", "texto", { required: true }), c("orientacoes", "Orientações extras", "paragrafo")],
  body: `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO
${procedimento}

Eu, {{paciente.nome}}, CPF {{paciente.cpf}}, nascido(a) em {{paciente.nascimento}}, declaro que recebi de {{profissional.nome}} ({{profissional.registro}}), na {{clinica.nome}}, as explicações sobre o procedimento acima, em linguagem que entendi, e tirei minhas dúvidas.

Regiões tratadas: {{campo.regioes}}

1. O que pode acontecer: ${efeitos}

2. O resultado varia de pessoa para pessoa, não é garantido e pode precisar de retoque ou de novas sessões.

3. Informei minhas alergias, doenças, gravidez ou amamentação, medicamentos em uso e procedimentos anteriores. Sei que esconder uma dessas informações aumenta o risco.

4. Cuidados depois: ${cuidados}

5. Se eu notar dor forte, mudança na cor da pele, alteração na visão, falta de ar, febre ou qualquer reação fora do esperado, devo avisar a clínica na hora e procurar atendimento de urgência.

6. Posso desistir a qualquer momento antes do procedimento, sem prejuízo ao meu atendimento.

Orientações extras: {{campo.orientacoes}}

Li, entendi e autorizo a realização do procedimento.${RODAPE}`,
});

export const MODELOS_INICIAIS = [
  {
    kind: "contrato",
    area: "",
    name: "Contrato de prestação de serviços estéticos",
    fields: [
      c("servicos", "Serviços contratados", "paragrafo", { required: true }),
      c("valor", "Valor total", "texto", { required: true }),
      c("pagamento", "Forma de pagamento", "texto", { required: true }),
      c("validade", "Prazo para usar as sessões", "texto"),
    ],
    body: `CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS

CONTRATADA: {{clinica.nome}}, CNPJ {{clinica.cnpj}}, {{clinica.endereco}}.
CONTRATANTE: {{paciente.nome}}, CPF {{paciente.cpf}}, telefone {{paciente.telefone}}, {{paciente.endereco}}.

1. OBJETO. A contratada prestará os seguintes serviços: {{campo.servicos}}

2. VALOR E PAGAMENTO. Valor total de {{campo.valor}}, pago da seguinte forma: {{campo.pagamento}}.

3. PRAZO. As sessões contratadas devem ser usadas em: {{campo.validade}}.

4. AGENDAMENTO. Remarcações devem ser avisadas com antecedência, conforme a política informada pela clínica.

5. RESULTADO. Os procedimentos dependem da resposta de cada organismo. A contratada se compromete com a técnica e os cuidados adequados, e não com um resultado específico.

6. DESISTÊNCIA. As regras de cancelamento e devolução seguem o Código de Defesa do Consumidor.

7. DADOS PESSOAIS. Os dados e as imagens do contratante são usados para o atendimento, conforme a Lei 13.709/2018 (LGPD). O uso de imagem em divulgação depende de autorização separada.${RODAPE}`,
  },
  tcle("TCLE · Toxina botulínica", "Aplicação de toxina botulínica", "dor leve na aplicação, vermelhidão, pequenos hematomas, dor de cabeça, assimetria e, mais raramente, queda temporária da pálpebra ou da sobrancelha. O efeito aparece em alguns dias e é temporário.", "não deitar nem massagear a região nas primeiras horas, evitar exercício intenso no dia e voltar no retorno combinado."),
  tcle("TCLE · Preenchimento com ácido hialurônico", "Preenchimento com ácido hialurônico", "inchaço, hematomas, dor, assimetria, nódulos e infecção. Complicações raras, porém graves, incluem a obstrução de um vaso sanguíneo, com risco de lesão da pele e de perda de visão, que exige tratamento imediato.", "não massagear sem orientação, evitar calor e exercício intenso nas primeiras 24 a 48 horas e manter o contato da clínica à mão."),
  tcle("TCLE · Bioestimulador de colágeno", "Aplicação de bioestimulador de colágeno", "inchaço, hematomas, dor, nódulos e irregularidades. O efeito é gradual, ao longo de semanas, e costuma exigir mais de uma sessão.", "fazer a massagem exatamente como orientado, usar protetor solar e comparecer às sessões programadas."),
  {
    kind: "tcle",
    area: "",
    name: "Autorização de uso de imagem",
    fields: [
      c("finalidade", "Onde as fotos podem ser usadas", "escolha", { options: ["Somente na minha ficha", "Na ficha e em apresentações para profissionais", "Na ficha e nas redes sociais da clínica"], required: true }),
      c("rosto", "Meu rosto pode aparecer de forma identificável?", "sim_nao", { required: true }),
    ],
    body: `AUTORIZAÇÃO DE USO DE IMAGEM

Eu, {{paciente.nome}}, CPF {{paciente.cpf}}, autorizo a {{clinica.nome}} a fotografar as áreas tratadas, antes e depois dos procedimentos.

Onde as fotos podem ser usadas: {{campo.finalidade}}
Meu rosto pode aparecer de forma identificável: {{campo.rosto}}

A autorização é gratuita. Posso cancelar a qualquer momento, por escrito, e a clínica deixará de usar as imagens em divulgação a partir daí.${RODAPE}`,
  },
  {
    kind: "anamnese",
    area: "clinica",
    name: "Anamnese clínica",
    body: "",
    fields: [
      c("queixa", "O que você gostaria de tratar?", "paragrafo", { required: true }),
      c("expectativa", "Que resultado espera?", "paragrafo"),
      ...SEGURANCA,
      c("t_hist", "Histórico", "titulo"),
      c("condicoes", "Condições de saúde", "multipla", { alerta: true, options: ["Autoimune", "Diabetes", "Pressão alta", "Problema no coração", "Epilepsia", "Marca-passo ou implante metálico", "Trombose", "Câncer em tratamento"] }),
      simNao("queloide", "Tem tendência a queloide?", true),
      simNao("herpes", "Já teve herpes na região?", true),
      c("procedimentos", "Procedimentos estéticos anteriores", "paragrafo"),
      simNao("reacao", "Já teve reação a algum procedimento ou anestésico?", true),
      c("t_hab", "Hábitos", "titulo"),
      c("fumo", "Fuma?", "escolha", { options: ["Não", "Às vezes", "Todo dia"] }),
      c("agua", "Copos de água por dia", "numero"),
      c("atividade", "Atividade física", "texto"),
    ],
  },
  {
    kind: "anamnese",
    area: "facial",
    name: "Anamnese facial",
    body: "",
    fields: [
      c("queixa", "Principal incômodo no rosto", "paragrafo", { required: true }),
      ...PELE,
      c("alteracoes", "O que se observa", "multipla", { options: ["Linhas de expressão", "Flacidez", "Manchas ou melasma", "Acne", "Cicatrizes", "Poros dilatados", "Vasinhos", "Olheiras", "Assimetria"] }),
      c("rotina", "Rotina de cuidados com a pele", "paragrafo"),
      c("protetor", "Usa protetor solar?", "escolha", { options: ["Todo dia", "Às vezes", "Não"] }),
      simNao("acidos", "Usa ácidos ou retinoides?", true),
      c("injetaveis_previos", "Toxina, preenchedor ou fios anteriores (produto e data)", "paragrafo"),
      simNao("permanente", "Tem preenchedor permanente (PMMA, silicone)?", true),
      ...SEGURANCA,
      c("avaliacao", "Avaliação do profissional", "paragrafo"),
    ],
  },
  {
    kind: "anamnese",
    area: "capilar",
    name: "Anamnese capilar",
    body: "",
    fields: [
      c("queixa", "Principal queixa capilar", "paragrafo", { required: true }),
      c("inicio", "Quando começou?", "texto"),
      c("queda", "Queda de cabelo", "escolha", { options: ["Não", "Leve", "Moderada", "Intensa"] }),
      c("couro", "Couro cabeludo", "multipla", { options: ["Oleoso", "Seco", "Descamação", "Coceira", "Sensibilidade", "Falhas"] }),
      c("familia", "Alguém na família com queda ou calvície?", "sim_nao"),
      c("quimica", "Químicas nos fios (última e quando)", "texto"),
      c("lavagem", "Lavagens por semana", "numero"),
      c("eventos", "Últimos 6 meses", "multipla", { options: ["Parto", "Cirurgia", "Dieta restritiva", "Estresse intenso", "Febre alta"] }),
      ...SEGURANCA,
      c("tricoscopia", "Avaliação ou tricoscopia", "paragrafo"),
    ],
  },
  {
    kind: "anamnese",
    area: "corporal",
    name: "Anamnese corporal",
    body: "",
    fields: [
      c("queixa", "Área e incômodo principal", "paragrafo", { required: true }),
      c("peso", "Peso (kg)", "numero"),
      c("altura", "Altura (cm)", "numero"),
      c("cintura", "Cintura (cm)", "numero"),
      c("abdomen", "Abdômen (cm)", "numero"),
      c("quadril", "Quadril (cm)", "numero"),
      c("coxa_d", "Coxa direita (cm)", "numero"),
      c("coxa_e", "Coxa esquerda (cm)", "numero"),
      c("alteracoes", "O que se observa", "multipla", { options: ["Gordura localizada", "Flacidez", "Celulite", "Estrias", "Retenção de líquido", "Cicatriz"] }),
      simNao("cirurgia", "Fez cirurgia na região?", true),
      simNao("metal", "Tem marca-passo, DIU de cobre ou implante metálico?", true),
      simNao("trombose", "Já teve trombose?", true),
      ...SEGURANCA,
      c("avaliacao", "Avaliação do profissional", "paragrafo"),
    ],
  },
];

/** Segundo pacote: avaliação, evolução e o contrato que se completa com a venda. */
export const MODELOS_FICHAS = [
  {
    kind: "avaliacao",
    area: "facial",
    name: "Avaliação facial",
    body: "",
    fields: [
      ...PELE,
      c("alteracoes", "O que se observa", "multipla", { options: ["Linhas de expressão", "Flacidez", "Manchas ou melasma", "Acne", "Cicatrizes", "Poros dilatados", "Vasinhos", "Olheiras", "Assimetria"] }),
      c("grau_rugas", "Rugas", "escolha", { options: ["Ausentes", "Só com movimento", "Leves em repouso", "Profundas em repouso"] }),
      c("regioes", "Regiões a tratar", "texto", { required: true }),
      c("conduta", "Tratamento indicado", "paragrafo", { required: true }),
      c("sessoes", "Número de sessões previstas", "numero"),
    ],
  },
  {
    kind: "avaliacao",
    area: "corporal",
    name: "Avaliação corporal com medidas",
    body: "",
    fields: [
      c("t_med", "Medidas", "titulo"),
      c("peso", "Peso (kg)", "numero"),
      c("altura", "Altura (cm)", "numero"),
      c("braco_d", "Braço direito (cm)", "numero"),
      c("braco_e", "Braço esquerdo (cm)", "numero"),
      c("cintura", "Cintura (cm)", "numero"),
      c("abdomen", "Abdômen (cm)", "numero"),
      c("quadril", "Quadril (cm)", "numero"),
      c("coxa_d", "Coxa direita (cm)", "numero"),
      c("coxa_e", "Coxa esquerda (cm)", "numero"),
      c("t_obs", "Avaliação", "titulo"),
      c("alteracoes", "O que se observa", "multipla", { options: ["Gordura localizada", "Flacidez", "Celulite", "Estrias", "Retenção de líquido", "Cicatriz"] }),
      c("conduta", "Tratamento indicado", "paragrafo"),
    ],
  },
  {
    kind: "evolucao",
    area: "clinica",
    name: "Evolução da sessão",
    body: "",
    fields: [
      c("sessao", "Sessão número", "numero"),
      c("procedimento", "Procedimento realizado", "texto", { required: true }),
      c("regioes", "Regiões tratadas", "texto"),
      c("parametros", "Produto, lote ou parâmetros do aparelho", "paragrafo"),
      c("tolerancia", "Como a pessoa tolerou", "escolha", { options: ["Bem", "Com desconforto leve", "Com desconforto forte", "Foi interrompido"] }),
      simNao("intercorrencia", "Houve intercorrência?", true),
      c("intercorrencia_qual", "O que aconteceu e o que foi feito", "paragrafo"),
      c("resultado", "Resultado observado", "paragrafo"),
      c("orientacoes", "Orientações dadas", "paragrafo"),
      c("proxima", "Próxima sessão sugerida", "data"),
    ],
  },
  {
    kind: "evolucao",
    area: "clinica",
    name: "Evolução do retorno",
    body: "",
    fields: [
      c("dias", "Dias desde o procedimento", "numero"),
      c("satisfacao", "Satisfação da pessoa", "escolha", { options: ["Muito satisfeita", "Satisfeita", "Pouco satisfeita", "Insatisfeita"] }),
      c("sinais", "Sinais encontrados", "multipla", { options: ["Inchaço", "Hematoma", "Dor", "Nódulo", "Assimetria", "Vermelhidão", "Sinal de infecção"], alerta: true }),
      c("resultado", "Resultado observado", "paragrafo", { required: true }),
      simNao("retoque", "Precisa de retoque?"),
      c("conduta", "Conduta", "paragrafo"),
    ],
  },
  {
    kind: "contrato",
    area: "",
    name: "Contrato com os dados da venda",
    fields: [],
    body: `CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS

CONTRATADA: {{clinica.razao_social}}, CNPJ {{clinica.cnpj}}, {{clinica.endereco}}.
CONTRATANTE: {{paciente.nome}}, CPF {{paciente.cpf}}, telefone {{paciente.telefone}}, {{paciente.endereco}}.

1. OBJETO. A contratada prestará ou entregará o que foi contratado em {{venda.data}}:
{{venda.itens}}

2. VALOR E PAGAMENTO. Valor total de {{venda.valor}}. Desconto: {{venda.desconto}}. Pagamento: {{venda.pagamento}}.

3. PRAZO. Validade para usar as sessões contratadas: {{venda.validade}}.

4. AGENDAMENTO. Remarcações devem ser avisadas com antecedência, conforme a política informada pela clínica.

5. RESULTADO. Os procedimentos dependem da resposta de cada organismo. A contratada se compromete com a técnica e os cuidados adequados, e não com um resultado específico.

6. DESISTÊNCIA. As regras de cancelamento e devolução seguem o Código de Defesa do Consumidor.

7. DADOS PESSOAIS. Os dados e as imagens do contratante são usados para o atendimento, conforme a Lei 13.709/2018 (LGPD). O uso de imagem em divulgação depende de autorização separada.${RODAPE}`,
  },
];

/** Um termo para cada família que o primeiro pacote não tinha. Quem já escreveu o seu fica só com ele (modelos.mjs). */
const semMarca = (t) => t.replace(/\*\*/g, "");
export const MODELOS_TERMOS = FAMILIAS.filter((f) => !MODELOS_INICIAIS.some((m) => m.kind === "tcle" && f.busca.test(m.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())))
  .map((f) => ({ ...tcle(`TCLE · ${f.nome}`, f.nome, `${semMarca(f.riscos)}.`, `${semMarca(f.cuidados)}.`), busca: f.busca }));
