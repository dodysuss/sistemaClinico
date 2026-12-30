/**
 * Venda de planos e pacotes com controle de sessões, e vouchers (desconto, procedimento e vale-presente).
 *
 * O dinheiro do plano entra no financeiro na venda (parcelas em transactions.patient_plan_id). Quando uma sessão
 * do plano cobre um atendimento, o atendimento fica com valor zero: assim ninguém cobra duas vezes. O voucher
 * abate o valor do atendimento ou do plano. Tudo pode ser desfeito, e o que foi abatido volta.
 */
import crypto from "node:crypto";
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { cancelarContratoDaVenda, contratoDaVenda } from "./contrato-venda.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { receitaPadraoDe, receitaParaGravar } from "./receita-padrao.mjs";
import { generatePixQr, makePixTxid } from "./pix.mjs";
import { agoraIso, atendimentoDe, autorDe, centavos, comErro, ehData, falha, limpo, pacienteDe, transacao } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit } from "./security.mjs";

const METODOS = ["pix", "dinheiro", "cartao_credito", "cartao_debito", "transferencia"];
const TIPOS_VOUCHER = new Set(["desconto_pct", "desconto_valor", "procedimento", "presente"]);
/** Uso que vale: não desfeito e cujo atendimento não foi cancelado (cancelou, a sessão volta). */
const VALE = "u.undone_at IS NULL AND (a.id IS NULL OR a.status != 'cancelled')";

export function ensurePlanosSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS treatment_plans (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      price_cents INTEGER NOT NULL,
      validity_days INTEGER NOT NULL DEFAULT 0,
      max_installments INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS patient_plans (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      plan_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      discount_cents INTEGER NOT NULL DEFAULT 0,
      final_cents INTEGER NOT NULL,
      professional_id TEXT DEFAULT NULL REFERENCES professionals(id) ON DELETE SET NULL,
      starts_on TEXT NOT NULL,
      expires_on TEXT DEFAULT NULL,
      sold_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      cancelled_at TEXT DEFAULT NULL,
      cancel_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_patient_plans ON patient_plans(clinic_id, patient_id);
    CREATE TABLE IF NOT EXISTS plan_sessions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_plan_id TEXT NOT NULL REFERENCES patient_plans(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      appointment_id TEXT DEFAULT NULL REFERENCES appointments(id) ON DELETE SET NULL,
      covered_cents INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      used_on TEXT NOT NULL,
      used_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT DEFAULT NULL,
      undone_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_plan_sessions ON plan_sessions(patient_plan_id);
    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      percent INTEGER NOT NULL DEFAULT 0,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      service_id TEXT DEFAULT NULL REFERENCES services(id) ON DELETE SET NULL,
      max_uses INTEGER NOT NULL DEFAULT 1,
      per_patient INTEGER NOT NULL DEFAULT 1,
      valid_from TEXT NOT NULL,
      valid_until TEXT NOT NULL,
      gift_from TEXT NOT NULL DEFAULT '',
      gift_to TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (clinic_id, code)
    );
    CREATE TABLE IF NOT EXISTS voucher_uses (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      voucher_id TEXT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
      patient_id TEXT DEFAULT NULL REFERENCES patients(id) ON DELETE SET NULL,
      appointment_id TEXT DEFAULT NULL REFERENCES appointments(id) ON DELETE SET NULL,
      patient_plan_id TEXT DEFAULT NULL REFERENCES patient_plans(id) ON DELETE SET NULL,
      amount_cents INTEGER NOT NULL,
      used_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT DEFAULT NULL,
      undone_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_voucher_uses ON voucher_uses(voucher_id);
  `);
  if (!db.prepare("PRAGMA table_info(transactions)").all().some((x) => x.name === "patient_plan_id")) {
    db.exec("ALTER TABLE transactions ADD COLUMN patient_plan_id TEXT DEFAULT NULL");
  }
  // Plano e pacote têm cadastros separados. O que já existia com "pacote" no nome vai para Pacotes.
  for (const tabela of ["treatment_plans", "patient_plans"]) {
    if (db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === "kind")) continue;
    db.exec(`ALTER TABLE ${tabela} ADD COLUMN kind TEXT NOT NULL DEFAULT 'plano'`);
    db.exec(`UPDATE ${tabela} SET kind = 'pacote' WHERE lower(name) LIKE '%pacote%'`);
  }
  ensureColumn(db, "treatment_plans", "receita_json", "TEXT NOT NULL DEFAULT '[]'");
  // Plano vendido dentro de um orçamento: o dinheiro é o da venda do caixa.
  ensureColumn(db, "patient_plans", "sale_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "patient_plans", "sale_item_id", "TEXT DEFAULT NULL");
}

// ---------------------------------------------------------------- sessões do plano

const usosDoPlano = (db, id) =>
  db.prepare(`
    SELECT u.*, a.starts_at, CASE WHEN ${VALE} THEN 1 ELSE 0 END AS vale
    FROM plan_sessions u LEFT JOIN appointments a ON a.id = u.appointment_id
    WHERE u.patient_plan_id = ? ORDER BY u.used_on DESC, u.created_at DESC
  `).all(id);

export function resumoPlano(db, v) {
  const usos = usosDoPlano(db, v.id);
  const items = safeJsonParse(v.items_json, []).map((it) => {
    const usadas = usos.filter((u) => u.vale && u.item_id === it.id).length;
    return { ...it, usadas, restantes: Math.max(0, it.sessions - usadas) };
  });
  const hoje = getSaoPauloTodayDateStr();
  const status = v.cancelled_at ? "cancelado" : items.every((i) => i.restantes === 0) ? "concluido" : v.expires_on && v.expires_on < hoje ? "vencido" : "ativo";
  return { usos, items, status };
}

/** Quanto já entrou de um plano que foi pago em uma venda do caixa, na proporção do que a venda recebeu. */
export function pagoPelaVenda(db, v) {
  const s = db.prepare("SELECT s.total_cents AS total, COALESCE((SELECT SUM(t.amount_cents) FROM transactions t WHERE t.sale_id = s.id AND t.type = 'income' AND t.status = 'pending'), 0) AS falta FROM sales s WHERE s.id = ?").get(v.sale_id);
  return s?.total ? Math.round((v.final_cents * (s.total - s.falta)) / s.total) : 0;
}

/** Entrega as sessões de um plano vendido em um orçamento. Chamar dentro da transação da venda. */
export function criarPlanoDaVenda(db, req, { planId, patientId, qty, priceCents, finalCents, professionalId, saleId, saleItemId }) {
  const plano = db.prepare("SELECT * FROM treatment_plans WHERE id = ? AND clinic_id = ?").get(String(planId), req.clinic.id);
  if (!plano) return;
  const hoje = getSaoPauloTodayDateStr();
  const itens = safeJsonParse(plano.items_json, []).map((i) => ({ ...i, sessions: i.sessions * qty }));
  db.prepare(`
    INSERT INTO patient_plans (id, clinic_id, patient_id, plan_id, name, items_json, price_cents, discount_cents, final_cents, professional_id, starts_on, expires_on, sold_by, created_at, kind, sale_id, sale_item_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(makeId("ppl"), req.clinic.id, patientId, plano.id, plano.name, JSON.stringify(itens), priceCents, Math.max(0, priceCents - finalCents), finalCents, professionalId || null, hoje, plano.validity_days > 0 ? addDaysToDateStr(hoje, plano.validity_days) : null, autorDe(req), agoraIso(), plano.kind, saleId, saleItemId);
}

/** A venda vai ser desfeita: os planos dela caem juntos, se nenhuma sessão foi usada. */
export function cancelarPlanosDaVenda(db, saleId) {
  for (const v of db.prepare("SELECT * FROM patient_plans WHERE sale_id = ? AND cancelled_at IS NULL").all(saleId)) {
    if (resumoPlano(db, v).usos.some((u) => u.vale)) throw falha(409, `O paciente já usou sessões de "${v.name}". Devolva as sessões na ficha, aba Planos, antes de desfazer a venda.`, "PLAN_IN_USE");
    db.prepare("UPDATE patient_plans SET cancelled_at = ?, cancel_reason = 'Venda desfeita' WHERE id = ?").run(agoraIso(), v.id);
  }
}

/** Pacientes com plano valendo e sessão por fazer. */
export function pacientesComPlanoAtivo(db, clinicId) {
  const out = new Set();
  for (const v of db.prepare("SELECT * FROM patient_plans WHERE clinic_id = ? AND cancelled_at IS NULL").all(clinicId)) {
    if (!out.has(v.patient_id) && resumoPlano(db, v).status === "ativo") out.add(v.patient_id);
  }
  return out;
}

/** Sessão disponível para este atendimento (para a recepção e o consultório lembrarem de usar). */
export function sessaoDisponivel(db, clinicId, patientId, serviceId) {
  if (!patientId) return null;
  for (const v of db.prepare("SELECT * FROM patient_plans WHERE clinic_id = ? AND patient_id = ? AND cancelled_at IS NULL ORDER BY created_at").all(clinicId, patientId)) {
    const { items, status } = resumoPlano(db, v);
    if (status !== "ativo") continue;
    const item = items.find((i) => i.restantes > 0 && i.serviceId && i.serviceId === serviceId);
    if (item) return { planId: v.id, planName: v.name, itemId: item.id, itemName: item.name, restantes: item.restantes };
  }
  return null;
}

/** O atendimento já está coberto por uma sessão de plano? */
export function sessaoUsada(db, appointmentId) {
  const u = db.prepare("SELECT u.id, u.item_id, v.id AS venda_id, v.name, v.items_json FROM plan_sessions u JOIN patient_plans v ON v.id = u.patient_plan_id WHERE u.appointment_id = ? AND u.undone_at IS NULL LIMIT 1").get(appointmentId);
  return u ? { usoId: u.id, planId: u.venda_id, planName: u.name, itemName: safeJsonParse(u.items_json, []).find((i) => i.id === u.item_id)?.name || "" } : null;
}

// ---------------------------------------------------------------- vouchers

const usosDoVoucher = (db, id) =>
  db.prepare(`
    SELECT u.*, p.name AS patient_name, CASE WHEN ${VALE} THEN 1 ELSE 0 END AS vale
    FROM voucher_uses u LEFT JOIN appointments a ON a.id = u.appointment_id LEFT JOIN patients p ON p.id = u.patient_id
    WHERE u.voucher_id = ? ORDER BY u.created_at DESC
  `).all(id);

function resumoVoucher(db, v) {
  const usos = usosDoVoucher(db, v.id);
  const validos = usos.filter((u) => u.vale);
  const saldo = v.kind === "presente" ? Math.max(0, v.amount_cents - validos.reduce((s, u) => s + u.amount_cents, 0)) : 0;
  const hoje = getSaoPauloTodayDateStr();
  const esgotado = v.kind === "presente" ? saldo === 0 : validos.length >= v.max_uses;
  const status = !v.active ? "desativado" : esgotado ? "esgotado" : v.valid_until < hoje ? "vencido" : v.valid_from > hoje ? "agendado" : "ativo";
  return { usos, validos, saldo, status };
}

function formatarVoucher(db, v, { detalhe = false } = {}) {
  const r = resumoVoucher(db, v);
  return {
    id: v.id,
    code: v.code,
    kind: v.kind,
    title: v.title,
    percent: v.percent,
    amountCents: v.amount_cents,
    balanceCents: r.saldo,
    serviceId: v.service_id,
    serviceName: v.service_id ? db.prepare("SELECT name FROM services WHERE id = ?").get(v.service_id)?.name || "" : "",
    maxUses: v.max_uses,
    perPatient: v.per_patient,
    used: r.validos.length,
    validFrom: v.valid_from,
    validUntil: v.valid_until,
    giftFrom: v.gift_from,
    giftTo: v.gift_to,
    status: r.status,
    createdAt: v.created_at,
    ...(detalhe
      ? { uses: r.usos.map((u) => ({ id: u.id, patientName: u.patient_name || "", amountCents: u.amount_cents, onPlan: Boolean(u.patient_plan_id), usedBy: u.used_by, at: u.created_at, valid: Boolean(u.vale) })) }
      : {}),
  };
}

const MOTIVO = { desativado: "Este voucher foi desativado.", esgotado: "Este voucher já foi todo usado.", vencido: "Este voucher venceu.", agendado: "Este voucher ainda não começou a valer." };
const normalizarCodigo = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);

/** Confere o voucher e diz quanto ele abate de `base`. Lança erro com o motivo quando não vale. */
function calcularVoucher(db, clinicId, { code, patientId, serviceId, base, noPlano = false }) {
  const v = db.prepare("SELECT * FROM vouchers WHERE clinic_id = ? AND code = ?").get(clinicId, normalizarCodigo(code));
  if (!v) throw falha(404, "Voucher não encontrado. Confira o código.", "VOUCHER_NOT_FOUND");
  const r = resumoVoucher(db, v);
  if (r.status !== "ativo") throw falha(409, MOTIVO[r.status], "VOUCHER_UNAVAILABLE");
  if (v.kind !== "presente" && v.per_patient > 0 && r.validos.filter((u) => u.patient_id === patientId).length >= v.per_patient) {
    throw falha(409, "Este paciente já usou este voucher.", "VOUCHER_PATIENT_LIMIT");
  }
  if (v.kind === "procedimento" && noPlano) throw falha(400, "Voucher de procedimento vale em um atendimento, não na venda de plano.", "VOUCHER_WRONG_USE");
  if (v.service_id && !noPlano && v.service_id !== serviceId) throw falha(400, "Este voucher é de outro procedimento.", "VOUCHER_WRONG_SERVICE");
  if (v.service_id && noPlano) throw falha(400, "Este voucher vale só para um procedimento específico.", "VOUCHER_WRONG_USE");
  if (v.kind === "procedimento" && !v.service_id) throw falha(409, "O procedimento deste voucher não existe mais.", "VOUCHER_UNAVAILABLE");
  if (base <= 0) throw falha(409, "Não há valor a abater.", "NOTHING_TO_DISCOUNT");
  const cheio = v.kind === "desconto_pct" ? Math.round((base * v.percent) / 100) : v.kind === "desconto_valor" ? v.amount_cents : v.kind === "presente" ? r.saldo : base;
  return { voucher: v, amountCents: Math.min(base, cheio) };
}

export function createPlanosRouter(db) {
  ensurePlanosSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("planos");

  const exigeGestao = (req, msg) => {
    if (!hasAccess(req)) throw falha(403, msg, "ROLE_FORBIDDEN");
  };
  const servicoDe = (req, id) => (id ? db.prepare("SELECT id, name, price_cents FROM services WHERE id = ? AND clinic_id = ?").get(String(id), req.clinic.id) : null);
  const totalPago = (appointmentId) => db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS v FROM transactions WHERE appointment_id = ? AND type = 'income' AND status = 'paid'").get(appointmentId).v;
  const baixarCobranca = (req, appointmentId) => {
    const a = db.prepare("SELECT price_cents FROM appointments WHERE id = ?").get(appointmentId);
    const falta = Math.max(0, a.price_cents - totalPago(appointmentId));
    if (falta === 0) db.prepare("UPDATE recepcao_tarefas SET done_at = ?, done_by = ? WHERE clinic_id = ? AND appointment_id = ? AND kind = 'cobrar' AND done_at IS NULL").run(agoraIso(), autorDe(req), req.clinic.id, appointmentId);
    else db.prepare("UPDATE recepcao_tarefas SET amount_cents = ? WHERE clinic_id = ? AND appointment_id = ? AND kind = 'cobrar' AND done_at IS NULL").run(falta, req.clinic.id, appointmentId);
  };
  /** Muda o valor do atendimento e cancela o Pix gerado com o valor antigo. */
  const mudarPreco = (req, appointmentId, precoCents) => {
    db.prepare("UPDATE appointments SET price_cents = ?, updated_at = ? WHERE id = ?").run(Math.max(0, precoCents), agoraIso(), appointmentId);
    db.prepare("UPDATE transactions SET status = 'cancelled' WHERE clinic_id = ? AND appointment_id = ? AND type = 'income' AND status = 'pending' AND category = 'consulta'").run(req.clinic.id, appointmentId);
    baixarCobranca(req, appointmentId);
  };

  // ------------------------------------------------------------------ catálogo
  const formatarPlano = (p) => ({
    id: p.id,
    kind: p.kind,
    name: p.name,
    description: p.description,
    items: safeJsonParse(p.items_json, []),
    priceCents: p.price_cents,
    validityDays: p.validity_days,
    maxInstallments: p.max_installments,
    active: Boolean(p.active),
    receita: receitaPadraoDe(p),
  });

  function lerPlano(req) {
    const b = req.body || {};
    const name = limpo(b.name, 140);
    if (name.length < 3) throw falha(400, "Dê um nome ao plano.", "INVALID_NAME");
    const brutos = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
    const items = brutos.map((it, i) => {
      const s = servicoDe(req, it?.serviceId);
      if (it?.serviceId && !s) throw falha(400, "Um dos procedimentos não existe mais.", "INVALID_SERVICE");
      const nome = limpo(it?.name, 140) || s?.name || "";
      if (!nome) throw falha(400, `Escolha o procedimento do item ${i + 1}.`, "INVALID_ITEM");
      const sessions = Math.round(Number(it.sessions));
      if (!Number.isFinite(sessions) || sessions < 1 || sessions > 200) throw falha(400, `Diga quantas sessões tem "${nome}" (1 a 200).`, "INVALID_SESSIONS");
      return { id: `i${i + 1}`, serviceId: s?.id || null, name: nome, sessions };
    });
    if (!items.length) throw falha(400, "Coloque ao menos um procedimento no plano.", "EMPTY_PLAN");
    const price = centavos(b.priceCents);
    if (!price) throw falha(400, "Informe o valor do plano.", "INVALID_PRICE");
    return {
      kind: b.kind === undefined ? null : b.kind === "pacote" ? "pacote" : "plano",
      name,
      description: limpo(b.description, 1000),
      items,
      price,
      validity: Math.min(3650, Math.max(0, Math.round(Number(b.validityDays) || 0))),
      parcelas: Math.min(24, Math.max(1, Math.round(Number(b.maxInstallments) || 1))),
    };
  }

  router.get("/planos", rota((req, res) => {
    const rows = db.prepare(`SELECT * FROM treatment_plans WHERE clinic_id = ? ${req.query.todos === "1" ? "" : "AND active = 1"} ORDER BY active DESC, name COLLATE NOCASE`).all(req.clinic.id);
    const vendidos = new Map(db.prepare("SELECT plan_id, COUNT(*) AS n FROM patient_plans WHERE clinic_id = ? AND cancelled_at IS NULL GROUP BY plan_id").all(req.clinic.id).map((r) => [r.plan_id, r.n]));
    res.json({ planos: rows.map((p) => ({ ...formatarPlano(p), sold: vendidos.get(p.id) || 0 })) });
  }));

  router.post("/planos", rota((req, res) => {
    exigeGestao(req, "Só a gestão cria planos.");
    const p = lerPlano(req);
    const id = makeId("pln");
    const agora = agoraIso();
    db.prepare("INSERT INTO treatment_plans (id, clinic_id, name, description, items_json, price_cents, validity_days, max_installments, created_at, updated_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, req.clinic.id, p.name, p.description, JSON.stringify(p.items), p.price, p.validity, p.parcelas, agora, agora, p.kind || "plano");
    if (req.body?.receita !== undefined) db.prepare("UPDATE treatment_plans SET receita_json = ? WHERE id = ?").run(receitaParaGravar(req.body.receita), id);
    audit(db, req, "plan.created", { meta: { planoId: id } });
    res.status(201).json({ plano: formatarPlano(db.prepare("SELECT * FROM treatment_plans WHERE id = ?").get(id)) });
  }));

  /** Mudar o plano não muda o que já foi vendido (a venda guarda uma cópia). */
  router.put("/planos/:id", rota((req, res) => {
    exigeGestao(req, "Só a gestão muda os planos.");
    const atual = db.prepare("SELECT id FROM treatment_plans WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!atual) throw falha(404, "Plano não encontrado.", "NOT_FOUND");
    const p = lerPlano(req);
    db.prepare("UPDATE treatment_plans SET name = ?, description = ?, items_json = ?, price_cents = ?, validity_days = ?, max_installments = ?, active = ?, kind = COALESCE(?, kind), updated_at = ? WHERE id = ?")
      .run(p.name, p.description, JSON.stringify(p.items), p.price, p.validity, p.parcelas, req.body?.active === false ? 0 : 1, p.kind, agoraIso(), atual.id);
    if (req.body?.receita !== undefined) db.prepare("UPDATE treatment_plans SET receita_json = ? WHERE id = ?").run(receitaParaGravar(req.body.receita), atual.id);
    audit(db, req, "plan.updated", { meta: { planoId: atual.id } });
    res.json({ plano: formatarPlano(db.prepare("SELECT * FROM treatment_plans WHERE id = ?").get(atual.id)) });
  }));

  // ------------------------------------------------------------------ plano do paciente
  const vendaDe = (req, id = req.params.id) => {
    const v = db.prepare("SELECT * FROM patient_plans WHERE id = ? AND clinic_id = ?").get(String(id || ""), req.clinic.id);
    if (!v) throw falha(404, "Plano do paciente não encontrado.", "NOT_FOUND");
    pacienteDe(db, req, v.patient_id);
    return v;
  };

  function formatarVenda(v, req) {
    const { usos, items, status } = resumoPlano(db, v);
    const dinheiro = hasAccess(req, "recepcao");
    const parcelas = dinheiro ? db.prepare("SELECT id, description, amount_cents, method, status, due_date, paid_at FROM transactions WHERE clinic_id = ? AND patient_plan_id = ? ORDER BY due_date, created_at, id").all(v.clinic_id, v.id) : [];
    return {
      id: v.id,
      patientId: v.patient_id,
      patientName: v.patient_name || "",
      planId: v.plan_id,
      kind: v.kind,
      naVenda: Boolean(v.sale_id),
      name: v.name,
      items,
      status,
      startsOn: v.starts_on,
      expiresOn: v.expires_on,
      soldBy: v.sold_by,
      createdAt: v.created_at,
      cancelledAt: v.cancelled_at,
      cancelReason: v.cancel_reason,
      priceCents: dinheiro ? v.price_cents : null,
      discountCents: dinheiro ? v.discount_cents : null,
      finalCents: dinheiro ? v.final_cents : null,
      paidCents: dinheiro ? v.sale_id ? pagoPelaVenda(db, v) : parcelas.filter((t) => t.status === "paid").reduce((s, t) => s + t.amount_cents, 0) : null,
      installments: parcelas.map((t) => ({ id: t.id, description: t.description, amountCents: t.amount_cents, method: t.method, status: t.status, dueDate: t.due_date, paidAt: t.paid_at })),
      sessions: usos.map((u) => ({ id: u.id, itemId: u.item_id, appointmentId: u.appointment_id, usedOn: u.used_on, usedBy: u.used_by, note: u.note, valid: Boolean(u.vale) })),
    };
  }

  router.get("/planos/vendas", rota((req, res) => {
    if (req.query.patientId) {
      const p = pacienteDe(db, req, req.query.patientId);
      const rows = db.prepare("SELECT * FROM patient_plans WHERE clinic_id = ? AND patient_id = ? ORDER BY created_at DESC").all(req.clinic.id, p.id);
      return res.json({ vendas: rows.map((v) => formatarVenda({ ...v, patient_name: p.name }, req)) });
    }
    if (!hasAccess(req, "recepcao")) throw falha(403, "Só a recepção e a gestão veem todas as vendas.", "ROLE_FORBIDDEN");
    const rows = db.prepare("SELECT v.*, p.name AS patient_name FROM patient_plans v JOIN patients p ON p.id = v.patient_id WHERE v.clinic_id = ? ORDER BY v.created_at DESC LIMIT 300").all(req.clinic.id);
    return res.json({ vendas: rows.map((v) => formatarVenda(v, req)) });
  }));

  router.post("/planos/vendas", rota((req, res) => {
    const b = req.body || {};
    const p = pacienteDe(db, req, b.patientId);
    if (p.archived_at) throw falha(400, "Este paciente está arquivado.", "PATIENT_ARCHIVED");
    const plano = db.prepare("SELECT * FROM treatment_plans WHERE id = ? AND clinic_id = ? AND active = 1").get(String(b.planId || ""), req.clinic.id);
    if (!plano) throw falha(404, "Escolha um plano ativo.", "NOT_FOUND");
    const prof = b.professionalId ? db.prepare("SELECT id FROM professionals WHERE id = ? AND clinic_id = ?").get(String(b.professionalId), req.clinic.id) : null;
    if (b.professionalId && !prof) throw falha(400, "Profissional não encontrado.", "INVALID_PROFESSIONAL");
    const hoje = getSaoPauloTodayDateStr();
    const desconto = b.discountCents === undefined ? 0 : centavos(b.discountCents);
    if (desconto === null || desconto > plano.price_cents) throw falha(400, "Confira o desconto.", "INVALID_DISCOUNT");
    const parcelas = Math.round(Number(b.installments) || 1);
    if (parcelas < 1 || parcelas > plano.max_installments) throw falha(400, `Este plano aceita até ${plano.max_installments}x.`, "INVALID_INSTALLMENTS");
    const metodo = METODOS.includes(b.method) ? b.method : "pix";
    const primeira = b.firstDue ? String(b.firstDue) : hoje;
    if (!ehData(primeira)) throw falha(400, "Confira o vencimento.", "INVALID_DATE");

    const venda = transacao(db, () => {
      const id = makeId("ppl");
      const agora = agoraIso();
      const comDesconto = plano.price_cents - desconto;
      const vch = b.voucherCode ? calcularVoucher(db, req.clinic.id, { code: b.voucherCode, patientId: p.id, base: comDesconto, noPlano: true }) : null;
      const final = comDesconto - (vch?.amountCents || 0);
      if (final > 0 && final < parcelas) throw falha(400, "Valor pequeno demais para parcelar.", "INVALID_INSTALLMENTS");
      db.prepare(`
        INSERT INTO patient_plans (id, clinic_id, patient_id, plan_id, name, items_json, price_cents, discount_cents, final_cents, professional_id, starts_on, expires_on, sold_by, created_at, kind)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, req.clinic.id, p.id, plano.id, plano.name, plano.items_json, plano.price_cents, plano.price_cents - final, final, prof?.id || null, hoje, plano.validity_days > 0 ? addDaysToDateStr(hoje, plano.validity_days) : null, autorDe(req), agora, plano.kind);
      if (vch) {
        db.prepare("INSERT INTO voucher_uses (id, clinic_id, voucher_id, patient_id, patient_plan_id, amount_cents, used_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .run(makeId("vcu"), req.clinic.id, vch.voucher.id, p.id, id, vch.amountCents, autorDe(req), agora);
      }
      const valor = Math.floor(final / parcelas);
      for (let i = 0; i < parcelas && final > 0; i += 1) {
        const pago = i === 0 && b.firstPaid === true;
        const cents = i === 0 ? final - valor * (parcelas - 1) : valor;
        db.prepare(`
          INSERT INTO transactions (id, clinic_id, patient_id, professional_id, patient_plan_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at)
          VALUES (?, ?, ?, ?, ?, 'income', 'plano', ?, ?, ?, ?, ?, ?, ?)
        `).run(makeId("tx"), req.clinic.id, p.id, prof?.id || null, id, `${plano.name}${parcelas > 1 ? ` · parcela ${i + 1}/${parcelas}` : ""} (${p.name})`, cents, metodo, pago ? "paid" : "pending", pago ? hoje : somarMeses(primeira, i), pago ? agora : null, agora);
      }
      contratoDaVenda(db, req, { patientPlanId: id });
      return id;
    });
    audit(db, req, "plan.sold", { meta: { vendaId: venda, patientId: p.id, planoId: plano.id, descontoCents: desconto } });
    res.status(201).json({ venda: formatarVenda(vendaDe(req, venda), req) });
  }));

  router.post("/planos/vendas/:id/usar", rota((req, res) => {
    const b = req.body || {};
    const v = vendaDe(req);
    const a = atendimentoDe(db, req, b.appointmentId, v.patient_id);
    if (a && ["cancelled", "no_show"].includes(a.status)) throw falha(409, "Este atendimento não aconteceu.", "INVALID_STATE");
    transacao(db, () => {
      const { items, status } = resumoPlano(db, v);
      if (status === "cancelado") throw falha(409, "Este plano foi cancelado.", "PLAN_CANCELLED");
      if (status === "vencido") throw falha(409, "Este plano venceu. A gestão pode estender a validade.", "PLAN_EXPIRED");
      const item = items.find((i) => i.id === String(b.itemId || ""));
      if (!item) throw falha(400, "Escolha o procedimento do plano.", "INVALID_ITEM");
      if (item.restantes < 1) throw falha(409, `Não há mais sessões de ${item.name}.`, "NO_SESSIONS");
      if (a && sessaoUsada(db, a.id)) throw falha(409, "Este atendimento já usou uma sessão de plano.", "ALREADY_USED");
      // Só cobre o valor do atendimento quando é o mesmo procedimento do plano.
      const cobre = a && (!item.serviceId || item.serviceId === a.service_id) ? Math.max(0, a.price_cents - totalPago(a.id)) : 0;
      db.prepare("INSERT INTO plan_sessions (id, clinic_id, patient_plan_id, item_id, appointment_id, covered_cents, note, used_on, used_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(makeId("ses"), req.clinic.id, v.id, item.id, a?.id || null, cobre, limpo(b.note, 300), a ? a.starts_at.slice(0, 10) : getSaoPauloTodayDateStr(), autorDe(req), agoraIso());
      if (cobre) mudarPreco(req, a.id, a.price_cents - cobre);
    });
    audit(db, req, "plan.session_used", { meta: { vendaId: v.id, patientId: v.patient_id, appointmentId: a?.id || null } });
    res.status(201).json({ venda: formatarVenda(vendaDe(req), req) });
  }));

  router.post("/planos/vendas/:id/sessoes/:sessaoId/desfazer", rota((req, res) => {
    const v = vendaDe(req);
    transacao(db, () => {
      const u = db.prepare("SELECT * FROM plan_sessions WHERE id = ? AND patient_plan_id = ? AND undone_at IS NULL").get(req.params.sessaoId, v.id);
      if (!u) throw falha(404, "Sessão não encontrada.", "NOT_FOUND");
      db.prepare("UPDATE plan_sessions SET undone_at = ?, undone_by = ? WHERE id = ?").run(agoraIso(), autorDe(req), u.id);
      if (u.appointment_id && u.covered_cents) {
        const a = db.prepare("SELECT id, price_cents FROM appointments WHERE id = ?").get(u.appointment_id);
        if (a) mudarPreco(req, a.id, a.price_cents + u.covered_cents);
      }
    });
    audit(db, req, "plan.session_undone", { meta: { vendaId: v.id, patientId: v.patient_id, sessaoId: req.params.sessaoId } });
    res.json({ venda: formatarVenda(vendaDe(req), req) });
  }));

  router.put("/planos/vendas/:id/validade", rota((req, res) => {
    exigeGestao(req, "Só a gestão estende a validade.");
    const v = vendaDe(req);
    const ate = req.body?.expiresOn ? String(req.body.expiresOn) : null;
    if (ate && !ehData(ate)) throw falha(400, "Confira a data.", "INVALID_DATE");
    db.prepare("UPDATE patient_plans SET expires_on = ? WHERE id = ?").run(ate, v.id);
    audit(db, req, "plan.validity_changed", { meta: { vendaId: v.id, de: v.expires_on, para: ate } });
    res.json({ venda: formatarVenda(vendaDe(req), req) });
  }));

  /** Cancelar encerra as sessões e as parcelas em aberto. O que já foi pago fica no financeiro; devolução é lançada lá. */
  router.post("/planos/vendas/:id/cancelar", rota((req, res) => {
    exigeGestao(req, "Só a gestão cancela um plano vendido.");
    const v = vendaDe(req);
    if (v.cancelled_at) throw falha(409, "Este plano já foi cancelado.", "PLAN_CANCELLED");
    const motivo = limpo(req.body?.motivo, 300);
    if (motivo.length < 3) throw falha(400, "Diga o motivo do cancelamento.", "REASON_REQUIRED");
    transacao(db, () => {
      const agora = agoraIso();
      const usou = resumoPlano(db, v).usos.some((u) => u.vale);
      db.prepare("UPDATE patient_plans SET cancelled_at = ?, cancel_reason = ? WHERE id = ?").run(agora, motivo, v.id);
      db.prepare("UPDATE transactions SET status = 'cancelled' WHERE clinic_id = ? AND patient_plan_id = ? AND status = 'pending'").run(req.clinic.id, v.id);
      cancelarContratoDaVenda(db, req.clinic.id, { patientPlanId: v.id });
      // Nada foi usado: o voucher volta a valer.
      if (!usou) db.prepare("UPDATE voucher_uses SET undone_at = ?, undone_by = ? WHERE patient_plan_id = ? AND undone_at IS NULL").run(agora, autorDe(req), v.id);
    });
    audit(db, req, "plan.cancelled", { meta: { vendaId: v.id, patientId: v.patient_id } });
    res.json({ venda: formatarVenda(vendaDe(req), req) });
  }));

  const parcelaDe = (req, v) => {
    const t = db.prepare("SELECT * FROM transactions WHERE id = ? AND patient_plan_id = ? AND clinic_id = ?").get(req.params.txId, v.id, req.clinic.id);
    if (!t) throw falha(404, "Parcela não encontrada.", "NOT_FOUND");
    if (t.status !== "pending") throw falha(409, "Essa parcela não está a receber.", "NOT_PENDING");
    return t;
  };

  router.post("/planos/vendas/:id/parcelas/:txId/pix", rota(async (req, res) => {
    const v = vendaDe(req);
    const t = parcelaDe(req, v);
    const c = db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id);
    if (!String(c.pix_key || "").trim()) throw falha(400, "A clínica ainda não tem chave Pix. A gestão põe em Estúdio do site › Pix.", "NO_PIX_KEY");
    const pix = await generatePixQr({
      key: c.pix_key,
      keyType: c.pix_key_type,
      merchantName: c.pix_merchant_name || c.name,
      merchantCity: c.pix_merchant_city || c.city || "SAO PAULO",
      amountCents: t.amount_cents,
      txid: t.pix_txid || makePixTxid("PL"),
      description: v.name.slice(0, 40),
    });
    db.prepare("UPDATE transactions SET pix_txid = ?, pix_payload = ?, method = 'pix' WHERE id = ?").run(pix.txid, pix.payload, t.id);
    res.json({ payload: pix.payload, qrDataUrl: pix.qrDataUrl, amountCents: t.amount_cents });
  }));

  router.post("/planos/vendas/:id/parcelas/:txId/recebido", rota((req, res) => {
    const v = vendaDe(req);
    const t = parcelaDe(req, v);
    const metodo = METODOS.includes(req.body?.method) ? req.body.method : t.method;
    db.prepare("UPDATE transactions SET status = 'paid', method = ?, paid_at = ? WHERE id = ?").run(metodo, agoraIso(), t.id);
    audit(db, req, "plan.installment_paid", { meta: { vendaId: v.id, transactionId: t.id, method: metodo } });
    res.json({ venda: formatarVenda(vendaDe(req), req) });
  }));

  // ------------------------------------------------------------------ vouchers
  const voucherDe = (req) => {
    const v = db.prepare("SELECT * FROM vouchers WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!v) throw falha(404, "Voucher não encontrado.", "NOT_FOUND");
    return v;
  };

  router.get("/vouchers", rota((req, res) => {
    const rows = db.prepare("SELECT * FROM vouchers WHERE clinic_id = ? ORDER BY active DESC, created_at DESC LIMIT 500").all(req.clinic.id);
    res.json({ vouchers: rows.map((v) => formatarVoucher(db, v)) });
  }));

  router.get("/vouchers/:id", rota((req, res) => res.json({ voucher: formatarVoucher(db, voucherDe(req), { detalhe: true }) })));

  router.post("/vouchers", rota((req, res) => {
    exigeGestao(req, "Só a gestão cria vouchers.");
    const b = req.body || {};
    const kind = String(b.kind || "");
    if (!TIPOS_VOUCHER.has(kind)) throw falha(400, "Escolha o tipo de voucher.", "INVALID_KIND");
    const title = limpo(b.title, 120);
    if (title.length < 3) throw falha(400, "Dê um nome ao voucher.", "INVALID_NAME");
    const percent = kind === "desconto_pct" ? Math.round(Number(b.percent)) : 0;
    if (kind === "desconto_pct" && !(percent >= 1 && percent <= 100)) throw falha(400, "O desconto vai de 1% a 100%.", "INVALID_PERCENT");
    const valor = kind === "desconto_valor" || kind === "presente" ? centavos(b.amountCents) : 0;
    if (valor === null || ((kind === "desconto_valor" || kind === "presente") && valor < 100)) throw falha(400, "Informe o valor (mínimo R$ 1,00).", "INVALID_AMOUNT");
    const s = servicoDe(req, b.serviceId);
    if (b.serviceId && !s) throw falha(400, "Procedimento não encontrado.", "INVALID_SERVICE");
    if (kind === "procedimento" && !s) throw falha(400, "Escolha o procedimento do voucher.", "INVALID_SERVICE");
    const hoje = getSaoPauloTodayDateStr();
    const de = b.validFrom ? String(b.validFrom) : hoje;
    const ate = String(b.validUntil || "");
    if (!ehData(de) || !ehData(ate) || ate < de || ate < hoje) throw falha(400, "Confira a validade.", "INVALID_DATE");
    const qtd = Math.round(Number(b.quantity) || 0);
    const presente = kind === "presente";
    if (qtd < 1 || qtd > (presente ? 100 : 10000)) throw falha(400, `A quantidade vai de 1 a ${presente ? 100 : "10.000"}.`, "INVALID_QUANTITY");
    const escolhido = normalizarCodigo(b.code);
    if (b.code && escolhido.length < 4) throw falha(400, "O código precisa de 4 letras ou números.", "INVALID_CODE");
    if (escolhido && presente && qtd > 1) throw falha(400, "Vários vales-presente: deixe o código em branco, cada um ganha o seu.", "INVALID_CODE");
    if (escolhido && db.prepare("SELECT 1 FROM vouchers WHERE clinic_id = ? AND code = ?").get(req.clinic.id, escolhido)) throw falha(409, "Já existe um voucher com este código.", "DUPLICATE_CODE");
    const porPaciente = presente ? 0 : Math.min(1000, Math.max(0, Math.round(Number(b.perPatient ?? 1)) || 0));
    const metodo = presente && METODOS.includes(b.saleMethod) ? b.saleMethod : null;

    const ids = transacao(db, () => {
      const agora = agoraIso();
      const ins = db.prepare(`
        INSERT INTO vouchers (id, clinic_id, code, kind, title, percent, amount_cents, service_id, max_uses, per_patient, valid_from, valid_until, gift_from, gift_to, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const feitos = [];
      for (let i = 0; i < (presente ? qtd : 1); i += 1) {
        const id = makeId("vch");
        ins.run(id, req.clinic.id, escolhido || novoCodigo(db, req.clinic.id), kind, title, percent, valor, s?.id || null, presente ? 1 : qtd, porPaciente, de, ate, presente ? limpo(b.giftFrom, 120) : "", presente ? limpo(b.giftTo, 120) : "", autorDe(req), agora);
        feitos.push(id);
      }
      // Vale-presente vendido: o dinheiro entra agora; quando for usado, só abate.
      if (metodo) {
        db.prepare("INSERT INTO transactions (id, clinic_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at) VALUES (?, ?, 'income', 'vale_presente', ?, ?, ?, 'paid', ?, ?, ?)")
          .run(makeId("tx"), req.clinic.id, `Vale-presente · ${title}${qtd > 1 ? ` (${qtd}x)` : ""}`, valor * qtd, metodo, hoje, agora, agora);
      }
      return feitos;
    });
    audit(db, req, "voucher.created", { meta: { kind, quantidade: qtd, ids: ids.slice(0, 20) } });
    res.status(201).json({ vouchers: ids.map((id) => formatarVoucher(db, db.prepare("SELECT * FROM vouchers WHERE id = ?").get(id))) });
  }));

  router.post("/vouchers/:id/ativo", rota((req, res) => {
    exigeGestao(req, "Só a gestão liga e desliga vouchers.");
    const v = voucherDe(req);
    db.prepare("UPDATE vouchers SET active = ? WHERE id = ?").run(req.body?.active === false ? 0 : 1, v.id);
    audit(db, req, "voucher.toggled", { meta: { voucherId: v.id, active: req.body?.active !== false } });
    res.json({ voucher: formatarVoucher(db, voucherDe(req)) });
  }));

  /** Quanto o voucher abate, sem gastar. */
  router.post("/vouchers/conferir", rota((req, res) => {
    const b = req.body || {};
    const p = pacienteDe(db, req, b.patientId);
    const a = atendimentoDe(db, req, b.appointmentId, p.id);
    const base = a ? Math.max(0, a.price_cents - totalPago(a.id)) : centavos(b.baseCents) || 0;
    const r = calcularVoucher(db, req.clinic.id, { code: b.code, patientId: p.id, serviceId: a?.service_id, base, noPlano: !a });
    res.json({ title: r.voucher.title, kind: r.voucher.kind, discountCents: r.amountCents, finalCents: base - r.amountCents });
  }));

  router.post("/vouchers/usar", rota((req, res) => {
    const b = req.body || {};
    const p = pacienteDe(db, req, b.patientId);
    const a = atendimentoDe(db, req, b.appointmentId, p.id);
    if (!a) throw falha(400, "Escolha o atendimento.", "INVALID_APPOINTMENT");
    if (["cancelled", "no_show"].includes(a.status)) throw falha(409, "Este atendimento não aconteceu.", "INVALID_STATE");
    const r = transacao(db, () => {
      const calc = calcularVoucher(db, req.clinic.id, { code: b.code, patientId: p.id, serviceId: a.service_id, base: Math.max(0, a.price_cents - totalPago(a.id)) });
      const nele = db.prepare("SELECT u.voucher_id, v.kind FROM voucher_uses u JOIN vouchers v ON v.id = u.voucher_id WHERE u.appointment_id = ? AND u.undone_at IS NULL").all(a.id);
      if (nele.some((u) => u.voucher_id === calc.voucher.id)) throw falha(409, "Este voucher já foi usado neste atendimento.", "ALREADY_USED");
      if (calc.voucher.kind !== "presente" && nele.some((u) => u.kind !== "presente")) throw falha(409, "Este atendimento já tem um voucher de desconto.", "ALREADY_USED");
      const id = makeId("vcu");
      db.prepare("INSERT INTO voucher_uses (id, clinic_id, voucher_id, patient_id, appointment_id, amount_cents, used_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, req.clinic.id, calc.voucher.id, p.id, a.id, calc.amountCents, autorDe(req), agoraIso());
      mudarPreco(req, a.id, a.price_cents - calc.amountCents);
      return { id, ...calc };
    });
    audit(db, req, "voucher.used", { meta: { voucherId: r.voucher.id, patientId: p.id, appointmentId: a.id, amountCents: r.amountCents } });
    res.status(201).json({ usoId: r.id, title: r.voucher.title, discountCents: r.amountCents, priceCents: a.price_cents - r.amountCents });
  }));

  router.post("/vouchers/usos/:usoId/desfazer", rota((req, res) => {
    const u = db.prepare("SELECT * FROM voucher_uses WHERE id = ? AND clinic_id = ? AND undone_at IS NULL").get(req.params.usoId, req.clinic.id);
    if (!u) throw falha(404, "Uso não encontrado.", "NOT_FOUND");
    if (u.patient_plan_id) throw falha(409, "Para desfazer, cancele o plano vendido.", "VOUCHER_ON_PLAN");
    transacao(db, () => {
      db.prepare("UPDATE voucher_uses SET undone_at = ?, undone_by = ? WHERE id = ?").run(agoraIso(), autorDe(req), u.id);
      const a = u.appointment_id ? db.prepare("SELECT id, price_cents FROM appointments WHERE id = ?").get(u.appointment_id) : null;
      if (a) mudarPreco(req, a.id, a.price_cents + u.amount_cents);
    });
    audit(db, req, "voucher.undone", { meta: { usoId: u.id, voucherId: u.voucher_id } });
    res.json({ ok: true });
  }));

  return router;
}

/** Mesmo dia nos meses seguintes; dia 31 vira o último dia do mês. */
function somarMeses(data, n) {
  const [y, m, d] = data.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** Código difícil de adivinhar e fácil de ditar (sem 0/O, 1/I/L). */
function novoCodigo(db, clinicId) {
  const letras = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  for (;;) {
    const bruto = Array.from({ length: 8 }, () => letras[crypto.randomInt(letras.length)]).join("");
    const code = `${bruto.slice(0, 4)}-${bruto.slice(4)}`;
    if (!db.prepare("SELECT 1 FROM vouchers WHERE clinic_id = ? AND code = ?").get(clinicId, code)) return code;
  }
}
