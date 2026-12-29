/**
 * Riscos e cuidados que entram no contrato conforme o nome do que foi contratado ({{riscos}}).
 * São os efeitos mais conhecidos de cada família: o responsável técnico revisa e pode mudar em cada contrato.
 */
const FAMILIAS: Array<{ nome: string; busca: RegExp; riscos: string; cuidados: string }> = [
  {
    nome: "Toxina botulínica",
    busca: /toxina|botox(?! capilar)|botulin|harmoniz/,
    riscos: "dor leve, vermelhidão, hematomas, dor de cabeça, assimetria e, mais raramente, queda temporária da pálpebra ou da sobrancelha, visão dupla, fraqueza muscular e dificuldade para engolir. O efeito aparece em alguns dias e é temporário",
    cuidados: "não deitar nem massagear a região nas primeiras horas, evitar exercício intenso no dia e voltar no retorno combinado",
  },
  {
    nome: "Preenchimento",
    busca: /preench|hialuron|harmoniz|skinbooster/,
    riscos: "inchaço, hematomas, dor, assimetria, nódulos, infecção e reação inflamatória tardia. **Complicações raras, porém graves, incluem a obstrução de um vaso sanguíneo, com risco de morte do tecido da pele, perda de visão e AVC, que exige tratamento imediato**",
    cuidados: "não massagear sem orientação, evitar calor e exercício intenso nas primeiras 24 a 48 horas e manter o contato da clínica à mão",
  },
  {
    nome: "Bioestimulador de colágeno",
    busca: /bioestimul|colageno|polilatic|hidroxiapatita/,
    riscos: "inchaço, hematomas, dor, nódulos, irregularidades, infecção e, raramente, obstrução de um vaso sanguíneo, com risco de lesão da pele. O efeito é gradual, ao longo de semanas, e costuma exigir mais de uma sessão",
    cuidados: "fazer a massagem exatamente como orientado, usar protetor solar e comparecer às sessões programadas",
  },
  {
    nome: "Fios",
    busca: /\bfios? (de )?(pdo|sustenta|tracao|polidiox|lisos?|espicul)|lifting com fios?/,
    riscos: "dor, inchaço, hematomas, assimetria, ondulações na pele, fio aparente ou que se desloca, infecção e, raramente, lesão de nervo ou de vaso",
    cuidados: "evitar expressões e movimentos intensos, massagem e pressão na região e não dormir sobre o rosto pelo período orientado",
  },
  {
    nome: "Enzimas e intradermoterapia",
    busca: /enzima|intradermo|mesoterap|lipoliti|lipo de papada/,
    riscos: "dor, ardor, inchaço, hematomas, nódulos, irregularidades, manchas, infecção, alergia e, raramente, ferida ou morte do tecido da pele",
    cuidados: "não coçar nem massagear sem orientação e evitar calor e sol na região",
  },
  {
    nome: "Peeling",
    busca: /peeling/,
    riscos: "ardor, vermelhidão, descamação, inchaço, crostas, manchas claras ou escuras, reativação de herpes, infecção e, raramente, queimadura e cicatriz",
    cuidados: "não arrancar a pele que descama, não se expor ao sol, usar protetor solar e suspender ácidos conforme a orientação",
  },
  {
    nome: "Laser, luz pulsada e depilação a laser",
    busca: /laser|luz pulsada|fotodepil|fotorrejuv/,
    riscos: "dor, vermelhidão, inchaço, crostas, bolhas, queimadura, manchas claras ou escuras, reativação de herpes, cicatriz e, sem proteção adequada, lesão nos olhos. Na depilação, a redução dos pelos é gradual e pode exigir manutenção",
    cuidados: "não se expor ao sol nem se bronzear antes e depois, usar protetor solar e avisar sobre medicamentos que deixam a pele sensível à luz",
  },
  {
    nome: "Microagulhamento",
    busca: /microagulh|dermaroller|drug delivery/,
    riscos: "dor, vermelhidão, pequenos sangramentos, descamação, manchas, reativação de herpes, infecção, reação ao produto aplicado e, raramente, cicatriz",
    cuidados: "não usar maquiagem nem ácidos no período orientado, não se expor ao sol e manter a pele limpa",
  },
  {
    nome: "Criolipólise",
    busca: /crioli/,
    riscos: "dor, vermelhidão, hematomas, inchaço, dormência por semanas, irregularidades, queimadura pelo frio e, raramente, aumento da gordura no local (hiperplasia adiposa paradoxal), que pode exigir cirurgia",
    cuidados: "avisar sobre sensibilidade ao frio ou hérnia na região e informar dor forte ou mudança na cor da pele",
  },
  {
    nome: "Radiofrequência, ultrassom e outros aparelhos",
    busca: /radiofrequ|ultrassom|ultraformer|hifu|eletroter|corrente russa|endermo|cavitac/,
    riscos: "dor, vermelhidão, inchaço, hematomas, dormência temporária, irregularidades e queimadura",
    cuidados: "avisar sobre marca-passo, implante metálico ou gravidez, hidratar a pele e informar qualquer bolha ou dor persistente",
  },
  {
    nome: "Limpeza de pele",
    busca: /limpeza de pele/,
    riscos: "vermelhidão, sensibilidade, pequenas crostas, manchas e, raramente, infecção ou alergia aos produtos",
    cuidados: "não se expor ao sol, usar protetor solar e não espremer a pele",
  },
];

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function riscosDe(nomes: string[]): string {
  const achadas = FAMILIAS.filter((f) => nomes.some((n) => f.busca.test(semAcento(n))));
  const outros = nomes.filter((n) => n.trim() && !FAMILIAS.some((f) => f.busca.test(semAcento(n))));
  return [
    ...achadas.map((f) => `**${f.nome}.** O que pode acontecer: ${f.riscos}. Cuidados: ${f.cuidados}.`),
    ...(outros.length ? [`**Demais serviços (${outros.join(", ")}).** Quando envolverem procedimento, o profissional explica os efeitos, os riscos e os cuidados próprios antes de começar e anota a explicação no prontuário. Sem essa explicação, o procedimento não é feito.`] : []),
  ].join("\n\n");
}
