export type Familia = { nome: string; busca: RegExp; riscos: string; cuidados: string };
export const FAMILIAS: Familia[];
export function semAcento(t: string): string;
export function familiasDe(nome: string): Familia[];
