/**
 * Venda de produtos e kits no balcão, e materiais que cada serviço gasta.
 *
 * A venda acontece dentro do caixa aberto: gera um recebimento por forma de pagamento e baixa o estoque pelo lote que
 * vence primeiro, tudo ou nada. Desfazer devolve o dinheiro e o produto juntos.
 * Materiais do serviço: concluir o atendimento dá a baixa sozinho; tirar de concluído devolve. Injetável fica de fora,
 * porque a baixa dele é pelo mapa do paciente.
 */
import { ensureColumn, makeId } from "./db.mjs";
import { baixarFefo, desfazerMovimentos, disponivelDe, nomeProduto } from "./estoque.mjs";
import { agoraIso, autorDe, centavos, falha, limpo, pacienteDe, transacao } from "./rotas-util.mjs";
import { getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";

const METODOS = new Set(["pix", "dinheiro", "cartao_credito", "cartao_debito", "transferencia"]);

export function ensureVendasSchema(db) {
  ensureColumn(db, "cash_moves", "sale_id", "TEXT DEFAULT NULL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT DEFAULT NULL REFERENCES patients(id) ON DELETE SET NULL,
      gross_cents INTEGER NOT NULL,
      discount_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT DEFAULT NULL,
      undone_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_sales_clinic ON sales(clinic_id, created_at);
    CREATE TABLE IF NOT EXISTS sale_items (
      id TEXT PRIMARY KEY,
      sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      ref_id TEXT NOT NULL,
      name TEXT NOT NULL,
      qty INTEGER NOT NULL,
      unit_cents INTEGER NOT NULL,
      net_cents INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sale_items ON sale_items(sale_id);
  `);
}

/* ---------- Catálogo e kits ---------- */
const itensDoKit = (db, kitId) =>
  db.prepare("SELECT i.product_id, i.qty, p.name, p.brand, p.active, p.unit, p.tipo FROM sale_kit_items i JOIN stock_products p ON p.id = i.product_id WHERE i.kit_id = ? ORDER BY i.rowid").all(kitId);
/** Balcão vende por item inteiro; injetável é aplicado, não vendido. */
const vendavel = (p) => p.active === 1 && p.unit === "un" && !p.tipo;

export const listarKits = (db, clinicId) =>
  db.prepare("SELECT * FROM sale_kits WHERE clinic_id = ? ORDER BY active DESC, name COLLATE NOCASE").all(clinicId).map((k) => ({
    id: k.id,
    name: k.name,
    preco: k.price_cents,
    active: k.active === 1,
    itens: itensDoKit(db, k.id).map((i) => ({ produtoId: i.product_id, qty: i.qty, nome: nomeProduto(i), emUso: vendavel(i) })),
  }));

/** O que dá para vender agora, com quantos ainda tem (lote vencido não conta). */
export function catalogo(db, clinicId) {
  const tem = new Map();
  const itensDe = (id) => {
    if (!tem.has(id)) tem.set(id, Math.max(0, Math.floor(disponivelDe(db, id) / 1000)));
    return tem.get(id);
  };
  return {
    produtos: db.prepare("SELECT * FROM stock_products WHERE clinic_id = ? AND active = 1 AND sale_cents > 0 AND unit = 'un' AND tipo = '' ORDER BY name COLLATE NOCASE").all(clinicId)
      .map((p) => ({ id: p.id, name: nomeProduto(p), codigo: p.barcode, preco: p.sale_cents, tem: itensDe(p.id) })),
    kits: listarKits(db, clinicId).filter((k) => k.active && k.itens.length && k.itens.every((i) => i.emUso))
      .map((k) => ({ id: k.id, name: k.name, preco: k.preco, itens: k.itens.map(({ produtoId, qty, nome }) => ({ produtoId, qty, nome })), tem: Math.min(...k.itens.map((i) => Math.floor(itensDe(i.produtoId) / i.qty))) })),
  };
}

const inteiro = (v, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
};

export function salvarKit(db, clinicId, id, b = {}) {
  const atual = id ? db.prepare("SELECT * FROM sale_kits WHERE id = ? AND clinic_id = ?").get(id, clinicId) : null;
  if (id && !atual) throw falha(404, "Kit não encontrado.", "NOT_FOUND");
  const name = limpo(b.name, 100);
  if (name.length < 2) throw falha(400, "Escreva o nome do kit.", "INVALID_NAME");
  if (db.prepare("SELECT 1 FROM sale_kits WHERE clinic_id = ? AND lower(name) = lower(?) AND id != ?").get(clinicId, name, id || "")) throw falha(409, "Já existe um kit com este nome.", "KIT_EXISTS");
  const preco = centavos(b.preco, 100_000_000);
  if (!preco) throw falha(400, "Digite o preço do kit.", "INVALID_AMOUNT");
  const itens = Array.isArray(b.itens) ? b.itens.slice(0, 31) : [];
  if (!itens.length || itens.length > 30) throw falha(400, "Escolha de 1 a 30 produtos para o kit.", "INVALID_ITEMS");
  const vistos = new Set();
  const lidos = itens.map((i) => {
    const p = db.prepare("SELECT * FROM stock_products WHERE id = ? AND clinic_id = ?").get(String(i?.produtoId || ""), clinicId);
    if (!p || !vendavel(p)) throw falha(400, "Um kit leva só produtos em uso, contados por item e que não são injetáveis.", "INVALID_PRODUCT");
    if (vistos.has(p.id)) throw falha(400, "O mesmo produto aparece duas vezes. Ajuste a quantidade.", "DUPLICATE_ITEM");
    vistos.add(p.id);
    const qty = inteiro(i.qty, 999);
    if (!qty) throw falha(400, "Confira as quantidades do kit.", "INVALID_QTY");
    return [p.id, qty];
  });
  const kitId = atual?.id || makeId("kit");
  transacao(db, () => {
    if (atual) db.prepare("UPDATE sale_kits SET name = ?, price_cents = ?, active = ? WHERE id = ?").run(name, preco, b.active === false ? 0 : 1, kitId);
    else db.prepare("INSERT INTO sale_kits (id, clinic_id, name, price_cents, active, created_at) VALUES (?, ?, ?, ?, 1, ?)").run(kitId, clinicId, name, preco, agoraIso());
    db.prepare("DELETE FROM sale_kit_items WHERE kit_id = ?").run(kitId);
    for (const [p, q] of lidos) db.prepare("INSERT INTO sale_kit_items (kit_id, product_id, qty) VALUES (?, ?, ?)").run(kitId, p, q);
  });
  return kitId;
}

/* ---------- Venda ---------- */
export function vender(db, req, sessao, b = {}) {
  const clinicId = req.clinic.id;
  const pedido = Array.isArray(b.itens) ? b.itens : [];
  if (!pedido.length || pedido.length > 50) throw falha(400, "Escolha pelo menos um produto.", "INVALID_ITEMS");
  const paciente = b.patientId ? pacienteDe(db, req, b.patientId) : null;
  const desconto = centavos(b.discountCents ?? 0);
  if (desconto === null) throw falha(400, "Confira o desconto.", "INVALID_DISCOUNT");

  return transacao(db, () => {
    const { produtos, kits } = catalogo(db, clinicId);
    const saem = new Map();
    const itens = pedido.map((i) => {
      const kit = i?.kind === "kit";
      const x = (kit ? kits : produtos).find((y) => y.id === i?.id);
      if (!x) throw falha(409, "Um dos itens saiu de venda. Feche e abra a venda de novo.", "ITEM_UNAVAILABLE");
      const qty = inteiro(i.qty, 999);
      if (!qty) throw falha(400, "Confira as quantidades.", "INVALID_QTY");
      for (const c of kit ? x.itens : [{ produtoId: x.id, qty: 1 }]) saem.set(c.produtoId, (saem.get(c.produtoId) || 0) + c.qty * qty);
      return { kind: kit ? "kit" : "produto", id: x.id, name: x.name, qty, preco: x.preco };
    });
    const bruto = itens.reduce((n, i) => n + i.preco * i.qty, 0);
    const total = bruto - desconto;
    if (total <= 0) throw falha(400, "O desconto precisa ser menor que o total.", "INVALID_DISCOUNT");
    if (total > 100_000_000) throw falha(400, "Confira as quantidades.", "INVALID_QTY");
    if (b.totalCents !== undefined && Number(b.totalCents) !== total) throw falha(409, "O preço de um item mudou. Feche e abra a venda de novo.", "PRICE_CHANGED");
    const pagos = (Array.isArray(b.pagamentos) ? b.pagamentos : []).map((p) => ({ method: String(p?.method || ""), cents: centavos(p?.amountCents) }));
    if (!pagos.length || pagos.length > 5 || pagos.some((p) => !METODOS.has(p.method) || !p.cents)) throw falha(400, "Confira a forma de pagamento.", "INVALID_METHOD");
    if (pagos.reduce((n, p) => n + p.cents, 0) !== total) throw falha(400, "A soma dos pagamentos não bate com o total.", "PAYMENT_MISMATCH");

    const ts = agoraIso();
    const id = makeId("ven");
    db.prepare("INSERT INTO sales (id, clinic_id, patient_id, gross_cents, discount_cents, total_cents, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, clinicId, paciente?.id || null, bruto, desconto, total, autorDe(req), ts);
    // O desconto se divide pelos itens; o último leva o resto do arredondamento.
    let sobra = total;
    itens.forEach((i, n) => {
      const net = n === itens.length - 1 ? sobra : Math.min(sobra, Math.round((i.preco * i.qty * total) / bruto));
      sobra -= net;
      db.prepare("INSERT INTO sale_items (id, sale_id, kind, ref_id, name, qty, unit_cents, net_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(makeId("vei"), id, i.kind, i.id, i.name, i.qty, i.preco, net);
    });
    for (const [produtoId, qty] of saem) baixarFefo(db, req, produtoId, qty * 1000, "venda", { saleId: id, patientId: paciente?.id });

    const texto = limpo(`Venda: ${itens.map((i) => `${i.qty > 1 ? `${i.qty}x ` : ""}${i.name}`).join(", ")}`, 200);
    for (const p of pagos) {
      const tx = makeId("tx");
      db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at) VALUES (?, ?, ?, 'income', 'produto', ?, ?, ?, 'paid', ?, ?, ?)")
        .run(tx, clinicId, paciente?.id || null, texto, p.cents, p.method, getSaoPauloTodayDateStr(), ts, ts);
      db.prepare("INSERT INTO cash_moves (id, clinic_id, session_id, kind, amount_cents, method, description, transaction_id, sale_id, created_by, created_at) VALUES (?, ?, ?, 'entrada', ?, ?, ?, ?, ?, ?, ?)")
        .run(makeId("cxm"), clinicId, sessao.id, p.cents, p.method, texto, tx, id, autorDe(req), ts);
    }
    return { id, totalCents: total };
  });
}

/** Volta a venda inteira: todos os pagamentos e os produtos. Chamar dentro de uma transação. */
export function desfazerVenda(db, req, saleId) {
  const ts = agoraIso();
  for (const m of db.prepare("SELECT * FROM cash_moves WHERE sale_id = ? AND clinic_id = ? AND undone_at IS NULL").all(saleId, req.clinic.id)) {
    db.prepare("UPDATE cash_moves SET undone_at = ?, undone_by = ? WHERE id = ?").run(ts, autorDe(req), m.id);
    db.prepare("UPDATE transactions SET status = 'cancelled' WHERE id = ? AND clinic_id = ?").run(m.transaction_id, req.clinic.id);
  }
  desfazerMovimentos(db, req, "sale_id", saleId);
  db.prepare("UPDATE sales SET undone_at = ?, undone_by = ? WHERE id = ? AND clinic_id = ?").run(ts, autorDe(req), saleId, req.clinic.id);
}

/** Produtos e kits mais vendidos entre dois dias de São Paulo, já com o desconto. */
export function produtosVendidos(db, clinicId, de, ate) {
  const soma = new Map();
  for (const i of db.prepare("SELECT i.*, s.created_at FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.clinic_id = ? AND s.undone_at IS NULL AND s.created_at >= ? ORDER BY s.created_at").all(clinicId, de)) {
    const dia = toSaoPauloIso(i.created_at).slice(0, 10);
    if (dia < de || dia > ate) continue;
    const x = soma.get(i.ref_id) || { id: i.ref_id, name: i.name, cents: 0, n: 0 };
    soma.set(i.ref_id, { ...x, name: i.name, cents: x.cents + i.net_cents, n: x.n + i.qty });
  }
  return [...soma.values()].sort((a, b) => b.cents - a.cents).slice(0, 6);
}

/* ---------- Materiais do serviço ---------- */
export const materiaisDe = (db, serviceId) =>
  db.prepare("SELECT m.product_id, m.qty_milli FROM service_materials m WHERE m.service_id = ? ORDER BY m.rowid").all(serviceId).map((m) => ({ produtoId: m.product_id, qty: m.qty_milli / 1000 }));

export function salvarMateriais(db, clinicId, serviceId, lista) {
  if (!Array.isArray(lista) || lista.length > 40) throw falha(400, "Confira os materiais do serviço.", "INVALID_MATERIALS");
  const vistos = new Set();
  const lidos = lista.map((m) => {
    const p = db.prepare("SELECT * FROM stock_products WHERE id = ? AND clinic_id = ?").get(String(m?.produtoId || ""), clinicId);
    if (!p) throw falha(400, "Escolha o material na lista do estoque.", "INVALID_PRODUCT");
    if (p.tipo) throw falha(400, `${p.name} é injetável: a baixa dele é pelo mapa do paciente.`, "INJECTABLE_MATERIAL");
    if (vistos.has(p.id)) throw falha(400, "O mesmo material aparece duas vezes. Ajuste a quantidade.", "DUPLICATE_ITEM");
    vistos.add(p.id);
    const qty = Math.round(Number(String(m.qty ?? "").trim().replace(",", ".")) * 1000);
    if (!(qty > 0 && qty <= 1_000_000_000)) throw falha(400, `Confira a quantidade de ${p.name}.`, "INVALID_QTY");
    return [p.id, qty];
  });
  db.prepare("DELETE FROM service_materials WHERE service_id = ?").run(serviceId);
  for (const [p, q] of lidos) db.prepare("INSERT INTO service_materials (service_id, product_id, qty_milli) VALUES (?, ?, ?)").run(serviceId, p, q);
}

/**
 * Chamar sempre que a situação do atendimento mudar. Falta de saldo não segura o atendimento: o lote fica negativo e
 * o Estoque pede a contagem. Um erro aqui também não pode impedir de concluir, então só vai para o registro.
 */
export function acertarMateriais(db, req, appointmentId) {
  try {
    transacao(db, () => {
      const a = db.prepare("SELECT * FROM appointments WHERE id = ? AND clinic_id = ?").get(appointmentId, req.clinic.id);
      if (!a) return;
      const jaBaixou = db.prepare("SELECT 1 FROM stock_moves WHERE appointment_id = ? AND undone_at IS NULL").get(a.id);
      if (a.status !== "completed") {
        if (jaBaixou) desfazerMovimentos(db, req, "appointment_id", a.id);
        return;
      }
      if (jaBaixou || !a.service_id) return;
      const usa = db.prepare("SELECT m.* FROM service_materials m JOIN stock_products p ON p.id = m.product_id WHERE m.service_id = ? AND p.active = 1 AND p.tipo = ''").all(a.service_id);
      for (const m of usa) baixarFefo(db, req, m.product_id, m.qty_milli, "servico", { appointmentId: a.id, patientId: a.patient_id, note: limpo(a.title, 120), podeFaltar: true });
    });
  } catch (e) {
    console.error("[pulso] materiais do serviço:", e?.message);
  }
}
