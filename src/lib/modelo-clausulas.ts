/**
 * O modelo de contrato (Modelos e fichas) é guardado como um texto só. Aqui ele vira abertura, cláusulas e fecho para
 * editar, e volta a ser texto na hora de salvar.
 */
import type { CampoModelo, Clausula } from "./api";

export type PartesDoModelo = { abertura: string; clausulas: Clausula[]; fecho: string };

const TRACO = "----------";
const NOVA = /^CLÁUSULA \d+ª? *[—–:-] *(.+)$/i;
/** Modelos antigos: "1. OBJETO. A contratada…", com o título todo em maiúsculas. */
const ANTIGA = /^\d+\. +([A-ZÀ-Ú][A-ZÀ-Ú ,]+)\. +(.*)$/;

export function separar(body: string): PartesDoModelo {
  const linhas = body.replace(/\r\n?/g, "\n").split("\n");
  const nova = linhas.some((l) => NOVA.test(l));
  const abertura: string[] = [];
  const clausulas: Array<{ titulo: string; linhas: string[] }> = [];
  for (const l of linhas) {
    const m = l.match(nova ? NOVA : ANTIGA);
    if (m) clausulas.push({ titulo: m[1].trim(), linhas: nova ? [] : [m[2]] });
    else (clausulas.at(-1)?.linhas || abertura).push(l);
  }
  let fecho = "";
  const ultima = clausulas.at(-1);
  if (ultima) {
    const t = ultima.linhas;
    const traco = t.lastIndexOf(TRACO);
    const i = traco >= 0 ? traco : t.findIndex((l) => l.startsWith("{{clinica.cidade}}"));
    if (i >= 0) {
      fecho = t.slice(traco >= 0 ? i + 1 : i).join("\n").trim();
      ultima.linhas = t.slice(0, i);
    }
  }
  return { abertura: abertura.join("\n").trim(), clausulas: clausulas.map((c) => ({ titulo: c.titulo, texto: c.linhas.join("\n").trim() })), fecho };
}

export const juntar = ({ abertura, clausulas, fecho }: PartesDoModelo) =>
  [abertura.trim(), ...clausulas.map((c, n) => `CLÁUSULA ${n + 1}ª — ${c.titulo.trim()}\n\n${c.texto.trim()}`), fecho.trim() && `${clausulas.length ? `${TRACO}\n\n` : ""}${fecho.trim()}`].filter(Boolean).join("\n\n");

const TROCAS: Record<string, string> = {
  servicos: "{{venda.itens}}",
  pagamentos: "Pagamento: {{venda.pagamento}}",
  total: "{{venda.valor}}",
  pagamento: "",
  sessoes: "",
  contrato: "serviços contratados",
  vigencia: "a partir de {{venda.data}}. Validade para usar as sessões: {{venda.validade}}",
  paciente: "{{paciente.nome}}",
  clinica: "{{clinica.nome}}",
  riscos: "{{campo.riscos}}",
};

/** Contrato novo: as cláusulas padrão da clínica, com os dados que esta tela sabe preencher. */
export function modeloNovo(padrao: Clausula[]): PartesDoModelo & { fields: CampoModelo[] } {
  const trocar = (t: string) => t.replace(", referentes a {{contrato}}{{sessoes}}", "").replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => TROCAS[k.toLowerCase()] ?? m);
  const clausulas = padrao.map((c) => ({ titulo: trocar(c.titulo), texto: trocar(c.texto) }));
  return {
    abertura: `CONTRATO DE PRESTAÇÃO DE SERVIÇOS E TERMO DE CONSENTIMENTO

CONTRATADA: {{clinica.razao_social}}, CNPJ {{clinica.cnpj}}, {{clinica.endereco}}.
CONTRATANTE: {{paciente.nome}}, CPF {{paciente.cpf}}, telefone {{paciente.telefone}}, {{paciente.endereco}}.`,
    clausulas,
    fecho: "{{clinica.cidade}}, {{data.hoje}}.\n\nPaciente: {{paciente.nome}}\nCPF: {{paciente.cpf}}",
    fields: clausulas.some((c) => c.texto.includes("{{campo.riscos}}")) ? [{ id: "riscos", label: "Riscos e cuidados do procedimento", type: "paragrafo", required: true }] : [],
  };
}
