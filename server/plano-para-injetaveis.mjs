/**
 * Leva as marcações do planejamento 3D para o mapa de injetáveis. As duas telas usam a mesma cabeça:
 * +X é o lado esquerdo do paciente, +Y é para cima e +Z é para a frente.
 */

/** Nome e centro de cada região do planejamento (centros em planejamento/src/app/figuras/estetica/zonas-malla.ts, do lado +X). */
export const ZONAS = {
  "cuero-cabelludo": ["Couro cabeludo", [0, 0.999, -0.099]],
  frente: ["Testa", [0, 0.64, 0.466]],
  sienes: ["Têmpora", [0.372, 0.442, 0.098]],
  entrecejo: ["Glabela", [0, 0.41, 0.472]],
  cejas: ["Sobrancelha", [0.212, 0.433, 0.427]],
  parpados: ["Pálpebra", [0.17, 0.362, 0.395]],
  "patas-gallo": ["Pés de galinha", [0.302, 0.339, 0.295]],
  ojeras: ["Olheira", [0.135, 0.268, 0.391]],
  nariz: ["Nariz", [0, 0.215, 0.545]],
  pomulos: ["Maçã do rosto", [0.318, 0.192, 0.288]],
  mejillas: ["Bochecha", [0.236, 0.043, 0.354]],
  surcos: ["Sulco nasogeniano", [0.121, 0.034, 0.439]],
  orejas: ["Orelha", [0.445, 0.239, -0.2]],
  peribucal: ["Contorno da boca", [0, 0.062, 0.5]],
  labios: ["Lábios", [0, -0.01, 0.484]],
  marioneta: ["Canto da boca", [0.146, -0.072, 0.389]],
  menton: ["Queixo", [0, -0.147, 0.449]],
  maseteros: ["Masseter", [0.355, 0.146, 0.073]],
  mandibula: ["Mandíbula", [0.246, -0.073, 0.244]],
  papada: ["Papada", [0, -0.233, 0.251]],
  cuello: ["Pescoço", [0, -0.5, 0.05]],
};

/** Produto do planejamento → tipo do mapa. */
const PRODUTOS = {
  toxina: ["Toxina botulínica", "toxina", "U"],
  hialuronico: ["Ácido hialurônico", "preenchedor", "mL"],
  hidroxiapatita: ["Hidroxiapatita de cálcio", "bioestimulador", "mL"],
  polilactico: ["Ácido polilático", "bioestimulador", "mL"],
  polinucleotidos: ["Polinucleotídeos", "skinbooster", "mL"],
  mesoterapia: ["Mesoterapia / skinbooster", "skinbooster", "mL"],
  prp: ["Plasma rico em plaquetas", "outro", "mL"],
  desoxicolico: ["Ácido desoxicólico", "lipolitico", "mL"],
  hilos: ["Fios de sustentação", "fios", "un"],
};

/** Marcam só o lugar: não são injetáveis. */
const SEM_QUANTIDADE = new Set(["laser", "radiofrecuencia", "peeling", "nota"]);
export const produtoGeral = (id) => Object.hasOwn(PRODUTOS, id) || SEM_QUANTIDADE.has(id);

/** Produto geral ou serviço da clínica (guardado no planejamento com o nome e o produto que dá a unidade). */
function produtoDe(plano, id) {
  if (Object.hasOwn(PRODUTOS, id)) return PRODUTOS[id];
  const s = Object.hasOwn(plano.servicos || {}, id) ? plano.servicos[id] : null;
  return s?.base ? [s.nome, ...PRODUTOS[s.base].slice(1)] : null;
}

const mil = (n) => Math.round(n * 1000) / 1000;
const lado = (x) => (Math.abs(x) < 0.02 ? "" : x > 0 ? " · lado esquerdo" : " · lado direito");
const espelhar = ([x, y, z]) => [-x, y, z];

/** { pontos, fora }: os pontos do mapa, sem marca nem lote, e quantas marcações não são de injetáveis. */
export function pontosDoPlano(plano) {
  const pontos = [];
  let fora = 0;
  for (const m of plano?.marcas || []) {
    const pr = produtoDe(plano, m.producto);
    const zona = Object.hasOwn(ZONAS, m.zona || "") ? ZONAS[m.zona] : null;
    if (!pr || (m.tipo === "zona" ? !zona : m.puntos.length < 3)) {
      fora += 1;
      continue;
    }
    const [previsto, tipo, unidade] = pr;
    const por = (p, dose, nota) => {
      const [x, y, z] = p;
      pontos.push({ x, y, z, region: String(m.zona || "rosto").replace(/-/g, "_"), label: `${zona?.[0] || "Rosto"}${lado(p[0])}`, tipo, produto: "", previsto, dose: dose > 0 ? mil(dose) : null, unidade, plano: "", lote: "", validade: "", nota });
    };
    if (m.tipo === "zona") {
      const c = zona[1];
      if (!c[0]) por(c, m.cantidad, "Região inteira");
      else {
        // A quantidade da região é o total dos dois lados. Fio não se divide ao meio.
        const total = m.cantidad || 0;
        const a = unidade === "un" ? Math.ceil(total / 2) : mil(total / 2);
        por(c, a, "Região inteira");
        por(espelhar(c), mil(total - a), "Região inteira");
      }
      continue;
    }
    const meio = Math.floor(m.puntos.length / 3 / 2) * 3;
    const p = m.puntos.slice(meio, meio + 3);
    const nota = m.tipo === "linea" ? "Em linha" : "";
    por(p, m.cantidad, nota);
    if (m.espejo) por(espelhar(p), m.cantidad, nota);
  }
  return { pontos, fora };
}
