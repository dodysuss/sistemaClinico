/**
 * Dia de demonstração: quando alguém entra na demo e a clínica demo não tem
 * nada marcado hoje, monta um dia de atendimento com gente em cada etapa
 * (já atendido, na clínica, chega mais tarde). Assim a
 * recepção, a enfermagem e o médico têm o que ver. Só roda na clínica demo,
 * uma vez por dia (os atendimentos do dia demo têm id apt_demo_*).
 */
import { makeId } from "./db.mjs";
import { getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";

const DEMO_CLINIC_ID = "cli_helena";

// minutos em relação a agora · profissional · paciente · situação
const PLAN = [
  [-180, "prof_rafael", "pat_04", "completed", "Bioestimulador, 2ª sessão"],
  [-120, "prof_rafael", "pat_10", "completed", "Avaliação de toxina"],
  [-40, "prof_rafael", "pat_02", "waiting", "Bioestimulador no contorno"],
  [-25, "prof_rafael", "pat_06", "waiting", "Olheiras e marcas de expressão"],
  [-10, "prof_rafael", "pat_13", "waiting", "Acompanhamento do preenchimento"],
  [45, "prof_rafael", "pat_08", "confirmed", ""],
  [120, "prof_rafael", "pat_12", "scheduled", ""],
  [-60, "prof_helena", "pat_01", "completed", "Toxina no terço superior"],
  [-20, "prof_helena", "pat_05", "waiting", "Preenchimento labial"],
  [30, "prof_helena", "pat_07", "confirmed", ""],
  [90, "prof_helena", "pat_03", "scheduled", ""],
  [-15, "prof_camila", "pat_11", "waiting", "Limpeza de pele"],
  [60, "prof_camila", "pat_09", "scheduled", ""],
];

export function ensureDemoDay(db, now = new Date()) {
  if (!db.prepare("SELECT 1 FROM clinics WHERE id = ?").get(DEMO_CLINIC_ID)) return 0;
  const today = getSaoPauloTodayDateStr(now);
  const has = db
    .prepare("SELECT COUNT(*) AS n FROM appointments WHERE clinic_id = ? AND id LIKE 'apt_demo_%' AND substr(starts_at, 1, 10) = ?")
    .get(DEMO_CLINIC_ID, today).n;
  if (has > 0) return 0;

  const services = db.prepare("SELECT * FROM services WHERE clinic_id = ? AND active = 1 ORDER BY sort_order").all(DEMO_CLINIC_ID);
  const profs = new Map(db.prepare("SELECT id, room_name FROM professionals WHERE clinic_id = ?").all(DEMO_CLINIC_ID).map((p) => [p.id, p]));
  const patients = new Set(db.prepare("SELECT id FROM patients WHERE clinic_id = ?").all(DEMO_CLINIC_ID).map((p) => p.id));
  if (!services.length) return 0;

  // Começa no início do dia se for muito cedo: o dia demo fica dentro de hoje.
  const startOfDay = new Date(`${today}T06:30:00-03:00`).getTime();
  const endOfDay = new Date(`${today}T20:30:00-03:00`).getTime();
  // Hora real: o que já passou fica concluído, quem está na fila chegou agora. Nada antes das 6h30.
  const base = Math.min(now.getTime(), endOfDay - 120 * 60000);

  const insert = db.prepare(`
    INSERT INTO appointments (id, clinic_id, patient_id, professional_id, service_id, kind, title, starts_at, ends_at, duration_min,
      status, price_cents, deposit_cents, deposit_status, deposit_paid_at, confirmed_at, checked_in_at, started_at, finished_at,
      chief_complaint, channel, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'consultation', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'site', ?, ?)
  `);
  let n = 0;
  PLAN.forEach(([offset, profId, patId, kind, complaint], i) => {
    if (!profs.has(profId) || !patients.has(patId)) return;
    const svc = services[i % services.length];
    const start = new Date(base + offset * 60000);
    if (start.getTime() < startOfDay) return;
    start.setSeconds(0, 0);
    start.setMinutes(Math.round(start.getMinutes() / 5) * 5);
    const end = new Date(start.getTime() + svc.duration_min * 60000);
    const iso = (d) => d.toISOString();
    const arrived = ["completed", "waiting"].includes(kind) ? iso(new Date(start.getTime() - 8 * 60000)) : null;
    const status = kind;
    const paid = svc.deposit_cents > 0 && status !== "scheduled";
    insert.run(
      makeId("apt_demo"),
      DEMO_CLINIC_ID,
      patId,
      profId,
      svc.id,
      svc.name,
      toSaoPauloIso(start),
      toSaoPauloIso(end),
      svc.duration_min,
      status,
      svc.price_cents,
      svc.deposit_cents,
      paid ? "paid" : svc.deposit_cents > 0 ? "pending" : "waived",
      paid ? iso(new Date(start.getTime() - 86400000)) : null,
      status === "scheduled" ? null : iso(new Date(start.getTime() - 86400000)),
      arrived,
      kind === "completed" ? iso(start) : null,
      kind === "completed" ? iso(end) : null,
      complaint,
      iso(now),
      iso(now),
    );
    n += 1;
  });
  return n;
}
