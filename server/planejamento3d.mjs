/**
 * Planejamento facial em 3D: as marcações de cada planejamento e o rosto do paciente em 3D.
 * O rosto é feito no navegador, a partir de fotos que não são enviadas; aqui chega só o resultado, guardado criptografado.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth } from "./auth.mjs";
import { makeId, safeJsonParse } from "./db.mjs";
import { criarMapa } from "./injetaveis.mjs";
import { pontosDoPlano, produtoGeral } from "./plano-para-injetaveis.mjs";
import { guardarServicos, servicosDoPlano } from "./servicos-no-plano.mjs";
import { agoraIso, atendimentoDe, autorDe, cofre, comErro, ehData, falha, limpo, mandarArquivo, pacienteDe } from "./rotas-util.mjs";
import { audit } from "./security.mjs";

const MAX_MARCAS = 400;
const MAX_ROSTO = 24 * 1024 * 1024;
const TIPOS = new Set(["punto", "linea", "zona"]);
const nome = (v) => (/^[a-zA-Z0-9_-]{1,80}$/.test(String(v || "")) ? String(v) : null);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS face_plans (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      plan_json TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_face_plans ON face_plans(clinic_id, patient_id, created_at);
    CREATE TABLE IF NOT EXISTS face_models (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      size_bytes INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_face_models ON face_models(clinic_id, patient_id, created_at);
  `);
}

const numero = (v, max) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max ? v : null);
function pontos(v) {
  if (!Array.isArray(v) || v.length > 3000 || v.length % 3 || v.some((x) => numero(x, 100) === null)) throw falha(400, "Uma marcação está com a posição errada.", "INVALID_MARK");
  return v;
}

/** Só entra o que a ferramenta usa. O nome do paciente não fica repetido aqui: vem da ficha. */
function limparPlano(x) {
  if (!x || typeof x !== "object" || !Array.isArray(x.marcas)) throw falha(400, "Planejamento inválido.", "INVALID_PLAN");
  if (x.marcas.length > MAX_MARCAS) throw falha(400, `São no máximo ${MAX_MARCAS} marcações por planejamento.`, "TOO_MANY_MARKS");
  const d = x.datos && typeof x.datos === "object" ? x.datos : {};
  return {
    datos: { profesional: limpo(d.profesional, 160), fecha: ehData(d.fecha) ? d.fecha : "", notas: limpo(d.notas, 4000) },
    marcas: x.marcas.map((m) => {
      const cantidad = m?.cantidad === null || m?.cantidad === undefined ? null : numero(m.cantidad, 10000);
      if (!m || !TIPOS.has(m.tipo) || !nome(m.producto) || (m.cantidad != null && (cantidad === null || cantidad < 0))) throw falha(400, "Confira as marcações do planejamento.", "INVALID_MARK");
      return { id: limpo(m.id, 40), tipo: m.tipo, producto: nome(m.producto), cantidad, zona: nome(m.zona), puntos: pontos(m.puntos), normales: pontos(m.normales), espejo: m.espejo === true };
    }),
    envases: Object.fromEntries(Object.entries(x.envases && typeof x.envases === "object" ? x.envases : {}).slice(0, 40).filter(([k, v]) => nome(k) && numero(v, 10000) > 0)),
  };
}

const formatar = (r) => {
  const marcas = safeJsonParse(r.plan_json, null)?.marcas || [];
  return { id: r.id, title: r.title, marcas: marcas.length, version: r.version, createdBy: r.created_by, createdAt: r.created_at, updatedBy: r.updated_by, updatedAt: r.updated_at };
};

export function createPlanejamento3d(db, { dir }) {
  ensureSchema(db);
  const arquivos = cofre(dir);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("planejamento3d");

  const planoDe = (req) => {
    const r = db.prepare("SELECT * FROM face_plans WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!r) throw falha(404, "Planejamento não encontrado.", "NOT_FOUND");
    pacienteDe(db, req, r.patient_id);
    return r;
  };
  const rostosDe = (clinicId, patientId) => db.prepare("SELECT * FROM face_models WHERE clinic_id = ? AND patient_id = ? ORDER BY created_at DESC, rowid DESC").all(clinicId, patientId);
  const apagarRostos = (lista) => {
    for (const f of lista) {
      arquivos.apagar(f.clinic_id, f.id, "rosto");
      db.prepare("DELETE FROM face_models WHERE id = ?").run(f.id);
    }
  };

  router.get("/rosto/:patientId", rota((req, res) => {
    const p = pacienteDe(db, req, req.params.patientId);
    const f = rostosDe(req.clinic.id, p.id)[0];
    if (!f) throw falha(404, "Este paciente ainda não tem rosto em 3D.", "NOT_FOUND");
    audit(db, req, "face3d.viewed", { meta: { rostoId: f.id, patientId: p.id } });
    mandarArquivo(res, arquivos.ler(f.clinic_id, f.id, "rosto"), "application/octet-stream");
  }));

  router.put("/rosto/:patientId", express.raw({ type: "application/octet-stream", limit: MAX_ROSTO }), rota((req, res) => {
    const p = pacienteDe(db, req, req.params.patientId);
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.subarray(0, 4).toString("latin1") !== "BUS1") throw falha(400, "O arquivo do rosto está danificado.", "INVALID_FILE");
    const antigos = rostosDe(req.clinic.id, p.id);
    const id = makeId("r3d");
    arquivos.gravar(req.clinic.id, id, "rosto", buf);
    try {
      db.prepare("INSERT INTO face_models (id, clinic_id, patient_id, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, req.clinic.id, p.id, buf.length, autorDe(req), agoraIso());
    } catch (e) {
      arquivos.apagar(req.clinic.id, id, "rosto");
      throw e;
    }
    apagarRostos(antigos);
    // Sem marcar a autorização do paciente, a ferramenta não deixa fazer o rosto.
    audit(db, req, "face3d.created", { meta: { rostoId: id, patientId: p.id, autorizado: true } });
    res.status(201).json({ ok: true });
  }));

  router.delete("/rosto/:patientId", rota((req, res) => {
    const p = pacienteDe(db, req, req.params.patientId);
    apagarRostos(rostosDe(req.clinic.id, p.id));
    audit(db, req, "face3d.deleted", { meta: { patientId: p.id } });
    res.json({ ok: true });
  }));

  router.get("/", rota((req, res) => {
    const p = pacienteDe(db, req, req.query.patientId);
    const rows = db.prepare("SELECT * FROM face_plans WHERE clinic_id = ? AND patient_id = ? ORDER BY updated_at DESC LIMIT 200").all(req.clinic.id, p.id);
    // O mapa mais recente que saiu de cada planejamento.
    const mapas = new Map(db.prepare("SELECT face_plan_id, id, status, applied_at AS appliedAt FROM injectable_maps WHERE clinic_id = ? AND patient_id = ? AND face_plan_id IS NOT NULL ORDER BY created_at, rowid").all(req.clinic.id, p.id).map(({ face_plan_id: k, ...m }) => [k, m]));
    res.json({ planejamentos: rows.map((r) => ({ ...formatar(r), mapa: mapas.get(r.id) || null })), rostoEm: rostosDe(req.clinic.id, p.id)[0]?.created_at || null });
  }));

  router.post("/", rota((req, res) => {
    const p = pacienteDe(db, req, req.body?.patientId);
    const id = makeId("p3d");
    const agora = agoraIso();
    const autor = autorDe(req);
    db.prepare("INSERT INTO face_plans (id, clinic_id, patient_id, title, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, req.clinic.id, p.id, limpo(req.body?.title, 140), autor, agora, autor, agora);
    audit(db, req, "faceplan.created", { meta: { planoId: id, patientId: p.id } });
    res.status(201).json({ planejamento: formatar(db.prepare("SELECT * FROM face_plans WHERE id = ?").get(id)) });
  }));

  router.get("/:id", rota((req, res) => {
    const r = planoDe(req);
    const prof = req.professionalId ? db.prepare("SELECT name, registry FROM professionals WHERE id = ? AND clinic_id = ?").get(req.professionalId, req.clinic.id) : null;
    const plano = safeJsonParse(r.plan_json, null);
    res.json({ planejamento: formatar(r), plano, servicos: servicosDoPlano(db, req.clinic.id, plano), profissional: prof ? [prof.name, prof.registry].filter(Boolean).join(" · ") : autorDe(req) });
  }));

  router.put("/:id", rota((req, res) => {
    const r = planoDe(req);
    const b = req.body || {};
    // Aberto em dois lugares: quem salva por último não apaga o trabalho do outro sem saber.
    if (Number(b.version) !== r.version) throw falha(409, "Este planejamento foi mudado em outra tela. Feche e abra de novo para ver a versão atual.", "PLAN_CHANGED");
    let plano = r.plan_json;
    if (b.plano !== undefined) {
      const novo = limparPlano(b.plano);
      const usados = new Set(novo.marcas.map((m) => m.producto).filter((id) => !produtoGeral(id)));
      plano = JSON.stringify({ ...novo, servicos: guardarServicos(db, req.clinic.id, usados, safeJsonParse(r.plan_json, null)?.servicos) });
    }
    const titulo = b.title === undefined ? r.title : limpo(b.title, 140);
    db.prepare("UPDATE face_plans SET title = ?, plan_json = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?").run(titulo, plano, autorDe(req), agoraIso(), r.id);
    res.json({ planejamento: formatar(planoDe(req)) });
  }));

  /** Vira um mapa planejado em Injetáveis: lá entram a marca e o lote, e a aplicação dá baixa no estoque. */
  router.post("/:id/injetaveis", rota((req, res) => {
    const r = planoDe(req);
    const a = atendimentoDe(db, req, req.body?.appointmentId, r.patient_id);
    const antes = db.prepare("SELECT status FROM injectable_maps WHERE face_plan_id = ? AND clinic_id = ? ORDER BY created_at DESC, rowid DESC").get(r.id, req.clinic.id);
    if (antes && req.body?.outro !== true) throw falha(409, antes.status === "aplicado" ? "Este planejamento já foi aplicado." : "Este planejamento já está em Injetáveis.", "PLAN_LINKED");
    const plano = safeJsonParse(r.plan_json, null);
    const { pontos, fora } = pontosDoPlano(plano);
    if (!pontos.length) throw falha(400, fora ? "Nada neste planejamento é injetável. Se um procedimento for, escolha o tipo dele em Serviços, no campo “No planejamento 3D”." : "Marque ao menos um ponto no planejamento.", "EMPTY_MAP");
    const mapaId = criarMapa(db, req, { patientId: r.patient_id, appointmentId: a?.id || null, area: "facial", title: r.title || "Planejamento 3D", notes: plano.datos?.notas, pontos, planoId: r.id, modelo: "rosto" });
    res.status(201).json({ mapaId, pontos: pontos.length, fora });
  }));

  router.delete("/:id", rota((req, res) => {
    const r = planoDe(req);
    db.prepare("DELETE FROM face_plans WHERE id = ?").run(r.id);
    audit(db, req, "faceplan.deleted", { meta: { planoId: r.id, patientId: r.patient_id } });
    res.json({ ok: true });
  }));

  return {
    router,
    apagarDoPaciente(clinicId, patientId) {
      apagarRostos(rostosDe(clinicId, patientId));
    },
  };
}
