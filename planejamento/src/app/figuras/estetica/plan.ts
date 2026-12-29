import type { ZonaId } from './zonas-ids';

// El plan de tratamiento (lo que en consulta se dibuja a boli sobre una cara en papel): puntos de pinchazo, líneas (retroinyecciones,
// hilos, vectores) y zonas enteras, cada uno con su producto y su cantidad. Aquí solo hay datos y cuentas; dibujarlos es cosa de escena.ts
// y el PDF, de informe.ts. Las dosis de partida son orientativas y se cambian en cada marca: el que manda es el profesional.

export type TipoMarca = 'punto' | 'linea' | 'zona';
export type Herramienta = 'mover' | TipoMarca | 'borrar';

export interface Producto {
  id: string;
  nombre: string;
  color: string;
  /** null = se marca sin cantidad (láser, peeling: importa dónde, no cuánto) */
  unidad: string | null;
  /** lo que lleva de partida cada marca nueva, según su tipo */
  dosis: Partial<Record<TipoMarca, number>>;
  /** el envase habitual, para contar cuántos hacen falta (se puede cambiar en el plan) */
  envase?: { cantidad: number; nombre: string };
  paso: number;
  /** é um serviço cadastrado pela clínica */
  servicio?: boolean;
  /** serviço desativado: vale nas marcações antigas, mas não é oferecido */
  oculto?: boolean;
}

const p = (x: Producto): Producto => x;

export const PRODUCTOS: Producto[] = [
  p({ id: 'toxina', nombre: 'Toxina botulínica', color: '#3d7bff', unidad: 'U', dosis: { punto: 4, linea: 4, zona: 10 }, envase: { cantidad: 100, nombre: 'frasco' }, paso: 1 }),
  p({ id: 'hialuronico', nombre: 'Ácido hialurônico', color: '#ff4f86', unidad: 'mL', dosis: { punto: 0.1, linea: 0.2, zona: 1 }, envase: { cantidad: 1, nombre: 'seringa' }, paso: 0.05 }),
  p({ id: 'hidroxiapatita', nombre: 'Hidroxiapatita de cálcio', color: '#f5a524', unidad: 'mL', dosis: { punto: 0.2, linea: 0.3, zona: 1.5 }, envase: { cantidad: 1.5, nombre: 'seringa' }, paso: 0.1 }),
  p({ id: 'polilactico', nombre: 'Ácido polilático', color: '#a26bff', unidad: 'mL', dosis: { punto: 0.2, linea: 0.5, zona: 2 }, envase: { cantidad: 8, nombre: 'frasco reconstituído' }, paso: 0.1 }),
  p({ id: 'polinucleotidos', nombre: 'Polinucleotídeos', color: '#14b8a6', unidad: 'mL', dosis: { punto: 0.05, linea: 0.1, zona: 1 }, envase: { cantidad: 2, nombre: 'seringa' }, paso: 0.05 }),
  p({ id: 'mesoterapia', nombre: 'Mesoterapia / skinbooster', color: '#4cc45a', unidad: 'mL', dosis: { punto: 0.05, linea: 0.1, zona: 1 }, envase: { cantidad: 2, nombre: 'frasco' }, paso: 0.05 }),
  p({ id: 'prp', nombre: 'Plasma rico em plaquetas', color: '#d32f2f', unidad: 'mL', dosis: { punto: 0.1, linea: 0.2, zona: 2 }, paso: 0.1 }),
  p({ id: 'desoxicolico', nombre: 'Ácido desoxicólico', color: '#b8962e', unidad: 'mL', dosis: { punto: 0.2, linea: 0.2, zona: 2 }, envase: { cantidad: 2, nombre: 'frasco' }, paso: 0.1 }),
  p({ id: 'hilos', nombre: 'Fios de sustentação', color: '#ff7a1a', unidad: 'fios', dosis: { punto: 1, linea: 1, zona: 4 }, paso: 1 }),
  p({ id: 'laser', nombre: 'Laser', color: '#e040c8', unidad: null, dosis: {}, paso: 1 }),
  p({ id: 'radiofrecuencia', nombre: 'Radiofrequência / microagulhas', color: '#00a8e8', unidad: null, dosis: {}, paso: 1 }),
  p({ id: 'peeling', nombre: 'Peeling', color: '#8fbf2a', unidad: null, dosis: {}, paso: 1 }),
  p({ id: 'nota', nombre: 'Anotação (sem produto)', color: '#3a3a40', unidad: null, dosis: {}, paso: 1 }),
];

export const PRODUCTO: Record<string, Producto> = Object.fromEntries(PRODUCTOS.map((x) => [x.id, x]));

export interface Servicio {
  id: string;
  nome: string;
  cor: string;
  ativo: boolean;
  /** o produto geral que dá a unidade e a quantidade inicial; null = marca só o lugar */
  base: string | null;
}

/** Junta os serviços da clínica às opções. */
export function registrarServicios(lista: Servicio[]): void {
  for (const s of lista) {
    if (PRODUCTO[s.id]) continue;
    const base = s.base ? PRODUCTO[s.base] : null;
    const x: Producto = {
      ...(base ?? { unidad: null, dosis: {}, paso: 1 }),
      id: s.id,
      nombre: s.nome,
      color: s.cor,
      servicio: true,
      oculto: !s.ativo,
    };
    PRODUCTOS.push(x);
    PRODUCTO[s.id] = x;
  }
}

/** com o que se começa a marcar: o primeiro serviço injetável da clínica ou a toxina */
export const productoInicial = (): string => PRODUCTOS.find((x) => x.servicio && !x.oculto && x.unidad)?.id ?? 'toxina';

export interface MarcaPlan {
  id: string;
  tipo: TipoMarca;
  producto: string;
  /** por punto o por línea (y por lado si va en espejo); en las zonas, el total de la zona. null = sin cantidad */
  cantidad: number | null;
  zona: ZonaId | null;
  /** x, y, z seguidos en el marco de la cabeza: uno en los puntos, el trazo en las líneas, nada en las zonas */
  puntos: number[];
  normales: number[];
  /** también en el otro lado de la cara (la cabeza es simétrica: basta cambiar el signo de x) */
  espejo: boolean;
  nota?: string;
}

export interface DatosPlan {
  paciente: string;
  profesional: string;
  fecha: string; // AAAA-MM-DD
  notas: string;
}

export interface Plan {
  datos: DatosPlan;
  marcas: MarcaPlan[];
  /** el tamaño de envase que usa la clínica, si no es el de serie */
  envases: Record<string, number>;
}

export const hoy = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const planVacio = (): Plan => ({
  datos: { paciente: '', profesional: '', fecha: hoy(), notas: '' },
  marcas: [],
  envases: {},
});

let cuenta = 0;
export const nuevoId = (): string => `m${Date.now().toString(36)}${(cuenta++).toString(36)}`;

/** cuántas veces cuenta una marca: las que van en espejo, dos */
export const veces = (m: MarcaPlan): number => (m.espejo && m.tipo !== 'zona' ? 2 : 1);

/** la cantidad con la que nace una marca de ese producto */
export function dosisInicial(producto: string, tipo: TipoMarca): number | null {
  const pr = PRODUCTO[producto];
  if (!pr?.unidad) return null;
  return pr.dosis[tipo] ?? pr.dosis.punto ?? 1;
}

/** redondea a lo que tiene sentido escribir (centésimas) */
export const redondear = (x: number): number => Math.round(x * 100) / 100;

/** «0,15 ml», «24 U», «3 hilos» */
export function cantidadTexto(x: number | null, unidad: string | null): string {
  if (x == null || !unidad) return '—';
  return `${redondear(x).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ${unidad}`;
}

export interface Total {
  producto: Producto;
  marcas: number;
  /** puntos o líneas sueltos (contando el espejo) y zonas */
  pinchazos: number;
  total: number | null;
  envase: { cantidad: number; nombre: string } | null;
  envases: number | null;
}

/** lo que suma cada producto del plan, en el orden de la lista de productos */
export function totales(plan: Plan): Total[] {
  const out: Total[] = [];
  for (const pr of PRODUCTOS) {
    const suyas = plan.marcas.filter((m) => m.producto === pr.id);
    if (!suyas.length) continue;
    const total = pr.unidad
      ? redondear(suyas.reduce((s, m) => s + (m.cantidad ?? 0) * veces(m), 0))
      : null;
    const tam = plan.envases[pr.id] ?? pr.envase?.cantidad;
    const envase = pr.envase && tam ? { cantidad: tam, nombre: pr.envase.nombre } : null;
    out.push({
      producto: pr,
      marcas: suyas.length,
      pinchazos: suyas.reduce((s, m) => s + veces(m), 0),
      total,
      envase,
      // se redondea hacia arriba: un vial empezado es un vial que se abre
      envases: envase && total ? Math.ceil(total / envase.cantidad - 1e-9) : null,
    });
  }
  return out;
}

/** el número de cada marca en el dibujo y en la lista: por orden de creación */
export const numeros = (marcas: MarcaPlan[]): Map<string, number> =>
  new Map(marcas.map((m, i) => [m.id, i + 1]));

/** la misma marca al otro lado de la cara */
export const reflejar = (xs: number[]): number[] => xs.map((v, i) => (i % 3 === 0 ? -v : v));

/** O planejamento que veio da ficha; o que não se entende fica de fora. */
export function leerPlan(x: unknown, datos: Partial<DatosPlan> = {}): Plan {
  const base = planVacio();
  const crudo = (x && typeof x === 'object' ? x : {}) as Partial<Plan>;
  return {
    datos: { ...base.datos, ...datos, ...(crudo.datos ?? {}), ...(datos.paciente ? { paciente: datos.paciente } : {}) },
    marcas: (Array.isArray(crudo.marcas) ? crudo.marcas : []).filter(
      (m): m is MarcaPlan =>
        !!m && typeof m.id === 'string' && !!PRODUCTO[m.producto] && ['punto', 'linea', 'zona'].includes(m.tipo) && Array.isArray(m.puntos),
    ),
    envases: crudo.envases && typeof crudo.envases === 'object' ? crudo.envases : {},
  };
}
