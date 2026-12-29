/** A cabeça do planejamento 3D no mapa de injetáveis: nomes das regiões e a passagem dos mapas antigos para ela. */
export const ZONAS_ROSTO = {
  "cuero-cabelludo": "Couro cabeludo",
  frente: "Testa",
  sienes: "Têmpora",
  entrecejo: "Glabela",
  cejas: "Sobrancelha",
  parpados: "Pálpebra",
  "patas-gallo": "Pés de galinha",
  ojeras: "Olheira",
  nariz: "Nariz",
  pomulos: "Maçã do rosto",
  mejillas: "Bochecha",
  surcos: "Sulco nasogeniano",
  orejas: "Orelha",
  peribucal: "Contorno da boca",
  labios: "Lábios",
  marioneta: "Canto da boca",
  menton: "Queixo",
  maseteros: "Masseter",
  mandibula: "Mandíbula",
  papada: "Papada",
  cuello: "Pescoço",
} as const;
export type ZonaRosto = keyof typeof ZONAS_ROSTO;

/** +X é o lado esquerdo do paciente. */
export const nomeNoRosto = (zona: ZonaRosto | null, x: number) => `${zona ? ZONAS_ROSTO[zona] : "Rosto"}${Math.abs(x) < 0.02 ? "" : x > 0 ? " · lado esquerdo" : " · lado direito"}`;
export const regiaoNoRosto = (zona: ZonaRosto | null) => (zona || "rosto").replace(/-/g, "_");

type P3 = [number, number, number];
// [modelo antigo, cabeça do planejamento]; os que têm lado valem espelhados para o outro.
const MARCOS: [P3, P3][] = (
  [
    [[0, 0.9, -0.045], [0, 1, -0.063]], // alto da cabeça
    [[0, 0.853, 0.063], [0, 0.772, 0.417]], // raiz do cabelo
    [[0, 0.803, 0.082], [0, 0.448, 0.477]], // glabela
    [[0, 0.788, 0.083], [0, 0.351, 0.464]], // raiz do nariz
    [[0.035, 0.8, 0.073], [0.223, 0.434, 0.421]], // sobrancelha
    [[0.0315, 0.7755, 0.064], [0.179, 0.332, 0.35]], // olho
    [[0.047, 0.778, 0.054], [0.26, 0.347, 0.336]], // canto do olho
    [[0, 0.747, 0.108], [0, 0.177, 0.579]], // ponta do nariz
    [[0, 0.732, 0.086], [0, 0.091, 0.497]], // base do nariz
    [[0, 0.711, 0.088], [0, -0.012, 0.483]], // entre os lábios
    [[0.031, 0.71, 0.067], [0.118, -0.021, 0.416]], // canto da boca
    [[0, 0.68, 0.077], [0, -0.22, 0.431]], // queixo
    [[0, 0.674, 0.062], [0, -0.25, 0.356]], // embaixo do queixo
    [[0.058, 0.7, 0.008], [0.312, -0.033, 0.05]], // ângulo da mandíbula
    [[0.05, 0.75, 0.06], [0.265, 0.16, 0.351]], // maçã do rosto
    [[0.075, 0.785, 0.025], [0.379, 0.332, 0.093]], // têmpora baixa
    [[0.074, 0.76, -0.008], [0.393, 0.182, -0.085]], // na frente da orelha
    [[0.088, 0.78, -0.036], [0.442, 0.286, -0.278]], // orelha
    [[0, 0.672, 0.03], [0, -0.247, 0.143]], // onde começa o pescoço
    [[0, 0.59, 0.02], [0, -0.75, 0.05]], // base do pescoço
  ] as [P3, P3][]
).flatMap(([a, b]): [P3, P3][] => (a[0] ? [[a, b], [[-a[0], a[1], a[2]], [-b[0], b[1], b[2]]]] : [[a, b]]));
const geral = ([x, y, z]: P3): P3 => [x / 0.187, (y - 0.7145) / 0.18, z / 0.18];

/** Lugar aproximado, na cabeça nova, de um ponto do modelo antigo. Quem abre o mapa confere as posições. */
export function doModeloAntigo<T extends { x: number; y: number; z: number }>(p: T): T {
  // Zerado = marcado pela lista, sem o 3D.
  if (!p.x && !p.y && !p.z) return p;
  const o: P3 = [p.x, p.y, p.z];
  let soma = 0;
  const d = [0, 0, 0];
  for (const [a, b] of MARCOS) {
    const g = geral(a);
    const w = 1 / ((a[0] - o[0]) ** 2 + (a[1] - o[1]) ** 2 + (a[2] - o[2]) ** 2 + 4e-6) ** 1.5;
    soma += w;
    for (let i = 0; i < 3; i++) d[i] += w * (b[i] - g[i]);
  }
  const [x, y, z] = geral(o).map((n, i) => Math.round((n + d[i] / soma) * 10000) / 10000);
  return { ...p, x, y, z };
}
