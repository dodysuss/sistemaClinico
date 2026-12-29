/**
 * Apagar qualquer registro, com volta. O que sai das telas e das contas vai inteiro para a lixeira (as linhas do banco,
 * com tudo o que depende delas) e pode ser restaurado. Prontuário e documento assinado ficam guardados: a lei manda
 * manter por 20 anos, então restauram, mas não se apagam de vez. O registro de auditoria não muda.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { makeId } from "./db.mjs";
import { agoraIso, autorDe, comErro, falha, limpo, transacao } from "./rotas-util.mjs";
import { audit } from "./security.mjs";

/* ---------- O que dá para apagar ---------- */
const SITUACAO = {
  scheduled: "Marcado", confirmed: "Confirmado", waiting: "Chegou", in_progress: "Em atendimento", completed: "Atendido", no_show: "Faltou", cancelled: "Cancelado", blocked: "Bloqueado",
  paid: "Pago", pending: "Em aberto", rascunho: "Rascunho", ativo: "Ativo", encerrado: "Encerrado", cancelado: "Cancelado", draft: "Rascunho", finalized: "Finalizada", sent: "Enviado", viewed: "Visto", accepted: "Aceito", declined: "Recusado",
  aplicado: "Aplicado", planejado: "Planejado", pendente: "Esperando assinatura", visualizado: "Visto pelo paciente", assinado: "Assinado", recusado: "Recusado", expirado: "Vencido",
  pedido: "Pedido", chegou: "Chegou", avaliado: "Avaliado", entregue: "Entregue", granted: "Aceito", denied: "Recusado", revoked: "Revogado", suspenso: "Suspenso", concluido: "Concluído",
};
const servico = "(SELECT s.name FROM services s WHERE s.id = r.service_id)";
const produto = "(SELECT x.name FROM stock_products x WHERE x.id = r.product_id)";
const profissional = "(SELECT x.name FROM professionals x WHERE x.id = r.professional_id)";
const desfeito = "CASE WHEN r.undone_at IS NULL THEN '' ELSE 'Desfeito' END";
const FICHA = "CASE r.kind WHEN 'avaliacao' THEN 'Avaliação: ' WHEN 'evolucao' THEN 'Evolução: ' ELSE 'Anamnese: ' END";

/** tabela, grupo e os textos da lista (SQL fixo daqui; `r` é o registro). */
export const TIPOS = {
  atendimento: { nome: "Atendimentos", um: "Atendimento", tabela: "appointments", onde: "r.kind != 'block'", titulo: `COALESCE(${servico}, NULLIF(r.title, ''), 'Atendimento')`, sub: profissional, data: "r.starts_at", valor: "r.price_cents", situacao: "r.status" },
  bloqueio: { nome: "Bloqueios da agenda", um: "Bloqueio da agenda", tabela: "appointments", onde: "r.kind = 'block'", titulo: "COALESCE(NULLIF(r.title, ''), 'Bloqueio')", sub: profissional, data: "r.starts_at" },
  tarefa: { nome: "Tarefas da recepção", um: "Tarefa", tabela: "recepcao_tarefas", titulo: "r.title", data: "r.created_at", situacao: "CASE WHEN r.done_at IS NULL THEN 'Em aberto' ELSE 'Feita' END" },
  venda: { nome: "Vendas", um: "Venda", tabela: "sales", titulo: "COALESCE((SELECT group_concat(i.name, ', ') FROM sale_items i WHERE i.sale_id = r.id), 'Venda')", data: "r.created_at", valor: "r.total_cents", situacao: "CASE WHEN r.undone_at IS NULL THEN '' ELSE 'Desfeita' END" },
  lancamento: { nome: "Contas e pagamentos", um: "Lançamento", tabela: "transactions", titulo: "r.description", sub: "CASE r.type WHEN 'income' THEN 'Receita' ELSE 'Despesa' END", data: "COALESCE(r.paid_at, r.due_date, r.created_at)", valor: "r.amount_cents", situacao: "r.status" },
  caixa: { nome: "Movimentos do caixa", um: "Movimento do caixa", tabela: "cash_moves", onde: "r.transaction_id IS NULL AND r.sale_id IS NULL", titulo: "COALESCE(NULLIF(r.description, ''), r.kind)", data: "r.created_at", valor: "r.amount_cents", situacao: desfeito },
  transferencia: { nome: "Transferências entre contas", um: "Transferência", tabela: "finance_moves", titulo: "COALESCE((SELECT name FROM finance_accounts WHERE id = r.from_id), 'Conta') || ' para ' || COALESCE((SELECT name FROM finance_accounts WHERE id = r.to_id), 'conta')", data: "r.created_at", valor: "r.amount_cents", situacao: desfeito },
  repasse: { nome: "Repasses", um: "Repasse", tabela: "payouts", titulo: "'Repasse de ' || r.professional_name", data: "r.created_at", valor: "r.amount_cents" },
  contrato: { nome: "Contratos e convênios", um: "Contrato", tabela: "contracts", titulo: "r.number || ' · ' || r.title", sub: "r.client_name", data: "r.created_at", valor: "r.total_cents", situacao: "r.status" },
  orcamento: { nome: "Orçamentos", um: "Orçamento", tabela: "proposals", titulo: "r.title", data: "r.created_at", valor: "r.final_cents", situacao: "r.status" },
  plano: { nome: "Planos e pacotes vendidos", um: "Plano vendido", tabela: "patient_plans", titulo: "r.name", data: "r.created_at", valor: "r.final_cents", situacao: "CASE WHEN r.cancelled_at IS NULL THEN '' ELSE 'Cancelado' END" },
  sessao: { nome: "Sessões usadas", um: "Sessão usada", tabela: "plan_sessions", paciente: "(SELECT v.patient_id FROM patient_plans v WHERE v.id = r.patient_plan_id)", titulo: "'Sessão de ' || (SELECT v.name FROM patient_plans v WHERE v.id = r.patient_plan_id)", data: "r.used_on", situacao: desfeito },
  voucher: { nome: "Vouchers", um: "Voucher", tabela: "vouchers", titulo: "r.title || ' · ' || r.code", data: "r.created_at" },
  voucher_uso: { nome: "Usos de voucher", um: "Uso de voucher", tabela: "voucher_uses", titulo: "'Uso de ' || (SELECT v.title FROM vouchers v WHERE v.id = r.voucher_id)", data: "r.created_at", valor: "r.amount_cents", situacao: desfeito },
  compra: { nome: "Compras", um: "Compra", tabela: "stock_purchases", titulo: "'Compra nº ' || r.n || COALESCE(' · ' || (SELECT x.name FROM stock_suppliers x WHERE x.id = r.supplier_id), '')", data: "r.created_at", valor: "r.total_cents", situacao: "CASE WHEN r.cancelled_at IS NULL THEN '' ELSE 'Cancelada' END" },
  estoque: { nome: "Movimentos do estoque", um: "Movimento do estoque", tabela: "stock_moves", titulo: `CASE WHEN r.qty_milli < 0 THEN 'Saída: ' ELSE 'Entrada: ' END || COALESCE(${produto}, 'produto')`, sub: "r.note", data: "r.created_at", situacao: desfeito },
  nota: { nome: "Evoluções e notas", um: "Nota do prontuário", tabela: "clinical_notes", clinico: true, titulo: "COALESCE(NULLIF(r.title, ''), 'Evolução')", sub: "r.author_name", data: "r.created_at", situacao: "r.status" },
  ficha: { nome: "Fichas preenchidas", um: "Ficha", tabela: "patient_anamneses", clinico: true, titulo: `${FICHA} || r.template_name`, sub: "r.created_by", data: "r.created_at" },
  injetavel: { nome: "Mapas de injetáveis", um: "Mapa de injetáveis", tabela: "injectable_maps", clinico: true, titulo: "COALESCE(NULLIF(r.title, ''), 'Mapa de injetáveis')", sub: "r.created_by", data: "COALESCE(r.applied_at, r.created_at)", situacao: "r.status" },
  planejamento: { nome: "Planejamentos 3D", um: "Planejamento 3D", tabela: "face_plans", clinico: true, titulo: "COALESCE(NULLIF(r.title, ''), 'Planejamento 3D')", sub: "r.created_by", data: "r.created_at" },
  foto: { nome: "Fotos", um: "Foto", tabela: "patient_photos", clinico: true, onde: "r.removed_at IS NULL", titulo: "'Foto: ' || r.momento || COALESCE(NULLIF(', ' || r.legenda, ', '), '')", sub: "r.created_by", data: "r.taken_on" },
  anexo: { nome: "Anexos", um: "Anexo", tabela: "anexos", clinico: true, titulo: "COALESCE(NULLIF(r.title, ''), r.file_name)", sub: "r.created_by", data: "r.created_at" },
  exame: { nome: "Exames", um: "Exame", tabela: "exames", clinico: true, titulo: "r.name", sub: "r.requested_by", data: "r.requested_at", situacao: "r.status" },
  assinatura: { nome: "Documentos para assinar", um: "Documento", tabela: "signature_requests", titulo: "r.title", sub: "r.created_by", data: "COALESCE(r.signed_at, r.created_at)", situacao: "r.status" },
  consentimento: { nome: "Consentimentos", um: "Consentimento", tabela: "patient_consents", clinico: true, titulo: "'Consentimento: ' || CASE r.category WHEN 'privacy_notice' THEN 'aviso de privacidade' WHEN 'procedure' THEN 'procedimento' WHEN 'communication_whatsapp' THEN 'mensagens pelo WhatsApp' WHEN 'communication_email' THEN 'mensagens por e-mail' WHEN 'ai_processing' THEN 'apoio de IA' WHEN 'data_sharing' THEN 'compartilhamento de dados' ELSE r.category END", sub: "r.recorded_by", data: "r.recorded_at", situacao: "r.status" },
  alergia: { nome: "Alergias", um: "Alergia", tabela: "patient_allergies", clinico: true, titulo: "'Alergia: ' || r.substance", sub: "r.recorded_by", data: "COALESCE(r.verified_at, r.updated_at)" },
  medicacao: { nome: "Medicações em uso", um: "Medicação", tabela: "patient_medications", clinico: true, titulo: "'Medicação: ' || r.name", sub: "r.recorded_by", data: "COALESCE(r.verified_at, r.updated_at)", situacao: "r.status" },
};

/** Nome do que vai junto, para a pessoa conferir antes. */
const NOMES = {
  transactions: ["pagamento ou cobrança", "pagamentos e cobranças"], cash_moves: ["movimento do caixa", "movimentos do caixa"], stock_moves: ["movimento do estoque", "movimentos do estoque"], stock_lots: ["lote do estoque", "lotes do estoque"],
  sale_items: ["item da venda", "itens da venda"], patient_plans: ["plano ou pacote vendido", "planos e pacotes vendidos"], plan_sessions: ["sessão usada", "sessões usadas"], voucher_uses: ["uso de voucher", "usos de voucher"],
  contracts: ["contrato", "contratos"], recepcao_tarefas: ["tarefa da recepção", "tarefas da recepção"], clinical_notes: ["adendo", "adendos"], clinical_documents: ["documento emitido", "documentos emitidos"],
  stock_purchase_items: ["item da compra", "itens da compra"], payout_items: ["recebimento do repasse", "recebimentos do repasse"],
};

/* ---------- Ligações que o banco não conhece ---------- */
/** Filhos que não existem sem o pai: saem e voltam com ele. */
const JUNTO = {
  sales: [["transactions", "sale_id"], ["cash_moves", "sale_id"], ["stock_moves", "sale_id"], ["patient_plans", "sale_id"], ["contracts", "sale_id"]],
  contracts: [["transactions", "contract_id"]],
  patient_plans: [["transactions", "patient_plan_id"], ["contracts", "patient_plan_id"], ["voucher_uses", "patient_plan_id"]],
  appointments: [["transactions", "appointment_id"], ["stock_moves", "appointment_id"], ["plan_sessions", "appointment_id"], ["voucher_uses", "appointment_id"], ["recepcao_tarefas", "appointment_id"]],
  proposals: [["transactions", "proposal_id"]],
  stock_purchases: [["transactions", "purchase_id"], ["stock_lots", "purchase_id"]],
  injectable_maps: [["stock_moves", "map_id"]],
  transactions: [["cash_moves", "transaction_id"]],
  clinical_notes: [["clinical_notes", "parent_note_id"]],
};
/** Só perdem a ligação; na volta, ligam de novo. */
const SOLTOS = {
  sales: [["proposals", "sale_id"]],
  contracts: [["appointments", "contract_id"], ["patients", "contract_id"]],
  transactions: [["stock_lots", "transaction_id"]],
  signature_requests: [["patient_anamneses", "signature_id"], ["patient_consents", "signature_id", ""]],
  face_plans: [["injectable_maps", "face_plan_id"]],
};
/** Dono de um pagamento, do mais forte para o mais fraco: quem é só citado não leva o dinheiro junto. */
const DONOS = [["sale_id", "sales"], ["patient_plan_id", "patient_plans"], ["purchase_id", "stock_purchases"], ["contract_id", "contracts"], ["proposal_id", "proposals"], ["appointment_id", "appointments"]];
const CLINICAS = new Set(["clinical_notes", "clinical_documents", "patient_anamneses", "injectable_maps", "face_plans", "patient_photos", "anexos", "exames", "patient_consents", "patient_allergies", "patient_medications"]);
const guardado = (t, l) => CLINICAS.has(t) || (t === "signature_requests" && l.status === "assinado") || (t === "appointments" && (["completed", "in_progress", "waiting"].includes(l.status) || Boolean(l.checked_in_at)));

export function ensureLixeiraSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lixeira (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      ref TEXT NOT NULL,
      titulo TEXT NOT NULL,
      detalhe TEXT NOT NULL DEFAULT '',
      patient_id TEXT DEFAULT NULL,
      valor_cents INTEGER DEFAULT NULL,
      motivo TEXT NOT NULL DEFAULT '',
      dados_json TEXT NOT NULL,
      protegido INTEGER NOT NULL DEFAULT 0,
      apagado_por TEXT NOT NULL DEFAULT '',
      apagado_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lixeira ON lixeira(clinic_id, apagado_em);
  `);
}

/** Paciente que tem prontuário na lixeira não pode ser apagado por inteiro. */
export const prontuarioNaLixeira = (db, clinicId, patientId) => db.prepare("SELECT COUNT(*) AS n FROM lixeira WHERE clinic_id = ? AND patient_id = ? AND protegido = 1").get(clinicId, patientId).n;
/** Números de contrato que estão na lixeira continuam reservados. */
export const contratosNaLixeira = (db, clinicId) =>
  db.prepare("SELECT json_extract(j.value, '$.l.number') AS number FROM lixeira x, json_each(x.dados_json, '$.linhas') j WHERE x.clinic_id = ? AND json_extract(j.value, '$.t') = 'contracts'").all(clinicId);

const plano = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function criarMotor(db) {
  const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
  const colunas = new Map(tabelas.map((t) => [t, new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name))]));
  const chaves = tabelas.flatMap((t) => db.prepare(`PRAGMA foreign_key_list(${t})`).all().map((f) => ({ de: t, col: f.from, para: f.table, some: f.on_delete === "CASCADE" })));

  /** Tudo o que sai com o registro e tudo o que só perde a ligação. */
  function juntar(tabela, linha) {
    const linhas = new Map();
    const soltas = new Map();
    const chave = (t, l) => `${t}:${l._r}`;
    const fila = [];
    const entrar = (t, l) => {
      if (linhas.has(chave(t, l))) return;
      linhas.set(chave(t, l), { t, l });
      fila.push([t, l]);
    };
    const tem = (t, id) => [...linhas.values()].some((x) => x.t === t && x.l.id === id);
    const soltar = (t, l, c, depois = null) => soltas.set(`${chave(t, l)}:${c}`, { t, r: l._r, id: l.id, c, antes: l[c], depois });
    const filhos = (t, c, id) => db.prepare(`SELECT rowid AS _r, * FROM ${t} WHERE ${c} = ?`).all(id);
    entrar(tabela, linha);
    while (fila.length) {
      const [t, l] = fila.shift();
      if (t === "payouts" && l.transaction_id) filhos("transactions", "id", l.transaction_id).forEach((x) => entrar("transactions", x));
      if (l.id === undefined) continue;
      for (const [ft, c] of JUNTO[t] || [])
        for (const f of filhos(ft, c, l.id)) {
          if (ft === "transactions") {
            // Pagamento de outra coisa (a venda, o plano) fica com ela. O sinal do orçamento volta a ser do orçamento.
            const forte = DONOS.slice(0, DONOS.findIndex((d) => d[0] === c)).some(([col, dono]) => f[col] && !tem(dono, f[col]));
            const doOrcamento = c === "sale_id" && f.proposal_id;
            if (forte || doOrcamento) {
              soltar(ft, f, c);
              if (doOrcamento && f.status === "cancelled" && !l.undone_at) soltar(ft, f, "status", "pending");
              continue;
            }
          }
          entrar(ft, f);
        }
      for (const f of chaves.filter((x) => x.para === t)) for (const x of filhos(f.de, f.col, l.id)) (f.some ? entrar(f.de, x) : soltar(f.de, x, f.col));
      for (const [ft, c, vazio = null] of SOLTOS[t] || []) for (const x of filhos(ft, c, l.id)) soltar(ft, x, c, vazio);
    }
    // Quem vai junto não precisa ser solto; a linha inteira já está guardada.
    for (const [k, s] of soltas) if (linhas.has(`${s.t}:${s.r}`)) soltas.delete(k);
    return { linhas: [...linhas.values()], soltas: [...soltas.values()], tem };
  }

  /** Sessão, voucher e desconto mudaram o preço do atendimento: sem eles, o preço volta. */
  function precos({ linhas, tem }) {
    const p = new Map();
    const somar = (id, v) => id && v && !tem("appointments", id) && p.set(id, (p.get(id) || 0) + v);
    for (const { t, l } of linhas) {
      if (t === "plan_sessions" && !l.undone_at) somar(l.appointment_id, l.covered_cents);
      if (t === "voucher_uses" && !l.undone_at) somar(l.appointment_id, l.amount_cents);
      if (t === "sale_items" && l.kind === "atendimento" && linhas.some((x) => x.t === "sales" && x.l.id === l.sale_id && !x.l.undone_at)) somar(l.ref_id, l.adjust_cents);
    }
    return [...p].map(([id, v]) => ({ id, v }));
  }

  /** O que impede apagar agora, em uma frase. */
  function impede(tipo, raiz, { linhas, tem }) {
    if (tipo === "lancamento") {
      if (raiz.sale_id) return "Este pagamento é de uma venda. Apague a venda, que ele sai junto.";
      if (raiz.purchase_id) return "Esta conta é de uma compra. Apague a compra, que ela sai junto.";
    }
    if (tipo === "plano" && raiz.sale_id) return "Este plano foi vendido junto com outros itens. Apague a venda, que ele sai junto.";
    if (tipo === "voucher_uso" && raiz.patient_plan_id) return "Este voucher foi usado em um plano vendido. Apague o plano, que o uso sai junto.";
    if (tipo === "caixa" && (raiz.sale_id || raiz.transaction_id)) return "Este movimento é de uma venda ou de um pagamento. Apague a venda ou o pagamento.";
    if (tipo === "estoque") {
      if (raiz.sale_id) return "Este movimento é de uma venda. Apague a venda, que ele sai junto.";
      if (raiz.map_id) return "Este movimento é de um mapa de injetáveis. Apague o mapa, que ele sai junto.";
      if (raiz.kind === "entrada" && db.prepare("SELECT purchase_id AS p FROM stock_lots WHERE id = ?").get(raiz.lot_id)?.p) return "Esta entrada é de uma compra. Apague a compra, que ela sai junto.";
    }
    const saldo = new Map();
    for (const { t, l } of linhas) {
      if (t === "transactions") {
        const pg = db.prepare("SELECT id FROM payouts WHERE transaction_id = ?").get(l.id);
        if (pg && !tem("payouts", pg.id)) return "Este é o pagamento de um repasse. Apague o repasse, que ele sai junto.";
        const it = db.prepare("SELECT payout_id AS id FROM payout_items WHERE transaction_id = ?").get(l.id);
        if (it && !tem("payouts", it.id)) return "Um recebimento daqui já entrou em um repasse pago ao profissional. Apague o repasse antes.";
      }
      if (t === "stock_lots" && db.prepare("SELECT 1 FROM stock_moves WHERE lot_id = ? AND kind != 'entrada' AND undone_at IS NULL").get(l.id)) return "Já saiu produto deste lote. Apague antes as vendas, aplicações ou saídas que usaram ele.";
      if (t === "stock_moves" && !l.undone_at && !tem("stock_lots", l.lot_id)) saldo.set(l.lot_id, (saldo.get(l.lot_id) || 0) + l.qty_milli);
    }
    for (const [lote, sai] of saldo) {
      const tinha = db.prepare("SELECT COALESCE(SUM(qty_milli), 0) AS v FROM stock_moves WHERE lot_id = ? AND undone_at IS NULL").get(lote).v;
      if (sai > 0 && tinha - sai < 0) return "O que entrou por este movimento já foi usado. Apague antes as saídas.";
    }
    return "";
  }

  function avisos({ linhas, soltas }, mudaPreco) {
    const a = [];
    const caixas = new Set(linhas.filter((x) => x.t === "cash_moves" && !x.l.undone_at).map((x) => x.l.session_id));
    if ([...caixas].some((id) => db.prepare("SELECT 1 FROM cash_sessions WHERE id = ? AND closed_at IS NOT NULL").get(id))) a.push("É de um caixa já fechado. Os totais que foram conferidos naquele dia não mudam.");
    if (linhas.some((x) => x.t === "stock_moves" && !x.l.undone_at && x.l.qty_milli < 0)) a.push("O produto usado volta para o estoque.");
    if (mudaPreco.length) a.push("O preço do atendimento volta a ser cobrado inteiro.");
    if (soltas.some((s) => s.t === "transactions" && s.c !== "status")) a.push("Pagamentos feitos por uma venda, plano ou orçamento continuam lá.");
    if (linhas.some((x) => x.t === "appointments") && soltas.some((s) => CLINICAS.has(s.t))) a.push("As notas, fichas e fotos deste atendimento continuam na ficha do paciente.");
    return a;
  }

  function apagar(pacote, mudaPreco) {
    for (const s of pacote.soltas) db.prepare(`UPDATE ${s.t} SET ${s.c} = ? WHERE rowid = ?`).run(s.depois, s.r);
    for (const { id, v } of mudaPreco) db.prepare("UPDATE appointments SET price_cents = MAX(0, price_cents + ?), updated_at = ? WHERE id = ?").run(v, agoraIso(), id);
    // Ao contrário: primeiro quem depende.
    for (const { t, l } of [...pacote.linhas].reverse()) db.prepare(`DELETE FROM ${t} WHERE rowid = ?`).run(l._r);
  }

  /** Chamar dentro de uma transação. */
  function voltar(dados) {
    db.exec("PRAGMA defer_foreign_keys = ON");
    const vem = new Set(dados.linhas.map(({ t, l }) => `${t}:${l.id}`));
    const existe = (t, id) => vem.has(`${t}:${id}`) || Boolean(db.prepare(`SELECT 1 FROM ${t} WHERE id = ?`).get(id));
    for (const { t, l } of dados.linhas) {
      const linha = { ...l };
      delete linha._r;
      for (const f of chaves.filter((x) => x.de === t && linha[x.col] != null))
        if (!existe(f.para, linha[f.col])) {
          if (f.some) throw falha(409, "Não dá para restaurar: o paciente ou o cadastro deste registro não existe mais.", "PARENT_GONE");
          linha[f.col] = null;
        }
      // Outra compra pode ter ficado com o número enquanto esta estava aqui.
      if (t === "stock_purchases" && db.prepare("SELECT 1 FROM stock_purchases WHERE clinic_id = ? AND n = ?").get(linha.clinic_id, linha.n)) linha.n = db.prepare("SELECT MAX(n) + 1 AS n FROM stock_purchases WHERE clinic_id = ?").get(linha.clinic_id).n;
      const cols = Object.keys(linha).filter((c) => colunas.get(t)?.has(c));
      try {
        db.prepare(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => linha[c]));
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw falha(409, "Não dá para restaurar: já existe outro registro igual no lugar deste.", "ALREADY_EXISTS");
        throw e;
      }
      // O banco escolhe conta e taxa de novo ao gravar um pagamento; aqui vale o que estava.
      if (t === "transactions") db.prepare("UPDATE transactions SET account_id = ?, fee_cents = ?, settle_on = ?, settle_parts = ? WHERE id = ?").run(linha.account_id ?? null, linha.fee_cents ?? 0, linha.settle_on ?? null, linha.settle_parts ?? 1, linha.id);
    }
    for (const s of dados.soltas) db.prepare(`UPDATE ${s.t} SET ${s.c} = ? WHERE id = ? AND ${s.c} IS ?`).run(s.antes, s.id, s.depois);
    for (const { id, v } of dados.precos || []) db.prepare("UPDATE appointments SET price_cents = MAX(0, price_cents - ?), updated_at = ? WHERE id = ?").run(v, agoraIso(), id);
    for (const { t, l } of dados.linhas)
      if (t === "appointments" && l.professional_id && ["scheduled", "confirmed", "blocked"].includes(l.status) && l.ends_at > agoraIso()) {
        const outro = db.prepare("SELECT 1 FROM appointments WHERE professional_id = ? AND id != ? AND status NOT IN ('cancelled', 'no_show') AND starts_at < ? AND ends_at > ?").get(l.professional_id, l.id, l.ends_at, l.starts_at);
        if (outro) throw falha(409, "Não dá para restaurar: o horário já foi ocupado por outro atendimento.", "SLOT_TAKEN");
      }
  }

  return { juntar, precos, impede, avisos, apagar, voltar, colunas };
}

export function createLixeiraRouter(db, { aoApagarDeVez = () => {} } = {}) {
  ensureLixeiraSchema(db);
  // Busca sem diferença de acento nem de maiúscula.
  db.function("lix_plano", { deterministic: true }, plano);
  let pronto = null;
  // As tabelas dos outros módulos são criadas ao subir; o mapa do banco é lido no primeiro uso.
  const motor = () => (pronto ||= criarMotor(db));
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("lixeira");
  router.use((req, res, next) => (hasAccess(req) ? next() : res.status(403).json({ error: "Só a gestão apaga e restaura registros.", code: "ROLE_FORBIDDEN" })));

  const tipoDe = (v) => {
    if (!Object.hasOwn(TIPOS, String(v || ""))) throw falha(400, "Escolha o tipo de registro.", "INVALID_TYPE");
    return TIPOS[v];
  };
  const consulta = (d) => {
    const temPaciente = d.paciente || motor().colunas.get(d.tabela).has("patient_id");
    return {
      campos: `r.id, ${d.titulo} AS titulo, ${d.sub || "''"} AS sub, ${d.data} AS data, ${d.valor || "NULL"} AS valor, ${d.situacao || "''"} AS situacao, ${temPaciente ? "p.id" : "NULL"} AS patient_id, ${temPaciente ? "p.name" : "''"} AS paciente`,
      de: `FROM ${d.tabela} r ${temPaciente ? `LEFT JOIN patients p ON p.id = ${d.paciente || "r.patient_id"}` : ""} WHERE r.clinic_id = ? ${d.onde ? `AND ${d.onde}` : ""}`,
    };
  };
  const formatar = (x) => ({ id: x.id, titulo: x.titulo || "Sem título", detalhe: [x.paciente, x.sub].filter(Boolean).join(" · "), data: x.data || "", valorCents: x.valor, situacao: SITUACAO[x.situacao] || x.situacao || "", patientId: x.patient_id });

  function preparar(req, tipo, id) {
    const d = tipoDe(tipo);
    const { campos, de } = consulta(d);
    const ref = String(id || "");
    const texto = db.prepare(`SELECT ${campos} ${de} AND r.id = ?`).get(req.clinic.id, ref);
    if (!texto) throw falha(404, "Registro não encontrado. Ele pode já ter sido apagado.", "NOT_FOUND");
    const raiz = db.prepare(`SELECT rowid AS _r, * FROM ${d.tabela} WHERE id = ? AND clinic_id = ?`).get(ref, req.clinic.id);
    let pacote = motor().juntar(d.tabela, raiz);
    // Entrada avulsa criou o lote e a despesa: os três saem juntos.
    if (tipo === "estoque" && raiz.kind === "entrada") {
      const lote = db.prepare("SELECT rowid AS _r, * FROM stock_lots WHERE id = ?").get(raiz.lot_id);
      const entradas = db.prepare("SELECT COUNT(*) AS n FROM stock_moves WHERE lot_id = ? AND kind = 'entrada'").get(raiz.lot_id).n;
      if (lote && !lote.purchase_id && entradas === 1) {
        pacote = motor().juntar("stock_lots", lote);
        const tx = lote.transaction_id && db.prepare("SELECT rowid AS _r, * FROM transactions WHERE id = ?").get(lote.transaction_id);
        if (tx) {
          const conta = motor().juntar("transactions", tx);
          const ja = new Set(pacote.linhas.map((x) => `${x.t}:${x.l._r}`));
          const linhas = [...pacote.linhas, ...conta.linhas.filter((x) => !ja.has(`${x.t}:${x.l._r}`))];
          pacote = { linhas, soltas: [...pacote.soltas, ...conta.soltas.filter((s) => !ja.has(`${s.t}:${s.r}`))], tem: (t, i) => linhas.some((x) => x.t === t && x.l.id === i) };
        }
      }
    }
    const mudaPreco = motor().precos(pacote);
    const protegido = pacote.linhas.some((x) => guardado(x.t, x.l));
    return { d, texto: formatar(texto), raiz, pacote, mudaPreco, protegido, impedimento: motor().impede(tipo, raiz, pacote) };
  }

  const resumoDoJunto = (pacote, raiz, tabela) => {
    const grupos = new Map();
    for (const { t, l } of pacote.linhas) {
      if ((t === tabela && l._r === raiz._r) || t === "sale_items" || t === "stock_purchase_items") continue;
      const g = grupos.get(t) || { t, n: 0, valorCents: 0, pagos: 0 };
      g.n += 1;
      if (t === "transactions" && l.status !== "cancelled") {
        g.valorCents += l.amount_cents;
        if (l.status === "paid") g.pagos += l.amount_cents;
      }
      grupos.set(t, g);
    }
    return [...grupos.values()].map((g) => ({ texto: `${g.n} ${(NOMES[g.t] || ["registro ligado", "registros ligados"])[g.n === 1 ? 0 : 1]}`, valorCents: g.valorCents, pagoCents: g.pagos }));
  };

  const PAGINA = 30;
  const pagina = (req) => Math.max(1, Math.min(10_000, Math.trunc(Number(req.query.pagina)) || 1));

  /** Escolher o que apagar: por tipo, com busca pelo título ou pelo paciente. */
  router.get("/registros", rota((req, res) => {
    const d = tipoDe(req.query.tipo);
    const { campos, de } = consulta(d);
    const q = plano(limpo(req.query.q, 80));
    const filtro = q ? "WHERE instr(lix_plano(titulo), ?) OR instr(lix_plano(paciente), ?) OR instr(lix_plano(sub), ?)" : "";
    const args = [req.clinic.id, ...(q ? [q, q, q] : [])];
    const base = `FROM (SELECT ${campos} ${de}) ${filtro}`;
    const total = db.prepare(`SELECT COUNT(*) AS n ${base}`).get(...args).n;
    const itens = db.prepare(`SELECT * ${base} ORDER BY data DESC, id LIMIT ${PAGINA} OFFSET ?`).all(...args, (pagina(req) - 1) * PAGINA);
    res.json({ total, porPagina: PAGINA, itens: itens.map(formatar) });
  }));

  router.get("/previa", rota((req, res) => {
    const p = preparar(req, String(req.query.tipo || ""), req.query.id);
    res.json({ tipo: p.d.um, registro: p.texto, junto: resumoDoJunto(p.pacote, p.raiz, p.d.tabela), avisos: motor().avisos(p.pacote, p.mudaPreco), protegido: p.protegido, impedimento: p.impedimento });
  }));

  router.post("/", rota((req, res) => {
    const tipo = String(req.body?.tipo || "");
    const motivo = limpo(req.body?.motivo, 300);
    const id = makeId("lix");
    const p = transacao(db, () => {
      const x = preparar(req, tipo, req.body?.id);
      if (x.impedimento) throw falha(409, x.impedimento, "DELETE_BLOCKED");
      if (x.protegido && motivo.length < 3) throw falha(400, "Diga por que está apagando este registro.", "REASON_REQUIRED");
      const dados = { linhas: x.pacote.linhas, soltas: x.pacote.soltas, precos: x.mudaPreco };
      motor().apagar(x.pacote, x.mudaPreco);
      db.prepare("INSERT INTO lixeira (id, clinic_id, tipo, ref, titulo, detalhe, patient_id, valor_cents, motivo, dados_json, protegido, apagado_por, apagado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, req.clinic.id, tipo, x.raiz.id, limpo(x.texto.titulo, 300), limpo(x.texto.detalhe, 300), x.texto.patientId || null, x.texto.valorCents ?? null, motivo, JSON.stringify(dados), x.protegido ? 1 : 0, autorDe(req), agoraIso());
      return x;
    });
    audit(db, req, "record.deleted", { meta: { tipo, ref: p.raiz.id, lixeiraId: id, linhas: p.pacote.linhas.length, protegido: p.protegido } });
    res.status(201).json({ id, protegido: p.protegido });
  }));

  const itemDe = (req) => {
    const x = db.prepare("SELECT * FROM lixeira WHERE id = ? AND clinic_id = ?").get(String(req.params.id), req.clinic.id);
    if (!x) throw falha(404, "Este registro não está mais na lixeira.", "NOT_FOUND");
    return x;
  };

  router.get("/", rota((req, res) => {
    const q = plano(limpo(req.query.q, 80));
    const onde = `WHERE clinic_id = ?${q ? " AND (instr(lix_plano(titulo), ?) OR instr(lix_plano(detalhe), ?))" : ""}`;
    const args = [req.clinic.id, ...(q ? [q, q] : [])];
    const total = db.prepare(`SELECT COUNT(*) AS n FROM lixeira ${onde}`).get(...args).n;
    const itens = db.prepare(`SELECT id, tipo, titulo, detalhe, valor_cents, motivo, protegido, apagado_por, apagado_em FROM lixeira ${onde} ORDER BY apagado_em DESC, rowid DESC LIMIT ${PAGINA} OFFSET ?`).all(...args, (pagina(req) - 1) * PAGINA);
    res.json({
      total, porPagina: PAGINA,
      tipos: Object.entries(TIPOS).map(([id, t]) => ({ id, nome: t.nome })),
      itens: itens.map((x) => ({ id: x.id, tipo: TIPOS[x.tipo]?.um || x.tipo, titulo: x.titulo, detalhe: x.detalhe, valorCents: x.valor_cents, motivo: x.motivo, protegido: Boolean(x.protegido), por: x.apagado_por, em: x.apagado_em })),
    });
  }));

  router.post("/:id/restaurar", rota((req, res) => {
    const x = transacao(db, () => {
      const item = itemDe(req);
      motor().voltar(JSON.parse(item.dados_json));
      db.prepare("DELETE FROM lixeira WHERE id = ?").run(item.id);
      return item;
    });
    audit(db, req, "record.restored", { meta: { tipo: x.tipo, ref: x.ref, lixeiraId: x.id } });
    res.json({ ok: true });
  }));

  router.delete("/:id", rota((req, res) => {
    const x = itemDe(req);
    if (x.protegido) throw falha(409, "Prontuário e documento assinado ficam guardados por 20 anos, como manda a lei. Ele já não aparece nas telas.", "RETENTION");
    db.prepare("DELETE FROM lixeira WHERE id = ?").run(x.id);
    aoApagarDeVez(req.clinic.id, JSON.parse(x.dados_json).linhas);
    audit(db, req, "record.purged", { meta: { tipo: x.tipo, ref: x.ref, lixeiraId: x.id } });
    res.json({ ok: true });
  }));

  return router;
}
