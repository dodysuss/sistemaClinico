/**
 * Configurações da clínica: dados da empresa, expediente e exceções, regras do agendamento pelo site e preferências.
 */
import express from "express";
import { aparenciaDocs, assinaturaDaClinica, lerAparencia, lerAssinatura } from "./aparencia-docs.mjs";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { ensureColumn, makeId, normalizePhoneDigits, safeJsonParse } from "./db.mjs";
import { normalizarCnpj, validCpf } from "./documentos-br.mjs";
import { diaDosPeriodos, ensureExpedienteSchema, getDayRule, lerPeriodos, minutosDaHora, pausaNoCaminho } from "./expediente.mjs";
import { agoraIso, autorDe, comErro, digitos, ehData, falha, limpo, transacao } from "./rotas-util.mjs";
import { podeVerPaciente } from "./routes-admin.mjs";
import { audit } from "./security.mjs";
import { dispatchWebhookEvent } from "./webhooks.mjs";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const TIPOS = new Set(["folga", "ferias", "feriado", "especial"]);
const VISOES = new Set(["", "list", "day", "week", "month"]);
const ANTECEDENCIAS = new Set([15, 30, 60, 120, 240, 720, 1440, 2880, 4320, 10080]);
const SINAL_HORAS = new Set([0, 1, 2, 4, 6, 12, 24, 48]);
const MAX_AVISO = 200;
const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

export function ensureConfiguracoesSchema(db) {
  ensureExpedienteSchema(db);
  for (const c of ["razao_social", "inscricao_estadual", "inscricao_municipal", "responsavel_nome", "responsavel_cpf", "responsavel_registro", "endereco_json", "online_aviso", "online_sinal_desde", "pref_agenda_visao"]) {
    ensureColumn(db, "clinics", c, "TEXT NOT NULL DEFAULT ''");
  }
  for (const [c, v] of [["online_ativo", 1], ["online_cancelar", 1], ["online_antecedencia_min", 15], ["online_sinal_horas", 0], ["pref_telefone_obrigatorio", 1], ["pref_aviso_parecido", 1], ["pref_esconder_caixa", 0]]) {
    ensureColumn(db, "clinics", c, `INTEGER NOT NULL DEFAULT ${v}`);
  }
  ensureColumn(db, "clinics", "assinatura_secret", "TEXT NOT NULL DEFAULT ''");
  // Uma vez só: o azul era a cor que toda clínica recebia ao ser criada. Quem quiser azul escolhe de novo em Cores do site.
  if (!db.prepare("PRAGMA table_info(clinics)").all().some((c) => c.name === "docs_aparencia_json")) {
    ensureColumn(db, "clinics", "docs_aparencia_json", "TEXT NOT NULL DEFAULT ''");
    db.prepare("UPDATE clinics SET palette = 'roxo', primary_color = '#6b4bb8' WHERE palette = 'azul'").run();
  }
  ensureColumn(db, "appointments", "liberado_em", "TEXT DEFAULT NULL");
  // A equipe confirmou o horário à mão: ele não volta mais a ficar livre por falta de sinal.
  ensureColumn(db, "appointments", "sinal_sem_prazo", "INTEGER NOT NULL DEFAULT 0");
}

/** Regras do agendamento pelo site. */
export function online(clinic) {
  const antecedenciaMin = Number(clinic.online_antecedencia_min) || 15;
  return {
    ativo: clinic.online_ativo !== 0,
    antecedenciaMin,
    // Quem escolheu o horário no limite ainda tem tempo de preencher o formulário.
    antecedenciaNoEnvio: Math.max(10, antecedenciaMin - 20),
    aviso: clinic.online_aviso || "",
    cancelar: clinic.online_cancelar !== 0,
    sinalHoras: Number(clinic.online_sinal_horas) || 0,
  };
}

export const preferencias = (clinic) => ({
  agendaVisao: clinic.pref_agenda_visao || "",
  telefoneObrigatorio: clinic.pref_telefone_obrigatorio !== 0,
  avisoParecido: clinic.pref_aviso_parecido !== 0,
  esconderCaixa: Boolean(clinic.pref_esconder_caixa),
});

/** Telefone certo, ou vazio quando a clínica deixa cadastrar sem telefone. */
export const telefoneServe = (clinic, phone) => phone.length >= 10 || (!phone && !preferencias(clinic).telefoneObrigatorio);

/** Até quando o horário espera o sinal, ou null se não há prazo. Só vale para o que foi marcado depois de ligar a regra. */
export function prazoDoSinal(a, clinic) {
  const horas = Number(clinic.online_sinal_horas) || 0;
  if (!horas || a.sinal_sem_prazo || a.channel !== "site" || a.deposit_status !== "pending" || !(a.deposit_cents > 0) || !["scheduled", "confirmed"].includes(a.status)) return null;
  if (!clinic.online_sinal_desde || a.created_at < clinic.online_sinal_desde) return null;
  const ate = Date.parse(a.created_at) + horas * 3_600_000;
  // No horário de Brasília: a página do cliente mostra a hora do jeito que ela vem.
  return ate < Date.parse(a.starts_at) ? `${new Date(ate - 3 * 3_600_000).toISOString().slice(0, 19)}-03:00` : null;
}

/** Chamar quando a equipe confirma ou reabre um horário. */
export const segurarSemSinal = (db, id, status) => {
  if (["scheduled", "confirmed"].includes(status)) db.prepare("UPDATE appointments SET sinal_sem_prazo = 1, liberado_em = NULL WHERE id = ? AND channel = 'site'").run(id);
};

/** Cancela o que foi marcado pelo site e passou do prazo sem sinal. Quem avisou que pagou fica para a equipe conferir. */
export function soltarSemSinal(db, { clinicId = null, agora = Date.now() } = {}) {
  const clinicas = db.prepare("SELECT id, online_sinal_horas, online_sinal_desde FROM clinics WHERE online_sinal_horas > 0 AND online_sinal_desde != '' AND (? IS NULL OR id = ?)").all(clinicId, clinicId);
  const soltos = [];
  for (const c of clinicas) {
    const rows = db
      .prepare("SELECT * FROM appointments WHERE clinic_id = ? AND channel = 'site' AND deposit_status = 'pending' AND deposit_cents > 0 AND status IN ('scheduled', 'confirmed') AND created_at >= ? AND starts_at > ?")
      .all(c.id, c.online_sinal_desde, new Date(agora - 3 * 3_600_000).toISOString().slice(0, 19));
    for (const a of rows) {
      const ate = prazoDoSinal(a, c);
      if (!ate || Date.parse(ate) > agora) continue;
      const ts = new Date(agora).toISOString();
      const nota = `[${ts.slice(0, 16)}] Horário liberado: o sinal não foi pago em ${c.online_sinal_horas}h.`;
      transacao(db, () => {
        db.prepare("UPDATE appointments SET status = 'cancelled', liberado_em = ?, notes = CASE WHEN COALESCE(notes, '') = '' THEN ? ELSE notes || char(10) || ? END, updated_at = ? WHERE id = ?").run(ts, nota, nota, ts, a.id);
        db.prepare("UPDATE transactions SET status = 'cancelled' WHERE appointment_id = ? AND clinic_id = ? AND category = 'sinal_pix' AND status = 'pending'").run(a.id, c.id);
      });
      soltos.push(a.id);
      dispatchWebhookEvent(db, c.id, "appointment.cancelled", { appointment_id: a.id, starts_at: a.starts_at, reason: "sinal não pago no prazo" }).catch(() => {});
    }
  }
  return soltos;
}

const semAcento = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** Mesmo nome, ou primeiro e último nomes iguais ("Ana Souza" e "Ana Paula Souza"). */
function nomeParecido(a, b) {
  if (a === b) return true;
  const [x, y] = [a.split(" "), b.split(" ")];
  return x.length > 1 && y.length > 1 && x[0] === y[0] && x.at(-1) === y.at(-1);
}

const booleano = (v, atual) => (v === undefined ? atual : v ? 1 : 0);

export function createConfiguracoesRouter(db) {
  ensureConfiguracoesSchema(db);
  const router = express.Router();
  const rota = comErro("configuracoes");
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));

  /** Cadastros parecidos com o que está sendo digitado. Só avisa, não impede. */
  router.get("/parecidos", rota((req, res) => {
    const nome = semAcento(limpo(req.query.nome, 140));
    const fone = normalizePhoneDigits(limpo(req.query.telefone, 30));
    const porFone = fone.length >= 10;
    const porNome = nome.split(" ").length > 1 && nome.length >= 5;
    if (!preferencias(req.clinic).avisoParecido || (!porFone && !porNome)) return res.json({ parecidos: [] });
    const parecidos = db
      .prepare("SELECT id, name, phone, birth_date FROM patients WHERE clinic_id = ? AND archived_at IS NULL")
      .all(req.clinic.id)
      .map((p) => ({ p, motivo: porFone && normalizePhoneDigits(p.phone).slice(-8) === fone.slice(-8) && normalizePhoneDigits(p.phone).slice(-11, -9) === fone.slice(-11, -9) ? "mesmo telefone" : porNome && nomeParecido(nome, semAcento(p.name)) ? "nome parecido" : "" }))
      .filter((x) => x.motivo && podeVerPaciente(db, req, x.p.id))
      .sort((a, b) => (a.motivo === "mesmo telefone" ? 0 : 1) - (b.motivo === "mesmo telefone" ? 0 : 1))
      .slice(0, 3)
      .map(({ p, motivo }) => ({ id: p.id, name: p.name, phone: p.phone, birthDate: p.birth_date || "", motivo }));
    return res.json({ parecidos });
  }));

  // Daqui para baixo, só a gestão.
  router.use((req, res, next) => (hasAccess(req) ? next() : res.status(403).json({ error: "Só a gestão muda as configurações.", code: "ROLE_FORBIDDEN" })));

  const clinica = (req) => db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id);

  function empresa(c) {
    const e = safeJsonParse(c.endereco_json, null);
    return {
      nome: c.name,
      razaoSocial: c.razao_social,
      cnpj: c.cnpj || "",
      ie: c.inscricao_estadual,
      im: c.inscricao_municipal,
      telefone: c.phone || "",
      whatsapp: c.whatsapp || "",
      email: c.email || "",
      responsavelNome: c.responsavel_nome,
      responsavelCpf: c.responsavel_cpf,
      responsavelRegistro: c.responsavel_registro,
      endereco: { cep: "", rua: "", numero: "", complemento: "", bairro: "", cidade: c.city || "", uf: c.state || "", ...(e || {}) },
      // Endereço que ainda está como um texto só: a tela mostra para a pessoa separar.
      enderecoAntigo: e ? "" : c.address || "",
    };
  }

  function numerosDoSite(c) {
    const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const um = (extra) => db.prepare(`SELECT COUNT(*) AS n FROM appointments WHERE clinic_id = ? AND created_at >= ? AND kind != 'block' ${extra}`).get(c.id, desde).n;
    return {
      total: um(""),
      site: um("AND channel = 'site'"),
      cancelados: um("AND channel = 'site' AND status = 'cancelled' AND liberado_em IS NULL"),
      liberados: um("AND channel = 'site' AND liberado_em IS NOT NULL"),
      faltas: um("AND channel = 'site' AND status = 'no_show'"),
      esperandoSinal: db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE clinic_id = ? AND channel = 'site' AND deposit_status IN ('pending', 'reported') AND status IN ('scheduled', 'confirmed') AND starts_at >= ?").get(c.id, new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 19)).n,
    };
  }

  const excecoes = (c) =>
    db
      .prepare(`
        SELECT e.*, p.name AS profissional FROM schedule_exceptions e LEFT JOIN professionals p ON p.id = e.professional_id
        WHERE e.clinic_id = ? AND e.ends_on >= ? ORDER BY e.starts_on, e.created_at
      `)
      .all(c.id, new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10))
      .map((e) => ({
        id: e.id,
        tipo: e.kind,
        titulo: e.title,
        de: e.starts_on,
        ate: e.ends_on,
        professionalId: e.professional_id,
        profissional: e.profissional || "",
        periodos: safeJsonParse(e.periods_json, []),
      }));

  function tudo(req) {
    const c = clinica(req);
    const o = online(c);
    return {
      empresa: empresa(c),
      online: { ativo: o.ativo, antecedenciaMin: o.antecedenciaMin, aviso: o.aviso, cancelar: o.cancelar, sinalHoras: o.sinalHoras, sinalObrigatorio: Boolean(c.deposit_required), caminho: `/c/${c.slug}` },
      site: numerosDoSite(c),
      preferencias: preferencias(c),
      documentos: aparenciaDocs(c),
      logoUrl: c.logo_url || "",
      assinatura: assinaturaDaClinica(c),
      expediente: {
        semana: safeJsonParse(c.opening_hours_json, {}),
        profissionais: db.prepare("SELECT id, name, schedule_json FROM professionals WHERE clinic_id = ? AND active = 1 ORDER BY name").all(c.id).map((p) => {
          const s = safeJsonParse(p.schedule_json, null);
          return { id: p.id, name: p.name, semana: s && Object.keys(s).length ? s : null };
        }),
      },
      excecoes: excecoes(c),
    };
  }

  const gravar = (req, res, campos, acao, extra = {}) => {
    const k = Object.keys(campos);
    db.prepare(`UPDATE clinics SET ${k.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...Object.values(campos), agoraIso(), req.clinic.id);
    audit(db, req, `clinic.${acao}.updated`, { clinicId: req.clinic.id, status: 200, meta: { campos: k } });
    return res.json({ ...tudo(req), ...extra });
  };

  router.get("/", rota((req, res) => res.json(tudo(req))));

  router.put("/empresa", rota((req, res) => {
    const b = req.body || {};
    const nome = limpo(b.nome, 140);
    if (nome.length < 2) throw falha(400, "Informe o nome da clínica.", "INVALID_NAME");
    const cnpj = limpo(b.cnpj, 20) ? normalizarCnpj(b.cnpj) : "";
    if (cnpj === null) throw falha(400, "Confira o CNPJ: os números não batem.", "INVALID_CNPJ");
    const cpf = digitos(b.responsavelCpf);
    if (cpf && !validCpf(cpf)) throw falha(400, "Confira o CPF do responsável: os números não batem.", "INVALID_CPF");
    const email = limpo(b.email, 120).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw falha(400, "Confira o e-mail da clínica.", "INVALID_EMAIL");
    const e = b.endereco || {};
    const end = { cep: digitos(e.cep).slice(0, 8), rua: limpo(e.rua, 120), numero: limpo(e.numero, 20), complemento: limpo(e.complemento, 60), bairro: limpo(e.bairro, 80), cidade: limpo(e.cidade, 80), uf: limpo(e.uf, 2).toUpperCase() };
    if (end.cep && end.cep.length !== 8) throw falha(400, "O CEP tem 8 números.", "INVALID_CEP");
    if (end.uf && !UFS.has(end.uf)) throw falha(400, "Escolha o estado na lista.", "INVALID_UF");
    // Sem a rua, o endereço que já estava no site continua como está.
    const temRua = Boolean(end.rua);
    const texto = [[end.rua, end.numero].filter(Boolean).join(", "), end.complemento, end.bairro, end.cep && `CEP ${end.cep.replace(/(\d{5})(\d{3})/, "$1-$2")}`].filter(Boolean).join(" · ").slice(0, 240);
    return gravar(req, res, {
      name: nome,
      razao_social: limpo(b.razaoSocial, 160),
      cnpj,
      inscricao_estadual: limpo(b.ie, 20),
      inscricao_municipal: limpo(b.im, 20),
      phone: limpo(b.telefone, 40),
      whatsapp: normalizePhoneDigits(b.whatsapp || ""),
      email,
      responsavel_nome: limpo(b.responsavelNome, 140),
      responsavel_cpf: cpf,
      responsavel_registro: limpo(b.responsavelRegistro, 60),
      city: end.cidade,
      state: end.uf,
      ...(temRua ? { endereco_json: JSON.stringify(end), address: texto } : {}),
    }, "empresa");
  }));

  router.put("/online", rota((req, res) => {
    const b = req.body || {};
    const c = clinica(req);
    const min = b.antecedenciaMin === undefined ? c.online_antecedencia_min : Number(b.antecedenciaMin);
    if (!ANTECEDENCIAS.has(min)) throw falha(400, "Escolha a antecedência na lista.", "INVALID_NOTICE");
    const horas = b.sinalHoras === undefined ? c.online_sinal_horas : Number(b.sinalHoras);
    if (!SINAL_HORAS.has(horas)) throw falha(400, "Escolha o prazo do sinal na lista.", "INVALID_DEPOSIT_HOURS");
    const aviso = b.aviso === undefined ? c.online_aviso : limpo(b.aviso, 1000);
    if (aviso.length > MAX_AVISO) throw falha(400, `O aviso tem até ${MAX_AVISO} letras.`, "NOTICE_TOO_LONG");
    return gravar(req, res, {
      online_ativo: booleano(b.ativo, c.online_ativo),
      online_cancelar: booleano(b.cancelar, c.online_cancelar),
      online_antecedencia_min: min,
      online_aviso: aviso,
      online_sinal_horas: horas,
      // Prazo novo ou diferente só vale para quem marcar daqui para a frente: a pessoa vê o prazo antes de pagar.
      online_sinal_desde: horas === c.online_sinal_horas ? c.online_sinal_desde : horas ? agoraIso() : "",
    }, "online");
  }));

  router.put("/documentos", rota((req, res) => gravar(req, res, { docs_aparencia_json: JSON.stringify(lerAparencia(req.body || {}, aparenciaDocs(clinica(req)))) }, "documentos")));

  /** Vale para os próximos contratos; os que o paciente já assinou guardam a assinatura do dia. */
  router.put("/assinatura", rota((req, res) => gravar(req, res, { assinatura_secret: lerAssinatura(req.body?.png) }, "assinatura")));

  router.put("/preferencias", rota((req, res) => {
    const b = req.body || {};
    const c = clinica(req);
    const visao = b.agendaVisao === undefined ? c.pref_agenda_visao : String(b.agendaVisao);
    if (!VISOES.has(visao)) throw falha(400, "Escolha a visualização na lista.", "INVALID_VIEW");
    return gravar(req, res, {
      pref_agenda_visao: visao,
      pref_telefone_obrigatorio: booleano(b.telefoneObrigatorio, c.pref_telefone_obrigatorio),
      pref_aviso_parecido: booleano(b.avisoParecido, c.pref_aviso_parecido),
      pref_esconder_caixa: booleano(b.esconderCaixa, c.pref_esconder_caixa),
    }, "preferencias");
  }));

  /** Atendimentos marcados que ficaram fora do expediente entre duas datas. */
  function foraDoExpediente(req, { de, ate, professionalId }) {
    const c = clinica(req);
    const agora = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 19);
    const rows = db
      .prepare(`
        SELECT a.id, a.starts_at, a.duration_min, a.professional_id, p.name AS paciente, pr.name AS profissional, pr.schedule_json, a.title
        FROM appointments a JOIN professionals pr ON pr.id = a.professional_id LEFT JOIN patients p ON p.id = a.patient_id
        WHERE a.clinic_id = ? AND a.kind != 'block' AND a.status IN ('scheduled', 'confirmed') AND a.starts_at >= ? AND a.starts_at >= ? AND a.starts_at <= ? AND (? IS NULL OR a.professional_id = ?)
        ORDER BY a.starts_at LIMIT 2000
      `)
      .all(c.id, agora, `${de}T00:00:00`, `${ate}T23:59:59`, professionalId, professionalId);
    return rows
      .filter((a) => {
        const r = getDayRule(db, { id: a.professional_id, schedule_json: a.schedule_json }, c, a.starts_at.slice(0, 10));
        const ini = minutosDaHora(a.starts_at.slice(11, 16));
        const fim = ini + a.duration_min;
        return !r || ini < r.startMin || fim > r.endMin || Boolean(pausaNoCaminho(r, ini, fim));
      })
      .map((a) => ({ id: a.id, startsAt: a.starts_at, paciente: a.paciente || a.title, profissional: a.profissional }));
  }

  const profissionalDe = (req, id) => {
    if (!id) return null;
    const p = db.prepare("SELECT id, name FROM professionals WHERE id = ? AND clinic_id = ?").get(String(id), req.clinic.id);
    if (!p) throw falha(404, "Profissional não encontrado.", "NOT_FOUND");
    return p;
  };

  /** Horário da semana: { semana: { 0..6: [{start, end}] } }, dia vazio = fechado. Para uma pessoa, semana null = segue a clínica. */
  router.put("/expediente", rota((req, res) => {
    const b = req.body || {};
    const prof = profissionalDe(req, b.professionalId);
    const atual = safeJsonParse(clinica(req).opening_hours_json, {});
    let json = "{}";
    if (b.semana === null) {
      if (!prof) throw falha(400, "Informe o horário da clínica.", "INVALID_PERIODS");
    } else {
      const semana = {};
      for (let d = 0; d < 7; d += 1) {
        const lista = b.semana?.[d] ?? [];
        semana[d] = Array.isArray(lista) && !lista.length ? { start: "08:00", end: "18:00", lunchStart: "", lunchEnd: "", pausas: [], ...(prof ? {} : atual[d]), enabled: false } : diaDosPeriodos(lerPeriodos(lista, DIAS[d]));
      }
      if (!Object.values(semana).some((d) => d.enabled)) throw falha(400, "Deixe pelo menos um dia aberto. Para parar por um tempo, use férias ou folga.", "INVALID_PERIODS");
      json = JSON.stringify(semana);
    }
    if (prof) {
      db.prepare("UPDATE professionals SET schedule_json = ? WHERE id = ?").run(json, prof.id);
      audit(db, req, "professional.schedule.updated", { clinicId: req.clinic.id, status: 200, meta: { professionalId: prof.id } });
    } else {
      db.prepare("UPDATE clinics SET opening_hours_json = ?, opening_hours_label = ?, updated_at = ? WHERE id = ?").run(json, limpo(b.rotulo, 140) || clinica(req).opening_hours_label, agoraIso(), req.clinic.id);
      audit(db, req, "clinic.hours.updated", { clinicId: req.clinic.id, status: 200 });
    }
    return res.json(tudo(req));
  }));

  router.post("/excecoes", rota((req, res) => {
    const b = req.body || {};
    const tipo = String(b.tipo || "");
    if (!TIPOS.has(tipo)) throw falha(400, "Escolha o tipo: folga, férias, feriado ou horário especial.", "INVALID_KIND");
    const de = String(b.de || "");
    const ate = String(b.ate || de);
    if (!ehData(de) || !ehData(ate)) throw falha(400, "Informe as datas.", "INVALID_DATE");
    if (ate < de) throw falha(400, "A última data precisa ser depois da primeira.", "INVALID_DATE");
    if (Date.parse(ate) - Date.parse(de) > 370 * 86_400_000) throw falha(400, "Use um período de até um ano.", "INVALID_DATE");
    const prof = profissionalDe(req, b.professionalId);
    const periodos = tipo === "especial" ? lerPeriodos(b.periodos) : [];
    const id = makeId("exc");
    db.prepare("INSERT INTO schedule_exceptions (id, clinic_id, professional_id, kind, title, starts_on, ends_on, periods_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, req.clinic.id, prof?.id || null, tipo, limpo(b.titulo, 80), de, ate, JSON.stringify(periodos), autorDe(req), agoraIso());
    audit(db, req, "clinic.exception.created", { clinicId: req.clinic.id, status: 201, meta: { tipo, de, ate } });
    const marcados = foraDoExpediente(req, { de, ate, professionalId: prof?.id || null });
    return res.status(201).json({ ...tudo(req), marcados: { total: marcados.length, lista: marcados.slice(0, 20) } });
  }));

  router.delete("/excecoes/:id", rota((req, res) => {
    const r = db.prepare("DELETE FROM schedule_exceptions WHERE id = ? AND clinic_id = ?").run(String(req.params.id), req.clinic.id);
    if (!r.changes) throw falha(404, "Este registro já foi apagado.", "NOT_FOUND");
    audit(db, req, "clinic.exception.deleted", { clinicId: req.clinic.id, status: 200 });
    return res.json(tudo(req));
  }));

  return router;
}
