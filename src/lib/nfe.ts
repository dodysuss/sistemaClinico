/** Lê o XML da nota fiscal (NF-e) no próprio navegador. O arquivo não sai do computador: só os campos da compra são usados. */
import type { Endereco } from "./api";

export interface ItemNota {
  codigo: string;
  ean: string;
  nome: string;
  unidade: string;
  qtd: number;
  valorCents: number;
  lote: string;
  validade: string;
}
export interface Nota {
  chave: string;
  nota: string;
  serie: string;
  emitidaEm: string;
  paraDoc: string;
  fornecedor: { doc: string; name: string; razao: string; ie: string; phone: string; endereco: Endereco };
  itens: ItemNota[];
  freteCents: number;
  impostoCents: number;
  outrosCents: number;
  descontoCents: number;
  totalCents: number;
  parcelas: Array<{ vence: string; valorCents: number }>;
}

const MAX_BYTES = 3_000_000;

export async function lerNota(arquivo: File): Promise<Nota> {
  if (arquivo.size > MAX_BYTES) throw new Error("Este arquivo é grande demais para ser uma nota.");
  const bytes = await arquivo.arrayBuffer();
  let xml = new TextDecoder("utf-8").decode(bytes);
  if (/encoding=["'](iso-8859-1|windows-1252)["']/i.test(xml.slice(0, 200))) xml = new TextDecoder("windows-1252").decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Este arquivo não é o XML de uma nota fiscal.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const inf = doc.getElementsByTagNameNS("*", "infNFe")[0];
  if (doc.getElementsByTagName("parsererror").length || !inf) throw new Error("Este arquivo não é o XML de uma nota fiscal de produto (NF-e).");

  const filho = (e: Element | undefined, nome: string) => (e ? [...e.children].find((c) => c.localName === nome) : undefined);
  const em = (e: Element | undefined, ...caminho: string[]) => caminho.reduce<Element | undefined>((x, n) => filho(x, n), e);
  const txt = (e: Element | undefined, ...caminho: string[]) => em(e, ...caminho)?.textContent?.trim() || "";
  const cents = (v: string) => Math.round((Number(v) || 0) * 100);
  const docDe = (e: Element | undefined) => txt(e, "CNPJ") || txt(e, "CPF");

  const itens: ItemNota[] = [];
  for (const det of [...inf.children].filter((c) => c.localName === "det")) {
    const p = filho(det, "prod");
    const ean = [txt(p, "cEAN"), txt(p, "cEANTrib")].find((x) => /^\d{8,14}$/.test(x)) || "";
    const base = { codigo: txt(p, "cProd").slice(0, 60), ean, nome: txt(p, "xProd").slice(0, 160), unidade: txt(p, "uCom").slice(0, 10) };
    const qtd = Number(txt(p, "qCom")) || 0;
    // indTot 0: o item aparece na nota, mas não entra no total.
    const valor = txt(p, "indTot") === "0" ? 0 : cents(txt(p, "vProd"));
    const lotes = p ? [...p.children].filter((c) => c.localName === "rastro").map((r) => ({ lote: txt(r, "nLote"), qtd: Number(txt(r, "qLote")) || 0, validade: txt(r, "dVal").slice(0, 7) })) : [];
    if (lotes.length > 1 && Math.abs(lotes.reduce((n, l) => n + l.qtd, 0) - qtd) < 0.001) {
      // Mais de um lote no mesmo item: cada lote vira uma linha.
      let resta = valor;
      lotes.forEach((l, i) => {
        const v = i === lotes.length - 1 ? resta : Math.round((valor * l.qtd) / qtd);
        resta -= v;
        itens.push({ ...base, qtd: l.qtd, valorCents: v, lote: l.lote, validade: l.validade });
      });
    } else itens.push({ ...base, qtd, valorCents: valor, lote: lotes.length === 1 ? lotes[0].lote : "", validade: lotes.length === 1 ? lotes[0].validade : "" });
  }
  if (!itens.length) throw new Error("Esta nota não tem produtos.");

  const tot = em(inf, "total", "ICMSTot");
  const freteCents = cents(txt(tot, "vFrete"));
  const outrosCents = cents(txt(tot, "vSeg")) + cents(txt(tot, "vOutro"));
  const totalCents = cents(txt(tot, "vNF"));
  let descontoCents = cents(txt(tot, "vDesc"));
  // O imposto é o que falta para fechar com o total da nota: assim o custo bate com o que será pago.
  const dif = totalCents - (itens.reduce((n, i) => n + i.valorCents, 0) + freteCents + outrosCents - descontoCents);
  if (dif < 0) descontoCents -= dif;

  const emit = filho(inf, "emit");
  const end = filho(emit, "enderEmit");
  const cobr = filho(inf, "cobr");
  const parcelas = (cobr ? [...cobr.children] : []).filter((c) => c.localName === "dup").map((d) => ({ vence: txt(d, "dVenc"), valorCents: cents(txt(d, "vDup")) })).filter((d) => d.vence && d.valorCents);
  const ide = filho(inf, "ide");
  const razao = txt(emit, "xNome");
  return {
    chave: (inf.getAttribute("Id") || "").replace(/^NFe/, ""),
    nota: txt(ide, "nNF"),
    serie: txt(ide, "serie"),
    emitidaEm: (txt(ide, "dhEmi") || txt(ide, "dEmi")).slice(0, 10),
    paraDoc: docDe(filho(inf, "dest")),
    fornecedor: {
      doc: docDe(emit), razao, name: txt(emit, "xFant") || razao, ie: txt(emit, "IE"), phone: txt(end, "fone"),
      endereco: { cep: txt(end, "CEP"), rua: txt(end, "xLgr"), numero: txt(end, "nro"), complemento: txt(end, "xCpl"), bairro: txt(end, "xBairro"), cidade: txt(end, "xMun"), uf: txt(end, "UF") },
    },
    itens, freteCents, outrosCents, descontoCents, impostoCents: Math.max(0, dif), totalCents,
    parcelas: parcelas.reduce((n, x) => n + x.valorCents, 0) === totalCents ? parcelas : [],
  };
}
