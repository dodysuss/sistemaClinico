/**
 * Repasse da equipe: comissão sobre o que foi recebido, com desconto opcional da taxa da maquininha e do custo do
 * atendimento, e o pagamento registrado.
 *
 * Pagar um repasse grava cada recebimento com os números daquele dia. Mudar comissão, custo ou taxa depois vale só
 * para o que ainda não foi pago, e nenhum recebimento entra em dois repasses.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { contaDe, FORMAS } from "./contas.mjs";
import { ensureColumn, makeId } from "./db.mjs";
import { agoraIso, autorDe, comErro, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit } from "./security.mjs";

const CUSTOS = new Set(["nao", "cadastro", "estoque"]);

export function ensureRepassesSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS payout_settings (
      clinic_id TEXT PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      deduct_fee INTEGER NOT NULL DEFAULT 0,
      cost_mode TEXT NOT NULL DEFAULT 'nao'
    );
    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      professional_id TEXT DEFAULT NULL REFERENCES professionals(id) ON DELETE SET NULL,
      professional_name TEXT NOT NULL,
      date_from TEXT NOT NULL,
      date_to TEXT NOT NULL,
      gross_cents INTEGER NOT NULL,
      fee_cents INTEGER NOT NULL,
      cost_cents INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      transaction_id TEXT DEFAULT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payouts ON payouts(clinic_id, created_at);
    CREATE TABLE IF NOT EXISTS payout_items (
      transaction_id TEXT PRIMARY KEY,
      payout_id TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      gross_cents INTEGER NOT NULL,
      fee_cents INTEGER NOT NULL,
      cost_cents INTEGER NOT NULL,
      pct REAL NOT NULL,
      amount_cents INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payout_items ON payout_items(payout_id);
  `);
  ensureColumn(db, "payout_settings", "product_pct", "REAL NOT NULL DEFAULT 0");
}

export function configDoRepasse(db, clinicId) {
  const c = db.prepare("SELECT * FROM payout_settings WHERE clinic_id = ?").get(clinicId);
  return { descontaTaxa: Boolean(c?.deduct_fee), custo: c?.cost_mode || "nao", produtoPct: c?.product_pct || 0 };
}

/**
 * Quanto cada atendimento gastou do estoque (materiais do serviço e injetáveis do mapa), pelo preço de compra do lote.
 * Lote sem preço usa o custo informado no serviço; sem preço nenhum, o atendimento fica fora da lista.
 */
export function custoDeEstoque(db, clinicId) {
  return new Map(
    db
      .prepare(`
        SELECT COALESCE(m.appointment_id, im.appointment_id) AS apt,
               SUM(CASE WHEN l.cost_cents > 0 AND l.received_milli > 0 THEN -m.qty_milli * 1.0 * l.cost_cents / l.received_milli ELSE -m.qty_milli * COALESCE(sm.cost_unit_cents, 0) / 1000.0 END) AS v
        FROM stock_moves m JOIN stock_lots l ON l.id = m.lot_id LEFT JOIN injectable_maps im ON im.id = m.map_id
        LEFT JOIN appointments a ON a.id = COALESCE(m.appointment_id, im.appointment_id)
        LEFT JOIN service_materials sm ON sm.service_id = a.service_id AND sm.product_id = m.product_id
        WHERE m.clinic_id = ? AND m.undone_at IS NULL AND m.qty_milli < 0 AND COALESCE(m.appointment_id, im.appointment_id) IS NOT NULL
        GROUP BY 1 HAVING v > 0
      `)
      .all(clinicId)
      .map((r) => [r.apt, Math.round(r.v)]),
  );
}

/**
 * Comissão de cada recebimento pago que tem profissional. O custo do atendimento é descontado uma vez só, dos
 * primeiros pagamentos dele; falta e cancelamento não têm custo. Serviço com comissão própria vale mais que o
 * padrão do profissional.
 */
export function comissoes(db, clinicId) {
  const cfg = configDoRepasse(db, clinicId);
  const pagos = new Map(db.prepare("SELECT i.* FROM payout_items i JOIN payouts p ON p.id = i.payout_id WHERE p.clinic_id = ?").all(clinicId).map((i) => [i.transaction_id, i]));
  const doEstoque = cfg.custo === "estoque" ? custoDeEstoque(db, clinicId) : null;
  const linhas = db
    .prepare(`
      SELECT t.id, t.amount_cents, t.fee_cents, t.professional_id, t.appointment_id, t.description, date(t.paid_at, '-3 hours') AS dia,
             a.status AS apt_status, COALESCE(sv.name, si.name) AS servico, sv.cost_cents AS custo, si.id AS item_id, si.kind AS item_kind, si.qty AS item_qty, sv.commission_pct AS pct_servico, pr.commission_pct AS pct_prof, p.name AS paciente
      FROM transactions t
      JOIN professionals pr ON pr.id = t.professional_id
      LEFT JOIN appointments a ON a.id = t.appointment_id
      LEFT JOIN sale_items si ON si.id = t.sale_item_id
      LEFT JOIN services sv ON sv.id = COALESCE(a.service_id, CASE WHEN si.kind = 'servico' THEN si.ref_id END)
      LEFT JOIN patients p ON p.id = t.patient_id
      WHERE t.clinic_id = ? AND t.type = 'income' AND t.status = 'paid' AND t.paid_at IS NOT NULL
      ORDER BY julianday(t.paid_at), t.id
    `)
    .all(clinicId);
  // O que os repasses pagos já descontaram sai antes, mesmo que um pagamento anterior ainda esteja em aberto.
  const usado = new Map();
  // Serviço vendido sem horário marcado também tem custo, contado pelo item da venda.
  const custeado = (t) => t.appointment_id || (t.item_kind === "servico" ? t.item_id : null);
  for (const t of linhas) if (custeado(t) && pagos.has(t.id)) usado.set(custeado(t), (usado.get(custeado(t)) || 0) + pagos.get(t.id).cost_cents);
  return linhas.map((t) => {
    const base = { id: t.id, professionalId: t.professional_id, dia: t.dia, texto: [t.paciente, t.servico].filter(Boolean).join(" · ") || t.description, bruto: t.amount_cents, varia: t.pct_servico !== null || ["produto", "kit"].includes(t.item_kind) };
    const pg = pagos.get(t.id);
    if (pg) return { ...base, bruto: pg.gross_cents, taxa: pg.fee_cents, custo: pg.cost_cents, pct: pg.pct, repasse: pg.amount_cents, repasseId: pg.payout_id };
    const taxa = cfg.descontaTaxa ? t.fee_cents : 0;
    let custo = 0;
    const chave = custeado(t);
    if (chave && !["no_show", "cancelled"].includes(t.apt_status)) {
      const total = doEstoque ? doEstoque.get(chave) || 0 : cfg.custo === "cadastro" ? (t.custo || 0) * (t.appointment_id ? 1 : t.item_qty) : 0;
      custo = Math.min(Math.max(0, total - (usado.get(chave) || 0)), t.amount_cents - taxa);
      usado.set(chave, (usado.get(chave) || 0) + custo);
    }
    // Produto vendido tem a comissão de produto, não a de atendimento.
    const pct = Number(["produto", "kit"].includes(t.item_kind) ? cfg.produtoPct : t.pct_servico ?? t.pct_prof ?? 0);
    return { ...base, taxa, custo, pct, repasse: Math.round(((t.amount_cents - taxa - custo) * pct) / 100), repasseId: null };
  });
}

/** Recusa mexer num lançamento que já faz parte de um repasse pago (ou que é o próprio pagamento dele). */
export function travaRepasse(db, transactionId) {
  if (db.prepare("SELECT 1 FROM payouts WHERE transaction_id = ?").get(transactionId)) throw falha(409, "Este é o pagamento de um repasse. Para tirar, desfaça em Financeiro > Repasse.", "PAYOUT_LOCKED");
  if (db.prepare("SELECT 1 FROM payout_items WHERE transaction_id = ?").get(transactionId)) throw falha(409, "Este recebimento já entrou em um repasse pago. Desfaça o repasse antes.", "PAYOUT_LOCKED");
}

const somar = (itens) => itens.reduce((s, i) => ({ bruto: s.bruto + i.bruto, taxa: s.taxa + i.taxa, custo: s.custo + i.custo, repasse: s.repasse + i.repasse }), { bruto: 0, taxa: 0, custo: 0, repasse: 0 });

export function createRepassesRouter(db) {
  ensureRepassesSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rotaBase = comErro("repasses");
  const rota = (fn) =>
    rotaBase((req, res) => {
      if (!hasAccess(req)) throw falha(403, "O repasse é da gestão.", "ROLE_FORBIDDEN");
      return fn(req, res);
    });
  const periodo = (o) => {
    if (!ehData(o?.de) || !ehData(o?.ate) || o.de > o.ate) throw falha(400, "Confira o período.", "INVALID_RANGE");
    return [o.de, o.ate];
  };

  const estado = (req, de, ate) => {
    const cid = req.clinic.id;
    const abertos = comissoes(db, cid).filter((i) => !i.repasseId && i.dia <= ate);
    const porProf = new Map();
    for (const i of abertos) porProf.set(i.professionalId, [...(porProf.get(i.professionalId) || []), i]);
    return {
      de,
      ate,
      config: configDoRepasse(db, cid),
      profissionais: db
        .prepare("SELECT id, name, role, commission_pct, active FROM professionals WHERE clinic_id = ? ORDER BY active DESC, name")
        .all(cid)
        .map((p) => {
          const todos = porProf.get(p.id) || [];
          const itens = todos.filter((i) => i.dia >= de);
          const antes = todos.filter((i) => i.dia < de);
          return { id: p.id, name: p.name, role: p.role, pct: p.commission_pct || 0, active: Boolean(p.active), ...somar(itens), itens: itens.reverse(), antes: { n: antes.length, cents: somar(antes).repasse, desde: antes[0]?.dia || null } };
        })
        .filter((p) => p.active || p.itens.length || p.antes.n),
      pagos: db
        .prepare(`
          SELECT p.*, t.method, a.name AS conta, (SELECT COUNT(*) FROM payout_items i WHERE i.payout_id = p.id) AS n
          FROM payouts p LEFT JOIN transactions t ON t.id = p.transaction_id LEFT JOIN finance_accounts a ON a.id = t.account_id
          WHERE p.clinic_id = ? ORDER BY p.created_at DESC LIMIT 60
        `)
        .all(cid)
        .map(formatar),
    };
  };
  const formatar = (p) => ({ id: p.id, professionalId: p.professional_id, name: p.professional_name, de: p.date_from, ate: p.date_to, bruto: p.gross_cents, taxa: p.fee_cents, custo: p.cost_cents, repasse: p.amount_cents, n: p.n, method: p.method || null, conta: p.conta || "", lancado: Boolean(p.transaction_id), por: p.created_by, em: p.created_at });

  router.get("/finance/repasses", rota((req, res) => res.json(estado(req, ...periodo(req.query)))));

  router.put("/finance/repasses/config", rota((req, res) => {
    const custo = String(req.body?.custo || "nao");
    if (!CUSTOS.has(custo)) throw falha(400, "Escolha como descontar o custo.", "INVALID_COST_MODE");
    const produtoPct = Number(req.body?.produtoPct ?? configDoRepasse(db, req.clinic.id).produtoPct);
    if (!(produtoPct >= 0 && produtoPct <= 100)) throw falha(400, "A comissão de produto vai de 0 a 100%.", "INVALID_COMMISSION");
    db.prepare("INSERT INTO payout_settings (clinic_id, deduct_fee, cost_mode, product_pct) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET deduct_fee = excluded.deduct_fee, cost_mode = excluded.cost_mode, product_pct = excluded.product_pct").run(req.clinic.id, req.body?.descontaTaxa ? 1 : 0, custo, produtoPct);
    audit(db, req, "repasse.config", { meta: { descontaTaxa: Boolean(req.body?.descontaTaxa), custo } });
    res.json(configDoRepasse(db, req.clinic.id));
  }));

  /** Fecha o repasse do período. `lancar: false` só marca como já pago (acerto feito fora do Pulso). */
  router.post("/finance/repasses", rota((req, res) => {
    const b = req.body || {};
    const [de, ate] = periodo(b);
    const prof = db.prepare("SELECT id, name FROM professionals WHERE id = ? AND clinic_id = ?").get(String(b.professionalId || ""), req.clinic.id);
    if (!prof) throw falha(404, "Profissional não encontrado.", "NOT_FOUND");
    const lancar = b.lancar !== false;
    if (lancar && !FORMAS.includes(b.method)) throw falha(400, "Escolha como o repasse foi pago.", "INVALID_METHOD");
    const conta = lancar ? contaDe(db, req.clinic.id, b.accountId) : null;
    const id = makeId("rep");
    const ts = agoraIso();
    const br = (d) => d.split("-").reverse().join("/");
    transacao(db, () => {
      const itens = comissoes(db, req.clinic.id).filter((i) => !i.repasseId && i.professionalId === prof.id && i.dia >= de && i.dia <= ate);
      if (!itens.length) throw falha(409, "Não há recebimento em aberto neste período.", "NOTHING_TO_PAY");
      const s = somar(itens);
      // O valor conferido na tela é o que se paga: se entrou recebimento nesse meio tempo, mostra de novo.
      if (Number(b.totalCents) !== s.repasse) throw falha(409, "O valor mudou desde que a tela foi aberta. Confira de novo.", "AMOUNT_CHANGED");
      let tx = null;
      if (lancar && s.repasse > 0) {
        tx = makeId("tx");
        db.prepare("INSERT INTO transactions (id, clinic_id, type, category, description, amount_cents, method, status, account_id, due_date, paid_at, created_at) VALUES (?, ?, 'expense', 'repasse', ?, ?, ?, 'paid', ?, ?, ?, ?)")
          .run(tx, req.clinic.id, limpo(`Repasse · ${prof.name} · ${br(de)} a ${br(ate)}`, 200), s.repasse, b.method, conta?.id || null, getSaoPauloTodayDateStr(), ts, ts);
      }
      db.prepare("INSERT INTO payouts (id, clinic_id, professional_id, professional_name, date_from, date_to, gross_cents, fee_cents, cost_cents, amount_cents, transaction_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, req.clinic.id, prof.id, prof.name, de, ate, s.bruto, s.taxa, s.custo, s.repasse, tx, autorDe(req), ts);
      const ins = db.prepare("INSERT INTO payout_items (transaction_id, payout_id, day, label, gross_cents, fee_cents, cost_cents, pct, amount_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const i of itens) ins.run(i.id, id, i.dia, i.texto.slice(0, 200), i.bruto, i.taxa, i.custo, i.pct, i.repasse);
    });
    audit(db, req, "repasse.pagar", { meta: { repasseId: id, professionalId: prof.id, amountCents: Number(b.totalCents), lancado: lancar } });
    res.status(201).json({ ...estado(req, de, ate), repasseId: id });
  }));

  const repasse = (req) => {
    const p = db.prepare("SELECT p.*, t.method, a.name AS conta FROM payouts p LEFT JOIN transactions t ON t.id = p.transaction_id LEFT JOIN finance_accounts a ON a.id = t.account_id WHERE p.id = ? AND p.clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!p) throw falha(404, "Repasse não encontrado.", "NOT_FOUND");
    return p;
  };

  router.get("/finance/repasses/:id", rota((req, res) => {
    const p = repasse(req);
    const itens = db.prepare("SELECT * FROM payout_items WHERE payout_id = ? ORDER BY day, label").all(p.id).map((i) => ({ id: i.transaction_id, dia: i.day, texto: i.label, bruto: i.gross_cents, taxa: i.fee_cents, custo: i.cost_cents, pct: i.pct, repasse: i.amount_cents }));
    res.json({ ...formatar({ ...p, n: itens.length }), itens });
  }));

  router.post("/finance/repasses/:id/desfazer", rota((req, res) => {
    const p = repasse(req);
    transacao(db, () => {
      if (p.transaction_id) db.prepare("UPDATE transactions SET status = 'cancelled' WHERE id = ? AND clinic_id = ?").run(p.transaction_id, req.clinic.id);
      db.prepare("DELETE FROM payouts WHERE id = ?").run(p.id);
    });
    audit(db, req, "repasse.desfazer", { meta: { repasseId: p.id, amountCents: p.amount_cents } });
    res.json({ ok: true });
  }));

  return router;
}
