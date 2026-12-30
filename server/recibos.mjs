/**
 * Recibo de um pagamento do paciente, em PDF. O servidor monta o arquivo com o que está gravado:
 * a tela só diz qual é o pagamento. O mesmo PDF é baixado ou vai pelo WhatsApp.
 */
import express from "express";
import { jsPDF } from "jspdf";
import { caixasPdf, estiloPdf, topoPdf } from "./aparencia-docs.mjs";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { safeJsonParse } from "./db.mjs";
import { autorDe, comErro, conversaDoPaciente, digitos, falha, mandarArquivo, sha } from "./rotas-util.mjs";
import { audit } from "./security.mjs";

const FORMAS = { pix: "Pix", dinheiro: "Dinheiro", cash: "Dinheiro", cartao_credito: "Cartão de crédito", credit_card: "Cartão de crédito", cartao_debito: "Cartão de débito", debit_card: "Cartão de débito", transferencia: "Transferência", transfer: "Transferência", boleto: "Boleto" };
const UNIDADES = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CENTENAS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function ate999(n) {
  if (n === 100) return "cem";
  const resto = n % 100;
  return [CENTENAS[Math.floor(n / 100)], resto < 20 ? UNIDADES[resto] : [DEZENAS[Math.floor(resto / 10)], UNIDADES[resto % 10]].filter(Boolean).join(" e ")].filter(Boolean).join(" e ");
}

/** 123456 (centavos) → "mil duzentos e trinta e quatro reais e cinquenta e seis centavos". */
export function porExtenso(cents) {
  const reais = Math.floor(cents / 100);
  const c = cents % 100;
  const [milhoes, mil, uns] = [Math.floor(reais / 1e6), Math.floor(reais / 1000) % 1000, reais % 1000];
  const partes = [];
  if (milhoes) partes.push(`${ate999(milhoes)} ${milhoes === 1 ? "milhão" : "milhões"}`);
  if (mil) partes.push(mil === 1 ? "mil" : `${ate999(mil)} mil`);
  if (uns) partes.push(ate999(uns));
  // "mil e duzentos", "dois mil e dez", mas "mil duzentos e trinta".
  const comE = uns && (uns < 100 || uns % 100 === 0);
  const inteiro = partes.length > 1 && comE ? `${partes.slice(0, -1).join(" ")} e ${partes.at(-1)}` : partes.join(" ");
  const redondo = milhoes && !mil && !uns;
  const texto = [reais ? `${inteiro} ${redondo ? "de " : ""}${reais === 1 ? "real" : "reais"}` : "", c ? `${ate999(c)} ${c === 1 ? "centavo" : "centavos"}` : ""];
  return texto.filter(Boolean).join(" e ");
}

const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
/** Só o dia (2026-12-29) fica como está; data com hora vira o dia de Brasília. */
export const diaDe = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").reverse().join("/") : new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }));
const cpfBr = (v) => (digitos(v).length === 11 ? digitos(v).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : "");
const cnpjBr = (v) => String(v || "").replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\w{2})$/, "$1.$2.$3/$4-$5");
/** A fonte do PDF só tem as letras do português: emoji e símbolos raros saem. */
export const letras = (v) => String(v || "").normalize("NFC").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\n\x20-\x7e\u00a0-\u00ff]/g, "").replace(/ {2,}/g, " ").trim();

/** Curto, sempre o mesmo para o mesmo pagamento. */
const numeroDe = (t) => sha(t.id).slice(0, 8).toUpperCase();
/** "Botox (Ana Souza)" → "Botox": o nome já está no recibo. */
const servicoDe = (t, p) => (t.description.endsWith(`(${p.name})`) ? t.description.slice(0, -(p.name.length + 2)).trim() : t.description) || "Atendimento";

function endereco(c) {
  const e = safeJsonParse(c.endereco_json, null);
  if (!e) return c.address || "";
  return [[e.rua, e.numero].filter(Boolean).join(", "), e.complemento, e.bairro, [e.cidade, e.uf].filter(Boolean).join("/"), e.cep && `CEP ${e.cep}`].filter(Boolean).join(" - ");
}

/** Nome, CNPJ, endereço e contato da clínica: o topo dos PDFs do paciente. */
export const cabecalhoDaClinica = (c) => [
  [c.razao_social || c.name, { tam: 14, forte: true, cor: 20 }],
  ...(c.razao_social && c.razao_social !== c.name ? [[c.name, { tam: 10, cor: 90 }]] : []),
  ...(c.cnpj ? [[`CNPJ ${cnpjBr(c.cnpj)}`, { tam: 10, cor: 90 }]] : []),
  [endereco(c), { tam: 10, cor: 90 }],
  [[c.phone, c.email].filter(Boolean).join("  |  "), { tam: 10, cor: 90 }],
];

export function montarRecibo(c, p, t) {
  const d = new jsPDF({ unit: "mm", format: "a4", compress: false });
  const { a, fonte, escala, vao, texto: corDoTitulo } = estiloPdf(c);
  const [E, D] = [20, 190];
  let y = 24;
  const linha = (texto, { tam = 11, forte = false, cor = 40, x = E, alinhar = "left", largura = D - E } = {}) => {
    const limpo = letras(texto);
    if (!limpo) return;
    tam *= escala;
    d.setFont(fonte, forte ? "bold" : "normal").setFontSize(tam).setTextColor(...[cor].flat());
    const linhas = d.splitTextToSize(limpo, largura);
    d.text(linhas, x, y, { align: alinhar, lineHeightFactor: 1.4 });
    y += linhas.length * tam * 0.3528 * 1.4;
  };
  const numero = numeroDe(t);
  d.setProperties({ title: `Recibo ${numero}`, creator: "Sistema de Atendimento em Estética" });

  y = topoPdf(d, c, cabecalhoDaClinica(c), { E, D, y, letras }) + 10 + 6 * vao;

  const cx = caixasPdf(d, c, { E, D });
  const dentro = { x: E + cx.pad, largura: D - E - cx.pad * 2 };
  y = cx.abrir(y - 6) + 2;
  const topo = y;
  linha("RECIBO", { tam: 22, forte: true, cor: corDoTitulo, ...dentro });
  y = topo;
  linha(brl(t.amount_cents), { tam: 18, forte: true, cor: 20, x: D - cx.pad, alinhar: "right" });
  y = topo + 7 * escala;
  linha(`Nº ${numero}`, { tam: 10, cor: 90, ...dentro });
  y = cx.abrir(cx.fechar(y));

  const cpf = cpfBr(p.cpf);
  linha(`Recebemos de ${p.name}${cpf ? `, CPF ${cpf},` : ""} a quantia de ${brl(t.amount_cents)} (${porExtenso(t.amount_cents)}), referente a:`, { tam: 12, ...dentro });
  y += 2 * vao;
  linha(servicoDe(t, p), { tam: 12, forte: true, cor: 20, ...dentro });
  y = cx.abrir(cx.fechar(y));
  linha(`Data do pagamento: ${diaDe(t.paid_at || t.due_date)}`, dentro);
  linha(`Forma de pagamento: ${FORMAS[t.method] || "Pix"}${t.installments > 1 ? ` em ${t.installments} vezes` : ""}`, dentro);
  y = cx.fechar(y) + 5;
  linha("Por ser verdade, damos quitação do valor acima.");

  y += 32;
  d.setDrawColor(120).line(55, y, 155, y);
  y += 5;
  linha(c.responsavel_nome || c.razao_social || c.name, { tam: 11, forte: true, x: 105, alinhar: "center", largura: 100 });
  if (c.responsavel_nome) linha([c.razao_social || c.name, c.responsavel_registro].filter(Boolean).join(" - "), { tam: 10, cor: 90, x: 105, alinhar: "center", largura: 110 });
  y = a.rodape ? 272 : 280;
  linha(a.rodape.replace(/\s*\n\s*/g, "  |  "), { tam: 9, cor: 90 });
  linha(`Emitido em ${diaDe(new Date().toISOString())}. Este recibo não substitui a nota fiscal.`, { tam: 9, cor: 110 });
  return { numero, nome: `recibo-${numero}.pdf`, buf: Buffer.from(d.output("arraybuffer")) };
}

export function createRecibosRouter(db, { wa }) {
  const router = express.Router();
  const rota = comErro("recibos");
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  router.use((req, res, next) => (hasAccess(req, "recepcao") ? next() : res.status(403).json({ error: "Recibos são da recepção e da gestão.", code: "ROLE_FORBIDDEN" })));

  const reciboDe = (req) => {
    const t = db.prepare("SELECT * FROM transactions WHERE id = ? AND clinic_id = ? AND type = 'income'").get(req.params.id, req.clinic.id);
    const p = t?.patient_id && db.prepare("SELECT * FROM patients WHERE id = ? AND clinic_id = ?").get(t.patient_id, req.clinic.id);
    if (!p) throw falha(404, "Pagamento não encontrado.", "NOT_FOUND");
    if (t.status !== "paid") throw falha(409, "O recibo só sai depois que o pagamento entra.", "NOT_PAID");
    return { t, p, ...montarRecibo(db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id), p, t) };
  };

  router.get("/:id/pdf", rota((req, res) => {
    const r = reciboDe(req);
    audit(db, req, "receipt.generated", { meta: { transactionId: r.t.id, patientId: r.p.id } });
    res.setHeader("Content-Disposition", `attachment; filename="${r.nome}"`);
    mandarArquivo(res, r.buf, "application/pdf");
  }));

  router.post("/:id/whatsapp", rota(async (req, res) => {
    const r = reciboDe(req);
    const { numero, contato } = conversaDoPaciente(db, wa, req.clinic.id, r.p);
    if (!numero) throw falha(400, "O paciente está sem telefone válido na ficha.", "INVALID_PHONE");
    const primeiro = String(r.p.name || "").trim().split(/\s+/)[0] || "";
    const caption = `Olá${primeiro ? `, ${primeiro}` : ""}! Segue o recibo do seu pagamento na ${req.clinic.name}.`;
    const msg = await wa.sendFile(req.clinic.id, contato().id, { buf: r.buf, mime: "application/pdf", name: r.nome }, {
      caption,
      registro: `🧾 Recibo de ${brl(r.t.amount_cents)} enviado ao paciente`,
      author: autorDe(req),
      userId: req.user.id,
      meta: { recibo: r.t.id },
    });
    const enviado = msg.status !== "failed";
    audit(db, req, "receipt.sent", { meta: { transactionId: r.t.id, patientId: r.p.id, enviado } });
    res.json({ enviado, erro: enviado ? "" : msg.error || "O WhatsApp não enviou.", whatsappUrl: enviado ? "" : `https://wa.me/${numero}?text=${encodeURIComponent(caption)}` });
  }));

  return router;
}
