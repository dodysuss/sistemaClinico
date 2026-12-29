/** Horário de atendimento da semana, do jeito que o servidor guarda e do jeito que a tela mostra. */
export type DiaDaSemana = { enabled: boolean; start: string; end: string; lunchStart: string; lunchEnd: string; pausas?: Periodo[] };
export type Periodo = { start: string; end: string };
export type Semana = Record<number, DiaDaSemana>;

export const DIAS_DA_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
/** Segunda primeiro, como a clínica pensa a semana. */
export const ORDEM_DOS_DIAS = [1, 2, 3, 4, 5, 6, 0];

/** Das 8h às 18h com almoço vira dois períodos; dia fechado vira lista vazia. */
export function periodosDoDia(d: DiaDaSemana | undefined): Periodo[] {
  if (!d?.enabled) return [];
  const vaos = [{ start: d.lunchStart, end: d.lunchEnd }, ...(d.pausas || [])].filter((v) => v.start && v.end && v.end > v.start).sort((a, b) => a.start.localeCompare(b.start));
  const out: Periodo[] = [];
  let ini = d.start;
  for (const v of vaos) {
    if (v.start > ini) out.push({ start: ini, end: v.start });
    ini = v.end;
  }
  if (d.end > ini) out.push({ start: ini, end: d.end });
  return out;
}

/** "08:30" vira "8h30". */
export const hora = (t: string) => {
  const [h, m] = t.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
};
const CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** "Seg a sex, 8h às 18h · Sáb, 8h às 12h": junta dias seguidos com o mesmo horário. */
export function rotuloDoHorario(h: Record<number, { enabled: boolean; start: string; end: string } | undefined>): string {
  const grupos: Array<{ de: number; ate: number; faixa: string }> = [];
  for (const d of ORDEM_DOS_DIAS) {
    const dia = h[d];
    if (!dia?.enabled) continue;
    const faixa = `${hora(dia.start)} às ${hora(dia.end)}`;
    const ult = grupos[grupos.length - 1];
    if (ult && (ult.ate + 1) % 7 === d && ult.faixa === faixa) ult.ate = d;
    else grupos.push({ de: d, ate: d, faixa });
  }
  if (!grupos.length) return "Horário a combinar";
  return grupos.map((g) => `${g.de === g.ate ? CURTOS[g.de] : `${CURTOS[g.de]} a ${CURTOS[g.ate].toLowerCase()}`}, ${g.faixa}`).join(" · ");
}
