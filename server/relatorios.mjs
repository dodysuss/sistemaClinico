/**
 * Relatórios e painéis da gestão. Só leitura.
 *
 * Regras que valem em todos:
 * - Agendamento conta pelo dia marcado; venda, pelo dia em que foi feita; recebido, pelo dia em que o dinheiro entrou;
 *   paciente novo, pelo dia do cadastro. São números diferentes e nunca se somam.
 * - Transferência entre contas da clínica não é receita nem despesa.
 * - Tudo no dia de São Paulo, em centavos.
 *
 * Cada relatório devolve { cartoes, grafico?, tabelas, nota? }. Nas tabelas, a coluna diz o tipo do valor (texto,
 * numero, reais, data, pct) e a tela, a planilha e a impressão formatam a partir dele.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { maeDaCategoria } from "./cadastros.mjs";
import { AUTOMACOES } from "./automacoes.mjs";
import { safeJsonParse } from "./db.mjs";
import { SQL_LOTES, nomeProduto, situacaoValidade } from "./estoque.mjs";
import { DIA_PAGO, nomeadorDeCategorias } from "./lancamentos.mjs";
import { pagoPelaVenda, resumoPlano } from "./planos.mjs";
import { comissoes, custoDeEstoque } from "./repasses.mjs";
import { comErro, ehData, falha, limpo, pacienteDe } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr } from "./routes-public.mjs";

const FORMAS = { pix: "Pix", dinheiro: "Dinheiro", cartao_credito: "Cartão de crédito", cartao_debito: "Cartão de débito", transferencia: "Transferência", boleto: "Boleto" };
const forma = (m) => (Object.hasOwn(FORMAS, m) ? FORMAS[m] : m || "Não informada");
const SITUACAO = { scheduled: "Agendado", confirmed: "Confirmado", waiting: "Na recepção", in_progress: "Em atendimento", completed: "Atendido", no_show: "Faltou", cancelled: "Cancelado" };
const ORCAMENTO = { draft: "Rascunho", sent: "Enviado", viewed: "Visto", accepted: "Aprovado", declined: "Recusado", expired: "Vencido" };
const de_ = (mapa, k) => (Object.hasOwn(mapa, k) ? mapa[k] : k || "");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const DIA_CRIADO = (c) => `date(${c}, '-3 hours')`;
const simples = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const soma = (l, f) => l.reduce((n, x) => n + (f(x) || 0), 0);
const parte = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const media = (a, b) => (b ? Math.round(a / b) : 0);
const naFaixa = (dia, p) => dia >= p.de && dia <= p.ate;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const anoAntes = (d) => {
  const x = `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
  return ehData(x) ? x : `${x.slice(0, 8)}28`;
};
function mudaMes(m, n) {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const fimDoMes = (m) => addDaysToDateStr(`${mudaMes(m, 1)}-01`, -1);

/** Agrupa e soma. `campos` recebe o item e devolve os números de cada coluna. */
function agrupar(lista, chave, inicio, somar) {
  const m = new Map();
  for (const x of lista) {
    const k = chave(x);
    if (!m.has(k)) m.set(k, { chave: k, ...inicio(x) });
    somar(m.get(k), x);
  }
  return [...m.values()];
}

/** colunas: "Nome|tipo". Com `total`, soma as colunas de número e de dinheiro. */
function tabela(id, titulo, colunas, linhas, { total = false, vazio = "Nada neste período.", nota } = {}) {
  const cols = colunas.map((c) => {
    const [n, t = "texto"] = c.split("|");
    return { n, t };
  });
  const ls = linhas.map((l) => (Array.isArray(l) ? { c: l } : l));
  const somadas = ls.filter((l) => !l.nivel);
  return {
    id, titulo, colunas: cols, linhas: ls, vazio, nota,
    total: total && ls.length ? cols.map((c, i) => (i === 0 ? "Total" : c.t === "reais" || c.t === "numero" ? soma(somadas, (l) => Number(l.c[i])) : null)) : undefined,
  };
}
const cartao = (id, rotulo, valor, tipo = "reais", sub = "") => ({ id, rotulo, valor, tipo, sub });

/* ---------- Vendas ---------- */

/**
 * Tudo o que foi vendido, num formato só: venda do caixa, plano, vale-presente, orçamento pago e atendimento recebido
 * direto na agenda. Contrato e convênio ficam no financeiro.
 */
export function todasAsVendas(db, cid) {
  const comissao = new Map(comissoes(db, cid).map((c) => [c.id, c.repasse]));
  const gasto = custoDeEstoque(db, cid);
  const servicos = new Map(db.prepare("SELECT s.id, s.name, s.cost_cents, s.category, (SELECT SUM(m.qty_milli * m.cost_unit_cents / 1000.0) FROM service_materials m WHERE m.service_id = s.id) AS materiais FROM services s WHERE s.clinic_id = ?").all(cid).map((s) => [s.id, s]));
  // Com o que saiu do estoque conhecido, só os "outros custos" do serviço se somam a ele; sem isso, vale o custo do cadastro.
  const custoDoAtendimento = (aptId, s) => (gasto.has(aptId) ? gasto.get(aptId) + (s?.materiais ? Math.max(0, s.cost_cents - Math.round(s.materiais)) : 0) : s?.cost_cents || 0);
  const profs = new Map(db.prepare("SELECT id, name FROM professionals WHERE clinic_id = ?").all(cid).map((p) => [p.id, p.name]));
  const nomes = new Map(db.prepare("SELECT id, name FROM patients WHERE clinic_id = ?").all(cid).map((p) => [p.id, p.name]));
  const txs = db.prepare(`SELECT t.*, ${DIA_PAGO} AS dia_pago FROM transactions t WHERE t.clinic_id = ? AND t.type = 'income' AND t.status IN ('paid', 'pending')`).all(cid);
  const por = (campo) => {
    const m = new Map();
    for (const t of txs) if (t[campo]) m.set(t[campo], [...(m.get(t[campo]) || []), t]);
    return m;
  };
  const dinheiro = (lista) => {
    const pagos = lista.filter((t) => t.status === "paid");
    const formas = {};
    for (const t of pagos) formas[t.method] = (formas[t.method] || 0) + t.amount_cents;
    return { recebido: soma(pagos, (t) => t.amount_cents), aberto: soma(lista, (t) => (t.status === "pending" ? t.amount_cents : 0)), taxa: soma(pagos, (t) => t.fee_cents), comissao: soma(pagos, (t) => comissao.get(t.id)), formas };
  };
  const out = [];
  const juntar = (v) => out.push({ patientId: null, desconto: 0, custo: 0, ...v, paciente: nomes.get(v.patientId) || "", bruto: v.bruto ?? v.total });

  /* Caixa */
  const itens = new Map();
  for (const i of db.prepare("SELECT i.*, a.service_id AS apt_service FROM sale_items i JOIN sales s ON s.id = i.sale_id LEFT JOIN appointments a ON i.kind = 'atendimento' AND a.id = i.ref_id WHERE s.clinic_id = ? AND s.undone_at IS NULL ORDER BY i.rowid").all(cid)) itens.set(i.sale_id, [...(itens.get(i.sale_id) || []), i]);
  const custoVenda = new Map(db.prepare("SELECT m.sale_id AS id, SUM(-m.qty_milli * 1.0 * l.cost_cents / l.received_milli) AS v FROM stock_moves m JOIN stock_lots l ON l.id = m.lot_id WHERE m.clinic_id = ? AND m.sale_id IS NOT NULL AND m.undone_at IS NULL AND l.received_milli > 0 GROUP BY 1").all(cid).map((r) => [r.id, Math.round(r.v)]));
  const daVenda = por("sale_id");
  const vendidos = new Set();
  for (const s of db.prepare(`SELECT s.*, ${DIA_CRIADO("s.created_at")} AS dia FROM sales s WHERE s.clinic_id = ? AND s.undone_at IS NULL`).all(cid)) {
    const meus = itens.get(s.id) || [];
    for (const i of meus) if (i.kind === "atendimento") vendidos.add(i.ref_id);
    juntar({
      id: s.id, tipo: "caixa", dia: s.dia, patientId: s.patient_id, bruto: s.gross_cents, desconto: s.discount_cents, total: s.total_cents, ...dinheiro(daVenda.get(s.id) || []),
      custo: (custoVenda.get(s.id) || 0) + soma(meus, (i) => (i.kind === "atendimento" ? custoDoAtendimento(i.ref_id, servicos.get(i.apt_service)) : i.kind === "servico" ? (servicos.get(i.ref_id)?.cost_cents || 0) * i.qty : 0)),
      itens: meus.map((i) => {
        const ref = i.kind === "atendimento" ? i.apt_service || i.ref_id : i.ref_id;
        return { ref, grupo: i.kind === "atendimento" ? "servico" : i.kind, name: servicos.get(ref)?.name || i.name, qty: i.qty, bruto: i.unit_cents * i.qty, net: i.net_cents, prof: profs.get(i.professional_id) || "", profId: i.professional_id };
      }),
    });
  }
  /* Planos */
  const doPlano = por("patient_plan_id");
  for (const p of db.prepare(`SELECT p.*, ${DIA_CRIADO("p.created_at")} AS dia FROM patient_plans p WHERE p.clinic_id = ? AND p.cancelled_at IS NULL AND p.sale_id IS NULL`).all(cid))
    juntar({ id: p.id, tipo: "plano", dia: p.dia, patientId: p.patient_id, bruto: p.price_cents, desconto: p.discount_cents, total: p.final_cents, ...dinheiro(doPlano.get(p.id) || []), itens: [{ ref: p.plan_id || p.name, grupo: "plano", name: p.name, qty: 1, bruto: p.price_cents, net: p.final_cents, prof: profs.get(p.professional_id) || "", profId: p.professional_id }] });

  /* Fora do caixa: atendimento recebido na agenda, orçamento pago, vale e cobrança avulsa */
  const soltos = txs.filter((t) => !t.sale_id && !t.patient_plan_id && !t.contract_id);
  const aptos = new Map(db.prepare("SELECT id, service_id, professional_id, price_cents, status FROM appointments WHERE clinic_id = ?").all(cid).map((a) => [a.id, a]));
  const orcamentos = new Map(db.prepare("SELECT id, title, final_cents, professional_id FROM proposals WHERE clinic_id = ?").all(cid).map((p) => [p.id, p]));
  const grupos = agrupar(
    soltos.filter((t) => t.appointment_id || t.proposal_id || ["consulta", "sinal_pix", "cobranca_pix", "plano", "venda", "produto", "vale_presente"].includes(t.category)),
    (t) => t.appointment_id || t.proposal_id || t.split_from || t.id, () => ({ t: [] }), (g, t) => g.t.push(t),
  );
  for (const g of grupos) {
    const m = dinheiro(g.t);
    if (!m.recebido) continue;
    const t = g.t[0];
    const dia = g.t.filter((x) => x.dia_pago).map((x) => x.dia_pago).sort()[0];
    const a = aptos.get(t.appointment_id);
    const o = !a && orcamentos.get(t.proposal_id);
    // O que falta do atendimento só entra aqui quando ele não foi parar numa venda do caixa.
    const aberto = a ? (vendidos.has(a.id) || ["cancelled", "no_show"].includes(a.status) ? 0 : Math.max(0, a.price_cents - m.recebido)) : o ? Math.max(0, o.final_cents - m.recebido) : m.aberto;
    const total = m.recebido + aberto;
    const s = a && servicos.get(a.service_id);
    const profId = a?.professional_id || o?.professional_id || t.professional_id;
    juntar({
      id: g.chave, tipo: a ? "atendimento" : o ? "orcamento" : t.category === "vale_presente" ? "vale" : "avulsa", dia, patientId: t.patient_id, total, ...m, aberto,
      custo: a && !vendidos.has(a.id) && !["cancelled", "no_show"].includes(a.status) ? custoDoAtendimento(a.id, s) : 0,
      itens: [{ ref: s?.id || (o ? "orcamento" : t.category === "vale_presente" ? "vale" : "avulsa"), grupo: s ? "servico" : "outro", name: s?.name || (o ? "Orçamento aprovado" : t.category === "vale_presente" ? "Vale-presente" : "Cobrança avulsa"), qty: 1, bruto: total, net: total, prof: profs.get(profId) || "", profId }],
    });
  }
  return out.map((v) => ({ ...v, situacao: v.aberto <= 0 ? "paga" : v.recebido > 0 ? "parcial" : "aberta", lucro: v.total - v.custo - v.taxa - v.comissao })).sort((a, b) => (a.dia < b.dia ? 1 : -1));
}
const VENDA_TIPO = { caixa: "Caixa", plano: "Plano", vale: "Vale-presente", orcamento: "Orçamento", atendimento: "Agenda", avulsa: "Cobrança" };
const VENDA_SITUACAO = { paga: "Paga", parcial: "Paga em parte", aberta: "Em aberto" };
const textoVenda = (v) => v.itens.map((i) => `${i.qty > 1 ? `${i.qty}x ` : ""}${i.name}`).join(", ");
const tabelaVendas = (vs, titulo = "Todas as vendas") =>
  tabela("vendas", titulo, ["Dia|data", "Paciente", "O que foi", "Onde", "Total|reais", "Recebido|reais", "Em aberto|reais", "Situação"], vs.map((v) => ({ c: [v.dia, v.paciente || "Sem cadastro", textoVenda(v), VENDA_TIPO[v.tipo], v.total, v.recebido, v.aberto, VENDA_SITUACAO[v.situacao]], paciente: v.patientId || undefined })), { total: true });
const itensVendidos = (vs) => agrupar(vs.flatMap((v) => v.itens), (i) => `${i.grupo}:${i.ref}`, (i) => ({ name: i.name, qty: 0, bruto: 0, net: 0 }), (g, i) => { g.qty += i.qty; g.bruto += i.bruto; g.net += i.net; });

/* ---------- Agenda ---------- */

export function atendimentos(db, cid, de, ate) {
  // Sessão de plano vale o preço do plano dividido pelas sessões.
  const sessao = new Map();
  for (const u of db.prepare("SELECT u.appointment_id AS apt, p.final_cents AS v, p.items_json FROM plan_sessions u JOIN patient_plans p ON p.id = u.patient_plan_id WHERE p.clinic_id = ? AND u.undone_at IS NULL AND u.appointment_id IS NOT NULL").all(cid))
    sessao.set(u.apt, media(u.v, soma(safeJsonParse(u.items_json, []), (i) => i.sessions)));
  return db.prepare(`
      SELECT a.id, a.status, a.price_cents, a.service_id, a.professional_id, a.patient_id, substr(a.starts_at, 1, 10) AS dia, substr(a.starts_at, 12, 5) AS hora, COALESCE(s.name, NULLIF(a.title, ''), 'Atendimento') AS servico, pr.name AS prof, p.name AS paciente, ct.items_json AS contrato,
             (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.appointment_id = a.id AND t.type = 'income' AND t.status = 'paid') AS recebido
      FROM appointments a LEFT JOIN services s ON s.id = a.service_id LEFT JOIN professionals pr ON pr.id = a.professional_id LEFT JOIN patients p ON p.id = a.patient_id LEFT JOIN contracts ct ON ct.id = a.contract_id
      WHERE a.clinic_id = ? AND a.kind != 'block' AND a.status != 'blocked' AND a.starts_at >= ? AND a.starts_at < ? ORDER BY a.starts_at
    `).all(cid, de, addDaysToDateStr(ate, 1)).map((a) => {
    const doContrato = a.contrato ? safeJsonParse(a.contrato, []).find((i) => i.serviceId && i.serviceId === a.service_id)?.unitCents : undefined;
    return { ...a, valor: sessao.get(a.id) ?? doContrato ?? a.price_cents, plano: sessao.has(a.id), fora: a.status === "cancelled" || a.status === "no_show" };
  });
}
const tabelaAgenda = (as, titulo = "Atendimentos") =>
  tabela("agenda", titulo, ["Dia|data", "Hora", "Paciente", "Serviço", "Profissional", "Situação", "Previsto|reais", "Recebido|reais"], as.map((a) => ({ c: [a.dia, a.hora, a.paciente || "Sem paciente", a.plano ? `${a.servico} (plano)` : a.servico, a.prof || "", de_(SITUACAO, a.status), a.fora ? 0 : a.valor, a.recebido], paciente: a.patient_id || undefined })), { total: true });

/* ---------- Dinheiro ---------- */

const movimentos = (db, cid) =>
  db.prepare(`SELECT t.id, t.type, t.status, t.category, t.amount_cents AS v, t.fee_cents AS taxa, t.method, t.description, t.patient_id, substr(t.due_date, 1, 10) AS vence, ${DIA_PAGO} AS pago, p.name AS paciente FROM transactions t LEFT JOIN patients p ON p.id = t.patient_id WHERE t.clinic_id = ? AND t.status IN ('paid', 'pending')`).all(cid);
const pagosEm = (ms, type, p) => ms.filter((m) => m.type === type && m.status === "paid" && m.pago && naFaixa(m.pago, p));
const tabelaDinheiro = (ms, titulo, nome, porVencer) =>
  tabela("dinheiro", titulo, [porVencer ? "Vence|data" : "Dia|data", "Descrição", "Categoria", "Forma", "Valor|reais"], ms.map((m) => ({ c: [porVencer ? m.vence : m.pago, m.description, nome(m.category).name, forma(m.method), m.v], paciente: m.patient_id || undefined })), { total: true });

/* ---------- Pacientes ---------- */
const novosEm = (db, cid, p) => db.prepare(`SELECT id, name, referral_name, ${DIA_CRIADO("created_at")} AS dia FROM patients WHERE clinic_id = ? AND archived_at IS NULL AND ${DIA_CRIADO("created_at")} BETWEEN ? AND ? ORDER BY created_at DESC`).all(cid, p.de, p.ate);
const conheceu = (novos) => agrupar(novos, (n) => n.referral_name || "Não informado", () => ({ n: 0 }), (g) => { g.n += 1; }).sort((a, b) => b.n - a.n);

/** Vendido por dia, com os dias sem venda valendo zero; períodos longos vão por mês. */
const vendidoNoTempo = (dias, p) => {
  const hoje = getSaoPauloTodayDateStr();
  const ultimo = dias.length ? dias[dias.length - 1].chave : p.de;
  const ate = p.ate > hoje ? (ultimo > hoje ? ultimo : hoje) : p.ate;
  const porMes = diasEntre(p.de, ate) > 62;
  const somas = new Map();
  for (let d = p.de; d <= ate; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) somas.set(porMes ? d.slice(0, 7) : d, 0);
  for (const d of dias) somas.set(porMes ? d.chave.slice(0, 7) : d.chave, (somas.get(porMes ? d.chave.slice(0, 7) : d.chave) || 0) + d.total);
  return { titulo: porMes ? "Vendido por mês" : "Vendido por dia", tipo: "reais", itens: [...somas].map(([k, v]) => ({ rotulo: porMes ? nomeMes(k) : k, valor: v })) };
};

export function createRelatoriosRouter(db) {
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const base = comErro("relatorios");
  const rota = (fn) => base((req, res) => {
    if (!hasAccess(req)) throw falha(403, "Os relatórios são da gestão.", "ROLE_FORBIDDEN");
    res.json(fn(req.clinic.id, req.query, req));
  });
  const periodo = (q, a = "de", b = "ate") => {
    if (!ehData(q[a]) || !ehData(q[b]) || q[a] > q[b]) throw falha(400, "Confira o período.", "INVALID_RANGE");
    if (diasEntre(q[a], q[b]) > 1100) throw falha(400, "Escolha no máximo 3 anos.", "INVALID_RANGE");
    return { de: q[a], ate: q[b] };
  };
  const busca = (q) => simples(limpo(q, 80));

  /** O que os filtros das telas oferecem. */
  router.get("/relatorios/opcoes", rota((cid) => ({
    profissionais: db.prepare("SELECT id, name FROM professionals WHERE clinic_id = ? ORDER BY active DESC, name").all(cid).map((x) => ({ ...x })),
    servicos: db.prepare("SELECT id, name FROM services WHERE clinic_id = ? ORDER BY active DESC, name").all(cid).map((x) => ({ ...x })),
  })));

  router.get("/relatorios/vendas", rota((cid, q) => {
    const p = periodo(q);
    const b = busca(q.q);
    const vs = todasAsVendas(db, cid).filter((v) => naFaixa(v.dia, p) && (!q.situacao || v.situacao === q.situacao) && (!q.onde || v.tipo === q.onde) && (!q.forma || v.formas[q.forma]) && (!q.profissional || v.itens.some((i) => i.profId === q.profissional)) && (!b || simples(`${v.paciente} ${textoVenda(v)}`).includes(b)));
    const s = (c) => soma(vs, (v) => v[c]);
    const dias = agrupar(vs, (v) => v.dia, () => ({ n: 0, total: 0, recebido: 0 }), (g, v) => { g.n += 1; g.total += v.total; g.recebido += v.recebido; }).sort((x, y) => (x.chave < y.chave ? -1 : 1));
    const formas = agrupar(vs.flatMap((v) => Object.entries(v.formas)), ([m]) => m, () => ({ n: 0, v: 0 }), (g, [, v]) => { g.n += 1; g.v += v; }).sort((x, y) => y.v - x.v);
    const profs = agrupar(vs.flatMap((v) => v.itens), (i) => i.prof || "Sem profissional", () => ({ n: 0, v: 0 }), (g, i) => { g.n += i.qty; g.v += i.net; }).sort((x, y) => y.v - x.v);
    return {
      cartoes: [
        cartao("bruto", "Valor cheio", s("bruto"), "reais", `${vs.length} ${vs.length === 1 ? "venda" : "vendas"}`),
        cartao("desconto", "Desconto", s("desconto"), "reais", `${String(parte(s("desconto"), s("bruto"))).replace(".", ",")}% do valor cheio`),
        cartao("total", "Vendido", s("total"), "reais", `Ticket médio ${(media(s("total"), vs.length) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`),
        cartao("recebido", "Já recebido", s("recebido")),
        cartao("aberto", "Em aberto", s("aberto")),
        cartao("custo", "Custo", s("custo"), "reais", "Produtos e materiais"),
        cartao("taxas", "Taxas e comissão", s("taxa") + s("comissao"), "reais", "Do que já foi recebido"),
        cartao("lucro", "Lucro estimado", s("lucro"), "reais", "Vendido − custo − taxas − comissão"),
      ],
      grafico: vendidoNoTempo(dias, p),
      tabelas: [
        tabela("itens", "Por item", ["Item", "Quantidade|numero", "Valor cheio|reais", "Vendido|reais"], itensVendidos(vs).sort((x, y) => y.net - x.net).map((i) => [i.name, i.qty, i.bruto, i.net]), { total: true }),
        tabela("formas", "Por forma de pagamento", ["Forma", "Vendas|numero", "Recebido|reais"], formas.map((f) => [forma(f.chave), f.n, f.v]), { nota: "Uma venda paga em duas formas conta nas duas." }),
        tabela("profissionais", "Por profissional", ["Profissional", "Itens|numero", "Vendido|reais"], profs.map((f) => [f.chave, f.n, f.v]), { total: true }),
        tabela("dias", "Por dia", ["Dia|data", "Vendas|numero", "Vendido|reais", "Já recebido|reais"], dias.map((d) => [d.chave, d.n, d.total, d.recebido]), { total: true }),
        tabelaVendas(vs),
      ],
      nota: "Aqui entram as vendas do caixa, os planos, os vales, os orçamentos pagos e os atendimentos recebidos na agenda. Contratos e convênios aparecem no demonstrativo.",
    };
  }));

  router.get("/relatorios/clientes", rota((cid, q) => {
    const p = periodo(q);
    const vs = todasAsVendas(db, cid).filter((v) => naFaixa(v.dia, p));
    const com = agrupar(vs.filter((v) => v.patientId), (v) => v.patientId, (v) => ({ name: v.paciente, n: 0, total: 0, aberto: 0, ultima: "" }), (g, v) => { g.n += 1; g.total += v.total; g.aberto += v.aberto; if (v.dia > g.ultima) g.ultima = v.dia; }).sort((a, b) => b.total - a.total);
    const total = soma(vs, (v) => v.total);
    const top = com.slice(0, 20);
    return {
      cartoes: [
        cartao("clientes", "Clientes que compraram", com.length, "numero"),
        cartao("total", "Vendido", total, "reais", `${vs.length} vendas`),
        cartao("ticket", "Ticket médio", media(total, vs.length), "reais", "Vendido ÷ vendas"),
        cartao("porcliente", "Média por cliente", media(soma(com, (c) => c.total), com.length)),
        cartao("top", "Os 20 primeiros", parte(soma(top, (c) => c.total), total), "pct", "Do que foi vendido"),
      ],
      grafico: { titulo: "Quem mais comprou", tipo: "reais", deitado: true, itens: top.slice(0, 10).map((c) => ({ rotulo: c.name, valor: c.total })) },
      tabelas: [tabela("top", "Os 20 que mais compraram", ["Cliente", "Vendas|numero", "Ticket médio|reais", "Última compra|data", "Em aberto|reais", "Total|reais"], top.map((c) => ({ c: [c.name, c.n, media(c.total, c.n), c.ultima, c.aberto, c.total], paciente: c.chave })))],
      nota: vs.some((v) => !v.patientId) ? "Vendas sem paciente escolhido entram no total, mas não na lista." : undefined,
    };
  }));

  /** Histórico comercial, dentro da ficha (gestão e recepção). Sem custo nem lucro. */
  router.get("/relatorios/paciente/:id", base((req, res) => {
    if (!hasAccess(req, "recepcao")) throw falha(403, "Seu acesso não inclui o financeiro.", "ROLE_FORBIDDEN");
    const p = pacienteDe(db, req, req.params.id);
    const vs = todasAsVendas(db, req.clinic.id).filter((v) => v.patientId === p.id);
    const total = soma(vs, (v) => v.total);
    res.json({
      compras: vs.length, totalCents: total, recebidoCents: soma(vs, (v) => v.recebido), abertoCents: soma(vs, (v) => v.aberto), ticketCents: media(total, vs.length),
      primeira: vs[vs.length - 1]?.dia || null, ultima: vs[0]?.dia || null,
      itens: itensVendidos(vs).sort((a, b) => b.qty - a.qty || b.net - a.net).slice(0, 5).map((i) => ({ name: i.name, qty: i.qty, cents: i.net })),
      vendas: vs.slice(0, 50).map((v) => ({ id: v.id, dia: v.dia, onde: VENDA_TIPO[v.tipo], texto: textoVenda(v), totalCents: v.total, abertoCents: v.aberto, situacao: VENDA_SITUACAO[v.situacao] })),
    });
  }));

  router.get("/relatorios/agenda", rota((cid, q) => {
    const p = periodo(q);
    const b = busca(q.q);
    const as = atendimentos(db, cid, p.de, p.ate).filter((a) => (!q.profissional || a.professional_id === q.profissional) && (!q.servico || a.service_id === q.servico) && (!q.situacao || a.status === q.situacao) && (!b || simples(a.paciente).includes(b)));
    const n = (s) => as.filter((a) => a.status === s).length;
    const resumo = (chave) => agrupar(as, chave, () => ({ n: 0, feitos: 0, faltas: 0, v: 0, r: 0 }), (g, a) => { g.n += 1; g.feitos += a.status === "completed"; g.faltas += a.status === "no_show"; if (!a.fora) g.v += a.valor; g.r += a.recebido; }).sort((x, y) => y.n - x.n);
    const linhas = (l) => l.map((g) => [g.chave, g.n, parte(g.n, as.length), g.feitos, g.faltas, g.v, g.r]);
    const cols = (x) => [x, "Marcados|numero", "Do total|pct", "Atendidos|numero", "Faltas|numero", "Previsto|reais", "Recebido|reais"];
    const servicos = resumo((a) => a.servico);
    return {
      cartoes: [
        cartao("marcados", "Marcados", as.length, "numero"),
        cartao("feitos", "Atendidos", n("completed"), "numero", `${String(parte(n("completed"), as.length)).replace(".", ",")}% dos marcados`),
        cartao("faltas", "Faltas", n("no_show"), "numero", `${String(parte(n("no_show"), as.length)).replace(".", ",")}% dos marcados`),
        cartao("cancelados", "Cancelados", n("cancelled"), "numero", `${String(parte(n("cancelled"), as.length)).replace(".", ",")}% dos marcados`),
        cartao("previsto", "Valor previsto", soma(as, (a) => (a.fora ? 0 : a.valor)), "reais", "Sem faltas e cancelados"),
        cartao("recebido", "Recebido", soma(as, (a) => a.recebido), "reais", "Pago por estes atendimentos"),
      ],
      grafico: { titulo: "Marcados por serviço", tipo: "numero", deitado: true, itens: servicos.slice(0, 10).map((s) => ({ rotulo: s.chave, valor: s.n })) },
      tabelas: [
        tabela("situacao", "Por situação", ["Situação", "Atendimentos|numero", "Do total|pct"], resumo((a) => a.status).map((g) => [de_(SITUACAO, g.chave), g.n, parte(g.n, as.length)]), { total: true }),
        tabela("servicos", "Por serviço", cols("Serviço"), linhas(servicos), { total: true }),
        tabela("profissionais", "Por profissional", cols("Profissional"), linhas(resumo((a) => a.prof || "Sem profissional")), { total: true }),
        tabelaAgenda(as),
      ],
      nota: "Previsto é o preço marcado. Sessão de plano vale o preço do plano dividido pelas sessões. Recebido é o que o paciente já pagou por aquele horário.",
    };
  }));

  router.get("/relatorios/demonstrativo", rota((cid, q) => {
    const n = Number(q.meses || 6);
    if (![3, 6, 12].includes(n) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(q.mes || ""))) throw falha(400, "Confira o período.", "INVALID_RANGE");
    const porVencer = q.por === "vencimento";
    const meses = Array.from({ length: n }, (_, i) => mudaMes(q.mes, i - n + 1));
    const nome = nomeadorDeCategorias(db, cid);
    const ms = movimentos(db, cid).map((m) => ({ ...m, mes: String((porVencer ? m.vence : m.status === "paid" ? m.pago : "") || "").slice(0, 7) })).filter((m) => meses.includes(m.mes));
    const linha = (titulo, lista, extra = {}, f = (m) => m.v) => {
      const v = meses.map((x) => soma(lista.filter((m) => m.mes === x), f));
      const total = soma(v, (x) => x);
      return { c: [titulo, ...v, media(total, n), total], ...extra };
    };
    const bloco = (type) => {
      const meus = ms.filter((m) => m.type === type).map((m) => ({ ...m, cat: nome(m.category) }));
      return agrupar(meus, (m) => m.cat.maeId, (m) => ({ nome: m.cat.mae || m.cat.name, l: [] }), (g, m) => g.l.push(m))
        .sort((a, b) => soma(b.l, (m) => m.v) - soma(a.l, (m) => m.v))
        .flatMap((g) => {
          const subs = agrupar(g.l.filter((m) => m.cat.id !== m.cat.maeId), (m) => m.cat.id, (m) => ({ nome: m.cat.curto, l: [] }), (s, m) => s.l.push(m));
          return [linha(g.nome, g.l), ...subs.map((s) => linha(s.nome, s.l, { nivel: 1 }))];
        });
    };
    const taxas = porVencer ? [] : ms.filter((m) => m.type === "income" && m.taxa);
    const res = (m) => (m.type === "income" ? m.v - (porVencer ? 0 : m.taxa) : -m.v);
    const de = (type) => ms.filter((m) => m.type === type);
    const [rec, desp] = [soma(de("income"), (m) => m.v), soma(de("expense"), (m) => m.v) + soma(taxas, (m) => m.taxa)];
    return {
      cartoes: [cartao("receitas", "Receitas", rec), cartao("despesas", "Despesas", desp, "reais", porVencer ? "" : "Com as taxas de cartão"), cartao("resultado", "Resultado", rec - desp), cartao("media", "Resultado médio por mês", media(rec - desp, n))],
      grafico: { titulo: "Resultado por mês", tipo: "reais", itens: meses.map((x) => ({ rotulo: nomeMes(x), valor: soma(ms.filter((m) => m.mes === x), res) })) },
      tabelas: [
        tabela("demo", porVencer ? "Pelo mês do vencimento" : "Pelo mês do pagamento", ["Categoria", ...meses.map((x) => `${nomeMes(x)}|reais`), "Média|reais", "Total|reais"], [
          linha("Receitas", de("income"), { forte: true }), ...bloco("income"),
          linha("Despesas", [...de("expense"), ...taxas], { forte: true }, (m) => (m.type === "expense" ? m.v : m.taxa)), ...bloco("expense"),
          ...(taxas.length ? [linha("Taxas de cartão", taxas, {}, (m) => m.taxa)] : []),
          linha("Resultado", ms, { forte: true }, res),
        ]),
      ],
      nota: porVencer ? "Por vencimento entram também as contas que ainda não foram pagas." : "Só o que já foi recebido ou pago. Transferência entre contas da clínica não entra.",
    };
  }));

  /** Os números de um período, para comparar com outro. */
  function numeros(cid, dados, p) {
    const vs = dados.vendas.filter((v) => naFaixa(v.dia, p));
    const as = atendimentos(db, cid, p.de, p.ate);
    const rec = pagosEm(dados.mov, "income", p);
    const desp = pagosEm(dados.mov, "expense", p);
    const novos = novosEm(db, cid, p);
    const [recebido, despesas, taxas, vendido] = [soma(rec, (m) => m.v), soma(desp, (m) => m.v), soma(rec, (m) => m.taxa), soma(vs, (v) => v.total)];
    const feitos = as.filter((a) => a.status === "completed").length;
    const faltas = as.filter((a) => a.status === "no_show").length;
    return {
      n: { agendados: as.filter((a) => !a.fora).length, atendidos: feitos, faltas, cancelados: as.filter((a) => a.status === "cancelled").length, novos: novos.length, vendas: vs.length, vendido, ticket: media(vendido, vs.length), recebido, taxas, despesas, resultado: recebido - taxas - despesas },
      vs, as, rec, desp, novos,
    };
  }
  const ROTULOS = [["vendas", "Vendas", "numero"], ["vendido", "Vendido", "reais"], ["ticket", "Ticket médio", "reais"], ["recebido", "Recebido", "reais"], ["despesas", "Despesas pagas", "reais"], ["taxas", "Taxas de cartão", "reais"], ["resultado", "Resultado", "reais"], ["agendados", "Agendamentos", "numero"], ["atendidos", "Atendidos", "numero"], ["faltas", "Faltas", "numero"], ["cancelados", "Cancelados", "numero"], ["novos", "Clientes novos", "numero"]];
  const varia = (a, b) => (b ? Math.round(((a - b) / Math.abs(b)) * 1000) / 10 : null);

  router.get("/relatorios/comparar", rota((cid, q) => {
    const [p1, p2] = [periodo(q), periodo(q, "de2", "ate2")];
    const dados = { vendas: todasAsVendas(db, cid), mov: movimentos(db, cid) };
    const [a, b] = [numeros(cid, dados, p1), numeros(cid, dados, p2)];
    const juntar = (la, lb, v) => {
      const m = new Map();
      for (const [i, l] of [la, lb].entries()) for (const x of l) {
        const g = m.get(x.chave) || { nome: x.name || x.chave, v: [0, 0] };
        g.v[i] = v(x);
        m.set(x.chave, g);
      }
      return [...m.values()].sort((x, y) => y.v[0] + y.v[1] - x.v[0] - x.v[1]).map((g) => [g.nome, ...g.v, varia(...g.v)]);
    };
    const numero = ROTULOS.filter((r) => r[2] === "numero");
    const reais = ROTULOS.filter((r) => r[2] === "reais");
    const linhas = (l) => l.map(([k, r]) => [r, a.n[k], b.n[k], varia(a.n[k], b.n[k])]);
    return {
      cartoes: [],
      tabelas: [
        tabela("dinheiro", "Dinheiro", ["", "Período A|reais", "Período B|reais", "Mudança|varia"], linhas(reais)),
        tabela("quantidade", "Quantidades", ["", "Período A|numero", "Período B|numero", "Mudança|varia"], linhas(numero)),
        tabela("itens", "Vendido por item", ["Item", "Período A|reais", "Período B|reais", "Mudança|varia"], juntar(itensVendidos(a.vs), itensVendidos(b.vs), (x) => x.net)),
        tabela("origens", "Como os clientes novos conheceram a clínica", ["Origem", "Período A|numero", "Período B|numero", "Mudança|varia"], juntar(conheceu(a.novos), conheceu(b.novos), (x) => x.n)),
      ],
      nota: diasEntre(p1.de, p1.ate) !== diasEntre(p2.de, p2.ate) ? "Os dois períodos têm quantidades de dias diferentes. Leve isso em conta na comparação." : undefined,
    };
  }));

  router.get("/relatorios/estoque", rota((cid, q) => {
    const lotes = db.prepare(`${SQL_LOTES} WHERE l.clinic_id = ?`).all(cid);
    const mae = maeDaCategoria(db, cid);
    const b = busca(q.q);
    const ps = db.prepare("SELECT * FROM stock_products WHERE clinic_id = ? AND active = 1 ORDER BY name COLLATE NOCASE").all(cid).map((p) => {
      const meus = lotes.filter((l) => l.product_id === p.id && l.saldo > 0);
      const saldo = soma(meus, (l) => l.saldo);
      const util = soma(meus.filter((l) => situacaoValidade(l.validade) !== "vencido"), (l) => l.saldo);
      return { ...p, saldo, custo: soma(meus, (l) => Math.round((l.saldo * l.cost_cents) / Math.max(1, l.received_milli))), venda: Math.round((saldo * p.sale_cents) / 1000), sit: util <= 0 ? "sem" : p.min_milli > 0 && util <= p.min_milli ? "minimo" : "ok" };
    }).filter((p) => (!q.situacao || p.sit === q.situacao) && (!q.marca || p.brand === q.marca) && (!q.categoria || p.category === q.categoria || mae(p.category) === q.categoria) && (!b || simples(nomeProduto(p)).includes(b)));
    const cats = agrupar(ps, (p) => mae(p.category), () => ({ n: 0, c: 0, v: 0 }), (g, p) => { g.n += 1; g.c += p.custo; g.v += p.venda; }).sort((x, y) => y.c - x.c);
    return {
      cartoes: [
        cartao("produtos", "Produtos", ps.length, "numero"),
        cartao("custo", "Valor pelo custo", soma(ps, (p) => p.custo), "reais", "O que a clínica pagou"),
        cartao("venda", "Valor pela venda", soma(ps, (p) => p.venda), "reais", "Só produtos com preço de venda"),
        cartao("minimo", "No mínimo", ps.filter((p) => p.sit === "minimo").length, "numero"),
        cartao("sem", "Sem estoque", ps.filter((p) => p.sit === "sem").length, "numero"),
      ],
      tabelas: [
        tabela("produtos", "Produtos", ["Produto", "Marca", "Categoria", "Saldo|numero", "Unidade", "Mínimo|numero", "Situação", "Pelo custo|reais", "Pela venda|reais"], ps.map((p) => [p.name, p.brand, p.category, p.saldo / 1000, p.unit, p.min_milli / 1000, { ok: "Em dia", minimo: "No mínimo", sem: "Sem estoque" }[p.sit], p.custo, p.venda]), { vazio: "Nenhum produto com estes filtros." }),
        tabela("categorias", "Por categoria", ["Categoria", "Produtos|numero", "Pelo custo|reais", "Pela venda|reais"], cats.map((c) => [c.chave, c.n, c.c, c.v]), { total: true, vazio: "Nenhum produto com estes filtros." }),
      ],
      nota: "Produto vencido conta no valor, mas não conta como disponível.",
    };
  }));

  router.get("/relatorios/pacotes", rota((cid, q) => {
    const hoje = getSaoPauloTodayDateStr();
    const breve = addDaysToDateStr(hoje, 15);
    const b = busca(q.q);
    const pago = new Map(db.prepare("SELECT patient_plan_id AS id, SUM(amount_cents) AS v FROM transactions WHERE clinic_id = ? AND patient_plan_id IS NOT NULL AND status = 'paid' AND type = 'income' GROUP BY 1").all(cid).map((r) => [r.id, r.v]));
    const todos = db.prepare("SELECT v.*, p.name AS paciente FROM patient_plans v JOIN patients p ON p.id = v.patient_id WHERE v.clinic_id = ? ORDER BY v.created_at DESC").all(cid).map((v) => {
      const r = resumoPlano(db, v);
      const sit = r.status === "ativo" && v.expires_on && v.expires_on <= breve ? "vencendo" : r.status;
      const recebido = v.sale_id ? pagoPelaVenda(db, v) : pago.get(v.id) || 0;
      return { ...v, sit, usadas: soma(r.items, (i) => i.usadas), sessoes: soma(r.items, (i) => i.sessions), recebido, falta: r.status === "cancelado" ? 0 : Math.max(0, v.final_cents - recebido), nomes: r.items.map((i) => `${i.name} ${i.usadas}/${i.sessions}`).join(", ") };
    });
    const vs = todos.filter((v) => (!q.situacao || (q.situacao === "ativo" ? ["ativo", "vencendo"].includes(v.sit) : v.sit === q.situacao)) && (!b || simples(`${v.paciente} ${v.name}`).includes(b)));
    const vivos = vs.filter((v) => ["ativo", "vencendo"].includes(v.sit));
    const SIT = { ativo: "Em uso", vencendo: "Vence em até 15 dias", concluido: "Concluído", vencido: "Vencido", cancelado: "Cancelado" };
    return {
      cartoes: [
        cartao("ativos", "Em uso", vivos.length, "numero"),
        cartao("restantes", "Sessões por fazer", soma(vivos, (v) => v.sessoes - v.usadas), "numero"),
        cartao("vencendo", "Vencem em 15 dias", vs.filter((v) => v.sit === "vencendo").length, "numero"),
        cartao("falta", "Falta receber", soma(vs, (v) => v.falta)),
      ],
      tabelas: [tabela("pacotes", "Planos vendidos", ["Paciente", "Plano", "Sessões usadas", "Restantes|numero", "Validade|data", "Situação", "Valor|reais", "Pago|reais", "Falta|reais"], vs.map((v) => ({ c: [v.paciente, v.name, v.nomes, Math.max(0, v.sessoes - v.usadas), v.expires_on || "", SIT[v.sit], v.final_cents, v.recebido, v.falta], paciente: v.patient_id })), { vazio: "Nenhum plano com estes filtros." })],
    };
  }));

  router.get("/relatorios/retornos", rota((cid, q) => {
    const hoje = getSaoPauloTodayDateStr();
    const dias = [7, 30, 60, 90].includes(Number(q.dias)) ? Number(q.dias) : 30;
    const agora = `${hoje}T00:00`;
    const ls = db.prepare(`
        SELECT p.id, p.name, p.phone, s.name AS servico, substr(MAX(a.starts_at), 1, 10) AS ultima, date(substr(MAX(a.starts_at), 1, 10), '+' || s.return_cycle_days || ' days') AS volta, pr.name AS prof
        FROM appointments a JOIN services s ON s.id = a.service_id JOIN patients p ON p.id = a.patient_id LEFT JOIN professionals pr ON pr.id = a.professional_id
        WHERE a.clinic_id = ? AND a.status = 'completed' AND s.return_cycle_days > 0 AND p.archived_at IS NULL AND (? = '' OR s.id = ?)
          AND NOT EXISTS (SELECT 1 FROM appointments f WHERE f.patient_id = p.id AND f.starts_at >= ? AND f.status IN ('scheduled', 'confirmed', 'waiting', 'in_progress') AND f.kind != 'block')
        GROUP BY p.id, s.id ORDER BY volta
      `).all(cid, String(q.servico || ""), String(q.servico || ""), agora).filter((r) => r.volta <= addDaysToDateStr(hoje, dias));
    const atraso = ls.filter((r) => r.volta < hoje);
    const vis = q.situacao === "atrasados" ? atraso : q.situacao === "proximos" ? ls.filter((r) => r.volta >= hoje) : ls;
    return {
      cartoes: [cartao("atrasados", "Já passou da hora", atraso.length, "numero"), cartao("proximos", `Nos próximos ${dias} dias`, ls.length - atraso.length, "numero"), cartao("pessoas", "Pacientes", new Set(ls.map((r) => r.id)).size, "numero", "Sem horário marcado")],
      tabelas: [tabela("retornos", "Quem precisa voltar", ["Paciente", "Serviço", "Última vez|data", "Voltar em|data", "Atraso (dias)|numero", "Profissional"], vis.map((r) => ({ c: [r.name, r.servico, r.ultima, r.volta, Math.max(0, diasEntre(r.volta, hoje)), r.prof || ""], paciente: r.id, acoes: [...(r.phone ? ["whatsapp"] : []), "agendar"] })), { vazio: "Ninguém para chamar agora." })],
      nota: "Usa o prazo de retorno cadastrado em cada serviço. Quem já tem horário marcado não aparece.",
    };
  }));

  router.get("/relatorios/orcamentos", rota((cid, q) => {
    const p = periodo(q);
    const hoje = getSaoPauloTodayDateStr();
    const b = busca(q.q);
    const os = db.prepare(`SELECT o.*, ${DIA_CRIADO("o.created_at")} AS dia, p.name AS paciente, pr.name AS prof FROM proposals o JOIN patients p ON p.id = o.patient_id LEFT JOIN professionals pr ON pr.id = o.professional_id WHERE o.clinic_id = ? ORDER BY o.created_at DESC`).all(cid)
      .map((o) => ({ ...o, sit: o.sale_id ? "vendido" : ["sent", "viewed"].includes(o.status) && o.valid_until && o.valid_until < hoje ? "expired" : o.status }))
      .filter((o) => naFaixa(o.dia, p) && (!q.situacao || o.sit === q.situacao) && (!q.profissional || o.professional_id === q.profissional) && (!b || simples(`${o.paciente} ${o.title}`).includes(b)));
    const nomes = { ...ORCAMENTO, vendido: "Virou venda" };
    const sits = agrupar(os, (o) => o.sit, () => ({ n: 0, v: 0 }), (g, o) => { g.n += 1; g.v += o.final_cents; }).sort((x, y) => y.v - x.v);
    const itens = agrupar(os.flatMap((o) => safeJsonParse(o.items_json, []).map((i) => ({ ...i, ok: ["accepted", "vendido"].includes(o.sit) }))), (i) => i.name, () => ({ n: 0, v: 0, ok: 0 }), (g, i) => { const v = (Number(i.qty) || 1) * (Number(i.unit_cents) || 0); g.n += Number(i.qty) || 1; g.v += v; if (i.ok) g.ok += v; }).sort((x, y) => y.v - x.v);
    const sim = os.filter((o) => ["accepted", "vendido"].includes(o.sit));
    const total = soma(os, (o) => o.final_cents);
    return {
      cartoes: [
        cartao("n", "Orçamentos", os.length, "numero"),
        cartao("total", "Valor orçado", total),
        cartao("aprovado", "Aprovado", soma(sim, (o) => o.final_cents), "reais", `${sim.length} de ${os.length}`),
        cartao("conversao", "Aprovação", parte(sim.length, os.length), "pct"),
        cartao("ticket", "Ticket médio", media(total, os.length)),
      ],
      tabelas: [
        tabela("situacao", "Por situação", ["Situação", "Orçamentos|numero", "Valor|reais"], sits.map((s) => [de_(nomes, s.chave), s.n, s.v]), { total: true }),
        tabela("itens", "Por item orçado", ["Item", "Quantidade|numero", "Orçado|reais", "Aprovado|reais"], itens.map((i) => [i.chave, i.n, i.v, i.ok]), { nota: "Antes do desconto geral do orçamento." }),
        tabela("lista", "Orçamentos", ["Dia|data", "Paciente", "Orçamento", "Profissional", "Válido até|data", "Situação", "Valor|reais"], os.map((o) => ({ c: [o.dia, o.paciente, o.title, o.prof || "", o.valid_until || "", de_(nomes, o.sit), o.final_cents], paciente: o.patient_id, ...(o.sale_id || o.sit === "declined" ? {} : { acoes: ["vender"], orcamento: o.id }) })), { total: true }),
      ],
    };
  }));

  router.get("/relatorios/relacionamento", rota((cid, q) => {
    const p = periodo(q);
    const mes = /^(0[1-9]|1[0-2])$/.test(String(q.mes || "")) ? q.mes : getSaoPauloTodayDateStr().slice(5, 7);
    const dias = [60, 90, 180, 365].includes(Number(q.sumido)) ? Number(q.sumido) : 90;
    const hoje = getSaoPauloTodayDateStr();
    const niver = db.prepare("SELECT id, name, phone, birth_date FROM patients WHERE clinic_id = ? AND archived_at IS NULL AND substr(birth_date, 6, 2) = ? ORDER BY substr(birth_date, 9, 2), name").all(cid, mes);
    const sumidos = db.prepare(`
        SELECT p.id, p.name, p.phone, substr(MAX(a.starts_at), 1, 10) AS ultima FROM patients p JOIN appointments a ON a.patient_id = p.id AND a.status = 'completed'
        WHERE p.clinic_id = ? AND p.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM appointments f WHERE f.patient_id = p.id AND f.starts_at >= ? AND f.status NOT IN ('cancelled', 'no_show'))
        GROUP BY p.id HAVING ultima < ? ORDER BY ultima DESC LIMIT 1000
      `).all(cid, hoje, addDaysToDateStr(hoje, -dias));
    const novos = novosEm(db, cid, p);
    const msgs = db.prepare(`SELECT s.kind, s.status, s.error, p.id AS pid, p.name, ${DIA_CRIADO("COALESCE(s.sent_at, s.created_at)")} AS dia FROM automation_sends s LEFT JOIN patients p ON p.id = s.patient_id WHERE s.clinic_id = ? AND ${DIA_CRIADO("COALESCE(s.sent_at, s.created_at)")} BETWEEN ? AND ? ORDER BY s.created_at DESC LIMIT 1000`).all(cid, p.de, p.ate);
    const contato = (r) => ({ paciente: r.id, acoes: r.phone ? ["whatsapp"] : [] });
    const STATUS = { enviada: "Enviada", falhou: "Não saiu", ignorada: "Não saiu", enviando: "Enviando" };
    return {
      cartoes: [
        cartao("niver", "Aniversários no mês", niver.length, "numero"),
        cartao("sumidos", `Sem vir há ${dias} dias ou mais`, sumidos.length, "numero", "E sem horário marcado"),
        cartao("novos", "Clientes novos no período", novos.length, "numero"),
        cartao("msgs", "Mensagens automáticas", msgs.length, "numero", "No período"),
      ],
      tabelas: [
        tabela("niver", "Aniversariantes", ["Dia", "Paciente", "Faz|numero"], niver.map((r) => ({ c: [`${r.birth_date.slice(8, 10)}/${r.birth_date.slice(5, 7)}`, r.name, Number(hoje.slice(0, 4)) - Number(r.birth_date.slice(0, 4))], ...contato(r) })), { vazio: "Ninguém faz aniversário neste mês." }),
        tabela("sumidos", "Sem vir", ["Paciente", "Última vez|data", "Dias|numero"], sumidos.map((r) => ({ c: [r.name, r.ultima, diasEntre(r.ultima, hoje)], ...contato(r) })), { vazio: "Ninguém está sumido." }),
        tabela("conheceu", "Como os novos conheceram a clínica", ["Origem", "Clientes|numero", "Do total|pct"], conheceu(novos).map((g) => [g.chave, g.n, parte(g.n, novos.length)]), { total: true }),
        tabela("mensagens", "Mensagens automáticas", ["Dia|data", "Paciente", "Mensagem", "Situação"], msgs.map((m) => ({ c: [m.dia, m.name || "", AUTOMACOES[m.kind]?.nome || m.kind, de_(STATUS, m.status)], paciente: m.pid || undefined }))),
      ],
    };
  }));

  /* ---------- Auditoria ---------- */
  const CAMPOS = {
    starts_at: "Horário", duration_min: "Duração", professional_id: "Profissional", service_id: "Serviço", status: "Situação", price_cents: "Preço", notes: "Observações", patient_id: "Paciente", total_cents: "Total", discount_cents: "Desconto", undone_at: "Desfeita em",
    name: "Nome", final_cents: "Valor", expires_on: "Validade", cancelled_at: "Cancelado em", valid_until: "Válido até", title: "Título", items_json: "Itens", amount_cents: "Valor", method: "Forma", due_date: "Vencimento", category: "Categoria", description: "Descrição", note: "Observação",
    phone: "Telefone", email: "E-mail", tags_json: "Etiquetas", archived_at: "Arquivado em", cpf: "CPF", birth_date: "Nascimento", sex: "Sexo", social_name: "Nome social", address_json: "Endereço", emergency_contact_json: "Contato de emergência", installments: "Parcelas", starts_on: "Início", ends_on: "Fim", terms: "Texto", client_name: "Cliente",
  };
  const ONDE = { appointments: "Agenda", sales: "Venda", patient_plans: "Plano", proposals: "Orçamento", transactions: "Lançamento", patients: "Ficha", stock_purchases: "Compra", contracts: "Contrato", signature_requests: "Documento para assinar" };
  const STATUS_DE = { appointments: { ...SITUACAO, blocked: "Bloqueio" }, proposals: ORCAMENTO, transactions: { paid: "Pago", pending: "Em aberto", cancelled: "Cancelado" } };
  const AREAS = new Set(["agenda", "venda", "dinheiro", "ficha", "contrato", "compra"]);

  router.get("/relatorios/auditoria", rota((cid, q) => {
    const p = periodo(q);
    if (q.area && !AREAS.has(q.area)) throw falha(400, "Escolha a área.", "INVALID_AREA");
    const nomes = new Map([...db.prepare("SELECT id, name FROM professionals WHERE clinic_id = ?").all(cid), ...db.prepare("SELECT id, name FROM services WHERE clinic_id = ?").all(cid)].map((x) => [x.id, x.name]));
    const cat = nomeadorDeCategorias(db, cid);
    const dataBr = (v) => {
      const s = String(v);
      const iso = s.endsWith("Z") ? new Date(Date.parse(s) - 3 * 3600_000).toISOString() : s;
      return `${iso.slice(0, 10).split("-").reverse().join("/")}${iso.length > 10 ? ` ${iso.slice(11, 16)}` : ""}`;
    };
    const valor = (tbl, campo, v) => {
      if (v === null || v === "") return "vazio";
      if (campo.endsWith("_cents")) return (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      if (campo === "status") return de_(STATUS_DE[tbl] || {}, v);
      if (campo === "professional_id" || campo === "service_id") return nomes.get(v) || "não está mais na lista";
      if (campo === "method") return forma(v);
      if (campo === "category") return cat(v).name;
      if (campo === "tags_json") return safeJsonParse(v, []).join(", ") || "vazio";
      if (campo === "duration_min") return `${v} min`;
      return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? dataBr(v) : String(v);
    };
    const b = busca(q.q);
    const inicio = new Date(`${p.de}T00:00:00-03:00`).toISOString();
    const fim = new Date(`${addDaysToDateStr(p.ate, 1)}T00:00:00-03:00`).toISOString();
    const linhas = db.prepare(`
        SELECT c.*, p.name AS paciente FROM change_log c LEFT JOIN patients p ON p.id = c.patient_id
        WHERE c.clinic_id = ? AND c.created_at >= ? AND c.created_at < ? AND (? = '' OR c.area = ?) AND (? = '' OR c.op = 'excluiu' OR (c.op = 'mudou' AND (c.diff_json LIKE '%"cancelled"%' OR c.diff_json LIKE '%"undone_at"%' OR c.diff_json LIKE '%"cancelled_at"%' OR c.diff_json LIKE '%"archived_at"%')))
        ORDER BY c.created_at DESC, c.rowid DESC LIMIT 5000
      `).all(cid, inicio, fim, String(q.area || ""), String(q.area || ""), q.excluidos === "1" ? "1" : "")
      .filter((c) => !b || simples(`${c.author} ${c.paciente || ""}`).includes(b));
    const cortado = linhas.length > 1000;
    const vis = linhas.slice(0, 1000).map((c) => {
      const dif = safeJsonParse(c.diff_json, []);
      const nome = (d) => CAMPOS[d[0]] || d[0];
      const [antes, depois] = [1, 2].map((i) => dif.filter((d) => d.length === 3 && (c.op === "mudou" || (d[i] !== null && d[i] !== 0 && d[i] !== "[]"))).map((d) => `${nome(d)}: ${valor(c.tbl, d[0], d[i])}`).join("; "));
      const mudos = dif.filter((d) => d.length === 1).map(nome);
      return {
        c: [dataBr(c.created_at), c.author, ONDE[c.tbl] || c.tbl, { criou: "Criou", mudou: "Mudou", excluiu: "Excluiu" }[c.op], c.paciente || "", c.op === "criou" ? "" : antes, c.op === "excluiu" ? "" : [depois, mudos.length ? `Também mudou: ${mudos.join(", ")}` : ""].filter(Boolean).join("; ")],
        paciente: c.paciente ? c.patient_id : undefined,
      };
    });
    const desde = db.prepare("SELECT MIN(created_at) AS v FROM change_log WHERE clinic_id = ?").get(cid).v;
    return {
      cartoes: [],
      tabelas: [tabela("auditoria", "O que mudou", ["Quando", "Quem", "Onde", "O que fez", "Paciente", "Antes", "Depois"], vis, { vazio: "Nenhuma mudança com estes filtros." })],
      nota: [`O histórico começou ${desde ? `em ${dataBr(desde).slice(0, 10)}` : "agora"}: o que mudou antes disso não foi guardado.`, "CPF, endereço e observações aparecem só como mudados, sem o conteúdo.", cortado ? "A lista mostra as 1.000 mudanças mais recentes: escolha um período menor para ver as outras." : ""].filter(Boolean).join(" "),
    };
  }));

  /* ---------- Painéis ---------- */
  const abertos = (mov, type) => mov.filter((m) => m.type === type && m.status === "pending");

  router.get("/relatorios/painel", rota((cid, q) => {
    const p = periodo(q);
    if (diasEntre(p.de, p.ate) > 370) throw falha(400, "Escolha no máximo um ano.", "INVALID_RANGE");
    const hoje = getSaoPauloTodayDateStr();
    const dados = { vendas: todasAsVendas(db, cid), mov: movimentos(db, cid) };
    const n = diasEntre(p.de, p.ate) + 1;
    // Do dia 1 em diante compara com os mesmos dias do mês anterior (mês cheio, com o mês inteiro); o resto, com os dias logo antes.
    const m = p.de.slice(0, 7);
    const mesCheio = p.de === `${m}-01` && p.ate === fimDoMes(m);
    const outro = mudaMes(m, -1);
    const mesmoDia = `${outro}-${p.ate.slice(8)}`;
    const antes = mesCheio ? { de: `${outro}-01`, ate: fimDoMes(outro) }
      : p.de === `${m}-01` && p.ate.startsWith(m) ? { de: `${outro}-01`, ate: mesmoDia < fimDoMes(outro) ? mesmoDia : fimDoMes(outro) }
      : { de: addDaysToDateStr(p.de, -n), ate: addDaysToDateStr(p.de, -1) };
    const ano = { de: anoAntes(p.de), ate: mesCheio ? fimDoMes(anoAntes(p.de).slice(0, 7)) : anoAntes(p.ate) };
    const a = numeros(cid, dados, p);
    const nome = nomeadorDeCategorias(db, cid);
    const lista = (l, chave, ini, som, v) => agrupar(l, chave, ini, som).sort((x, y) => y[v] - x[v]);
    const [receber, pagar] = [abertos(dados.mov, "income"), abertos(dados.mov, "expense")];
    const doPeriodo = (l) => soma(l.filter((x) => naFaixa(x.vence || "", p)), (x) => x.v);
    const vencido = (l) => soma(l.filter((x) => x.vence && x.vence < hoje), (x) => x.v);
    const calendario = new Map();
    const diaDe = (d) => calendario.get(d) || calendario.set(d, { dia: d, agendados: 0, vendido: 0, recebido: 0, despesas: 0 }).get(d);
    if (n <= 62) for (let i = 0; i < n; i += 1) diaDe(addDaysToDateStr(p.de, i));
    for (const x of a.as) if (!x.fora) diaDe(x.dia).agendados += 1;
    for (const v of a.vs) diaDe(v.dia).vendido += v.total;
    for (const x of a.rec) diaDe(x.pago).recebido += x.v;
    for (const x of a.desp) diaDe(x.pago).despesas += x.v;
    const fim = p.ate.slice(0, 7);
    const meses = Array.from({ length: 6 }, (_, i) => mudaMes(fim, i - 5)).map((x) => {
      const f = { de: `${x}-01`, ate: fimDoMes(x) };
      const rec = pagosEm(dados.mov, "income", f);
      return { mes: x, rotulo: nomeMes(x), receitas: soma(rec, (y) => y.v), despesas: soma(pagosEm(dados.mov, "expense", f), (y) => y.v) + soma(rec, (y) => y.taxa) };
    });
    return {
      periodo: p, periodoAntes: antes, periodoAno: ano,
      atual: a.n, antes: numeros(cid, dados, antes).n, ano: numeros(cid, dados, ano).n,
      aberto: { receber: doPeriodo(receber), pagar: doPeriodo(pagar), receberVencido: vencido(receber), pagarVencido: vencido(pagar) },
      dias: [...calendario.values()].sort((x, y) => (x.dia < y.dia ? -1 : 1)),
      servicos: lista(a.as.filter((x) => !x.fora), (x) => x.service_id || "_", (x) => ({ nome: x.service_id ? x.servico : "Sem serviço", n: 0, valor: 0 }), (g, x) => { g.n += 1; g.valor += x.valor; }, "n"),
      itens: itensVendidos(a.vs).sort((x, y) => y.net - x.net).map((i) => ({ chave: i.chave, nome: i.name, n: i.qty, valor: i.net })),
      profissionais: lista(a.as.filter((x) => !x.fora), (x) => x.professional_id || "_", (x) => ({ nome: x.prof || "Sem profissional", n: 0, valor: 0 }), (g, x) => { g.n += 1; g.valor += x.valor; }, "n"),
      despesas: lista(a.desp, (x) => nome(x.category).maeId, (x) => ({ nome: nome(x.category).mae || nome(x.category).name, n: 0, valor: 0 }), (g, x) => { g.n += 1; g.valor += x.v; }, "valor"),
      formas: lista(a.rec, (x) => x.method || "_", (x) => ({ nome: forma(x.method), n: 0, valor: 0 }), (g, x) => { g.n += 1; g.valor += x.v; }, "valor"),
      meses,
    };
  }));

  /** A lista que forma um número do painel. */
  router.get("/relatorios/painel/lista", rota((cid, q) => {
    const p = periodo(q);
    const [qual, ...resto] = String(q.qual || "").split(":");
    const id = resto.join(":");
    const hoje = getSaoPauloTodayDateStr();
    const nome = nomeadorDeCategorias(db, cid);
    const as = (f, t) => ({ tabelas: [tabelaAgenda(atendimentos(db, cid, p.de, p.ate).filter(f), t)] });
    const vs = (f, t) => ({ tabelas: [tabelaVendas(todasAsVendas(db, cid).filter((v) => naFaixa(v.dia, p) && f(v)), t)] });
    const pagos = (type, f, t) => ({ tabelas: [tabelaDinheiro(pagosEm(movimentos(db, cid), type, p).filter(f).sort((x, y) => (x.pago < y.pago ? 1 : -1)), t, nome)] });
    const abertas = (type, f, t) => ({ tabelas: [tabelaDinheiro(abertos(movimentos(db, cid), type).filter(f).sort((x, y) => (x.vence < y.vence ? -1 : 1)), t, nome, true)] });
    const sim = () => true;
    const LISTAS = {
      agendados: () => as((a) => !a.fora, "Agendamentos"),
      atendidos: () => as((a) => a.status === "completed", "Atendidos"),
      faltas: () => as((a) => a.status === "no_show", "Faltas"),
      cancelados: () => as((a) => a.status === "cancelled", "Cancelados"),
      servico: () => as((a) => !a.fora && (a.service_id || "_") === id, "Agendamentos do serviço"),
      profissional: () => as((a) => !a.fora && (a.professional_id || "_") === id, "Agendamentos do profissional"),
      vendas: () => vs(sim, "Vendas"),
      item: () => vs((v) => v.itens.some((i) => `${i.grupo}:${i.ref}` === id), "Vendas com este item"),
      recebido: () => pagos("income", sim, "Recebido"),
      forma: () => pagos("income", (x) => (x.method || "_") === id, `Recebido em ${forma(id)}`),
      despesas: () => pagos("expense", sim, "Despesas pagas"),
      categoria: () => pagos("expense", (x) => nome(x.category).maeId === id, "Despesas da categoria"),
      receber: () => abertas("income", (x) => naFaixa(x.vence || "", p), "A receber no período"),
      pagar: () => abertas("expense", (x) => naFaixa(x.vence || "", p), "A pagar no período"),
      receberVencido: () => abertas("income", (x) => x.vence && x.vence < hoje, "Recebimentos atrasados"),
      pagarVencido: () => abertas("expense", (x) => x.vence && x.vence < hoje, "Contas atrasadas"),
      novos: () => ({ tabelas: [tabela("novos", "Clientes novos", ["Dia|data", "Paciente", "Como conheceu"], novosEm(db, cid, p).map((n) => ({ c: [n.dia, n.name, n.referral_name || "Não informado"], paciente: n.id })))] }),
      dia: () => ({ tabelas: [...as((a) => !a.fora, "Agendamentos").tabelas, ...vs(sim, "Vendas").tabelas, ...pagos("income", sim, "Recebido").tabelas, ...pagos("expense", sim, "Despesas pagas").tabelas] }),
    };
    if (!Object.hasOwn(LISTAS, qual)) throw falha(400, "Lista não encontrada.", "INVALID_LIST");
    return { cartoes: [], ...LISTAS[qual]() };
  }));

  return router;
}
