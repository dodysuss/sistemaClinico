import type { AppointmentItem, Expediente } from "./api";

export const somaDias = (d: string, n: number) => {
  const dt = new Date(`${d}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
};
export const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
export const horaDe = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const duracao = (m: number) => (m < 60 ? `${m}min` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}min` : `${m / 60}h`);

export interface HorarioLivre {
  professionalId: string;
  inicio: number;
  fim: number;
}

/**
 * Janelas livres do dia de cada profissional: expediente menos almoço, consultas e bloqueios.
 * Hoje, o que já passou não conta (arredonda para o próximo quarto de hora). Ignora sobras de menos de 15 minutos.
 */
export function horariosLivres(dia: string, professionalIds: string[], expediente: Expediente | undefined, agenda: AppointmentItem[], hoje: string, agora: number): HorarioLivre[] {
  if (dia < hoje) return [];
  const livres: HorarioLivre[] = [];
  for (const id of professionalIds) {
    const exp = expediente?.[dia]?.[id];
    if (!exp) continue;
    const ocupado = agenda
      .filter((a) => a.professionalId === id && a.date === dia && a.status !== "cancelled" && a.status !== "no_show")
      .map((a): [number, number] => [minutos(a.time), minutos(a.time) + a.durationMin]);
    if (exp.almoco) ocupado.push(exp.almoco);
    ocupado.sort((a, b) => a[0] - b[0]);
    let cursor = dia === hoje ? Math.max(exp.inicio, Math.ceil(agora / 15) * 15) : exp.inicio;
    for (const [ini, fim] of [...ocupado, [exp.fim, exp.fim] as [number, number]]) {
      const ate = Math.min(ini, exp.fim);
      if (ate - cursor >= 15) livres.push({ professionalId: id, inicio: cursor, fim: ate });
      cursor = Math.max(cursor, fim);
    }
  }
  return livres.sort((a, b) => a.inicio - b.inicio);
}

export type RitmoRepeticao = "semana" | "quinzena" | "mes" | "dias";

/** Datas da repetição, contando a primeira. No fim do mês, o dia 31 vira o último dia do mês. */
export function datasDaRepeticao(inicio: string, ritmo: RitmoRepeticao, dias: number, vezes: number): string[] {
  return Array.from({ length: vezes }, (_, i) => {
    if (ritmo !== "mes") return somaDias(inicio, i * (ritmo === "semana" ? 7 : ritmo === "quinzena" ? 14 : dias));
    const [a, m, d] = inicio.split("-").map(Number);
    const ultimo = new Date(Date.UTC(a, m + i, 0)).getUTCDate();
    return new Date(Date.UTC(a, m - 1 + i, Math.min(d, ultimo), 12)).toISOString().slice(0, 10);
  });
}

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** "ter, 29/12", com o ano quando não é o de hoje. */
export const diaCurto = (d: string) =>
  `${SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()]}, ${d.slice(8, 10)}/${d.slice(5, 7)}${d.slice(0, 4) === String(new Date().getFullYear()) ? "" : `/${d.slice(2, 4)}`}`;
