import { A4, Pdf, medir, partir } from './pdf';
import { PRODUCTO, cantidadTexto, numeros, totales, type MarcaPlan, type Plan } from './plan';
import type { ZonaId } from './zonas-ids';

// El PDF del plan de tratamiento: arriba los datos; luego la cara de frente y de los dos lados con las marcas numeradas; lo que suma
// cada producto (con los viales o jeringas que hacen falta); el detalle marca a marca y las notas. Cada parte va en su caja,
// con los colores de los demás documentos de la clínica. No lleva firma: la del paciente se pide por el móvil.

export interface FotoPlan {
  titulo: string;
  jpeg: Uint8Array;
  lado: number;
}

/** o nome da clínica e as cores dos documentos dela */
export interface DocumentoClinica {
  clinica: string;
  contato: string;
  cor: string;
  /** a cor escurecida para ler no branco */
  texto: string;
  fundo: string;
  linha: string;
  caixas: boolean;
}
const PADRAO: DocumentoClinica = { clinica: '', contato: '', cor: '#6b4bb8', texto: '#6b4bb8', fundo: '#edebf6', linha: '#c3bbd7', caixas: true };

const M = 40; // margen
const DER = A4.ancho - M;
const ABAJO = A4.alto - 56; // donde empieza el pie
const SUAVE = '#6b6b73';
const PAD = 14; // aire dentro de las cajas
const VAO = 12; // entre caja y caja
const avisoPdf = (conPaciente: boolean): string =>
  (conPaciente
    ? 'Planejamento para orientar, desenhado sobre uma cabeça 3D calculada a partir de fotos do paciente: é aproximada e não vale como fotografia clínica.'
    : 'Planejamento para orientar, desenhado sobre um modelo 3D genérico: não é uma fotografia do paciente.') +
  ' Não substitui a avaliação clínica nem o consentimento informado; doses, volumes e técnica são decididos pelo profissional.';

const fechaTexto = (f: string): string => {
  const [a, m, d] = f.split('-');
  return a && m && d ? `${d}/${m}/${a}` : f;
};
/** «vial» → «viales», «jeringa» → «jeringas», «vial reconstituido» → «viales reconstituidos» */
/** o nome cortado para não invadir a coluna do lado (os serviços da clínica podem ter nome comprido) */
export function recortar(s: string, tam: number, ancho: number, negrita = false): string {
  if (medir(s, tam, negrita) <= ancho) return s;
  let t = s;
  while (t && medir(`${t}...`, tam, negrita) > ancho) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

export const plural = (s: string, n: number): string =>
  n === 1 ? s : s.split(' ').map((w) => (/[aeiouáéíóú]$/i.test(w) ? `${w}s` : `${w}es`)).join(' ');

export function tipoTexto(m: MarcaPlan): string {
  const base = m.tipo === 'punto' ? 'Ponto' : m.tipo === 'linea' ? 'Linha' : 'Região';
  return m.espejo && m.tipo !== 'zona' ? `${base}, dos dois lados` : base;
}

export function cantidadMarca(m: MarcaPlan): string {
  const u = PRODUCTO[m.producto]?.unidad ?? null;
  const t = cantidadTexto(m.cantidad, u);
  if (t === '—') return t;
  if (m.tipo === 'zona') return `${t} no total`;
  return m.espejo ? `${t} por lado` : t;
}

/** `conPaciente`: las fotos son de la cabeza hecha con sus fotos, no de la de porcelana (cambia la advertencia del pie) */
export function informe(
  plan: Plan,
  fotos: FotoPlan[],
  nombreZona: (id: ZonaId) => string,
  conPaciente = false,
  doc: DocumentoClinica = PADRAO,
): Uint8Array {
  const pdf = new Pdf();
  const aviso = avisoPdf(conPaciente);
  const d = plan.datos;
  const IZQ = M + PAD;
  const FIN = DER - PAD;
  let y = 40;

  const pintar = (x: number, arriba: number, w: number, h: number): void => {
    if (doc.caixas) pdf.rect(x, arriba, w, h, { relleno: doc.fundo, borde: doc.linha, grosor: 0.7, radio: 10 });
  };
  // una caja se pinta por debajo al cerrarla; si no cabe, se cierra en esta hoja y sigue en la otra
  let arriba = 0;
  let desde = 0;
  const abrir = (alto: number): void => {
    if (y + alto > ABAJO) {
      pdf.pagina();
      y = 40;
    }
    arriba = y;
    desde = pdf.marca();
    y += PAD;
  };
  const cerrar = (): void => {
    const h = y + PAD - arriba;
    pdf.debajo(desde, () => pintar(M, arriba, DER - M, h));
    y = arriba + h + VAO;
  };
  const sigue = (alto: number): boolean => {
    if (y + alto + PAD <= ABAJO) return false;
    cerrar();
    pdf.pagina();
    y = 40;
    abrir(0);
    return true;
  };
  const rotulo = (s: string): void => {
    pdf.texto(IZQ, y + 9, s, { tam: 12, negrita: true, color: doc.texto });
    y += 14;
  };

  // —— la clínica ——
  if (doc.clinica) {
    pdf.texto(M, y + 11, recortar(doc.clinica, 13, DER - M, true), { tam: 13, negrita: true });
    if (doc.contato) pdf.texto(M, y + 25, recortar(doc.contato, 9, DER - M), { tam: 9, color: SUAVE });
    y += doc.contato ? 34 : 20;
    pdf.linea(M, y, DER, y, doc.cor, 1.4);
    y += 14;
  }

  // —— título y datos ——
  abrir(60);
  pdf.texto(IZQ, y + 14, 'Planejamento facial', { tam: 18, negrita: true, color: doc.texto });
  y += 18;
  cerrar();
  const ancho = (DER - M - VAO * 2) / 3;
  [
    ['Paciente', d.paciente || '—'],
    ['Profissional', d.profesional || '—'],
    ['Data', fechaTexto(d.fecha)],
  ].forEach(([t, v], i) => {
    const x = M + i * (ancho + VAO);
    pintar(x, y, ancho, 44);
    pdf.texto(x + PAD, y + 18, t, { tam: 8.5, color: SUAVE });
    pdf.texto(x + PAD, y + 33, recortar(v, 10, ancho - PAD * 2, true), { tam: 10, negrita: true });
  });
  y += 44 + VAO;

  // —— las tres vistas: la de frente grande, los lados a su derecha ——
  const tot = totales(plan);
  if (fotos.length) {
    // si todo cabe en una hoja achicando un poco las fotos, se achican: una sola página se archiva mejor
    const resto =
      PAD * 2 + VAO +
      PAD * 2 + 14 + Math.max(1, tot.length) * 18 + VAO +
      (plan.marcas.length ? PAD * 2 + 32 + plan.marcas.reduce((n, m) => n + (m.nota ? 32 : 20), 0) + VAO : 0) +
      (d.notas.trim() ? PAD * 2 + 18 + partir(d.notas.trim(), 10, FIN - IZQ).length * 13.5 + VAO : 0) +
      partir(aviso, 8.5, DER - M).length * 11.5 + 10;
    const cabe = ABAJO - y - resto;
    const grande = Math.min(310, cabe >= 170 ? Math.floor(cabe) : 310);
    const peque = (grande - 10) / 2;
    const x0 = (A4.ancho - grande - 10 - peque) / 2;
    abrir(grande + PAD * 2);
    const huecos = [
      { x: x0, y, l: grande },
      { x: x0 + grande + 10, y, l: peque },
      { x: x0 + grande + 10, y: y + peque + 10, l: peque },
    ];
    fotos.slice(0, 3).forEach((f, i) => {
      const h = huecos[i];
      pdf.imagen(f.jpeg, f.lado, f.lado, h.x, h.y, h.l, h.l);
      pdf.rect(h.x, h.y, h.l, h.l, { borde: doc.linha, grosor: 0.6 });
      pdf.texto(h.x + 8, h.y + 16, f.titulo, { tam: 8, color: SUAVE });
    });
    y += grande;
    cerrar();
  }

  // —— lo que suma cada producto ——
  abrir(60);
  rotulo('Procedimentos e produtos');
  if (!tot.length) {
    y += 14;
    pdf.texto(IZQ, y, 'Nenhuma marcação ainda.', { tam: 10, color: SUAVE });
  }
  for (const t of tot) {
    sigue(18);
    y += 18;
    pdf.circulo(IZQ + 4, y - 3.5, 4, { relleno: t.producto.color });
    pdf.texto(IZQ + 14, y, recortar(t.producto.nombre, 10, 170, true), { tam: 10, negrita: true });
    const partes: string[] = [];
    const suyas = plan.marcas.filter((m) => m.producto === t.producto.id);
    const cuenta = (tipo: MarcaPlan['tipo']): number =>
      suyas.filter((m) => m.tipo === tipo).reduce((s, m) => s + (m.espejo && tipo !== 'zona' ? 2 : 1), 0);
    const [np, nl, nz] = [cuenta('punto'), cuenta('linea'), cuenta('zona')];
    if (np) partes.push(`${np} ${np === 1 ? 'ponto' : 'pontos'}`);
    if (nl) partes.push(`${nl} ${nl === 1 ? 'linha' : 'linhas'}`);
    if (nz) partes.push(`${nz} ${nz === 1 ? 'região' : 'regiões'}`);
    pdf.texto(IZQ + 190, y, partes.join(' · '), { tam: 9.5, color: SUAVE });
    const derecha = [
      t.total != null ? cantidadTexto(t.total, t.producto.unidad) : '',
      t.envases && t.envase
        ? `${t.envases} ${plural(t.envase.nombre, t.envases)} de ${cantidadTexto(t.envase.cantidad, t.producto.unidad)}`
        : '',
    ]
      .filter(Boolean)
      .join('  ·  ');
    pdf.texto(FIN, y, derecha, { tam: 10, negrita: true, alinear: 'der' });
  }
  cerrar();

  // —— marca a marca ——
  const cols = { n: IZQ, prod: IZQ + 30, zona: IZQ + 180, tipo: IZQ + 300, cant: FIN };
  const cabeceraTabla = (): void => {
    rotulo('Detalhes');
    y += 13;
    const e = { tam: 8.5, negrita: true, color: doc.texto };
    pdf.texto(cols.n + 4, y, 'Nº', e);
    pdf.texto(cols.prod, y, 'Procedimento', e);
    pdf.texto(cols.zona, y, 'Região', e);
    pdf.texto(cols.tipo, y, 'Marcação', e);
    pdf.texto(cols.cant, y, 'Quantidade', { ...e, alinear: 'der' });
    y += 5;
    pdf.linea(IZQ, y, FIN, y, doc.cor, 0.9);
  };
  const nums = numeros(plan.marcas);
  if (plan.marcas.length) {
    abrir(80);
    cabeceraTabla();
    plan.marcas.forEach((m, i) => {
      if (sigue(m.nota ? 32 : 20)) cabeceraTabla();
      else if (i) pdf.linea(IZQ, y + 6.5, FIN, y + 6.5, doc.linha, 0.4);
      y += 20;
      const pr = PRODUCTO[m.producto];
      pdf.circulo(cols.n + 9, y - 3.5, 7, { relleno: '#ffffff', borde: pr.color, grosor: 1.4 });
      pdf.texto(cols.n + 9, y - 0.8, String(nums.get(m.id)), { tam: 7.5, negrita: true, alinear: 'centro' });
      pdf.texto(cols.prod, y, recortar(pr.nombre, 9.5, 144), { tam: 9.5 });
      pdf.texto(cols.zona, y, m.zona ? nombreZona(m.zona) : '—', { tam: 9.5 });
      pdf.texto(cols.tipo, y, tipoTexto(m), { tam: 9.5, color: SUAVE });
      pdf.texto(cols.cant, y, cantidadMarca(m), { tam: 9.5, alinear: 'der' });
      if (m.nota) {
        y += 12;
        pdf.texto(cols.prod, y, recortar(m.nota, 8.5, FIN - cols.prod), { tam: 8.5, color: SUAVE });
      }
    });
    cerrar();
  }

  // —— notas ——
  if (d.notas.trim()) {
    abrir(60);
    rotulo('Observações');
    for (const l of partir(d.notas.trim(), 10, FIN - IZQ)) {
      sigue(14);
      y += 13.5;
      pdf.texto(IZQ, y, l, { tam: 10 });
    }
    cerrar();
  }

  // —— aviso ——
  // la misma altura que se reservó al medir las fotos: si no, el aviso se iba solo a otra hoja
  if (y + partir(aviso, 8.5, DER - M).length * 11.5 + 8 > ABAJO) {
    pdf.pagina();
    y = 40;
  }
  pdf.parrafo(M, y + 8, aviso, DER - M, { tam: 8.5, color: SUAVE });

  // —— pie de todas las páginas ——
  const n = pdf.total;
  for (let i = 0; i < n; i++) {
    pdf.irA(i);
    pdf.linea(M, A4.alto - 40, DER, A4.alto - 40, doc.linha, 0.4);
    pdf.texto(M, A4.alto - 26, `Planejamento facial${d.paciente ? ` · ${d.paciente}` : ''} · ${fechaTexto(d.fecha)}`, {
      tam: 8,
      color: SUAVE,
    });
    pdf.texto(DER, A4.alto - 26, `Página ${i + 1} de ${n}`, { tam: 8, color: SUAVE, alinear: 'der' });
  }
  return pdf.bytes({ titulo: `Planejamento facial${d.paciente ? ` - ${d.paciente}` : ''}`, autor: d.profesional });
}
