/**
 * "Como conheceu a clínica": a lista de opções da clínica, a resposta de cada paciente e quantos vieram de cada uma.
 *
 * É diferente do canal de chegada (`source`), que o Pulso preenche sozinho. O paciente guarda o nome da opção:
 * renomear a opção muda também quem já a tem; tirar da lista não apaga a resposta de ninguém.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { ensureColumn, makeId } from "./db.mjs";
import { agoraIso, comErro, ehData, falha, limpo, pacienteDe, transacao } from "./rotas-util.mjs";
import { audit } from "./security.mjs";

const INICIAIS = ["Facebook", "Folder", "Google", "Indicação", "Influenciador", "Instagram", "Jornal", "Passou na frente", "Rádio", "Revista", "TikTok", "TV", "YouTube"];
/** Canal escolhido à mão nas fichas antigas, quando o campo ainda misturava as duas coisas. */
const DO_CANAL = { facebook: "Facebook", google: "Google", indicacao: "Indicação", instagram: "Instagram", balcao: "Passou na frente" };
const rotulo = (o) => (o.campaign ? `${o.name} · ${o.campaign}` : o.name);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS referral_options (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      campaign TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_referral_options ON referral_options(clinic_id, active);
  `);
  ensureColumn(db, "patients", "referral_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "patients", "referral_name", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "patients", "referral_by", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "clinics", "origens_iniciais_at", "TEXT DEFAULT NULL");
}

/** Cada clínica recebe a lista inicial uma única vez (tirar uma opção não a faz voltar). */
function garantirIniciais(db, clinicId) {
  const agora = agoraIso();
  if (!db.prepare("UPDATE clinics SET origens_iniciais_at = ? WHERE id = ? AND origens_iniciais_at IS NULL").run(agora, clinicId).changes) return;
  const ids = {};
  for (const nome of INICIAIS) {
    ids[nome] = makeId("ori");
    db.prepare("INSERT INTO referral_options (id, clinic_id, name, created_at) VALUES (?, ?, ?, ?)").run(ids[nome], clinicId, nome, agora);
  }
  for (const [canal, nome] of Object.entries(DO_CANAL))
    db.prepare("UPDATE patients SET referral_id = ?, referral_name = ? WHERE clinic_id = ? AND lower(source) = ? AND referral_name = ''").run(ids[nome], nome, clinicId, canal);
}

export function createOrigensRouter(db) {
  ensureSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("origens");
  const soGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "A lista é da gestão.", "ROLE_FORBIDDEN");
  };
  const lista = (req) => {
    garantirIniciais(db, req.clinic.id);
    return {
      opcoes: db
        .prepare("SELECT o.*, (SELECT COUNT(*) FROM patients p WHERE p.referral_id = o.id AND p.archived_at IS NULL) AS n FROM referral_options o WHERE o.clinic_id = ? AND o.active = 1 ORDER BY o.name COLLATE NOCASE, o.campaign COLLATE NOCASE")
        .all(req.clinic.id)
        .map((o) => ({ id: o.id, name: o.name, campanha: o.campaign, rotulo: rotulo(o), pacientes: o.n })),
    };
  };
  const opcao = (req, id) => {
    const o = db.prepare("SELECT * FROM referral_options WHERE id = ? AND clinic_id = ? AND active = 1").get(String(id || ""), req.clinic.id);
    if (!o) throw falha(404, "Opção não encontrada.", "NOT_FOUND");
    return o;
  };
  const ler = (req, id = "") => {
    const name = limpo(req.body?.name, 60);
    const campaign = limpo(req.body?.campanha, 60);
    if (name.length < 2) throw falha(400, "Escreva o nome da opção.", "INVALID_NAME");
    if (lista(req).opcoes.some((o) => o.id !== id && o.rotulo.toLowerCase() === rotulo({ name, campaign }).toLowerCase())) throw falha(409, "Esta opção já existe.", "OPTION_EXISTS");
    return { name, campaign };
  };

  router.get("/origens", rota((req, res) => res.json(lista(req))));

  router.post("/origens", rota((req, res) => {
    soGestao(req);
    const o = ler(req);
    const id = makeId("ori");
    db.prepare("INSERT INTO referral_options (id, clinic_id, name, campaign, created_at) VALUES (?, ?, ?, ?, ?)").run(id, req.clinic.id, o.name, o.campaign, agoraIso());
    audit(db, req, "origem.criar", { meta: { origemId: id } });
    res.status(201).json(lista(req));
  }));

  router.put("/origens/:id", rota((req, res) => {
    soGestao(req);
    const atual = opcao(req, req.params.id);
    const o = ler(req, atual.id);
    transacao(db, () => {
      db.prepare("UPDATE referral_options SET name = ?, campaign = ? WHERE id = ?").run(o.name, o.campaign, atual.id);
      db.prepare("UPDATE patients SET referral_name = ? WHERE referral_id = ? AND clinic_id = ?").run(rotulo(o), atual.id, req.clinic.id);
    });
    audit(db, req, "origem.editar", { meta: { origemId: atual.id } });
    res.json(lista(req));
  }));

  router.delete("/origens/:id", rota((req, res) => {
    soGestao(req);
    const o = opcao(req, req.params.id);
    db.prepare("UPDATE referral_options SET active = 0 WHERE id = ?").run(o.id);
    audit(db, req, "origem.tirar", { meta: { origemId: o.id } });
    res.json(lista(req));
  }));

  /* ---------- Paciente ---------- */
  const doPaciente = (p) => ({ optionId: p.referral_id, rotulo: p.referral_name, por: p.referral_by });
  router.get("/origens/paciente/:id", rota((req, res) => {
    const l = lista(req);
    res.json({ ...l, resposta: doPaciente(pacienteDe(db, req, req.params.id)) });
  }));
  router.put("/origens/paciente/:id", rota((req, res) => {
    const p = pacienteDe(db, req, req.params.id);
    const id = req.body?.optionId || null;
    // Quem já tem uma opção que saiu da lista pode continuar com ela.
    const nome = !id ? "" : id === p.referral_id ? p.referral_name : rotulo(opcao(req, id));
    db.prepare("UPDATE patients SET referral_id = ?, referral_name = ?, referral_by = ?, updated_at = ? WHERE id = ?").run(id, nome, id ? limpo(req.body?.por, 120) : "", agoraIso(), p.id);
    audit(db, req, "patient.referral", { meta: { patientId: p.id, origemId: id } });
    res.json({ resposta: doPaciente(db.prepare("SELECT * FROM patients WHERE id = ?").get(p.id)) });
  }));

  /** Pacientes cadastrados no período, por origem: quantos vieram, quantos foram atendidos e quanto já pagaram. */
  router.get("/origens/relatorio", rota((req, res) => {
    soGestao(req);
    const { de, ate } = req.query;
    if (!ehData(de) || !ehData(ate) || de > ate) throw falha(400, "Confira o período.", "INVALID_RANGE");
    garantirIniciais(db, req.clinic.id);
    const linhas = db
      .prepare(`
        SELECT p.referral_name AS nome, COUNT(*) AS n,
               SUM(EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = p.id AND a.status = 'completed')) AS atendidos,
               SUM((SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.patient_id = p.id AND t.type = 'income' AND t.status = 'paid')) AS cents
        FROM patients p
        WHERE p.clinic_id = ? AND p.archived_at IS NULL AND date(p.created_at, '-3 hours') BETWEEN ? AND ?
        GROUP BY p.referral_name ORDER BY n DESC, cents DESC
      `)
      .all(req.clinic.id, de, ate);
    res.json({ de, ate, linhas: linhas.map((l) => ({ nome: l.nome || "Não informado", pacientes: l.n, atendidos: l.atendidos, pagoCents: l.cents })) });
  }));

  return router;
}
