import type { Tercio, ZonaId } from './zonas-ids';

// Catálogo de “Estética facial”: qué es cada zona y qué se puede hacer en ella.
// Puede acabar en una clínica real, así que los rangos son conservadores, no se prometen resultados ni se dan precios
// y se usan nombres genéricos, nunca marcas. Las fichas se comparten entre zonas para poder preguntar “¿dónde se usa esto?”.

/** cómo de invasivo es: 1 sin agujas ni cortes · 2 mínimamente invasivo (agujas, cánulas, hilos) · 3 cirugía */
export type Intensidad = 1 | 2 | 3;
export type Tipo =
  | 'neuromodulador'
  | 'relleno'
  | 'bioestimulador'
  | 'laser'
  | 'aparatologia'
  | 'peeling'
  | 'hilos'
  | 'mesoterapia'
  | 'cirugia'
  | 'cuidado';

/** lo que es un tratamiento en general, sea cual sea la zona */
export interface Ficha {
  nombre: string; // “Toxina botulínica”
  tipo: Tipo;
  intensidad: Intensidad;
  descripcion: string; // 2-3 frases: qué es y cómo actúa
  precauciones: string; // contraindicaciones y efectos adversos habituales, breve
}

/** cómo se usa un tratamiento en una zona concreta */
export interface Uso {
  ficha: string; // clave de FICHAS
  para: string; // 1-2 frases: qué consigue AQUÍ
  sesiones: string; // “1 sesión”, “3–4 sesiones, una al mes”
  dura: string; // duración del efecto: “4–6 meses”, “permanente”, “12–18 meses”
  recuperacion: string; // “Inmediata”, “2–3 días de rojez”, “7–10 días”
  destacado?: boolean; // el tratamiento de referencia en la zona (como mucho 2 por zona)
}

export interface Zona {
  id: ZonaId;
  nombre: string; // nombre de a pie: “Patas de gallo”
  tecnico: string; // nombre técnico: “Región periorbitaria lateral”
  tercio: Tercio;
  resumen: string; // 1-2 frases de qué es y qué suele preocupar
  preocupaciones: string[]; // 3-5 motivos de consulta típicos
  anatomia: string[]; // 2-5 músculos/estructuras relevantes (“Orbicular de los ojos”, “Bolsa grasa malar”)
  usos: Uso[]; // 3-7 tratamientos, de menos a más invasivo
  nota?: string; // precaución clínica específica de la zona, si la hay (p. ej. riesgo vascular en entrecejo y nariz)
}

// Ordenadas de menos a más invasivas, igual que se listan en cada zona.
export const FICHAS: Record<string, Ficha> = {
  // ── Sin agujas ni cortes ──
  'cuidado-dermocosmetico': {
    nombre: 'Cuidado dermocosmético',
    tipo: 'cuidado',
    intensidad: 1,
    descripcion:
      'Rotina diária orientada por um profissional: fotoproteção, retinoides, antioxidantes e clareadores conforme a pele. É a base de qualquer tratamento e melhora aos poucos a textura, as manchas e as rugas finas.',
    precauciones:
      'Os retinoides podem irritar no começo e não são usados na gravidez. Sem fotoproteção diária, o resultado de qualquer tratamento dura menos.',
  },
  'tratamiento-alopecia': {
    nombre: 'Tratamento medicamentoso da alopecia',
    tipo: 'cuidado',
    intensidad: 1,
    descripcion:
      'Medicação tópica ou oral (minoxidil, antiandrógenos como a finasterida) para frear a queda e recuperar densidade na alopecia androgenética. O minoxidil oral em dose baixa é de uso comum, mas fora da bula.',
    precauciones:
      'Exige diagnóstico e receita médica. Pode haver mais queda nas primeiras semanas, pelos no rosto ou efeitos hormonais, conforme o medicamento; os antiandrógenos não são usados em mulheres que possam engravidar.',
  },
  'ferula-descarga': {
    nombre: 'Placa de mordida e fisioterapia',
    tipo: 'cuidado',
    intensidad: 1,
    descripcion:
      'Placa noturna feita sob medida pelo dentista e exercícios ou fisioterapia da articulação temporomandibular. Protege os dentes e reduz a sobrecarga muscular do bruxismo.',
    precauciones:
      'Não reduz o tamanho do músculo. Se houver dor na articulação, estalos ou limitação para abrir a boca, convém avaliação odontológica ou bucomaxilofacial.',
  },
  'peeling-quimico': {
    nombre: 'Peeling químico',
    tipo: 'peeling',
    intensidad: 1,
    descripcion:
      'Aplicação de ácidos (glicólico, salicílico, mandélico, tricloroacético…) que renovam as camadas superficiais da pele. Os superficiais melhoram luminosidade e manchas; os médios e profundos, rugas finas e textura.',
    precauciones:
      'Risco de manchas após a inflamação, sobretudo em peles escuras ou com sol. Fotoproteção rigorosa; se houver herpes labial recorrente, avalia-se profilaxia. Os profundos exigem controle médico próximo.',
  },
  ipl: {
    nombre: 'Luz intensa pulsada (LIP)',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Luz de amplo espectro que age sobre o pigmento e os vasos superficiais. Trata manchas solares, vermelhidão difusa e pequenos vasinhos (telangiectasias).',
    precauciones:
      'Não se usa em pele bronzeada nem em fototipos escuros, por risco de queimaduras e manchas. Antes de tratar uma mancha, convém que um médico a avalie.',
  },
  radiofrecuencia: {
    nombre: 'Radiofrequência',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Aquece de forma controlada a derme para contrair o colágeno e estimular a formação de colágeno novo. Dá firmeza discreta e progressiva.',
    precauciones:
      'Efeito moderado e variável. Não se aplica sobre marca-passo, implantes metálicos na região nem na gravidez; mal aplicada pode queimar.',
  },
  hifu: {
    nombre: 'Ultrassom microfocado (HIFU)',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Ultrassom que concentra calor em pontos profundos (até a camada muscular superficial, o SMAS) sem lesar a superfície. Produz retração e firmeza leves, percebidas em 2–3 meses.',
    precauciones:
      'Pode doer durante a sessão. Risco pouco frequente de queimaduras, inchaço ou dormência passageira por irritação de nervos. Indicado em flacidez leve a moderada.',
  },
  criolipolisis: {
    nombre: 'Criolipólise',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Resfria de forma controlada a gordura localizada para que parte das células seja destruída e eliminada pelo corpo em semanas. Reduz um acúmulo de gordura pequeno e bem delimitado.',
    precauciones:
      'Dormência e sensibilidade por dias ou semanas. Raramente surge um aumento paradoxal da gordura tratada. Não serve para flacidez nem para emagrecer.',
  },

  // ── Agujas, cánulas e hilos ──
  'toxina-botulinica': {
    nombre: 'Toxina botulínica tipo A',
    tipo: 'neuromodulador',
    intensidad: 2,
    descripcion:
      'Neuromodulador que relaxa temporariamente o músculo injetado e suaviza as rugas que ele produz ao se mover. Glabela, pés de galinha e testa costumam constar em bula, conforme a marca; nas demais regiões o uso é comum, mas fora da bula.',
    precauciones:
      'Contraindicada na gravidez, na amamentação e em doenças neuromusculares (como a miastenia). Pode haver pequenos hematomas, dor de cabeça ou, se difundir, queda passageira da sobrancelha ou da pálpebra. O efeito começa em 3–7 dias e é máximo em 2 semanas.',
  },
  'acido-hialuronico': {
    nombre: 'Ácido hialurônico (preenchimento)',
    tipo: 'relleno',
    intensidad: 2,
    descripcion:
      'Gel reticulado reabsorvível que repõe volume, dá sustentação ou contorna, conforme a densidade e o plano em que é colocado. É injetado com agulha ou cânula e pode ser dissolvido com hialuronidase, se preciso.',
    precauciones:
      'Inchaço e hematomas são frequentes nos primeiros dias. Complicação rara, mas grave: oclusão de um vaso (necrose da pele e, muito excepcionalmente, perda de visão). Pode haver nódulos ou inflamação tardia. Não usar na gravidez, na amamentação nem com infecção ativa na região.',
  },
  'hidroxiapatita-calcica': {
    nombre: 'Hidroxiapatita de cálcio',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Microesferas em gel que dão sustentação imediata e estimulam a formação de colágeno próprio. Sem diluir, projeta e define (mandíbula, queixo, maçã do rosto); diluída, melhora a firmeza da pele.',
    precauciones:
      'Não se dissolve com hialuronidase. Não se usa nos lábios nem ao redor dos olhos, por risco de nódulos. Mesmos riscos vasculares de qualquer preenchedor.',
  },
  'acido-polilactico': {
    nombre: 'Ácido polilático',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Bioestimulador que não preenche na hora: induz colágeno ao longo de semanas e repõe volume de forma gradual e difusa. Útil na perda global de volume e na flacidez leve.',
    precauciones:
      'Exige várias sessões e massagem nos dias seguintes. Risco de pápulas ou nódulos se for mal reconstituído ou mal aplicado. Não usar nos lábios nem ao redor dos olhos.',
  },
  polinucleotidos: {
    nombre: 'Polinucleotídeos',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Fragmentos purificados de DNA injetados na derme para melhorar a hidratação, a espessura e a elasticidade da pele. Não dão volume; usados sobretudo em peles finas, como ao redor dos olhos e no pescoço.',
    precauciones:
      'Pequenas pápulas e algum hematoma por 1–3 dias. As evidências ainda estão crescendo. Evitar em alergia a peixe (costumam vir de truta ou salmão), gravidez e amamentação.',
  },
  mesoterapia: {
    nombre: 'Mesoterapia',
    tipo: 'mesoterapia',
    intensidad: 2,
    descripcion:
      'Microinjeções superficiais de substâncias ativas: ácido hialurônico não reticulado e vitaminas na pele ou no lábio, ou medicamentos e complexos revitalizantes no couro cabeludo. Melhora a hidratação e a qualidade da pele ou do cabelo.',
    precauciones:
      'Pequenos hematomas e incômodo. O resultado depende muito do que é injetado; só produtos com registro na Anvisa para uso injetável e em local licenciado.',
  },
  prp: {
    nombre: 'Plasma rico em plaquetas (PRP)',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Colhe-se sangue, concentra-se o plasma com plaquetas e ele é reinjetado. Os fatores de crescimento liberados estimulam o folículo piloso e a regeneração da pele.',
    precauciones:
      'Resultados variáveis conforme a técnica de obtenção. Não usar em distúrbios de coagulação, anemia nem infecção ativa. Inchaço e hematomas leves. No Brasil, confira antes as regras da Anvisa e do seu conselho.',
  },
  'hilos-pdo': {
    nombre: 'Fios de sustentação de PDO',
    tipo: 'hilos',
    intensidad: 2,
    descripcion:
      'Fios reabsorvíveis de polidioxanona colocados sob a pele com uma cânula. Os espiculados reposicionam levemente os tecidos; os lisos estimulam colágeno. O fio é reabsorvido em cerca de 6–8 meses.',
    precauciones:
      'Inchaço, hematomas, incômodo ao gesticular e covinhas passageiras. Raramente infecção, saída do fio ou assimetrias. Efeito discreto em flacidez acentuada.',
  },
  'microagujas-radiofrecuencia': {
    nombre: 'Microagulhamento com radiofrequência',
    tipo: 'aparatologia',
    intensidad: 2,
    descripcion:
      'Microagulhas que liberam radiofrequência dentro da derme. Firma a pele e melhora textura, poros e cicatrizes de acne, com menos risco de manchas que os lasers ablativos.',
    precauciones:
      'Vermelhidão, inchaço e marcas pontuais por alguns dias. Baixo risco de manchas pós-inflamatórias. Não usar com acne ativa, infecção nem na gravidez.',
  },
  'laser-co2': {
    nombre: 'Laser de CO₂ fracionado',
    tipo: 'laser',
    intensidad: 2,
    descripcion:
      'Laser ablativo que cria colunas microscópicas de pele vaporizada cercadas de pele sã. Ao cicatrizar, renova a superfície e retrai a pele: rugas finas, textura, cicatrizes e manchas.',
    precauciones:
      'Recuperação com crostas e vermelhidão que pode durar semanas. Risco de manchas em fototipos altos e de herpes (profilaxia se houver histórico). Não usar com bronzeado, isotretinoína recente nem infecção.',
  },
  'acido-desoxicolico': {
    nombre: 'Lipólise química com ácido desoxicólico',
    tipo: 'mesoterapia',
    intensidad: 2,
    descripcion:
      'Injeções de ácido desoxicólico que destroem as células de gordura de forma permanente. O uso mais estudado é na gordura submentoniana (papada); confira o registro do produto na Anvisa.',
    precauciones:
      'Inflamação, dor e dormência marcantes por 1–2 semanas. Pode lesar de forma passageira o nervo marginal da mandíbula (sorriso assimétrico). Não usar com flacidez acentuada nem bócio.',
  },

  // ── Cirugía ──
  blefaroplastia: {
    nombre: 'Blefaroplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirurgia das pálpebras. Na superior retira-se o excesso de pele (e, se preciso, um pouco de gordura); na inferior tratam-se as bolsas, muitas vezes por dentro da pálpebra (via transconjuntival).',
    precauciones:
      'Hematomas e inflamação por 1–2 semanas, olho seco passageiro. Riscos pouco frequentes: assimetrias, fechamento incompleto ou retração da pálpebra inferior. Exige avaliação oftalmológica se houver olho seco ou queda real da pálpebra.',
  },
  rinoplastia: {
    nombre: 'Rinoplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirurgia que modifica ossos e cartilagens do nariz para reduzir, corrigir ou projetar e, quando é o caso, melhorar a respiração (rinosseptoplastia). É a única opção para reduzir o tamanho.',
    precauciones:
      'Anestesia geral, tala por cerca de 7 dias e inchaço que leva meses para sumir de todo (sobretudo na ponta). Uma pequena parte precisa de retoque.',
  },
  otoplastia: {
    nombre: 'Otoplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirurgia que remodela a cartilagem para aproximar e dar forma às orelhas de abano. A cicatriz fica escondida atrás.',
    precauciones:
      'Curativo nos primeiros dias e faixa à noite por semanas. Riscos pouco frequentes: hematoma, assimetria ou a orelha voltar a se afastar um pouco.',
  },
  lobuloplastia: {
    nombre: 'Lobuloplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Pequena cirurgia com anestesia local que repara o lóbulo rasgado ou alargado, ou reduz um lóbulo grande. Dura cerca de 30–60 minutos.',
    precauciones:
      'Cicatriz fina no lóbulo. É preciso esperar que amadureça antes de furar de novo. Risco de cicatriz espessa (queloide) em pessoas predispostas.',
  },
  'lifting-cejas': {
    nombre: 'Lifting de sobrancelhas',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Elevação cirúrgica da sobrancelha, inteira ou só da cauda, por via endoscópica, temporal ou com incisões junto ao cabelo. Corrige a sobrancelha caída que pesa sobre a pálpebra.',
    precauciones:
      'Inflamação e hematomas por 1–2 semanas. Risco de dormência na testa, assimetrias ou alopecia na cicatriz. Às vezes é combinado com blefaroplastia.',
  },
  'lifting-labio': {
    nombre: 'Lifting do lábio superior (lip lift)',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Retira-se uma faixa de pele logo abaixo do nariz para encurtar um lábio superior longo, mostrar mais vermelhão e um pouco dos dentes ao falar. A mudança é permanente.',
    precauciones:
      'Cicatriz na base do nariz que pode levar meses para clarear. Risco de cicatriz visível ou elevação excessiva. Não substitui o preenchimento se o que falta é volume.',
  },
  mentoplastia: {
    nombre: 'Mentoplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirurgia para aumentar ou reposicionar o queixo com um implante ou cortando e avançando o osso (genioplastia). Dá mudanças de projeção que os preenchedores não alcançam.',
    precauciones:
      'Inflamação por 2–3 semanas e dormência temporária do lábio inferior. Riscos pouco frequentes: deslocamento ou infecção do implante, assimetria.',
  },
  lipofilling: {
    nombre: 'Lipoenxertia (enxerto de gordura)',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Retira-se gordura própria (abdome, coxas), ela é processada e injetada no rosto para repor volume. Além de preencher, melhora a qualidade da pele tratada.',
    precauciones:
      'Parte da gordura é reabsorvida (muitas vezes 30–50 %) e pode precisar de retoque. Inflamação por 1–2 semanas no rosto e na área doadora. Risco de irregularidades e, como em qualquer injeção, vascular.',
  },
  'injerto-capilar': {
    nombre: 'Transplante capilar (FUE)',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Retiram-se unidades foliculares da nuca, resistentes à alopecia, e elas são implantadas nas áreas sem cabelo. O fio transplantado conserva essa resistência.',
    precauciones:
      'Exige área doadora suficiente e alopecia estável. Crostas por alguns dias e queda temporária do fio implantado antes de voltar a crescer. É preciso continuar tratando a alopecia do cabelo original.',
  },
  'liposuccion-submentoniana': {
    nombre: 'Lipoaspiração submentoniana',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Aspiração da gordura sob o queixo por incisões mínimas, normalmente com anestesia local. Elimina a gordura de forma definitiva se o peso for mantido.',
    precauciones:
      'Inflamação e faixa compressiva por alguns dias. Se a pele for pouco elástica, pode ficar flácida. Riscos pouco frequentes: irregularidades ou lesão passageira do nervo marginal.',
  },
  'lifting-cervicofacial': {
    nombre: 'Lifting cervicofacial',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirurgia que reposiciona a camada muscular profunda (SMAS) e o platisma e retira o excesso de pele da parte inferior do rosto e do pescoço. É o tratamento de referência da flacidez acentuada.',
    precauciones:
      'Anestesia geral ou sedação, drenos e 2–3 semanas de inflamação e hematomas. Riscos: hematoma, cicatrizes, lesão de ramos do nervo facial (quase sempre passageira). O envelhecimento continua depois.',
  },
};

export const ZONAS: Record<ZonaId, Zona> = {
  // ── Cabeza ──
  'cuero-cabelludo': {
    id: 'cuero-cabelludo',
    nombre: 'Couro cabeludo',
    tecnico: 'Couro cabeludo (região frontoparietal e coroa)',
    tercio: 'cabeza',
    resumen:
      'A pele que sustenta o cabelo. A queixa mais comum é a perda de densidade, por alopecia androgenética ou por quedas temporárias após estresse, parto ou doença.',
    preocupaciones: [
      'Perda de densidade ou cabelo mais fino',
      'Entradas ou coroa rarefeita',
      'Queda intensa temporária (eflúvio)',
      'Couro cabeludo oleoso, com coceira ou descamação',
    ],
    anatomia: ['Folículo piloso', 'Gálea aponeurótica', 'Músculo occipitofrontal'],
    usos: [
      {
        ficha: 'tratamiento-alopecia',
        para: 'Freia a miniaturização do folículo e pode recuperar densidade na alopecia androgenética. É a base sobre a qual se somam os demais tratamentos.',
        sesiones: 'Tratamento diário contínuo',
        dura: 'Enquanto for mantido; ao parar, perde-se o ganho',
        recuperacion: 'Imediata',
        destacado: true,
      },
      {
        ficha: 'mesoterapia',
        para: 'Microinjeções de medicamentos (como minoxidil ou dutasterida, fora da bula) ou complexos revitalizantes para reforçar o tratamento.',
        sesiones: '4–6 sessões a cada 2–4 semanas',
        dura: '4–6 meses; exige manutenção',
        recuperacion: 'Imediata; incômodo leve por 1 dia',
      },
      {
        ficha: 'prp',
        para: 'Estimula o folículo e pode melhorar a densidade como complemento do tratamento médico.',
        sesiones: '3–4 sessões, uma por mês',
        dura: '6–12 meses; manutenção 1–2 vezes ao ano',
        recuperacion: 'Imediata; incômodo leve por 1–2 dias',
        destacado: true,
      },
      {
        ficha: 'injerto-capilar',
        para: 'Repovoar entradas ou coroa quando a alopecia está estável e há área doadora suficiente.',
        sesiones: '1 cirurgia',
        dura: 'Permanente para o fio implantado; resultado final em 12 meses',
        recuperacion: '7–10 dias de crostas; queda temporária do fio implantado',
      },
    ],
    nota: 'Antes de tratar é preciso um diagnóstico (exame com tricoscopia e, se for o caso, exames de sangue): nem toda queda é androgenética, e algumas alopecias inflamatórias ou cicatriciais exigem tratamento dermatológico específico.',
  },

  // ── Tercio superior ──
  frente: {
    id: 'frente',
    nombre: 'Testa',
    tecnico: 'Região frontal',
    tercio: 'superior',
    resumen:
      'Região das rugas horizontais que surgem ao levantar as sobrancelhas. Com os anos, elas ficam marcadas também em repouso e a pele perde qualidade.',
    preocupaciones: [
      'Rugas horizontais ao gesticular',
      'Rugas marcadas em repouso',
      'Manchas e textura irregular',
      'Testa alta ou sobrancelhas que desceram',
    ],
    anatomia: [
      'Músculo frontal',
      'Artérias supratroclear e supraorbital',
      'Nervo supraorbital',
    ],
    usos: [
      {
        ficha: 'peeling-quimico',
        para: 'Melhora a luminosidade, as manchas e as rugas mais finas da testa.',
        sesiones: '4–6 sessões a cada 2–4 semanas (superficial)',
        dura: '3–6 meses; manutenção periódica',
        recuperacion: '2–5 dias de descamação',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Suaviza as rugas horizontais de expressão. Costuma constar em bula; a dose é ajustada com cuidado porque o frontal é o músculo que eleva as sobrancelhas.',
        sesiones: '1 sessão; revisão em 2 semanas',
        dura: '3–4 meses',
        recuperacion: 'Imediata; pequenas pápulas por 15–30 minutos',
        destacado: true,
      },
      {
        ficha: 'laser-co2',
        para: 'Rugas que ficam marcadas em repouso e textura de pele envelhecida pelo sol.',
        sesiones: '1–2 sessões com intervalo de 2–3 meses',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '5–10 dias de crostas; vermelhidão por 3–6 semanas',
      },
      {
        ficha: 'lifting-cejas',
        para: 'Eleva sobrancelhas caídas e suaviza a testa por via endoscópica quando a descida é real e acentuada.',
        sesiones: '1 cirurgia',
        dura: 'Duradouro (anos)',
        recuperacion: '10–14 dias de inflamação',
      },
    ],
    nota: 'Toxina na testa sem avaliar sobrancelhas e pálpebras pode fazer a sobrancelha descer e dar sensação de pálpebra pesada; se já houver queda, a dose é usada com muita prudência ou trata-se antes a glabela. Preenchedores na testa são de alto risco vascular e ficam reservados a mãos muito experientes.',
  },

  sienes: {
    id: 'sienes',
    nombre: 'Têmporas',
    tecnico: 'Região temporal',
    tercio: 'superior',
    resumen:
      'A depressão dos lados da testa. Com a idade ou após perder peso ela afunda, o rosto ganha forma de “ampulheta” e transmite cansaço.',
    preocupaciones: [
      'Têmporas fundas',
      'Aspecto cansado ou abatido',
      'Cauda da sobrancelha caída por falta de sustentação',
      'Contorno do terço superior irregular',
    ],
    anatomia: [
      'Músculo temporal',
      'Fáscia temporal',
      'Artéria temporal superficial',
      'Veia temporal média',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Repõe o volume perdido com resultado imediato e reversível.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço; incômodo ao mastigar',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Dá sustentação e estimula colágeno em afundamentos leves ou moderados.',
        sesiones: '1–2 sessões',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Recupera volume de forma gradual e natural quando a perda é global.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 dias de inchaço; massagem nos dias seguintes',
      },
      {
        ficha: 'lipofilling',
        para: 'Preenche com gordura própria, normalmente dentro de uma cirurgia facial mais ampla.',
        sesiones: '1 cirurgia; às vezes um retoque',
        dura: 'Permanente o que se integra',
        recuperacion: '1–2 semanas de inflamação',
      },
    ],
    nota: 'As têmporas têm vasos importantes (artéria temporal superficial, veia temporal média): a escolha do plano e de agulha ou cânula é o que reduz o risco de oclusão vascular.',
  },

  entrecejo: {
    id: 'entrecejo',
    nombre: 'Glabela',
    tecnico: 'Região glabelar (entre as sobrancelhas)',
    tercio: 'superior',
    resumen:
      'O espaço entre as sobrancelhas, onde surgem as rugas verticais ao franzir. Dá aspecto de bravo ou preocupado mesmo sem sentir isso.',
    preocupaciones: [
      'Rugas verticais ao franzir',
      'Rugas marcadas em repouso',
      'Expressão brava ou cansada',
    ],
    anatomia: [
      'Músculo corrugador do supercílio',
      'Músculo prócero',
      'Músculo depressor do supercílio',
      'Artérias supratroclear e supraorbital',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Os retinoides e a fotoproteção melhoram a qualidade da pele e as rugas superficiais.',
        sesiones: 'Uso diário',
        dura: 'Enquanto for mantido',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Relaxa os músculos que franzem e suaviza as rugas verticais. É a indicação mais estudada da toxina.',
        sesiones: '1 sessão; revisão em 2 semanas',
        dura: '3–4 meses',
        recuperacion: 'Imediata; pequenas pápulas por 15–30 minutos',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Só para a ruga profunda que fica depois da toxina: quantidades mínimas, produto fino e bem superficial.',
        sesiones: '1 sessão',
        dura: '6–12 meses',
        recuperacion: '1–3 dias de inchaço ou hematoma',
      },
    ],
    nota: 'A glabela é uma das regiões de maior risco com preenchedores: suas artérias se ligam à circulação do olho, e uma oclusão, embora rara, pode causar necrose ou perda de visão. Com toxina, se o produto difundir, a pálpebra pode cair (ptose palpebral) de forma passageira por várias semanas.',
  },

  cejas: {
    id: 'cejas',
    nombre: 'Sobrancelhas',
    tecnico: 'Região superciliar',
    tercio: 'superior',
    resumen:
      'A posição e a forma da sobrancelha emolduram o olhar. Com a idade a cauda tende a cair e o olhar parece triste ou cansado.',
    preocupaciones: [
      'Cauda da sobrancelha caída',
      'Sobrancelhas assimétricas',
      'Olhar triste ou cansado',
      'Sobrancelha que pesa sobre a pálpebra',
    ],
    anatomia: [
      'Orbicular dos olhos (porção orbital)',
      'Músculo frontal',
      'Gordura retro-orbicular (ROOF)',
    ],
    usos: [
      {
        ficha: 'hifu',
        para: 'Eleva a sobrancelha de forma leve e progressiva, sem agulhas.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: 'Imediata; vermelhidão leve por algumas horas',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Relaxar o músculo que puxa a cauda para baixo eleva a sobrancelha alguns milímetros. Técnica comum, fora da bula.',
        sesiones: '1 sessão',
        dura: '3–4 meses',
        recuperacion: 'Imediata',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Dá sustentação sob a cauda da sobrancelha quando ela perdeu volume.',
        sesiones: '1 sessão',
        dura: '9–12 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Elevação discreta e temporária da cauda da sobrancelha.',
        sesiones: '1 sessão',
        dura: '6–12 meses',
        recuperacion: '3–7 dias de inchaço e incômodo',
      },
      {
        ficha: 'lifting-cejas',
        para: 'A solução duradoura quando a sobrancelha caiu de forma acentuada.',
        sesiones: '1 cirurgia',
        dura: 'Duradouro (anos)',
        recuperacion: '10–14 dias',
        destacado: true,
      },
    ],
    nota: 'A elevação sem cirurgia é sutil. Com fios na sobrancelha, os resultados variam e podem surgir irregularidades; convém ajustar as expectativas antes de tratar.',
  },

  parpados: {
    id: 'parpados',
    nombre: 'Pálpebras',
    tecnico: 'Pálpebra superior',
    tercio: 'superior',
    resumen:
      'Com os anos sobra pele na pálpebra superior, que se dobra e parece pesada ou encapuzada. Às vezes aparecem bolsas de gordura no lado interno.',
    preocupaciones: [
      'Excesso de pele (dermatocalaza)',
      'Pálpebra pesada ou encapuzada',
      'Bolsa de gordura no lado interno',
      'Pele fina com rugas',
    ],
    anatomia: [
      'Orbicular dos olhos (porção palpebral)',
      'Músculo levantador da pálpebra superior',
      'Septo orbital',
      'Bolsas de gordura central e medial',
    ],
    usos: [
      {
        ficha: 'radiofrecuencia',
        para: 'Firmeza leve da pele fina da pálpebra em casos iniciais.',
        sesiones: '4–6 sessões a cada 1–2 semanas',
        dura: '6–12 meses; manutenção',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'laser-co2',
        para: 'Retrai a pele fina e melhora as rugas quando o excesso é leve. Não substitui a cirurgia.',
        sesiones: '1–2 sessões',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '5–7 dias de crostas finas; vermelhidão por 2–4 semanas',
      },
      {
        ficha: 'blefaroplastia',
        para: 'Retira o excesso de pele e, se preciso, gordura. É a opção de referência.',
        sesiones: '1 cirurgia (anestesia local)',
        dura: 'Duradouro (anos)',
        recuperacion: '7–14 dias de hematomas; retirada dos pontos em 5–7 dias',
        destacado: true,
      },
    ],
    nota: 'Se a pálpebra cai porque falha o músculo que a levanta (ptose palpebral), o tratamento é outra cirurgia, e é preciso diferenciar antes. Preenchedores não são tratamento da pálpebra superior.',
  },

  'patas-gallo': {
    id: 'patas-gallo',
    nombre: 'Pés de galinha',
    tecnico: 'Região periorbital lateral (canto externo)',
    tercio: 'superior',
    resumen:
      'As rugas em leque junto ao canto externo do olho. Primeiro surgem ao sorrir e, com o tempo, ficam também em repouso.',
    preocupaciones: [
      'Rugas ao sorrir',
      'Rugas marcadas em repouso',
      'Pele fina e sem viço',
      'Manchas de sol',
    ],
    anatomia: [
      'Orbicular dos olhos (porção lateral)',
      'Pele periocular fina',
      'Músculo zigomático maior (vizinho)',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Creme para o contorno com retinoide suave e fotoproteção para melhorar a qualidade da pele.',
        sesiones: 'Uso diário',
        dura: 'Enquanto for mantido',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'peeling-quimico',
        para: 'Peelings suaves que melhoram rugas finas e manchas do contorno.',
        sesiones: '4–6 sessões a cada 2–4 semanas',
        dura: '3–6 meses',
        recuperacion: '2–4 dias de descamação',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Suaviza as rugas que surgem ao sorrir. Costuma constar em bula.',
        sesiones: '1 sessão; revisão em 2 semanas',
        dura: '3–4 meses',
        recuperacion: 'Imediata; algum hematoma pequeno',
        destacado: true,
      },
      {
        ficha: 'polinucleotidos',
        para: 'Melhora a espessura e a elasticidade da pele fina do contorno.',
        sesiones: '3–4 sessões a cada 2–3 semanas',
        dura: '6–12 meses; manutenção',
        recuperacion: '1–3 dias de pápulas ou hematomas',
      },
      {
        ficha: 'laser-co2',
        para: 'Rugas que ficam marcadas em repouso e textura da pele.',
        sesiones: '1–2 sessões',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '5–7 dias; vermelhidão por 2–4 semanas',
      },
    ],
    nota: 'Se a toxina for aplicada muito baixo, pode afetar o músculo zigomático e o sorriso. As rugas em repouso raramente somem só com toxina: costumam precisar somar tratamentos de qualidade de pele.',
  },

  // ── Tercio medio ──
  ojeras: {
    id: 'ojeras',
    nombre: 'Olheiras',
    tecnico: 'Pálpebra inferior e calha lacrimal (goteira)',
    tercio: 'medio',
    resumen:
      '“Olheira” reúne problemas diferentes: afundamento da calha lacrimal, cor escura por pigmento ou vasos, bolsas de gordura e pele fina. O tratamento depende de qual predomina.',
    preocupaciones: [
      'Olheira funda (calha lacrimal)',
      'Olheira escura, marrom ou arroxeada',
      'Bolsas',
      'Pele fina e enrugada',
      'Aspecto cansado',
    ],
    anatomia: [
      'Orbicular dos olhos',
      'Ligamento orbitomalar',
      'Bolsas de gordura da pálpebra inferior',
      'Sulco nasojugal',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Clareadores, retinoide suave e fotoproteção para a olheira pigmentada e a pele fina.',
        sesiones: 'Uso diário',
        dura: 'Enquanto for mantido',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'polinucleotidos',
        para: 'Engrossa e melhora a pele fina e transparente da pálpebra inferior.',
        sesiones: '3–4 sessões a cada 2–3 semanas',
        dura: '6–12 meses; manutenção',
        recuperacion: '1–3 dias de pápulas ou hematomas',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Preenche a calha lacrimal funda quando não há bolsas acentuadas, com produto pouco reticulado e em quantidade mínima.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '9–12 meses (às vezes mais)',
        recuperacion: '3–7 dias de inchaço; possível hematoma',
        destacado: true,
      },
      {
        ficha: 'prp',
        para: 'Pode melhorar um pouco a qualidade da pele; as evidências em olheiras são limitadas.',
        sesiones: '3 sessões, uma por mês',
        dura: '6–12 meses',
        recuperacion: '1–3 dias de inchaço ou hematoma',
      },
      {
        ficha: 'laser-co2',
        para: 'Rugas finas e pele frouxa da pálpebra inferior.',
        sesiones: '1–2 sessões',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '5–7 dias; vermelhidão por 2–4 semanas',
      },
      {
        ficha: 'blefaroplastia',
        para: 'Blefaroplastia inferior: trata as bolsas e, se preciso, reposiciona a gordura sobre a calha lacrimal.',
        sesiones: '1 cirurgia',
        dura: 'Duradouro (anos)',
        recuperacion: '10–14 dias de hematomas e inflamação',
      },
    ],
    nota: 'O preenchimento de olheiras só funciona com indicação precisa: olheira funda, sem bolsas acentuadas e com pele de qualidade aceitável. Mal indicado ou superficial demais, pode dar tom azulado (efeito Tyndall), inchaço persistente (edema malar) ou nódulos. Bolsas não se tratam preenchendo.',
  },

  nariz: {
    id: 'nariz',
    nombre: 'Nariz',
    tecnico: 'Pirâmide nasal',
    tercio: 'medio',
    resumen:
      'Centro do rosto e do perfil. As queixas são de forma (giba, ponta caída, assimetrias) e de pele (vermelhidão, vasinhos, poros).',
    preocupaciones: [
      'Giba no dorso',
      'Ponta caída ou pouco definida',
      'Assimetrias ou irregularidades após rinoplastia',
      'Vermelhidão e vasinhos',
      'Rugas laterais ao sorrir',
    ],
    anatomia: [
      'Ossos próprios e cartilagens do nariz',
      'Músculo depressor do septo',
      'Músculo nasal',
      'Artérias dorsal do nariz e angular',
    ],
    usos: [
      {
        ficha: 'ipl',
        para: 'Reduz vermelhidão e vasinhos superficiais do nariz, por exemplo na rosácea.',
        sesiones: '3–5 sessões a cada 3–4 semanas',
        dura: 'Meses ou anos; podem voltar',
        recuperacion: '1–2 dias de vermelhidão',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Suaviza as rugas laterais ao sorrir (“bunny lines”) ou eleva um pouco a ponta que cai ao falar. Uso fora da bula.',
        sesiones: '1 sessão',
        dura: '3–4 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Rinomodelação: disfarça a giba, projeta a ponta ou corrige pequenas irregularidades. Não reduz o nariz.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
        destacado: true,
      },
      {
        ficha: 'rinoplastia',
        para: 'Reduz, reposiciona ou reconstrói a estrutura e pode melhorar a respiração. É a opção de referência para mudanças de forma.',
        sesiones: '1 cirurgia',
        dura: 'Permanente; resultado final em 12 meses',
        recuperacion: '7 dias de tala; 2–3 semanas para a vida social',
        destacado: true,
      },
    ],
    nota: 'O nariz é uma das regiões de maior risco de oclusão vascular e necrose com preenchedores, sobretudo se já foi operado. Rinomodelação só com ácido hialurônico (reversível), em pequenas quantidades e por mãos experientes; nunca com preenchedores permanentes.',
  },

  pomulos: {
    id: 'pomulos',
    nombre: 'Maçãs do rosto',
    tecnico: 'Região malar',
    tercio: 'medio',
    resumen:
      'A sustentação do terço médio. Ao perder volume, a maçã do rosto achata e leva para baixo bochechas, sulcos e olheiras.',
    preocupaciones: [
      'Perda de volume e projeção',
      'Terço médio achatado',
      'Aspecto cansado',
      'Assimetrias',
    ],
    anatomia: [
      'Osso zigomático',
      'Gordura malar superficial e profunda (SOOF)',
      'Ligamento zigomático',
      'Músculos zigomáticos',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Devolve projeção e sustentação; com isso costuma suavizar sulcos e olheiras.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço; possível hematoma',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Sustentação sobre o osso com estímulo de colágeno adicional.',
        sesiones: '1–2 sessões',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Recupera volume de forma progressiva quando a perda é global.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 dias de inchaço; massagem nos dias seguintes',
      },
      {
        ficha: 'lipofilling',
        para: 'Volume com gordura própria, muitas vezes junto com outra cirurgia facial.',
        sesiones: '1 cirurgia; às vezes um retoque',
        dura: 'Permanente o que se integra',
        recuperacion: '1–2 semanas de inflamação',
      },
    ],
    nota: 'Exagerar na maçã do rosto é o erro mais frequente: alarga o rosto e tira a naturalidade. Se já houver inchaço malar, os preenchedores podem piorá-lo.',
  },

  mejillas: {
    id: 'mejillas',
    nombre: 'Bochechas',
    tecnico: 'Região submalar (meio da bochecha)',
    tercio: 'medio',
    resumen:
      'A parte macia abaixo da maçã do rosto. Com a idade ela afunda ou desce, e a pele perde firmeza e textura.',
    preocupaciones: [
      'Bochecha funda',
      'Flacidez e descida dos tecidos',
      'Poros ou cicatrizes de acne',
      'Perda de firmeza',
    ],
    anatomia: [
      'Compartimentos de gordura da bochecha',
      'Bola de gordura de Bichat',
      'SMAS',
      'Ligamentos de retenção (massetéricos)',
    ],
    usos: [
      {
        ficha: 'radiofrecuencia',
        para: 'Melhora discreta da firmeza em flacidez leve.',
        sesiones: '4–6 sessões a cada 1–2 semanas',
        dura: '6–12 meses; manutenção',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'hifu',
        para: 'Firmeza leve e progressiva da bochecha e do terço médio.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: 'Imediata; possível inchaço leve',
      },
      {
        ficha: 'microagujas-radiofrecuencia',
        para: 'Melhora textura, poros e cicatrizes de acne, com alguma firmeza.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '12 meses ou mais; manutenção',
        recuperacion: '2–4 dias de vermelhidão',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Repõe o volume perdido de forma difusa e melhora a firmeza.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 dias de inchaço; massagem nos dias seguintes',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Preenche com resultado imediato uma bochecha funda.',
        sesiones: '1 sessão',
        dura: '9–12 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Reposiciona levemente os tecidos que desceram em flacidez leve ou moderada.',
        sesiones: '1 sessão',
        dura: '6–12 meses',
        recuperacion: '3–7 dias de inchaço e incômodo ao gesticular',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Reposiciona os tecidos e retira pele quando a flacidez é acentuada.',
        sesiones: '1 cirurgia',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '2–3 semanas',
        destacado: true,
      },
    ],
  },

  surcos: {
    id: 'surcos',
    nombre: 'Sulcos nasogenianos (bigode chinês)',
    tecnico: 'Prega nasolabial',
    tercio: 'medio',
    resumen:
      'As dobras que vão do nariz ao canto da boca. Ficam marcadas com a idade, em parte porque a maçã do rosto perde sustentação e o tecido desce.',
    preocupaciones: ['Sulco marcado em repouso', 'Rosto que parece caído', 'Sulcos assimétricos'],
    anatomia: [
      'Músculo levantador do lábio superior e da asa do nariz',
      'Gordura nasolabial',
      'Artéria facial e seu ramo angular',
      'Ligamentos de retenção',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Suaviza o sulco com resultado imediato. Muitas vezes fica mais natural tratar antes a maçã do rosto.',
        sesiones: '1 sessão',
        dura: '9–12 meses',
        recuperacion: '2–5 dias de inchaço; possível hematoma',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Sustentação profunda na base do sulco com estímulo de colágeno.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Suaviza o sulco de forma gradual ao melhorar o volume do terço médio.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 dias; massagem nos dias seguintes',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Eleva um pouco o tecido da bochecha e com isso suaviza o sulco.',
        sesiones: '1 sessão',
        dura: '6–12 meses',
        recuperacion: '3–7 dias de inchaço e incômodo',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Corrige a descida dos tecidos quando a flacidez é a causa principal.',
        sesiones: '1 cirurgia',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '2–3 semanas',
      },
    ],
    nota: 'A artéria facial e seu ramo angular percorrem o sulco: é região de risco de oclusão vascular com preenchedores. Preencher só o sulco costuma dar aspecto artificial, e um sulco ao sorrir é normal: não se busca apagá-lo.',
  },

  orejas: {
    id: 'orejas',
    nombre: 'Orelhas e lóbulos',
    tecnico: 'Pavilhão auricular e lóbulo',
    tercio: 'medio',
    resumen:
      'As queixas são orelhas de abano e lóbulos que, com a idade ou os brincos, ficam flácidos, alongam ou rasgam.',
    preocupaciones: [
      'Orelhas de abano',
      'Lóbulo flácido ou enrugado',
      'Lóbulo rasgado ou alargado',
      'Assimetrias',
    ],
    anatomia: [
      'Cartilagem da orelha (anti-hélice e concha)',
      'Lóbulo (sem cartilagem)',
      'Artéria auricular posterior',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Dá corpo a um lóbulo vazio ou enrugado para sustentar melhor o brinco.',
        sesiones: '1 sessão',
        dura: '9–12 meses',
        recuperacion: '1–2 dias de inchaço',
      },
      {
        ficha: 'lobuloplastia',
        para: 'Repara o lóbulo rasgado ou alargado, ou reduz um grande.',
        sesiones: '1 cirurgia (anestesia local)',
        dura: 'Permanente',
        recuperacion: '7–14 dias; retirada dos pontos em uma semana',
        destacado: true,
      },
      {
        ficha: 'otoplastia',
        para: 'Aproxima e dá forma às orelhas de abano. É a única solução eficaz.',
        sesiones: '1 cirurgia',
        dura: 'Permanente',
        recuperacion: '1–2 semanas; faixa à noite por 4–6 semanas',
        destacado: true,
      },
    ],
    nota: 'Depois de reparar o lóbulo é preciso esperar cerca de 6–8 semanas antes de furar de novo, e não sobre a cicatriz.',
  },

  // ── Tercio inferior ──
  peribucal: {
    id: 'peribucal',
    nombre: 'Contorno da boca',
    tecnico: 'Região perioral (pele do lábio superior)',
    tercio: 'inferior',
    resumen:
      'A pele ao redor dos lábios, sobretudo a do lábio superior. Aqui surgem as rugas verticais do “código de barras”, mais marcadas com o cigarro e o sol.',
    preocupaciones: [
      'Rugas verticais do lábio superior (código de barras)',
      'Perda de definição do contorno',
      'Pele fina, manchas ou textura irregular',
    ],
    anatomia: [
      'Orbicular da boca',
      'Pele do lábio superior (filtro labial)',
      'Artéria labial superior',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Retinoides e fotoproteção para melhorar a pele e frear as rugas finas.',
        sesiones: 'Uso diário',
        dura: 'Enquanto for mantido',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'peeling-quimico',
        para: 'Peelings médios ou profundos que melhoram muito as rugas verticais, sempre sob controle médico.',
        sesiones: '1 sessão (médio ou profundo)',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '7–14 dias; vermelhidão por semanas',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Microdoses que suavizam o franzido dos lábios. Uso fora da bula.',
        sesiones: '1 sessão',
        dura: '2–3 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Produto fino e bem superficial em cada ruga e, se preciso, para redefinir o contorno.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '6–9 meses',
        recuperacion: '1–3 dias de inchaço',
      },
      {
        ficha: 'microagujas-radiofrecuencia',
        para: 'Melhora a textura e firma a pele do lábio superior.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '12 meses ou mais',
        recuperacion: '2–4 dias de vermelhidão',
      },
      {
        ficha: 'laser-co2',
        para: 'Renova a pele e retrai as rugas verticais; está entre os tratamentos mais eficazes aqui.',
        sesiones: '1–2 sessões',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '7–10 dias de crostas; vermelhidão por 4–8 semanas',
        destacado: true,
      },
    ],
    nota: 'Aqui a toxina vai em doses muito baixas: o excesso pode dificultar beber, assobiar ou pronunciar, e não é aconselhada para músicos de sopro ou cantores. Se houver herpes labial recorrente, avalia-se tratamento preventivo antes de laser, peeling ou preenchedores.',
  },

  labios: {
    id: 'labios',
    nombre: 'Lábios',
    tecnico: 'Vermelhão e contorno labial',
    tercio: 'inferior',
    resumen:
      'As queixas são de volume, definição do contorno, simetria e hidratação. Com a idade o lábio perde volume e o superior alonga.',
    preocupaciones: [
      'Pouco volume ou perda com a idade',
      'Contorno pouco definido',
      'Assimetrias',
      'Ressecamento',
      'Lábio superior longo que esconde os dentes',
    ],
    anatomia: [
      'Orbicular da boca',
      'Vermelhão e arco do cupido',
      'Artérias labiais superior e inferior',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Hidratação e protetor solar labial para manter a qualidade do vermelhão.',
        sesiones: 'Uso diário',
        dura: 'Enquanto for mantido',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'mesoterapia',
        para: 'Hidrata o lábio com ácido hialurônico não reticulado sem mudar o volume.',
        sesiones: '2–3 sessões a cada 3–4 semanas',
        dura: '3–6 meses',
        recuperacion: '1–2 dias de inchaço leve',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Dá volume, define o contorno ou corrige assimetrias, com resultado natural se a dose for prudente.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '6–12 meses',
        recuperacion: '2–4 dias de inchaço; possível hematoma',
        destacado: true,
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Microdoses que evertem levemente o lábio superior ou reduzem o sorriso gengival. Uso fora da bula.',
        sesiones: '1 sessão',
        dura: '2–3 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'lifting-labio',
        para: 'Encurta um lábio superior longo de forma permanente.',
        sesiones: '1 cirurgia (anestesia local)',
        dura: 'Permanente',
        recuperacion: '7–10 dias; cicatriz que amadurece em meses',
      },
    ],
    nota: 'As artérias labiais existem em todos os lábios: o risco vascular é baixo, mas não é zero. Preenchedores permanentes não são aconselhados pelas complicações tardias. Se houver herpes labial recorrente, avalia-se tratamento preventivo.',
  },

  marioneta: {
    id: 'marioneta',
    nombre: 'Cantos da boca e linhas de marionete',
    tecnico: 'Comissura oral e prega labiomandibular',
    tercio: 'inferior',
    resumen:
      'As linhas que descem dos cantos da boca em direção ao queixo. Dão à boca uma expressão triste e costumam vir com queda dos tecidos junto à mandíbula.',
    preocupaciones: [
      'Cantos da boca caídos (“boca triste”)',
      'Linhas de marionete',
      'Perda de sustentação junto ao queixo',
      'Queda lateral junto à mandíbula',
    ],
    anatomia: [
      'Músculo depressor do ângulo da boca',
      'Modíolo',
      'Gordura bucal',
      'Ligamento mandibular',
    ],
    usos: [
      {
        ficha: 'toxina-botulinica',
        para: 'Relaxa o músculo que puxa o canto da boca para baixo. Uso fora da bula.',
        sesiones: '1 sessão',
        dura: '3–4 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Dá sustentação sob o canto da boca e suaviza a linha de marionete.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '9–12 meses',
        recuperacion: '2–5 dias de inchaço; possível hematoma',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Sustentação profunda junto ao queixo com estímulo de colágeno.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Reposiciona levemente o tecido caído da parte baixa do rosto.',
        sesiones: '1 sessão',
        dura: '6–12 meses',
        recuperacion: '3–7 dias',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Corrige a queda dos tecidos quando a flacidez é acentuada.',
        sesiones: '1 cirurgia',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '2–3 semanas',
      },
    ],
    nota: 'A toxina no depressor do ângulo da boca precisa de doses baixas e ponto preciso: se difundir para o músculo vizinho do lábio inferior, o sorriso pode ficar assimétrico por semanas.',
  },

  menton: {
    id: 'menton',
    nombre: 'Queixo',
    tecnico: 'Região mentual',
    tercio: 'inferior',
    resumen:
      'Define o perfil e o equilíbrio com o nariz e os lábios. As queixas são falta de projeção e o enrugado em “casca de laranja” ao contrair.',
    preocupaciones: [
      'Queixo pouco projetado',
      'Enrugado em “casca de laranja”',
      'Sulco marcado abaixo do lábio inferior',
      'Perfil desequilibrado',
    ],
    anatomia: [
      'Músculo mentual',
      'Músculo depressor do lábio inferior',
      'Sínfise da mandíbula',
      'Forame e nervo mentuais',
    ],
    usos: [
      {
        ficha: 'toxina-botulinica',
        para: 'Relaxa o músculo mentual e alisa a “casca de laranja”. Uso fora da bula.',
        sesiones: '1 sessão',
        dura: '3–4 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Projeta e alonga o queixo e equilibra o perfil, com produto firme sobre o osso.',
        sesiones: '1 sessão; retoque em 2–4 semanas, se preciso',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Projeção e definição com estímulo de colágeno adicional.',
        sesiones: '1 sessão',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'mentoplastia',
        para: 'Mudanças de projeção grandes e permanentes, com implante ou avançando o osso.',
        sesiones: '1 cirurgia',
        dura: 'Permanente',
        recuperacion: '2–3 semanas de inflamação',
        destacado: true,
      },
    ],
    nota: 'Se a falta de queixo for importante ou houver problema de mordida, convém avaliação bucomaxilofacial: os preenchedores só dão alguns milímetros.',
  },

  maseteros: {
    id: 'maseteros',
    nombre: 'Masseteres',
    tecnico: 'Região massetérica',
    tercio: 'inferior',
    resumen:
      'Os músculos da mastigação, no ângulo da mandíbula. Quando muito desenvolvidos, muitas vezes por apertar os dentes, alargam a parte baixa do rosto.',
    preocupaciones: [
      'Rosto quadrado ou largo embaixo',
      'Bruxismo e dor ao mastigar',
      'Oval do rosto pouco afinado',
    ],
    anatomia: [
      'Músculo masseter',
      'Glândula parótida',
      'Músculo risório',
      'Ramos do nervo facial',
    ],
    usos: [
      {
        ficha: 'ferula-descarga',
        para: 'Protege os dentes e reduz a sobrecarga do bruxismo. Base do tratamento para quem aperta os dentes.',
        sesiones: 'Uso noturno contínuo',
        dura: 'Enquanto for usada',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Reduz o volume do masseter e afina o rosto; também alivia a sobrecarga do bruxismo. Uso fora da bula.',
        sesiones: '1 sessão; o afinamento aparece em 4–8 semanas',
        dura: '4–6 meses',
        recuperacion: 'Imediata; cansaço ao mastigar por algumas semanas',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Complemento: se ao reduzir o músculo o ângulo ficar pouco marcado, define-se com preenchedor sobre o osso.',
        sesiones: '1 sessão',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
      },
    ],
    nota: 'Doses prudentes e bem distribuídas: o excesso pode enfraquecer a mastigação, alterar o sorriso se atingir o risório ou criar um abaulamento paradoxal. Com tratamentos repetidos por anos, estuda-se um possível efeito sobre o osso do ângulo da mandíbula. O bruxismo também precisa de avaliação do dentista.',
  },

  mandibula: {
    id: 'mandibula',
    nombre: 'Linha da mandíbula',
    tecnico: 'Borda e ângulo da mandíbula',
    tercio: 'inferior',
    resumen:
      'O contorno que separa o rosto do pescoço. Com a idade perde nitidez por falta de sustentação óssea e queda dos tecidos.',
    preocupaciones: [
      'Contorno do rosto sem nitidez',
      'Queda lateral (“jowls”, ou buldogue)',
      'Ângulo da mandíbula pouco marcado',
      'Transição difusa entre rosto e pescoço',
    ],
    anatomia: [
      'Borda e ângulo da mandíbula',
      'Ligamento mandibular',
      'Músculo platisma',
      'Nervo marginal da mandíbula',
    ],
    usos: [
      {
        ficha: 'hifu',
        para: 'Firmeza leve do contorno em flacidez inicial.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: 'Imediata; possível inchaço leve',
      },
      {
        ficha: 'radiofrecuencia',
        para: 'Melhora discreta da firmeza da pele do contorno.',
        sesiones: '4–6 sessões a cada 1–2 semanas',
        dura: '6–12 meses; manutenção',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Define a borda e o ângulo da mandíbula sobre o osso e estimula colágeno.',
        sesiones: '1–2 sessões',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Contorna a borda e o ângulo com produto firme e reversível.',
        sesiones: '1 sessão',
        dura: '12–18 meses',
        recuperacion: '2–5 dias de inchaço',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Melhora a firmeza e a sustentação do contorno de forma gradual.',
        sesiones: '2–3 sessões a cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 dias; massagem nos dias seguintes',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Reposiciona levemente a queda lateral.',
        sesiones: '1 sessão',
        dura: '6–12 meses',
        recuperacion: '3–7 dias',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Recupera o contorno quando há queda e excesso de pele acentuados.',
        sesiones: '1 cirurgia',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '2–3 semanas',
        destacado: true,
      },
    ],
    nota: 'Se o problema é sobretudo flacidez e excesso de pele, o preenchedor pode deixar o rosto mais pesado em vez de definir: em flacidez acentuada o lifting é a opção realista.',
  },

  // ── Cuello ──
  papada: {
    id: 'papada',
    nombre: 'Papada',
    tecnico: 'Região submentoniana',
    tercio: 'cuello',
    resumen:
      'O acúmulo de gordura e, às vezes, de pele flácida sob o queixo. Pode depender da genética e não sumir com dieta.',
    preocupaciones: [
      'Gordura sob o queixo',
      'Flacidez da pele',
      'Ângulo entre queixo e pescoço pouco definido',
      'Papada que não melhora ao emagrecer',
    ],
    anatomia: [
      'Gordura pré-platismal',
      'Gordura subplatismal e glândulas submandibulares',
      'Músculo platisma',
      'Nervo marginal da mandíbula',
    ],
    usos: [
      {
        ficha: 'criolipolisis',
        para: 'Reduz um acúmulo de gordura pequeno e bem delimitado.',
        sesiones: '1–2 sessões com intervalo de 2–3 meses',
        dura: 'Permanente se o peso for mantido',
        recuperacion: 'Imediata; dormência por dias ou semanas',
      },
      {
        ficha: 'hifu',
        para: 'Firmeza leve da pele sob o queixo.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'acido-desoxicolico',
        para: 'Destrói a gordura submentoniana. É o uso mais estudado; confira o registro do produto na Anvisa.',
        sesiones: '2–4 sessões a cada 4–6 semanas',
        dura: 'Permanente se o peso for mantido',
        recuperacion: '1–2 semanas de inflamação e incômodo',
        destacado: true,
      },
      {
        ficha: 'liposuccion-submentoniana',
        para: 'Elimina a gordura em uma única cirurgia quando a pele é elástica.',
        sesiones: '1 cirurgia (anestesia local)',
        dura: 'Permanente se o peso for mantido',
        recuperacion: '7–10 dias; faixa compressiva',
        destacado: true,
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Gordura com flacidez acentuada ou bandas: tensiona o platisma e retira pele.',
        sesiones: '1 cirurgia',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '2–3 semanas',
      },
    ],
    nota: 'As técnicas que eliminam gordura só agem na que está acima do músculo; se a pele for pouco elástica, pode ficar mais frouxa. É preciso descartar antes outras causas de volume (glândulas, tireoide).',
  },

  cuello: {
    id: 'cuello',
    nombre: 'Pescoço',
    tecnico: 'Região cervical anterior',
    tercio: 'cuello',
    resumen:
      'A pele é fina e envelhece cedo. As queixas são as bandas verticais do platisma, as linhas horizontais e a flacidez.',
    preocupaciones: [
      'Bandas verticais (platismais)',
      'Linhas horizontais',
      'Flacidez e pele enrugada',
      'Manchas e vermelhidão de sol',
    ],
    anatomia: ['Músculo platisma', 'Pele cervical fina', 'Ângulo cervicomentual'],
    usos: [
      {
        ficha: 'ipl',
        para: 'Atenua manchas e a vermelhidão difusa do pescoço envelhecido pelo sol.',
        sesiones: '3–5 sessões a cada 3–4 semanas',
        dura: 'Meses ou anos; fotoproteção para manter',
        recuperacion: '1–2 dias de vermelhidão',
      },
      {
        ficha: 'hifu',
        para: 'Firmeza leve e progressiva da pele do pescoço.',
        sesiones: '1 sessão',
        dura: 'Cerca de 12 meses',
        recuperacion: 'Imediata',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Relaxa as bandas platismais e melhora um pouco o contorno. Pode constar ou não em bula, conforme a marca.',
        sesiones: '1 sessão',
        dura: '3–4 meses',
        recuperacion: 'Imediata',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Produto fino e superficial para suavizar as linhas horizontais.',
        sesiones: '1–2 sessões',
        dura: '6–9 meses',
        recuperacion: '1–3 dias de pápulas ou hematomas',
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Bem diluída, melhora a firmeza e a qualidade da pele.',
        sesiones: '2 sessões com intervalo de 1–2 meses',
        dura: 'Cerca de 12 meses',
        recuperacion: '1–3 dias de inchaço leve',
      },
      {
        ficha: 'polinucleotidos',
        para: 'Melhora a espessura e a elasticidade da pele fina do pescoço.',
        sesiones: '3–4 sessões a cada 2–3 semanas',
        dura: '6–12 meses; manutenção',
        recuperacion: '1–3 dias de pápulas',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Corrige bandas acentuadas e flacidez tensionando o platisma e retirando pele.',
        sesiones: '1 cirurgia',
        dura: 'Anos; o envelhecimento continua',
        recuperacion: '2–3 semanas',
        destacado: true,
      },
    ],
    nota: 'No pescoço a toxina vai em doses prudentes e superficiais: o excesso pode causar dificuldade para engolir ou fraqueza ao levantar a cabeça. Bandas muito marcadas com flacidez não se resolvem sem cirurgia.',
  },
};

export const AVISO =
  'Informação geral, só para orientar: não substitui a avaliação presencial. A indicação, a técnica e o acompanhamento cabem a profissional habilitado, em local licenciado; resultado, duração e recuperação variam de pessoa para pessoa.';
