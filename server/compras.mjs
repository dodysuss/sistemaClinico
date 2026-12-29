/**
 * Compras: uma nota com vários produtos, frete, imposto e desconto, que dá entrada no estoque e lança as parcelas.
 *
 * Tudo acontece junto ou nada acontece. Cada item vira um lote, com o frete, os impostos e o desconto da nota divididos
 * pelo valor de cada um, então o custo do lote é o que a clínica pagou de verdade. Compra não se apaga: cancela-se, o
 * que desfaz as entradas e as contas. O arquivo XML da nota é lido no navegador e não é guardado.
 */
import { ensureColumn, makeId } from "./db.mjs";
import { normalizarCnpj } from "./documentos-br.mjs";
import { FORMAS } from "./contas.mjs";
import { agoraIso, autorDe, centavos, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit } from "./security.mjs";

const MAX_ITENS = 200;
const MAX_PARCELAS = 24;

export function ensureComprasSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_purchases (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      n INTEGER NOT NULL,
      supplier_id TEXT DEFAULT NULL REFERENCES stock_suppliers(id) ON DELETE SET NULL,
      nota TEXT NOT NULL DEFAULT '',
      serie TEXT NOT NULL DEFAULT '',
      chave TEXT NOT NULL DEFAULT '',
      emitida_em TEXT NOT NULL,
      chegou_em TEXT NOT NULL,
      itens_cents INTEGER NOT NULL,
      desconto_cents INTEGER NOT NULL DEFAULT 0,
      frete_cents INTEGER NOT NULL DEFAULT 0,
      imposto_cents INTEGER NOT NULL DEFAULT 0,
      outros_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      cancelled_at TEXT DEFAULT NULL,
      cancelled_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_stock_purchases ON stock_purchases(clinic_id, emitida_em);
    CREATE TABLE IF NOT EXISTS stock_purchase_items (
      id TEXT PRIMARY KEY,
      purchase_id TEXT NOT NULL REFERENCES stock_purchases(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
      lot_id TEXT DEFAULT NULL REFERENCES stock_lots(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      packs_milli INTEGER NOT NULL,
      valor_cents INTEGER NOT NULL,
      custo_cents INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stock_purchase_items ON stock_purchase_items(purchase_id);
    CREATE TABLE IF NOT EXISTS stock_supplier_codes (
      supplier_id TEXT NOT NULL REFERENCES stock_suppliers(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
      fator REAL NOT NULL DEFAULT 1,
      PRIMARY KEY (supplier_id, code)
    );
  `);
  for (const c of ["razao", "ie", "im", "contato", "site", "address_json"]) ensureColumn(db, "stock_suppliers", c, "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "stock_lots", "purchase_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "purchase_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "clinics", "acrescimo_venda_pct", "INTEGER NOT NULL DEFAULT 100");
  db.exec("CREATE INDEX IF NOT EXISTS idx_tx_purchase ON transactions(purchase_id) WHERE purchase_id IS NOT NULL");
  db.exec("CREATE INDEX IF NOT EXISTS idx_lots_purchase ON stock_lots(purchase_id) WHERE purchase_id IS NOT NULL");
}

/** Divide `valor` na proporção dos pesos, sem perder nem criar centavo. Tudo com peso zero: divide por igual. */
export function dividir(valor, pesos) {
  const soma = pesos.reduce((n, p) => n + p, 0);
  const w = soma ? pesos : pesos.map(() => 1);
  const total = soma || pesos.length;
  const exato = w.map((p) => (valor * p) / total);
  const partes = exato.map(Math.trunc);
  let falta = valor - partes.reduce((n, p) => n + p, 0);
  const ordem = exato.map((x, i) => [Math.abs(x - partes[i]), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; falta; k = (k + 1) % ordem.length) {
    partes[ordem[k][1]] += Math.sign(falta);
    falta -= Math.sign(falta);
  }
  return partes;
}

/** Custo por unidade de uso (centavos, com fração) da entrada com valor mais recente de cada produto. */
export function custosAtuais(db, clinicId) {
  return new Map(db.prepare(`
    SELECT l.product_id AS id, l.cost_cents * 1000.0 / l.received_milli AS custo, MAX(l.created_at || printf('%012d', l.rowid)) FROM stock_lots l
    WHERE l.clinic_id = ? AND l.cost_cents > 0 AND l.received_milli > 0
      AND EXISTS (SELECT 1 FROM stock_moves m WHERE m.lot_id = l.id AND m.kind = 'entrada' AND m.undone_at IS NULL)
    GROUP BY l.product_id`).all(clinicId).map((r) => [r.id, r.custo]));
}

/** Rotas de compra. Recebe do estoque o que os dois usam: produto, lote e o retrato do estoque. */
export function montarCompras(router, db, { rota, soGestao, produtoDe, fornecedorDe, estado, milli, lerLote, gravarMovimento, nomeProduto }) {
  const daGestao = (fn) => rota((req, res) => {
    soGestao(req);
    return fn(req, res);
  });
  const SQL = `
    SELECT c.*, f.name AS fornecedor,
           (SELECT COUNT(*) FROM stock_purchase_items i WHERE i.purchase_id = c.id) AS itens,
           (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.purchase_id = c.id AND t.status = 'pending') AS aberto,
           (SELECT COUNT(*) FROM transactions t WHERE t.purchase_id = c.id AND t.status != 'cancelled') AS contas
    FROM stock_purchases c LEFT JOIN stock_suppliers f ON f.id = c.supplier_id`;
  const formatar = (c) => ({
    id: c.id, n: c.n, fornecedorId: c.supplier_id, fornecedor: c.fornecedor || "", nota: c.nota, serie: c.serie, chave: c.chave, emitidaEm: c.emitida_em, chegouEm: c.chegou_em,
    itensCents: c.itens_cents, descontoCents: c.desconto_cents, freteCents: c.frete_cents, impostoCents: c.imposto_cents, outrosCents: c.outros_cents, totalCents: c.total_cents,
    note: c.note, por: c.created_by, em: c.created_at, canceladaEm: c.cancelled_at, canceladaPor: c.cancelled_by, itens: c.itens, abertoCents: c.aberto, noFinanceiro: c.contas > 0,
  });
  const compraDe = (req, id) => {
    const c = db.prepare(`${SQL} WHERE c.id = ? AND c.clinic_id = ?`).get(String(id || ""), req.clinic.id);
    if (!c) throw falha(404, "Compra não encontrada.", "NOT_FOUND");
    return c;
  };
  const detalhe = (c) => ({
    ...formatar(c),
    linhas: db.prepare(`
      SELECT i.*, p.pack_name, p.pack_milli, p.unit, l.lote, l.validade FROM stock_purchase_items i JOIN stock_products p ON p.id = i.product_id LEFT JOIN stock_lots l ON l.id = i.lot_id
      WHERE i.purchase_id = ? ORDER BY i.rowid`).all(c.id).map((i) => ({ produtoId: i.product_id, name: i.name, embalagens: i.packs_milli / 1000, packName: i.pack_name, valorCents: i.valor_cents, custoCents: i.custo_cents, lote: i.lote || "", validade: i.validade || "" })),
    parcelas: db.prepare("SELECT id, amount_cents, status, method, substr(due_date, 1, 10) AS vence, date(paid_at, '-3 hours') AS pago FROM transactions WHERE purchase_id = ? AND status != 'cancelled' ORDER BY due_date, rowid").all(c.id).map((t) => ({ id: t.id, valorCents: t.amount_cents, vence: t.vence, pagaEm: t.status === "paid" ? t.pago : null, method: t.method })),
  });

  router.get("/compras", daGestao((req, res) => {
    const q = req.query;
    for (const d of [q.de, q.ate]) if (d && !ehData(d)) throw falha(400, "Data inválida.", "INVALID_DATE");
    const linhas = db.prepare(`${SQL} WHERE c.clinic_id = ? AND (? = '' OR c.emitida_em >= ?) AND (? = '' OR c.emitida_em <= ?) AND (? = '' OR c.supplier_id = ?) ORDER BY c.emitida_em DESC, c.n DESC LIMIT 1000`)
      .all(req.clinic.id, ...[q.de, q.ate, q.fornecedor].flatMap((v) => [String(v || ""), String(v || "")]));
    const valem = linhas.filter((c) => !c.cancelled_at);
    res.json({ compras: linhas.map(formatar), totalCents: valem.reduce((n, c) => n + c.total_cents, 0), abertoCents: valem.reduce((n, c) => n + c.aberto, 0) });
  }));

  const jaLancada = (req, { chave, nota, serie, fornecedorId }) =>
    db.prepare("SELECT n FROM stock_purchases WHERE clinic_id = ? AND cancelled_at IS NULL AND ((chave != '' AND chave = ?) OR (nota != '' AND nota = ? AND serie = ? AND supplier_id = ? AND (chave = '' OR ? = '')))").get(req.clinic.id, chave || "", nota || "", serie || "", fornecedorId || "", chave || "");

  /** Confere a nota lida do XML: fornecedor já cadastrado, produtos já conhecidos e nota repetida. */
  router.post("/compras/conferir", daGestao((req, res) => {
    const b = req.body || {};
    const doc = String(b.doc || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const f = doc ? db.prepare("SELECT id FROM stock_suppliers WHERE clinic_id = ? AND doc = ? ORDER BY active DESC").get(req.clinic.id, doc) : null;
    const paraDoc = String(b.paraDoc || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, MAX_ITENS).map((i) => {
      const codigo = limpo(i?.codigo, 60);
      const ean = limpo(i?.ean, 40);
      const sabido = f && codigo ? db.prepare("SELECT c.product_id AS id, c.fator FROM stock_supplier_codes c JOIN stock_products p ON p.id = c.product_id WHERE c.supplier_id = ? AND c.code = ? AND p.active = 1").get(f.id, codigo) : null;
      if (sabido) return { produtoId: sabido.id, fator: sabido.fator };
      const p = ean ? db.prepare("SELECT id FROM stock_products WHERE clinic_id = ? AND barcode = ? AND active = 1").get(req.clinic.id, ean) : null;
      return p ? { produtoId: p.id, fator: 1 } : null;
    });
    const repetida = jaLancada(req, { chave: limpo(b.chave, 44), nota: limpo(b.nota, 20), serie: limpo(b.serie, 10), fornecedorId: f?.id });
    res.json({ fornecedorId: f?.id || null, itens, repetida: repetida?.n || null, outraEmpresa: Boolean(paraDoc && req.clinic.cnpj && normalizarCnpj(req.clinic.cnpj) !== paraDoc) });
  }));

  router.get("/compras/:id", daGestao((req, res) => res.json({ compra: detalhe(compraDe(req, req.params.id)) })));

  const parte = (v, nome) => {
    const n = centavos(v || 0);
    if (n === null) throw falha(400, `Confira o valor de ${nome}.`, "INVALID_AMOUNT");
    return n;
  };
  router.post("/compras", daGestao((req, res) => {
    const b = req.body || {};
    const C = req.clinic.id;
    const hoje = getSaoPauloTodayDateStr();
    const f = fornecedorDe(req, b.fornecedorId);
    if (f && !f.active) throw falha(400, "Este fornecedor está fora de uso.", "INVALID_SUPPLIER");
    const emitida = b.emitidaEm || hoje;
    const chegou = b.chegouEm || hoje;
    if (!ehData(emitida) || !ehData(chegou)) throw falha(400, "Confira as datas da compra.", "INVALID_DATE");
    if (emitida > hoje || chegou > hoje) throw falha(400, "A compra entra no estoque quando chega: use uma data até hoje.", "INVALID_DATE");
    const chave = String(b.chave || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (chave && chave.length !== 44) throw falha(400, "A chave da nota tem 44 caracteres.", "INVALID_KEY");
    const nota = limpo(b.nota, 20);
    const serie = limpo(b.serie, 10);

    if (!Array.isArray(b.itens) || !b.itens.length) throw falha(400, "Coloque pelo menos um produto.", "NO_ITEMS");
    if (b.itens.length > MAX_ITENS) throw falha(400, `Uma compra tem no máximo ${MAX_ITENS} itens.`, "TOO_MANY_ITEMS");
    const itens = b.itens.map((i) => {
      const p = produtoDe(req, i?.produtoId);
      if (!p.active) throw falha(409, `${nomeProduto(p)} está fora de uso.`, "PRODUCT_INACTIVE");
      const packs = milli(i.embalagens);
      const qty = packs ? Math.round((packs * p.pack_milli) / 1000) : 0;
      if (!qty || qty > 1_000_000_000) throw falha(400, `Confira a quantidade de ${nomeProduto(p)}.`, "INVALID_QTY");
      const fator = Number(i.fator);
      return { p, packs, qty, ...lerLote(p, i), valor: parte(i.valorCents, nomeProduto(p)), codigo: limpo(i.codigo, 60), fator: fator > 0 && fator <= 1_000_000 ? fator : 1 };
    });
    const soma = itens.reduce((n, i) => n + i.valor, 0);
    const [desconto, frete, imposto, outros] = [parte(b.descontoCents, "desconto"), parte(b.freteCents, "frete"), parte(b.impostoCents, "impostos"), parte(b.outrosCents, "outros custos")];
    const total = soma + frete + imposto + outros - desconto;
    if (total < 0) throw falha(400, "O desconto é maior que a compra.", "INVALID_AMOUNT");
    if (total > 100_000_000) throw falha(400, "Confira o valor da compra.", "INVALID_AMOUNT");
    const custos = dividir(total, itens.map((i) => i.valor));

    const pg = b.pagamento || null;
    let parcelas = [];
    if (pg) {
      if (!total) throw falha(400, "A compra não tem valor para lançar no Financeiro.", "INVALID_AMOUNT");
      if (!FORMAS.includes(pg.method)) throw falha(400, "Escolha a forma de pagamento.", "INVALID_METHOD");
      if (pg.pago) {
        const dia = pg.pagoEm || hoje;
        if (!ehData(dia) || dia > hoje) throw falha(400, "A data do pagamento não pode ser no futuro.", "INVALID_DATE");
        parcelas = [{ vence: dia, valor: total }];
      } else {
        if (!Array.isArray(pg.parcelas) || !pg.parcelas.length || pg.parcelas.length > MAX_PARCELAS) throw falha(400, `Escolha de 1 a ${MAX_PARCELAS} parcelas.`, "INVALID_COUNT");
        parcelas = pg.parcelas.map((x) => {
          const valor = centavos(x?.valorCents);
          if (!valor || !ehData(x?.vence)) throw falha(400, "Confira o valor e o vencimento de cada parcela.", "INVALID_INSTALLMENT");
          return { vence: x.vence, valor };
        }).sort((x, y) => (x.vence < y.vence ? -1 : 1));
        if (parcelas.reduce((n, x) => n + x.valor, 0) !== total) throw falha(400, "A soma das parcelas é diferente do total da compra.", "INSTALLMENTS_MISMATCH");
      }
    }

    const antes = custosAtuais(db, C);
    const ts = agoraIso();
    const id = makeId("cmp");
    transacao(db, () => {
      const repetida = jaLancada(req, { chave, nota, serie, fornecedorId: f?.id });
      if (repetida) throw falha(409, `Esta nota já foi lançada na compra nº ${repetida.n}.`, "DUPLICATE_INVOICE");
      const n = db.prepare("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM stock_purchases WHERE clinic_id = ?").get(C).n;
      db.prepare("INSERT INTO stock_purchases (id, clinic_id, n, supplier_id, nota, serie, chave, emitida_em, chegou_em, itens_cents, desconto_cents, frete_cents, imposto_cents, outros_cents, total_cents, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, C, n, f?.id || null, nota, serie, chave, emitida, chegou, soma, desconto, frete, imposto, outros, total, limpo(b.note, 500), autorDe(req), ts);
      itens.forEach((i, k) => {
        const lote = makeId("lot");
        db.prepare("INSERT INTO stock_lots (id, clinic_id, product_id, supplier_id, lote, validade, received_milli, cost_cents, purchase_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(lote, C, i.p.id, f?.id || null, i.lote, i.validade, i.qty, custos[k], id, ts);
        gravarMovimento(db, req, { id: lote, clinic_id: C, product_id: i.p.id }, "entrada", i.qty, { note: `Compra nº ${n}${nota ? `, nota ${nota}` : ""}` });
        db.prepare("INSERT INTO stock_purchase_items (id, purchase_id, product_id, lot_id, name, packs_milli, valor_cents, custo_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(makeId("cmi"), id, i.p.id, lote, nomeProduto(i.p), i.packs, i.valor, custos[k]);
        // Guarda o código do fornecedor para a próxima nota já vir reconhecida.
        if (f && i.codigo) db.prepare("INSERT INTO stock_supplier_codes (supplier_id, code, product_id, fator) VALUES (?, ?, ?, ?) ON CONFLICT(supplier_id, code) DO UPDATE SET product_id = excluded.product_id, fator = excluded.fator").run(f.id, i.codigo, i.p.id, i.fator);
      });
      const grupo = parcelas.length > 1 ? makeId("ser") : null;
      parcelas.forEach((x, k) => {
        const pagoEm = !pg.pago ? null : x.vence === hoje ? ts : new Date(`${x.vence}T12:00:00-03:00`).toISOString();
        db.prepare(`INSERT INTO transactions (id, clinic_id, supplier_id, purchase_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at, series_id, series_kind, series_freq, series_n, series_total)
          VALUES (?, ?, ?, ?, 'expense', 'estoque', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(makeId("tx"), C, f?.id || null, id, `Compra nº ${n}${nota ? ` · nota ${nota}` : ""}`, x.valor, pg.method, pg.pago ? "paid" : "pending", x.vence, pagoEm, ts, grupo, grupo ? "parcelar" : "", grupo ? "mensal" : "", grupo ? k + 1 : 0, grupo ? parcelas.length : 0);
      });
    });
    audit(db, req, "stock.purchase_created", { meta: { compraId: id, totalCents: total, itens: itens.length } });

    // Só o que é vendido por item no balcão tem preço para rever.
    const depois = custosAtuais(db, C);
    const precos = [...new Map(itens.filter((i) => i.p.unit === "un" && !i.p.tipo && i.valor).map((i) => [i.p.id, i.p])).values()]
      .map((p) => ({ produtoId: p.id, name: nomeProduto(p), custoAntes: Math.round(antes.get(p.id) || 0), custo: Math.round(depois.get(p.id) || 0), preco: p.sale_cents }));
    res.status(201).json({ ...estado(req), compra: detalhe(compraDe(req, id)), precos });
  }));

  /** Cancelar desfaz as entradas e as contas. Lote já usado ou parcela já paga pedem atenção antes. */
  router.post("/compras/:id/cancelar", daGestao((req, res) => {
    const c = compraDe(req, req.params.id);
    transacao(db, () => {
      if (compraDe(req, c.id).cancelled_at) throw falha(409, "Esta compra já foi cancelada.", "ALREADY_CANCELLED");
      const usado = db.prepare(`
        SELECT p.name, p.brand FROM stock_lots l JOIN stock_products p ON p.id = l.product_id
        WHERE l.purchase_id = ? AND EXISTS (SELECT 1 FROM stock_moves m WHERE m.lot_id = l.id AND m.kind != 'entrada' AND m.undone_at IS NULL)`).all(c.id);
      if (usado.length) throw falha(409, `Já houve uso ou venda de: ${usado.map(nomeProduto).join(", ")}. Corrija o saldo com Contar.`, "LOT_IN_USE");
      const pagas = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE purchase_id = ? AND status = 'paid'").get(c.id).n;
      if (pagas && req.body?.cancelarPagas !== true) throw falha(409, "Esta compra já tem pagamento. Confirme para cancelar os pagamentos também.", "HAS_PAYMENTS");
      const [ts, quem] = [agoraIso(), autorDe(req)];
      db.prepare("UPDATE stock_moves SET undone_at = ?, undone_by = ? WHERE undone_at IS NULL AND lot_id IN (SELECT id FROM stock_lots WHERE purchase_id = ?)").run(ts, quem, c.id);
      db.prepare("UPDATE transactions SET status = 'cancelled' WHERE purchase_id = ? AND clinic_id = ?").run(c.id, c.clinic_id);
      db.prepare("UPDATE stock_purchases SET cancelled_at = ?, cancelled_by = ? WHERE id = ?").run(ts, quem, c.id);
    });
    audit(db, req, "stock.purchase_cancelled", { meta: { compraId: c.id, totalCents: c.total_cents } });
    res.json({ ...estado(req), compra: detalhe(compraDe(req, c.id)) });
  }));

  /** Preços de venda revistos depois da compra, e o acréscimo que a clínica usa para sugerir. */
  router.put("/precos", daGestao((req, res) => {
    const pct = Math.round(Number(req.body?.acrescimo));
    if (!(pct >= 0 && pct <= 2000)) throw falha(400, "O acréscimo vai de 0 a 2.000%.", "INVALID_PERCENT");
    const precos = (Array.isArray(req.body?.precos) ? req.body.precos : []).slice(0, MAX_ITENS).map((x) => {
      const p = produtoDe(req, x?.produtoId);
      const v = centavos(x?.precoCents);
      if (!v) throw falha(400, `Confira o preço de ${nomeProduto(p)}.`, "INVALID_AMOUNT");
      if (p.tipo || p.unit !== "un") throw falha(400, "Só dá para vender produto contado por item (un) e que não é injetável.", "NOT_SELLABLE");
      return [v, p];
    });
    transacao(db, () => {
      db.prepare("UPDATE clinics SET acrescimo_venda_pct = ? WHERE id = ?").run(pct, req.clinic.id);
      for (const [v, p] of precos) db.prepare("UPDATE stock_products SET sale_cents = ? WHERE id = ?").run(v, p.id);
    });
    audit(db, req, "stock.prices_updated", { meta: { acrescimo: pct, precos: precos.map(([v, p]) => ({ produtoId: p.id, de: p.sale_cents, para: v })) } });
    res.json(estado(req));
  }));
}

/** Compras de exemplo, para as telas da demonstração não nascerem vazias. */
export function semearCompras(db, clinicId) {
  if (db.prepare("SELECT 1 FROM stock_purchases WHERE clinic_id = ?").get(clinicId)) return;
  const f = db.prepare("SELECT id FROM stock_suppliers WHERE clinic_id = ? AND name = 'Distribuidora Exemplo'").get(clinicId);
  const lotes = f ? db.prepare("SELECT l.*, p.name, p.pack_milli FROM stock_lots l JOIN stock_products p ON p.id = l.product_id WHERE l.supplier_id = ? AND l.purchase_id IS NULL ORDER BY l.rowid").all(f.id) : [];
  if (!lotes.length) return;
  const id = makeId("cmp");
  const hoje = getSaoPauloTodayDateStr();
  const dia = addDaysToDateStr(hoje, -12);
  const total = lotes.reduce((n, l) => n + l.cost_cents, 0);
  const ts = agoraIso();
  db.prepare("INSERT INTO stock_purchases (id, clinic_id, n, supplier_id, nota, serie, emitida_em, chegou_em, itens_cents, total_cents, created_by, created_at) VALUES (?, ?, 1, ?, '1001', '1', ?, ?, ?, ?, 'Clínica de exemplo', ?)").run(id, clinicId, f.id, dia, dia, total, total, ts);
  for (const l of lotes) {
    db.prepare("UPDATE stock_lots SET purchase_id = ? WHERE id = ?").run(id, l.id);
    db.prepare("INSERT INTO stock_purchase_items (id, purchase_id, product_id, lot_id, name, packs_milli, valor_cents, custo_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(makeId("cmi"), id, l.product_id, l.id, l.name, Math.round((l.received_milli * 1000) / l.pack_milli), l.cost_cents, l.cost_cents);
  }
}
