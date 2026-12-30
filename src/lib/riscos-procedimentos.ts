import { FAMILIAS, semAcento } from "../../server/procedimentos.mjs";

/**
 * Riscos e cuidados que entram no contrato conforme o nome do que foi contratado ({{riscos}}).
 * São os efeitos mais conhecidos de cada família: o responsável técnico revisa e pode mudar em cada contrato.
 */
export function riscosDe(nomes: string[]): string {
  const achadas = FAMILIAS.filter((f) => nomes.some((n) => f.busca.test(semAcento(n))));
  const outros = nomes.filter((n) => n.trim() && !FAMILIAS.some((f) => f.busca.test(semAcento(n))));
  return [
    ...achadas.map((f) => `**${f.nome}.** O que pode acontecer: ${f.riscos}. Cuidados: ${f.cuidados}.`),
    ...(outros.length ? [`**Demais serviços (${outros.join(", ")}).** Quando envolverem procedimento, o profissional explica os efeitos, os riscos e os cuidados próprios antes de começar e anota a explicação no prontuário. Sem essa explicação, o procedimento não é feito.`] : []),
  ].join("\n\n");
}
