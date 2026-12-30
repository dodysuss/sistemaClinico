import { formatCurrency, type PagamentoCombinado } from "./api";

/** Começo da linha do total, que aparece em letra pequena no documento e na página de assinatura. */
export const LINHA_DO_TOTAL = /^(\* Valor total: .*)$/m;

/**
 * Um item no pagamento combinado: a parcela em destaque e o total do item para ir pequeno embaixo.
 * `soma` é o preço dos itens e `final` o que o paciente paga: o desconto e a entrada entram na proporção de cada item.
 */
export function parcelar(valorCents: number, somaCents: number, finalCents: number, k?: PagamentoCombinado | null): { destaque: string; total: string } | null {
  if (!k || k.parcelas < 2 || !valorCents || !somaCents) return null;
  const total = Math.round((valorCents * finalCents) / somaCents);
  const entrada = Math.round((total * k.entradaCents) / finalCents);
  return {
    destaque: `${entrada ? `entrada de ${formatCurrency(entrada)} e mais ` : ""}${k.parcelas}x de ${formatCurrency(Math.round((total - entrada) / k.parcelas))}`,
    total: `Valor total: ${formatCurrency(total)}${total < valorCents ? ", já com o desconto" : ""}`,
  };
}
