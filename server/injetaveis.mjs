/**
 * Mapa de injetáveis: pontos marcados no rosto ou no corpo em 3D, com produto, dose, lote e plano de aplicação.
 * Planejado pode mudar à vontade; aplicado vira registro do prontuário e não muda mais.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth } from "./auth.mjs";
import { makeId, safeJsonParse } from "./db.mjs";
import { baixarMapa, completarComEstoque } from "./estoque.mjs";
import { lerImagens, montarMapaPdf } from "./mapa-pdf.mjs";
import { agoraIso, atendimentoDe, autorDe, comErro, conversaDoPaciente, falha, limpo, mandarArquivo, pacienteDe, transacao } from "./rotas-util.mjs";
import { audit } from "./security.mjs";

const AREAS = new Set(["facial", "corporal"]);
const TIPOS = new Set(["toxina", "preenchedor", "bioestimulador", "skinbooster", "lipolitico", "fios", "outro"]);
const UNIDADES = new Set(["U", "mL", "mg", "un"]);
const MAX_PONTOS = 200;

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS injectable_maps (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      appointment_id TEXT DEFAULT NULL REFERENCES appointments(id) ON DELETE SET NULL,
      area TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      points_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'planejado',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      applied_at TEXT DEFAULT NULL,
      applied_by TEXT NOT NULL DEFAULT '',
      applied_registry TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_injectable_maps ON injectable_maps(clinic_id, patient_id, created_at);
  `);
  // Mapa que veio de um planejamento 3D (planejamento3d.mjs).
  if (!db.prepare("PRAGMA table_info(injectable_maps)").all().some((c) => c.name === "face_plan_id")) db.exec("ALTER TABLE injectable_maps ADD COLUMN face_plan_id TEXT DEFAULT NULL");
  // 'rosto' = a cabeça do planejamento 3D. Vazio = modelo de corpo inteiro (mapas corporais e os faciais de antes).
  if (!db.prepare("PRAGMA table_info(injectable_maps)").all().some((c) => c.name === "modelo")) db.exec("ALTER TABLE injectable_maps ADD COLUMN modelo TEXT NOT NULL DEFAULT ''");
}

const coord = (v) => {
  const n = Number(v);
  return typeof v === "number" && Number.isFinite(n) && Math.abs(n) <= 1000 ? Math.round(n * 10000) / 10000 : null;
};

function limparPontos(raw) {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_PONTOS) throw falha(400, `São no máximo ${MAX_PONTOS} pontos por mapa.`, "TOO_MANY_POINTS");
  return raw.map((p, i) => {
    const pos = [coord(p?.x), coord(p?.y), coord(p?.z)];
    const label = limpo(p?.label, 160);
    if (pos.includes(null) || !label) throw falha(400, `O ponto ${i + 1} está sem posição ou região.`, "INVALID_POINT");
    const doseTxt = String(p.dose ?? "").trim().replace(",", ".");
    const dose = doseTxt === "" ? null : Number(doseTxt);
    if (dose !== null && (!Number.isFinite(dose) || dose <= 0 || dose > 10000)) throw falha(400, `Confira a dose do ponto ${i + 1}.`, "INVALID_DOSE");
    return {
      x: pos[0],
      y: pos[1],
      z: pos[2],
      region: String(p.region || "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 120),
      label,
      tipo: TIPOS.has(p.tipo) ? p.tipo : "outro",
      produto: limpo(p.produto, 120),
      dose: dose === null ? null : Math.round(dose * 1000) / 1000,
      unidade: UNIDADES.has(p.unidade) ? p.unidade : "U",
      plano: limpo(p.plano, 60),
      lote: limpo(p.lote, 60),
      validade: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p.validade || "")) ? p.validade : "",
      nota: limpo(p.nota, 300),
      ...(p.previsto ? { previsto: limpo(p.previsto, 120) } : {}),
      ...(p.loteId ? { loteId: limpo(p.loteId, 80) } : {}),
    };
  });
}

/** Mapa planejado novo. Os pontos já chegam conferidos contra o estoque ou sem lote. */
export function criarMapa(db, req, { patientId, appointmentId = null, area, title, notes, pontos, planoId = null, modelo = "" }) {
  const lista = completarComEstoque(db, req.clinic.id, limparPontos(pontos));
  if (!lista.length) throw falha(400, "Marque ao menos um ponto.", "EMPTY_MAP");
  const id = makeId("inj");
  const agora = agoraIso();
  db.prepare(`
    INSERT INTO injectable_maps (id, clinic_id, patient_id, appointment_id, area, title, notes, points_json, created_by, created_at, updated_at, face_plan_id, modelo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.clinic.id, patientId, appointmentId, area, limpo(title, 140), limpo(notes, 2000), JSON.stringify(lista), autorDe(req), agora, agora, planoId, area === "facial" && modelo === "rosto" ? "rosto" : "");
  audit(db, req, "injectable.created", { meta: { mapaId: id, patientId, pontos: lista.length, ...(planoId ? { planoId } : {}) } });
  return id;
}

/** Total por produto e unidade (o que foi gasto no atendimento). */
export function totaisDe(pontos) {
  const m = new Map();
  for (const p of pontos) {
    if (!p.dose) continue;
    const k = `${p.produto || p.tipo}|${p.unidade}`;
    const t = m.get(k) || { produto: p.produto, tipo: p.tipo, unidade: p.unidade, total: 0, pontos: 0 };
    t.total = Math.round((t.total + p.dose) * 1000) / 1000;
    t.pontos += 1;
    m.set(k, t);
  }
  return [...m.values()];
}

function formatar(r) {
  const pontos = safeJsonParse(r.points_json, []);
  return {
    id: r.id,
    patientId: r.patient_id,
    appointmentId: r.appointment_id,
    area: r.area,
    modelo: r.modelo,
    title: r.title,
    notes: r.notes,
    pontos,
    totais: totaisDe(pontos),
    status: r.status,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    appliedAt: r.applied_at,
    appliedBy: r.applied_by,
    appliedRegistry: r.applied_registry,
  };
}

export function createInjetaveisRouter(db, { wa }) {
  ensureSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("injetaveis");

  const mapaDe = (req) => {
    const r = db.prepare("SELECT * FROM injectable_maps WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!r) throw falha(404, "Mapa não encontrado.", "NOT_FOUND");
    pacienteDe(db, req, r.patient_id);
    return r;
  };
  const exigePlanejado = (r) => {
    if (r.status !== "planejado") throw falha(409, "Este mapa já foi aplicado e não muda mais. Faça um novo a partir dele.", "MAP_APPLIED");
  };

  router.get("/", rota((req, res) => {
    const p = pacienteDe(db, req, req.query.patientId);
    const rows = db.prepare("SELECT * FROM injectable_maps WHERE clinic_id = ? AND patient_id = ? ORDER BY COALESCE(applied_at, created_at) DESC LIMIT 200").all(req.clinic.id, p.id);
    res.json({ mapas: rows.map(formatar) });
  }));

  router.post("/", rota((req, res) => {
    const b = req.body || {};
    const p = pacienteDe(db, req, b.patientId);
    const a = atendimentoDe(db, req, b.appointmentId, p.id);
    if (!AREAS.has(b.area)) throw falha(400, "Escolha rosto ou corpo.", "INVALID_AREA");
    const id = criarMapa(db, req, { patientId: p.id, appointmentId: a?.id || null, area: b.area, title: b.title, notes: b.notes, pontos: b.pontos, modelo: b.modelo });
    res.status(201).json({ mapa: formatar(db.prepare("SELECT * FROM injectable_maps WHERE id = ?").get(id)) });
  }));

  router.put("/:id", rota((req, res) => {
    const r = mapaDe(req);
    exigePlanejado(r);
    const b = req.body || {};
    const pontos = completarComEstoque(db, req.clinic.id, limparPontos(b.pontos));
    if (!pontos.length) throw falha(400, "Marque ao menos um ponto.", "EMPTY_MAP");
    const a = b.appointmentId === undefined ? { id: r.appointment_id } : atendimentoDe(db, req, b.appointmentId, r.patient_id);
    db.prepare("UPDATE injectable_maps SET title = ?, notes = ?, points_json = ?, appointment_id = ?, modelo = ?, updated_at = ? WHERE id = ?")
      .run(limpo(b.title, 140), limpo(b.notes, 2000), JSON.stringify(pontos), a?.id || null, r.area === "facial" && b.modelo === "rosto" ? "rosto" : r.modelo, agoraIso(), r.id);
    audit(db, req, "injectable.updated", { meta: { mapaId: r.id, patientId: r.patient_id, pontos: pontos.length } });
    res.json({ mapa: formatar(mapaDe(req)) });
  }));

  router.post("/:id/aplicar", rota((req, res) => {
    const r = mapaDe(req);
    exigePlanejado(r);
    const pontos = safeJsonParse(r.points_json, []);
    const falta = pontos.findIndex((p) => !p.produto || !p.dose);
    if (falta >= 0) throw falha(400, `Falta o produto ou a dose no ponto ${falta + 1} (${pontos[falta].label}).`, "INCOMPLETE_POINT");
    const prof = req.professionalId ? db.prepare("SELECT name, registry FROM professionals WHERE id = ? AND clinic_id = ?").get(req.professionalId, req.clinic.id) : null;
    const agora = agoraIso();
    let baixas = 0;
    transacao(db, () => {
      const { changes } = db
        .prepare("UPDATE injectable_maps SET status = 'aplicado', applied_at = ?, applied_by = ?, applied_registry = ?, updated_at = ? WHERE id = ? AND status = 'planejado'")
        .run(agora, prof?.name || autorDe(req), prof?.registry || "", agora, r.id);
      if (!changes) exigePlanejado({ status: "aplicado" });
      baixas = baixarMapa(db, req, r, pontos, req.body?.confirmarEstoque === true);
    });
    audit(db, req, "injectable.applied", { meta: { mapaId: r.id, patientId: r.patient_id, pontos: pontos.length, baixas } });
    res.json({ mapa: formatar(mapaDe(req)) });
  }));

  /** O arquivo do mapa. As imagens do 3D vêm da tela; o resto sai do que está gravado. */
  const pdfDe = (req) => {
    const r = mapaDe(req);
    const p = db.prepare("SELECT * FROM patients WHERE id = ?").get(r.patient_id);
    const clinica = db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id);
    return { r, p, ...montarMapaPdf(clinica, p, formatar(r), { imagens: lerImagens(req.body?.imagens), observacoes: req.body?.observacoes === true }) };
  };

  router.post("/:id/pdf", rota((req, res) => {
    const x = pdfDe(req);
    audit(db, req, "injectable.pdf", { meta: { mapaId: x.r.id, patientId: x.r.patient_id } });
    res.setHeader("Content-Disposition", `attachment; filename="${x.nome}"`);
    mandarArquivo(res, x.buf, "application/pdf");
  }));

  router.post("/:id/whatsapp", rota(async (req, res) => {
    const x = pdfDe(req);
    const { numero, contato } = conversaDoPaciente(db, wa, req.clinic.id, x.p);
    if (!numero) throw falha(400, "O paciente está sem telefone válido na ficha.", "INVALID_PHONE");
    const primeiro = String(x.p.name || "").trim().split(/\s+/)[0] || "";
    const caption = `Olá${primeiro ? `, ${primeiro}` : ""}! Segue o mapa ${x.r.status === "aplicado" ? "da sua aplicação" : "do seu planejamento"} na ${req.clinic.name}.`;
    const msg = await wa.sendFile(req.clinic.id, contato().id, { buf: x.buf, mime: "application/pdf", name: x.nome }, {
      caption,
      registro: "💉 Mapa de injetáveis enviado ao paciente",
      author: autorDe(req),
      userId: req.user.id,
      meta: { mapa: x.r.id },
    });
    const enviado = msg.status !== "failed";
    audit(db, req, "injectable.sent", { meta: { mapaId: x.r.id, patientId: x.r.patient_id, enviado } });
    res.json({ enviado, erro: enviado ? "" : msg.error || "O WhatsApp não enviou.", whatsappUrl: enviado ? "" : `https://wa.me/${numero}?text=${encodeURIComponent(caption)}` });
  }));

  router.delete("/:id", rota((req, res) => {
    const r = mapaDe(req);
    exigePlanejado(r);
    db.prepare("DELETE FROM injectable_maps WHERE id = ? AND status = 'planejado'").run(r.id);
    audit(db, req, "injectable.deleted", { meta: { mapaId: r.id, patientId: r.patient_id } });
    res.json({ ok: true });
  }));

  return router;
}
