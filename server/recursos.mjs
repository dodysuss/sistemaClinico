/**
 * Salas e equipamentos da clínica, e o que o cadastro do serviço tem além do básico (cor, custo, comissão, quem atende
 * pelo link). O agendamento guarda a sala e o equipamento que usa: mudar o serviço não reescreve o passado.
 * Recurso "um por vez" só recebe um atendimento por horário, em qualquer caminho de agendamento.
 */
import { PLANO_TIPOS } from "./servicos-no-plano.mjs";
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { makeId, safeJsonParse } from "./db.mjs";
import { receitaPadraoDe, receitaParaGravar } from "./receita-padrao.mjs";
import { agoraIso, comErro, falha, limpo } from "./rotas-util.mjs";
import { audit } from "./security.mjs";
import { salvarMateriais } from "./vendas.mjs";

const COLUNA = { sala: "room_id", equipamento: "equipment_id" };

export const recursosDe = (linha) => ({ roomId: linha?.room_id || null, equipmentId: linha?.equipment_id || null });

/** Lê sala e equipamento do pedido: ausente mantém o que já valia, vazio tira, e id tem de ser desta clínica. */
export function lerRecursos(db, clinicId, body, atual) {
  const ler = (valor, kind, antes) => {
    if (valor === undefined) return antes;
    if (!valor) return null;
    const r = db.prepare("SELECT id FROM resources WHERE id = ? AND clinic_id = ? AND kind = ? AND (active = 1 OR id = ?)").get(String(valor), clinicId, kind, antes);
    if (!r) throw falha(400, kind === "sala" ? "Escolha uma sala da lista." : "Escolha um equipamento da lista.", "INVALID_RESOURCE");
    return r.id;
  };
  return { roomId: ler(body.roomId, "sala", atual.roomId), equipmentId: ler(body.equipmentId, "equipamento", atual.equipmentId) };
}

/** Horários em que os recursos "um por vez" pedidos já estão em uso, entre dois dias (AAAA-MM-DD). */
export function ocupacaoDosRecursos(db, clinicId, { roomId, equipmentId } = {}, de, ate, ignorarId = null) {
  const ids = [roomId, equipmentId].filter(Boolean);
  if (!ids.length) return [];
  const out = [];
  for (const id of ids) {
    const r = db.prepare("SELECT * FROM resources WHERE id = ? AND clinic_id = ? AND active = 1 AND exclusive = 1").get(id, clinicId);
    if (!r) continue;
    for (const a of db.prepare(`
      SELECT id, starts_at, ends_at FROM appointments
      WHERE clinic_id = ? AND ${COLUNA[r.kind]} = ? AND starts_at >= ? AND starts_at <= ? AND status NOT IN ('cancelled', 'no_show')
    `).all(clinicId, r.id, `${de}T00:00:00`, `${ate}T23:59:59.999-03:00`)) {
      if (a.id !== ignorarId) out.push({ recurso: r.name, startsAt: a.starts_at, endsAt: a.ends_at, startMs: Date.parse(a.starts_at), endMs: Date.parse(a.ends_at) });
    }
  }
  return out;
}

export function recursoOcupado(db, clinicId, recursos, startsAt, endsAt, ignorarId = null) {
  const [ini, fim] = [Date.parse(startsAt), Date.parse(endsAt)];
  return ocupacaoDosRecursos(db, clinicId, recursos, startsAt.slice(0, 10), endsAt.slice(0, 10), ignorarId).find((o) => ini < o.endMs && o.startMs < fim) || null;
}

export function gravarRecursos(db, appointmentId, { roomId, equipmentId }) {
  db.prepare("UPDATE appointments SET room_id = ?, equipment_id = ? WHERE id = ?").run(roomId, equipmentId, appointmentId);
}

/** Lista vazia = todos atendem pelo link. */
export function atendePeloLink(servico, professionalId) {
  const ids = safeJsonParse(servico?.online_professionals_json, []);
  return !ids.length || ids.includes(professionalId);
}

// ---------------------------------------------------------------- cadastro do serviço

const parcelasValidas = (v) => {
  const n = Number(v || 0);
  if (!Number.isInteger(n) || n < 0 || n > 48) throw falha(400, "O parcelamento no site vai de 1 a 48 vezes.", "INVALID_INSTALLMENTS");
  return n;
};
const FORMAS = ["pix", "cartao_credito", "cartao_debito", "dinheiro", "transferencia"];
/** Formas de pagamento aceitas no procedimento. Vazio = a clínica não escolheu. */
export const formasDoServico = (s) => safeJsonParse(s.formas_json, []);
/** O preço que vai para o site: a parcela em destaque e o total, que a lei do consumidor manda informar junto. */
export function precoDoSite({ cents, hidden, parcelas }) {
  if (hidden || !cents) return { priceCents: 0, parcelas: 0, parcelaCents: 0 };
  return parcelas > 1 ? { priceCents: cents, parcelas, parcelaCents: Math.ceil(cents / parcelas) } : { priceCents: cents, parcelas: 0, parcelaCents: 0 };
}

export const extrasDoServico = (s) => ({
  color: s.color || "",
  roomId: s.room_id || null,
  equipmentId: s.equipment_id || null,
  hidePrice: Boolean(s.hide_price),
  planTipo: s.plan_tipo || "",
  validDays: s.valid_days || 0,
  siteParcelas: s.site_parcelas || 0,
  formas: formasDoServico(s),
  receita: receitaPadraoDe(s),
});
/** Só para a gestão. */
export const financeiroDoServico = (s) => ({ costCents: s.cost_cents || 0, commissionPct: s.commission_pct ?? null });

/**
 * Grava os campos extras do serviço. Trocar a sala ou o equipamento leva junto os horários futuros que usavam o padrão
 * antigo; devolve quantos deles ficam disputando o mesmo recurso, para a gestão resolver.
 */
export function salvarExtras(db, clinicId, servico, body) {
  const novo = lerRecursos(db, clinicId, body, recursosDe(servico));
  const cor = body.color === undefined ? servico.color : String(body.color || "");
  if (cor && !/^#[0-9a-f]{6}$/i.test(cor)) throw falha(400, "Escolha uma cor válida.", "INVALID_COLOR");
  let comissao = servico.commission_pct;
  if (body.commissionPct !== undefined) {
    comissao = body.commissionPct === null || body.commissionPct === "" ? null : Number(body.commissionPct);
    if (comissao !== null && !(comissao >= 0 && comissao <= 100)) throw falha(400, "A comissão vai de 0 a 100%.", "INVALID_COMMISSION");
  }
  const custo = body.costCents === undefined ? servico.cost_cents : Math.round(Number(body.costCents));
  if (!(custo >= 0 && custo <= 100_000_000)) throw falha(400, "Confira o custo.", "INVALID_COST");
  let online = servico.online_professionals_json;
  if (body.onlineProfessionalIds !== undefined) {
    const daCasa = new Set(db.prepare("SELECT id FROM professionals WHERE clinic_id = ?").all(clinicId).map((p) => p.id));
    const ids = Array.isArray(body.onlineProfessionalIds) ? [...new Set(body.onlineProfessionalIds.map(String))] : [];
    if (ids.some((id) => !daCasa.has(id))) throw falha(400, "Escolha profissionais desta clínica.", "INVALID_PROFESSIONAL");
    online = JSON.stringify(ids);
  }
  const planTipo = body.planTipo === undefined ? servico.plan_tipo || "" : String(body.planTipo || "");
  if (!PLANO_TIPOS.has(planTipo)) throw falha(400, "Escolha o tipo no planejamento 3D.", "INVALID_PLAN_TYPE");
  const validade = body.validDays === undefined ? servico.valid_days || 0 : Number(body.validDays || 0);
  if (!Number.isInteger(validade) || validade < 0 || validade > 3650) throw falha(400, "A validade vai de 1 a 3650 dias.", "INVALID_VALIDITY");
  const parcelas = body.siteParcelas === undefined ? servico.site_parcelas || 0 : parcelasValidas(body.siteParcelas);
  const formas = body.formas === undefined ? servico.formas_json : JSON.stringify(FORMAS.filter((f) => Array.isArray(body.formas) && body.formas.includes(f)));
  const receita = body.receita === undefined ? servico.receita_json : receitaParaGravar(body.receita);
  db.prepare("UPDATE services SET formas_json = ?, receita_json = ?, site_parcelas = ?, valid_days = ?, plan_tipo = ?, color = ?, cost_cents = ?, commission_pct = ?, room_id = ?, equipment_id = ?, hide_price = ?, online_professionals_json = ? WHERE id = ?")
    .run(formas, receita, parcelas, validade, planTipo, cor, custo, comissao, novo.roomId, novo.equipmentId, body.hidePrice === undefined ? servico.hide_price : body.hidePrice ? 1 : 0, online, servico.id);

  if (body.materiais !== undefined) salvarMateriais(db, clinicId, servico.id, body.materiais);

  const agora = agoraIso();
  const mudou = new Set();
  for (const [col, antes, depois] of [["room_id", servico.room_id, novo.roomId], ["equipment_id", servico.equipment_id, novo.equipmentId]]) {
    if ((antes || null) === depois) continue;
    for (const a of db.prepare(`SELECT id, starts_at FROM appointments WHERE service_id = ? AND ${col} IS ? AND status IN ('scheduled', 'confirmed')`).all(servico.id, antes || null)) {
      if (Date.parse(a.starts_at) < Date.parse(agora)) continue;
      db.prepare(`UPDATE appointments SET ${col} = ? WHERE id = ?`).run(depois, a.id);
      mudou.add(a.id);
    }
  }
  let disputas = 0;
  for (const id of mudou) {
    const a = db.prepare("SELECT * FROM appointments WHERE id = ?").get(id);
    if (recursoOcupado(db, clinicId, recursosDe(a), a.starts_at, a.ends_at, id)) disputas += 1;
  }
  return { disputas };
}

/** Alteração em massa: o mesmo ajuste em vários serviços. */
export function alterarServicosEmMassa(db, clinicId, { ids, acao, valor }) {
  const lista = Array.isArray(ids) ? [...new Set(ids.map(String))] : [];
  if (!lista.length) throw falha(400, "Escolha pelo menos um serviço.", "EMPTY");
  const achados = lista.map((id) => db.prepare("SELECT * FROM services WHERE id = ? AND clinic_id = ?").get(id, clinicId));
  if (achados.some((s) => !s)) throw falha(404, "Um dos serviços não existe mais. Atualize a tela.", "NOT_FOUND");
  let mudar;
  if (acao === "preco") {
    const pct = Number(valor);
    if (!Number.isFinite(pct) || pct === 0 || pct < -90 || pct > 500) throw falha(400, "Informe um reajuste entre -90% e 500%.", "INVALID_PCT");
    mudar = (s) => ["price_cents", Math.round(s.price_cents * (1 + pct / 100))];
  } else if (acao === "categoria") {
    const nome = limpo(valor, 60);
    if (!nome) throw falha(400, "Informe a categoria.", "INVALID_CATEGORY");
    mudar = () => ["category", nome];
  } else if (acao === "parcelas") {
    const n = parcelasValidas(valor);
    mudar = () => ["site_parcelas", n];
  } else if (acao === "link") mudar = () => ["featured", valor ? 1 : 0];
  else if (acao === "ativo") mudar = () => ["active", valor ? 1 : 0];
  else throw falha(400, "Escolha o que mudar.", "INVALID_ACTION");
  for (const s of achados) {
    const [col, v] = mudar(s);
    db.prepare(`UPDATE services SET ${col} = ? WHERE id = ?`).run(v, s.id);
  }
  return achados.length;
}

// ---------------------------------------------------------------- rotas

export const listarRecursos = (db, clinicId) =>
  db.prepare("SELECT * FROM resources WHERE clinic_id = ? ORDER BY active DESC, kind DESC, name COLLATE NOCASE").all(clinicId)
    .map((r) => ({ id: r.id, kind: r.kind, name: r.name, exclusive: Boolean(r.exclusive), active: Boolean(r.active) }));

export function createRecursosRouter(db) {
  const router = express.Router();
  const rota = comErro("recursos");
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));

  router.get("/", rota((req, res) => res.json({ recursos: listarRecursos(db, req.clinic.id) })));

  const salvar = rota((req, res) => {
    if (!hasAccess(req)) throw falha(403, "Só a gestão muda salas e equipamentos.", "ROLE_FORBIDDEN");
    const b = req.body || {};
    const atual = req.params.id ? db.prepare("SELECT * FROM resources WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id) : null;
    if (req.params.id && !atual) throw falha(404, "Não encontrado.", "NOT_FOUND");
    const kind = atual?.kind || b.kind;
    if (!COLUNA[kind]) throw falha(400, "Escolha sala ou equipamento.", "INVALID_KIND");
    const name = b.name === undefined && atual ? atual.name : limpo(b.name, 80);
    if (!name) throw falha(400, "Dê um nome.", "MISSING_NAME");
    if (db.prepare("SELECT 1 FROM resources WHERE clinic_id = ? AND kind = ? AND lower(name) = lower(?) AND id != ?").get(req.clinic.id, kind, name, atual?.id || "")) {
      throw falha(409, "Já existe um com este nome.", "NAME_EXISTS");
    }
    const exclusive = (b.exclusive === undefined ? (atual ? atual.exclusive : 1) : b.exclusive) ? 1 : 0;
    const active = (b.active === undefined ? (atual ? atual.active : 1) : b.active) ? 1 : 0;
    const id = atual?.id || makeId("rec");
    if (atual) db.prepare("UPDATE resources SET name = ?, exclusive = ?, active = ? WHERE id = ?").run(name, exclusive, active, id);
    else db.prepare("INSERT INTO resources (id, clinic_id, kind, name, exclusive, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, req.clinic.id, kind, name, exclusive, active, agoraIso());
    // Fora de uso: sai dos serviços; os agendamentos guardam onde foi.
    if (!active) db.prepare(`UPDATE services SET ${COLUNA[kind]} = NULL WHERE clinic_id = ? AND ${COLUNA[kind]} = ?`).run(req.clinic.id, id);
    audit(db, req, "resource.saved", { meta: { recursoId: id, kind, active: Boolean(active) } });
    res.status(atual ? 200 : 201).json({ id, recursos: listarRecursos(db, req.clinic.id) });
  });
  router.post("/", salvar);
  router.put("/:id", salvar);
  return router;
}
