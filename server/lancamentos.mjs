/**
 * Contas a pagar e a receber: categorias próprias, repetição, parcelamento, pagamento parcial, juros e desconto.
 *
 * Tudo mora em `transactions`. Um pagamento parcial encerra a conta com o que foi pago e abre outra com o que
 * falta (`split_from`), então cada linha paga é dinheiro que entrou ou saiu de verdade.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { contaDe, FORMAS } from "./contas.mjs";
import { ensureColumn, makeId } from "./db.mjs";
import { travaRepasse } from "./repasses.mjs";
import { agoraIso, centavos, comErro, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { confirmarSinalPago } from "./routes-growth.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit } from "./security.mjs";
import { dispatchWebhookEvent } from "./webhooks.mjs";

/** [id gravado em transactions.category, nome, fixa]. Fixa = o próprio sistema lança nela: dá para renomear, não para arquivar. */
const PADRAO = {
  expense: [
    ["despesa_operacional", "Geral", true],
    ["aluguel", "Aluguel e condomínio"],
    ["contas_fixas", "Luz, água e internet"],
    ["salarios", "Salários e encargos"],
    ["insumos", "Materiais e insumos"],
    ["equipamentos", "Equipamentos e manutenção"],
    ["marketing", "Marketing"],
    ["impostos", "Impostos"],
    ["sistemas", "Sistemas e serviços"],
    ["estoque", "Compra de estoque", true],
    ["repasse", "Repasse da equipe", true],
  ],
  income: [
    ["consulta", "Atendimentos", true],
    ["sinal_pix", "Sinal de agendamento", true],
    ["plano", "Planos e pacotes", true],
    ["venda", "Vendas no caixa", true],
    ["produto", "Produtos", true],
    ["vale_presente", "Vale-presente", true],
    ["convenio", "Convênios e empresas", true],
    ["contrato", "Contratos", true],
    ["cobranca_pix", "Cobrança avulsa", true],
    ["avulso", "Outras receitas", true],
  ],
};
/** Nomes antigos que valem como outra categoria. */
const APELIDO = { despesa_fixa: "despesa_operacional" };
export const FREQUENCIAS = { semanal: { dias: 7 }, quinzenal: { dias: 14 }, mensal: { meses: 1 }, bimestral: { meses: 2 }, trimestral: { meses: 3 }, semestral: { meses: 6 }, anual: { meses: 12 } };
const MAX_REPETICAO = 60;
const MAX_CENTS = 100_000_000;
export const DIA_PAGO = "date(t.paid_at, '-3 hours')";

export function ensureLancamentosSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS finance_categories (
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      parent_id TEXT DEFAULT NULL,
      fixed INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      PRIMARY KEY (clinic_id, id)
    );
  `);
  ensureColumn(db, "transactions", "supplier_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "note", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "transactions", "series_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "series_kind", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "transactions", "series_freq", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "transactions", "series_n", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "transactions", "series_total", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "transactions", "split_from", "TEXT DEFAULT NULL");
  ensureColumn(db, "transactions", "extra_cents", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "transactions", "abate_cents", "INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_tx_series ON transactions(series_id) WHERE series_id IS NOT NULL");
  db.exec("CREATE INDEX IF NOT EXISTS idx_tx_split ON transactions(split_from) WHERE split_from IS NOT NULL");
}

/* ---------- Categorias ---------- */

/** Categorias da clínica, na ordem mãe → filhas. A lista inicial entra na primeira leitura. */
export function categorias(db, clinicId) {
  const ler = () => db.prepare("SELECT * FROM finance_categories WHERE clinic_id = ? ORDER BY rowid").all(clinicId);
  let linhas = ler();
  if (!linhas.length) {
    const ins = db.prepare("INSERT OR IGNORE INTO finance_categories (clinic_id, id, type, name, fixed, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    const ts = agoraIso();
    for (const [type, lista] of Object.entries(PADRAO)) for (const [id, nome, fixa] of lista) ins.run(clinicId, id, type, nome, fixa ? 1 : 0, ts);
    linhas = ler();
  }
  const f = (c) => ({ id: c.id, type: c.type, name: c.name, parentId: c.parent_id, fixa: Boolean(c.fixed), active: Boolean(c.active) });
  return linhas.filter((c) => !c.parent_id).flatMap((m) => [f(m), ...linhas.filter((c) => c.parent_id === m.id).map(f)]);
}

/** Dá nome, mãe e nome completo ("Marketing › Anúncios") a qualquer id gravado, mesmo os antigos. */
export function nomeadorDeCategorias(db, clinicId) {
  const mapa = new Map(categorias(db, clinicId).map((c) => [c.id, c]));
  return (id) => {
    const c = mapa.get(APELIDO[id] || id);
    if (!c) return { id, name: String(id || "Sem categoria").replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase()), maeId: id, mae: "" };
    const mae = c.parentId ? mapa.get(c.parentId) : null;
    return { id: c.id, name: mae ? `${mae.name} › ${c.name}` : c.name, curto: c.name, maeId: mae?.id || c.id, mae: mae?.name || c.name };
  };
}

function categoriaPara(db, clinicId, id, type, atual) {
  const c = categorias(db, clinicId).find((x) => x.id === String(id || ""));
  if (!c || c.type !== type) throw falha(400, "Escolha uma categoria da lista.", "INVALID_CATEGORY");
  if (c.id === "repasse") throw falha(400, "Pague o repasse em Financeiro > Repasse.", "INVALID_CATEGORY");
  if (!c.active && c.id !== atual) throw falha(400, "Esta categoria está fora de uso.", "INVALID_CATEGORY");
  return c.id;
}

/* ---------- Datas ---------- */
/** Soma `n` períodos à primeira data, sem escorregar: dia 31 vira 30 ou 28 e volta ao 31. */
export function somarPeriodos(dia, freq, n) {
  const f = FREQUENCIAS[freq];
  if (f.dias) return addDaysToDateStr(dia, f.dias * n);
  const [a, m, d] = dia.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + f.meses * n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  return `${alvo.toISOString().slice(0, 8)}${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

/* ---------- Leitura ---------- */
const SELECT = `
  SELECT t.*, ${DIA_PAGO} AS dia_pago, p.name AS patient_name, f.name AS supplier_name, a.name AS account_name,
         EXISTS (SELECT 1 FROM stock_lots l WHERE l.transaction_id = t.id) AS de_estoque,
         EXISTS (SELECT 1 FROM cash_moves m WHERE m.transaction_id = t.id) AS do_caixa
  FROM transactions t
  LEFT JOIN patients p ON p.id = t.patient_id
  LEFT JOIN stock_suppliers f ON f.id = t.supplier_id
  LEFT JOIN finance_accounts a ON a.id = t.account_id`;

/** De onde a conta veio. Só a que nasceu aqui pode ter valor e categoria mudados aqui. */
const origemDe = (t) =>
  t.sale_id || t.do_caixa ? "caixa" : t.category === "repasse" ? "repasse" : t.de_estoque || t.purchase_id ? "estoque" : t.patient_plan_id ? "plano" : t.contract_id ? "contrato" : t.proposal_id ? "orcamento" : t.appointment_id ? "atendimento" : "manual";

function formatar(t, nome, hoje) {
  const vence = String(t.due_date || "").slice(0, 10);
  const c = nome(t.category);
  return {
    id: t.id,
    type: t.type,
    description: t.description,
    categoria: c.id,
    categoriaNome: c.name,
    amountCents: t.amount_cents,
    jurosCents: t.extra_cents,
    abateCents: t.abate_cents,
    taxaCents: t.fee_cents || 0,
    method: t.method,
    status: t.status,
    situacao: t.status === "paid" ? "paga" : t.status === "cancelled" ? "cancelada" : vence < hoje ? "vencida" : "aberta",
    vence,
    pagoEm: t.status === "paid" ? t.dia_pago : null,
    pacienteId: t.patient_id,
    paciente: t.patient_name || "",
    fornecedorId: t.supplier_id,
    fornecedor: t.supplier_name || "",
    conta: t.account_name || "",
    note: t.note,
    serie: t.series_id ? { tipo: t.series_kind, freq: t.series_freq, n: t.series_n, total: t.series_total } : null,
    resto: Boolean(t.split_from),
    origem: origemDe(t),
  };
}

/** Lançamentos com filtros. `por` escolhe a data que vale: vencimento ou pagamento. */
export function listarLancamentos(db, clinicId, q) {
  const hoje = getSaoPauloTodayDateStr();
  const nome = nomeadorDeCategorias(db, clinicId);
  const data = q.por === "pagamento" ? DIA_PAGO : "substr(t.due_date, 1, 10)";
  const onde = ["t.clinic_id = ?", "t.status != 'cancelled'"];
  const v = [clinicId];
  const add = (sql, ...x) => {
    onde.push(sql);
    v.push(...x);
  };
  if (q.por === "pagamento") add("t.status = 'paid'");
  if (["income", "expense"].includes(q.type)) add("t.type = ?", q.type);
  if (q.de) add(`${data} >= ?`, q.de);
  if (q.ate) add(`${data} <= ?`, q.ate);
  if (q.situacao === "abertas") add("t.status = 'pending'");
  if (q.situacao === "vencidas") add("t.status = 'pending' AND substr(t.due_date, 1, 10) < ?", hoje);
  if (q.situacao === "pagas") add("t.status = 'paid'");
  if (q.categoria) {
    // A categoria mãe traz as filhas; "Geral" traz também o nome antigo dela.
    const ids = [q.categoria, ...categorias(db, clinicId).filter((c) => c.parentId === q.categoria).map((c) => c.id)];
    ids.push(...Object.keys(APELIDO).filter((k) => ids.includes(APELIDO[k])));
    add(`t.category IN (${ids.map(() => "?").join()})`, ...ids);
  }
  if (q.fornecedor) add("t.supplier_id = ?", q.fornecedor);
  const linhas = db.prepare(`${SELECT} WHERE ${onde.join(" AND ")} ORDER BY ${data} ${q.situacao === "pagas" || q.por === "pagamento" ? "DESC" : "ASC"}, t.created_at, t.id`).all(...v).map((t) => formatar(t, nome, hoje));
  const semAcento = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const busca = semAcento(q.q || "");
  return busca ? linhas.filter((l) => semAcento([l.description, l.paciente, l.fornecedor, l.categoriaNome, l.note].join(" ")).includes(busca)) : linhas;
}

const somaDe = (l) => ({ n: l.length, cents: l.reduce((s, x) => s + x.amountCents, 0) });

function resumo(db, clinicId) {
  const hoje = getSaoPauloTodayDateStr();
  const semana = addDaysToDateStr(hoje, 7);
  const abertas = db.prepare("SELECT type, amount_cents AS amountCents, substr(due_date, 1, 10) AS vence FROM transactions WHERE clinic_id = ? AND status = 'pending'").all(clinicId);
  const lado = (type) => {
    const l = abertas.filter((t) => t.type === type);
    return { vencidas: somaDe(l.filter((t) => t.vence < hoje)), hoje: somaDe(l.filter((t) => t.vence === hoje)), semana: somaDe(l.filter((t) => t.vence > hoje && t.vence <= semana)), abertas: somaDe(l) };
  };
  return { pagar: lado("expense"), receber: lado("income") };
}

/* ---------- Rotas ---------- */
export function createLancamentosRouter(db) {
  ensureLancamentosSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rotaBase = comErro("lancamentos");
  const rota = (fn) =>
    rotaBase((req, res) => {
      if (!hasAccess(req)) throw falha(403, "As contas a pagar e a receber são da gestão.", "ROLE_FORBIDDEN");
      return fn(req, res);
    });
  const achar = (req, id = req.params.id) => {
    const t = db.prepare(`${SELECT} WHERE t.id = ? AND t.clinic_id = ?`).get(String(id || ""), req.clinic.id);
    if (!t) throw falha(404, "Conta não encontrada.", "NOT_FOUND");
    return t;
  };
  const um = (req, id) => formatar(achar(req, id), nomeadorDeCategorias(db, req.clinic.id), getSaoPauloTodayDateStr());
  const fornecedorDe = (req, id, atual) => {
    if (!id) return null;
    const f = db.prepare("SELECT id, active FROM stock_suppliers WHERE id = ? AND clinic_id = ?").get(String(id), req.clinic.id);
    if (!f || (!f.active && f.id !== atual)) throw falha(400, "Escolha um fornecedor da lista.", "INVALID_SUPPLIER");
    return f.id;
  };
  const pacienteDaConta = (req, id) => {
    if (!id) return null;
    if (!db.prepare("SELECT 1 FROM patients WHERE id = ? AND clinic_id = ?").get(String(id), req.clinic.id)) throw falha(400, "Paciente não encontrado.", "INVALID_PATIENT");
    return String(id);
  };

  /* Categorias */
  const estadoCategorias = (req) => {
    const uso = new Map(db.prepare("SELECT category, COUNT(*) AS n FROM transactions WHERE clinic_id = ? GROUP BY category").all(req.clinic.id).map((r) => [r.category, r.n]));
    return { categorias: categorias(db, req.clinic.id).map((c) => ({ ...c, uso: uso.get(c.id) || 0 })) };
  };
  const nomeLivre = (req, name, type, parentId, foraId) => {
    const n = limpo(name, 60);
    if (n.length < 2) throw falha(400, "Digite o nome da categoria.", "INVALID_NAME");
    if (categorias(db, req.clinic.id).some((c) => c.id !== foraId && c.type === type && (c.parentId || null) === (parentId || null) && c.name.toLowerCase() === n.toLowerCase())) throw falha(409, "Já existe uma categoria com este nome.", "DUPLICATE_NAME");
    return n;
  };
  router.get("/finance/categorias", rota((req, res) => res.json(estadoCategorias(req))));
  router.post("/finance/categorias", rota((req, res) => {
    const b = req.body || {};
    if (!["income", "expense"].includes(b.type)) throw falha(400, "Escolha receita ou despesa.", "INVALID_TYPE");
    const mae = b.parentId ? categorias(db, req.clinic.id).find((c) => c.id === b.parentId) : null;
    if (b.parentId && (!mae || mae.type !== b.type || mae.parentId || !mae.active || mae.id === "repasse")) throw falha(400, "Escolha a categoria principal na lista.", "INVALID_PARENT");
    const id = makeId("cat");
    db.prepare("INSERT INTO finance_categories (clinic_id, id, type, name, parent_id, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(req.clinic.id, id, b.type, nomeLivre(req, b.name, b.type, mae?.id), mae?.id || null, agoraIso());
    audit(db, req, "finance.category_created", { meta: { id } });
    res.status(201).json({ ...estadoCategorias(req), id });
  }));
  router.patch("/finance/categorias/:id", rota((req, res) => {
    const c = categorias(db, req.clinic.id).find((x) => x.id === req.params.id);
    if (!c) throw falha(404, "Categoria não encontrada.", "NOT_FOUND");
    const b = req.body || {};
    const name = b.name === undefined ? c.name : nomeLivre(req, b.name, c.type, c.parentId, c.id);
    const active = b.active === undefined ? c.active : Boolean(b.active);
    if (c.fixa && !active) throw falha(409, "O sistema lança nesta categoria sozinho. Dá para mudar o nome, mas não tirar de uso.", "FIXED_CATEGORY");
    transacao(db, () => {
      db.prepare("UPDATE finance_categories SET name = ?, active = ? WHERE clinic_id = ? AND id = ?").run(name, active ? 1 : 0, req.clinic.id, c.id);
      if (!active) db.prepare("UPDATE finance_categories SET active = 0 WHERE clinic_id = ? AND parent_id = ?").run(req.clinic.id, c.id);
      else if (c.parentId) db.prepare("UPDATE finance_categories SET active = 1 WHERE clinic_id = ? AND id = ?").run(req.clinic.id, c.parentId);
    });
    audit(db, req, "finance.category_updated", { meta: { id: c.id, active } });
    res.json(estadoCategorias(req));
  }));
  router.delete("/finance/categorias/:id", rota((req, res) => {
    const c = estadoCategorias(req).categorias.find((x) => x.id === req.params.id);
    if (!c) throw falha(404, "Categoria não encontrada.", "NOT_FOUND");
    if (c.fixa) throw falha(409, "O sistema lança nesta categoria sozinho. Dá para mudar o nome, mas não apagar.", "FIXED_CATEGORY");
    if (c.uso || categorias(db, req.clinic.id).some((x) => x.parentId === c.id)) throw falha(409, "Esta categoria já foi usada ou tem subcategorias. Tire de uso em vez de apagar.", "CATEGORY_IN_USE");
    db.prepare("DELETE FROM finance_categories WHERE clinic_id = ? AND id = ?").run(req.clinic.id, c.id);
    audit(db, req, "finance.category_deleted", { meta: { id: c.id } });
    res.json(estadoCategorias(req));
  }));

  /* Contas */
  router.get("/finance/lancamentos", rota((req, res) => {
    const q = req.query;
    for (const d of [q.de, q.ate]) if (d && !ehData(d)) throw falha(400, "Data inválida.", "INVALID_DATE");
    const linhas = listarLancamentos(db, req.clinic.id, q);
    const lado = (type) => {
      const l = linhas.filter((x) => x.type === type);
      return { total: somaDe(l), abertas: somaDe(l.filter((x) => x.status === "pending")), pagas: somaDe(l.filter((x) => x.status === "paid")) };
    };
    res.json({
      lancamentos: linhas.slice(0, 2000),
      cortado: linhas.length > 2000,
      totais: { receita: lado("income"), despesa: lado("expense") },
      resumo: resumo(db, req.clinic.id),
      fornecedores: db.prepare("SELECT id, name, active FROM stock_suppliers WHERE clinic_id = ? ORDER BY name").all(req.clinic.id).map((f) => ({ id: f.id, name: f.name, active: Boolean(f.active) })),
    });
  }));

  router.post("/finance/lancamentos", rota((req, res) => {
    const b = req.body || {};
    const C = req.clinic.id;
    if (!["income", "expense"].includes(b.type)) throw falha(400, "Escolha a pagar ou a receber.", "INVALID_TYPE");
    const description = limpo(b.description, 160);
    if (!description) throw falha(400, "Escreva do que é esta conta.", "MISSING_DESCRIPTION");
    const total = centavos(b.amountCents, MAX_CENTS);
    if (!total) throw falha(400, "Digite o valor da conta.", "INVALID_AMOUNT");
    if (!ehData(b.vence)) throw falha(400, "Escolha a data de vencimento.", "INVALID_DATE");
    const modo = b.modo || "unica";
    if (!["unica", "repetir", "parcelar"].includes(modo)) throw falha(400, "Escolha se a conta é única, repete ou é parcelada.", "INVALID_MODE");
    const freq = modo === "repetir" ? b.freq : "mensal";
    if (!Object.hasOwn(FREQUENCIAS, String(freq))) throw falha(400, "Escolha de quanto em quanto tempo a conta se repete.", "INVALID_FREQUENCY");
    const vezes = modo === "unica" ? 1 : Number(b.vezes);
    if (modo !== "unica" && !(Number.isInteger(vezes) && vezes >= 2 && vezes <= MAX_REPETICAO)) throw falha(400, `Escolha de 2 a ${MAX_REPETICAO} vezes.`, "INVALID_COUNT");
    if (modo === "parcelar" && total < vezes) throw falha(400, "O valor é pequeno demais para tantas parcelas.", "INVALID_AMOUNT");
    const method = b.method || "pix";
    if (!FORMAS.includes(method)) throw falha(400, "Forma de pagamento inválida.", "INVALID_METHOD");
    const categoria = categoriaPara(db, C, b.categoria || (b.type === "expense" ? "despesa_operacional" : "avulso"), b.type);
    const fornecedor = b.type === "expense" ? fornecedorDe(req, b.fornecedorId) : null;
    const paciente = b.type === "income" ? pacienteDaConta(req, b.pacienteId) : null;
    const pago = b.pago === true;
    const conta = pago ? contaDe(db, C, b.accountId)?.id || null : null;
    const quando = pago ? momentoDoPagamento(b.pagoEm) : null;
    const note = limpo(b.note, 500);
    const serie = modo === "unica" ? null : makeId("ser");
    const parcela = Math.floor(total / vezes);
    const ts = agoraIso();
    const ids = [];
    transacao(db, () => {
      const ins = db.prepare(`
        INSERT INTO transactions (id, clinic_id, patient_id, supplier_id, type, category, description, amount_cents, method, status, account_id, due_date, paid_at, created_at, note, series_id, series_kind, series_freq, series_n, series_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (let i = 0; i < vezes; i += 1) {
        const id = makeId("tx");
        ids.push(id);
        // Os centavos que sobram da divisão ficam na primeira parcela.
        const valor = modo !== "parcelar" ? total : i === 0 ? total - parcela * (vezes - 1) : parcela;
        const paga = pago && i === 0;
        ins.run(id, C, paciente, fornecedor, b.type, categoria, description, valor, method, paga ? "paid" : "pending", paga ? conta : null, somarPeriodos(b.vence, freq, i), paga ? quando : null, ts, note, serie, serie ? modo : "", serie ? freq : "", serie ? i + 1 : 0, serie ? vezes : 0);
      }
    });
    audit(db, req, "finance.bill_created", { meta: { id: ids[0], type: b.type, amountCents: total, modo, vezes } });
    void dispatchWebhookEvent(db, C, pago ? "transaction.paid" : "transaction.created", { id: ids[0], type: b.type, amountCents: total, status: pago ? "paid" : "pending" });
    res.status(201).json({ lancamento: um(req, ids[0]), criadas: ids.length });
  }));

  /** Pagamento de hoje guarda a hora; de outro dia, meio-dia. Futuro não vale. */
  function momentoDoPagamento(dia) {
    const hoje = getSaoPauloTodayDateStr();
    if (!dia || dia === hoje) return agoraIso();
    if (!ehData(dia)) throw falha(400, "Escolha a data do pagamento.", "INVALID_DATE");
    if (dia > hoje) throw falha(400, "A data do pagamento não pode ser no futuro.", "INVALID_DATE");
    return new Date(`${dia}T12:00:00-03:00`).toISOString();
  }
  const daSerie = (t, abrangencia) =>
    abrangencia === "proximas" && t.series_id
      ? db.prepare("SELECT * FROM transactions WHERE series_id = ? AND clinic_id = ? AND status = 'pending' AND series_n >= ? AND split_from IS NULL ORDER BY series_n").all(t.series_id, t.clinic_id, t.series_n).filter((x) => x.id === t.id || x.series_n > t.series_n)
      : [t];

  router.patch("/finance/lancamentos/:id", rota((req, res) => {
    const b = req.body || {};
    const t = achar(req);
    if (t.status !== "pending") throw falha(409, "Esta conta já foi paga. Desfaça o pagamento para mudar.", "ALREADY_PAID");
    const origem = origemDe(t);
    const vence = b.vence === undefined ? String(t.due_date).slice(0, 10) : b.vence;
    if (!ehData(vence)) throw falha(400, "Escolha a data de vencimento.", "INVALID_DATE");
    const note = b.note === undefined ? t.note : limpo(b.note, 500);
    const novo = { description: t.description, categoria: t.category, valor: t.amount_cents, fornecedor: t.supplier_id, paciente: t.patient_id };
    if (b.description !== undefined) novo.description = limpo(b.description, 160);
    if (!novo.description) throw falha(400, "Escreva do que é esta conta.", "MISSING_DESCRIPTION");
    if (b.categoria !== undefined && b.categoria !== nomeadorDeCategorias(db, req.clinic.id)(t.category).id) novo.categoria = categoriaPara(db, req.clinic.id, b.categoria, t.type, t.category);
    if (b.amountCents !== undefined) novo.valor = centavos(b.amountCents, MAX_CENTS);
    if (!novo.valor) throw falha(400, "Digite o valor da conta.", "INVALID_AMOUNT");
    if (b.fornecedorId !== undefined && t.type === "expense") novo.fornecedor = fornecedorDe(req, b.fornecedorId, t.supplier_id);
    if (b.pacienteId !== undefined && t.type === "income") novo.paciente = pacienteDaConta(req, b.pacienteId);
    if (origem !== "manual" && (novo.valor !== t.amount_cents || novo.categoria !== t.category || novo.description !== t.description || novo.paciente !== t.patient_id)) throw falha(409, "Esta conta veio de outra tela. Aqui dá para mudar só o vencimento, o fornecedor e a observação.", "ORIGIN_LOCKED");
    const alvos = daSerie(t, b.abrangencia);
    const mudouData = vence !== String(t.due_date).slice(0, 10);
    transacao(db, () => {
      const up = db.prepare("UPDATE transactions SET description = ?, category = ?, amount_cents = ?, supplier_id = ?, patient_id = ?, note = ?, due_date = ? WHERE id = ?");
      for (const x of alvos) {
        const data = x.id === t.id ? vence : mudouData ? somarPeriodos(vence, x.series_freq || "mensal", x.series_n - t.series_n) : x.due_date;
        // O Pix copia e cola guardado leva o valor: se o valor muda, ele não serve mais.
        if (novo.valor !== x.amount_cents) db.prepare("UPDATE transactions SET pix_payload = '', pix_txid = '' WHERE id = ?").run(x.id);
        up.run(novo.description, novo.categoria, novo.valor, novo.fornecedor, novo.paciente, note, data, x.id);
      }
    });
    audit(db, req, "finance.bill_updated", { meta: { id: t.id, contas: alvos.length, de: { valorCents: t.amount_cents, vence: String(t.due_date).slice(0, 10) }, para: { valorCents: novo.valor, vence } } });
    res.json({ lancamento: um(req, t.id), mudadas: alvos.length });
  }));

  router.post("/finance/lancamentos/:id/pagar", rota((req, res) => {
    const b = req.body || {};
    const t = achar(req);
    if (t.status !== "pending") throw falha(409, "Esta conta já foi paga ou cancelada.", "ALREADY_PAID");
    if (t.sale_id) throw falha(409, "Esta conta é de uma venda. Receba em Caixa > Vendas.", "SALE_LOCKED");
    const method = b.method || t.method;
    if (!FORMAS.includes(method)) throw falha(400, "Escolha a forma de pagamento.", "INVALID_METHOD");
    const principal = b.principalCents === undefined ? t.amount_cents : centavos(b.principalCents, MAX_CENTS);
    if (!principal || principal > t.amount_cents) throw falha(400, "O valor pago não pode ser zero nem maior que a conta. Juros e multa vão no campo próprio.", "INVALID_AMOUNT");
    const juros = centavos(b.jurosCents || 0, MAX_CENTS);
    const abate = centavos(b.descontoCents || 0, MAX_CENTS);
    if (juros === null || abate === null || abate >= principal + juros) throw falha(400, "Confira os juros e o desconto.", "INVALID_AMOUNT");
    const resto = t.amount_cents - principal;
    if (resto && t.category === "sinal_pix") throw falha(409, "O sinal é recebido inteiro.", "NO_PARTIAL");
    const venceResto = resto ? b.venceResto || String(t.due_date).slice(0, 10) : null;
    if (resto && !ehData(venceResto)) throw falha(400, "Escolha quando vence o que falta.", "INVALID_DATE");
    const conta = contaDe(db, req.clinic.id, b.accountId)?.id || null;
    const quando = momentoDoPagamento(b.pagoEm);
    let restoId = null;
    transacao(db, () => {
      db.prepare("UPDATE transactions SET status = 'paid', amount_cents = ?, extra_cents = ?, abate_cents = ?, method = ?, account_id = ?, paid_at = ? WHERE id = ?").run(principal + juros - abate, juros, abate, method, conta, quando, t.id);
      if (resto) {
        restoId = makeId("tx");
        db.prepare(`
          INSERT INTO transactions (id, clinic_id, patient_id, appointment_id, proposal_id, professional_id, patient_plan_id, contract_id, supplier_id, purchase_id, type, category, description, amount_cents, method, status, due_date, created_at, note, series_id, series_kind, series_freq, series_n, series_total, split_from)
          SELECT ?, clinic_id, patient_id, appointment_id, proposal_id, professional_id, patient_plan_id, contract_id, supplier_id, purchase_id, type, category, description, ?, method, 'pending', ?, ?, note, series_id, series_kind, series_freq, series_n, series_total, id
          FROM transactions WHERE id = ?`).run(restoId, resto, venceResto, agoraIso(), t.id);
      }
      if (t.type === "income") confirmarSinalPago(db, req.clinic.id, t, quando);
    });
    audit(db, req, "finance.bill_paid", { meta: { id: t.id, amountCents: principal + juros - abate, jurosCents: juros, descontoCents: abate, restoCents: resto, method } });
    void dispatchWebhookEvent(db, req.clinic.id, "transaction.paid", { id: t.id, type: t.type, amountCents: principal + juros - abate, status: "paid" });
    res.json({ lancamento: um(req, t.id), resto: restoId ? um(req, restoId) : null });
  }));

  /** Volta para em aberto. Se o que faltava ainda está em aberto, junta de novo na mesma conta. */
  router.post("/finance/lancamentos/:id/desfazer", rota((req, res) => {
    const t = achar(req);
    if (t.status !== "paid") throw falha(409, "Esta conta não está paga.", "NOT_PAID");
    const origem = origemDe(t);
    if (origem === "caixa") throw falha(409, "Este pagamento foi feito no Caixa. Desfaça por lá.", "SALE_LOCKED");
    if (t.category === "sinal_pix") throw falha(409, "O sinal já confirmou o horário. Mude pela agenda.", "DEPOSIT_LOCKED");
    if (origem === "atendimento") throw falha(409, "Este recebimento é de um atendimento. Mude pela agenda.", "APPOINTMENT_LOCKED");
    travaRepasse(db, t.id);
    const resto = db.prepare("SELECT * FROM transactions WHERE split_from = ? AND clinic_id = ?").get(t.id, req.clinic.id);
    const junta = resto && resto.status === "pending";
    transacao(db, () => {
      if (junta) db.prepare("DELETE FROM transactions WHERE id = ?").run(resto.id);
      db.prepare("UPDATE transactions SET status = 'pending', paid_at = NULL, amount_cents = ?, extra_cents = 0, abate_cents = 0 WHERE id = ?").run(t.amount_cents - t.extra_cents + t.abate_cents + (junta ? resto.amount_cents : 0), t.id);
    });
    audit(db, req, "finance.bill_payment_undone", { meta: { id: t.id, amountCents: t.amount_cents } });
    res.json({ lancamento: um(req, t.id) });
  }));

  router.delete("/finance/lancamentos/:id", rota((req, res) => {
    const t = achar(req);
    if (t.status === "paid") throw falha(409, "Esta conta já foi paga. Desfaça o pagamento antes de apagar.", "ALREADY_PAID");
    if (origemDe(t) !== "manual") throw falha(409, "Esta conta veio de outra tela. Cancele por lá.", "ORIGIN_LOCKED");
    const alvos = daSerie(t, req.query.abrangencia);
    transacao(db, () => {
      const del = db.prepare("DELETE FROM transactions WHERE id = ?");
      for (const x of alvos) del.run(x.id);
    });
    audit(db, req, "finance.bill_deleted", { meta: { id: t.id, description: t.description, amountCents: t.amount_cents, vence: String(t.due_date).slice(0, 10), contas: alvos.length } });
    res.json({ ok: true, apagadas: alvos.length });
  }));

  return router;
}
