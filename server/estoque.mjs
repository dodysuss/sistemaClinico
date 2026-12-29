/**
 * Estoque: produtos, fornecedores, lotes e movimentos.
 *
 * Cada compra vira um lote, com validade, custo e fornecedor próprios. O saldo é sempre a soma dos movimentos,
 * na unidade de uso (U, mL, mg, un), guardada em milésimos para não perder casa decimal. Nada é apagado:
 * erro se desfaz ou se corrige com uma contagem. Aplicar um mapa de injetáveis dá baixa no lote escolhido; a venda e
 * os materiais do serviço (vendas.mjs) tiram primeiro do lote que vence antes.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { custosAtuais, ensureComprasSchema, montarCompras, semearCompras } from "./compras.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { normalizarCnpj, validCpf } from "./documentos-br.mjs";
import { agoraIso, autorDe, centavos, comErro, digitos, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit, isDemoEnabled } from "./security.mjs";
import { listarKits, salvarKit } from "./vendas.mjs";

const UNIDADES = new Set(["U", "mL", "mg", "un"]);
const TIPOS = new Set(["toxina", "preenchedor", "bioestimulador", "skinbooster", "lipolitico", "fios", "outro"]);
const METODOS = new Set(["pix", "dinheiro", "cartao_credito", "cartao_debito", "transferencia"]);
const DIAS_VENCENDO = 60;

export function ensureEstoqueSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_suppliers (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      doc TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock_products (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      tipo TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'un',
      pack_name TEXT NOT NULL DEFAULT '',
      pack_milli INTEGER NOT NULL DEFAULT 1000,
      min_milli INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stock_products ON stock_products(clinic_id, active);
    CREATE TABLE IF NOT EXISTS stock_lots (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
      supplier_id TEXT DEFAULT NULL REFERENCES stock_suppliers(id) ON DELETE SET NULL,
      lote TEXT NOT NULL DEFAULT '',
      validade TEXT NOT NULL DEFAULT '',
      received_milli INTEGER NOT NULL,
      cost_cents INTEGER NOT NULL DEFAULT 0,
      transaction_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stock_lots ON stock_lots(product_id);
    CREATE TABLE IF NOT EXISTS stock_moves (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
      lot_id TEXT NOT NULL REFERENCES stock_lots(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      qty_milli INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      map_id TEXT DEFAULT NULL,
      patient_id TEXT DEFAULT NULL REFERENCES patients(id) ON DELETE SET NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT DEFAULT NULL,
      undone_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_stock_moves_lot ON stock_moves(lot_id);
    CREATE INDEX IF NOT EXISTS idx_stock_moves_clinic ON stock_moves(clinic_id, created_at);
    CREATE TABLE IF NOT EXISTS sale_kits (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sale_kit_items (
      kit_id TEXT NOT NULL REFERENCES sale_kits(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
      qty INTEGER NOT NULL,
      PRIMARY KEY (kit_id, product_id)
    );
    CREATE TABLE IF NOT EXISTS service_materials (
      service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
      qty_milli INTEGER NOT NULL,
      PRIMARY KEY (service_id, product_id)
    );
  `);
  // Preço de venda no balcão, por item (0 = não é vendido).
  ensureColumn(db, "stock_products", "sale_cents", "INTEGER NOT NULL DEFAULT 0");
  // Preço de custo por unidade de uso (centavos, com fração) que a clínica informou no serviço.
  ensureColumn(db, "service_materials", "cost_unit_cents", "REAL DEFAULT NULL");
  ensureColumn(db, "stock_products", "barcode", "TEXT NOT NULL DEFAULT ''");
  ensureComprasSchema(db);
  ensureColumn(db, "stock_moves", "sale_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "stock_moves", "appointment_id", "TEXT DEFAULT NULL REFERENCES appointments(id) ON DELETE SET NULL");
  db.exec("CREATE INDEX IF NOT EXISTS idx_stock_moves_sale ON stock_moves(sale_id) WHERE sale_id IS NOT NULL");
  db.exec("CREATE INDEX IF NOT EXISTS idx_stock_moves_appt ON stock_moves(appointment_id) WHERE appointment_id IS NOT NULL");
}

/** "2,5" → 2500 milésimos; null se não for número entre 0 e 1 milhão. */
const milli = (v) => {
  const t = String(v ?? "").trim().replace(",", ".");
  const n = t === "" ? NaN : Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 1000) : null;
};
const numero = (m) => m / 1000;
const texto = (m) => numero(m).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const mesValido = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));

/** Produto com validade "2027-03" vale até o fim de março. */
export function situacaoValidade(validade, hoje = getSaoPauloTodayDateStr()) {
  if (!validade) return "ok";
  if (validade < hoje.slice(0, 7)) return "vencido";
  const [a, m] = validade.split("-").map(Number);
  const ultimoDia = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return ultimoDia <= addDaysToDateStr(hoje, DIAS_VENCENDO) ? "vencendo" : "ok";
}

export const SQL_LOTES = `
  SELECT l.*, s.name AS supplier_name, p.name AS product_name, p.brand, p.tipo, p.unit, p.active AS product_active,
         COALESCE((SELECT SUM(m.qty_milli) FROM stock_moves m WHERE m.lot_id = l.id AND m.undone_at IS NULL), 0) AS saldo
  FROM stock_lots l
  JOIN stock_products p ON p.id = l.product_id
  LEFT JOIN stock_suppliers s ON s.id = l.supplier_id
`;
const loteDaClinica = (db, clinicId, id) => db.prepare(`${SQL_LOTES} WHERE l.id = ? AND l.clinic_id = ?`).get(String(id || ""), clinicId);
export const nomeProduto = (p) => [p.product_name ?? p.name, p.brand].filter(Boolean).join(" · ");

function gravarMovimento(db, req, lote, kind, qty, extra = {}) {
  const id = makeId("stm");
  db.prepare("INSERT INTO stock_moves (id, clinic_id, product_id, lot_id, kind, qty_milli, note, map_id, patient_id, sale_id, appointment_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, lote.clinic_id, lote.product_id, lote.id, kind, qty, extra.note || "", extra.mapId || null, extra.patientId || null, extra.saleId || null, extra.appointmentId || null, autorDe(req), agoraIso());
  return id;
}

/* ---------- Baixa sem escolher o lote (venda e materiais do serviço) ---------- */
const lotesValidos = (db, produtoId) =>
  db.prepare(`${SQL_LOTES} WHERE l.product_id = ? ORDER BY (l.validade = ''), l.validade, l.created_at`).all(produtoId).filter((l) => situacaoValidade(l.validade) !== "vencido");
/** Saldo que pode sair, em milésimos: lote vencido não conta. */
export const disponivelDe = (db, produtoId) => lotesValidos(db, produtoId).reduce((n, l) => n + l.saldo, 0);

/**
 * Tira do lote que vence primeiro e passa para o próximo. Faltando saldo, recusa; com `podeFaltar`, o que falta deixa
 * o lote mais novo negativo, para a contagem acertar depois. Chamar dentro de uma transação.
 */
export function baixarFefo(db, req, produtoId, qty, kind, { podeFaltar = false, ...extra } = {}) {
  const lotes = lotesValidos(db, produtoId);
  const p = db.prepare("SELECT * FROM stock_products WHERE id = ?").get(produtoId);
  const tem = Math.max(0, lotes.reduce((n, l) => n + l.saldo, 0));
  if (qty > tem && !podeFaltar) throw falha(409, `${nomeProduto(p)}: o estoque tem ${texto(tem)} e a venda pede ${texto(qty)}.`, "INSUFFICIENT_STOCK");
  const sai = new Map();
  let falta = qty;
  for (const l of lotes) {
    const tira = Math.min(falta, Math.max(0, l.saldo));
    if (tira) sai.set(l, tira);
    falta -= tira;
  }
  if (falta > 0) {
    let l = lotes.reduce((a, b) => (!a || b.created_at > a.created_at ? b : a), null);
    if (!l) {
      l = { id: makeId("lot"), clinic_id: p.clinic_id, product_id: p.id };
      db.prepare("INSERT INTO stock_lots (id, clinic_id, product_id, received_milli, created_at) VALUES (?, ?, ?, 0, ?)").run(l.id, p.clinic_id, p.id, agoraIso());
    }
    sai.set(l, (sai.get(l) || 0) + falta);
  }
  for (const [l, n] of sai) gravarMovimento(db, req, l, kind, -n, extra);
}

/** Volta todas as baixas de uma venda ou de um atendimento. */
export function desfazerMovimentos(db, req, coluna, id) {
  if (!["sale_id", "appointment_id"].includes(coluna)) throw falha(500);
  db.prepare(`UPDATE stock_moves SET undone_at = ?, undone_by = ? WHERE ${coluna} = ? AND clinic_id = ? AND undone_at IS NULL`).run(agoraIso(), autorDe(req), id, req.clinic.id);
}

/* ---------- Ligação com o mapa de injetáveis ---------- */

/** Ponto com lote do estoque: produto, lote, validade e unidade vêm do cadastro, não do que foi digitado. */
export function completarComEstoque(db, clinicId, pontos) {
  const vistos = new Map();
  return pontos.map((p, i) => {
    if (!p.loteId) return p;
    if (!vistos.has(p.loteId)) vistos.set(p.loteId, loteDaClinica(db, clinicId, p.loteId));
    const l = vistos.get(p.loteId);
    if (!l) throw falha(400, `O lote do ponto ${i + 1} não está no estoque desta clínica.`, "INVALID_LOT");
    return { ...p, tipo: l.tipo || p.tipo, produto: nomeProduto(l).slice(0, 120), unidade: l.unit, lote: l.lote, validade: l.validade };
  });
}

/**
 * Baixa do que foi aplicado. O prontuário precisa registrar o que aconteceu de verdade, então falta de saldo ou
 * lote vencido não impede: avisa e pede confirmação. Chamar dentro de uma transação.
 */
export function baixarMapa(db, req, mapa, pontos, confirmado) {
  const porLote = new Map();
  for (const p of pontos) if (p.loteId && p.dose) porLote.set(p.loteId, (porLote.get(p.loteId) || 0) + Math.round(p.dose * 1000));
  const avisos = [];
  const baixas = [...porLote].map(([id, qty]) => {
    const l = loteDaClinica(db, mapa.clinic_id, id);
    if (!l) throw falha(409, "Um dos lotes não está mais no estoque. Escolha outro.", "INVALID_LOT");
    const nome = `${nomeProduto(l)}${l.lote ? `, lote ${l.lote}` : ""}`;
    if (situacaoValidade(l.validade) === "vencido") avisos.push(`${nome}: a validade já passou.`);
    if (qty > l.saldo) avisos.push(`${nome}: o estoque tem ${texto(l.saldo)} ${l.unit} e o mapa usa ${texto(qty)} ${l.unit}.`);
    return { l, qty };
  });
  if (avisos.length && !confirmado) throw falha(409, avisos.join("\n"), "STOCK_CONFIRM");
  for (const { l, qty } of baixas) gravarMovimento(db, req, l, "aplicacao", -qty, { mapId: mapa.id, patientId: mapa.patient_id, note: avisos.length ? "Confirmado com aviso" : "" });
  return baixas.length;
}

/* ---------- Clínica de exemplo ---------- */
function semearExemplo(db) {
  const C = "cli_helena";
  if (!isDemoEnabled() || !db.prepare("SELECT 1 FROM clinics WHERE id = ?").get(C) || db.prepare("SELECT 1 FROM stock_products WHERE clinic_id = ?").get(C)) return;
  const hoje = getSaoPauloTodayDateStr();
  const mes = (dias) => addDaysToDateStr(hoje, dias).slice(0, 7);
  const req = { user: { name: "Clínica de exemplo" } };
  transacao(db, () => {
    const forn = makeId("for");
    db.prepare("INSERT INTO stock_suppliers (id, clinic_id, name, created_at) VALUES (?, ?, 'Distribuidora Exemplo', ?)").run(forn, C, agoraIso());
    const ids = [];
    for (const [name, tipo, unit, pack, porPack, min, packs, lote, validade, custo, venda = 0] of [
      ["Toxina botulínica 100 U (exemplo)", "toxina", "U", "frasco", 100, 100, 3, "EX-T01", mes(300), 210000],
      ["Ácido hialurônico 1 mL (exemplo)", "preenchedor", "mL", "seringa", 1, 4, 2, "EX-H07", mes(400), 90000],
      ["Bioestimulador 5 mL (exemplo)", "bioestimulador", "mL", "frasco", 5, 5, 2, "EX-B03", mes(25), 120000],
      ["Luva de procedimento (exemplo)", "", "un", "caixa", 100, 100, 4, "", "", 14000],
      ["Protetor solar FPS 50 (exemplo)", "", "un", "", 1, 3, 12, "EX-P50", mes(500), 60000, 8900],
      ["Sabonete facial (exemplo)", "", "un", "", 1, 3, 10, "EX-S01", mes(450), 25000, 4900],
    ]) {
      const pid = makeId("prd");
      const lid = makeId("lot");
      const qty = packs * porPack * 1000;
      db.prepare("INSERT INTO stock_products (id, clinic_id, name, tipo, unit, pack_name, pack_milli, min_milli, sale_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(pid, C, name, tipo, unit, pack, porPack * 1000, min * 1000, venda, agoraIso());
      ids.push(pid);
      db.prepare("INSERT INTO stock_lots (id, clinic_id, product_id, supplier_id, lote, validade, received_milli, cost_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(lid, C, pid, forn, lote, validade, qty, custo, agoraIso());
      gravarMovimento(db, req, { id: lid, clinic_id: C, product_id: pid }, "entrada", qty);
    }
    const kit = makeId("kit");
    db.prepare("INSERT INTO sale_kits (id, clinic_id, name, price_cents, created_at) VALUES (?, ?, 'Kit cuidado diário (exemplo)', 11900, ?)").run(kit, C, agoraIso());
    for (const p of ids.slice(4)) db.prepare("INSERT INTO sale_kit_items (kit_id, product_id, qty) VALUES (?, ?, 1)").run(kit, p);
    db.prepare("INSERT INTO service_materials (service_id, product_id, qty_milli) SELECT id, ?, 2000 FROM services WHERE id = 'srv_limpeza_pele' AND clinic_id = ?").run(ids[3], C);
    semearCompras(db, C);
  });
}

export function createEstoqueRouter(db) {
  ensureEstoqueSchema(db);
  semearExemplo(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("estoque");
  const soGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "Só a gestão faz isso no estoque.", "ROLE_FORBIDDEN");
  };
  const produtoDe = (req, id) => {
    const p = db.prepare("SELECT * FROM stock_products WHERE id = ? AND clinic_id = ?").get(String(id || ""), req.clinic.id);
    if (!p) throw falha(404, "Produto não encontrado.", "NOT_FOUND");
    return p;
  };
  const fornecedorDe = (req, id) => {
    if (!id) return null;
    const f = db.prepare("SELECT * FROM stock_suppliers WHERE id = ? AND clinic_id = ?").get(String(id), req.clinic.id);
    if (!f) throw falha(400, "Fornecedor não encontrado.", "INVALID_SUPPLIER");
    return f;
  };
  const loteDe = (req, id) => {
    const l = loteDaClinica(db, req.clinic.id, id);
    if (!l) throw falha(404, "Lote não encontrado.", "NOT_FOUND");
    return l;
  };

  /** Custos e contatos de fornecedor são da gestão. */
  const estado = (req) => {
    const gestao = hasAccess(req);
    const hoje = getSaoPauloTodayDateStr();
    const custos = gestao ? custosAtuais(db, req.clinic.id) : null;
    const lotes = db.prepare(`${SQL_LOTES} WHERE l.clinic_id = ? ORDER BY (l.validade = ''), l.validade, l.created_at`).all(req.clinic.id);
    const custoDe = (l) => Math.round((Math.max(0, l.saldo) * l.cost_cents) / Math.max(1, l.received_milli));
    const produtos = db.prepare("SELECT * FROM stock_products WHERE clinic_id = ? ORDER BY active DESC, name COLLATE NOCASE").all(req.clinic.id).map((p) => {
      const meus = lotes.filter((l) => l.product_id === p.id && l.saldo !== 0);
      const saldo = meus.reduce((n, l) => n + l.saldo, 0);
      // Lote vencido não conta como disponível: o aviso de estoque baixo precisa aparecer.
      const util = meus.filter((l) => situacaoValidade(l.validade, hoje) !== "vencido").reduce((n, l) => n + l.saldo, 0);
      return {
        id: p.id,
        name: p.name,
        brand: p.brand,
        categoria: p.category,
        tipo: p.tipo,
        unit: p.unit,
        packName: p.pack_name,
        packSize: numero(p.pack_milli),
        minimo: numero(p.min_milli),
        active: p.active === 1,
        precoVenda: p.sale_cents,
        codigo: p.barcode,
        saldo: numero(saldo),
        baixo: p.active === 1 && p.min_milli > 0 && util <= p.min_milli,
        lotes: meus.map((l) => ({
          id: l.id,
          lote: l.lote,
          validade: l.validade,
          situacao: l.saldo > 0 ? situacaoValidade(l.validade, hoje) : "ok",
          saldo: numero(l.saldo),
          fornecedor: l.supplier_name || "",
          ...(gestao ? { valorCents: custoDe(l) } : {}),
        })),
        ...(gestao ? { custoUn: custos.get(p.id) || 0, valorCents: meus.reduce((n, l) => n + custoDe(l), 0) } : {}),
      };
    });
    return {
      produtos,
      kits: listarKits(db, req.clinic.id),
      fornecedores: db.prepare(`
        SELECT f.*, COUNT(c.id) AS compras, COALESCE(SUM(c.total_cents), 0) AS comprado, MAX(c.emitida_em) AS ultima
        FROM stock_suppliers f LEFT JOIN stock_purchases c ON c.supplier_id = f.id AND c.cancelled_at IS NULL
        WHERE f.clinic_id = ? GROUP BY f.id ORDER BY f.active DESC, f.name COLLATE NOCASE`).all(req.clinic.id).map((f) => ({
        id: f.id,
        name: f.name,
        active: f.active === 1,
        ...(gestao ? { doc: f.doc, phone: f.phone, email: f.email, note: f.note, razao: f.razao, ie: f.ie, im: f.im, contato: f.contato, site: f.site, endereco: safeJsonParse(f.address_json, {}), compras: f.compras, compradoCents: f.comprado, ultimaCompra: f.ultima } : {}),
      })),
      ...(gestao ? { valorCents: produtos.reduce((n, p) => n + p.valorCents, 0), acrescimo: db.prepare("SELECT acrescimo_venda_pct AS v FROM clinics WHERE id = ?").get(req.clinic.id).v } : {}),
    };
  };

  router.get("/", rota((req, res) => res.json(estado(req))));

  router.get("/movimentos", rota((req, res) => {
    const filtro = req.query.loteId ? ["m.lot_id = ?", loteDe(req, req.query.loteId).id] : req.query.produtoId ? ["m.product_id = ?", produtoDe(req, req.query.produtoId).id] : ["1 = ?", 1];
    const rows = db.prepare(`
      SELECT m.*, l.lote, l.cost_cents, l.purchase_id, p.name AS product_name, p.brand, p.unit, pa.name AS patient_name
      FROM stock_moves m JOIN stock_lots l ON l.id = m.lot_id JOIN stock_products p ON p.id = m.product_id
      LEFT JOIN patients pa ON pa.id = m.patient_id
      WHERE m.clinic_id = ? AND ${filtro[0]} ORDER BY m.created_at DESC, m.rowid DESC LIMIT 200
    `).all(req.clinic.id, filtro[1]);
    const gestao = hasAccess(req);
    res.json({
      movimentos: rows.map((m) => ({
        id: m.id,
        kind: m.kind,
        qty: numero(m.qty_milli),
        unit: m.unit,
        produto: nomeProduto(m),
        lote: m.lote,
        note: m.note,
        por: m.created_by,
        em: m.created_at,
        desfeito: Boolean(m.undone_at),
        // Quem recebeu cada lote: serve para avisar os pacientes se o fabricante recolher o produto.
        ...(gestao ? { paciente: m.patient_name || "", podeDesfazer: !m.undone_at && !["aplicacao", "venda"].includes(m.kind) && !(m.kind === "entrada" && m.purchase_id), ...(m.kind === "entrada" ? { custoCents: m.cost_cents } : {}) } : {}),
      })),
    });
  }));

  /* ---------- Cadastros (gestão) ---------- */
  const lerProduto = (req, atual) => {
    const b = req.body || {};
    const name = limpo(b.name, 100);
    if (name.length < 2) throw falha(400, "Escreva o nome do produto.", "INVALID_NAME");
    const brand = limpo(b.brand, 60);
    const unit = String(b.unit || "");
    if (!UNIDADES.has(unit)) throw falha(400, "Escolha a unidade de uso.", "INVALID_UNIT");
    if (atual && unit !== atual.unit && db.prepare("SELECT 1 FROM stock_lots WHERE product_id = ?").get(atual.id)) throw falha(409, "Este produto já tem entradas nessa unidade. Cadastre outro produto para usar outra unidade.", "UNIT_IN_USE");
    const pack = milli(b.packSize ?? 1);
    if (!pack) throw falha(400, "Digite quanto vem em cada embalagem.", "INVALID_PACK");
    const min = milli(b.minimo || 0);
    if (min === null) throw falha(400, "Confira o estoque mínimo.", "INVALID_MIN");
    const igual = db.prepare("SELECT id FROM stock_products WHERE clinic_id = ? AND lower(name) = lower(?) AND lower(brand) = lower(?) AND id != ?").get(req.clinic.id, name, brand, atual?.id || "");
    if (igual) throw falha(409, "Já existe um produto com este nome e marca.", "PRODUCT_EXISTS");
    const tipo = TIPOS.has(b.tipo) ? b.tipo : "";
    const venda = b.precoVenda === undefined ? atual?.sale_cents || 0 : centavos(b.precoVenda || 0);
    if (venda === null) throw falha(400, "Confira o preço de venda.", "INVALID_AMOUNT");
    if (venda && (tipo || unit !== "un")) throw falha(400, "Só dá para vender produto contado por item (un) e que não é injetável.", "NOT_SELLABLE");
    const codigo = b.codigo === undefined ? atual?.barcode || "" : limpo(b.codigo, 40);
    if (codigo && db.prepare("SELECT 1 FROM stock_products WHERE clinic_id = ? AND barcode = ? AND id != ?").get(req.clinic.id, codigo, atual?.id || "")) throw falha(409, "Outro produto já usa este código de barras.", "BARCODE_EXISTS");
    const categoria = b.categoria === undefined ? atual?.category || "" : limpo(b.categoria, 60);
    return [name, brand, categoria, tipo, unit, limpo(b.packName, 30), pack, min, venda, codigo, b.active === false ? 0 : 1];
  };
  router.post("/produtos", rota((req, res) => {
    soGestao(req);
    const v = lerProduto(req, null);
    const id = makeId("prd");
    db.prepare("INSERT INTO stock_products (name, brand, category, tipo, unit, pack_name, pack_milli, min_milli, sale_cents, barcode, active, id, clinic_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(...v, id, req.clinic.id, agoraIso());
    audit(db, req, "stock.product_created", { meta: { produtoId: id } });
    res.status(201).json({ id, ...estado(req) });
  }));
  router.put("/produtos/:id", rota((req, res) => {
    soGestao(req);
    const p = produtoDe(req, req.params.id);
    db.prepare("UPDATE stock_products SET name = ?, brand = ?, category = ?, tipo = ?, unit = ?, pack_name = ?, pack_milli = ?, min_milli = ?, sale_cents = ?, barcode = ?, active = ? WHERE id = ?").run(...lerProduto(req, p), p.id);
    audit(db, req, "stock.product_updated", { meta: { produtoId: p.id } });
    res.json({ id: p.id, ...estado(req) });
  }));

  for (const [metodo, url] of [["post", "/kits"], ["put", "/kits/:id"]]) {
    router[metodo](url, rota((req, res) => {
      soGestao(req);
      const id = salvarKit(db, req.clinic.id, req.params.id, req.body);
      audit(db, req, "stock.kit_saved", { meta: { kitId: id } });
      res.status(metodo === "post" ? 201 : 200).json({ id, ...estado(req) });
    }));
  }

  const CAMPOS_FORN = ["name", "doc", "phone", "email", "note", "razao", "ie", "im", "contato", "site", "address_json", "active"];
  const lerFornecedor = (req, atual) => {
    const b = req.body || {};
    const name = limpo(b.name, 120);
    if (name.length < 2) throw falha(400, "Escreva o nome do fornecedor.", "INVALID_NAME");
    const doc = String(b.doc || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    // Documento antigo que não confere continua como estava até alguém mexer nele.
    if (doc && doc !== atual?.doc) {
      if (!(doc.length === 11 ? validCpf(doc) : normalizarCnpj(doc))) throw falha(400, "Confira o CNPJ ou CPF.", "INVALID_DOC");
      const igual = db.prepare("SELECT name FROM stock_suppliers WHERE clinic_id = ? AND doc = ? AND id != ?").get(req.clinic.id, doc, atual?.id || "");
      if (igual) throw falha(409, `Este documento já é de ${igual.name}.`, "SUPPLIER_EXISTS");
    }
    const t = (campo, max) => (b[campo] === undefined ? atual?.[campo] || "" : limpo(b[campo], max));
    const e = b.endereco;
    const endereco = e === undefined ? atual?.address_json || "" : JSON.stringify({ cep: digitos(e?.cep).slice(0, 8), rua: limpo(e?.rua, 120), numero: limpo(e?.numero, 20), complemento: limpo(e?.complemento, 60), bairro: limpo(e?.bairro, 80), cidade: limpo(e?.cidade, 80), uf: limpo(e?.uf, 2).toUpperCase() });
    return [name, doc, digitos(b.phone).slice(0, 15), limpo(b.email, 160), limpo(b.note, 400), t("razao", 160), t("ie", 20), t("im", 20), t("contato", 120), t("site", 160), endereco, b.active === false ? 0 : 1];
  };
  router.post("/fornecedores", rota((req, res) => {
    soGestao(req);
    const id = makeId("for");
    db.prepare(`INSERT INTO stock_suppliers (${CAMPOS_FORN.join(", ")}, id, clinic_id, created_at) VALUES (${CAMPOS_FORN.map(() => "?").join(", ")}, ?, ?, ?)`).run(...lerFornecedor(req, null), id, req.clinic.id, agoraIso());
    audit(db, req, "stock.supplier_created", { meta: { fornecedorId: id } });
    res.status(201).json({ id, ...estado(req) });
  }));
  router.put("/fornecedores/:id", rota((req, res) => {
    soGestao(req);
    const f = fornecedorDe(req, req.params.id);
    db.prepare(`UPDATE stock_suppliers SET ${CAMPOS_FORN.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).run(...lerFornecedor(req, f), f.id);
    audit(db, req, "stock.supplier_updated", { meta: { fornecedorId: f.id } });
    res.json({ id: f.id, ...estado(req) });
  }));

  // Lote e validade são opcionais, também nos injetáveis. Sem validade, o sistema não tem como avisar do vencimento.
  const lerLote = (p, b) => {
    const lote = limpo(b.lote, 60);
    const validade = String(b.validade || "");
    if (validade && !mesValido(validade)) throw falha(400, `${nomeProduto(p)}: confira o mês e o ano da validade.`, "INVALID_EXPIRY");
    return { lote, validade };
  };
  montarCompras(router, db, { rota, soGestao, produtoDe, fornecedorDe, estado, milli, lerLote, gravarMovimento, nomeProduto });

  /* ---------- Movimentos ---------- */
  /** Entrada: a recepção recebe a mercadoria; valor e lançamento no financeiro são da gestão. */
  router.post("/entradas", rota((req, res) => {
    if (!hasAccess(req, "recepcao")) throw falha(403, "A entrada é da recepção ou da gestão.", "ROLE_FORBIDDEN");
    const b = req.body || {};
    const p = produtoDe(req, b.produtoId);
    if (!p.active) throw falha(409, "Este produto está desativado.", "PRODUCT_INACTIVE");
    const packs = milli(b.embalagens);
    if (!packs) throw falha(400, "Digite quantas embalagens chegaram.", "INVALID_QTY");
    const qty = Math.round((packs * p.pack_milli) / 1000);
    if (!qty || qty > 1_000_000_000) throw falha(400, "Confira a quantidade.", "INVALID_QTY");
    const { lote, validade } = lerLote(p, b);
    const f = fornecedorDe(req, b.fornecedorId);
    const gestao = hasAccess(req);
    if (!gestao && (b.totalCents || b.pagamento)) throw falha(403, "O valor da compra é lançado pela gestão.", "ROLE_FORBIDDEN");
    const total = b.totalCents === undefined || b.totalCents === null ? 0 : centavos(b.totalCents);
    if (total === null) throw falha(400, "Confira o valor da compra.", "INVALID_AMOUNT");
    const pg = b.pagamento || null;
    if (pg) {
      if (!total) throw falha(400, "Digite o valor da compra para lançar no financeiro.", "INVALID_AMOUNT");
      if (!METODOS.has(pg.method)) throw falha(400, "Forma de pagamento inválida.", "INVALID_METHOD");
      if (!pg.pago && !ehData(pg.vence)) throw falha(400, "Escolha a data de vencimento.", "INVALID_DATE");
    }
    const ts = agoraIso();
    const id = makeId("lot");
    transacao(db, () => {
      let tx = null;
      if (pg) {
        tx = makeId("tx");
        db.prepare("INSERT INTO transactions (id, clinic_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at) VALUES (?, ?, 'expense', 'estoque', ?, ?, ?, ?, ?, ?, ?)")
          .run(tx, req.clinic.id, limpo(`Compra: ${nomeProduto(p)}${f ? ` (${f.name})` : ""}`, 200), total, pg.method, pg.pago ? "paid" : "pending", pg.pago ? getSaoPauloTodayDateStr() : pg.vence, pg.pago ? ts : null, ts);
      }
      db.prepare("INSERT INTO stock_lots (id, clinic_id, product_id, supplier_id, lote, validade, received_milli, cost_cents, transaction_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, req.clinic.id, p.id, f?.id || null, lote, validade, qty, total, tx, ts);
      gravarMovimento(db, req, { id, clinic_id: req.clinic.id, product_id: p.id }, "entrada", qty, { note: limpo(b.note, 200) });
    });
    audit(db, req, "stock.in", { meta: { loteId: id, produtoId: p.id, qty: numero(qty) } });
    res.status(201).json(estado(req));
  }));

  /** Saída manual: uso no atendimento (luva, anestésico) ou perda (quebrou, venceu, sobrou no frasco). */
  router.post("/saidas", rota((req, res) => {
    const b = req.body || {};
    if (!["uso", "perda"].includes(b.kind)) throw falha(400, "Escolha uso ou perda.", "INVALID_KIND");
    const qty = milli(b.qty);
    if (!qty) throw falha(400, "Digite a quantidade.", "INVALID_QTY");
    const note = limpo(b.note, 200);
    if (b.kind === "perda" && !note) throw falha(400, "Escreva o motivo da perda.", "NOTE_REQUIRED");
    const l = transacao(db, () => {
      const x = loteDe(req, b.loteId);
      if (qty > x.saldo) throw falha(409, `Este lote tem só ${texto(Math.max(0, x.saldo))} ${x.unit}.`, "INSUFFICIENT_STOCK");
      gravarMovimento(db, req, x, b.kind, -qty, { note });
      return x;
    });
    audit(db, req, "stock.out", { meta: { loteId: l.id, kind: b.kind, qty: numero(qty) } });
    res.status(201).json(estado(req));
  }));

  /** Contagem: o saldo passa a ser o que foi contado, com o motivo registrado. */
  router.post("/contagens", rota((req, res) => {
    soGestao(req);
    const contado = milli(req.body?.contado);
    if (contado === null) throw falha(400, "Digite quanto você contou.", "INVALID_QTY");
    const note = limpo(req.body?.note, 200);
    const l = transacao(db, () => {
      const x = loteDe(req, req.body?.loteId);
      if (contado === x.saldo) throw falha(409, "O saldo já é esse. Nada para corrigir.", "NO_CHANGE");
      if (!note) throw falha(400, "Escreva o motivo da diferença.", "NOTE_REQUIRED");
      gravarMovimento(db, req, x, "contagem", contado - x.saldo, { note });
      return x;
    });
    audit(db, req, "stock.count", { meta: { loteId: l.id, de: numero(l.saldo), para: numero(contado) } });
    res.status(201).json(estado(req));
  }));

  router.post("/movimentos/:id/desfazer", rota((req, res) => {
    soGestao(req);
    transacao(db, () => {
      const m = db.prepare("SELECT * FROM stock_moves WHERE id = ? AND clinic_id = ? AND undone_at IS NULL").get(req.params.id, req.clinic.id);
      if (!m) throw falha(404, "Movimento não encontrado.", "NOT_FOUND");
      if (m.kind === "aplicacao") throw falha(409, "Esta baixa faz parte do prontuário. Se o saldo está errado, use Contar.", "MAP_APPLIED");
      if (m.kind === "venda") throw falha(409, "Esta saída é de uma venda. Desfaça a venda no Caixa.", "SALE_MOVE");
      const l = loteDe(req, m.lot_id);
      if (m.kind === "entrada") {
        if (l.purchase_id) throw falha(409, "Esta entrada é de uma compra. Cancele a compra em Estoque > Compras.", "PURCHASE_MOVE");
        if (db.prepare("SELECT 1 FROM stock_moves WHERE lot_id = ? AND id != ? AND undone_at IS NULL").get(l.id, m.id)) throw falha(409, "Este lote já foi usado. Corrija o saldo com Contar.", "LOT_IN_USE");
        if (l.transaction_id) db.prepare("UPDATE transactions SET status = 'cancelled' WHERE id = ? AND clinic_id = ?").run(l.transaction_id, req.clinic.id);
      } else if (l.saldo - m.qty_milli < 0) throw falha(409, "Desfazer deixaria o lote negativo.", "INSUFFICIENT_STOCK");
      db.prepare("UPDATE stock_moves SET undone_at = ?, undone_by = ? WHERE id = ?").run(agoraIso(), autorDe(req), m.id);
    });
    audit(db, req, "stock.undone", { meta: { movimentoId: req.params.id } });
    res.json(estado(req));
  }));

  return router;
}
