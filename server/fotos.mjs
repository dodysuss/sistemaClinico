/**
 * Fotos de antes e depois, ligadas ao paciente e ao atendimento.
 * Ficam criptografadas no disco, só a equipe clínica e a gestão veem, e cada abertura entra na auditoria.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { makeId } from "./db.mjs";
import { agoraIso, atendimentoDe, autorDe, cofre, comErro, ehData, ehJpg, ehPng, ehWebp, falha, limpo, mandarArquivo, pacienteDe, sha } from "./rotas-util.mjs";
import { getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit } from "./security.mjs";

const MAX_FOTO = 8 * 1024 * 1024;
const MOMENTOS = new Set(["antes", "durante", "depois"]);
const AREAS = new Set(["facial", "capilar", "corporal"]);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS patient_photos (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      appointment_id TEXT DEFAULT NULL REFERENCES appointments(id) ON DELETE SET NULL,
      momento TEXT NOT NULL,
      area TEXT NOT NULL,
      angulo TEXT NOT NULL DEFAULT '',
      legenda TEXT NOT NULL DEFAULT '',
      taken_on TEXT NOT NULL,
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_by_user TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      removed_at TEXT DEFAULT NULL,
      removed_by TEXT NOT NULL DEFAULT '',
      removed_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_patient_photos ON patient_photos(clinic_id, patient_id, taken_on);
  `);
}

const formatar = (f, req) => ({
  id: f.id,
  appointmentId: f.appointment_id,
  momento: f.momento,
  area: f.area,
  angulo: f.angulo,
  legenda: f.legenda,
  takenOn: f.taken_on,
  createdBy: f.created_by,
  createdAt: f.created_at,
  canRemove: hasAccess(req) || f.created_by_user === req.user.id,
});

export function createFotos(db, { dir }) {
  ensureSchema(db);
  const arquivos = cofre(dir);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("fotos");

  const fotoDe = (req) => {
    const f = db.prepare("SELECT * FROM patient_photos WHERE id = ? AND clinic_id = ? AND removed_at IS NULL").get(req.params.id, req.clinic.id);
    if (!f) throw falha(404, "Foto não encontrada.", "NOT_FOUND");
    pacienteDe(db, req, f.patient_id);
    return f;
  };

  router.get("/", rota((req, res) => {
    const p = pacienteDe(db, req, req.query.patientId);
    const rows = db.prepare("SELECT * FROM patient_photos WHERE clinic_id = ? AND patient_id = ? AND removed_at IS NULL ORDER BY taken_on DESC, created_at DESC LIMIT 500").all(req.clinic.id, p.id);
    res.json({ fotos: rows.map((f) => formatar(f, req)) });
  }));

  router.post("/", rota((req, res) => {
    const b = req.body || {};
    const p = pacienteDe(db, req, b.patientId);
    const a = atendimentoDe(db, req, b.appointmentId, p.id);
    if (!MOMENTOS.has(b.momento)) throw falha(400, "Diga se a foto é de antes ou de depois.", "INVALID_MOMENT");
    if (!AREAS.has(b.area)) throw falha(400, "Escolha a área: facial, capilar ou corporal.", "INVALID_AREA");
    const hoje = getSaoPauloTodayDateStr();
    const dia = b.takenOn ? String(b.takenOn) : hoje;
    if (!ehData(dia) || dia > hoje) throw falha(400, "Confira a data da foto.", "INVALID_DATE");
    const buf = Buffer.from(String(b.dataBase64 || ""), "base64");
    if (!buf.length || buf.length > MAX_FOTO) throw falha(400, "Foto vazia ou maior que 8 MB.", "INVALID_FILE");
    const mime = ehJpg(buf) ? "image/jpeg" : ehPng(buf) ? "image/png" : ehWebp(buf) ? "image/webp" : "";
    if (!mime) throw falha(400, "Envie a foto em JPG, PNG ou WebP.", "INVALID_FILE");
    const id = makeId("fto");
    arquivos.gravar(req.clinic.id, id, "foto", buf);
    try {
      db.prepare(`
        INSERT INTO patient_photos (id, clinic_id, patient_id, appointment_id, momento, area, angulo, legenda, taken_on, mime, size_bytes, sha256, created_by_user, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, req.clinic.id, p.id, a?.id || null, b.momento, b.area, limpo(b.angulo, 60), limpo(b.legenda, 300), dia, mime, buf.length, sha(buf), req.user.id, autorDe(req), agoraIso());
    } catch (e) {
      arquivos.apagar(req.clinic.id, id, "foto");
      throw e;
    }
    audit(db, req, "photo.created", { meta: { fotoId: id, patientId: p.id } });
    res.status(201).json({ foto: formatar(db.prepare("SELECT * FROM patient_photos WHERE id = ?").get(id), req) });
  }));

  router.get("/:id/arquivo", rota((req, res) => {
    const f = fotoDe(req);
    audit(db, req, "photo.viewed", { meta: { fotoId: f.id, patientId: f.patient_id } });
    mandarArquivo(res, arquivos.ler(f.clinic_id, f.id, "foto"), f.mime);
  }));

  /** Foto errada sai da ficha, mas o registro (quem tirou e por quê) e o arquivo ficam guardados com o prontuário. */
  router.post("/:id/remover", rota((req, res) => {
    const f = fotoDe(req);
    if (!hasAccess(req) && f.created_by_user !== req.user.id) throw falha(403, "Só quem enviou a foto ou a gestão pode remover.", "ROLE_FORBIDDEN");
    const motivo = limpo(req.body?.motivo, 300);
    if (motivo.length < 3) throw falha(400, "Diga por que a foto está sendo removida.", "REASON_REQUIRED");
    db.prepare("UPDATE patient_photos SET removed_at = ?, removed_by = ?, removed_reason = ? WHERE id = ?").run(agoraIso(), autorDe(req), motivo, f.id);
    audit(db, req, "photo.removed", { meta: { fotoId: f.id, patientId: f.patient_id } });
    res.json({ ok: true });
  }));

  return {
    router,
    apagarDoPaciente(clinicId, patientId) {
      for (const f of db.prepare("SELECT id FROM patient_photos WHERE clinic_id = ? AND patient_id = ?").all(clinicId, patientId)) arquivos.apagar(clinicId, f.id, "foto");
    },
  };
}
