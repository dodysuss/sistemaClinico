/**
 * Mensagens automáticas no WhatsApp: agendamento, confirmação, aniversário, pós-atendimento, retorno e cobrança.
 *
 * - Nada sai enquanto a gestão não ligar; ligou, vale dali para a frente (nada de mandar o que ficou para trás).
 * - Cada mensagem sai uma vez só: a linha em automation_sends é reservada antes do envio.
 * - Só dentro do horário escolhido, poucas por minuto (para o número não ser visto como disparo em massa).
 * - Paciente que responde SAIR, ou que a equipe marca, não recebe mais.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { makeId } from "./db.mjs";
import { generatePixPayload, makePixTxid } from "./pix.mjs";
import { agoraIso, comErro, digitos, falha, limpo } from "./rotas-util.mjs";
import { addDaysToDateStr, getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";
import { audit, origemPublica } from "./security.mjs";

const HORA = 3600_000;
const DIA = 24 * HORA;
/** Por rodada (1 minuto) e por clínica. */
const MAX_POR_RODADA = 4;
const MAX_TENTATIVAS = 3;
const SAIR = "\n\nSe não quiser receber estas mensagens, responda SAIR.";

/** Unidade do prazo: h = horas antes; d = dias depois; da = dias antes do vencimento; null = na hora. */
export const AUTOMACOES = {
  agendamento: {
    nome: "Agendamento",
    quando: "Assim que o horário é marcado",
    unidade: null,
    prazo: 0,
    texto: "Olá, {{nome}}! Seu horário na {{clinica}} está marcado:\n\n{{servico}}\n{{data}} às {{hora}}, com {{profissional}}\n{{endereco}}\n\nConfirme ou remarque por aqui: {{link}}",
  },
  confirmacao: {
    nome: "Confirmação",
    quando: "Horas antes do horário, para quem ainda não confirmou",
    unidade: "h",
    prazo: 24,
    min: 2,
    max: 96,
    texto: "Olá, {{nome}}! Passando para lembrar do seu horário na {{clinica}}: {{data}} às {{hora}}, com {{profissional}}.\n\nPosso contar com você? Confirme aqui: {{link}}",
  },
  aniversario: {
    nome: "Aniversário",
    quando: "No dia do aniversário",
    unidade: null,
    prazo: 0,
    texto: `Feliz aniversário, {{nome}}! 🎉\n\nA equipe da {{clinica}} deseja um novo ciclo cheio de saúde e autoestima.${SAIR}`,
  },
  pos: {
    nome: "Pós-atendimento",
    quando: "Dias depois do atendimento",
    unidade: "d",
    prazo: 1,
    min: 0,
    max: 30,
    texto: "Olá, {{nome}}! Como você está depois do atendimento na {{clinica}}?\n\nSiga as orientações que recebeu. Se notar qualquer coisa fora do esperado, responda esta mensagem ou ligue para nós: {{telefone}}.",
  },
  retorno: {
    nome: "Retorno",
    quando: "Dias depois do prazo de retorno do procedimento, para quem não tem horário marcado",
    unidade: "d",
    prazo: 0,
    min: 0,
    max: 60,
    texto: `Olá, {{nome}}! Já está na hora de renovar o seu resultado de {{servico}}.\n\nQuer escolher um horário? {{link}}${SAIR}`,
  },
  cobranca: {
    nome: "Cobrança",
    quando: "Dias antes do vencimento e, se não for pago, uma vez 3 dias depois",
    unidade: "da",
    prazo: 1,
    min: 0,
    max: 15,
    texto: "Olá, {{nome}}! Um lembrete da {{clinica}}: {{descricao}}, no valor de {{valor}}, com vencimento em {{vencimento}}.\n\n{{pix}}\n\nSe já pagou, pode desconsiderar.",
  },
};
export const TIPOS = Object.keys(AUTOMACOES);
const COBRANCA_ATRASO_DIAS = 3;

export function ensureAutomacoesSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_automations (
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      enabled_at TEXT DEFAULT NULL,
      prazo INTEGER NOT NULL,
      texto TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (clinic_id, kind)
    );
    CREATE TABLE IF NOT EXISTS automation_config (
      clinic_id TEXT PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      hora_inicio INTEGER NOT NULL DEFAULT 8,
      hora_fim INTEGER NOT NULL DEFAULT 20
    );
    CREATE TABLE IF NOT EXISTS automation_sends (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      patient_id TEXT DEFAULT NULL REFERENCES patients(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      error TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      sent_at TEXT DEFAULT NULL,
      UNIQUE (clinic_id, kind, ref)
    );
    CREATE INDEX IF NOT EXISTS idx_automation_sends ON automation_sends(clinic_id, created_at);
  `);
  const colunas = db.prepare("PRAGMA table_info(patients)").all().map((x) => x.name);
  // Data preenchida = parou de receber.
  if (!colunas.includes("auto_msgs_off_at")) db.exec("ALTER TABLE patients ADD COLUMN auto_msgs_off_at TEXT DEFAULT NULL");
  if (!colunas.includes("auto_msgs_on_at")) db.exec("ALTER TABLE patients ADD COLUMN auto_msgs_on_at TEXT DEFAULT NULL");
}

const brl = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/");
const fonesValidos = (v) => {
  const f = digitos(v);
  return f.length >= 10 && f.length <= 15 ? (f.length <= 11 ? `55${f}` : f) : "";
};

export function montarTexto(modelo, dados) {
  return String(modelo)
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_t, k) => dados[k.toLowerCase()] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function createAutomacoes(db, { wa, log = console, pausaMs = 6000 }) {
  ensureAutomacoesSchema(db);

  const configDe = (clinicId) => {
    const c = db.prepare("SELECT hora_inicio, hora_fim FROM automation_config WHERE clinic_id = ?").get(clinicId);
    return { horaInicio: c?.hora_inicio ?? 8, horaFim: c?.hora_fim ?? 20 };
  };
  const automacoesDe = (clinicId) => {
    const salvas = new Map(db.prepare("SELECT * FROM message_automations WHERE clinic_id = ?").all(clinicId).map((r) => [r.kind, r]));
    return TIPOS.map((kind) => {
      const d = AUTOMACOES[kind];
      const s = salvas.get(kind);
      return { kind, nome: d.nome, quando: d.quando, unidade: d.unidade, min: d.min ?? 0, max: d.max ?? 0, enabledAt: s?.enabled_at || null, prazo: s?.prazo ?? d.prazo, texto: s?.texto ?? d.texto, textoPadrao: d.texto };
    });
  };

  // ------------------------------------------------------------------ o que está na hora de mandar
  const PACIENTE_OK = "p.archived_at IS NULL AND p.auto_msgs_off_at IS NULL";
  const NAO_ENVIADA = `NOT EXISTS (SELECT 1 FROM automation_sends s WHERE s.clinic_id = $c AND s.kind = $k AND s.ref = REF
    AND (s.status != 'falhou' OR s.attempts >= ${MAX_TENTATIVAS} OR s.created_at > $retentar))`;
  const consultar = (sql, ref, params) => db.prepare(sql.replace("NAO_ENVIADA", NAO_ENVIADA.replace("REF", ref))).all(params);
  // Visita com vários serviços: uma mensagem só, no primeiro. Repetição: o aviso de agendamento sai uma vez.
  const PRIMEIRO_DA_VISITA = "NOT EXISTS (SELECT 1 FROM appointments v WHERE v.visit_id = a.visit_id AND v.starts_at < a.starts_at AND v.status NOT IN ('cancelled', 'no_show'))";
  const PRIMEIRO_DA_SERIE = "NOT EXISTS (SELECT 1 FROM appointments v WHERE v.series_id = a.series_id AND v.starts_at < a.starts_at AND v.status NOT IN ('cancelled', 'no_show'))";
  const ATENDIMENTO = `SELECT a.id, a.visit_id, a.starts_at, a.finished_at, a.confirm_token, a.title, p.id AS patient_id, p.name, p.phone, pr.name AS prof, s.name AS servico, s.return_cycle_days AS ciclo
    FROM appointments a JOIN patients p ON p.id = a.patient_id LEFT JOIN professionals pr ON pr.id = a.professional_id LEFT JOIN services s ON s.id = a.service_id
    WHERE a.clinic_id = $c AND a.kind != 'block' AND ${PACIENTE_OK}`;

  const servicosDaVisita = (r) => {
    const proprio = r.servico || r.title || "";
    if (!r.visit_id) return proprio;
    const nomes = db.prepare("SELECT COALESCE(s.name, a.title) AS nome FROM appointments a LEFT JOIN services s ON s.id = a.service_id WHERE a.visit_id = ? AND a.status NOT IN ('cancelled', 'no_show') ORDER BY a.starts_at").all(r.visit_id).map((x) => x.nome).filter(Boolean);
    return nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0] || proprio;
  };

  /** Lista pronta para enviar: [{ kind, ref, patient_id, phone, dados }]. */
  function pendentes(clinic, auto, agora) {
    const t = agora.getTime();
    const base = { $c: clinic.id, $k: auto.kind, $retentar: new Date(t - 30 * 60_000).toISOString() };
    const hoje = getSaoPauloTodayDateStr(agora);
    const sp = (ms) => toSaoPauloIso(new Date(ms));
    const origem = origemPublica(db);
    const comuns = (r) => ({
      nome: String(r.name || "").trim().split(/\s+/)[0] || "",
      clinica: clinic.name,
      telefone: clinic.phone || "",
      endereco: clinic.address || "",
      servico: servicosDaVisita(r),
      profissional: r.prof || "nossa equipe",
      data: r.starts_at ? dataBr(r.starts_at) : "",
      hora: r.starts_at ? r.starts_at.slice(11, 16) : "",
      link: r.confirm_token ? `${origem}/confirmar/${r.confirm_token}` : `${origem}/c/${clinic.slug}`,
    });
    const item = (r, ref, extra = {}) => ({ kind: auto.kind, ref, patientId: r.patient_id, phone: r.phone, name: r.name, dados: { ...comuns(r), ...extra } });

    if (auto.kind === "agendamento") {
      return consultar(`${ATENDIMENTO} AND a.status IN ('scheduled', 'confirmed') AND a.created_at >= $desde AND a.starts_at > $agora AND ${PRIMEIRO_DA_VISITA} AND ${PRIMEIRO_DA_SERIE} AND NAO_ENVIADA ORDER BY a.created_at`, "a.id", {
        ...base,
        // Servidor parado não acumula: o que tem mais de um dia não sai mais.
        $desde: maior(auto.enabledAt, new Date(t - DIA).toISOString()),
        $agora: sp(t),
      }).map((r) => item(r, r.id));
    }
    if (auto.kind === "confirmacao") {
      return consultar(`${ATENDIMENTO} AND a.status = 'scheduled' AND a.starts_at > $agora AND a.starts_at <= $ate AND a.created_at < $antes AND ${PRIMEIRO_DA_VISITA} AND NAO_ENVIADA ORDER BY a.starts_at`, "a.id || '@' || a.starts_at", {
        ...base,
        $agora: sp(t + HORA),
        $ate: sp(t + auto.prazo * HORA),
        // Marcou agora há pouco: a mensagem de agendamento já pede a confirmação.
        $antes: new Date(t - 2 * HORA).toISOString(),
      }).map((r) => item(r, `${r.id}@${r.starts_at}`));
    }
    if (auto.kind === "aniversario") {
      const [ano, mes, dia] = hoje.split("-");
      const bissexto = new Date(Date.UTC(Number(ano), 1, 29)).getUTCMonth() === 1;
      const datas = [`${mes}-${dia}`, ...(mes === "02" && dia === "28" && !bissexto ? ["02-29"] : [])];
      return consultar(`SELECT p.id AS patient_id, p.name, p.phone FROM patients p WHERE p.clinic_id = $c AND ${PACIENTE_OK} AND substr(p.birth_date, 6, 5) IN ($d1, $d2) AND length(p.birth_date) >= 10
        AND EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = p.id AND a.status = 'completed') AND NAO_ENVIADA ORDER BY p.name`, "p.id || '@' || $ano", {
        ...base, $d1: datas[0], $d2: datas[1] || datas[0], $ano: ano,
      }).map((r) => item(r, `${r.patient_id}@${ano}`));
    }
    if (auto.kind === "pos") {
      return consultar(`${ATENDIMENTO} AND a.status = 'completed' AND COALESCE(a.finished_at, a.updated_at) >= $desde AND substr(a.starts_at, 1, 10) <= $ate AND substr(a.starts_at, 1, 10) >= $limite AND ${PRIMEIRO_DA_VISITA} AND NAO_ENVIADA ORDER BY a.starts_at`, "a.id", {
        ...base,
        $desde: auto.enabledAt,
        $ate: addDaysToDateStr(hoje, -auto.prazo),
        $limite: addDaysToDateStr(hoje, -auto.prazo - 3),
      }).map((r) => item(r, r.id));
    }
    if (auto.kind === "retorno") {
      return consultar(`${ATENDIMENTO} AND a.status = 'completed' AND s.return_cycle_days > 0
          AND date(substr(a.starts_at, 1, 10), '+' || (s.return_cycle_days + $prazo) || ' days') BETWEEN $limite AND $hoje
          AND NOT EXISTS (SELECT 1 FROM appointments f WHERE f.patient_id = p.id AND f.clinic_id = $c AND f.id != a.id AND f.kind != 'block'
            AND ((f.starts_at > $agora AND f.status IN ('scheduled', 'confirmed')) OR (f.service_id = a.service_id AND f.starts_at > a.starts_at AND f.status NOT IN ('cancelled', 'no_show'))))
          AND NAO_ENVIADA ORDER BY a.starts_at`, "a.id", {
        ...base,
        $prazo: auto.prazo,
        $hoje: hoje,
        $limite: maior(getSaoPauloTodayDateStr(new Date(auto.enabledAt)), addDaysToDateStr(hoje, -7)),
        $agora: sp(t),
      }).map((r) => {
        const x = item(r, r.id);
        x.dados.link = `${origem}/c/${clinic.slug}`;
        return x;
      });
    }
    if (auto.kind === "cobranca") {
      const buscar = (fase, dia) => consultar(`SELECT t.id, t.amount_cents, t.due_date, t.description, t.pix_payload, t.pix_txid, p.id AS patient_id, p.name, p.phone
          FROM transactions t JOIN patients p ON p.id = t.patient_id
          WHERE t.clinic_id = $c AND ${PACIENTE_OK} AND t.type = 'income' AND t.status = 'pending' AND t.category != 'sinal_pix' AND t.amount_cents > 0
            AND t.due_date BETWEEN $de AND $ate AND NAO_ENVIADA ORDER BY t.due_date`, `t.id || '@${fase}'`, { ...base, ...dia }).map((r) => {
        return item(r, `${r.id}@${fase}`, {
          descricao: String(r.description || "pagamento").replace(/\s*\([^()]*\)\s*$/, ""),
          valor: brl(r.amount_cents),
          vencimento: dataBr(r.due_date),
          pix: pixDe(clinic, r),
        });
      });
      const ligada = getSaoPauloTodayDateStr(new Date(auto.enabledAt));
      return [
        ...buscar("antes", { $de: hoje, $ate: addDaysToDateStr(hoje, auto.prazo) }),
        ...buscar("atraso", { $de: maior(ligada, addDaysToDateStr(hoje, -COBRANCA_ATRASO_DIAS - 4)), $ate: addDaysToDateStr(hoje, -COBRANCA_ATRASO_DIAS) }),
      ];
    }
    return [];
  }

  function pixDe(clinic, t) {
    if (!String(clinic.pix_key || "").trim()) return "";
    try {
      const pix = generatePixPayload({
        key: clinic.pix_key,
        keyType: clinic.pix_key_type,
        merchantName: clinic.pix_merchant_name || clinic.name,
        merchantCity: clinic.pix_merchant_city || clinic.city || "SAO PAULO",
        amountCents: t.amount_cents,
        txid: t.pix_txid || makePixTxid("AUT"),
      });
      return `Pix copia e cola:\n${pix.payload}`;
    } catch {
      return "";
    }
  }

  /** Respondeu SAIR depois da última vez que a equipe religou: para de receber. */
  function pediuParaSair(clinicId, contactId, patientId) {
    const m = db.prepare(`
      SELECT m.created_at FROM wa_messages m WHERE m.clinic_id = ? AND m.contact_id = ? AND m.direction = 'in'
        AND lower(trim(m.body, ' .!"''')) IN ('sair', 'parar', 'pare', 'cancelar mensagens') ORDER BY m.created_at DESC LIMIT 1
    `).get(clinicId, contactId);
    if (!m) return false;
    const { auto_msgs_on_at: ligou } = db.prepare("SELECT auto_msgs_on_at FROM patients WHERE id = ?").get(patientId);
    if (ligou && ligou > m.created_at) return false;
    db.prepare("UPDATE patients SET auto_msgs_off_at = ? WHERE id = ?").run(m.created_at, patientId);
    return true;
  }

  async function enviar(clinic, auto, x) {
    const agora = agoraIso();
    const antes = db.prepare("SELECT id FROM automation_sends WHERE clinic_id = ? AND kind = ? AND ref = ?").get(clinic.id, x.kind, x.ref);
    // Reserva antes de enviar: se o servidor cair no meio, a mensagem não sai duas vezes.
    let id = antes?.id;
    if (id) db.prepare("UPDATE automation_sends SET status = 'enviando', attempts = attempts + 1, created_at = ?, error = '' WHERE id = ?").run(agora, id);
    else {
      id = makeId("aut");
      const { changes } = db.prepare("INSERT OR IGNORE INTO automation_sends (id, clinic_id, kind, ref, patient_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'enviando', ?)").run(id, clinic.id, x.kind, x.ref, x.patientId, agora);
      if (!changes) return "repetida";
    }
    const fechar = (status, error = "") => {
      db.prepare("UPDATE automation_sends SET status = ?, error = ?, sent_at = ? WHERE id = ?").run(status, limpo(error, 300), status === "enviada" ? agoraIso() : null, id);
      return status;
    };
    const fone = fonesValidos(x.phone);
    if (!fone) return fechar("ignorada", "Paciente sem telefone válido.");
    try {
      const contato = wa.upsertContact(clinic.id, { phone: fone, name: x.name });
      if (pediuParaSair(clinic.id, contato.id, x.patientId)) return fechar("ignorada", "O paciente pediu para não receber.");
      const msg = await wa.sendText(clinic.id, contato.id, montarTexto(auto.texto, x.dados), { author: "Automático", silentHuman: true, meta: { automacao: x.kind } });
      return msg.status === "failed" ? fechar("falhou", msg.error || "O WhatsApp não enviou.") : fechar("enviada");
    } catch (e) {
      return fechar("falhou", e?.message || "O WhatsApp não enviou.");
    }
  }

  let rodando = false;
  /** Uma rodada: devolve quantas mensagens saíram. Os testes chamam direto, com a hora que quiserem. */
  async function rodar(agora = new Date()) {
    if (rodando) return 0;
    rodando = true;
    let enviadas = 0;
    try {
      const ids = db.prepare("SELECT DISTINCT a.clinic_id FROM message_automations a JOIN clinics c ON c.id = a.clinic_id WHERE a.enabled_at IS NOT NULL AND c.suspensa_em IS NULL").all();
      for (const { clinic_id: clinicId } of ids) {
        const { horaInicio, horaFim } = configDe(clinicId);
        const hora = Number(toSaoPauloIso(agora).slice(11, 13));
        if (hora < horaInicio || hora >= horaFim) continue;
        // WhatsApp fora do ar: espera voltar, sem gastar tentativa.
        if (wa.getStatus(clinicId).status !== "connected") continue;
        const clinic = db.prepare("SELECT * FROM clinics WHERE id = ?").get(clinicId);
        let cota = MAX_POR_RODADA;
        const jaRecebeu = new Set();
        for (const auto of automacoesDe(clinicId).filter((a) => a.enabledAt)) {
          if (cota <= 0) break;
          for (const x of pendentes(clinic, auto, agora)) {
            if (cota <= 0) break;
            // Uma mensagem por paciente em cada rodada.
            if (jaRecebeu.has(x.patientId)) continue;
            if (cota < MAX_POR_RODADA && pausaMs) await new Promise((r) => setTimeout(r, pausaMs + Math.random() * pausaMs));
            const r = await enviar(clinic, auto, x);
            if (r === "ignorada" || r === "repetida") continue;
            jaRecebeu.add(x.patientId);
            cota -= 1;
            if (r === "enviada") enviadas += 1;
          }
        }
      }
    } catch (e) {
      log.error?.("[pulso] automações:", e?.message);
    } finally {
      rodando = false;
    }
    return enviadas;
  }

  let timer = null;
  function iniciar() {
    // Reservas que ficaram abertas num desligamento: não dá para saber se saíram, então não repetem.
    db.prepare("UPDATE automation_sends SET status = 'ignorada', error = 'O sistema foi reiniciado durante o envio.' WHERE status = 'enviando'").run();
    timer ||= setInterval(() => rodar(), 60_000);
    timer.unref?.();
  }
  const parar = () => {
    clearInterval(timer);
    timer = null;
  };

  // ------------------------------------------------------------------ painel
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("automacoes");
  const exigeGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "Só a gestão mexe nas mensagens automáticas.", "ROLE_FORBIDDEN");
  };

  function painel(clinicId) {
    const st = wa.getStatus(clinicId);
    const desde = new Date(Date.now() - 30 * DIA).toISOString();
    const contagem = db.prepare("SELECT kind, status, COUNT(*) AS n FROM automation_sends WHERE clinic_id = ? AND created_at >= ? GROUP BY kind, status").all(clinicId, desde);
    const soma = (kind, status) => contagem.filter((c) => c.kind === kind && c.status === status).reduce((s, c) => s + c.n, 0);
    return {
      whatsapp: { conectado: st.status === "connected", provedor: st.label, oficial: Boolean(st.official) },
      config: configDe(clinicId),
      automacoes: automacoesDe(clinicId).map((a) => ({ ...a, enabled: Boolean(a.enabledAt), enviadas30d: soma(a.kind, "enviada"), falhas30d: soma(a.kind, "falhou") })),
      ultimas: db.prepare(`
        SELECT s.id, s.kind, s.status, s.error, s.created_at, p.name FROM automation_sends s LEFT JOIN patients p ON p.id = s.patient_id
        WHERE s.clinic_id = ? ORDER BY s.created_at DESC LIMIT 40
      `).all(clinicId).map((r) => ({ id: r.id, kind: r.kind, status: r.status, error: r.error, at: r.created_at, patientName: r.name || "" })),
    };
  }

  router.get("/", rota((req, res) => {
    exigeGestao(req);
    res.json(painel(req.clinic.id));
  }));

  router.put("/config", rota((req, res) => {
    exigeGestao(req);
    const ini = Math.round(Number(req.body?.horaInicio));
    const fim = Math.round(Number(req.body?.horaFim));
    if (!(ini >= 6 && fim <= 22 && fim > ini)) throw falha(400, "O horário vai das 6h às 22h.", "INVALID_WINDOW");
    db.prepare("INSERT INTO automation_config (clinic_id, hora_inicio, hora_fim) VALUES (?, ?, ?) ON CONFLICT(clinic_id) DO UPDATE SET hora_inicio = excluded.hora_inicio, hora_fim = excluded.hora_fim").run(req.clinic.id, ini, fim);
    audit(db, req, "automation.config", { meta: { ini, fim } });
    res.json(painel(req.clinic.id));
  }));

  router.put("/:kind", rota((req, res) => {
    exigeGestao(req);
    const kind = req.params.kind;
    if (!TIPOS.includes(kind)) throw falha(404, "Mensagem não encontrada.", "NOT_FOUND");
    const d = AUTOMACOES[kind];
    const atual = automacoesDe(req.clinic.id).find((a) => a.kind === kind);
    const b = req.body || {};
    const texto = b.texto === undefined ? atual.texto : limpo(b.texto, 1500);
    if (texto.length < 10) throw falha(400, "Escreva a mensagem.", "EMPTY_TEXT");
    let prazo = atual.prazo;
    if (d.unidade && b.prazo !== undefined) {
      prazo = Math.round(Number(b.prazo));
      if (!(prazo >= d.min && prazo <= d.max)) throw falha(400, `O prazo vai de ${d.min} a ${d.max}.`, "INVALID_OFFSET");
    }
    const ligada = b.enabled === undefined ? Boolean(atual.enabledAt) : b.enabled === true;
    const enabledAt = ligada ? atual.enabledAt || agoraIso() : null;
    db.prepare(`
      INSERT INTO message_automations (clinic_id, kind, enabled_at, prazo, texto, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id, kind) DO UPDATE SET enabled_at = excluded.enabled_at, prazo = excluded.prazo, texto = excluded.texto, updated_at = excluded.updated_at
    `).run(req.clinic.id, kind, enabledAt, prazo, texto, agoraIso());
    audit(db, req, "automation.updated", { meta: { kind, enabled: ligada } });
    res.json(painel(req.clinic.id));
  }));

  /** Liga ou desliga as mensagens automáticas de um paciente (recepção também pode: é quem ouve o pedido). */
  router.put("/paciente/:id", rota((req, res) => {
    if (!hasAccess(req, "recepcao")) throw falha(403, "Só a recepção e a gestão mudam isto.", "ROLE_FORBIDDEN");
    const recebe = req.body?.recebe === true;
    const agora = agoraIso();
    const { changes } = db.prepare("UPDATE patients SET auto_msgs_off_at = ?, auto_msgs_on_at = ? WHERE id = ? AND clinic_id = ?").run(recebe ? null : agora, recebe ? agora : null, req.params.id, req.clinic.id);
    if (!changes) throw falha(404, "Paciente não encontrado.", "NOT_FOUND");
    audit(db, req, "automation.patient_optout", { meta: { patientId: req.params.id, recebe } });
    res.json({ recebe });
  }));

  return { router, rodar, iniciar, parar };
}

const maior = (a, b) => (String(a) > String(b) ? a : b);
