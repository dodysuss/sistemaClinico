/** Tipos de despesa do Financeiro. O nome gravado no banco é o `id`. */
export const TIPOS_DESPESA = [
  { id: "despesa_operacional", label: "Geral" },
  { id: "aluguel", label: "Aluguel e condomínio" },
  { id: "contas_fixas", label: "Luz, água e internet" },
  { id: "salarios", label: "Salários e encargos" },
  { id: "insumos", label: "Materiais e insumos" },
  { id: "equipamentos", label: "Equipamentos e manutenção" },
  { id: "marketing", label: "Marketing" },
  { id: "impostos", label: "Impostos" },
  { id: "sistemas", label: "Sistemas e serviços" },
] as const;
const OUTROS: Record<string, string> = { estoque: "Compra de estoque", repasse: "Repasse da equipe", despesa_fixa: "Geral" };

export const nomeDaDespesa = (c: string) => TIPOS_DESPESA.find((t) => t.id === c)?.label || OUTROS[c] || c.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());
