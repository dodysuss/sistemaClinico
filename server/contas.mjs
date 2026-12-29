/**
 * Contas da clínica (banco, carteira digital, maquininha, dinheiro): saldo, extrato, transferência e taxa por forma
 * de pagamento.
 *
 * Quem recebe não escolhe conta: cada forma de pagamento aponta para uma conta, com a taxa e em quantos dias o
 * dinheiro cai. Um gatilho do banco grava isso no lançamento quando ele vira pago, venha de onde vier (recepção,
 * caixa, plano, contrato, link). O que já estava pago não muda quando a regra muda.
 * O saldo é: o que tinha ao cadastrar + o que entrou (menos a taxa) − o que saiu, contando só o que já caiu.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { agoraIso, autorDe, centavos, comErro, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit, isDemoEnabled } from "./security.mjs";

const TIPOS = new Set(["banco", "digital", "maquininha", "dinheiro"]);
export const FORMAS = ["dinheiro", "cartao_debito", "cartao_credito", "pix", "transferencia"];
export const MAX_PARCELAS = 12;
const VIVOS = `t.clinic_id = @c AND t.status = 'paid' AND t.paid_at IS NOT NULL`;
/** Dia em que o dinheiro cai: o previsto pela forma ou o próprio dia do pagamento, em São Paulo. */
const DIA = `COALESCE(t.settle_on, date(t.paid_at, '-3 hours'))`;
const LIQUIDO = `CASE WHEN t.type = 'income' THEN t.amount_cents - t.fee_cents ELSE -t.amount_cents END`;

export function ensureContasSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS finance_accounts (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'banco',
      opening_cents INTEGER NOT NULL DEFAULT 0,
      since TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fin_accounts ON finance_accounts(clinic_id);
    CREATE TABLE IF NOT EXISTS finance_methods (
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      method TEXT NOT NULL,
      account_id TEXT DEFAULT NULL REFERENCES finance_accounts(id) ON DELETE SET NULL,
      fee_pct REAL NOT NULL DEFAULT 0,
      days INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (clinic_id, method)
    );
    CREATE TABLE IF NOT EXISTS finance_moves (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      from_id TEXT DEFAULT NULL REFERENCES finance_accounts(id) ON DELETE CASCADE,
      to_id TEXT DEFAULT NULL REFERENCES finance_accounts(id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT DEFAULT NULL,
      undone_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_fin_moves ON finance_moves(clinic_id);
  `);
  ensureColumn(db, "transactions", "account_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "fee_cents", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "transactions", "settle_on", "TEXT DEFAULT NULL");
  // Cartão parcelado: em quantas vezes o paciente pagou e em quantas partes o dinheiro cai na conta.
  ensureColumn(db, "transactions", "installments", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "transactions", "settle_parts", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "finance_methods", "fees_json", "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, "finance_methods", "monthly", "INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id) WHERE account_id IS NOT NULL");
  // Só receita paga taxa e demora para cair; despesa sai na hora.
  const regra = (campo) => `(SELECT ${campo} FROM finance_methods WHERE clinic_id = NEW.clinic_id AND method = NEW.method)`;
  const taxa = regra(`CASE WHEN NEW.installments > 1 THEN COALESCE(json_extract(fees_json, '$."' || NEW.installments || '"'), fee_pct) ELSE fee_pct END`);
  const aplicar = (conta) => `
    UPDATE transactions SET
      account_id = ${conta},
      fee_cents = CASE WHEN NEW.type = 'income' THEN COALESCE(CAST(ROUND(NEW.amount_cents * ${taxa} / 100.0) AS INTEGER), 0) ELSE 0 END,
      settle_on = CASE WHEN NEW.type = 'income' AND ${regra("days")} > 0 THEN date(NEW.paid_at, '-3 hours', '+' || ${regra("days")} || ' days') END,
      settle_parts = CASE WHEN NEW.type = 'income' AND NEW.installments > 1 AND ${regra("monthly")} = 1 THEN NEW.installments ELSE 1 END
    WHERE id = NEW.id;`;
  db.exec(`
    DROP TRIGGER IF EXISTS trg_tx_conta_nova;
    DROP TRIGGER IF EXISTS trg_tx_conta_paga;
    DROP TRIGGER IF EXISTS trg_tx_conta_muda;
    DROP TRIGGER IF EXISTS trg_tx_conta_sai;
    CREATE TRIGGER trg_tx_conta_nova AFTER INSERT ON transactions WHEN NEW.status = 'paid'
    BEGIN ${aplicar(`COALESCE(NEW.account_id, ${regra("account_id")})`)} END;
    CREATE TRIGGER trg_tx_conta_paga AFTER UPDATE OF status ON transactions WHEN NEW.status = 'paid' AND OLD.status != 'paid'
    BEGIN ${aplicar(`COALESCE(NEW.account_id, ${regra("account_id")})`)} END;
    CREATE TRIGGER trg_tx_conta_muda AFTER UPDATE OF method, amount_cents ON transactions
      WHEN NEW.status = 'paid' AND OLD.status = 'paid' AND (NEW.method != OLD.method OR NEW.amount_cents != OLD.amount_cents)
    BEGIN ${aplicar(`CASE WHEN NEW.method = OLD.method THEN NEW.account_id ELSE ${regra("account_id")} END`)} END;
    CREATE TRIGGER trg_tx_conta_sai AFTER UPDATE OF status ON transactions WHEN NEW.status != 'paid' AND OLD.status = 'paid'
    BEGIN UPDATE transactions SET account_id = NULL, fee_cents = 0, settle_on = NULL, settle_parts = 1 WHERE id = NEW.id; END;
  `);
}

/** Conta ativa da clínica; vazio devolve null (vale a regra da forma de pagamento). */
export function contaDe(db, clinicId, id) {
  if (!id) return null;
  const c = db.prepare("SELECT * FROM finance_accounts WHERE id = ? AND clinic_id = ? AND active = 1").get(String(id), clinicId);
  if (!c) throw falha(400, "Escolha uma conta ativa desta clínica.", "INVALID_ACCOUNT");
  return c;
}

/** Parcelado que a maquininha paga mês a mês: quanto já caiu até @hoje (uma parcela a cada 30 dias). */
const CAIU = `CASE WHEN ${DIA} > @hoje THEN 0 WHEN t.settle_parts <= 1 THEN (${LIQUIDO})
  ELSE (${LIQUIDO}) * MIN(t.settle_parts, CAST((julianday(@hoje) - julianday(${DIA})) / 30 AS INTEGER) + 1) / t.settle_parts END`;

/** Saldo de uma conta: `saldo` já caiu, `aCair` ainda vem. */
function saldoDe(db, conta, hoje = getSaoPauloTodayDateStr()) {
  const t = db
    .prepare(`
      SELECT COALESCE(SUM(${CAIU}), 0) AS caiu, COALESCE(SUM(${LIQUIDO}), 0) - COALESCE(SUM(${CAIU}), 0) AS vem
      FROM transactions t WHERE ${VIVOS} AND t.account_id = @id AND julianday(t.paid_at) >= julianday(@desde)
    `)
    .get({ c: conta.clinic_id, id: conta.id, desde: conta.since, hoje });
  const m = db.prepare("SELECT COALESCE(SUM(CASE WHEN to_id = @id THEN amount_cents ELSE -amount_cents END), 0) AS v FROM finance_moves WHERE undone_at IS NULL AND (to_id = @id OR from_id = @id)").get({ id: conta.id });
  return { saldo: conta.opening_cents + t.caiu + m.v, aCair: t.vem };
}

function semearExemplo(db) {
  const C = "cli_helena";
  if (!isDemoEnabled() || !db.prepare("SELECT 1 FROM clinics WHERE id = ?").get(C) || db.prepare("SELECT 1 FROM finance_accounts WHERE clinic_id = ?").get(C)) return;
  const ts = agoraIso();
  transacao(db, () => {
    const ids = {};
    for (const [k, nome, abre] of [["banco", "Banco (exemplo)", 1850000], ["dinheiro", "Dinheiro no cofre (exemplo)", 60000]]) {
      ids[k] = makeId("cta");
      db.prepare("INSERT INTO finance_accounts (id, clinic_id, name, kind, opening_cents, since, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(ids[k], C, nome, k, abre, ts, ts);
    }
    for (const [f, conta, taxa, dias] of [["dinheiro", "dinheiro", 0, 0], ["cartao_debito", "banco", 1.5, 1], ["cartao_credito", "banco", 3.5, 30], ["pix", "banco", 0, 0], ["transferencia", "banco", 0, 0]])
      db.prepare("INSERT INTO finance_methods (clinic_id, method, account_id, fee_pct, days) VALUES (?, ?, ?, ?, ?)").run(C, f, ids[conta], taxa, dias);
    // O histórico de exemplo já existia: ganha a conta da sua forma de pagamento.
    db.prepare("UPDATE transactions SET account_id = (SELECT account_id FROM finance_methods m WHERE m.clinic_id = transactions.clinic_id AND m.method = transactions.method) WHERE clinic_id = ? AND status = 'paid'").run(C);
  });
}

export function createContasRouter(db) {
  ensureContasSchema(db);
  semearExemplo(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rotaBase = comErro("contas");
  // Saldo e extrato são da gestão: a recepção vê só o caixa dela.
  const rota = (fn) =>
    rotaBase((req, res) => {
      if (!hasAccess(req)) throw falha(403, "As contas são da gestão.", "ROLE_FORBIDDEN");
      return fn(req, res);
    });

  const estado = (req) => {
    const cid = req.clinic.id;
    const linhas = db.prepare("SELECT * FROM finance_accounts WHERE clinic_id = ? ORDER BY active DESC, created_at").all(cid);
    const regras = new Map(db.prepare("SELECT * FROM finance_methods WHERE clinic_id = ?").all(cid).map((r) => [r.method, r]));
    const desde = linhas.reduce((a, c) => (!a || c.since < a ? c.since : a), "");
    const sem = desde
      ? db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(${LIQUIDO}), 0) AS v FROM transactions t WHERE ${VIVOS} AND t.account_id IS NULL AND julianday(t.paid_at) >= julianday(@desde)`).get({ c: cid, desde })
      : { n: 0, v: 0 };
    return {
      contas: linhas.map((c) => {
        const s = saldoDe(db, c);
        return { id: c.id, name: c.name, kind: c.kind, active: Boolean(c.active), desde: c.since, saldoCents: s.saldo, aCairCents: s.aCair };
      }),
      formas: FORMAS.map((method) => ({ method, accountId: regras.get(method)?.account_id || null, feePct: regras.get(method)?.fee_pct || 0, days: regras.get(method)?.days || 0, taxas: safeJsonParse(regras.get(method)?.fees_json, {}), mensal: Boolean(regras.get(method)?.monthly) })),
      semConta: { n: sem.n, cents: sem.v },
    };
  };

  /** Saldo pode ser negativo (cheque especial). */
  const valorComSinal = (v) => {
    const n = centavos(Math.abs(Number(v)));
    if (v === null || v === undefined || v === "" || n === null) throw falha(400, "Digite o saldo da conta (pode ser zero).", "INVALID_AMOUNT");
    return Number(v) < 0 ? -n : n;
  };
  const dados = (req, atual) => {
    const name = limpo(req.body?.name ?? atual?.name, 80);
    const kind = String(req.body?.kind ?? atual?.kind ?? "banco");
    if (!name) throw falha(400, "Dê um nome para a conta.", "MISSING_NAME");
    if (!TIPOS.has(kind)) throw falha(400, "Tipo de conta inválido.", "INVALID_KIND");
    if (db.prepare("SELECT 1 FROM finance_accounts WHERE clinic_id = ? AND name = ? COLLATE NOCASE AND id != ?").get(req.clinic.id, name, atual?.id || "")) throw falha(409, "Já existe uma conta com esse nome.", "ACCOUNT_EXISTS");
    return { name, kind };
  };
  const conta = (req, id) => {
    const c = db.prepare("SELECT * FROM finance_accounts WHERE id = ? AND clinic_id = ?").get(String(id || ""), req.clinic.id);
    if (!c) throw falha(404, "Conta não encontrada.", "NOT_FOUND");
    return c;
  };

  router.get("/finance/contas", rota((req, res) => res.json(estado(req))));

  router.post("/finance/contas", rota((req, res) => {
    const d = dados(req);
    const abre = valorComSinal(req.body?.saldoCents);
    const id = makeId("cta");
    const ts = agoraIso();
    transacao(db, () => {
      const primeira = !db.prepare("SELECT 1 FROM finance_accounts WHERE clinic_id = ?").get(req.clinic.id);
      db.prepare("INSERT INTO finance_accounts (id, clinic_id, name, kind, opening_cents, since, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, req.clinic.id, d.name, d.kind, abre, ts, ts);
      // A primeira conta já recebe tudo; depois a gestão separa por forma de pagamento.
      if (primeira) for (const f of FORMAS) db.prepare("INSERT INTO finance_methods (clinic_id, method, account_id) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET account_id = excluded.account_id").run(req.clinic.id, f, id);
    });
    audit(db, req, "contas.criar", { meta: { contaId: id } });
    res.status(201).json(estado(req));
  }));

  router.put("/finance/contas/:id", rota((req, res) => {
    const c = conta(req, req.params.id);
    const d = dados(req, c);
    const ativa = req.body?.active === undefined ? Boolean(c.active) : Boolean(req.body.active);
    if (!ativa && db.prepare("SELECT 1 FROM finance_methods WHERE account_id = ?").get(c.id)) throw falha(409, "Alguma forma de pagamento ainda cai nesta conta. Troque em Taxas e prazos antes de arquivar.", "ACCOUNT_IN_USE");
    db.prepare("UPDATE finance_accounts SET name = ?, kind = ?, active = ? WHERE id = ?").run(d.name, d.kind, ativa ? 1 : 0, c.id);
    audit(db, req, "contas.editar", { meta: { contaId: c.id, active: ativa } });
    res.json(estado(req));
  }));

  router.put("/finance/formas", rota((req, res) => {
    const lista = Array.isArray(req.body?.formas) ? req.body.formas : [];
    const novas = lista.map((f) => {
      const taxa = Number(f?.feePct ?? 0);
      const dias = Number(f?.days ?? 0);
      if (!FORMAS.includes(f?.method)) throw falha(400, "Forma de pagamento inválida.", "INVALID_METHOD");
      if (!(taxa >= 0 && taxa <= 30)) throw falha(400, "A taxa vai de 0 a 30%.", "INVALID_FEE");
      if (!Number.isInteger(dias) || dias < 0 || dias > 365) throw falha(400, "O prazo vai de 0 a 365 dias.", "INVALID_DAYS");
      // Só o crédito parcela. Vez sem taxa própria usa a taxa à vista.
      const taxas = {};
      if (f.method === "cartao_credito")
        for (const [n, v] of Object.entries(f.taxas && typeof f.taxas === "object" ? f.taxas : {})) {
          if (v === "" || v === null) continue;
          if (!(Number.isInteger(Number(n)) && n >= 2 && n <= MAX_PARCELAS)) throw falha(400, `O parcelado vai de 2 a ${MAX_PARCELAS} vezes.`, "INVALID_INSTALLMENTS");
          if (!(Number(v) >= 0 && Number(v) <= 30)) throw falha(400, "A taxa vai de 0 a 30%.", "INVALID_FEE");
          taxas[Number(n)] = Number(v);
        }
      return { method: f.method, conta: contaDe(db, req.clinic.id, f.accountId)?.id || null, taxa, dias, taxas: JSON.stringify(taxas), mensal: f.method === "cartao_credito" && f.mensal ? 1 : 0 };
    });
    if (!novas.length) throw falha(400, "Envie as formas de pagamento.", "MISSING_METHODS");
    transacao(db, () => {
      for (const f of novas)
        db.prepare("INSERT INTO finance_methods (clinic_id, method, account_id, fee_pct, days, fees_json, monthly) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET account_id = excluded.account_id, fee_pct = excluded.fee_pct, days = excluded.days, fees_json = excluded.fees_json, monthly = excluded.monthly").run(req.clinic.id, f.method, f.conta, f.taxa, f.dias, f.taxas, f.mensal);
    });
    audit(db, req, "contas.formas", { meta: { formas: novas } });
    res.json(estado(req));
  }));

  /** Transferência entre contas: muda o dinheiro de lugar, não é receita nem despesa. */
  router.post("/finance/contas/transferir", rota((req, res) => {
    const de = contaDe(db, req.clinic.id, req.body?.deId);
    const para = contaDe(db, req.clinic.id, req.body?.paraId);
    if (!de || !para || de.id === para.id) throw falha(400, "Escolha duas contas diferentes.", "INVALID_ACCOUNT");
    const valor = centavos(req.body?.amountCents);
    if (!valor) throw falha(400, "Digite um valor maior que zero.", "INVALID_AMOUNT");
    const id = makeId("ctm");
    db.prepare("INSERT INTO finance_moves (id, clinic_id, from_id, to_id, amount_cents, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, req.clinic.id, de.id, para.id, valor, limpo(req.body?.note, 160), autorDe(req), agoraIso());
    audit(db, req, "contas.transferir", { meta: { moveId: id, amountCents: valor } });
    res.status(201).json(estado(req));
  }));

  /** Acerta o saldo pelo extrato do banco: a diferença fica registrada no extrato da conta. */
  router.post("/finance/contas/:id/acertar", rota((req, res) => {
    const c = conta(req, req.params.id);
    const dif = valorComSinal(req.body?.saldoCents) - saldoDe(db, c).saldo;
    if (dif) {
      const id = makeId("ctm");
      db.prepare("INSERT INTO finance_moves (id, clinic_id, from_id, to_id, amount_cents, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, req.clinic.id, dif < 0 ? c.id : null, dif > 0 ? c.id : null, Math.abs(dif), limpo(req.body?.note, 160), autorDe(req), agoraIso());
      audit(db, req, "contas.acertar", { meta: { moveId: id, contaId: c.id, diferencaCents: dif } });
    }
    res.json({ ...estado(req), diferencaCents: dif });
  }));

  router.post("/finance/contas/movimentos/:id/desfazer", rota((req, res) => {
    const r = db.prepare("UPDATE finance_moves SET undone_at = ?, undone_by = ? WHERE id = ? AND clinic_id = ? AND undone_at IS NULL").run(agoraIso(), autorDe(req), req.params.id, req.clinic.id);
    if (!r.changes) throw falha(404, "Movimento não encontrado.", "NOT_FOUND");
    audit(db, req, "contas.desfazer", { meta: { moveId: req.params.id } });
    res.json(estado(req));
  }));

  /** Extrato pelo dia em que o dinheiro cai. `sem` lista o que ainda não tem conta. */
  router.get("/finance/contas/:id/extrato", rota((req, res) => {
    const { de, ate } = req.query;
    if (!ehData(de) || !ehData(ate) || de > ate || addDaysToDateStr(de, 400) < ate) throw falha(400, "Período inválido (até 13 meses).", "INVALID_RANGE");
    const cid = req.clinic.id;
    const c = req.params.id === "sem" ? null : conta(req, req.params.id);
    const desde = c ? c.since : db.prepare("SELECT MIN(since) AS s FROM finance_accounts WHERE clinic_id = ?").get(cid).s;
    if (!desde) return res.json({ linhas: [], inicioCents: 0, fimCents: 0 });
    const p = { c: cid, desde, ate };
    if (c) p.id = c.id;
    const tx = db
      .prepare(`
        SELECT t.id, t.type, t.description, t.amount_cents, t.fee_cents, t.method, t.paid_at, t.installments, t.settle_parts, ${DIA} AS dia, ${LIQUIDO} AS v, p.name AS paciente
        FROM transactions t LEFT JOIN patients p ON p.id = t.patient_id
        WHERE ${VIVOS} AND ${c ? "t.account_id = @id" : "t.account_id IS NULL"} AND julianday(t.paid_at) >= julianday(@desde) AND ${DIA} <= @ate
      `)
      .all(p)
      .flatMap((t) => {
        // Uma linha por parcela, no dia em que cada uma cai; as partes somam o líquido exato.
        const n = t.settle_parts;
        const ate_ = (k) => Math.trunc((t.v * k) / n);
        return Array.from({ length: n }, (_, k) => ({ ...t, k: k + 1, dia: addDaysToDateStr(t.dia, 30 * k), v: ate_(k + 1) - ate_(k) }));
      })
      .filter((t) => t.dia <= ate)
      .map((t) => ({ parcelas: t.installments, parte: t.settle_parts > 1 ? t.k : null, id: t.id, tipo: "lancamento", dia: t.dia, em: new Date(t.paid_at).toISOString(), texto: t.paciente || t.description, detalhe: t.paciente ? t.description : "", method: t.method, brutoCents: t.amount_cents, taxaCents: t.fee_cents, valorCents: t.v, receita: t.type === "income" }));
    const mv = c
      ? db
          .prepare(`
            SELECT m.*, a.name AS de_nome, b.name AS para_nome, date(m.created_at, '-3 hours') AS dia
            FROM finance_moves m LEFT JOIN finance_accounts a ON a.id = m.from_id LEFT JOIN finance_accounts b ON b.id = m.to_id
            WHERE m.undone_at IS NULL AND (m.from_id = @id OR m.to_id = @id) AND date(m.created_at, '-3 hours') <= @ate
          `)
          .all({ id: c.id, ate })
          .map((m) => ({
            id: m.id,
            tipo: "movimento",
            dia: m.dia,
            em: m.created_at,
            texto: !m.from_id || !m.to_id ? "Acerto de saldo" : m.to_id === c.id ? `Veio de ${m.de_nome}` : `Foi para ${m.para_nome}`,
            detalhe: [m.note, m.created_by].filter(Boolean).join(" · "),
            method: null,
            brutoCents: m.amount_cents,
            taxaCents: 0,
            valorCents: m.to_id === c.id ? m.amount_cents : -m.amount_cents,
            receita: false,
          }))
      : [];
    const todas = [...tx, ...mv].sort((a, b) => a.dia.localeCompare(b.dia) || a.em.localeCompare(b.em));
    let saldo = c?.opening_cents || 0;
    let inicio = saldo;
    const linhas = [];
    for (const l of todas) {
      saldo += l.valorCents;
      if (l.dia < de) inicio = saldo;
      else linhas.push({ ...l, saldoCents: saldo });
    }
    res.json({ inicioCents: inicio, fimCents: saldo, linhas: linhas.reverse() });
  }));

  /** Corrige um lançamento pago: conta, taxa de verdade e o dia em que cai (parcelado, antecipação). */
  router.put("/finance/contas/lancamentos/:id", rota((req, res) => {
    const t = db.prepare(`SELECT t.*, ${DIA} AS dia FROM transactions t WHERE t.id = ? AND t.clinic_id = ? AND t.status = 'paid'`).get(req.params.id, req.clinic.id);
    if (!t) throw falha(404, "Lançamento não encontrado.", "NOT_FOUND");
    const b = req.body || {};
    const c = b.accountId === undefined ? t.account_id : contaDe(db, req.clinic.id, b.accountId)?.id || null;
    let taxa = t.fee_cents;
    let dia = t.settle_on;
    if (t.type === "income") {
      if (b.feeCents !== undefined) taxa = centavos(b.feeCents);
      if (taxa === null || taxa > t.amount_cents) throw falha(400, "A taxa não pode passar do valor recebido.", "INVALID_FEE");
      if (b.dia !== undefined) {
        if (!ehData(b.dia)) throw falha(400, "Confira o dia em que o dinheiro cai.", "INVALID_DATE");
        dia = b.dia;
      }
      if (taxa !== t.fee_cents && db.prepare("SELECT 1 FROM payout_items WHERE transaction_id = ?").get(t.id)) throw falha(409, "Este recebimento já entrou em um repasse pago. Desfaça o repasse antes de mudar a taxa.", "PAYOUT_LOCKED");
    }
    db.prepare("UPDATE transactions SET account_id = ?, fee_cents = ?, settle_on = ? WHERE id = ?").run(c, taxa, dia, t.id);
    audit(db, req, "contas.lancamento", { meta: { transactionId: t.id, contaId: c, feeCents: taxa, dia } });
    res.json(estado(req));
  }));

  return router;
}
