import type { CampoModelo } from "./api";

type Pergunta = CampoModelo;
const p = (id: string, label: string, type: Pergunta["type"], extra: Partial<Pergunta> = {}): Pergunta => ({ id, label, type, ...extra });
const alerta = (id: string, label: string) => p(id, label, "sim_nao", { alerta: true });

/** Perguntas comuns para entrar no modelo com um toque. O id é o mesmo dos modelos que já vêm prontos. */
export const PERGUNTAS_PRONTAS: Array<{ id: string; nome: string; perguntas: Pergunta[] }> = [
  {
    id: "g_saude",
    nome: "Saúde e segurança",
    perguntas: [
      alerta("gestante", "Está grávida ou pode estar?"),
      alerta("amamentando", "Está amamentando?"),
      alerta("alergias", "Tem alguma alergia?"),
      p("alergias_quais", "Quais alergias?", "texto"),
      p("medicamentos", "Medicamentos e suplementos em uso", "paragrafo"),
      alerta("anticoagulante", "Usa anticoagulante, AAS ou anti-inflamatório?"),
      alerta("isotretinoina", "Usou isotretinoína nos últimos 6 meses?"),
      p("condicoes", "Condições de saúde", "multipla", { alerta: true, options: ["Autoimune", "Diabetes", "Pressão alta", "Problema no coração", "Epilepsia", "Marca-passo ou implante metálico", "Trombose", "Câncer em tratamento"] }),
      alerta("queloide", "Tem tendência a queloide?"),
      alerta("herpes", "Já teve herpes na região?"),
      alerta("reacao", "Já teve reação a algum procedimento ou anestésico?"),
    ],
  },
  {
    id: "g_habitos",
    nome: "Hábitos",
    perguntas: [
      p("fumo", "Fuma?", "escolha", { options: ["Não", "Às vezes", "Todo dia"] }),
      p("alcool", "Consome bebida alcoólica?", "escolha", { options: ["Não", "Às vezes", "Toda semana"] }),
      p("agua", "Copos de água por dia", "numero"),
      p("sono", "Horas de sono por noite", "numero"),
      p("atividade", "Atividade física", "texto"),
      p("sol", "Toma sol com frequência?", "sim_nao"),
      p("protetor", "Usa protetor solar?", "escolha", { options: ["Todo dia", "Às vezes", "Não"] }),
    ],
  },
  {
    id: "g_pele",
    nome: "Pele e rosto",
    perguntas: [
      p("fototipo", "Fototipo (Fitzpatrick)", "escolha", { options: ["I", "II", "III", "IV", "V", "VI"] }),
      p("tipo_pele", "Tipo de pele", "escolha", { options: ["Normal", "Seca", "Oleosa", "Mista", "Sensível"] }),
      p("alteracoes_pele", "O que se observa na pele", "multipla", { options: ["Linhas de expressão", "Flacidez", "Manchas ou melasma", "Acne", "Cicatrizes", "Poros dilatados", "Vasinhos", "Olheiras", "Assimetria"] }),
      p("rotina", "Rotina de cuidados com a pele", "paragrafo"),
      alerta("acidos", "Usa ácidos ou retinoides?"),
      p("injetaveis_previos", "Toxina, preenchedor ou fios anteriores (produto e data)", "paragrafo"),
      alerta("permanente", "Tem preenchedor permanente (PMMA, silicone)?"),
    ],
  },
  {
    id: "g_medidas",
    nome: "Medidas do corpo",
    perguntas: [
      p("peso", "Peso (kg)", "numero"),
      p("altura", "Altura (cm)", "numero"),
      p("braco_d", "Braço direito (cm)", "numero"),
      p("braco_e", "Braço esquerdo (cm)", "numero"),
      p("busto", "Busto (cm)", "numero"),
      p("cintura", "Cintura (cm)", "numero"),
      p("abdomen", "Abdômen (cm)", "numero"),
      p("quadril", "Quadril (cm)", "numero"),
      p("coxa_d", "Coxa direita (cm)", "numero"),
      p("coxa_e", "Coxa esquerda (cm)", "numero"),
    ],
  },
  {
    id: "g_cabelo",
    nome: "Cabelo",
    perguntas: [
      p("queda", "Queda de cabelo", "escolha", { options: ["Não", "Leve", "Moderada", "Intensa"] }),
      p("couro", "Couro cabeludo", "multipla", { options: ["Oleoso", "Seco", "Descamação", "Coceira", "Sensibilidade", "Falhas"] }),
      p("familia", "Alguém na família com queda ou calvície?", "sim_nao"),
      p("quimica", "Químicas nos fios (última e quando)", "texto"),
      p("lavagem", "Lavagens por semana", "numero"),
    ],
  },
  {
    id: "g_sessao",
    nome: "Sessão e evolução",
    perguntas: [
      p("sessao", "Sessão número", "numero"),
      p("procedimento", "Procedimento realizado", "texto"),
      p("regioes", "Regiões tratadas", "texto"),
      p("parametros", "Produto, lote ou parâmetros do aparelho", "paragrafo"),
      p("tolerancia", "Como a pessoa tolerou", "escolha", { options: ["Bem", "Com desconforto leve", "Com desconforto forte", "Foi interrompido"] }),
      alerta("intercorrencia", "Houve intercorrência?"),
      p("intercorrencia_qual", "O que aconteceu e o que foi feito", "paragrafo"),
      p("resultado", "Resultado observado", "paragrafo"),
      p("orientacoes", "Orientações dadas", "paragrafo"),
      p("proxima", "Próxima sessão sugerida", "data"),
    ],
  },
  {
    id: "g_objetivo",
    nome: "Queixa e plano",
    perguntas: [
      p("queixa", "O que você gostaria de tratar?", "paragrafo"),
      p("expectativa", "Que resultado espera?", "paragrafo"),
      p("procedimentos", "Procedimentos estéticos anteriores", "paragrafo"),
      p("conduta", "Tratamento indicado", "paragrafo"),
      p("sessoes", "Número de sessões previstas", "numero"),
    ],
  },
];
