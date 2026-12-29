/**
 * Visita (vários serviços seguidos do mesmo paciente) e repetição (o mesmo horário em várias datas).
 * Cada serviço continua sendo um agendamento, com profissional, sala e valor próprios; visit_id e series_id só os ligam.
 */
import { falha, ehData } from "./rotas-util.mjs";
import { excecaoDoDia, getDayRule, pausaNoCaminho } from "./expediente.mjs";

const MAX_SERVICOS = 6;
const MAX_DATAS = 60;
export const ABERTOS = "('scheduled', 'confirmed', 'blocked')";

const minutosDe = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const horaDe = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Confere o pedido e devolve as datas e os serviços já limpos. */
export function lerPedido(body) {
  const ocorrencias = (Array.isArray(body.ocorrencias) ? body.ocorrencias : []).map((o) => ({ date: String(o?.date || ""), time: String(o?.time || "") }));
  if (!ocorrencias.length) throw falha(400, "Escolha pelo menos uma data.", "EMPTY");
  if (ocorrencias.length > MAX_DATAS) throw falha(400, `No máximo ${MAX_DATAS} datas por vez.`, "TOO_MANY");
  if (ocorrencias.some((o) => !ehData(o.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(o.time))) throw falha(400, "Confira as datas e os horários.", "INVALID_START_TIME");
  const servicos = Array.isArray(body.servicos) && body.servicos.length ? body.servicos : [{}];
  if (servicos.length > MAX_SERVICOS) throw falha(400, `No máximo ${MAX_SERVICOS} serviços por visita.`, "TOO_MANY");
  if (body.kind === "block" && servicos.length > 1) throw falha(400, "O bloqueio não tem serviços.", "INVALID_KIND");
  return { ocorrencias, servicos };
}

/** Monta o pedido de cada serviço da visita, um começando quando o outro acaba. */
export function encadear(ocorrencia, servicos, preparar) {
  let inicio = minutosDe(ocorrencia.time);
  return servicos.map((s) => {
    const p = preparar({ ...s, date: ocorrencia.date, time: horaDe(inicio) });
    inicio += p.durationMin;
    if (inicio > 24 * 60) throw falha(400, "Os serviços passam da meia-noite. Comece mais cedo.", "INVALID_END_TIME");
    return p;
  });
}

/** Não impede de marcar, só avisa: folga, férias, fora do expediente, intervalo ou horário que já passou. */
export function avisoDoHorario(db, clinic, p, agora = Date.now()) {
  if (p.kind === "block") return "";
  if (Date.parse(p.startsIso) < agora) return "Este horário já passou";
  const regra = getDayRule(db, p.professional, clinic, p.startsIso.slice(0, 10));
  const nome = String(p.professional.name || "").trim();
  if (!regra) {
    const motivo = { ferias: "férias", folga: "folga", feriado: "feriado" }[excecaoDoDia(db, clinic.id, p.professional.id, p.startsIso.slice(0, 10))?.kind];
    return `${nome} não atende neste dia${motivo ? ` (${motivo})` : ""}`;
  }
  const ini = minutosDe(p.startsIso.slice(11, 16));
  const fim = ini + p.durationMin;
  if (ini < regra.startMin || fim > regra.endMin) return "Fora do expediente";
  const pausa = pausaNoCaminho(regra, ini, fim);
  if (pausa) return pausa[0] >= 660 && pausa[1] <= 900 ? "Pega o horário de almoço" : "Pega um intervalo";
  return "";
}

const RESUMO = `SELECT a.id, a.starts_at, a.duration_min, a.status, a.title, s.name AS servico, pr.name AS profissional
  FROM appointments a LEFT JOIN services s ON s.id = a.service_id LEFT JOIN professionals pr ON pr.id = a.professional_id`;

/** O que está ligado a este horário: os outros serviços da visita e a posição na repetição. */
export function grupoDe(db, a) {
  const visita = a.visit_id
    ? db.prepare(`${RESUMO} WHERE a.clinic_id = ? AND a.visit_id = ? ORDER BY a.starts_at`).all(a.clinic_id, a.visit_id)
        .map((r) => ({ id: r.id, time: r.starts_at.slice(11, 16), durationMin: r.duration_min, status: r.status, title: r.servico || r.title, professionalName: r.profissional || "" }))
    : [];
  let serie = null;
  if (a.series_id) {
    const linhas = db.prepare("SELECT id, starts_at, status, COALESCE(visit_id, id) AS vez FROM appointments WHERE clinic_id = ? AND series_id = ? ORDER BY starts_at").all(a.clinic_id, a.series_id);
    const vezes = [...new Set(linhas.map((l) => l.vez))];
    const proximas = new Set(linhas.filter((l) => l.starts_at >= a.starts_at && ["scheduled", "confirmed", "blocked"].includes(l.status)).map((l) => l.vez));
    serie = { posicao: vezes.indexOf(a.visit_id || a.id) + 1, total: vezes.length, proximas: proximas.size };
  }
  return { visita, serie };
}

/** Horários em aberto que o cancelamento alcança: a visita toda, ou este e os próximos da repetição. */
export function alcanceDoCancelamento(db, a, alcance) {
  if (alcance === "visita" && a.visit_id) {
    return db.prepare(`SELECT * FROM appointments WHERE clinic_id = ? AND visit_id = ? AND status IN ${ABERTOS} ORDER BY starts_at`).all(a.clinic_id, a.visit_id);
  }
  if (alcance === "proximos" && a.series_id) {
    // Clicou no segundo serviço da visita: a visita inteira sai junto.
    return db.prepare(`SELECT * FROM appointments WHERE clinic_id = ? AND series_id = ? AND (starts_at >= ? OR (visit_id IS NOT NULL AND visit_id = ?)) AND status IN ${ABERTOS} ORDER BY starts_at`)
      .all(a.clinic_id, a.series_id, a.starts_at, a.visit_id);
  }
  throw falha(400, "Este horário não tem outros ligados a ele.", "INVALID_SCOPE");
}

/** Outros serviços em aberto da mesma visita, para o link do paciente valer para todos. */
export const restoDaVisita = (db, a) =>
  a.visit_id
    ? db.prepare(`${RESUMO} WHERE a.clinic_id = ? AND a.visit_id = ? AND a.id != ? AND a.status IN ('scheduled', 'confirmed') ORDER BY a.starts_at`).all(a.clinic_id, a.visit_id, a.id)
    : [];
