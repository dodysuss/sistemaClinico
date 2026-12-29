/**
 * Ferramentas da base de pacientes: importar planilha, unir cadastros repetidos, bloquear o link de agendamento
 * de uma pessoa e os sinais usados nos filtros da lista (plano ativo, valor em aberto, sem documento assinado).
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { makeId, normalizePhoneDigits, safeJsonParse } from "./db.mjs";
import { validCpf } from "./documentos-br.mjs";
import { pacientesComPlanoAtivo } from "./planos.mjs";
import { agoraIso, autorDe, comErro, digitos, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { getSaoPauloTodayDateStr } from "./routes-public.mjs";
import { audit } from "./security.mjs";

const MAX_LINHAS = 10_000;
const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

export function ensureClientesSchema(db) {
  if (!db.prepare("PRAGMA table_info(patients)").all().some((c) => c.name === "online_off_at")) {
    db.exec("ALTER TABLE patients ADD COLUMN online_off_at TEXT DEFAULT NULL");
  }
}

const semAcento = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** DDD + 8 últimos números: o mesmo celular com e sem o nono dígito dá a mesma chave. */
const chaveFone = (v) => {
  const d = normalizePhoneDigits(v);
  return /^55\d{10,11}$/.test(d) ? d.slice(2, 4) + d.slice(-8) : d.length >= 10 ? d : "";
};

/** Para os filtros da lista. */
export function sinaisDosPacientes(db, clinicId) {
  const conjunto = (sql) => new Set(db.prepare(sql).all(clinicId).map((r) => r.id));
  return {
    comPlano: pacientesComPlanoAtivo(db, clinicId),
    assinou: conjunto("SELECT DISTINCT patient_id AS id FROM signature_requests WHERE clinic_id = ? AND status = 'assinado'"),
    emAberto: new Map(
      db.prepare("SELECT patient_id AS id, SUM(amount_cents) AS n FROM transactions WHERE clinic_id = ? AND type = 'income' AND status = 'pending' AND patient_id IS NOT NULL GROUP BY patient_id").all(clinicId).map((r) => [r.id, r.n]),
    ),
  };
}

// ---------------------------------------------------------------- planilha

function lerData(v) {
  const s = limpo(v, 30);
  if (!s) return "";
  // Data do Excel: dias desde 30/12/1899.
  if (/^\d{3,5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000).toISOString().slice(0, 10);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let iso = m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : "";
  if (!m && (m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(\s|$)/))) {
    const ano = m[3].length === 4 ? m[3] : String(Number(m[3]) + (Number(m[3]) > Number(getSaoPauloTodayDateStr().slice(2, 4)) ? 1900 : 2000));
    iso = `${ano}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return ehData(iso) && iso >= "1900-01-01" && iso <= getSaoPauloTodayDateStr() ? iso : null;
}

/** Uma linha da planilha vira um cadastro. O que não der para entender vai para as observações: nada se perde calado. */
function lerLinha(l, ddd) {
  const avisos = [];
  const sobra = [];
  const estranho = (rotulo, valor) => {
    avisos.push(`${rotulo} não reconhecido`);
    sobra.push(`${rotulo} na planilha: ${limpo(valor, 80)}`);
  };
  let fone = digitos(l.telefone).replace(/^0+/, "");
  if (ddd && (fone.length === 8 || fone.length === 9)) fone = ddd + fone;
  let phone = normalizePhoneDigits(fone);
  if (fone && !/^\d{12,15}$/.test(phone)) {
    estranho("Telefone", l.telefone);
    phone = "";
  }
  // O Excel costuma comer os zeros da frente do CPF.
  let cpf = digitos(l.cpf);
  if (cpf.length >= 8 && cpf.length < 11) cpf = cpf.padStart(11, "0");
  if (cpf && !validCpf(cpf)) {
    estranho("CPF", l.cpf);
    cpf = "";
  }
  let nascimento = lerData(l.nascimento);
  if (nascimento === null) {
    estranho("Nascimento", l.nascimento);
    nascimento = "";
  }
  let email = limpo(l.email, 140).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    estranho("E-mail", l.email);
    email = "";
  }
  const sexo = semAcento(l.sexo)[0];
  const uf = limpo(l.uf, 2).toUpperCase();
  return {
    avisos,
    p: {
      name: limpo(l.nome, 140).replace(/\s+/g, " "),
      phone,
      cpf,
      nascimento,
      email,
      sex: sexo === "f" ? "F" : sexo === "m" ? "M" : "",
      source: limpo(l.origem, 60) || "importacao",
      tags: [...new Set(limpo(l.etiquetas, 400).split(/[,;|]/).map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 20),
      notes: [limpo(l.observacoes, 2000), ...sobra].filter(Boolean).join("\n"),
      desde: lerData(l.desde) || "",
      address: {
        cep: digitos(l.cep).slice(0, 8), street: limpo(l.rua, 160), number: limpo(l.numero, 20), complement: limpo(l.complemento, 80),
        neighborhood: limpo(l.bairro, 100), city: limpo(l.cidade, 100), state: UFS.has(uf) ? uf : "",
      },
    },
  };
}

// ---------------------------------------------------------------- união

const VAZIO_CLINICO = /^(nenhum|nenhuma|nega|negou|n[aã]o|nkda|sem)\b/i;
/** Junta textos clínicos sem repetir; "nenhuma conhecida" cai fora se o outro cadastro informa algo. */
function juntarTexto(a, b) {
  const partes = [a, b].map((t) => String(t || "").trim()).filter(Boolean);
  if (partes.length < 2 || semAcento(partes[0]) === semAcento(partes[1])) return partes[0] || "";
  const comDado = partes.filter((t) => !VAZIO_CLINICO.test(t));
  return (comDado.length ? comDado : partes.slice(0, 1)).join("; ");
}
const temAlgo = (json) => Object.values(safeJsonParse(json, {})).some((v) => v && v !== true);

/** Toda tabela que aponta para o paciente, lida do próprio banco: módulo novo entra sozinho. */
function tabelasDoPaciente(db) {
  const out = [];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
    for (const f of db.prepare(`PRAGMA foreign_key_list("${name}")`).all()) if (f.table === "patients") out.push([name, f.from]);
  }
  return out;
}

export function createClientesRouter(db) {
  ensureClientesSchema(db);
  const router = express.Router();
  const rota = comErro("clientes");
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const soGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "Só a gestão faz isto.", "ROLE_FORBIDDEN");
  };
  const achar = (req, id) => {
    const p = db.prepare("SELECT * FROM patients WHERE id = ? AND clinic_id = ? AND archived_at IS NULL").get(String(id || ""), req.clinic.id);
    if (!p) throw falha(404, "Paciente não encontrado.", "NOT_FOUND");
    return p;
  };
  const conta = (sql, id) => db.prepare(sql).get(id).n;
  const resumo = (p) => ({
    id: p.id,
    name: p.name,
    phone: p.phone,
    email: p.email,
    cpf: p.cpf,
    birthDate: p.birth_date,
    createdAt: p.created_at,
    atendimentos: conta("SELECT COUNT(*) AS n FROM appointments WHERE patient_id = ? AND status != 'cancelled'", p.id),
    prontuario: conta("SELECT COUNT(*) AS n FROM clinical_notes WHERE patient_id = ?", p.id),
    planos: conta("SELECT COUNT(*) AS n FROM patient_plans WHERE patient_id = ? AND cancelled_at IS NULL", p.id),
  });

  /** Pares que parecem a mesma pessoa. */
  router.get("/repetidos", rota((req, res) => {
    soGestao(req);
    const todos = db.prepare("SELECT * FROM patients WHERE clinic_id = ? AND archived_at IS NULL ORDER BY created_at, id").all(req.clinic.id);
    const pares = new Map();
    const cpfDe = (p) => (digitos(p.cpf).length === 11 ? digitos(p.cpf) : "");
    const agrupar = (motivo, chave) => {
      const primeiro = new Map();
      for (const p of todos) {
        const k = chave(p);
        if (!k) continue;
        const a = primeiro.get(k);
        if (!a) {
          primeiro.set(k, p);
          continue;
        }
        const diferentes = (cpfDe(a) && cpfDe(p) && cpfDe(a) !== cpfDe(p)) || (motivo === "nome" && a.birth_date && p.birth_date && a.birth_date !== p.birth_date);
        if (!diferentes && !pares.has(`${a.id}|${p.id}`)) pares.set(`${a.id}|${p.id}`, { motivo, a, b: p });
      }
    };
    agrupar("cpf", cpfDe);
    agrupar("telefone", (p) => chaveFone(p.phone));
    agrupar("nome", (p) => (semAcento(p.name).includes(" ") ? semAcento(p.name) : ""));
    const lista = [...pares.values()];
    res.json({ total: lista.length, pares: lista.slice(0, 50).map((x) => ({ motivo: x.motivo, a: resumo(x.a), b: resumo(x.b) })) });
  }));

  router.get("/comparar", rota((req, res) => {
    soGestao(req);
    res.json({ a: resumo(achar(req, req.query.a)), b: resumo(achar(req, req.query.b)) });
  }));

  /** Une dois cadastros: tudo do `outroId` passa para o `manterId`, e o cadastro repetido deixa de existir. */
  router.post("/unir", rota((req, res) => {
    soGestao(req);
    const { manterId, outroId } = req.body || {};
    if (manterId === outroId) throw falha(400, "Escolha dois cadastros diferentes.", "SAME_PATIENT");
    transacao(db, () => {
      const a = achar(req, manterId);
      const b = achar(req, outroId);
      const [cpfA, cpfB] = [digitos(a.cpf), digitos(b.cpf)];
      if (cpfA && cpfB && cpfA !== cpfB) throw falha(409, "Os dois cadastros têm CPFs diferentes. Se for a mesma pessoa, corrija o CPF errado antes de unir.", "CPF_CONFLICT");

      // O que muda de um cadastro para o outro fica anotado, para não perder um segundo telefone ou e-mail.
      const difere = [
        b.name !== a.name && `nome "${b.name}"`,
        b.phone && a.phone && b.phone !== a.phone && `telefone ${b.phone}`,
        b.email && a.email && b.email !== a.email && `e-mail ${b.email}`,
        b.birth_date && a.birth_date && b.birth_date !== a.birth_date && `nascimento ${b.birth_date.split("-").reverse().join("/")}`,
        temAlgo(a.address_json) && temAlgo(b.address_json) && a.address_json !== b.address_json && `endereço ${Object.values(safeJsonParse(b.address_json, {})).filter(Boolean).join(", ")}`,
      ].filter(Boolean);
      const [, mes, dia] = getSaoPauloTodayDateStr().split("-");
      const notes = [a.notes, b.notes !== a.notes && b.notes, difere.length && `Cadastro unido em ${dia}/${mes}/${getSaoPauloTodayDateStr().slice(0, 4)}. O outro tinha: ${difere.join("; ")}.`].filter(Boolean).join("\n");
      const junto = {
        allergies: juntarTexto(a.allergies, b.allergies),
        medications: juntarTexto(a.medications, b.medications),
        chief_complaint: juntarTexto(a.chief_complaint, b.chief_complaint),
      };
      if (junto.allergies.length > 1000 || junto.medications.length > 1000 || junto.chief_complaint.length > 1000 || notes.length > 6000) {
        throw falha(400, "Os textos de alergias, medicamentos, queixa ou observações ficam grandes demais juntos. Resuma um deles antes de unir.", "TEXT_TOO_LONG");
      }
      const agora = agoraIso();
      // Acesso de emergência foi dado para uma ficha só: não passa a valer para a ficha unida.
      db.prepare("UPDATE break_glass_access SET expires_at = ? WHERE patient_id = ? AND expires_at > ?").run(agora, b.id, agora);
      const tabelas = tabelasDoPaciente(db);
      for (const [t, col] of tabelas) db.prepare(`UPDATE "${t}" SET "${col}" = ? WHERE "${col}" = ?`).run(a.id, b.id);
      for (const [t, col] of tabelas) if (conta(`SELECT COUNT(*) AS n FROM "${t}" WHERE "${col}" = ?`, b.id)) throw falha(500);
      db.prepare("DELETE FROM patients WHERE id = ? AND clinic_id = ?").run(b.id, req.clinic.id);

      const ou = (k) => (String(a[k] ?? "").trim() ? a[k] : b[k]);
      const menor = (x, y) => (x && y ? (x < y ? x : y) : x || y);
      const maior = (x, y) => (x && y ? (x > y ? x : y) : x || y);
      const tags = [...new Map([...safeJsonParse(a.tags_json, []), ...safeJsonParse(b.tags_json, [])].map((t) => [semAcento(t), t])).values()];
      const etapas = [...safeJsonParse(a.stage_history_json, []), ...safeJsonParse(b.stage_history_json, [])].sort((x, y) => String(x.at || "").localeCompare(String(y.at || "")));
      const novo = {
        phone: ou("phone"), email: ou("email"), cpf: ou("cpf"), birth_date: ou("birth_date"), sex: ou("sex"), mother_name: ou("mother_name"),
        social_name: ou("social_name"), race_color: ou("race_color"), blood_type: ou("blood_type"), contract_id: a.contract_id || b.contract_id,
        ...(a.referral_name ? {} : { referral_id: b.referral_id, referral_name: b.referral_name, referral_by: b.referral_by }),
        utm_source: ou("utm_source"), utm_campaign: ou("utm_campaign"),
        address_json: temAlgo(a.address_json) ? a.address_json : b.address_json,
        emergency_contact_json: temAlgo(a.emergency_contact_json) ? a.emergency_contact_json : b.emergency_contact_json,
        triage_json: temAlgo(a.triage_json) ? a.triage_json : b.triage_json,
        ...junto,
        notes,
        tags_json: JSON.stringify(tags),
        stage_history_json: JSON.stringify(etapas),
        estimated_value_cents: Math.max(a.estimated_value_cents, b.estimated_value_cents),
        // Quem pediu para não receber mensagens, ou foi bloqueado no link, continua assim.
        auto_msgs_off_at: a.auto_msgs_off_at || b.auto_msgs_off_at,
        online_off_at: a.online_off_at || b.online_off_at,
        last_visit_at: maior(a.last_visit_at, b.last_visit_at),
        created_at: menor(a.created_at, b.created_at),
        updated_at: agora,
      };
      const cols = Object.keys(novo);
      db.prepare(`UPDATE patients SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).run(...cols.map((c) => novo[c] ?? null), a.id);
    });
    audit(db, req, "patient.merge", { meta: { patientId: manterId, unidoDe: outroId } });
    res.json({ ok: true, id: manterId });
  }));

  /** Confere (simular) ou grava as linhas da planilha. Quem já tem cadastro é pulado, nunca alterado. */
  router.post("/importar", rota((req, res) => {
    soGestao(req);
    const linhas = req.body?.linhas;
    if (!Array.isArray(linhas) || !linhas.length) throw falha(400, "A planilha está vazia.", "EMPTY");
    if (linhas.length > MAX_LINHAS) throw falha(400, `Importe até ${MAX_LINHAS.toLocaleString("pt-BR")} linhas por vez.`, "TOO_MANY");
    const ddd = /^[1-9]\d$/.test(String(req.body.ddd || "")) ? String(req.body.ddd) : "";
    const simular = req.body.simular !== false;
    const executar = () => {
      const fones = new Map();
      const cpfs = new Map();
      const nomes = new Map();
      const registrar = (p) => {
        const [f, c, n] = [chaveFone(p.phone), digitos(p.cpf), semAcento(p.name)];
        if (f) fones.set(f, p.name);
        if (c) cpfs.set(c, p.name);
        nomes.set(n, [...(nomes.get(n) || []), p]);
      };
      for (const p of db.prepare("SELECT name, phone, cpf, birth_date AS nascimento, archived_at FROM patients WHERE clinic_id = ?").all(req.clinic.id)) registrar(p);
      const inserir = simular ? null : db.prepare(`
        INSERT INTO patients (id, clinic_id, name, phone, email, cpf, sex, birth_date, stage, source, address_json, tags_json, stage_history_json, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'lead_site', ?, ?, ?, ?, ?, ?, ?)
      `);
      const agora = agoraIso();
      return linhas.map((l) => {
        const { p, avisos } = lerLinha(l && typeof l === "object" ? l : {}, ddd);
        if (p.name.length < 2) return { status: "erro", nome: p.name, motivo: "Sem nome" };
        const f = chaveFone(p.phone);
        if (p.cpf && cpfs.has(p.cpf)) return { status: "repetido", nome: p.name, motivo: `CPF já cadastrado: ${cpfs.get(p.cpf)}` };
        if (f && fones.has(f)) return { status: "repetido", nome: p.name, motivo: `Telefone já cadastrado: ${fones.get(f)}` };
        // Mesmo nome só conta como repetido quando nada mostra que são pessoas diferentes.
        const igual = (nomes.get(semAcento(p.name)) || []).some((x) => {
          const [fx, cx] = [chaveFone(x.phone), digitos(x.cpf)];
          if ((p.cpf && cx) || (p.nascimento && x.nascimento)) return p.nascimento === x.nascimento && !(p.cpf && cx);
          return !f || !fx;
        });
        if (igual) return { status: "repetido", nome: p.name, motivo: "Mesmo nome de um cadastro que já existe" };
        registrar(p);
        inserir?.run(
          makeId("pat"), req.clinic.id, p.name, p.phone, p.email, p.cpf, p.sex, p.nascimento, p.source, JSON.stringify(p.address), JSON.stringify(p.tags),
          JSON.stringify([{ from: null, stage: "lead_site", at: agora, note: "Importado de planilha", by: autorDe(req) }]), p.notes, p.desde ? `${p.desde}T12:00:00.000Z` : agora, agora,
        );
        return { status: "novo", nome: p.name, phone: p.phone, motivo: avisos.join(" · ") };
      });
    };
    const itens = simular ? executar() : transacao(db, executar);
    const total = (s) => itens.filter((i) => i.status === s).length;
    if (!simular) audit(db, req, "patient.import", { meta: { novos: total("novo"), repetidos: total("repetido"), erros: total("erro") } });
    res.json({
      simulado: simular,
      novos: total("novo"),
      repetidos: total("repetido"),
      erros: total("erro"),
      avisos: itens.filter((i) => i.status === "novo" && i.motivo).length,
      itens: itens.map((i, n) => ({ linha: n + 2, ...i })).sort((x, y) => Number(x.status === "novo" && !x.motivo) - Number(y.status === "novo" && !y.motivo)).slice(0, 200),
    });
  }));

  /** Libera ou bloqueia o agendamento pelo link da clínica para esta pessoa. */
  router.put("/:id/link", rota((req, res) => {
    if (!hasAccess(req, "recepcao")) throw falha(403, "Só a recepção e a gestão mudam isto.", "ROLE_FORBIDDEN");
    const p = achar(req, req.params.id);
    const pode = req.body?.pode === true;
    db.prepare("UPDATE patients SET online_off_at = ? WHERE id = ?").run(pode ? null : agoraIso(), p.id);
    audit(db, req, "patient.online_booking", { meta: { patientId: p.id, pode } });
    res.json({ pode });
  }));

  return router;
}
