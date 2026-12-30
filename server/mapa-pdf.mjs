/** Mapa de injetáveis em PDF, para o paciente: as imagens do 3D com os pontos numerados, os totais e a lista de pontos. */
import { jsPDF } from "jspdf";
import { caixasPdf, estiloPdf, topoPdf } from "./aparencia-docs.mjs";
import { cabecalhoDaClinica, diaDe, letras } from "./recibos.mjs";
import { ehJpg, falha, limpo } from "./rotas-util.mjs";

const TIPO = { toxina: "Toxina botulínica", preenchedor: "Preenchedor", bioestimulador: "Bioestimulador", skinbooster: "Skinbooster", lipolitico: "Lipolítico", fios: "Fios", outro: "Outro" };
const numero = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const produtoDe = (p) => p.produto || p.previsto || TIPO[p.tipo] || "";

/** Até 3 fotos JPEG quadradas, tiradas pela tela. Sem 3D, o PDF sai só com a lista. */
export function lerImagens(lista) {
  if (lista === undefined) return [];
  if (!Array.isArray(lista) || lista.length > 3) throw falha(400, "Confira as imagens do mapa.", "INVALID_IMAGE");
  return lista.map((i) => {
    const buf = Buffer.from(String(i?.jpeg || ""), "base64");
    if (buf.length > 1_500_000 || !ehJpg(buf)) throw falha(400, "Confira as imagens do mapa.", "INVALID_IMAGE");
    return { titulo: limpo(i.titulo, 40), buf };
  });
}

export function montarMapaPdf(c, p, mapa, { imagens = [], observacoes = false } = {}) {
  const d = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const { a, fonte, escala, vao, texto: corDoTitulo } = estiloPdf(c);
  const [E, D, FIM] = [18, 192, 280];
  let y = 20;
  const cx = caixasPdf(d, c, { E, D, comoContrato: true });
  let aberta = false;
  const abrir = (mm = 24) => {
    if (y + mm > FIM) {
      d.addPage();
      y = 20;
    }
    y = cx.abrir(y);
    aberta = true;
  };
  const fechar = () => {
    y = cx.fechar(y);
    aberta = false;
  };
  // A caixa que não cabe fecha nesta folha e continua na outra.
  const cabe = (mm) => {
    if (y + mm <= FIM - (aberta ? cx.pad : 0)) return;
    if (aberta) cx.fechar(y);
    d.addPage();
    y = aberta ? cx.abrir(16) : 20;
  };
  const linha = (texto, { tam = 10, forte = false, cor = 40, x = E + (aberta ? cx.pad : 0), largura = D - x - (aberta ? cx.pad : 0) } = {}) => {
    const t = letras(texto);
    if (!t) return;
    tam *= escala;
    d.setFont(fonte, forte ? "bold" : "normal").setFontSize(tam);
    const alto = tam * 0.3528 * 1.4;
    for (const l of d.splitTextToSize(t, largura)) {
      cabe(alto);
      // Uma página nova volta à fonte padrão do arquivo.
      d.setFont(fonte, forte ? "bold" : "normal").setFontSize(tam).setTextColor(...[cor].flat());
      d.text(l, x, y);
      y += alto;
    }
  };
  const aplicado = mapa.status === "aplicado";
  const titulo = mapa.title || (mapa.area === "facial" ? "Mapa facial" : "Mapa corporal");
  d.setProperties({ title: letras(titulo), creator: "Sistema de Atendimento em Estética" });

  y = topoPdf(d, c, cabecalhoDaClinica(c), { E, D, y, letras }) + 7 + 4 * vao;
  y -= 6;
  abrir();
  y += 1;
  linha(titulo, { tam: 17, forte: true, cor: corDoTitulo });
  linha(aplicado ? "Aplicação de injetáveis" : "Planejamento de injetáveis", { tam: 10, cor: 90 });
  fechar();
  abrir();
  linha(`Paciente: ${p.name}`, { tam: 11, forte: true });
  linha(aplicado ? `Aplicado em ${diaDe(mapa.appliedAt)} por ${mapa.appliedBy}${mapa.appliedRegistry ? ` (${mapa.appliedRegistry})` : ""}` : `Planejamento de ${diaDe(mapa.createdAt)}, por ${mapa.createdBy}. Ainda não aplicado.`, { tam: 11 });
  fechar();

  if (imagens.length) {
    const vao = 5;
    const lado = Math.min(imagens.length === 1 ? 100 : 86, (D - E - cx.pad * 2 - vao * (imagens.length - 1)) / imagens.length);
    abrir(lado + 16);
    y -= 3;
    const x0 = (E + D - lado * imagens.length - vao * (imagens.length - 1)) / 2;
    imagens.forEach((im, i) => {
      const x = x0 + i * (lado + vao);
      d.addImage(im.buf, "JPEG", x, y, lado, lado);
      d.setFont(fonte, "normal").setFontSize(9).setTextColor(90).text(letras(im.titulo), x + lado / 2, y + lado + 4.5, { align: "center" });
    });
    y += lado + 9;
    if (mapa.area === "facial" && mapa.modelo !== "rosto") linha("Mapa feito em um modelo antigo: as posições nas imagens são aproximadas.", { tam: 9, cor: 90 });
    fechar();
  }

  const totais = new Map();
  for (const x of mapa.pontos) if (x.dose) totais.set(`${produtoDe(x)}|${x.unidade}`, Math.round(((totais.get(`${produtoDe(x)}|${x.unidade}`) || 0) + x.dose) * 1000) / 1000);
  if (totais.size) {
    abrir();
    linha("Total por produto", { tam: 12, forte: true, cor: corDoTitulo });
    for (const [k, total] of totais) linha(`${numero(total)} ${k.slice(k.lastIndexOf("|") + 1)} de ${k.slice(0, k.lastIndexOf("|"))}`);
    fechar();
  }

  abrir();
  linha("Pontos", { tam: 12, forte: true, cor: corDoTitulo });
  y += 1;
  mapa.pontos.forEach((x, i) => {
    cabe(11);
    const topo = y;
    linha(`${i + 1}`, { forte: true, largura: 8 });
    y = topo;
    linha(x.label, { forte: true, x: E + cx.pad + 9 });
    linha([produtoDe(x), x.dose ? `${numero(x.dose)} ${x.unidade}` : "", x.plano, x.lote ? `lote ${x.lote}` : "", x.validade ? `validade ${x.validade.split("-").reverse().join("/")}` : "", observacoes ? x.nota : ""].filter(Boolean).join("  |  "), { tam: 9, cor: 90, x: E + cx.pad + 9 });
    y += 2 * vao;
  });
  y -= 2 * vao;
  fechar();
  if (observacoes && mapa.notes) {
    abrir();
    linha("Observações", { tam: 12, forte: true, cor: corDoTitulo });
    linha(mapa.notes);
    fechar();
  }
  if (a.rodape) {
    y += 4;
    cabe(12);
    linha(a.rodape.replace(/\s*\n\s*/g, "  |  "), { tam: 9, cor: 90 });
  }
  const paginas = d.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    d.setPage(i);
    d.setFont(fonte, "normal").setFontSize(8.5).setTextColor(110).text(letras(`${c.name}  |  Emitido em ${diaDe(new Date().toISOString())}  |  Página ${i} de ${paginas}`), 105, 289, { align: "center" });
  }
  return { nome: aplicado ? "mapa-da-aplicacao.pdf" : "mapa-do-planejamento.pdf", buf: Buffer.from(d.output("arraybuffer")) };
}
