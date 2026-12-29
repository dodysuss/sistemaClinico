/**
 * Caixa do dia: abertura com o troco, entradas, saídas e fechamento com conferência da gaveta.
 *
 * Todo dinheiro que entra ou sai de verdade vira lançamento no financeiro (transactions). Sangria e reforço só
 * mudam o dinheiro de lugar, então ficam apenas no caixa. O saldo da gaveta conta só dinheiro vivo; Pix e cartão
 * aparecem nas entradas. Despesa lançada no Financeiro pela gestão não aparece aqui: a recepção não a vê.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { makeId, safeJsonParse } from "./db.mjs";
import { agoraIso, autorDe, centavos, comErro, ehData, falha, limpo, pacienteDe, transacao } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";
import { audit } from "./security.mjs";
import { ajustesDaVenda, atendimentosAReceber, catalogo, desfazerRecebimento, desfazerVenda, ensureVendasSchema, orcamentoParaVender, produtosVendidos, receberVenda, salvarAjustes, vendaDetalhe, vendasAbertas, vendasEntre, vendaViva, vender, venderOrcamento } from "./vendas.mjs";

const METODOS = new Set(["pix", "dinheiro", "cartao_credito", "cartao_debito", "transferencia"]);
/** entrada e despesa geram lançamento no financeiro; sangria e reforço, não. */
const TIPOS = new Set(["entrada", "despesa", "sangria", "reforco"]);

export function ensureCaixaSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cash_sessions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      opening_cents INTEGER NOT NULL DEFAULT 0,
      opened_at TEXT NOT NULL,
      opened_by TEXT NOT NULL DEFAULT '',
      closed_at TEXT DEFAULT NULL,
      closed_by TEXT NOT NULL DEFAULT '',
      expected_cents INTEGER DEFAULT NULL,
      counted_cents INTEGER DEFAULT NULL,
      income_cents INTEGER DEFAULT NULL,
      note TEXT NOT NULL DEFAULT ''
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_open ON cash_sessions(clinic_id) WHERE closed_at IS NULL;
    CREATE TABLE IF NOT EXISTS cash_moves (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      method TEXT NOT NULL DEFAULT 'dinheiro',
      description TEXT NOT NULL DEFAULT '',
      transaction_id TEXT DEFAULT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT DEFAULT NULL,
      undone_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_cash_moves ON cash_moves(session_id);
  `);
  ensureVendasSchema(db);
}

const diaSp = (iso) => (toSaoPauloIso(iso) || "").slice(0, 10);
const horaSp = (iso) => (toSaoPauloIso(iso) || "").slice(11, 16);

/** Lançamentos pagos cujo dia (em São Paulo) está entre `de` e `ate`. */
function pagosEntre(db, clinicId, de, ate) {
  return db
    .prepare(`
      SELECT t.id, t.type, t.amount_cents, t.fee_cents, t.method, t.category, t.description, t.paid_at, t.sale_id, t.appointment_id, t.installments, p.name AS patient_name, s.id AS service_id, s.name AS service_name
      FROM transactions t
      LEFT JOIN patients p ON p.id = t.patient_id
      LEFT JOIN appointments a ON a.id = t.appointment_id
      LEFT JOIN services s ON s.id = a.service_id
      WHERE t.clinic_id = ? AND t.status = 'paid' AND substr(COALESCE(t.paid_at, ''), 1, 10) BETWEEN ? AND ?
      ORDER BY t.paid_at DESC
    `)
    .all(clinicId, addDaysToDateStr(de, -1), addDaysToDateStr(ate, 1))
    .filter((t) => diaSp(t.paid_at) >= de && diaSp(t.paid_at) <= ate);
}

/** Entradas, saídas e saldo da gaveta de um caixa, da abertura até agora ou até o fechamento. */
function resumoDoCaixa(db, sessao) {
  const inicio = Date.parse(sessao.opened_at);
  const fim = sessao.closed_at ? Date.parse(sessao.closed_at) : Date.now();
  const movs = db.prepare("SELECT * FROM cash_moves WHERE session_id = ? ORDER BY created_at DESC").all(sessao.id);
  const porTx = new Map(movs.filter((m) => m.transaction_id).map((m) => [m.transaction_id, m]));
  const recebidos = pagosEntre(db, sessao.clinic_id, diaSp(sessao.opened_at), addDaysToDateStr(sessao.closed_at ? diaSp(sessao.closed_at) : getSaoPauloTodayDateStr(), 1)).filter((t) => t.type === "income" && Date.parse(t.paid_at) >= inicio && Date.parse(t.paid_at) <= fim);
  const porForma = {};
  for (const t of recebidos) porForma[t.method] = (porForma[t.method] || 0) + t.amount_cents;
  const soma = (f) => movs.filter((m) => !m.undone_at && f(m)).reduce((n, m) => n + m.amount_cents, 0);
  const sangriaCents = soma((m) => m.kind === "sangria");
  const reforcoCents = soma((m) => m.kind === "reforco");
  const despesaCents = soma((m) => m.kind === "despesa");
  const despesaDinheiro = soma((m) => m.kind === "despesa" && m.method === "dinheiro");
  // Uma venda gera vários lançamentos (um por profissional): aqui aparece uma linha por forma de pagamento.
  const linhas = new Map();
  for (const t of recebidos) {
    const chave = t.sale_id ? [t.sale_id, porTx.get(t.id)?.receipt_id, t.method, t.installments, t.paid_at].join() : t.id;
    const l = linhas.get(chave);
    if (l) l.amount_cents += t.amount_cents;
    else linhas.set(chave, { ...t });
  }
  // Atendimento, venda e plano contam como venda; entrada avulsa, não.
  const vendidos = recebidos.filter((t) => t.category !== "avulso");
  const nVendas = new Set(vendidos.map((t) => t.sale_id || t.appointment_id || t.id)).size;
  const itens = [
    ...[...linhas.values()].map((t) => ({
      id: t.id,
      moveId: porTx.get(t.id)?.id || null,
      vendaId: t.sale_id || null,
      recebimento: Boolean(porTx.get(t.id)?.receipt_id),
      parcelas: t.installments,
      kind: "entrada",
      amountCents: t.amount_cents,
      method: t.method,
      texto: t.patient_name || t.description || "Entrada",
      detalhe: t.patient_name ? (t.sale_id ? t.description.replace(/^Venda: /, "") : t.service_name || (t.category === "sinal_pix" ? "Sinal" : "")) : "",
      por: porTx.get(t.id)?.created_by || "",
      em: new Date(t.paid_at).toISOString(),
      hora: horaSp(t.paid_at),
      dia: diaSp(t.paid_at),
    })),
    ...movs
      .filter((m) => !m.undone_at && m.kind !== "entrada")
      .map((m) => ({ id: m.id, moveId: m.id, kind: m.kind, amountCents: m.amount_cents, method: m.method, texto: m.description, detalhe: "", por: m.created_by, em: m.created_at, hora: horaSp(m.created_at), dia: diaSp(m.created_at) })),
  ].sort((a, b) => b.em.localeCompare(a.em));
  return {
    entradasCents: recebidos.reduce((n, t) => n + t.amount_cents, 0),
    taxasCents: recebidos.reduce((n, t) => n + t.fee_cents, 0),
    nVendas,
    ticketCents: nVendas ? Math.round(vendidos.reduce((n, t) => n + t.amount_cents, 0) / nVendas) : 0,
    porForma,
    sangriaCents,
    reforcoCents,
    despesaCents,
    gavetaCents: sessao.opening_cents + (porForma.dinheiro || 0) + reforcoCents - sangriaCents - despesaDinheiro,
    itens,
  };
}

export function createCaixaRouter(db) {
  ensureCaixaSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("caixa");
  const exige = (req) => {
    if (!hasAccess(req, "recepcao")) throw falha(403, "O caixa é da recepção e da gestão.", "ROLE_FORBIDDEN");
  };
  const aberto = (clinicId) => db.prepare("SELECT * FROM cash_sessions WHERE clinic_id = ? AND closed_at IS NULL").get(clinicId);
  const exigeAberto = (req) => {
    const s = aberto(req.clinic.id);
    if (!s) throw falha(409, "Abra o caixa primeiro.", "CASH_CLOSED");
    return s;
  };

  const estado = (req) => {
    const s = aberto(req.clinic.id);
    const resumo = s && resumoDoCaixa(db, s);
    // A taxa da maquininha é da gestão.
    if (resumo && !hasAccess(req)) delete resumo.taxasCents;
    const abertas = vendasAbertas(db, req.clinic.id);
    const fechados = db.prepare("SELECT * FROM cash_sessions WHERE clinic_id = ? AND closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 30").all(req.clinic.id);
    return {
      gestao: hasAccess(req),
      emAberto: { n: abertas.length, cents: abertas.reduce((n, v) => n + v.faltaCents, 0), vencidas: abertas.filter((v) => v.vence < getSaoPauloTodayDateStr()).length },
      caixa: s
        ? { id: s.id, openingCents: s.opening_cents, openedAt: s.opened_at, openedBy: s.opened_by, deOutroDia: diaSp(s.opened_at) < getSaoPauloTodayDateStr(), ...resumo }
        : null,
      ultimoContadoCents: fechados[0]?.counted_cents ?? null,
      // A conferência dos dias anteriores é da gestão.
      historico: hasAccess(req)
        ? fechados.map((f) => ({
            id: f.id,
            openedAt: f.opened_at,
            openedBy: f.opened_by,
            closedAt: f.closed_at,
            closedBy: f.closed_by,
            incomeCents: f.income_cents,
            expectedCents: f.expected_cents,
            countedCents: f.counted_cents,
            note: f.note,
          }))
        : [],
    };
  };

  router.get("/caixa", rota((req, res) => {
    exige(req);
    res.json(estado(req));
  }));

  router.post("/caixa/abrir", rota((req, res) => {
    exige(req);
    const troco = centavos(req.body?.openingCents, 10_000_000);
    if (troco === null) throw falha(400, "Digite quanto tem de troco na gaveta (pode ser zero).", "INVALID_AMOUNT");
    if (aberto(req.clinic.id)) throw falha(409, "O caixa já está aberto.", "CASH_ALREADY_OPEN");
    const id = makeId("cx");
    db.prepare("INSERT INTO cash_sessions (id, clinic_id, opening_cents, opened_at, opened_by) VALUES (?, ?, ?, ?, ?)").run(id, req.clinic.id, troco, agoraIso(), autorDe(req));
    audit(db, req, "caixa.abrir", { meta: { sessionId: id, openingCents: troco } });
    res.status(201).json(estado(req));
  }));

  router.post("/caixa/movimentos", rota((req, res) => {
    exige(req);
    const s = exigeAberto(req);
    const b = req.body || {};
    const kind = String(b.kind || "");
    if (!TIPOS.has(kind)) throw falha(400, "Escolha entrada, despesa, sangria ou reforço.", "INVALID_KIND");
    const valor = centavos(b.amountCents, 10_000_000);
    if (!valor) throw falha(400, "Digite um valor maior que zero.", "INVALID_AMOUNT");
    const vaiParaFinanceiro = kind === "entrada" || kind === "despesa";
    const method = vaiParaFinanceiro ? String(b.method || "dinheiro") : "dinheiro";
    if (!METODOS.has(method)) throw falha(400, "Forma de pagamento inválida.", "INVALID_METHOD");
    const texto = limpo(b.description, 160) || (kind === "sangria" ? "Retirada da gaveta" : kind === "reforco" ? "Reforço de troco" : "");
    if (!texto) throw falha(400, "Escreva do que é este lançamento.", "MISSING_DESCRIPTION");
    // Não sai da gaveta mais dinheiro do que tem nela.
    if ((kind === "sangria" || kind === "despesa") && method === "dinheiro" && valor > resumoDoCaixa(db, s).gavetaCents) throw falha(409, "Não tem esse valor em dinheiro na gaveta.", "INSUFFICIENT_CASH");
    const ts = agoraIso();
    const id = makeId("cxm");
    transacao(db, () => {
      let txId = null;
      if (vaiParaFinanceiro) {
        txId = makeId("tx");
        db.prepare(`
          INSERT INTO transactions (id, clinic_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?)
        `).run(txId, req.clinic.id, kind === "entrada" ? "income" : "expense", kind === "entrada" ? "avulso" : "despesa_operacional", texto, valor, method, getSaoPauloTodayDateStr(), ts, ts);
      }
      db.prepare("INSERT INTO cash_moves (id, clinic_id, session_id, kind, amount_cents, method, description, transaction_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, req.clinic.id, s.id, kind, valor, method, texto, txId, autorDe(req), ts);
    });
    audit(db, req, "caixa.movimento", { meta: { moveId: id, kind, amountCents: valor, method } });
    res.status(201).json(estado(req));
  }));

  router.get("/caixa/catalogo", rota((req, res) => {
    exige(req);
    const { limiteDesconto, campos } = ajustesDaVenda(db, req.clinic.id);
    const credito = db.prepare("SELECT method, fee_pct, fees_json FROM finance_methods WHERE clinic_id = ?").all(req.clinic.id);
    res.json({
      ...catalogo(db, req.clinic.id),
      profissionais: db.prepare("SELECT id, name FROM professionals WHERE clinic_id = ? AND active = 1 ORDER BY name").all(req.clinic.id),
      campos: campos.filter((c) => c.active),
      gestao: hasAccess(req),
      limiteDesconto: hasAccess(req) ? 100 : limiteDesconto,
      taxas: hasAccess(req) ? Object.fromEntries(credito.map((m) => [m.method, { 1: m.fee_pct, ...safeJsonParse(m.fees_json, {}) }])) : {},
    });
  }));

  /** O que o paciente tem a pagar de atendimentos, para entrar na mesma venda. */
  router.get("/caixa/atendimentos", rota((req, res) => {
    exige(req);
    res.json({ atendimentos: atendimentosAReceber(db, req.clinic.id, pacienteDe(db, req, req.query.patientId).id) });
  }));

  const soGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "Isto é da gestão.", "ROLE_FORBIDDEN");
  };
  router.get("/caixa/ajustes", rota((req, res) => {
    soGestao(req);
    res.json(ajustesDaVenda(db, req.clinic.id));
  }));
  router.put("/caixa/ajustes", rota((req, res) => {
    soGestao(req);
    salvarAjustes(db, req.clinic.id, req.body);
    audit(db, req, "caixa.ajustes", { meta: { limiteDesconto: Number(req.body.limiteDesconto), campos: req.body.campos.length } });
    res.json(ajustesDaVenda(db, req.clinic.id));
  }));

  /** Vendas de um período ou, com `abertas`, tudo o que falta receber. */
  router.get("/caixa/vendas", rota((req, res) => {
    exige(req);
    if (req.query.abertas) return res.json({ vendas: vendasAbertas(db, req.clinic.id) });
    const { de, ate } = req.query;
    if (!ehData(de) || !ehData(ate) || de > ate || addDaysToDateStr(de, 92) < ate) throw falha(400, "Período inválido (até 3 meses).", "INVALID_RANGE");
    res.json({ vendas: vendasEntre(db, req.clinic.id, de, ate) });
  }));
  router.get("/caixa/vendas/:id", rota((req, res) => {
    exige(req);
    const v = vendaDetalhe(db, req.clinic.id, req.params.id);
    res.json({ venda: { ...v, podeDesfazer: !v.desfeita && podeDesfazer(req, v.id) } });
  }));
  /** A recepção desfaz só o que está no caixa aberto; a gestão, qualquer venda. */
  const podeDesfazer = (req, saleId) => {
    if (hasAccess(req)) return true;
    const s = aberto(req.clinic.id);
    const v = db.prepare("SELECT created_at FROM sales WHERE id = ? AND clinic_id = ?").get(saleId, req.clinic.id);
    return Boolean(s && v && v.created_at >= s.opened_at);
  };
  router.post("/caixa/vendas/:id/desfazer", rota((req, res) => {
    exige(req);
    const v = vendaViva(db, req.clinic.id, req.params.id);
    if (!podeDesfazer(req, v.id)) throw falha(403, "Esta venda é de um caixa já fechado. Peça para a gestão.", "ROLE_FORBIDDEN");
    transacao(db, () => desfazerVenda(db, req, v.id));
    audit(db, req, "caixa.venda_desfeita", { meta: { vendaId: v.id, amountCents: v.total_cents } });
    res.json(estado(req));
  }));
  router.post("/caixa/vendas/:id/receber", rota((req, res) => {
    exige(req);
    const r = receberVenda(db, req, exigeAberto(req), req.params.id, req.body);
    audit(db, req, "caixa.venda_recebida", { meta: { vendaId: r.id, amountCents: r.recebidoCents } });
    res.status(201).json({ ...estado(req), venda: r });
  }));

  /** Resumo de um caixa já fechado. */
  router.get("/caixa/anteriores/:id", rota((req, res) => {
    soGestao(req);
    const s = db.prepare("SELECT * FROM cash_sessions WHERE id = ? AND clinic_id = ? AND closed_at IS NOT NULL").get(req.params.id, req.clinic.id);
    if (!s) throw falha(404, "Caixa não encontrado.", "NOT_FOUND");
    res.json({ caixa: { id: s.id, openingCents: s.opening_cents, openedAt: s.opened_at, openedBy: s.opened_by, closedAt: s.closed_at, closedBy: s.closed_by, countedCents: s.counted_cents, expectedCents: s.expected_cents, note: s.note, ...resumoDoCaixa(db, s) } });
  }));

  /** Reabre o último caixa fechado, se nenhum estiver aberto. A contagem anterior fica no registro de auditoria. */
  router.post("/caixa/reabrir", rota((req, res) => {
    soGestao(req);
    if (aberto(req.clinic.id)) throw falha(409, "Feche o caixa atual antes de reabrir o anterior.", "CASH_ALREADY_OPEN");
    const s = db.prepare("SELECT * FROM cash_sessions WHERE clinic_id = ? ORDER BY closed_at DESC LIMIT 1").get(req.clinic.id);
    if (!s) throw falha(404, "Nenhum caixa para reabrir.", "NOT_FOUND");
    db.prepare("UPDATE cash_sessions SET closed_at = NULL, closed_by = '', expected_cents = NULL, counted_cents = NULL, income_cents = NULL, note = '' WHERE id = ?").run(s.id);
    audit(db, req, "caixa.reabrir", { meta: { sessionId: s.id, closedAt: s.closed_at, expectedCents: s.expected_cents, countedCents: s.counted_cents, note: s.note } });
    res.json(estado(req));
  }));

  router.post("/caixa/vendas", rota((req, res) => {
    exige(req);
    const v = vender(db, req, exigeAberto(req), req.body);
    audit(db, req, "caixa.venda", { meta: { vendaId: v.id, amountCents: v.totalCents, faltaCents: v.faltaCents } });
    res.status(201).json({ ...estado(req), venda: v });
  }));

  /** Orçamento que vira venda: ver antes o que falta e depois receber. */
  router.get("/caixa/orcamentos/:id", rota((req, res) => {
    exige(req);
    const { profId, ...o } = orcamentoParaVender(db, req, req.params.id);
    res.json(o);
  }));
  router.post("/caixa/orcamentos/:id/vender", rota((req, res) => {
    exige(req);
    const v = venderOrcamento(db, req, exigeAberto(req), req.params.id, req.body);
    audit(db, req, "caixa.venda", { meta: { vendaId: v.id, orcamentoId: req.params.id, amountCents: v.totalCents, faltaCents: v.faltaCents } });
    res.status(201).json({ ...estado(req), venda: v });
  }));

  router.post("/caixa/movimentos/:id/desfazer", rota((req, res) => {
    exige(req);
    const s = exigeAberto(req);
    const m = db.prepare("SELECT * FROM cash_moves WHERE id = ? AND session_id = ? AND undone_at IS NULL").get(req.params.id, s.id);
    if (!m) throw falha(404, "Lançamento não encontrado neste caixa.", "NOT_FOUND");
    transacao(db, () => {
      if (m.receipt_id) return desfazerRecebimento(db, req, m.receipt_id);
      if (m.sale_id) return desfazerVenda(db, req, m.sale_id);
      db.prepare("UPDATE cash_moves SET undone_at = ?, undone_by = ? WHERE id = ?").run(agoraIso(), autorDe(req), m.id);
      if (m.transaction_id) db.prepare("UPDATE transactions SET status = 'cancelled' WHERE id = ? AND clinic_id = ?").run(m.transaction_id, req.clinic.id);
    });
    audit(db, req, "caixa.desfazer", { meta: { moveId: m.id } });
    res.json(estado(req));
  }));

  router.post("/caixa/fechar", rota((req, res) => {
    exige(req);
    const s = exigeAberto(req);
    const contado = centavos(req.body?.countedCents, 100_000_000);
    if (contado === null) throw falha(400, "Conte o dinheiro da gaveta e digite o valor.", "INVALID_AMOUNT");
    const r = resumoDoCaixa(db, s);
    const nota = limpo(req.body?.note, 400);
    if (contado !== r.gavetaCents && !nota) throw falha(400, "A gaveta não bate com o esperado. Escreva o motivo para fechar.", "NOTE_REQUIRED");
    db.prepare("UPDATE cash_sessions SET closed_at = ?, closed_by = ?, expected_cents = ?, counted_cents = ?, income_cents = ?, note = ? WHERE id = ?")
      .run(agoraIso(), autorDe(req), r.gavetaCents, contado, r.entradasCents, nota, s.id);
    audit(db, req, "caixa.fechar", { meta: { sessionId: s.id, expectedCents: r.gavetaCents, countedCents: contado } });
    res.json({ ...estado(req), fechamento: { expectedCents: r.gavetaCents, countedCents: contado, diferencaCents: contado - r.gavetaCents, incomeCents: r.entradasCents } });
  }));

  /** Financeiro por período (dia, semana ou mês): entrou, saiu, sobrou e os serviços que mais venderam. */
  router.get("/finance/periodo", rota((req, res) => {
    if (!hasAccess(req)) throw falha(403, "O financeiro é da gestão.", "ROLE_FORBIDDEN");
    const { de, ate } = req.query;
    if (!ehData(de) || !ehData(ate) || de > ate || addDaysToDateStr(de, 92) < ate) throw falha(400, "Período inválido (até 3 meses).", "INVALID_RANGE");
    const linhas = pagosEntre(db, req.clinic.id, de, ate);
    const servicos = new Map();
    let receita = 0;
    let despesa = 0;
    let taxas = 0;
    for (const t of linhas) {
      if (t.type === "expense") {
        despesa += t.amount_cents;
        continue;
      }
      receita += t.amount_cents;
      taxas += t.fee_cents;
      if (!t.service_id) continue;
      const s = servicos.get(t.service_id) || { id: t.service_id, name: t.service_name, cents: 0, n: 0 };
      s.cents += t.amount_cents;
      s.n += 1;
      servicos.set(t.service_id, s);
    }
    // Serviço vendido sem horário marcado também conta entre os que mais venderam.
    for (const v of produtosVendidos(db, req.clinic.id, de, ate, ["servico"])) {
      const s = servicos.get(v.id) || { id: v.id, name: v.name, cents: 0, n: 0 };
      servicos.set(v.id, { ...s, cents: s.cents + v.cents, n: s.n + v.n });
    }
    res.json({ de, ate, receitaCents: receita, despesaCents: despesa, taxasCents: taxas, resultadoCents: receita - despesa - taxas, servicos: [...servicos.values()].sort((a, b) => b.cents - a.cents).slice(0, 6), produtos: produtosVendidos(db, req.clinic.id, de, ate).slice(0, 6) });
  }));

  return router;
}
