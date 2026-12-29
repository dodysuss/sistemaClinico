/**
 * Expediente: em que horas cada profissional atende num dia.
 *
 * A regra da semana vem do horário próprio da pessoa ou, sem ele, do horário da clínica. Por cima vêm as exceções:
 * férias, folgas e datas com horário especial. Vale a exceção mais específica: a da pessoa ganha da que é de todos,
 * e a mais curta ganha da mais longa (abrir um dia no meio das férias coletivas, por exemplo).
 */
import { safeJsonParse } from "./db.mjs";
import { falha } from "./rotas-util.mjs";

const MAX_PERIODOS = 5;

export function ensureExpedienteSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedule_exceptions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      professional_id TEXT DEFAULT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      starts_on TEXT NOT NULL,
      ends_on TEXT NOT NULL,
      periods_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE CASCADE,
      FOREIGN KEY(professional_id) REFERENCES professionals(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sched_exc ON schedule_exceptions(clinic_id, ends_on, starts_on);
  `);
}

/** "08:30" em minutos, ou null. */
export function minutosDaHora(v) {
  const m = String(v ?? "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}
const horaDosMinutos = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Períodos em ordem e sem se cruzar: [[ini, fim], …] em minutos. Recusa o que não fecha. */
export function lerPeriodos(lista, onde = "") {
  const prefixo = onde ? `${onde}: ` : "";
  if (!Array.isArray(lista) || !lista.length) throw falha(400, `${prefixo}informe pelo menos um período.`, "INVALID_PERIODS");
  if (lista.length > MAX_PERIODOS) throw falha(400, `${prefixo}use até ${MAX_PERIODOS} períodos por dia.`, "INVALID_PERIODS");
  const p = lista.map((x) => [minutosDaHora(x?.start), minutosDaHora(x?.end)]);
  if (p.some(([a, b]) => a === null || b === null || b <= a)) throw falha(400, `${prefixo}o fim de cada período precisa ser depois do início.`, "INVALID_PERIODS");
  p.sort((a, b) => a[0] - b[0]);
  if (p.some(([a], i) => i > 0 && a < p[i - 1][1])) throw falha(400, `${prefixo}há dois períodos que se cruzam.`, "INVALID_PERIODS");
  return p;
}

/** Do jeito que a semana é guardada: abre, fecha, primeiro intervalo (o do almoço) e os outros em `pausas`. */
export function diaDosPeriodos(p) {
  const vaos = p.slice(1).map(([ini], i) => [p[i][1], ini]).filter(([a, b]) => b > a);
  const [almoco, ...pausas] = vaos;
  return {
    enabled: true,
    start: horaDosMinutos(p[0][0]),
    end: horaDosMinutos(p.at(-1)[1]),
    lunchStart: almoco ? horaDosMinutos(almoco[0]) : "",
    lunchEnd: almoco ? horaDosMinutos(almoco[1]) : "",
    pausas: pausas.map(([a, b]) => ({ start: horaDosMinutos(a), end: horaDosMinutos(b) })),
  };
}

/** Intervalos além do almoço, como vieram, sem os que não fazem sentido. */
export const limparPausas = (v) =>
  (Array.isArray(v) ? v : [])
    .map((x) => [minutosDaHora(x?.start), minutosDaHora(x?.end)])
    .filter(([a, b]) => a !== null && b !== null && b > a)
    .slice(0, MAX_PERIODOS - 2)
    .map(([a, b]) => ({ start: horaDosMinutos(a), end: horaDosMinutos(b) }));

const diaDaSemana = (dia) => new Date(`${dia}T12:00:00Z`).getUTCDay();

function regraDaSemana(professional, clinic, dia) {
  const propria = safeJsonParse(professional?.schedule_json, null);
  const semana = propria && typeof propria === "object" && Object.keys(propria).length ? propria : safeJsonParse(clinic.opening_hours_json, {});
  const r = semana?.[diaDaSemana(dia)];
  if (!r?.enabled) return null;
  const inicio = minutosDaHora(r.start);
  const fim = minutosDaHora(r.end);
  if (inicio === null || fim === null || fim <= inicio) return null;
  const pausas = [{ start: r.lunchStart, end: r.lunchEnd }, ...(Array.isArray(r.pausas) ? r.pausas : [])]
    .map((x) => [minutosDaHora(x?.start), minutosDaHora(x?.end)])
    .filter(([a, b]) => a !== null && b !== null && b > a)
    .sort((a, b) => a[0] - b[0]);
  return { startMin: inicio, endMin: fim, pausas };
}

/** A exceção que vale no dia, ou undefined. */
export function excecaoDoDia(db, clinicId, professionalId, dia) {
  return db
    .prepare(`
      SELECT * FROM schedule_exceptions
      WHERE clinic_id = ? AND starts_on <= ? AND ends_on >= ? AND (professional_id IS NULL OR professional_id = ?)
      ORDER BY professional_id IS NULL, julianday(ends_on) - julianday(starts_on), created_at DESC LIMIT 1
    `)
    .get(clinicId, dia, dia, professionalId || "");
}

/** { startMin, endMin, pausas: [[ini, fim]] } em minutos, ou null se a pessoa não atende no dia. */
export function getDayRule(db, professional, clinic, dia) {
  const ex = excecaoDoDia(db, clinic.id, professional.id, dia);
  if (!ex) return regraDaSemana(professional, clinic, dia);
  const p = safeJsonParse(ex.periods_json, []);
  if (ex.kind !== "especial" || !p.length) return null;
  return { startMin: p[0][0], endMin: p.at(-1)[1], pausas: p.slice(1).map(([ini], i) => [p[i][1], ini]).filter(([a, b]) => b > a) };
}

/** O intervalo do dia que cruza com [ini, fim), ou undefined. */
export const pausaNoCaminho = (regra, ini, fim) => regra.pausas.find(([a, b]) => ini < b && a < fim);
