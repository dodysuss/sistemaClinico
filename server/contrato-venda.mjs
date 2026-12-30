/**
 * Contrato que nasce da venda (plano, pacote, serviço no caixa ou orçamento aprovado).
 *
 * O contrato só descreve a venda: não cria parcela. O que foi pago e o que falta são lidos dos lançamentos dela, então
 * receber, parcelar ou desfazer continua no lugar de sempre. Desfez a venda ou cancelou o plano, o contrato cai junto.
 */
import { clausulasPadrao } from "./contrato-texto.mjs";
import { makeId, safeJsonParse } from "./db.mjs";
import { fimDoContrato, nextNumber } from "./routes-gestao.mjs";
import { agoraIso, falha } from "./rotas-util.mjs";
import { toSaoPauloIso } from "./routes-public.mjs";
import { audit } from "./security.mjs";

const diaDe = (iso) => toSaoPauloIso(iso).slice(0, 10);

/** Divide o total pelo peso de cada item, sem perder centavo. */
function dividir(total, pesos) {
  const soma = pesos.reduce((n, p) => n + p, 0);
  const ps = soma ? pesos : pesos.map(() => 1);
  const base = soma || pesos.length || 1;
  const v = ps.map((p) => Math.floor((total * p) / base));
  if (v.length) v[ps.findIndex((p) => p > 0)] += total - v.reduce((n, x) => n + x, 0);
  return v;
}
const itemDe = (serviceId, name, qty, totalCents) => ({ serviceId: serviceId || null, name, qty, unitCents: Math.round(totalCents / qty), totalCents });

function daVenda(db, clinicId, id) {
  const v = db.prepare("SELECT * FROM sales WHERE id = ? AND clinic_id = ?").get(id, clinicId);
  if (!v) throw falha(404, "Venda não encontrada.", "NOT_FOUND");
  if (v.undone_at) throw falha(409, "Esta venda foi desfeita.", "SALE_UNDONE");
  if (!v.patient_id) throw falha(400, "Esta venda não tem paciente.", "PATIENT_REQUIRED");
  const planos = db.prepare("SELECT * FROM patient_plans WHERE sale_id = ? AND cancelled_at IS NULL").all(v.id);
  const itens = db.prepare("SELECT i.*, a.service_id AS apt_service FROM sale_items i LEFT JOIN appointments a ON a.id = i.ref_id AND i.kind = 'atendimento' WHERE i.sale_id = ? ORDER BY i.rowid").all(v.id);
  const items = itens.map((i) => {
    const plano = planos.find((p) => p.sale_item_id === i.id);
    const inclui = plano ? ` (${safeJsonParse(plano.items_json, []).map((x) => `${x.sessions}x ${x.name}`).join(", ")})` : "";
    const item = itemDe(i.kind === "servico" ? i.ref_id : i.apt_service, `${i.name}${inclui}`, i.qty, i.net_cents);
    if (plano?.expires_on) item.validDays = Math.round((Date.parse(plano.expires_on) - Date.parse(plano.starts_on)) / 86_400_000);
    return item;
  });
  const nomes = itens.map((i) => i.name);
  return { coluna: "sale_id", patientId: v.patient_id, em: v.created_at, total: v.total_cents, items, ate: null, title: nomes.length > 2 ? `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2}` : nomes.join(" e ") };
}

function doPlano(db, clinicId, id) {
  const v = db.prepare("SELECT * FROM patient_plans WHERE id = ? AND clinic_id = ?").get(id, clinicId);
  if (!v) throw falha(404, "Plano do paciente não encontrado.", "NOT_FOUND");
  if (v.cancelled_at) throw falha(409, "Este plano foi cancelado.", "PLAN_CANCELLED");
  // Plano que saiu de um orçamento: o contrato é o da venda.
  if (v.sale_id) return null;
  const its = safeJsonParse(v.items_json, []);
  const preco = db.prepare("SELECT price_cents FROM services WHERE id = ? AND clinic_id = ?");
  const nets = dividir(v.final_cents, its.map((i) => (preco.get(i.serviceId, clinicId)?.price_cents || 0) * i.sessions));
  return { coluna: "patient_plan_id", patientId: v.patient_id, em: v.created_at, total: v.final_cents, items: its.map((i, n) => itemDe(i.serviceId, i.name, i.sessions, nets[n])), ate: v.expires_on, title: v.name };
}

/** Cria o contrato da venda ou devolve o que já existe. `saleId` ou `patientPlanId`. */
export function contratoDaVenda(db, req, { saleId, patientPlanId, proposalId = null, clausulas = null }) {
  const clinicId = req.clinic.id;
  let id = saleId || patientPlanId;
  let d = saleId ? daVenda(db, clinicId, id) : doPlano(db, clinicId, id);
  if (!d) {
    id = db.prepare("SELECT sale_id FROM patient_plans WHERE id = ?").get(patientPlanId).sale_id;
    d = daVenda(db, clinicId, id);
  }
  const ja = db.prepare(`SELECT id FROM contracts WHERE clinic_id = ? AND ${d.coluna} = ? AND status != 'cancelado'`).get(clinicId, id);
  if (ja) return ja.id;
  const agora = agoraIso();
  // Contrato feito à mão para o mesmo orçamento: continua sendo ele, agora ligado à venda.
  const doOrcamento = proposalId && db.prepare("SELECT id FROM contracts WHERE clinic_id = ? AND proposal_id = ? AND status IN ('rascunho', 'ativo') ORDER BY created_at DESC").get(clinicId, proposalId);
  if (doOrcamento) {
    db.prepare("UPDATE contracts SET sale_id = ?, status = 'ativo', activated_at = COALESCE(activated_at, ?), updated_at = ? WHERE id = ?").run(id, agora, agora, doOrcamento.id);
    return doOrcamento.id;
  }
  const doServico = db.prepare("SELECT valid_days FROM services WHERE id = ? AND clinic_id = ?");
  for (const i of d.items) {
    const dias = i.validDays || (i.serviceId && doServico.get(i.serviceId, clinicId)?.valid_days);
    if (dias) i.validDays = dias;
    else delete i.validDays;
  }
  const txs = db.prepare(`SELECT due_date, paid_at, method, status, installments FROM transactions WHERE clinic_id = ? AND ${d.coluna} = ? AND type = 'income' AND status != 'cancelled' ORDER BY due_date`).all(clinicId, id);
  const contrato = makeId("ct");
  const dia = diaDe(d.em);
  db.prepare(`
    INSERT INTO contracts (id, clinic_id, number, kind, title, patient_id, items_json, total_cents, installments, first_due_date, method, starts_on, ends_on, status, activated_at, created_at, updated_at, clausulas_json, ${d.coluna})
    VALUES (?, ?, ?, 'paciente', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativo', ?, ?, ?, ?, ?)
  `).run(contrato, clinicId, nextNumber(db, clinicId), (d.title || "Prestação de serviços").slice(0, 180), d.patientId, JSON.stringify(d.items), d.total, Math.max(1, new Set(txs.map((t) => t.due_date)).size), txs[0]?.due_date || dia, txs[0]?.method || "pix", dia, d.ate || fimDoContrato(dia, d.items), agora, agora, agora, JSON.stringify(clausulas || clausulasPadrao(req.clinic, "paciente")), id);
  audit(db, req, "contract.created", { meta: { contractId: contrato, kind: "paciente", origem: d.coluna } });
  return contrato;
}

/** A venda foi desfeita ou o plano, cancelado. */
export function cancelarContratoDaVenda(db, clinicId, { saleId, patientPlanId }) {
  const agora = agoraIso();
  const [coluna, id] = saleId ? ["sale_id", saleId] : ["patient_plan_id", patientPlanId];
  // O que existia antes da venda volta a ser o contrato do orçamento.
  db.prepare(`UPDATE contracts SET ${coluna} = NULL, updated_at = ? WHERE clinic_id = ? AND ${coluna} = ? AND proposal_id IS NOT NULL`).run(agora, clinicId, id);
  db.prepare(`UPDATE contracts SET status = 'cancelado', updated_at = ? WHERE clinic_id = ? AND ${coluna} = ? AND status != 'cancelado'`).run(agora, clinicId, id);
}

/** Vendas e planos do paciente que ainda não têm contrato (as de antes e as só de produto ou atendimento). */
export function vendasSemContrato(db, clinicId, patientId) {
  const sem = (coluna) => `NOT EXISTS (SELECT 1 FROM contracts c WHERE c.${coluna} = v.id AND c.status != 'cancelado')`;
  const vendas = db.prepare(`SELECT v.id, v.created_at, v.total_cents, (SELECT group_concat(i.name, ', ') FROM sale_items i WHERE i.sale_id = v.id) AS nome FROM sales v WHERE v.clinic_id = ? AND v.patient_id = ? AND v.undone_at IS NULL AND ${sem("sale_id")}`).all(clinicId, patientId).map((v) => ({ saleId: v.id, nome: v.nome || "Venda", em: v.created_at, totalCents: v.total_cents }));
  const planos = db.prepare(`SELECT v.* FROM patient_plans v WHERE v.clinic_id = ? AND v.patient_id = ? AND v.cancelled_at IS NULL AND v.sale_id IS NULL AND ${sem("patient_plan_id")}`).all(clinicId, patientId).map((v) => ({ patientPlanId: v.id, nome: v.name, em: v.created_at, totalCents: v.final_cents }));
  return [...vendas, ...planos].sort((a, b) => b.em.localeCompare(a.em)).map((v) => ({ ...v, dia: diaDe(v.em) }));
}
