/**
 * Modelos da clínica (contratos, termos de consentimento e fichas com campos personalizados: anamnese,
 * avaliação e evolução) e as fichas preenchidas. O preenchido guarda uma cópia dos campos: mudar o modelo depois não
 * muda o que já está na ficha, e uma ficha salva não é alterada (faz-se outra).
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { MODELOS_FICHAS, MODELOS_INICIAIS, MODELOS_TERMOS, SO_DA_EQUIPE } from "./modelos-iniciais.mjs";
import { semAcento } from "./procedimentos.mjs";
import { agoraIso, atendimentoDe, autorDe, comErro, ehData, falha, limpo, pacienteDe } from "./rotas-util.mjs";
import { getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";
import { audit } from "./security.mjs";

export const TIPOS_MODELO = new Set(["contrato", "tcle", "anamnese", "avaliacao", "evolucao"]);
/** Modelos que se preenchem na ficha do paciente (os outros viram documento para assinar). */
const FICHAS = new Set(["anamnese", "avaliacao", "evolucao"]);
export const AREAS = new Set(["clinica", "facial", "capilar", "corporal"]);
const TIPOS_CAMPO = new Set(["titulo", "texto", "paragrafo", "numero", "data", "sim_nao", "escolha", "multipla"]);
const MAX_CAMPOS = 120;
/** Limite do documento enviado para assinar (o mesmo de assinaturas.mjs). */
const MAX_TEXTO = 30000;

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS document_templates (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      fields_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_document_templates ON document_templates(clinic_id, kind, active);
    CREATE TABLE IF NOT EXISTS patient_anamneses (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      appointment_id TEXT DEFAULT NULL REFERENCES appointments(id) ON DELETE SET NULL,
      template_id TEXT DEFAULT NULL,
      template_name TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT 'clinica',
      fields_json TEXT NOT NULL,
      answers_json TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      professional_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_patient_anamneses ON patient_anamneses(clinic_id, patient_id, created_at);
  `);
  ensureColumn(db, "clinics", "modelos_iniciais_at", "TEXT DEFAULT NULL");
  ensureColumn(db, "clinics", "modelos_fichas_at", "TEXT DEFAULT NULL");
  ensureColumn(db, "clinics", "modelos_termos_at", "TEXT DEFAULT NULL");
  ensureColumn(db, "patient_anamneses", "kind", "TEXT NOT NULL DEFAULT 'anamnese'");
  // Só na atualização: as perguntas do profissional que já vieram prontas ficam fora do link do paciente.
  if (!db.prepare("PRAGMA table_info(patient_anamneses)").all().some((x) => x.name === "signature_id")) {
    ensureColumn(db, "patient_anamneses", "signature_id", "TEXT DEFAULT NULL");
    for (const m of db.prepare("SELECT id, fields_json FROM document_templates WHERE kind = 'anamnese' AND created_by = 'Pulso'").all())
      db.prepare("UPDATE document_templates SET fields_json = ? WHERE id = ?").run(JSON.stringify(marcarEquipe(safeJsonParse(m.fields_json, []))), m.id);
  }
}

const marcarEquipe = (fields) => fields.map((f) => (SO_DA_EQUIPE.has(f.id) ? { ...f, equipe: true } : f));

/** Cada clínica recebe os modelos iniciais uma única vez (apagar não faz voltar). */
export function garantirModelosIniciais(db, clinicId) {
  const agora = agoraIso();
  // Pacotes: quem já tinha recebido os primeiros ganha só os que vieram depois.
  const novos = [["modelos_iniciais_at", MODELOS_INICIAIS], ["modelos_fichas_at", MODELOS_FICHAS], ["modelos_termos_at", MODELOS_TERMOS]]
    .flatMap(([coluna, lista]) => (db.prepare(`UPDATE clinics SET ${coluna} = ? WHERE id = ? AND ${coluna} IS NULL`).run(agora, clinicId).changes ? lista : []));
  if (!novos.length) return;
  const dela = db.prepare("SELECT name FROM document_templates WHERE clinic_id = ? AND kind = 'tcle'").all(clinicId).map((m) => semAcento(m.name));
  const ins = db.prepare("INSERT INTO document_templates (id, clinic_id, kind, area, name, body, fields_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pulso', ?, ?)");
  for (const m of novos.filter((x) => !x.busca || !dela.some((n) => x.busca.test(n)))) ins.run(makeId("mdl"), clinicId, m.kind, m.area, m.name, m.body, JSON.stringify(limparCampos(m.kind === "anamnese" ? marcarEquipe(m.fields) : m.fields)), agora, agora);
}

function limparCampos(raw) {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_CAMPOS) throw falha(400, `São no máximo ${MAX_CAMPOS} campos.`, "TOO_MANY_FIELDS");
  const usados = new Set();
  return raw.map((f, i) => {
    const label = limpo(f?.label, 200);
    const type = String(f?.type || "");
    if (!label) throw falha(400, `O campo ${i + 1} está sem nome.`, "INVALID_FIELD");
    if (!TIPOS_CAMPO.has(type)) throw falha(400, `Escolha o tipo do campo "${label}".`, "INVALID_FIELD");
    let id = String(f.id || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 40) || `c${i + 1}`;
    while (usados.has(id)) id = `${id.slice(0, 36)}_${i + 1}`;
    usados.add(id);
    const campo = { id, label, type };
    if (type === "escolha" || type === "multipla") {
      campo.options = [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => limpo(o, 120)).filter(Boolean))].slice(0, 40);
      if (campo.options.length < 2) throw falha(400, `Coloque ao menos duas opções em "${label}".`, "INVALID_FIELD");
    }
    if (type !== "titulo" && f.required) campo.required = true;
    if (type !== "titulo" && f.equipe) campo.equipe = true;
    // Só faz sentido destacar resposta que marca uma condição (sim/não ou opções).
    if (f.alerta && ["sim_nao", "multipla", "escolha"].includes(type)) campo.alerta = true;
    return campo;
  });
}

/** Respostas conferidas pelo tipo do campo; o que não é do modelo fica de fora. */
export function limparRespostas(fields, raw, { exigir = true } = {}) {
  const valores = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const f of fields) {
    if (f.type === "titulo") continue;
    const v = Object.hasOwn(valores, f.id) ? valores[f.id] : undefined;
    let r = "";
    if (f.type === "texto") r = limpo(v, 500);
    else if (f.type === "paragrafo") r = limpo(v, 4000);
    else if (f.type === "numero") {
      const t = String(v ?? "").trim().replace(",", ".");
      if (t && !/^-?\d{1,9}(\.\d{1,4})?$/.test(t)) throw falha(400, `"${f.label}" precisa ser um número.`, "INVALID_ANSWER");
      r = t;
    } else if (f.type === "data") {
      if (v && !ehData(v)) throw falha(400, `Confira a data em "${f.label}".`, "INVALID_ANSWER");
      r = v ? String(v) : "";
    } else if (f.type === "sim_nao") r = v === "sim" || v === "nao" ? v : "";
    else if (f.type === "escolha") r = f.options.includes(v) ? v : "";
    else if (f.type === "multipla") r = Array.isArray(v) ? f.options.filter((o) => v.includes(o)) : [];
    if (exigir && f.required && !r.length) throw falha(400, `Preencha "${f.label}".`, "REQUIRED_FIELD");
    if (r.length) out[f.id] = r;
  }
  return out;
}

const mostrar = (f, v) => (Array.isArray(v) ? v.join(", ") : f.type === "sim_nao" ? { sim: "Sim", nao: "Não" }[v] || "" : f.type === "data" && v ? v.split("-").reverse().join("/") : String(v ?? ""));
/** O que precisa saltar aos olhos na ficha: "sim" ou opção marcada em campo de alerta. */
export function alertasDe(fields, answers) {
  return fields
    .filter((f) => f.alerta && answers[f.id]?.length && answers[f.id] !== "nao")
    .map((f) => (f.type === "sim_nao" ? f.label.replace(/\?$/, "") : `${f.label}: ${mostrar(f, answers[f.id])}`));
}

const formatarModelo = (m) => ({
  id: m.id,
  kind: m.kind,
  area: m.area,
  name: m.name,
  body: m.body,
  fields: safeJsonParse(m.fields_json, []),
  active: Boolean(m.active),
  updatedAt: m.updated_at,
});

function formatarAnamnese(a) {
  const fields = safeJsonParse(a.fields_json, []);
  const answers = safeJsonParse(a.answers_json, {});
  return {
    id: a.id,
    kind: a.kind,
    peloPaciente: Boolean(a.signature_id),
    patientId: a.patient_id,
    appointmentId: a.appointment_id,
    templateId: a.template_id,
    name: a.template_name,
    area: a.area,
    fields,
    answers,
    alerts: alertasDe(fields, answers),
    createdBy: a.created_by,
    createdAt: a.created_at,
  };
}

/** Perguntas que vão no link do paciente: sem as da equipe e sem título que ficou vazio. */
export function camposDoPaciente(fields) {
  const l = fields.filter((f) => !f.equipe);
  return l.filter((f, i) => f.type !== "titulo" || (l[i + 1] && l[i + 1].type !== "titulo"));
}

/** O que o paciente assina e o comprovante mostra. Sem respostas, sai o questionário em branco. */
export function textoDaFicha(title, fields, answers = {}) {
  return [title, "", ...fields.map((f) => (f.type === "titulo" ? `\n${f.label.toUpperCase()}` : `${f.label}${/[?:]$/.test(f.label) ? "" : ":"} ${mostrar(f, answers[f.id]) || "(não respondido)"}`))].join("\n");
}

/** Anamnese respondida pelo link: entra na ficha com os campos que foram mostrados e a assinatura ligada. */
export function guardarFichaDoPaciente(db, r, ficha, answers, { autor, em }) {
  const id = makeId("ana");
  db.prepare(`
    INSERT INTO patient_anamneses (id, clinic_id, patient_id, template_id, template_name, kind, area, fields_json, answers_json, created_by, signature_id, created_at)
    VALUES (?, ?, ?, ?, ?, 'anamnese', ?, ?, ?, ?, ?, ?)
  `).run(id, r.clinic_id, r.patient_id, ficha.templateId, ficha.name, ficha.area, JSON.stringify(ficha.fields), JSON.stringify(answers), autor, r.id, em);
  return id;
}

const LACUNA = "____________________";

/** Troca {{paciente.nome}} e {{campo.x}} pelos dados; o que falta vira uma lacuna para completar à mão. */
export function preencherTexto(body, dados) {
  return String(body).replace(/\{\{\s*([a-z0-9_.]+)\s*\}\}/gi, (_t, chave) => {
    const k = String(chave).toLowerCase();
    return (Object.hasOwn(dados, k) && dados[k]) || LACUNA;
  });
}

/** Dados do paciente, da clínica e do profissional que os modelos sabem preencher. */
export function dadosDoTexto(clinica, p, prof) {
  const end = safeJsonParse(p.address_json, {});
  const cpf = String(p.cpf || "").replace(/\D/g, "");
  return {
    "paciente.nome": p.name,
    "paciente.cpf": cpf.length === 11 ? cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : p.cpf,
    "paciente.nascimento": ehData(String(p.birth_date || "").slice(0, 10)) ? p.birth_date.slice(0, 10).split("-").reverse().join("/") : "",
    "paciente.telefone": p.phone,
    "paciente.endereco": [[end.street, end.number].filter(Boolean).join(", "), end.neighborhood, [end.city, end.state].filter(Boolean).join("/")].filter(Boolean).join(" · "),
    "clinica.nome": clinica.name,
    "clinica.cnpj": clinica.cnpj,
    "clinica.endereco": [clinica.address, [clinica.city, clinica.state].filter(Boolean).join("/")].filter(Boolean).join(" · "),
    "clinica.cidade": clinica.city,
    "clinica.razao_social": clinica.razao_social || clinica.name,
    "clinica.responsavel": clinica.responsavel_nome,
    "clinica.responsavel_registro": clinica.responsavel_registro,
    "profissional.nome": prof?.name,
    "profissional.registro": prof?.registry,
    "data.hoje": getSaoPauloTodayDateStr().split("-").reverse().join("/"),
  };
}

const reais = (cents) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const diaBr = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join("/");
const COMO = { pix: "no Pix", dinheiro: "em dinheiro", cartao_credito: "no cartão de crédito", cartao_debito: "no cartão de débito", transferencia: "por transferência" };

/** Vendas do caixa e planos que valem, do mais novo ao mais velho. Preço é assunto do balcão e da gestão. */
function vendasDoPaciente(db, req, patientId) {
  if (!hasAccess(req, "recepcao")) return [];
  const vendas = db.prepare("SELECT * FROM sales WHERE clinic_id = ? AND patient_id = ? AND undone_at IS NULL ORDER BY created_at DESC LIMIT 50").all(req.clinic.id, patientId).map((v) => {
    const itens = db.prepare("SELECT name, qty, net_cents, professional_id FROM sale_items WHERE sale_id = ? ORDER BY rowid").all(v.id);
    return {
      chave: `venda:${v.id}`,
      tipo: "venda",
      nome: itens.map((i) => i.name).join(", ").slice(0, 120),
      em: v.created_at,
      dia: toSaoPauloIso(v.created_at).slice(0, 10),
      bruto: v.gross_cents,
      desconto: v.discount_cents,
      total: v.total_cents,
      itens: itens.map((i) => `- ${i.qty}x ${i.name}: ${reais(i.net_cents)}`),
      validade: "",
      professionalId: itens.find((i) => i.professional_id)?.professional_id || "",
      coluna: "sale_id",
      id: v.id,
    };
  });
  const planos = db.prepare("SELECT * FROM patient_plans WHERE clinic_id = ? AND patient_id = ? AND cancelled_at IS NULL AND sale_id IS NULL ORDER BY created_at DESC LIMIT 50").all(req.clinic.id, patientId).map((v) => ({
    chave: `plano:${v.id}`,
    tipo: "plano",
    nome: v.name,
    em: v.created_at,
    dia: toSaoPauloIso(v.created_at).slice(0, 10),
    bruto: v.price_cents,
    desconto: v.discount_cents,
    total: v.final_cents,
    itens: [`${v.name}:`, ...safeJsonParse(v.items_json, []).map((i) => `- ${i.sessions}x ${i.name}`)],
    validade: v.expires_on ? diaBr(v.expires_on) : "sem prazo de validade",
    professionalId: v.professional_id || "",
    coluna: "patient_plan_id",
    id: v.id,
  }));
  return [...vendas, ...planos].sort((a, b) => b.em.localeCompare(a.em));
}

function vendaDoPaciente(db, req, patientId, chave) {
  const v = vendasDoPaciente(db, req, patientId).find((x) => x.chave === String(chave));
  if (!v) throw falha(404, "Venda não encontrada para este paciente.", "SALE_NOT_FOUND");
  return v;
}

/** O que foi pago, junto por forma e parcelas, e depois o que falta, por vencimento. */
function pagamentoDaVenda(db, v) {
  const linhas = db.prepare(`SELECT amount_cents, method, installments, status, due_date FROM transactions WHERE ${v.coluna} = ? AND type = 'income' AND status IN ('paid', 'pending') ORDER BY due_date, created_at`).all(v.id);
  const juntar = (status, chaveDe) => {
    const m = new Map();
    for (const l of linhas.filter((x) => x.status === status)) m.set(chaveDe(l), (m.get(chaveDe(l)) || 0) + l.amount_cents);
    return [...m].filter(([, cents]) => cents > 0);
  };
  const pagos = juntar("paid", (l) => `${COMO[l.method] || ""}${l.installments > 1 ? ` em ${l.installments} vezes` : ""}`.trim());
  const abertos = juntar("pending", (l) => String(l.due_date || "").slice(0, 10));
  return [...pagos.map(([como, c]) => `${reais(c)} ${como} (pago)`), ...abertos.map(([dia, c]) => `${reais(c)} a pagar até ${diaBr(dia)}`)].join("; ");
}

function dadosDaVenda(db, v) {
  return {
    professionalId: v.professionalId,
    textos: {
      "venda.itens": v.itens.join("\n"),
      "venda.valor": reais(v.total),
      "venda.valor_sem_desconto": reais(v.bruto),
      "venda.desconto": v.desconto > 0 ? reais(v.desconto) : "sem desconto",
      "venda.pagamento": pagamentoDaVenda(db, v),
      "venda.data": diaBr(v.dia),
      "venda.validade": v.validade,
    },
  };
}

export function createModelosRouter(db) {
  ensureSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("modelos");

  const exigeGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "Só a gestão muda os modelos.", "ROLE_FORBIDDEN");
  };
  const modeloDe = (req, id = req.params.id) => {
    const m = db.prepare("SELECT * FROM document_templates WHERE id = ? AND clinic_id = ?").get(String(id || ""), req.clinic.id);
    if (!m) throw falha(404, "Modelo não encontrado.", "NOT_FOUND");
    return m;
  };

  router.get("/modelos", rota((req, res) => {
    garantirModelosIniciais(db, req.clinic.id);
    const kind = TIPOS_MODELO.has(req.query.kind) ? req.query.kind : null;
    const todos = req.query.todos === "1";
    const rows = db
      .prepare(`SELECT * FROM document_templates WHERE clinic_id = ? ${todos ? "" : "AND active = 1"} ${kind ? "AND kind = ?" : ""} ORDER BY active DESC, kind, name COLLATE NOCASE`)
      .all(...[req.clinic.id, kind].filter(Boolean));
    // Quantas fichas já saíram de cada modelo, só para a tela de modelos.
    const usos = todos ? new Map(db.prepare("SELECT template_id, COUNT(*) AS n FROM patient_anamneses WHERE clinic_id = ? GROUP BY template_id").all(req.clinic.id).map((x) => [x.template_id, x.n])) : null;
    res.json({ modelos: rows.map((m) => ({ ...formatarModelo(m), ...(usos ? { usos: usos.get(m.id) || 0 } : {}) })) });
  }));

  function lerModelo(b, atual = null) {
    const kind = atual ? atual.kind : String(b.kind || "");
    if (!TIPOS_MODELO.has(kind)) throw falha(400, "Escolha o tipo do modelo.", "INVALID_KIND");
    const name = limpo(b.name, 140);
    if (name.length < 3) throw falha(400, "Dê um nome ao modelo.", "INVALID_NAME");
    const fields = limparCampos(b.fields);
    let area = "";
    let body = "";
    if (FICHAS.has(kind)) {
      area = AREAS.has(b.area) ? b.area : "clinica";
      if (!fields.some((f) => f.type !== "titulo")) throw falha(400, "Coloque ao menos uma pergunta.", "EMPTY_TEMPLATE");
    } else {
      body = limpo(b.body, MAX_TEXTO);
      if (body.length < 20) throw falha(400, "Escreva o texto do documento.", "EMPTY_TEMPLATE");
    }
    return { kind, name, area, body, fields };
  }

  router.post("/modelos", rota((req, res) => {
    exigeGestao(req);
    const m = lerModelo(req.body || {});
    const id = makeId("mdl");
    const agora = agoraIso();
    db.prepare("INSERT INTO document_templates (id, clinic_id, kind, area, name, body, fields_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, req.clinic.id, m.kind, m.area, m.name, m.body, JSON.stringify(m.fields), autorDe(req), agora, agora);
    audit(db, req, "template.created", { meta: { modeloId: id, kind: m.kind } });
    res.status(201).json({ modelo: formatarModelo(modeloDe(req, id)) });
  }));

  router.put("/modelos/:id", rota((req, res) => {
    exigeGestao(req);
    const atual = modeloDe(req);
    const m = lerModelo(req.body || {}, atual);
    db.prepare("UPDATE document_templates SET name = ?, area = ?, body = ?, fields_json = ?, active = ?, updated_at = ? WHERE id = ?")
      .run(m.name, m.area, m.body, JSON.stringify(m.fields), req.body?.active === false ? 0 : 1, agoraIso(), atual.id);
    audit(db, req, "template.updated", { meta: { modeloId: atual.id } });
    res.json({ modelo: formatarModelo(modeloDe(req)) });
  }));

  router.delete("/modelos/:id", rota((req, res) => {
    exigeGestao(req);
    const m = modeloDe(req);
    db.prepare("DELETE FROM document_templates WHERE id = ?").run(m.id);
    audit(db, req, "template.deleted", { meta: { modeloId: m.id, kind: m.kind, nome: m.name } });
    res.json({ ok: true });
  }));

  /** Vendas e planos do paciente que podem entrar no contrato. */
  router.get("/modelos/vendas", rota((req, res) => {
    const p = pacienteDe(db, req, req.query.patientId);
    res.json({ vendas: vendasDoPaciente(db, req, p.id).map((v) => ({ id: v.chave, tipo: v.tipo, nome: v.nome, data: v.dia, totalCents: v.total })) });
  }));

  /** Texto pronto do contrato ou termo para um paciente (ainda dá para editar antes de enviar). */
  router.post("/modelos/:id/preparar", rota((req, res) => {
    const m = modeloDe(req);
    if (FICHAS.has(m.kind)) throw falha(400, "Esta ficha se preenche na ficha do paciente.", "INVALID_KIND");
    const p = pacienteDe(db, req, req.body?.patientId);
    const fields = safeJsonParse(m.fields_json, []);
    const valores = limparRespostas(fields, req.body?.valores);
    const clinica = db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id);
    const venda = req.body?.venda ? dadosDaVenda(db, vendaDoPaciente(db, req, p.id, req.body.venda)) : null;
    const profId = String(req.body?.professionalId || req.professionalId || venda?.professionalId || "");
    const prof = profId ? db.prepare("SELECT name, registry FROM professionals WHERE id = ? AND clinic_id = ?").get(profId, req.clinic.id) : null;
    const dados = { ...dadosDoTexto(clinica, p, prof), ...venda?.textos };
    for (const f of fields) if (f.type !== "titulo") dados[`campo.${f.id}`] = mostrar(f, valores[f.id]);
    res.json({ title: m.name, text: preencherTexto(m.body, dados).slice(0, MAX_TEXTO) });
  }));

  // ------------------------------------------------------------------ fichas preenchidas
  router.get("/anamneses", rota((req, res) => {
    const p = pacienteDe(db, req, req.query.patientId);
    const rows = db.prepare("SELECT * FROM patient_anamneses WHERE clinic_id = ? AND patient_id = ? ORDER BY created_at DESC LIMIT 200").all(req.clinic.id, p.id);
    res.json({ anamneses: rows.map(formatarAnamnese) });
  }));

  router.post("/anamneses", rota((req, res) => {
    const b = req.body || {};
    const p = pacienteDe(db, req, b.patientId);
    const m = modeloDe(req, b.templateId);
    if (!FICHAS.has(m.kind)) throw falha(400, "Escolha uma ficha de anamnese, avaliação ou evolução.", "INVALID_KIND");
    const a = atendimentoDe(db, req, b.appointmentId, p.id);
    const fields = safeJsonParse(m.fields_json, []);
    const answers = limparRespostas(fields, b.answers);
    if (!Object.keys(answers).length) throw falha(400, "Preencha ao menos uma resposta.", "EMPTY_ANSWERS");
    const id = makeId("ana");
    db.prepare(`
      INSERT INTO patient_anamneses (id, clinic_id, patient_id, appointment_id, template_id, template_name, kind, area, fields_json, answers_json, created_by, professional_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.clinic.id, p.id, a?.id || null, m.id, m.name, m.kind, m.area, m.fields_json, JSON.stringify(answers), autorDe(req), req.professionalId || null, agoraIso());
    audit(db, req, "anamnese.created", { meta: { anamneseId: id, patientId: p.id, kind: m.kind, area: m.area } });
    res.status(201).json({ anamnese: formatarAnamnese(db.prepare("SELECT * FROM patient_anamneses WHERE id = ?").get(id)) });
  }));

  return router;
}
