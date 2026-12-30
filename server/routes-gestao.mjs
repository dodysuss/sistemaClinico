import { nomeadorDeCategorias } from "./lancamentos.mjs";
import { comissoes, configDoRepasse, custoDeEstoque } from "./repasses.mjs";
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth } from "./auth.mjs";
import { makeId, safeJsonParse } from "./db.mjs";
import { audit } from "./security.mjs";
import { generatePixQr, makePixTxid } from "./pix.mjs";
import { hasAccess } from "./auth.mjs";
import { contratoDaVenda, vendasSemContrato } from "./contrato-venda.mjs";
import { aprovarAssinado } from "./vendas.mjs";
import { assinaturaDaClinica } from "./aparencia-docs.mjs";
import { addDaysToDateStr } from "./routes-public.mjs";
import { termosDoContrato } from "./termos-contrato.mjs";
import { clausulasDe, clausulasPadrao, lerClausulas, textoDoSistema } from "./contrato-texto.mjs";
import { resumoPlano } from "./planos.mjs";
import { contratosNaLixeira } from "./lixeira.mjs";

/*
 * Gestão do dono: relatório do mês e contratos.
 * - Contrato de paciente: pacote ou plano. Ao ativar, as parcelas entram no Financeiro.
 * - Contrato com convênio ou empresa: tabela de preço por serviço, teto e
 *   produção do mês (atendimentos marcados "pago por" este contrato).
 */

export function ensureGestaoSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      number TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      patient_id TEXT DEFAULT NULL REFERENCES patients(id) ON DELETE SET NULL,
      proposal_id TEXT DEFAULT NULL REFERENCES proposals(id) ON DELETE SET NULL,
      client_type TEXT NOT NULL DEFAULT '',
      client_name TEXT NOT NULL DEFAULT '',
      client_doc TEXT NOT NULL DEFAULT '',
      client_contact TEXT NOT NULL DEFAULT '',
      client_email TEXT NOT NULL DEFAULT '',
      client_phone TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      total_cents INTEGER NOT NULL DEFAULT 0,
      installments INTEGER NOT NULL DEFAULT 1,
      first_due_date TEXT DEFAULT NULL,
      method TEXT NOT NULL DEFAULT 'pix',
      monthly_cap_cents INTEGER NOT NULL DEFAULT 0,
      billing_day INTEGER NOT NULL DEFAULT 10,
      starts_on TEXT NOT NULL,
      ends_on TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'rascunho',
      terms TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      activated_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_contracts_clinic ON contracts(clinic_id, status);
  `);
  // Contrato que nasceu de uma venda ou de um plano: os pagamentos são os de lá.
  addColumn(db, "contracts", "sale_id", "TEXT DEFAULT NULL");
  addColumn(db, "contracts", "patient_plan_id", "TEXT DEFAULT NULL");
  // Orçamento assinado que espera a aprovação: os pagamentos que vão nascer com a venda.
  addColumn(db, "contracts", "previa_json", "TEXT NOT NULL DEFAULT ''");
  addColumn(db, "contracts", "clausulas_json", "TEXT NOT NULL DEFAULT ''");
  addColumn(db, "clinics", "contrato_clausulas_json", "TEXT NOT NULL DEFAULT ''");
  addColumn(db, "transactions", "contract_id", "TEXT DEFAULT NULL");
  addColumn(db, "appointments", "contract_id", "TEXT DEFAULT NULL");
  addColumn(db, "patients", "contract_id", "TEXT DEFAULT NULL");
}

function addColumn(db, table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  }
}

const KINDS = new Set(["paciente", "convenio"]);
const CLIENT_TYPES = new Set(["convenio", "empresa"]);
/** Contratos antigos podem ter um tipo que saiu da lista: aparecem como empresa. */
const tipoCliente = (t) => (!t || CLIENT_TYPES.has(t) ? t : "empresa");
const STATUSES = new Set(["rascunho", "ativo", "encerrado", "cancelado"]);
const METHODS = new Set(["pix", "cartao_credito", "cartao_debito", "boleto", "dinheiro", "transferencia"]);

const fail = (status, error, code) => Object.assign(new Error(error), { status, code });

/** Hoje em São Paulo, AAAA-MM-DD. */
function today() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function addMonths(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d, last));
  return base.toISOString().slice(0, 10);
}

const validDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : null);
const validMonth = (v) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || "")) ? String(v) : null);
const cents = (v) => Math.max(0, Math.round(Number(v) || 0));
const clip = (v, n) => String(v ?? "").trim().slice(0, n);

function prevMonth(month) {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function monthLabel(month) {
  const nomes = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const [y, m] = month.split("-").map(Number);
  return `${nomes[m - 1]} de ${y}`;
}

const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// ---------------------------------------------------------------- Relatório do mês

/** Números de um mês. Atendimento conta pelo dia marcado; dinheiro recebido conta pelo dia em que entrou. */
export function buildMonthReport(db, clinicId, month) {
  const appts = db
    .prepare(`
      SELECT a.id, a.status, a.kind, a.starts_at, a.price_cents, a.professional_id, a.service_id, a.patient_id, a.contract_id,
             s.name AS service_name, s.cost_cents AS service_cost, s.commission_pct AS service_pct, ct.client_name AS contract_title, ct.items_json AS contract_items
      FROM appointments a
      LEFT JOIN services s ON s.id = a.service_id
      LEFT JOIN contracts ct ON ct.id = a.contract_id
      WHERE a.clinic_id = ? AND substr(a.starts_at, 1, 7) = ? AND a.kind != 'block' AND a.status != 'blocked'
    `)
    .all(clinicId, month);

  const tx = db
    .prepare(`
      SELECT t.type, t.status, t.category, t.amount_cents, t.professional_id, t.due_date, t.paid_at, t.id, t.fee_cents
      FROM transactions t
      WHERE t.clinic_id = ? AND t.status != 'cancelled'
        AND (substr(COALESCE(t.paid_at, t.due_date), 1, 7) = ? OR (t.status = 'pending' AND substr(t.due_date, 1, 7) <= ?))
    `)
    .all(clinicId, month, month);

  const profs = db.prepare("SELECT id, name, role, commission_pct, active FROM professionals WHERE clinic_id = ?").all(clinicId);

  const s = {
    scheduled: appts.length,
    completed: 0,
    noShow: 0,
    cancelled: 0,
    open: 0,
    producedCents: 0,
    receivedCents: 0,
    receivablePendingCents: 0,
    overdueCents: 0,
    expensesCents: 0,
    expensesPendingCents: 0,
    payoutCents: 0,
    feesCents: 0,
    newPatients: 0,
    patientsSeen: 0,
  };

  const byProf = new Map(profs.map((p) => [p.id, { professionalId: p.id, name: p.name, role: p.role, active: Boolean(p.active), commissionPct: Number(p.commission_pct || 0), scheduled: 0, completed: 0, noShow: 0, cancelled: 0, producedCents: 0, receivedCents: 0, payoutCents: 0 }]));
  const byService = new Map();
  const byExpense = new Map();
  const nomeDaCategoria = nomeadorDeCategorias(db, clinicId);
  const comissao = new Map(comissoes(db, clinicId).map((c) => [c.id, c]));
  const gasto = custoDeEstoque(db, clinicId);
  const cfg = configDoRepasse(db, clinicId);
  const byPayer = new Map();
  const days = new Map();
  const seen = new Set();

  const contractPrice = (a) => {
    if (!a.contract_id) return Number(a.price_cents || 0);
    const items = safeJsonParse(a.contract_items, []);
    const it = items.find((i) => i.serviceId && i.serviceId === a.service_id);
    return it ? cents(it.unitCents) : Number(a.price_cents || 0);
  };

  for (const a of appts) {
    const p = byProf.get(a.professional_id);
    if (p) p.scheduled += 1;
    const day = a.starts_at.slice(0, 10);
    const d = days.get(day) || { date: day, completed: 0, noShow: 0 };
    days.set(day, d);
    if (a.status === "completed") {
      const value = contractPrice(a);
      s.completed += 1;
      s.producedCents += value;
      d.completed += 1;
      if (a.patient_id) seen.add(a.patient_id);
      if (p) {
        p.completed += 1;
        p.producedCents += value;
      }
      const sk = a.service_id || "_";
      const sv = byService.get(sk) || { serviceId: a.service_id, name: a.service_name || "Sem serviço", completed: 0, producedCents: 0, costCents: 0, commissionCents: 0 };
      // Custo real do estoque quando houve baixa; senão, o custo cadastrado no serviço.
      const custo = gasto.get(a.id) || a.service_cost || 0;
      const desconto = cfg.custo === "estoque" ? gasto.get(a.id) || 0 : cfg.custo === "cadastro" ? a.service_cost || 0 : 0;
      sv.completed += 1;
      sv.producedCents += value;
      sv.costCents += custo;
      sv.commissionCents += Math.round((Math.max(0, value - desconto) * (a.service_pct ?? p?.commissionPct ?? 0)) / 100);
      byService.set(sk, sv);
      const pk = a.contract_id || "_particular";
      const py = byPayer.get(pk) || { contractId: a.contract_id || null, name: a.contract_id ? a.contract_title : "Particular", completed: 0, producedCents: 0 };
      py.completed += 1;
      py.producedCents += value;
      byPayer.set(pk, py);
    } else if (a.status === "no_show") {
      s.noShow += 1;
      d.noShow += 1;
      if (p) p.noShow += 1;
    } else if (a.status === "cancelled") {
      s.cancelled += 1;
      if (p) p.cancelled += 1;
    } else {
      s.open += 1;
    }
  }
  s.patientsSeen = seen.size;

  const endOfMonth = addMonths(`${month}-01`, 1);
  const now = today();
  for (const t of tx) {
    const amt = Number(t.amount_cents || 0);
    const when = String(t.paid_at || t.due_date || "").slice(0, 7);
    if (t.type === "income") {
      if (t.status === "paid" && when === month) {
        s.receivedCents += amt;
        s.feesCents += t.fee_cents;
        const p = t.professional_id && byProf.get(t.professional_id);
        if (p) {
          p.receivedCents += amt;
          const c = comissao.get(t.id);
          p.payoutCents += c?.repasse || 0;
          if (c?.varia) p.commissionVaries = true;
        }
      } else if (t.status === "pending") {
        const due = String(t.due_date || "").slice(0, 10);
        if (due.slice(0, 7) === month) s.receivablePendingCents += amt;
        if (due < now && due < endOfMonth) s.overdueCents += amt;
      }
    } else if (t.type === "expense") {
      // Repasse pago não entra aqui: a comissão do mês já é descontada em payoutCents.
      if (t.category === "repasse") continue;
      if (t.status === "paid" && when === month) {
        s.expensesCents += amt;
        byExpense.set(t.category, (byExpense.get(t.category) || 0) + amt);
      }
      else if (t.status === "pending" && String(t.due_date || "").slice(0, 7) === month) s.expensesPendingCents += amt;
    }
  }

  for (const p of byProf.values()) {
    s.payoutCents += p.payoutCents;
  }

  s.newPatients = Number(
    db
      .prepare("SELECT COUNT(*) AS n FROM patients WHERE clinic_id = ? AND substr(datetime(created_at, '-3 hours'), 1, 7) = ?")
      .get(clinicId, month)?.n || 0,
  );

  const decided = s.completed + s.noShow;
  return {
    month,
    label: monthLabel(month),
    summary: {
      ...s,
      noShowRate: decided ? Math.round((s.noShow / decided) * 1000) / 10 : 0,
      avgTicketCents: s.completed ? Math.round(s.producedCents / s.completed) : 0,
      resultCents: s.receivedCents - s.feesCents - s.expensesCents - s.payoutCents,
    },
    byProfessional: [...byProf.values()]
      .filter((p) => p.active || p.scheduled || p.receivedCents)
      .map((p) => ({ ...p, noShowRate: p.completed + p.noShow ? Math.round((p.noShow / (p.completed + p.noShow)) * 1000) / 10 : 0 }))
      .sort((a, b) => b.completed - a.completed || a.name.localeCompare(b.name)),
    byService: [...byService.values()].sort((a, b) => b.producedCents - a.producedCents),
    byExpense: [...byExpense].map(([category, cents]) => ({ category, name: nomeDaCategoria(category).name, cents })).sort((a, b) => b.cents - a.cents),
    byPayer: [...byPayer.values()].sort((a, b) => b.producedCents - a.producedCents),
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

// ---------------------------------------------------------------- Contratos

export function nextNumber(db, clinicId) {
  const year = today().slice(0, 4);
  const rows = db.prepare("SELECT number FROM contracts WHERE clinic_id = ? AND number LIKE ?").all(clinicId, `CT-${year}-%`).concat(contratosNaLixeira(db, clinicId).filter((r) => String(r.number).startsWith(`CT-${year}-`)));
  const max = rows.reduce((m, r) => Math.max(m, Number(String(r.number).split("-")[2]) || 0), 0);
  return `CT-${year}-${String(max + 1).padStart(3, "0")}`;
}

function cleanItems(db, clinicId, raw, kind) {
  const list = Array.isArray(raw) ? raw : [];
  const services = new Map(db.prepare("SELECT id, name, price_cents, valid_days FROM services WHERE clinic_id = ?").all(clinicId).map((s) => [s.id, s]));
  const out = [];
  for (const it of list.slice(0, 60)) {
    const sid = clip(it?.serviceId, 80);
    const svc = sid ? services.get(sid) : null;
    if (sid && !svc) throw fail(400, "Um dos serviços não é desta clínica.", "INVALID_SERVICE");
    const name = clip(it?.name, 160) || svc?.name || "";
    if (!name) continue;
    out.push({
      serviceId: svc ? svc.id : null,
      name,
      qty: kind === "paciente" ? Math.min(999, Math.max(1, Math.round(Number(it?.qty) || 1))) : 1,
      unitCents: cents(it?.unitCents ?? svc?.price_cents ?? 0),
      ...(kind === "paciente" && svc?.valid_days ? { validDays: svc.valid_days } : {}),
    });
  }
  return out;
}

/** Sem validade no cadastro do serviço, o contrato do paciente vale 180 dias: ele nunca fica sem data de fim. */
const VALIDADE_PADRAO = 180;
/** Fim do contrato do paciente: vale o prazo mais longo entre os procedimentos. */
export const fimDoContrato = (inicio, items) => addDaysToDateStr(inicio, Math.max(0, ...items.map((i) => i.validDays || 0)) || VALIDADE_PADRAO);

const daVenda = (c) => Boolean(c.sale_id || c.patient_plan_id);
/** O paciente assinou o orçamento e a gestão ainda não aprovou: não há venda nem cobrança. */
const esperaVenda = (c) => Boolean(c.previa_json && c.status === "rascunho" && !c.sale_id);

const FORMA = { pix: "Pix", dinheiro: "Dinheiro", cartao_credito: "Cartão de crédito", cartao_debito: "Cartão de débito", transferencia: "Transferência" };
/** Pagamentos da venda, juntando as partes do mesmo dia e da mesma forma (cada item da venda tem o próprio lançamento). */
export function pagamentosDaVenda(db, c) {
  const coluna = c.sale_id ? "sale_id" : "patient_plan_id";
  const grupos = new Map();
  for (const t of db.prepare(`SELECT id, amount_cents, method, installments, due_date, paid_at, status FROM transactions WHERE clinic_id = ? AND ${coluna} = ? AND type = 'income' AND status != 'cancelled' ORDER BY due_date, created_at, rowid`).all(c.clinic_id, c.sale_id || c.patient_plan_id)) {
    const pago = t.status === "paid";
    const forma = !pago ? (t.method === "cartao_credito" && t.installments > 1 ? `Cartão de crédito em ${t.installments}x` : "A receber") : `${FORMA[t.method] || "Outra forma"}${t.installments > 1 ? ` em ${t.installments}x` : ""}`;
    const k = `${t.status}|${forma}|${t.due_date}`;
    const g = grupos.get(k);
    if (g && c.sale_id) g.amount_cents += t.amount_cents;
    else grupos.set(g ? t.id : k, { ...t, description: forma });
  }
  return [...grupos.values()];
}

function sessionsUsage(db, c) {
  if (c.kind !== "paciente" || !c.patient_id) return null;
  const itens = safeJsonParse(c.items_json, []);
  const planos = daVenda(c) ? db.prepare("SELECT * FROM patient_plans WHERE id = ? OR sale_id = ?").all(c.patient_plan_id, c.sale_id) : [];
  const doPlano = planos.flatMap((v) => resumoPlano(db, v).items);
  const contado = { total: doPlano.reduce((n, i) => n + i.sessions, 0), used: doPlano.reduce((n, i) => n + i.usadas, 0) };
  const items = c.patient_plan_id ? [] : itens;
  const ids = items.map((i) => i.serviceId).filter(Boolean);
  const total = items.filter((i) => i.serviceId).reduce((n, i) => n + Number(i.qty || 0), 0);
  if (!ids.length) return { ...contado, done: contado.used };
  const marks = ids.map(() => "?").join(",");
  const end = c.ends_on || "9999-12-31";
  const used = Number(
    db
      .prepare(`
        SELECT COUNT(*) AS n FROM appointments
        WHERE clinic_id = ? AND patient_id = ? AND status = 'completed' AND service_id IN (${marks})
          AND substr(starts_at, 1, 10) >= ? AND substr(starts_at, 1, 10) <= ?
      `)
      .get(c.clinic_id, c.patient_id, ...ids, c.starts_on, end)?.n || 0,
  );
  return { total: total + contado.total, used: Math.min(used, total || used) + contado.used, done: used + contado.used };
}

function production(db, c, month) {
  if (c.kind !== "convenio") return null;
  const items = safeJsonParse(c.items_json, []);
  const price = new Map(items.filter((i) => i.serviceId).map((i) => [i.serviceId, cents(i.unitCents)]));
  const rows = db
    .prepare(`
      SELECT a.id, a.starts_at, a.status, a.price_cents, a.service_id, s.name AS service_name, p.name AS patient_name, pr.name AS professional_name
      FROM appointments a
      LEFT JOIN services s ON s.id = a.service_id
      LEFT JOIN patients p ON p.id = a.patient_id
      LEFT JOIN professionals pr ON pr.id = a.professional_id
      WHERE a.clinic_id = ? AND a.contract_id = ? AND substr(a.starts_at, 1, 7) = ?
      ORDER BY a.starts_at
    `)
    .all(c.clinic_id, c.id, month);
  const list = rows.map((r) => ({
    appointmentId: r.id,
    date: r.starts_at,
    status: r.status,
    patientName: r.patient_name || "",
    professionalName: r.professional_name || "",
    serviceName: r.service_name || "",
    valueCents: price.has(r.service_id) ? price.get(r.service_id) : Number(r.price_cents || 0),
    inTable: price.has(r.service_id),
  }));
  const done = list.filter((r) => r.status === "completed");
  const totalCents = done.reduce((n, r) => n + r.valueCents, 0);
  const billed = c.monthly_cap_cents > 0 ? Math.min(totalCents, c.monthly_cap_cents) : totalCents;
  const charge = db
    .prepare(`
      WITH RECURSIVE c(id) AS (
        SELECT id FROM (SELECT id FROM transactions WHERE contract_id = ? AND category = 'convenio' AND substr(due_date, 1, 7) = ? AND status != 'cancelled' AND split_from IS NULL LIMIT 1)
        UNION SELECT t.id FROM transactions t JOIN c ON t.split_from = c.id WHERE t.status != 'cancelled'
      )
      SELECT MIN(CASE WHEN status = 'pending' THEN id END) AS aberta, MIN(id) AS id, SUM(amount_cents - extra_cents + abate_cents) AS amount_cents FROM transactions WHERE id IN (SELECT id FROM c) HAVING COUNT(*) > 0`)
    .get(c.id, addMonths(`${month}-01`, 1).slice(0, 7));
  return {
    month,
    label: monthLabel(month),
    appointments: list,
    completed: done.length,
    totalCents,
    billableCents: billed,
    overCapCents: totalCents - billed,
    // Recebida em partes: só fica paga quando a última parte entra.
    charge: charge ? { id: charge.aberta || charge.id, amountCents: charge.amount_cents, status: charge.aberta ? "pending" : "paid" } : null,
  };
}

const diaBr = (iso) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
/** Todo contrato de paciente tem o mesmo nome: "Contrato – nome – data em que foi emitido". */
const nomeDoContrato = (c, paciente) => (c.kind === "paciente" && paciente ? `Contrato – ${paciente} – ${diaBr(c.created_at)}` : c.title);

/** Assinado pelo paciente no celular: o contrato em si, ou o orçamento que virou este contrato. */
const assinaturaDe = (db, c) => db.prepare("SELECT id, signed_at FROM signature_requests WHERE clinic_id = ? AND contract_id = ? AND status = 'assinado' ORDER BY signed_at DESC").get(c.clinic_id, c.id);
const assinadoEm = (db, c) => assinaturaDe(db, c)?.signed_at || null;
const combinadoDe = (db, c) => ((c.sale_id || esperaVenda(c)) && safeJsonParse(db.prepare("SELECT aceite_json FROM proposals WHERE (sale_id = ? OR id = ?) AND clinic_id = ?").get(c.sale_id, esperaVenda(c) ? c.proposal_id : null, c.clinic_id)?.aceite_json, null)?.combinado) || null;

/** Dados da clínica que saem no contrato, com a assinatura salva. */
export function clinicaDoContrato(db, clinicId, comAssinatura = true) {
  const clinic = db.prepare("SELECT name, address, city, state, phone, email, cnpj, razao_social AS razaoSocial, responsavel_nome AS responsavel, responsavel_registro AS responsavelRegistro, assinatura_secret FROM clinics WHERE id = ?").get(clinicId);
  clinic.assinatura = comAssinatura ? assinaturaDaClinica(clinic) : "";
  delete clinic.assinatura_secret;
  return clinic;
}

export function formatContract(db, c, { month, detail = false } = {}) {
  const patient = c.patient_id ? db.prepare("SELECT id, name, cpf, phone, email, birth_date, address_json FROM patients WHERE id = ?").get(c.patient_id) : null;
  const installments = esperaVenda(c) ? safeJsonParse(c.previa_json, []) : daVenda(c) ? pagamentosDaVenda(db, c) : db
    .prepare("SELECT id, description, amount_cents, due_date, status, paid_at FROM transactions WHERE contract_id = ? AND category != 'convenio' ORDER BY due_date")
    .all(c.id);
  const paid = installments.filter((t) => t.status === "paid").reduce((n, t) => n + t.amount_cents, 0);
  const out = {
    id: c.id,
    number: c.number,
    kind: c.kind,
    title: nomeDoContrato(c, patient?.name),
    descricao: c.title,
    status: c.status,
    patientId: c.patient_id,
    patientName: patient?.name || "",
    proposalId: c.proposal_id,
    esperaVenda: esperaVenda(c),
    origem: c.sale_id ? "venda" : c.patient_plan_id ? "plano" : "",
    clientType: tipoCliente(c.client_type),
    clientName: c.client_name,
    clientDoc: c.client_doc,
    clientContact: c.client_contact,
    clientEmail: c.client_email,
    clientPhone: c.client_phone,
    items: safeJsonParse(c.items_json, []),
    totalCents: c.total_cents,
    installments: c.installments,
    firstDueDate: c.first_due_date,
    method: c.method,
    monthlyCapCents: c.monthly_cap_cents,
    billingDay: c.billing_day,
    startsOn: c.starts_on,
    endsOn: c.ends_on,
    terms: c.terms,
    notes: c.notes,
    activatedAt: c.activated_at,
    createdAt: c.created_at,
    assinadoEm: assinadoEm(db, c),
    assinaturaId: assinaturaDe(db, c)?.id || null,
    paidCents: paid,
    sessions: sessionsUsage(db, c),
    expired: Boolean(c.ends_on && c.ends_on < today() && c.status === "ativo"),
  };
  if (detail) {
    const enderecoDe = (p) => {
      const a = safeJsonParse(p.address_json, {}) || {};
      return [[a.street, a.number].filter(Boolean).join(", "), a.neighborhood, [a.city, a.state].filter(Boolean).join("/")].filter(Boolean).join(", ");
    };
    out.clausulas = clausulasDe(c);
    out.combinado = combinadoDe(db, c);
    Object.assign(out, termosDoContrato(db, c));
    out.patient = patient ? { id: patient.id, name: patient.name, cpf: patient.cpf, phone: patient.phone, email: patient.email, birthDate: patient.birth_date || "", address: enderecoDe(patient) } : null;
    out.schedule = installments.map((t) => ({ id: t.id, description: t.description, amountCents: t.amount_cents, dueDate: t.due_date, status: t.status, paidAt: t.paid_at, method: t.method || c.method, parcelas: t.installments || 1 }));
    out.production = production(db, c, month || today().slice(0, 7));
  } else if (c.kind === "convenio") {
    const p = production(db, c, today().slice(0, 7));
    out.monthCompleted = p.completed;
    out.monthTotalCents = p.totalCents;
  }
  return out;
}

function readBody(db, clinic, body, current) {
  // Valor, itens e paciente são os da venda; só o texto e a validade mudam.
  if (current && daVenda(current)) body = { title: body.title, terms: body.terms, notes: body.notes, endsOn: body.endsOn };
  const kind = current ? current.kind : clip(body.kind, 20);
  if (!KINDS.has(kind)) throw fail(400, "Escolha o tipo: paciente ou convênio.", "INVALID_KIND");
  const pick = (k, fallback) => (body[k] !== undefined ? body[k] : fallback);

  // No contrato de paciente o nome é padrão; aqui fica o que foi contratado, tirado dos serviços.
  const dosItens = (l) => (l.length ? [...l.slice(0, 2).map((i) => clip(i?.name, 80)), l.length > 2 ? `mais ${l.length - 2}` : ""].filter(Boolean).join(", ") : "") || "Prestação de serviços";
  const refazer = kind === "paciente" && body.title === undefined && Array.isArray(body.items);
  const title = clip(refazer ? dosItens(body.items) : pick("title", current?.title ?? (kind === "paciente" ? dosItens([]) : "")), 180);
  if (title.length < 3) throw fail(400, "Dê um nome ao contrato (ex.: Pacote 10 sessões de fisioterapia).", "INVALID_TITLE");

  let patientId = current?.patient_id || null;
  let proposalId = current?.proposal_id || null;
  if (kind === "paciente") {
    if (body.patientId !== undefined) {
      const p = db.prepare("SELECT id FROM patients WHERE id = ? AND clinic_id = ?").get(clip(body.patientId, 80), clinic.id);
      if (!p) throw fail(400, "Escolha o paciente do contrato.", "INVALID_PATIENT");
      patientId = p.id;
    }
    if (!patientId) throw fail(400, "Escolha o paciente do contrato.", "INVALID_PATIENT");
    if (body.proposalId !== undefined) {
      if (!body.proposalId) proposalId = null;
      else {
        const pr = db.prepare("SELECT id FROM proposals WHERE id = ? AND clinic_id = ? AND patient_id = ?").get(clip(body.proposalId, 80), clinic.id, patientId);
        if (!pr) throw fail(400, "A proposta não é deste paciente.", "INVALID_PROPOSAL");
        proposalId = pr.id;
      }
    }
  }

  const clientType = kind === "convenio" ? clip(pick("clientType", tipoCliente(current?.client_type) || "convenio"), 20) : "";
  if (kind === "convenio" && !CLIENT_TYPES.has(clientType)) throw fail(400, "Tipo de cliente inválido.", "INVALID_CLIENT_TYPE");
  const clientName = kind === "convenio" ? clip(pick("clientName", current?.client_name), 160) : "";
  if (kind === "convenio" && clientName.length < 2) throw fail(400, "Informe o nome do convênio ou da empresa.", "INVALID_CLIENT");

  const items = body.items !== undefined ? cleanItems(db, clinic.id, body.items, kind) : safeJsonParse(current?.items_json, []);
  if (kind === "convenio" && !items.length) throw fail(400, "Coloque ao menos um serviço na tabela de preços.", "INVALID_ITEMS");

  const itemsSum = items.reduce((n, i) => n + i.qty * i.unitCents, 0);
  const totalCents = kind === "paciente" ? cents(pick("totalCents", current ? current.total_cents : itemsSum)) : 0;
  if (kind === "paciente" && totalCents <= 0 && !(current && daVenda(current))) throw fail(400, "O valor do contrato precisa ser maior que zero.", "INVALID_AMOUNT");

  // Contrato de antes desta opção: a validade vem agora do cadastro dos serviços.
  if (current && kind === "paciente" && body.endsOn === null) {
    for (const i of items) {
      const dias = !i.validDays && i.serviceId && db.prepare("SELECT valid_days FROM services WHERE id = ? AND clinic_id = ?").get(i.serviceId, clinic.id)?.valid_days;
      if (dias) i.validDays = dias;
    }
  }
  const startsOn = validDate(pick("startsOn", current?.starts_on || today()));
  if (!startsOn) throw fail(400, "Data de início inválida.", "INVALID_DATE");
  const rawEnd = pick("endsOn", current?.ends_on || null) || (kind === "paciente" && (!current || body.endsOn !== undefined) ? fimDoContrato(startsOn, items) : null);
  const endsOn = rawEnd ? validDate(rawEnd) : null;
  if (rawEnd && !endsOn) throw fail(400, "Data de fim inválida.", "INVALID_DATE");
  if (endsOn && endsOn < startsOn) throw fail(400, "O fim do contrato vem antes do início.", "INVALID_DATE");

  const installments = kind === "paciente" ? Math.min(48, Math.max(1, Math.round(Number(pick("installments", current?.installments || 1)) || 1))) : 1;
  const firstDue = kind === "paciente" ? validDate(pick("firstDueDate", current?.first_due_date || startsOn)) || startsOn : null;
  const method = clip(pick("method", current?.method || "pix"), 30);
  if (!METHODS.has(method)) throw fail(400, "Forma de pagamento inválida.", "INVALID_METHOD");

  return {
    kind,
    title,
    patient_id: patientId,
    proposal_id: proposalId,
    client_type: clientType,
    client_name: clientName,
    client_doc: kind === "convenio" ? clip(pick("clientDoc", current?.client_doc), 30) : "",
    client_contact: kind === "convenio" ? clip(pick("clientContact", current?.client_contact), 120) : "",
    client_email: kind === "convenio" ? clip(pick("clientEmail", current?.client_email), 160) : "",
    client_phone: kind === "convenio" ? clip(pick("clientPhone", current?.client_phone), 40) : "",
    items_json: JSON.stringify(items),
    total_cents: totalCents,
    installments,
    first_due_date: firstDue,
    method,
    monthly_cap_cents: kind === "convenio" ? cents(pick("monthlyCapCents", current?.monthly_cap_cents || 0)) : 0,
    billing_day: kind === "convenio" ? Math.min(28, Math.max(1, Math.round(Number(pick("billingDay", current?.billing_day || 10)) || 10))) : 10,
    starts_on: startsOn,
    ends_on: endsOn,
    terms: clip(pick("terms", current?.terms), 12000),
    notes: clip(pick("notes", current?.notes), 2000),
  };
}

/** Parcelas do contrato de paciente no Financeiro. Proposta já cobrada: aproveita o que existe. */
function createInstallments(db, clinic, c) {
  if (c.kind !== "paciente" || daVenda(c)) return 0;
  const has = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE contract_id = ?").get(c.id).n;
  if (has) return 0;
  const patient = db.prepare("SELECT name FROM patients WHERE id = ?").get(c.patient_id);
  let already = 0;
  if (c.proposal_id) {
    const prev = db.prepare("SELECT id, amount_cents FROM transactions WHERE proposal_id = ? AND clinic_id = ? AND status != 'cancelled'").all(c.proposal_id, clinic.id);
    for (const t of prev) {
      db.prepare("UPDATE transactions SET contract_id = ? WHERE id = ?").run(c.id, t.id);
      already += t.amount_cents;
    }
  }
  const rest = c.total_cents - already;
  if (rest <= 0) return 0;
  const n = c.installments;
  const base = Math.floor(rest / n);
  const first = rest - base * (n - 1);
  const now = new Date().toISOString();
  const prof = c.proposal_id ? db.prepare("SELECT professional_id FROM proposals WHERE id = ?").get(c.proposal_id)?.professional_id || null : null;
  for (let i = 0; i < n; i++) {
    db.prepare(`
      INSERT INTO transactions (id, clinic_id, patient_id, proposal_id, professional_id, contract_id, type, category, description, amount_cents, method, status, due_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'income', 'contrato', ?, ?, ?, 'pending', ?, ?)
    `).run(
      makeId("tx"),
      clinic.id,
      c.patient_id,
      c.proposal_id,
      prof,
      c.id,
      `${n > 1 ? `Parcela ${i + 1}/${n}` : "Pagamento"} · ${c.title} (${patient?.name || "Paciente"})`,
      i === 0 ? first : base,
      c.method,
      addMonths(c.first_due_date || c.starts_on, i),
      now,
    );
  }
  return n;
}

export function createGestaoRouter(db) {
  ensureGestaoSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db));
  router.use(createActiveClinicMiddleware(db));

  // ---------------------------------------------------------------------
  // Meu perfil: nome da pessoa e, se ela atende, o cadastro dela na agenda
  // (especialidade, registro no conselho, sala, apresentação).
  // ---------------------------------------------------------------------
  const perfilOf = (req) => {
    const user = db.prepare("SELECT id, name, email, avatar_url, created_at FROM users WHERE id = ?").get(req.user.id);
    const prof = req.professionalId
      ? db.prepare("SELECT id, name, role, registry, room_name, bio, slot_interval_min, avatar_url FROM professionals WHERE id = ? AND clinic_id = ?").get(req.professionalId, req.clinic.id)
      : null;
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const stats = prof
      ? db
          .prepare(
            `SELECT
               SUM(CASE WHEN substr(starts_at, 1, 10) = ? AND status NOT IN ('cancelled','blocked') AND kind != 'block' THEN 1 ELSE 0 END) AS hoje,
               SUM(CASE WHEN substr(starts_at, 1, 10) >= date(?, '-30 day') AND substr(starts_at, 1, 10) <= ? AND status = 'completed' THEN 1 ELSE 0 END) AS mes,
               COUNT(DISTINCT CASE WHEN status = 'completed' THEN patient_id END) AS pacientes
             FROM appointments WHERE clinic_id = ? AND professional_id = ?`,
          )
          .get(hoje, hoje, hoje, req.clinic.id, prof.id)
      : null;
    return {
      clinicName: req.clinic.name,
      memberSince: user?.created_at || "",
      stats: stats ? { hoje: stats.hoje || 0, mes: stats.mes || 0, pacientes: stats.pacientes || 0 } : null,
      user: { name: user?.name || "", email: user?.email || "", avatarUrl: user?.avatar_url || (prof?.avatar_url?.startsWith("/midia/") ? prof.avatar_url : "") },
      accesses: [...(req.clinicAccesses || [])],
      professional: prof
        ? { id: prof.id, name: prof.name, specialty: prof.role, registry: prof.registry, roomName: prof.room_name, bio: prof.bio, slotIntervalMin: prof.slot_interval_min, avatarUrl: prof.avatar_url || "" }
        : null,
    };
  };
  router.get("/me/perfil", (req, res) => res.json(perfilOf(req)));
  router.put("/me/perfil", (req, res) => {
    const b = req.body || {};
    const name = String(b.name ?? "").trim().slice(0, 120);
    if (b.name !== undefined && name.length < 3) return res.status(400).json({ error: "Escreva o nome completo.", code: "INVALID_NAME" });
    if (name) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, req.user.id);
    const p = b.professional;
    if (p && req.professionalId) {
      const cur = db.prepare("SELECT * FROM professionals WHERE id = ? AND clinic_id = ?").get(req.professionalId, req.clinic.id);
      if (cur) {
        const txt = (v, max, fb) => (v === undefined || v === null ? fb : String(v).trim().slice(0, max));
        const interval = p.slotIntervalMin === undefined ? cur.slot_interval_min : Math.round(Number(p.slotIntervalMin));
        if (![10, 15, 20, 30, 40, 45, 60].includes(interval)) return res.status(400).json({ error: "Intervalo da agenda inválido.", code: "INVALID_INTERVAL" });
        db.prepare("UPDATE professionals SET name = ?, role = ?, registry = ?, room_name = ?, bio = ?, slot_interval_min = ? WHERE id = ?").run(
          name || cur.name,
          txt(p.specialty, 80, cur.role) || cur.role,
          txt(p.registry, 80, cur.registry),
          txt(p.roomName, 60, cur.room_name) || cur.room_name,
          txt(p.bio, 600, cur.bio),
          interval,
          cur.id,
        );
      }
    }
    audit(db, req, "me.profile_updated", { meta: { professionalId: req.professionalId || null } });
    return res.json(perfilOf(req));
  });

  const handle = (fn) => (req, res, next) => {
    const falhou = (err) => (err?.status ? res.status(err.status).json({ error: err.message, code: err.code }) : next(err));
    try {
      const out = fn(req, res);
      return out && typeof out.then === "function" ? out.catch(falhou) : out;
    } catch (err) {
      return falhou(err);
    }
  };
  const getContract = (req) => {
    const c = db.prepare("SELECT * FROM contracts WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!c) throw fail(404, "Contrato não encontrado.", "NOT_FOUND");
    // Recepção fecha contrato com paciente; convênio e empresa são da gestão.
    if (c.kind !== "paciente" && !hasAccess(req)) throw fail(403, "Contrato de convênio fica com a gestão.", "ROLE_FORBIDDEN");
    return c;
  };
  const soPacienteSeRecepcao = (req) => {
    if (!hasAccess(req) && String(req.body?.kind || "paciente") !== "paciente") throw fail(403, "A recepção faz contrato com paciente. Convênio fica com a gestão.", "ROLE_FORBIDDEN");
  };

  // -------- Relatório
  router.get(
    "/reports/month",
    handle((req, res) => {
      const month = validMonth(req.query.month) || today().slice(0, 7);
      const report = buildMonthReport(db, req.clinic.id, month);
      const previous = buildMonthReport(db, req.clinic.id, prevMonth(month));
      return res.json({ ...report, previous: { month: previous.month, label: previous.label, summary: previous.summary } });
    }),
  );

  // -------- Contratos
  router.get(
    "/contracts",
    handle((req, res) => {
      if (req.query.patientId) {
        const p = db.prepare("SELECT id FROM patients WHERE id = ? AND clinic_id = ?").get(String(req.query.patientId), req.clinic.id);
        if (!p) throw fail(404, "Paciente não encontrado.", "NOT_FOUND");
        const rows = db.prepare("SELECT * FROM contracts WHERE clinic_id = ? AND patient_id = ? AND kind = 'paciente' ORDER BY created_at DESC").all(req.clinic.id, p.id);
        return res.json({ contracts: rows.map((c) => formatContract(db, c)), semContrato: vendasSemContrato(db, req.clinic.id, p.id) });
      }
      const kind = !hasAccess(req) ? "paciente" : KINDS.has(String(req.query.kind)) ? String(req.query.kind) : null;
      const rows = db
        .prepare(`SELECT * FROM contracts WHERE clinic_id = ? ${kind ? "AND kind = ?" : ""} ORDER BY CASE status WHEN 'ativo' THEN 0 WHEN 'rascunho' THEN 1 ELSE 2 END, created_at DESC`)
        .all(...(kind ? [req.clinic.id, kind] : [req.clinic.id]));
      return res.json({ contracts: rows.map((c) => formatContract(db, c)) });
    }),
  );

  /** Para a agenda: convênios ativos que podem pagar um atendimento. Recepção também usa. */
  router.get(
    "/contracts/payers",
    handle((req, res) => {
      const rows = db
        .prepare("SELECT id, number, title, client_name, client_type, items_json, ends_on FROM contracts WHERE clinic_id = ? AND kind = 'convenio' AND status = 'ativo' ORDER BY client_name")
        .all(req.clinic.id);
      const t = today();
      return res.json({
        payers: rows
          .filter((r) => !r.ends_on || r.ends_on >= t)
          .map((r) => ({ id: r.id, number: r.number, name: r.client_name, title: r.title, clientType: tipoCliente(r.client_type), serviceIds: safeJsonParse(r.items_json, []).map((i) => i.serviceId).filter(Boolean) })),
      });
    }),
  );

  /** Texto que os próximos contratos de paciente vão usar. Os que já existem ficam como estão. */
  const lerPadrao = (clinicId) => {
    const c = db.prepare("SELECT contrato_clausulas_json FROM clinics WHERE id = ?").get(clinicId);
    return { clausulas: clausulasPadrao(c, "paciente"), proprio: Boolean(c.contrato_clausulas_json), sistema: textoDoSistema(), convenio: textoDoSistema("convenio") };
  };
  /** Contratos de paciente em rascunho, esperando a gestão aprovar. */
  router.get("/contracts/pendentes", handle((req, res) => {
    if (!hasAccess(req)) throw fail(403, "Quem aprova os documentos é a gestão.", "ROLE_FORBIDDEN");
    const rows = db.prepare("SELECT * FROM contracts WHERE clinic_id = ? AND kind = 'paciente' AND status = 'rascunho' ORDER BY created_at").all(req.clinic.id);
    return res.json({ contracts: rows.map((c) => formatContract(db, c)) });
  }));

  router.get("/contracts/padrao", handle((req, res) => res.json(lerPadrao(req.clinic.id))));
  router.put(
    "/contracts/padrao",
    handle((req, res) => {
      if (!hasAccess(req)) throw fail(403, "O texto padrão é da gestão.", "ROLE_FORBIDDEN");
      const l = req.body?.clausulas === null ? "" : JSON.stringify(lerClausulas(req.body?.clausulas));
      db.prepare("UPDATE clinics SET contrato_clausulas_json = ?, updated_at = ? WHERE id = ?").run(l, new Date().toISOString(), req.clinic.id);
      audit(db, req, "contract.template_updated", { meta: { proprio: Boolean(l) } });
      return res.json(lerPadrao(req.clinic.id));
    }),
  );

  router.get(
    "/contracts/:id",
    handle((req, res) => {
      const c = getContract(req);
      const clinic = clinicaDoContrato(db, req.clinic.id, c.status !== "cancelado");
      return res.json({ contract: formatContract(db, c, { month: validMonth(req.query.month), detail: true }), clinic });
    }),
  );

  router.post(
    "/contracts",
    handle((req, res) => {
      soPacienteSeRecepcao(req);
      const data = readBody(db, req.clinic, req.body || {}, null);
      // O texto pode vir escrito do formulário; sem ele, vale o padrão.
      const clausulas = req.body?.clausulas === undefined ? clausulasPadrao(req.clinic, data.kind) : lerClausulas(req.body.clausulas);
      const id = makeId("ct");
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO contracts (id, clinic_id, number, kind, title, patient_id, proposal_id, client_type, client_name, client_doc, client_contact, client_email, client_phone,
          items_json, total_cents, installments, first_due_date, method, monthly_cap_cents, billing_day, starts_on, ends_on, status, terms, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'rascunho', ?, ?, ?, ?)
      `).run(
        id, req.clinic.id, nextNumber(db, req.clinic.id), data.kind, data.title, data.patient_id, data.proposal_id, data.client_type, data.client_name, data.client_doc,
        data.client_contact, data.client_email, data.client_phone, data.items_json, data.total_cents, data.installments, data.first_due_date, data.method,
        data.monthly_cap_cents, data.billing_day, data.starts_on, data.ends_on, data.terms, data.notes, now, now,
      );
      db.prepare("UPDATE contracts SET clausulas_json = ? WHERE id = ?").run(JSON.stringify(clausulas), id);
      audit(db, req, "contract.created", { meta: { contractId: id, kind: data.kind } });
      const c = db.prepare("SELECT * FROM contracts WHERE id = ?").get(id);
      return res.status(201).json({ contract: formatContract(db, c, { detail: true }) });
    }),
  );

  /** Venda antiga, só de produto ou de atendimento: o contrato sai quando alguém pede. */
  router.post(
    "/contracts/da-venda",
    handle((req, res) => {
      const { saleId, patientPlanId } = req.body || {};
      if (!saleId && !patientPlanId) throw fail(400, "Escolha a venda.", "INVALID_SALE");
      const id = contratoDaVenda(db, req, saleId ? { saleId: String(saleId) } : { patientPlanId: String(patientPlanId) });
      return res.status(201).json({ contract: formatContract(db, db.prepare("SELECT * FROM contracts WHERE id = ?").get(id), { detail: true }) });
    }),
  );

  router.put(
    "/contracts/:id",
    handle((req, res) => {
      const current = getContract(req);
      if (current.status === "cancelado" || current.status === "encerrado") throw fail(409, "Contrato encerrado ou cancelado não muda mais.", "CONTRACT_CLOSED");
      if (assinadoEm(db, current)) throw fail(409, "O paciente já assinou este contrato: ele não muda mais. Se precisar, cancele e faça outro.", "CONTRACT_SIGNED");
      const data = readBody(db, req.clinic, req.body || {}, current);
      const clausulas = req.body?.clausulas === undefined ? null : lerClausulas(req.body.clausulas);
      // Parcelas já geradas: valor, parcelas e paciente ficam travados.
      if (current.status === "ativo" && current.kind === "paciente") {
        const locked = ["total_cents", "installments", "first_due_date", "patient_id", "method"].filter((k) => String(data[k] ?? "") !== String(current[k] ?? ""));
        if (locked.length) throw fail(409, "Contrato ativo: valor, parcelas e paciente não mudam. Cancele e faça outro.", "CONTRACT_LOCKED");
      }
      db.prepare(`
        UPDATE contracts SET title = ?, patient_id = ?, proposal_id = ?, client_type = ?, client_name = ?, client_doc = ?, client_contact = ?, client_email = ?, client_phone = ?,
          items_json = ?, total_cents = ?, installments = ?, first_due_date = ?, method = ?, monthly_cap_cents = ?, billing_day = ?, starts_on = ?, ends_on = ?, terms = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        data.title, data.patient_id, data.proposal_id, data.client_type, data.client_name, data.client_doc, data.client_contact, data.client_email, data.client_phone,
        data.items_json, data.total_cents, data.installments, data.first_due_date, data.method, data.monthly_cap_cents, data.billing_day, data.starts_on, data.ends_on,
        data.terms, data.notes, new Date().toISOString(), current.id,
      );
      if (clausulas) db.prepare("UPDATE contracts SET clausulas_json = ? WHERE id = ?").run(JSON.stringify(clausulas), current.id);
      audit(db, req, "contract.updated", { meta: { contractId: current.id } });
      return res.json({ contract: formatContract(db, getContract(req), { detail: true }) });
    }),
  );

  router.post(
    "/contracts/:id/status",
    handle((req, res) => {
      const c = getContract(req);
      const next = clip(req.body?.status, 20);
      if (!STATUSES.has(next) || next === "rascunho") throw fail(400, "Situação inválida.", "INVALID_STATUS");
      const allowed = { rascunho: ["ativo", "cancelado"], ativo: ["encerrado", "cancelado"], encerrado: [], cancelado: [] };
      if (!allowed[c.status].includes(next)) throw fail(409, "Não dá para mudar o contrato para essa situação.", "INVALID_TRANSITION");
      if (next === "ativo" && !hasAccess(req)) throw fail(403, "Quem aprova os documentos é a gestão.", "ROLE_FORBIDDEN");
      if (next === "cancelado" && daVenda(c)) throw fail(409, c.sale_id ? "Este contrato é de uma venda. Desfaça a venda no Caixa e ele é cancelado junto." : "Este contrato é de um plano vendido. Cancele o plano na ficha do paciente e ele é cancelado junto.", "CONTRACT_FROM_SALE");
      const now = new Date().toISOString();
      let created = 0;
      let cancelledInstallments = 0;
      db.exec("BEGIN");
      try {
        // Orçamento assinado: a venda e as parcelas nascem agora, com as datas contadas do dia da assinatura.
        if (esperaVenda(c)) {
          if (next === "ativo") aprovarAssinado(db, req, c.proposal_id, assinadoEm(db, c));
          else db.prepare("UPDATE proposals SET status = 'declined', updated_at = ? WHERE id = ? AND sale_id IS NULL").run(now, c.proposal_id);
        }
        db.prepare("UPDATE contracts SET status = ?, activated_at = COALESCE(activated_at, ?), updated_at = ? WHERE id = ?").run(next, next === "ativo" ? now : null, now, c.id);
        if (next === "ativo") created = createInstallments(db, req.clinic, getContract(req));
        if (next === "cancelado") {
          cancelledInstallments = Number(db.prepare("UPDATE transactions SET status = 'cancelled' WHERE contract_id = ? AND status = 'pending'").run(c.id).changes || 0);
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
      audit(db, req, `contract.${next}`, { meta: { contractId: c.id, installments: created, cancelledInstallments } });
      return res.json({ contract: formatContract(db, getContract(req), { detail: true }), installmentsCreated: created, installmentsCancelled: cancelledInstallments });
    }),
  );

  router.delete(
    "/contracts/:id",
    handle((req, res) => {
      const c = getContract(req);
      if (c.status !== "rascunho") throw fail(409, "Só rascunho pode ser apagado. Contrato ativo se cancela.", "CONTRACT_NOT_DRAFT");
      if (assinadoEm(db, c)) throw fail(409, "O paciente já assinou. Em vez de apagar, recuse o documento.", "CONTRACT_SIGNED");
      db.prepare("DELETE FROM contracts WHERE id = ?").run(c.id);
      audit(db, req, "contract.deleted", { meta: { contractId: c.id } });
      return res.json({ ok: true });
    }),
  );

  /** Parcela do contrato: Pix copia e cola + QR + link para mandar ao paciente no WhatsApp. */
  router.post(
    "/contracts/:id/parcelas/:txId/pix",
    handle(async (req, res) => {
      const c = getContract(req);
      const t = db.prepare("SELECT * FROM transactions WHERE id = ? AND contract_id = ? AND clinic_id = ?").get(req.params.txId, c.id, req.clinic.id);
      if (!t) throw fail(404, "Parcela não encontrada.", "NOT_FOUND");
      if (t.status !== "pending") throw fail(409, t.status === "paid" ? "Essa parcela já foi recebida." : "Parcela cancelada.", "NOT_PENDING");
      const clinic = db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id);
      if (!clinic.pix_key || !clinic.pix_key.trim()) throw fail(400, "A clínica ainda não tem chave Pix. A gestão põe em Estúdio do site › Pix.", "NO_PIX_KEY");
      const txid = t.pix_txid || makePixTxid("CT");
      const pix = await generatePixQr({
        key: clinic.pix_key,
        keyType: clinic.pix_key_type,
        merchantName: clinic.pix_merchant_name || clinic.name,
        merchantCity: clinic.pix_merchant_city || clinic.city || "SAO PAULO",
        amountCents: t.amount_cents,
        txid,
        description: `Contrato ${c.number}`,
      });
      db.prepare("UPDATE transactions SET pix_txid = ?, pix_payload = ?, method = 'pix' WHERE id = ?").run(pix.txid, pix.payload, t.id);
      const patient = c.patient_id ? db.prepare("SELECT name, phone FROM patients WHERE id = ? AND clinic_id = ?").get(c.patient_id, req.clinic.id) : null;
      const valor = brl(t.amount_cents);
      const venc = t.due_date ? t.due_date.split("-").reverse().join("/") : "";
      const texto = `Olá${patient?.name ? `, ${patient.name.split(" ")[0]}` : ""}! Segue o Pix da ${t.description.split(" · ")[0].toLowerCase()} do seu contrato na ${clinic.name}: ${valor}${venc ? `, vence em ${venc}` : ""}.\n\nPix copia e cola:\n${pix.payload}`;
      const digits = String(patient?.phone || c.client_phone || "").replace(/\D/g, "");
      const phone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
      audit(db, req, "contract.installment_pix", { meta: { contractId: c.id, transactionId: t.id } });
      return res.json({ payload: pix.payload, qrDataUrl: pix.qrDataUrl, amountCents: t.amount_cents, whatsappUrl: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(texto)}` : "", message: texto });
    }),
  );

  /** Recebi: marca a parcela como paga (dinheiro, cartão ou Pix que caiu). */
  router.post(
    "/contracts/:id/parcelas/:txId/recebido",
    handle((req, res) => {
      const c = getContract(req);
      const t = db.prepare("SELECT * FROM transactions WHERE id = ? AND contract_id = ? AND clinic_id = ?").get(req.params.txId, c.id, req.clinic.id);
      if (!t) throw fail(404, "Parcela não encontrada.", "NOT_FOUND");
      if (t.status !== "pending") throw fail(409, "Essa parcela não está a receber.", "NOT_PENDING");
      const metodo = ["pix", "dinheiro", "cartao_credito", "cartao_debito", "transferencia"].includes(String(req.body?.method)) ? String(req.body.method) : t.method || "pix";
      db.prepare("UPDATE transactions SET status = 'paid', method = ?, paid_at = ? WHERE id = ?").run(metodo, new Date().toISOString(), t.id);
      audit(db, req, "contract.installment_paid", { meta: { contractId: c.id, transactionId: t.id, method: metodo } });
      return res.json({ contract: formatContract(db, getContract(req), { detail: true }) });
    }),
  );

  /** Convênio: lança no Financeiro a cobrança do mês (o que foi atendido, até o teto). */
  router.post(
    "/contracts/:id/bill",
    handle((req, res) => {
      const c = getContract(req);
      if (c.kind !== "convenio") throw fail(400, "Só contrato de convênio tem cobrança do mês.", "NOT_CONVENIO");
      if (c.status !== "ativo" && c.status !== "encerrado") throw fail(409, "Ative o contrato antes de cobrar.", "CONTRACT_NOT_ACTIVE");
      const month = validMonth(req.body?.month);
      if (!month) throw fail(400, "Escolha o mês.", "INVALID_MONTH");
      const p = production(db, c, month);
      if (p.charge) throw fail(409, "A cobrança deste mês já foi lançada.", "ALREADY_BILLED");
      if (p.billableCents <= 0) throw fail(400, "Nenhum atendimento concluído neste mês para cobrar.", "NOTHING_TO_BILL");
      const due = `${addMonths(`${month}-01`, 1).slice(0, 7)}-${String(c.billing_day).padStart(2, "0")}`;
      const id = makeId("tx");
      db.prepare(`
        INSERT INTO transactions (id, clinic_id, contract_id, type, category, description, amount_cents, method, status, due_date, created_at)
        VALUES (?, ?, ?, 'income', 'convenio', ?, ?, 'transferencia', 'pending', ?, ?)
      `).run(id, req.clinic.id, c.id, `${c.client_name} · produção de ${monthLabel(month)} (${p.completed} atend.)`, p.billableCents, due, new Date().toISOString());
      audit(db, req, "contract.billed", { meta: { contractId: c.id, month, amountCents: p.billableCents } });
      return res.status(201).json({ contract: formatContract(db, c, { month, detail: true }), transactionId: id, amountCents: p.billableCents, dueDate: due, label: brl(p.billableCents) });
    }),
  );

  /** Quem paga o atendimento: particular (null) ou um convênio ativo. */
  router.put(
    "/appointments/:id/payer",
    handle((req, res) => {
      const a = db.prepare("SELECT id, service_id, starts_at FROM appointments WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
      if (!a) throw fail(404, "Atendimento não encontrado.", "NOT_FOUND");
      const cid = req.body?.contractId ? clip(req.body.contractId, 80) : null;
      let name = "Particular";
      if (cid) {
        const c = db.prepare("SELECT id, client_name, status, starts_on, ends_on FROM contracts WHERE id = ? AND clinic_id = ? AND kind = 'convenio'").get(cid, req.clinic.id);
        if (!c || c.status !== "ativo") throw fail(400, "Escolha um convênio ativo.", "INVALID_PAYER");
        const day = a.starts_at.slice(0, 10);
        if (day < c.starts_on || (c.ends_on && day > c.ends_on)) throw fail(400, "O atendimento está fora da vigência desse convênio.", "OUT_OF_TERM");
        name = c.client_name;
      }
      db.prepare("UPDATE appointments SET contract_id = ?, updated_at = ? WHERE id = ?").run(cid, new Date().toISOString(), a.id);
      return res.json({ appointmentId: a.id, contractId: cid, payerName: name });
    }),
  );

  return router;
}
