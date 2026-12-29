/**
 * Leva as marcações do planejamento 3D para o mapa de injetáveis. As duas telas usam cabeças diferentes, com os mesmos eixos
 * (+X é o lado esquerdo do paciente, +Y é para cima, +Z é para a frente): o ponto é ajustado pelos marcos do rosto e encaixado na superfície.
 */
import fs from "node:fs";

const SUPERFICIE = JSON.parse(fs.readFileSync(new URL("./dados/superficie-rosto.json", import.meta.url), "utf8"));

// [cabeça do planejamento, modelo dos injetáveis]; os que têm lado valem espelhados para o outro.
const MARCOS = [
  [[0, 1, -0.063], [0, 0.9, -0.045]], // alto da cabeça
  [[0, 0.772, 0.417], [0, 0.853, 0.063]], // raiz do cabelo
  [[0, 0.448, 0.477], [0, 0.803, 0.082]], // glabela
  [[0, 0.351, 0.464], [0, 0.788, 0.083]], // raiz do nariz
  [[0.223, 0.434, 0.421], [0.035, 0.8, 0.073]], // sobrancelha
  [[0.179, 0.332, 0.35], [0.0315, 0.7755, 0.064]], // olho
  [[0.26, 0.347, 0.336], [0.047, 0.778, 0.054]], // canto do olho
  [[0, 0.177, 0.579], [0, 0.747, 0.108]], // ponta do nariz
  [[0, 0.091, 0.497], [0, 0.732, 0.086]], // base do nariz
  [[0, -0.012, 0.483], [0, 0.711, 0.088]], // entre os lábios
  [[0.118, -0.021, 0.416], [0.031, 0.71, 0.067]], // canto da boca
  [[0, -0.22, 0.431], [0, 0.68, 0.077]], // queixo
  [[0, -0.25, 0.356], [0, 0.674, 0.062]], // embaixo do queixo
  [[0.312, -0.033, 0.05], [0.058, 0.7, 0.008]], // ângulo da mandíbula
  [[0.265, 0.16, 0.351], [0.05, 0.75, 0.06]], // maçã do rosto
  [[0.379, 0.332, 0.093], [0.075, 0.785, 0.025]], // têmpora baixa
  [[0.393, 0.182, -0.085], [0.074, 0.76, -0.008]], // na frente da orelha
  [[0.442, 0.286, -0.278], [0.088, 0.78, -0.036]], // orelha
  [[0, -0.247, 0.143], [0, 0.672, 0.03]], // onde começa o pescoço
  [[0, -0.75, 0.05], [0, 0.59, 0.02]], // base do pescoço
].flatMap(([a, b]) => (a[0] ? [[a, b], [[-a[0], a[1], a[2]], [-b[0], b[1], b[2]]]] : [[a, b]]));

// Escala geral; o que sobra em cada marco corrige os pontos em volta dele.
const geral = ([x, y, z]) => [x * 0.187, 0.7145 + y * 0.18, 0.0 + z * 0.18];
const SOBRAS = MARCOS.map(([a, b]) => [a, geral(a).map((n, i) => b[i] - n)]);

export function paraModelo(p) {
  let soma = 0;
  const d = [0, 0, 0];
  for (const [a, sobra] of SOBRAS) {
    const w = 1 / ((a[0] - p[0]) ** 2 + (a[1] - p[1]) ** 2 + (a[2] - p[2]) ** 2 + 1e-4) ** 1.5;
    soma += w;
    for (let i = 0; i < 3; i++) d[i] += w * sobra[i];
  }
  const q = geral(p).map((n, i) => n + d[i] / soma);
  let melhor = 0;
  let menor = Infinity;
  for (let i = 0; i < SUPERFICIE.length; i += 3) {
    const dist = (SUPERFICIE[i] - q[0]) ** 2 + (SUPERFICIE[i + 1] - q[1]) ** 2 + (SUPERFICIE[i + 2] - q[2]) ** 2;
    if (dist < menor) [menor, melhor] = [dist, i];
  }
  return SUPERFICIE.slice(melhor, melhor + 3);
}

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
      const [x, y, z] = paraModelo(p);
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
