/**
 * Venda no balcão (serviços, atendimentos a receber, produtos e kits), e materiais que cada serviço gasta.
 *
 * A venda acontece dentro do caixa aberto, tudo ou nada: gera os recebimentos, deixa a receber o que faltou e baixa o
 * estoque pelo lote que vence primeiro. Desfazer devolve o dinheiro e o produto juntos.
 * Materiais do serviço: concluir o atendimento dá a baixa sozinho; tirar de concluído devolve. Injetável fica de fora,
 * porque a baixa dele é pelo mapa do paciente.
 */
import { hasAccess } from "./auth.mjs";
import { MAX_PARCELAS } from "./contas.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { cancelarContratoDaVenda, contratoDaVenda } from "./contrato-venda.mjs";
import { baixarFefo, desfazerMovimentos, disponivelDe, nomeProduto } from "./estoque.mjs";
import { cancelarPlanosDaVenda, criarPlanoDaVenda } from "./planos.mjs";
import { travaRepasse } from "./repasses.mjs";
import { agoraIso, autorDe, centavos, ehData, falha, limpo, pacienteDe, transacao } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";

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
    CREATE TABLE IF NOT EXISTS sale_settings (
      clinic_id TEXT PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      max_discount_pct REAL NOT NULL DEFAULT 100
    );
    CREATE TABLE IF NOT EXISTS sale_fields (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      options_json TEXT NOT NULL DEFAULT '[]',
      required INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
  ensureColumn(db, "sales", "fields_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "sale_items", "list_cents", "INTEGER DEFAULT NULL");
  ensureColumn(db, "sale_items", "professional_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "sale_items", "adjust_cents", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "cash_moves", "receipt_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "installments", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "transactions", "sale_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "sale_item_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "proposals", "sale_id", "TEXT DEFAULT NULL");
  // Pagamento e cláusulas que o paciente aceita ao assinar o orçamento.
  ensureColumn(db, "proposals", "aceite_json", "TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE INDEX IF NOT EXISTS idx_tx_sale ON transactions(sale_id) WHERE sale_id IS NOT NULL");
  // Vendas de antes desta versão: o lançamento passa a saber de qual venda veio.
  db.exec("UPDATE transactions SET sale_id = (SELECT m.sale_id FROM cash_moves m WHERE m.transaction_id = transactions.id) WHERE sale_id IS NULL AND id IN (SELECT transaction_id FROM cash_moves WHERE sale_id IS NOT NULL)");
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

/** O que dá para vender agora: serviços com preço e produtos com quantos ainda tem (lote vencido não conta). */
export function catalogo(db, clinicId) {
  const tem = new Map();
  const itensDe = (id) => {
    if (!tem.has(id)) tem.set(id, Math.max(0, Math.floor(disponivelDe(db, id) / 1000)));
    return tem.get(id);
  };
  return {
    servicos: db.prepare("SELECT id, name, category, duration_min, price_cents FROM services WHERE clinic_id = ? AND active = 1 AND price_cents > 0 ORDER BY name COLLATE NOCASE").all(clinicId)
      .map((x) => ({ id: x.id, name: x.name, categoria: x.category || "", minutos: x.duration_min, preco: x.price_cents })),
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

/* ---------- Ajustes e campos da venda ---------- */
const TIPOS_CAMPO = new Set(["texto", "lista", "numero", "data"]);

export function ajustesDaVenda(db, clinicId) {
  return {
    limiteDesconto: db.prepare("SELECT max_discount_pct AS v FROM sale_settings WHERE clinic_id = ?").get(clinicId)?.v ?? 100,
    campos: db.prepare("SELECT * FROM sale_fields WHERE clinic_id = ? ORDER BY position, rowid").all(clinicId)
      .map((c) => ({ id: c.id, name: c.name, type: c.type, options: safeJsonParse(c.options_json, []), required: c.required === 1, active: c.active === 1 })),
  };
}

/** Salva o limite de desconto e a lista de campos na ordem recebida. Campo não se apaga: sai de uso. */
export function salvarAjustes(db, clinicId, b = {}) {
  const limite = Number(b.limiteDesconto);
  if (b.limiteDesconto === null || b.limiteDesconto === "" || !(limite >= 0 && limite <= 100)) throw falha(400, "O limite de desconto vai de 0 a 100%.", "INVALID_LIMIT");
  if (!Array.isArray(b.campos) || b.campos.length > 40) throw falha(400, "Confira os campos.", "INVALID_FIELD");
  const nomes = new Set();
  const campos = b.campos.map((c) => {
    const name = limpo(c?.name, 60);
    if (!name) throw falha(400, "Dê um nome para o campo.", "INVALID_FIELD");
    if (nomes.has(name.toLowerCase())) throw falha(400, `O campo "${name}" aparece duas vezes.`, "DUPLICATE_FIELD");
    nomes.add(name.toLowerCase());
    if (!TIPOS_CAMPO.has(c.type)) throw falha(400, `Escolha o tipo do campo "${name}".`, "INVALID_FIELD");
    const options = c.type === "lista" ? [...new Set((Array.isArray(c.options) ? c.options : []).map((o) => limpo(o, 80)).filter(Boolean))].slice(0, 60) : [];
    if (c.type === "lista" && !options.length) throw falha(400, `Escreva as opções do campo "${name}".`, "INVALID_FIELD");
    if (c.id && !db.prepare("SELECT 1 FROM sale_fields WHERE id = ? AND clinic_id = ?").get(String(c.id), clinicId)) throw falha(404, "Campo não encontrado.", "NOT_FOUND");
    return [name, c.type, JSON.stringify(options), c.required ? 1 : 0, c.active === false ? 0 : 1, c.id ? String(c.id) : null];
  });
  transacao(db, () => {
    db.prepare("INSERT INTO sale_settings (clinic_id, max_discount_pct) VALUES (?, ?) ON CONFLICT DO UPDATE SET max_discount_pct = excluded.max_discount_pct").run(clinicId, limite);
    campos.forEach(([name, type, options, required, active, id], n) => {
      if (id) db.prepare("UPDATE sale_fields SET name = ?, type = ?, options_json = ?, required = ?, active = ?, position = ? WHERE id = ?").run(name, type, options, required, active, n, id);
      else db.prepare("INSERT INTO sale_fields (id, clinic_id, name, type, options_json, required, active, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(makeId("vcp"), clinicId, name, type, options, required, active, n, agoraIso());
    });
  });
}

/** Respostas conferidas pelo tipo. A venda guarda uma cópia do nome e do valor: mudar o campo depois não muda a venda. */
function lerCampos(db, clinicId, respostas) {
  const r = respostas && typeof respostas === "object" ? respostas : {};
  return ajustesDaVenda(db, clinicId).campos.filter((c) => c.active).flatMap((c) => {
    let v = limpo(r[c.id], 200);
    if (!v) {
      if (c.required) throw falha(400, `Preencha o campo "${c.name}".`, "FIELD_REQUIRED");
      return [];
    }
    if (c.type === "numero") {
      v = v.replace(",", ".");
      if (!/^-?\d+(\.\d+)?$/.test(v)) throw falha(400, `O campo "${c.name}" aceita só número.`, "INVALID_FIELD_VALUE");
      v = v.replace(".", ",");
    }
    if ((c.type === "data" && !ehData(v)) || (c.type === "lista" && !c.options.includes(v))) throw falha(400, `Confira o campo "${c.name}".`, "INVALID_FIELD_VALUE");
    return [{ id: c.id, name: c.name, type: c.type, value: v }];
  });
}

/* ---------- Venda ---------- */
/** Divide `valor` na proporção de `partes`, sem perder centavo e sem passar de nenhuma parte. */
export function repartir(valor, partes) {
  const soma = partes.reduce((n, p) => n + p, 0);
  if (!soma) return partes.map(() => 0);
  const exato = partes.map((p) => (valor * p) / soma);
  const r = exato.map((v, i) => Math.min(partes[i], Math.floor(v)));
  let falta = valor - r.reduce((n, v) => n + v, 0);
  const ordem = partes.map((_, i) => i).sort((a, b) => exato[b] - Math.floor(exato[b]) - (exato[a] - Math.floor(exato[a])));
  while (falta > 0) {
    const antes = falta;
    for (const i of ordem) if (falta > 0 && r[i] < partes[i]) { r[i] += 1; falta -= 1; }
    if (falta === antes) break;
  }
  return r;
}

/** Atendimentos do paciente que ainda têm valor a receber. Convênio e o que já está numa venda em aberto ficam fora. */
export function atendimentosAReceber(db, clinicId, patientId) {
  const hoje = getSaoPauloTodayDateStr();
  return db
    .prepare(`
      SELECT a.id, a.starts_at, a.price_cents, a.professional_id, COALESCE(s.name, NULLIF(a.title, ''), 'Atendimento') AS name, pr.name AS prof,
             (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.appointment_id = a.id AND t.type = 'income' AND t.status = 'paid') AS pago
      FROM appointments a LEFT JOIN services s ON s.id = a.service_id LEFT JOIN professionals pr ON pr.id = a.professional_id
      WHERE a.clinic_id = ? AND a.patient_id = ? AND a.contract_id IS NULL AND a.price_cents > 0 AND a.status NOT IN ('cancelled', 'no_show', 'blocked')
        AND a.starts_at >= ? AND a.starts_at < ?
        AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.appointment_id = a.id AND t.sale_id IS NOT NULL AND t.status = 'pending')
      ORDER BY a.starts_at
    `)
    .all(clinicId, patientId, addDaysToDateStr(hoje, -180), addDaysToDateStr(hoje, 61))
    .map((a) => ({ id: a.id, name: a.name, dia: a.starts_at.slice(0, 10), hora: a.starts_at.slice(11, 16), professionalId: a.professional_id, profissional: a.prof || "", preco: a.price_cents - a.pago, jaPago: a.pago }))
    .filter((a) => a.preco > 0);
}

/** Pagamentos do pedido: forma, valor, parcelas (só crédito) e, se foi em outro dia, a data. */
function lerPagamentos(lista) {
  const hoje = getSaoPauloTodayDateStr();
  const pagos = (Array.isArray(lista) ? lista : []).map((p) => {
    const parcelas = p?.parcelas === undefined ? 1 : Number(p.parcelas);
    const cents = centavos(p?.amountCents);
    const method = String(p?.method || "");
    if (!METODOS.has(method) || !cents) throw falha(400, "Confira a forma de pagamento.", "INVALID_METHOD");
    if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > MAX_PARCELAS || (parcelas > 1 && method !== "cartao_credito")) throw falha(400, `Só o cartão de crédito parcela, em até ${MAX_PARCELAS} vezes.`, "INVALID_INSTALLMENTS");
    const dia = p.pagoEm ? String(p.pagoEm) : hoje;
    if (!ehData(dia) || dia > hoje || dia < addDaysToDateStr(hoje, -90)) throw falha(400, "O dia do recebimento vai de 90 dias atrás até hoje.", "INVALID_DATE");
    return { method, cents, parcelas, em: dia === hoje ? agoraIso() : new Date(`${dia}T12:00:00-03:00`).toISOString() };
  });
  if (pagos.length > 5) throw falha(400, "Use no máximo 5 formas de pagamento.", "INVALID_METHOD");
  return pagos;
}

const lerVencimento = (v) => {
  const hoje = getSaoPauloTodayDateStr();
  const dia = v ? String(v) : addDaysToDateStr(hoje, 30);
  if (!ehData(dia) || dia < hoje || dia > addDaysToDateStr(hoje, 730)) throw falha(400, "Confira para quando ficou o restante.", "INVALID_DATE");
  return dia;
};

/** O movimento do caixa só existe para dinheiro que entrou depois da abertura. */
function moverNoCaixa(db, req, sessao, { tx, cents, method, texto, saleId, receiptId, em }) {
  if (em < sessao.opened_at) return;
  db.prepare("INSERT INTO cash_moves (id, clinic_id, session_id, kind, amount_cents, method, description, transaction_id, sale_id, receipt_id, created_by, created_at) VALUES (?, ?, ?, 'entrada', ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(makeId("cxm"), req.clinic.id, sessao.id, cents, method, texto, tx, saleId, receiptId, autorDe(req), em);
}

/** Gera os recebimentos da venda e deixa a receber o que faltou, dividindo cada pagamento pelas partes. */
function lancar(db, req, sessao, { id, patientId, partes, pagos, vence, texto, categoria, ts }) {
  const gravar = (parte, cents, p) => {
    const tx = makeId("tx");
    db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, appointment_id, professional_id, sale_id, sale_item_id, type, category, description, amount_cents, method, installments, status, due_date, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'income', ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(tx, req.clinic.id, patientId, parte.apt, parte.prof, id, parte.item, categoria, texto, cents, p?.method || "pix", p?.parcelas || 1, p ? "paid" : "pending", p ? toSaoPauloIso(p.em).slice(0, 10) : vence, p?.em || null, ts);
    if (p) moverNoCaixa(db, req, sessao, { tx, cents, method: p.method, texto, saleId: id, receiptId: null, em: p.em });
  };
  for (const p of pagos) repartir(p.cents, partes.map((x) => x.resta)).forEach((cents, n) => {
    if (!cents) return;
    partes[n].resta -= cents;
    gravar(partes[n], cents, p);
  });
  for (const x of partes) if (x.resta) gravar(x, x.resta, null);
}

const maisMeses = (dia, n) => {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, new Date(Date.UTC(a, m + n, 0)).getUTCDate()))).toISOString().slice(0, 10);
};
const FORMAS_COMBINADAS = new Set(["pix", "dinheiro", "cartao_credito", "cartao_debito", "transferencia"]);

/** Como o paciente vai pagar o orçamento. Sem 1º vencimento, conta do dia da assinatura. */
export function lerCombinado(b = {}, totalCents) {
  const method = String(b?.method || "");
  const parcelas = Number(b?.parcelas);
  const entradaCents = centavos(b?.entradaCents ?? 0);
  const primeira = b?.primeira ? String(b.primeira) : "";
  if (!FORMAS_COMBINADAS.has(method)) throw falha(400, "Escolha a forma de pagamento.", "INVALID_METHOD");
  if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > MAX_PARCELAS) throw falha(400, `Escolha de 1 a ${MAX_PARCELAS} parcelas.`, "INVALID_INSTALLMENTS");
  if (entradaCents === null || (entradaCents && entradaCents >= totalCents)) throw falha(400, "A entrada precisa ser menor que o total.", "INVALID_AMOUNT");
  if (primeira) lerVencimento(primeira);
  return { method, parcelas, entradaCents, primeira };
}

/** Deixa a receber o que foi combinado: a entrada, e as parcelas mês a mês. No cartão de crédito é uma cobrança só, em N vezes. */
function lancarCombinado(db, req, { id, patientId, partes, combinado: k, jaPago, texto, ts, hoje = getSaoPauloTodayDateStr() }) {
  const por = (cents, vence, method, vezes) => repartir(cents, partes.map((x) => x.resta)).forEach((v, n) => {
    if (!v) return;
    partes[n].resta -= v;
    db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, appointment_id, professional_id, sale_id, sale_item_id, type, category, description, amount_cents, method, installments, status, due_date, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?, 'income', 'venda', ?, ?, ?, ?, 'pending', ?, ?)")
      .run(makeId("tx"), req.clinic.id, patientId, partes[n].prof, id, partes[n].item, texto, v, method, vezes, vence, ts);
  });
  const resta = () => partes.reduce((n, x) => n + x.resta, 0);
  const entrada = Math.min(Math.max(0, k.entradaCents - jaPago), resta());
  if (entrada) por(entrada, hoje, k.method === "cartao_credito" ? "pix" : k.method, 1);
  const total = resta();
  if (!total) return;
  const primeira = k.primeira || (k.entradaCents ? maisMeses(hoje, 1) : hoje);
  if (k.method === "cartao_credito") return por(total, primeira, k.method, k.parcelas);
  const base = Math.floor(total / k.parcelas);
  for (let i = 0; i < k.parcelas; i++) por(i ? base : total - base * (k.parcelas - 1), maisMeses(primeira, i), k.method, 1);
}

export function vender(db, req, sessao, b = {}) {
  const clinicId = req.clinic.id;
  const gestao = hasAccess(req);
  const pedido = Array.isArray(b.itens) ? b.itens : [];
  if (!pedido.length || pedido.length > 50) throw falha(400, "Escolha pelo menos um item.", "INVALID_ITEMS");
  const paciente = b.patientId ? pacienteDe(db, req, b.patientId) : null;
  const desconto = centavos(b.discountCents ?? 0);
  if (desconto === null) throw falha(400, "Confira o desconto.", "INVALID_DISCOUNT");
  if (b.emAberto && !paciente) throw falha(400, "Para deixar em aberto, escolha o paciente.", "PATIENT_REQUIRED");
  const campos = lerCampos(db, clinicId, b.campos);

  return transacao(db, () => {
    const { produtos, kits, servicos } = catalogo(db, clinicId);
    const abertos = paciente ? atendimentosAReceber(db, clinicId, paciente.id) : [];
    const listas = { produto: produtos, kit: kits, servico: servicos, atendimento: abertos };
    const saem = new Map();
    const itens = pedido.map((i) => {
      const x = (listas[i?.kind] || []).find((y) => y.id === i.id);
      if (!x) throw falha(409, i?.kind === "atendimento" ? "Este atendimento já foi recebido ou não é deste paciente." : "Um dos itens saiu de venda. Feche e abra a venda de novo.", "ITEM_UNAVAILABLE");
      const qty = inteiro(i.qty, i.kind === "atendimento" ? 1 : 999);
      if (!qty) throw falha(400, "Confira as quantidades.", "INVALID_QTY");
      const preco = i.precoCents === undefined ? x.preco : centavos(i.precoCents);
      if (!preco) throw falha(400, `Confira o preço de ${x.name}.`, "INVALID_AMOUNT");
      if (preco !== x.preco && !gestao) throw falha(403, "Só a gestão muda o preço. Use o desconto.", "PRICE_FORBIDDEN");
      const desc = centavos(i.descontoCents ?? 0);
      if (desc === null || desc > preco * qty) throw falha(400, `O desconto de ${x.name} passa do valor do item.`, "INVALID_DISCOUNT");
      const profId = i.kind === "atendimento" ? x.professionalId : i.professionalId || null;
      if (profId && !db.prepare("SELECT 1 FROM professionals WHERE id = ? AND clinic_id = ?").get(String(profId), clinicId)) throw falha(400, "Profissional não encontrado.", "INVALID_PROFESSIONAL");
      if (i.kind === "produto" || i.kind === "kit") for (const c of i.kind === "kit" ? x.itens : [{ produtoId: x.id, qty: 1 }]) saem.set(c.produtoId, (saem.get(c.produtoId) || 0) + c.qty * qty);
      return { itemId: makeId("vei"), kind: i.kind, id: x.id, name: x.name, qty, preco, lista: x.preco, sub: preco * qty - desc, profId };
    });
    const marcados = itens.filter((i) => i.kind === "atendimento").map((i) => i.id);
    if (new Set(marcados).size !== marcados.length) throw falha(400, "O mesmo atendimento aparece duas vezes.", "DUPLICATE_ITEM");

    const bruto = itens.reduce((n, i) => n + i.preco * i.qty, 0);
    const sub = itens.reduce((n, i) => n + i.sub, 0);
    const total = sub - desconto;
    if (total <= 0) throw falha(400, "O desconto precisa ser menor que o total.", "INVALID_DISCOUNT");
    if (total > 100_000_000) throw falha(400, "Confira as quantidades.", "INVALID_QTY");
    if (b.totalCents !== undefined && Number(b.totalCents) !== total) throw falha(409, "O preço de um item mudou. Feche e abra a venda de novo.", "PRICE_CHANGED");
    const { limiteDesconto } = ajustesDaVenda(db, clinicId);
    if (!gestao && (bruto - total) * 100 > bruto * limiteDesconto + 1e-6) throw falha(403, `Seu limite de desconto é de ${String(limiteDesconto).replace(".", ",")}%. Peça para a gestão.`, "DISCOUNT_LIMIT");

    const pagos = lerPagamentos(b.pagamentos);
    const recebido = pagos.reduce((n, p) => n + p.cents, 0);
    if (recebido > total || (recebido < total && !b.emAberto)) throw falha(400, "A soma dos pagamentos não bate com o total.", "PAYMENT_MISMATCH");
    const vence = recebido < total ? lerVencimento(b.vence) : null;

    const ts = agoraIso();
    const id = makeId("ven");
    db.prepare("INSERT INTO sales (id, clinic_id, patient_id, gross_cents, discount_cents, total_cents, fields_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, clinicId, paciente?.id || null, bruto, bruto - total, total, JSON.stringify(campos), autorDe(req), ts);
    // O desconto geral se divide pelos itens.
    const nets = repartir(total, itens.map((i) => i.sub));
    itens.forEach((i, n) => {
      i.net = nets[n];
      // Atendimento com desconto passa a valer o que foi cobrado, para não ficar "faltando" na agenda.
      const ajuste = i.kind === "atendimento" ? i.lista - i.net : 0;
      db.prepare("INSERT INTO sale_items (id, sale_id, kind, ref_id, name, qty, unit_cents, net_cents, list_cents, professional_id, adjust_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(i.itemId, id, i.kind, i.id, i.name, i.qty, i.preco, i.net, i.lista, i.profId, ajuste);
      if (i.kind !== "atendimento") return;
      if (ajuste) db.prepare("UPDATE appointments SET price_cents = price_cents - ?, updated_at = ? WHERE id = ?").run(ajuste, ts, i.id);
      db.prepare("UPDATE transactions SET status = 'cancelled' WHERE clinic_id = ? AND appointment_id = ? AND type = 'income' AND status = 'pending' AND category = 'consulta'").run(clinicId, i.id);
      db.prepare("UPDATE recepcao_tarefas SET done_at = ?, done_by = ? WHERE clinic_id = ? AND appointment_id = ? AND kind = 'cobrar' AND done_at IS NULL").run(ts, autorDe(req), clinicId, i.id);
    });
    for (const [produtoId, qty] of saem) baixarFefo(db, req, produtoId, qty * 1000, "venda", { saleId: id, patientId: paciente?.id });

    // Item com profissional ou atendimento tem lançamento próprio (comissão e agenda); o resto vai junto.
    const soltos = itens.filter((i) => !i.profId);
    const partes = [
      ...itens.filter((i) => i.profId).map((i) => ({ item: i.itemId, prof: i.profId, apt: i.kind === "atendimento" ? i.id : null, resta: i.net })),
      { item: null, prof: null, apt: null, resta: soltos.reduce((n, i) => n + i.net, 0) },
    ];
    const texto = limpo(`Venda: ${itens.map((i) => `${i.qty > 1 ? `${i.qty}x ` : ""}${i.name}`).join(", ")}`, 200);
    const categoria = itens.every((i) => i.kind === "produto" || i.kind === "kit") ? "produto" : "venda";
    lancar(db, req, sessao, { id, patientId: paciente?.id || null, partes, pagos, vence, texto, categoria, ts });
    if (paciente && itens.some((i) => i.kind === "servico")) contratoDaVenda(db, req, { saleId: id });
    return { id, totalCents: total, faltaCents: total - recebido };
  });
}

/** O orçamento pronto para virar venda: itens, valor final e o que o paciente já pagou dele. */
export function orcamentoParaVender(db, req, id) {
  const o = db.prepare("SELECT o.*, p.name AS paciente FROM proposals o JOIN patients p ON p.id = o.patient_id WHERE o.id = ? AND o.clinic_id = ?").get(String(id || ""), req.clinic.id);
  if (!o) throw falha(404, "Orçamento não encontrado.", "NOT_FOUND");
  if (o.sale_id) throw falha(409, "Este orçamento já virou venda.", "ALREADY_SOLD");
  if (o.status === "declined") throw falha(409, "O paciente recusou este orçamento. Mude a situação antes de vender.", "PROPOSAL_DECLINED");
  pacienteDe(db, req, o.patient_id);
  const jaPago = db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS v FROM transactions WHERE proposal_id = ? AND type = 'income' AND status = 'paid'").get(o.id).v;
  const itens = safeJsonParse(o.items_json, []).map((i) => ({ name: limpo(i.name, 160), qty: Math.max(1, Math.round(Number(i.qty) || 1)), preco: Math.max(0, Math.round(Number(i.unit_cents ?? i.unitCents) || 0)), serviceId: i.serviceId || null, planId: i.planId || null })).filter((i) => i.name);
  if (!itens.some((i) => i.preco)) itens.splice(0, itens.length, { name: o.title, qty: 1, preco: o.total_cents });
  return { id: o.id, title: o.title, patientId: o.patient_id, paciente: o.paciente, brutoCents: o.total_cents, descontoCents: o.total_cents - o.final_cents, totalCents: o.final_cents, jaPagoCents: Math.min(jaPago, o.final_cents), profId: o.professional_id, itens };
}

/**
 * Transforma o orçamento em venda. O sinal já pago passa a fazer parte dela; a cobrança que estava em aberto dá lugar ao
 * que faltar. O item com o mesmo nome de um serviço é ligado a ele, para custo e comissão.
 */
export const venderOrcamento = (db, req, sessao, proposalId, b = {}) => transacao(db, () => {
  // Assinado: vale o pagamento que o paciente aceitou, e a venda nasce na aprovação.
  if (db.prepare("SELECT 1 FROM contracts WHERE clinic_id = ? AND proposal_id = ? AND previa_json != '' AND status = 'rascunho' AND sale_id IS NULL").get(req.clinic.id, String(proposalId || ""))) {
    throw falha(409, "O paciente já assinou este orçamento. A venda entra quando a gestão aprovar o documento, na tela Hoje.", "AWAITING_APPROVAL");
  }
  return gravarVendaDoOrcamento(db, req, sessao, proposalId, b);
});

/**
 * Venda, com o pagamento combinado, e contrato do orçamento assinado. Chamar dentro de uma transação.
 * Também serve de prévia, quando quem chama desfaz a transação. As datas contam de `dia`.
 */
export function venderAssinado(db, req, proposalId, combinado, clausulas, dia = "") {
  const v = gravarVendaDoOrcamento(db, req, null, proposalId, { combinado, clausulas, dia });
  return { saleId: v.id, contractId: v.contractId };
}

/** A gestão aprovou o orçamento que o paciente assinou: a venda e as parcelas entram, e ele passa para Em Tratamento no funil. */
export function aprovarAssinado(db, req, proposalId, assinadoEm) {
  const o = db.prepare("SELECT * FROM proposals WHERE id = ? AND clinic_id = ?").get(proposalId, req.clinic.id);
  const { combinado, clausulas } = safeJsonParse(o?.aceite_json, {}) || {};
  if (!o || !combinado || !assinadoEm) throw falha(409, "O orçamento deste contrato não está mais disponível. Recuse este documento e envie outro.", "PROPOSAL_CLOSED");
  venderAssinado(db, req, o.id, combinado, clausulas, toSaoPauloIso(assinadoEm).slice(0, 10));
  const p = db.prepare("SELECT stage, stage_history_json FROM patients WHERE id = ?").get(o.patient_id);
  if (["em_tratamento", "retorno_vip"].includes(p.stage)) return;
  const agora = agoraIso();
  const historia = [...safeJsonParse(p.stage_history_json, []), { from: p.stage, stage: "em_tratamento", at: agora, note: `Assinou o orçamento "${o.title}"` }];
  db.prepare("UPDATE patients SET stage = 'em_tratamento', stage_history_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(historia), agora, o.patient_id);
}

function gravarVendaDoOrcamento(db, req, sessao, proposalId, b) {
    const clinicId = req.clinic.id;
    const o = orcamentoParaVender(db, req, proposalId);
    const { limiteDesconto } = ajustesDaVenda(db, clinicId);
    if (!hasAccess(req) && o.descontoCents * 100 > o.brutoCents * limiteDesconto + 1e-6) throw falha(403, `O desconto deste orçamento passa do seu limite de ${String(limiteDesconto).replace(".", ",")}%. Peça para a gestão.`, "DISCOUNT_LIMIT");
    const pagos = lerPagamentos(b.pagamentos);
    const falta = o.totalCents - o.jaPagoCents;
    const recebido = pagos.reduce((n, p) => n + p.cents, 0);
    if (recebido > falta || (recebido < falta && !b.emAberto && !b.combinado)) throw falha(400, "A soma dos pagamentos não bate com o que falta pagar.", "PAYMENT_MISMATCH");
    const vence = recebido < falta && !b.combinado ? lerVencimento(b.vence) : null;
    // Campos da venda são perguntas da recepção: quem assina pelo celular não responde.
    const campos = b.combinado ? [] : lerCampos(db, clinicId, b.campos);
    const ts = agoraIso();
    const id = makeId("ven");
    db.prepare("INSERT INTO sales (id, clinic_id, patient_id, gross_cents, discount_cents, total_cents, fields_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, clinicId, o.patientId, o.brutoCents, o.descontoCents, o.totalCents, JSON.stringify(campos), autorDe(req), ts);
    const nets = repartir(o.totalCents, o.itens.map((i) => i.preco * i.qty));
    // Orçamento com valor fechado maior que a soma dos itens: a diferença vai no primeiro item cobrado.
    const sobra = o.totalCents - nets.reduce((n, v) => n + v, 0);
    if (sobra) nets[o.itens.findIndex((i) => i.preco)] += sobra;
    const partes = o.itens.map((i, n) => {
      const s = i.planId ? null : db.prepare("SELECT id FROM services WHERE clinic_id = ? AND (id = ? OR lower(name) = lower(?)) ORDER BY id = ? DESC").get(clinicId, i.serviceId, i.name, i.serviceId);
      const itemId = makeId("vei");
      db.prepare("INSERT INTO sale_items (id, sale_id, kind, ref_id, name, qty, unit_cents, net_cents, list_cents, professional_id, adjust_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)").run(itemId, id, s ? "servico" : "orcamento", s?.id || i.name, i.name, i.qty, i.preco, nets[n], i.preco, o.profId);
      if (i.planId) criarPlanoDaVenda(db, req, { planId: i.planId, patientId: o.patientId, qty: i.qty, priceCents: i.preco * i.qty, finalCents: nets[n], professionalId: o.profId, saleId: id, saleItemId: itemId });
      return { item: itemId, prof: o.profId, apt: null, resta: nets[n] };
    });
    if (o.jaPagoCents) repartir(o.jaPagoCents, partes.map((x) => x.resta)).forEach((v, n) => { partes[n].resta -= v; });
    // Guarda a ligação para poder voltar tudo se a venda for desfeita.
    db.prepare("UPDATE transactions SET sale_id = ?, status = CASE status WHEN 'pending' THEN 'cancelled' ELSE status END WHERE proposal_id = ? AND type = 'income' AND status IN ('paid', 'pending')").run(id, o.id);
    const texto = limpo(`Venda: ${o.title}`, 200);
    if (b.combinado) lancarCombinado(db, req, { id, patientId: o.patientId, partes, combinado: b.combinado, jaPago: o.jaPagoCents, texto, ts, hoje: b.dia || undefined });
    else lancar(db, req, sessao, { id, patientId: o.patientId, partes, pagos, vence, texto, categoria: "venda", ts });
    db.prepare("UPDATE proposals SET sale_id = ?, status = 'accepted', accepted_at = COALESCE(accepted_at, ?), updated_at = ? WHERE id = ?").run(id, ts, ts, o.id);
    const contractId = contratoDaVenda(db, req, { saleId: id, proposalId: o.id, clausulas: b.clausulas });
    return { id, contractId, totalCents: o.totalCents, faltaCents: falta - recebido };
}

/** Venda da clínica que não foi desfeita. */
export function vendaViva(db, clinicId, id) {
  const v = db.prepare("SELECT * FROM sales WHERE id = ? AND clinic_id = ?").get(String(id || ""), clinicId);
  if (!v) throw falha(404, "Venda não encontrada.", "NOT_FOUND");
  if (v.undone_at) throw falha(409, "Esta venda foi desfeita.", "SALE_UNDONE");
  return v;
}

/** Recebe tudo ou parte do que ficou em aberto. */
export function receberVenda(db, req, sessao, saleId, b = {}) {
  const v = vendaViva(db, req.clinic.id, saleId);
  const pagos = lerPagamentos(b.pagamentos);
  const vence = b.vence ? lerVencimento(b.vence) : null;
  return transacao(db, () => {
    const pend = db.prepare("SELECT * FROM transactions WHERE sale_id = ? AND status = 'pending' ORDER BY rowid").all(v.id);
    const falta = pend.reduce((n, t) => n + t.amount_cents, 0);
    const recebido = pagos.reduce((n, p) => n + p.cents, 0);
    if (!recebido || recebido > falta) throw falha(400, falta ? "O valor recebido passa do que falta." : "Esta venda já está paga.", "PAYMENT_MISMATCH");
    const recibo = makeId("vrc");
    // Venda parcelada: o dinheiro quita primeiro a parcela que vence antes. No mesmo dia, divide pelos itens.
    const dias = [...new Set(pend.map((t) => t.due_date))].sort();
    const porVencimento = (valor) => {
      const r = pend.map(() => 0);
      for (const dia of dias) {
        const partes = pend.map((t) => (t.due_date === dia ? t.amount_cents : 0));
        const cabe = Math.min(valor, partes.reduce((n, v) => n + v, 0));
        repartir(cabe, partes).forEach((v, n) => { r[n] += v; });
        valor -= cabe;
      }
      return r;
    };
    for (const p of pagos) porVencimento(p.cents).forEach((cents, n) => {
      if (!cents) return;
      const t = pend[n];
      let tx = t.id;
      if (cents === t.amount_cents) {
        db.prepare("UPDATE transactions SET status = 'paid', method = ?, installments = ?, paid_at = ? WHERE id = ?").run(p.method, p.parcelas, p.em, t.id);
      } else {
        tx = makeId("tx");
        db.prepare("UPDATE transactions SET amount_cents = amount_cents - ? WHERE id = ?").run(cents, t.id);
        db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, appointment_id, professional_id, sale_id, sale_item_id, type, category, description, amount_cents, method, installments, status, due_date, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'income', ?, ?, ?, ?, ?, 'paid', ?, ?, ?)")
          .run(tx, t.clinic_id, t.patient_id, t.appointment_id, t.professional_id, t.sale_id, t.sale_item_id, t.category, t.description, cents, p.method, p.parcelas, t.due_date, p.em, agoraIso());
      }
      t.amount_cents -= cents;
      moverNoCaixa(db, req, sessao, { tx, cents, method: p.method, texto: t.description, saleId: v.id, receiptId: recibo, em: p.em });
    });
    if (vence && dias.length === 1) db.prepare("UPDATE transactions SET due_date = ? WHERE sale_id = ? AND status = 'pending'").run(vence, v.id);
    return { id: v.id, recebidoCents: recebido, faltaCents: falta - recebido };
  });
}

/** Desfaz só um recebimento da venda em aberto: o valor volta a ficar a receber. Chamar dentro de uma transação. */
export function desfazerRecebimento(db, req, recibo) {
  for (const m of db.prepare("SELECT * FROM cash_moves WHERE receipt_id = ? AND clinic_id = ? AND undone_at IS NULL").all(recibo, req.clinic.id)) {
    travaRepasse(db, m.transaction_id);
    db.prepare("UPDATE cash_moves SET undone_at = ?, undone_by = ? WHERE id = ?").run(agoraIso(), autorDe(req), m.id);
    const t = db.prepare("SELECT * FROM transactions WHERE id = ? AND status = 'paid'").get(m.transaction_id);
    if (!t) continue;
    const irmao = db.prepare("SELECT id FROM transactions WHERE sale_id = ? AND status = 'pending' AND sale_item_id IS ? ORDER BY due_date IS ? DESC, due_date").get(t.sale_id, t.sale_item_id, t.due_date);
    if (irmao) {
      db.prepare("UPDATE transactions SET amount_cents = amount_cents + ? WHERE id = ?").run(t.amount_cents, irmao.id);
      db.prepare("DELETE FROM transactions WHERE id = ?").run(t.id);
    } else db.prepare("UPDATE transactions SET status = 'pending', paid_at = NULL, installments = 1 WHERE id = ?").run(t.id);
  }
}

/** Volta a venda inteira: pagamentos, valor em aberto, produtos e preço do atendimento. Chamar dentro de uma transação. */
export function desfazerVenda(db, req, saleId) {
  const ts = agoraIso();
  cancelarPlanosDaVenda(db, saleId);
  cancelarContratoDaVenda(db, req.clinic.id, { saleId });
  // Venda que veio de orçamento: o sinal e a cobrança voltam a ser do orçamento.
  db.prepare("UPDATE transactions SET sale_id = NULL, status = CASE status WHEN 'cancelled' THEN 'pending' ELSE status END WHERE sale_id = ? AND clinic_id = ? AND proposal_id IS NOT NULL").run(saleId, req.clinic.id);
  db.prepare("UPDATE proposals SET sale_id = NULL, updated_at = ? WHERE sale_id = ? AND clinic_id = ?").run(ts, saleId, req.clinic.id);
  for (const t of db.prepare("SELECT id FROM transactions WHERE sale_id = ? AND clinic_id = ? AND status != 'cancelled'").all(saleId, req.clinic.id)) {
    travaRepasse(db, t.id);
    db.prepare("UPDATE transactions SET status = 'cancelled' WHERE id = ?").run(t.id);
  }
  db.prepare("UPDATE cash_moves SET undone_at = ?, undone_by = ? WHERE sale_id = ? AND clinic_id = ? AND undone_at IS NULL").run(ts, autorDe(req), saleId, req.clinic.id);
  for (const i of db.prepare("SELECT ref_id, adjust_cents FROM sale_items WHERE sale_id = ? AND kind = 'atendimento' AND adjust_cents != 0").all(saleId))
    db.prepare("UPDATE appointments SET price_cents = MAX(0, price_cents + ?), updated_at = ? WHERE id = ? AND clinic_id = ?").run(i.adjust_cents, ts, i.ref_id, req.clinic.id);
  desfazerMovimentos(db, req, "sale_id", saleId);
  db.prepare("UPDATE sales SET undone_at = ?, undone_by = ? WHERE id = ? AND clinic_id = ?").run(ts, autorDe(req), saleId, req.clinic.id);
}

/** Valor em aberto só se recebe pela venda: receber pela agenda cobraria duas vezes. */
export function travaVendaAberta(db, appointmentId) {
  if (db.prepare("SELECT 1 FROM transactions WHERE appointment_id = ? AND sale_id IS NOT NULL AND status = 'pending'").get(appointmentId)) throw falha(409, "Este atendimento está em uma venda em aberto. Receba em Caixa > Vendas.", "SALE_OPEN");
}

/* ---------- Consulta ---------- */
const RESUMO = `
  SELECT s.*, p.name AS paciente, (SELECT group_concat(CASE WHEN i.qty > 1 THEN i.qty || 'x ' ELSE '' END || i.name, ', ') FROM sale_items i WHERE i.sale_id = s.id) AS texto,
         (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.sale_id = s.id AND t.status = 'pending') AS falta,
         (SELECT MIN(t.due_date) FROM transactions t WHERE t.sale_id = s.id AND t.status = 'pending') AS vence
  FROM sales s LEFT JOIN patients p ON p.id = s.patient_id
`;
const formatarVenda = (v) => ({
  id: v.id, em: v.created_at, dia: toSaoPauloIso(v.created_at).slice(0, 10), hora: toSaoPauloIso(v.created_at).slice(11, 16), paciente: v.paciente || "", texto: v.texto || "",
  totalCents: v.total_cents, faltaCents: v.falta, recebidoCents: v.undone_at ? 0 : v.total_cents - v.falta, vence: v.vence, por: v.created_by, desfeita: Boolean(v.undone_at),
});

export const vendasAbertas = (db, clinicId) =>
  db.prepare(`${RESUMO} WHERE s.clinic_id = ? AND s.undone_at IS NULL AND EXISTS (SELECT 1 FROM transactions t WHERE t.sale_id = s.id AND t.status = 'pending') ORDER BY vence, s.created_at LIMIT 300`).all(clinicId).map(formatarVenda);

export const vendasEntre = (db, clinicId, de, ate) =>
  db.prepare(`${RESUMO} WHERE s.clinic_id = ? AND s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at DESC LIMIT 1000`).all(clinicId, de, `${addDaysToDateStr(ate, 2)}`).map(formatarVenda).filter((v) => v.dia >= de && v.dia <= ate);

export function vendaDetalhe(db, clinicId, id) {
  const v = db.prepare(`${RESUMO} WHERE s.id = ? AND s.clinic_id = ?`).get(String(id || ""), clinicId);
  if (!v) throw falha(404, "Venda não encontrada.", "NOT_FOUND");
  const pagos = new Map();
  for (const t of db.prepare("SELECT * FROM transactions WHERE sale_id = ? AND status = 'paid' ORDER BY paid_at, rowid").all(v.id)) {
    const k = [t.paid_at, t.method, t.installments].join();
    const p = pagos.get(k) || { em: new Date(t.paid_at).toISOString(), method: t.method, parcelas: t.installments, amountCents: 0 };
    p.amountCents += t.amount_cents;
    pagos.set(k, p);
  }
  return {
    ...formatarVenda(v),
    brutoCents: v.gross_cents,
    descontoCents: v.discount_cents,
    campos: safeJsonParse(v.fields_json, []),
    itens: db.prepare("SELECT i.*, pr.name AS prof FROM sale_items i LEFT JOIN professionals pr ON pr.id = i.professional_id WHERE i.sale_id = ? ORDER BY i.rowid").all(v.id)
      .map((i) => ({ kind: i.kind, name: i.name, qty: i.qty, preco: i.unit_cents, lista: i.list_cents ?? i.unit_cents, netCents: i.net_cents, profissional: i.prof || "" })),
    pagamentos: [...pagos.values()],
  };
}

/** Mais vendidos entre dois dias de São Paulo, já com o desconto: produtos e kits, ou serviços sem horário marcado. */
export function produtosVendidos(db, clinicId, de, ate, kinds = ["produto", "kit"]) {
  const soma = new Map();
  for (const i of db.prepare("SELECT i.*, s.created_at FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.clinic_id = ? AND s.undone_at IS NULL AND s.created_at >= ? ORDER BY s.created_at").all(clinicId, de)) {
    const dia = toSaoPauloIso(i.created_at).slice(0, 10);
    if (dia < de || dia > ate || !kinds.includes(i.kind)) continue;
    const x = soma.get(i.ref_id) || { id: i.ref_id, name: i.name, cents: 0, n: 0 };
    soma.set(i.ref_id, { ...x, name: i.name, cents: x.cents + i.net_cents, n: x.n + i.qty });
  }
  return [...soma.values()].sort((a, b) => b.cents - a.cents);
}

/* ---------- Materiais do serviço ---------- */
export const materiaisDe = (db, serviceId) =>
  db.prepare("SELECT m.product_id, m.qty_milli, m.cost_unit_cents FROM service_materials m WHERE m.service_id = ? ORDER BY m.rowid").all(serviceId).map((m) => ({ produtoId: m.product_id, qty: m.qty_milli / 1000, ...(m.cost_unit_cents === null ? {} : { custoCents: m.cost_unit_cents }) }));

/** Material digitado no cadastro do serviço: vira produto do estoque, sem saldo. */
function criarMaterial(db, clinicId, novo) {
  const name = limpo(novo?.nome, 100);
  if (name.length < 2) throw falha(400, "Escreva o nome do material novo.", "INVALID_NAME");
  if (!["un", "mL", "mg", "U"].includes(novo.unidade)) throw falha(400, "Escolha a unidade do material novo.", "INVALID_UNIT");
  if (db.prepare("SELECT 1 FROM stock_products WHERE clinic_id = ? AND lower(name) = lower(?)").get(clinicId, name)) throw falha(409, `${name} já está no estoque. Escolha na lista de materiais.`, "PRODUCT_EXISTS");
  const id = makeId("prd");
  db.prepare("INSERT INTO stock_products (id, clinic_id, name, unit, created_at) VALUES (?, ?, ?, ?, ?)").run(id, clinicId, name, novo.unidade, agoraIso());
  return id;
}

export function salvarMateriais(db, clinicId, serviceId, lista) {
  if (!Array.isArray(lista) || lista.length > 40) throw falha(400, "Confira os materiais do serviço.", "INVALID_MATERIALS");
  const vistos = new Set();
  const lidos = lista.map((m) => {
    const p = db.prepare("SELECT * FROM stock_products WHERE id = ? AND clinic_id = ?").get(m?.novo ? criarMaterial(db, clinicId, m.novo) : String(m?.produtoId || ""), clinicId);
    if (!p) throw falha(400, "Escolha o material na lista do estoque.", "INVALID_PRODUCT");
    if (vistos.has(p.id)) throw falha(400, "O mesmo material aparece duas vezes. Ajuste a quantidade.", "DUPLICATE_ITEM");
    vistos.add(p.id);
    const qty = Math.round(Number(String(m.qty ?? "").trim().replace(",", ".")) * 1000);
    if (!(qty > 0 && qty <= 1_000_000_000)) throw falha(400, `Confira a quantidade de ${p.name}.`, "INVALID_QTY");
    const custo = m.custoCents === undefined || m.custoCents === null ? null : Number(m.custoCents);
    if (custo !== null && !(custo >= 0 && custo <= 100_000_000)) throw falha(400, `Confira o preço de custo de ${p.name}.`, "INVALID_COST");
    return [p.id, qty, custo];
  });
  db.prepare("DELETE FROM service_materials WHERE service_id = ?").run(serviceId);
  for (const [p, q, c] of lidos) db.prepare("INSERT INTO service_materials (service_id, product_id, qty_milli, cost_unit_cents) VALUES (?, ?, ?, ?)").run(serviceId, p, q, c);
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
