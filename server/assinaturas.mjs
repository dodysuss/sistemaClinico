/**
 * Assinatura de documentos pelo celular do paciente.
 *
 * A equipe manda um documento (PDF ou texto) pelo WhatsApp; o paciente abre o link, confirma quem é
 * (CPF ou nascimento da ficha), lê, desenha a assinatura e tira uma selfie como prova.
 *
 * A anamnese vai pelo mesmo caminho (doc_kind "ficha"): o documento nasce com as perguntas e, na assinatura,
 * vira o texto com as respostas. As respostas também entram na aba Fichas do paciente.
 *
 * Os termos de privacidade (doc_kind "termos") também: cada um tem a sua resposta, que vira registro da LGPD.
 *
 * Cuidados:
 * - no banco fica só o hash do token do link; documento, assinatura e selfie vão criptografados para o disco,
 *   fora da pasta pública;
 * - antes de confirmar a identidade, a página pública não mostra nome do paciente nem do documento;
 * - tudo que prova a assinatura (hashes, data, IP, aparelho, aceite) entra num hash de evidência.
 */
import crypto from "node:crypto";
import express from "express";
import { assinaturaDaClinica } from "./aparencia-docs.mjs";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess, hasClinicalAccess } from "./auth.mjs";
import { clausulasPadrao, marcarEscolhas } from "./contrato-texto.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { clinicaDoContrato, formatContract, pagamentosDaVenda } from "./routes-gestao.mjs";
import { lerCombinado, venderAssinado } from "./vendas.mjs";
import { decryptSecret, encryptSecret } from "./secrets.mjs";
import { validCpf } from "./documentos-br.mjs";
import { camposDoPaciente, guardarFichaDoPaciente, limparRespostas, textoDaFicha } from "./modelos.mjs";
import { cofre, comErro as embrulhar, conversaDoPaciente, digitos, ehJpg, ehPdf, ehPng, falha, limpo, mandarArquivo, pacienteDe as acharPaciente, sha, transacao } from "./rotas-util.mjs";
import { ensureTermosSchema, guardarConsentimentos, limparDecisoes, listarTermos, montarTermos, textoDosTermos } from "./termos-lgpd.mjs";
import { dispatchWebhookEvent } from "./webhooks.mjs";
import { audit, getClientIp, origemPublica } from "./security.mjs";

const MAX_PDF = 8 * 1024 * 1024;
const MAX_IMAGEM = 1_200_000;
const MAX_TENTATIVAS = 5;
const DIAS_PADRAO = 7;
const CHAVE_MS = 60 * 60 * 1000;
const ABERTOS = new Set(["pendente", "visualizado"]);

/** O que o paciente aceita. Mudou o texto? Mude a versão: ela fica gravada junto da assinatura. */
const RUBRICA = " Minha assinatura vale também, em tamanho menor, como rubrica em todas as páginas.";
export const ACEITE = {
  versao: "2026-12-30",
  documento: `Li o documento e concordo em assiná-lo eletronicamente.${RUBRICA}`,
  orcamento: `Li o orçamento, o contrato e os termos. Aceito o orçamento e concordo em assinar tudo eletronicamente.${RUBRICA}`,
  ficha: `Conferi minhas respostas, elas são verdadeiras e concordo em assiná-las eletronicamente.${RUBRICA}`,
  termos: `Li os termos, conferi as minhas respostas e concordo em assiná-las eletronicamente.${RUBRICA}`,
  selfie: "Autorizo o uso da minha selfie somente como prova desta assinatura.",
};
/** Quem assinou antes aceitou o texto sem a rubrica: o comprovante mostra o que foi aceito na época. */
const VERSAO_SEM_RUBRICA = "2026-12";

const aceiteDe = (r) => {
  const t = r.proposal_id ? ACEITE.orcamento : ACEITE[r.doc_kind] || ACEITE.documento;
  return r.consent_version === VERSAO_SEM_RUBRICA ? t.replace(RUBRICA, "") : t;
};

const iguais = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS signature_requests (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      doc_kind TEXT NOT NULL,
      doc_name TEXT NOT NULL DEFAULT '',
      doc_sha256 TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      access_hash TEXT NOT NULL DEFAULT '',
      access_expires_at TEXT,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pendente',
      created_by_user TEXT,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      sent_at TEXT,
      viewed_at TEXT,
      expires_at TEXT NOT NULL,
      signer_name TEXT NOT NULL DEFAULT '',
      signer_cpf TEXT NOT NULL DEFAULT '',
      signer_relation TEXT NOT NULL DEFAULT '',
      identity_check TEXT NOT NULL DEFAULT '',
      signature_sha256 TEXT NOT NULL DEFAULT '',
      selfie_sha256 TEXT NOT NULL DEFAULT '',
      consent_version TEXT NOT NULL DEFAULT '',
      signed_at TEXT,
      signer_ip TEXT NOT NULL DEFAULT '',
      signer_user_agent TEXT NOT NULL DEFAULT '',
      evidence_sha256 TEXT NOT NULL DEFAULT '',
      declined_at TEXT,
      decline_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_signature_requests_patient ON signature_requests(clinic_id, patient_id, created_at);
  `);
  // Cópia da assinatura da clínica no dia em que o contrato foi enviado: trocar a assinatura depois não muda os antigos.
  ensureColumn(db, "signature_requests", "clinic_sign_secret", "TEXT NOT NULL DEFAULT ''");
  // Cifrado: a página do orçamento leva direto para a assinatura.
  ensureColumn(db, "signature_requests", "link_secret", "TEXT NOT NULL DEFAULT ''");
  // Assinar o orçamento cria a venda e o contrato; assinar o contrato fica marcado nele.
  ensureColumn(db, "signature_requests", "proposal_id", "TEXT DEFAULT NULL");
  ensureColumn(db, "signature_requests", "contract_id", "TEXT DEFAULT NULL");
  db.exec("CREATE INDEX IF NOT EXISTS idx_signature_requests_contract ON signature_requests(contract_id); CREATE INDEX IF NOT EXISTS idx_signature_requests_proposal ON signature_requests(proposal_id)");
}

function evidencia(r) {
  return sha(
    JSON.stringify([
      r.id, r.clinic_id, r.patient_id, r.title, r.doc_sha256, r.signature_sha256, r.selfie_sha256, r.signer_name, r.signer_cpf,
      r.signer_relation, r.identity_check, r.consent_version, r.signed_at, r.signer_ip, r.signer_user_agent,
    ]),
  );
}

export function createAssinaturas(db, { dir, wa, team }) {
  ensureSchema(db);
  ensureTermosSchema(db);

  // ---------------------------------------------------------------- arquivos
  const arquivos = cofre(dir);
  const gravar = (r, parte, buf) => arquivos.gravar(r.clinic_id, r.id, parte, buf);
  const ler = (r, parte) => arquivos.ler(r.clinic_id, r.id, parte);
  const apagarArquivos = (r) => {
    for (const parte of ["doc", "assinatura", "selfie"]) arquivos.apagar(r.clinic_id, r.id, parte);
  };

  const statusDe = (r) => (ABERTOS.has(r.status) && r.expires_at <= new Date().toISOString() ? "expirado" : r.status);

  const formatar = (r) => ({
    id: r.id,
    patientId: r.patient_id,
    title: r.title,
    kind: r.doc_kind,
    proposalId: r.proposal_id,
    contractId: r.contract_id,
    status: statusDe(r),
    blocked: ABERTOS.has(statusDe(r)) && r.failed_attempts >= MAX_TENTATIVAS,
    createdBy: r.created_by,
    createdAt: r.created_at,
    sentAt: r.sent_at,
    viewedAt: r.viewed_at,
    expiresAt: r.expires_at,
    signedAt: r.signed_at,
    signerName: r.signer_name,
    declinedAt: r.declined_at,
    declineReason: r.decline_reason,
  });

  const jsonDe = (r) => safeJsonParse(ler(r, "doc")?.toString("utf8"), null);
  /** Ficha e termos nascem em JSON e viram texto na assinatura. Antes dela, mostra só as perguntas. */
  const respondivel = (r) => r.doc_kind === "ficha" || r.doc_kind === "termos";
  const textoDe = (r, buf) => {
    const cru = buf?.toString("utf8") || "";
    if (!respondivel(r) || r.status === "assinado") return cru;
    const d = safeJsonParse(cru, {});
    return r.doc_kind === "ficha" ? textoDaFicha(d.name || r.title, d.fields || []) : textoDosTermos(d.termos || []);
  };

  const comErro = embrulhar("assinaturas");

  // ---------------------------------------------------------------- equipe
  const admin = express.Router();
  admin.use(createRequireAuth(db), createActiveClinicMiddleware(db));

  const pacienteDe = (req, id) => acharPaciente(db, req, id);
  const pedidoDe = (req) => {
    const r = db.prepare("SELECT * FROM signature_requests WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!r) throw falha(404, "Documento não encontrado.", "NOT_FOUND");
    pacienteDe(req, r.patient_id);
    return r;
  };
  /** O documento pode ter dado de saúde: a recepção só abre o que ela mesma mandou, e nunca as respostas da anamnese ou dos termos. */
  const podeAbrir = (req, r) => hasClinicalAccess(req) || (r.created_by_user === req.user.id && !(respondivel(r) && r.status === "assinado"));
  const exigeLeitura = (req, r) => {
    if (!podeAbrir(req, r)) throw falha(403, "Este documento é visto pela equipe clínica.", "ROLE_FORBIDDEN");
  };

  /** Novo link (o antigo para de valer) e envio pelo WhatsApp da clínica. */
  async function enviar(req, r, paciente, dias) {
    const token = crypto.randomBytes(32).toString("base64url");
    const agora = new Date();
    db.prepare(`
      UPDATE signature_requests SET token_hash = ?, access_hash = '', access_expires_at = NULL, failed_attempts = 0,
        status = 'pendente', viewed_at = NULL, expires_at = ?, link_secret = ? WHERE id = ?
    `).run(sha(token), new Date(agora.getTime() + dias * 86400000).toISOString(), r.proposal_id ? encryptSecret(token) : "", r.id);

    const link = `${origemPublica(db)}/assinar/${token}`;
    const primeiro = String(paciente.name || "").trim().split(/\s+/)[0] || "";
    const texto = `Olá${primeiro ? `, ${primeiro}` : ""}! A ${req.clinic.name} enviou ${r.proposal_id ? "o seu orçamento para você ler, aceitar" : { ficha: "algumas perguntas para você responder", termos: "termos para você ler, responder" }[r.doc_kind] || "um documento para você ler"} e assinar pelo celular:\n\n${link}\n\nTenha em mãos o seu CPF e deixe a câmera liberada para a selfie. O link vale por ${dias} ${dias === 1 ? "dia" : "dias"} e é só seu: não encaminhe.`;
    const { numero, contato: abrirConversa } = conversaDoPaciente(db, wa, req.clinic.id, paciente);
    let enviado = false;
    let erro = numero ? "" : "O paciente está sem telefone válido na ficha.";
    if (numero) {
      try {
        const contato = abrirConversa();
        const msg = await wa.sendText(req.clinic.id, contato.id, team.sign(req.clinic.id, req.user, texto), {
          author: req.user.name,
          userId: req.user.id,
          meta: { assinatura: r.id },
        });
        enviado = msg.status !== "failed";
        erro = enviado ? "" : msg.error || "O WhatsApp não enviou.";
        // O link abre documento do paciente: não precisa ficar guardado na conversa.
        db.prepare("UPDATE wa_messages SET body = replace(body, ?, ?) WHERE id = ?").run(link, "(link pessoal de assinatura)", msg.id);
      } catch (e) {
        erro = e?.message || "O WhatsApp não enviou.";
      }
    }
    if (enviado) db.prepare("UPDATE signature_requests SET sent_at = ? WHERE id = ?").run(new Date().toISOString(), r.id);
    audit(db, req, "signature.sent", { meta: { assinaturaId: r.id, patientId: paciente.id, enviado } });
    return {
      assinatura: formatar(db.prepare("SELECT * FROM signature_requests WHERE id = ?").get(r.id)),
      enviado,
      erro,
      link,
      whatsappUrl: numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` : "",
      soLocal: /^https?:\/\/(localhost|127\.|\[::1\])/.test(link),
      semHttps: !link.startsWith("https://"),
    };
  }

  const diasDe = (v) => Math.min(30, Math.max(1, Math.round(Number(v)) || DIAS_PADRAO));
  const exigeIdentidade = (p) => {
    if (p.archived_at) throw falha(400, "Este paciente está arquivado.", "PATIENT_ARCHIVED");
    if (!validCpf(p.cpf) && !/^\d{4}-\d{2}-\d{2}/.test(p.birth_date || "")) {
      throw falha(400, "Preencha o CPF ou a data de nascimento na ficha: é assim que o paciente confirma quem é.", "IDENTITY_MISSING");
    }
  };

  admin.get("/", comErro((req, res) => {
    const p = pacienteDe(req, req.query.patientId);
    const linhas = db.prepare("SELECT * FROM signature_requests WHERE clinic_id = ? AND patient_id = ? ORDER BY created_at DESC LIMIT 200").all(req.clinic.id, p.id);
    res.json({ assinaturas: linhas.map((r) => ({ ...formatar(r), canOpen: podeAbrir(req, r) })) });
  }));

  const orcamentoDe = (req, id) => {
    if (!hasAccess(req, "recepcao")) throw falha(403, "Quem manda o orçamento para assinar é a recepção ou a gestão.", "ROLE_FORBIDDEN");
    const o = db.prepare("SELECT * FROM proposals WHERE id = ? AND clinic_id = ?").get(String(id || ""), req.clinic.id);
    if (!o) throw falha(404, "Orçamento não encontrado.", "NOT_FOUND");
    return o;
  };
  /** Dias do link sem passar do primeiro vencimento combinado, contando o próprio dia. */
  const ateOVencimento = (dias, { primeira }) => {
    if (!primeira) return dias;
    const resta = (Date.parse(`${primeira}T23:59:59-03:00`) - Date.now()) / 86400000;
    if (resta <= 0) throw falha(409, "O primeiro vencimento combinado já passou. Envie o orçamento de novo pela ficha, com outra data.", "INVALID_DATE");
    return Math.min(dias, resta);
  };
  /** Faz a venda, lê o que interessa e desfaz: nada fica gravado. */
  const comVendaDesfeita = (ler) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      return ler();
    } finally {
      db.exec("ROLLBACK");
    }
  };
  /** A venda e o contrato como vão ficar. */
  const previaDoOrcamento = (req, o, combinado, clausulas) => comVendaDesfeita(() => {
    // Recusado antes pode ser mandado de novo.
    db.prepare("UPDATE proposals SET status = 'sent' WHERE id = ? AND status = 'declined'").run(o.id);
    const { contractId } = venderAssinado(db, req, o.id, combinado, clausulas);
    return formatContract(db, db.prepare("SELECT * FROM contracts WHERE id = ?").get(contractId), { detail: true });
  });
  admin.post("/orcamento/:id/previa", comErro((req, res) => {
    const o = orcamentoDe(req, req.params.id);
    const combinado = lerCombinado(req.body, o.final_cents);
    const contract = previaDoOrcamento(req, o, combinado, clausulasPadrao(req.clinic, "paciente"));
    res.json({ contract: { ...contract, combinado, previa: true }, clinic: clinicaDoContrato(db, req.clinic.id) });
  }));

  admin.get("/termos", comErro((req, res) => res.json({ termos: listarTermos(req.clinic.name) })));

  admin.post("/", comErro(async (req, res) => {
    const b = req.body || {};
    const p = pacienteDe(req, b.patientId);
    exigeIdentidade(p);
    const m = b.templateId ? db.prepare("SELECT * FROM document_templates WHERE id = ? AND clinic_id = ? AND active = 1").get(String(b.templateId), req.clinic.id) : null;
    if (b.templateId && m?.kind !== "anamnese") throw falha(400, "Escolha um modelo de anamnese ativo.", "INVALID_KIND");
    const termos = b.termos ? montarTermos(req.clinic.name, b.termos) : null;
    const title = limpo(m ? m.name : termos ? (termos.length === 1 ? termos[0].titulo : "Termos de privacidade (LGPD)") : b.title, 140);
    if (title.length < 3) throw falha(400, "Dê um nome ao documento.", "INVALID_TITLE");
    let buf;
    let kind;
    let nome = "";
    if (m) {
      const fields = camposDoPaciente(safeJsonParse(m.fields_json, []));
      if (!fields.length) throw falha(400, "Este modelo só tem perguntas da equipe.", "EMPTY_TEMPLATE");
      buf = Buffer.from(JSON.stringify({ templateId: m.id, name: m.name, area: m.area, fields }), "utf8");
      kind = "ficha";
    } else if (termos) {
      buf = Buffer.from(JSON.stringify({ termos }), "utf8");
      kind = "termos";
    } else if (b.file) {
      buf = Buffer.from(String(b.file.dataBase64 || ""), "base64");
      if (!buf.length || buf.length > MAX_PDF) throw falha(400, "Arquivo vazio ou maior que 8 MB.", "INVALID_FILE");
      if (!ehPdf(buf)) throw falha(400, "Envie o documento em PDF.", "INVALID_FILE");
      kind = "pdf";
      nome = limpo(String(b.file.name || "").replace(/[\\/]/g, ""), 120) || "documento.pdf";
    } else {
      const texto = limpo(b.text, 150000);
      if (texto.length < 20) throw falha(400, "Escreva o texto do documento ou escolha um PDF.", "EMPTY_DOCUMENT");
      buf = Buffer.from(texto, "utf8");
      kind = "texto";
    }
    let dias = diasDe(b.days);
    const o = b.proposalId ? orcamentoDe(req, b.proposalId) : null;
    if (o && (o.patient_id !== p.id || kind !== "texto")) throw falha(400, "O orçamento não é deste paciente.", "INVALID_PROPOSAL");
    const aceite = o && { combinado: lerCombinado(b.pagamento, o.final_cents), clausulas: clausulasPadrao(req.clinic, "paciente") };
    if (o && db.prepare("SELECT 1 FROM contracts WHERE proposal_id = ? AND previa_json != '' AND status = 'rascunho'").get(o.id)) {
      throw falha(409, "O paciente já assinou este orçamento. Falta a gestão aprovar o documento.", "ALREADY_SIGNED");
    }
    if (o) {
      // Confere já, com o acesso e o limite de desconto de quem manda, o que a assinatura vai criar.
      previaDoOrcamento(req, o, aceite.combinado, aceite.clausulas);
      // O link não passa do primeiro vencimento combinado.
      dias = ateOVencimento(dias, aceite.combinado);
    }
    const contractId = b.contractId ? db.prepare("SELECT id FROM contracts WHERE id = ? AND clinic_id = ? AND patient_id = ?").get(String(b.contractId), req.clinic.id, p.id)?.id : null;
    if (b.contractId && !contractId) throw falha(400, "O contrato não é deste paciente.", "INVALID_CONTRACT");
    const agora = new Date().toISOString();
    const c = b.assinadoPelaClinica === true ? db.prepare("SELECT * FROM clinics WHERE id = ?").get(req.clinic.id) : null;
    const png = c && kind === "texto" ? assinaturaDaClinica(c) : "";
    const daClinica = png ? encryptSecret(JSON.stringify({ png, nome: c.responsavel_nome || c.razao_social || c.name })) : "";
    const r = { id: makeId("ass"), clinic_id: req.clinic.id, doc_kind: kind, proposal_id: o?.id || null };
    gravar(r, "doc", buf);
    try {
      transacao(db, () => {
      db.prepare(`
        INSERT INTO signature_requests (id, clinic_id, patient_id, title, doc_kind, doc_name, doc_sha256, token_hash, created_by_user, created_by, created_at, expires_at, clinic_sign_secret, proposal_id, contract_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(r.id, req.clinic.id, p.id, title, kind, nome, sha(buf), sha(crypto.randomBytes(32)), req.user.id, limpo(req.user.name, 120), agora, agora, daClinica, o?.id || null, contractId || null);
      if (o) {
        // Só o último link vale: o de antes podia ter outro pagamento.
        db.prepare("UPDATE signature_requests SET status = 'cancelado', access_hash = '' WHERE proposal_id = ? AND id != ? AND status IN ('pendente', 'visualizado')").run(o.id, r.id);
        const fim = new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);
        db.prepare("UPDATE proposals SET aceite_json = ?, status = 'sent', sent_at = ?, viewed_at = NULL, accepted_at = NULL, valid_until = MAX(COALESCE(valid_until, ''), ?), updated_at = ? WHERE id = ?").run(JSON.stringify(aceite), agora, fim, agora, o.id);
      }
      });
    } catch (e) {
      apagarArquivos(r);
      throw e;
    }
    res.status(201).json(await enviar(req, r, p, dias));
  }));

  admin.post("/:id/reenviar", comErro(async (req, res) => {
    const r = pedidoDe(req);
    if (!ABERTOS.has(r.status)) throw falha(409, "Este documento já foi encerrado. Envie um novo.", "ALREADY_CLOSED");
    const p = pacienteDe(req, r.patient_id);
    exigeIdentidade(p);
    exigeOrcamento(r);
    const combinado = r.proposal_id && safeJsonParse(db.prepare("SELECT aceite_json FROM proposals WHERE id = ?").get(r.proposal_id).aceite_json, null)?.combinado;
    res.json(await enviar(req, r, p, combinado ? ateOVencimento(diasDe(req.body?.days), combinado) : diasDe(req.body?.days)));
  }));

  admin.post("/:id/cancelar", comErro((req, res) => {
    const r = pedidoDe(req);
    const { changes } = db.prepare("UPDATE signature_requests SET status = 'cancelado', access_hash = '' WHERE id = ? AND status IN ('pendente', 'visualizado')").run(r.id);
    if (!changes) throw falha(409, "Este documento já foi encerrado.", "ALREADY_CLOSED");
    audit(db, req, "signature.cancelled", { meta: { assinaturaId: r.id, patientId: r.patient_id } });
    res.json({ ok: true });
  }));

  admin.get("/:id/documento", comErro((req, res) => {
    const r = pedidoDe(req);
    exigeLeitura(req, r);
    audit(db, req, "signature.document_viewed", { meta: { assinaturaId: r.id, patientId: r.patient_id } });
    const doc = ler(r, "doc");
    mandarArquivo(res, respondivel(r) && doc ? Buffer.from(textoDe(r, doc), "utf8") : doc, r.doc_kind === "pdf" ? "application/pdf" : "text/plain; charset=utf-8");
  }));

  /** Comprovante: dados, assinatura e selfie, com a conferência de que nada mudou desde a assinatura. */
  admin.get("/:id/comprovante", comErro((req, res) => {
    const r = pedidoDe(req);
    if (!hasClinicalAccess(req)) throw falha(403, "A selfie e a assinatura são vistas pela equipe clínica e pela gestão.", "ROLE_FORBIDDEN");
    if (r.status !== "assinado") throw falha(409, "Este documento ainda não foi assinado.", "NOT_SIGNED");
    const doc = ler(r, "doc");
    const assinatura = ler(r, "assinatura");
    const selfie = ler(r, "selfie");
    const integro = Boolean(
      doc && assinatura && selfie && sha(doc) === r.doc_sha256 && sha(assinatura) === r.signature_sha256 && sha(selfie) === r.selfie_sha256 && evidencia(r) === r.evidence_sha256,
    );
    audit(db, req, "signature.evidence_viewed", { meta: { assinaturaId: r.id, patientId: r.patient_id, integro } });
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      ...formatar(r),
      patientName: db.prepare("SELECT name FROM patients WHERE id = ?").get(r.patient_id)?.name || "",
      clinicName: req.clinic.name,
      signerCpf: r.signer_cpf,
      signerRelation: r.signer_relation,
      identityCheck: r.identity_check,
      ip: r.signer_ip,
      userAgent: r.signer_user_agent,
      consent: [ACEITE.versao, VERSAO_SEM_RUBRICA].includes(r.consent_version) ? [aceiteDe(r), ACEITE.selfie] : [],
      rubrica: r.consent_version === ACEITE.versao,
      docSha256: r.doc_sha256,
      evidenceSha256: r.evidence_sha256,
      integro,
      text: r.doc_kind !== "pdf" && doc ? doc.toString("utf8") : "",
      daClinica: safeJsonParse(decryptSecret(r.clinic_sign_secret), null),
      signatureImage: assinatura ? `data:image/png;base64,${assinatura.toString("base64")}` : "",
      selfieImage: selfie ? `data:image/jpeg;base64,${selfie.toString("base64")}` : "",
    });
  }));

  // ---------------------------------------------------------------- paciente (link)
  const publico = express.Router();
  publico.use((_req, res, next) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Robots-Tag", "noindex");
    next();
  });

  /** A auditoria guarda o caminho da requisição: aqui ele leva o token, então vai sem ele. */
  const auditar = (req, r, action, meta = {}) =>
    audit(db, Object.create(req, { originalUrl: { value: "/api/public/assinar" } }), action, { clinicId: r.clinic_id, meta: { assinaturaId: r.id, patientId: r.patient_id, ...meta } });

  const peloToken = (req) => {
    const r = db.prepare("SELECT * FROM signature_requests WHERE token_hash = ?").get(sha(String(req.params.token || "")));
    if (!r) throw falha(404, "Este link não vale mais. Peça um novo à clínica.", "LINK_INVALID");
    return r;
  };
  const exigeAberto = (r) => {
    const s = statusDe(r);
    if (s === "expirado") throw falha(410, "Este link venceu. Peça um novo à clínica.", "LINK_EXPIRED");
    if (!ABERTOS.has(s)) throw falha(409, "Este documento já foi encerrado.", "ALREADY_CLOSED");
  };
  /** O orçamento do link ainda pode ser aceito? Vendido, recusado ou apagado, não. */
  const exigeOrcamento = (r) => {
    if (!r.proposal_id) return;
    const o = db.prepare("SELECT sale_id, status FROM proposals WHERE id = ?").get(r.proposal_id);
    if (!o || o.sale_id || o.status === "declined") throw falha(409, "Este orçamento não está mais aberto. Fale com a clínica.", "PROPOSAL_CLOSED");
  };
  /**
   * Assinou o orçamento: o contrato nasce em rascunho, em nome de quem enviou, e espera a gestão aprovar. Só então entram a venda
   * e as parcelas. A assinatura já está salva: se isto falhar, a equipe vende pela ficha.
   */
  const aceitarOrcamento = (req, r) => {
    const clinic = db.prepare("SELECT * FROM clinics WHERE id = ?").get(r.clinic_id);
    const quem = Object.create(req, {
      originalUrl: { value: "/api/public/assinar" }, clinic: { value: clinic }, clinicAccesses: { value: new Set(["gestao"]) },
      user: { value: { id: r.created_by_user, name: r.created_by } },
    });
    const agora = new Date().toISOString();
    const o = db.prepare("SELECT * FROM proposals WHERE id = ?").get(r.proposal_id);
    db.prepare("UPDATE proposals SET status = 'accepted', accepted_at = COALESCE(accepted_at, ?), updated_at = ? WHERE id = ?").run(agora, agora, o.id);
    try {
      const { combinado, clausulas } = safeJsonParse(o.aceite_json, {});
      const { linha, pagamentos } = comVendaDesfeita(() => {
        const { contractId } = venderAssinado(db, quem, o.id, combinado, clausulas);
        const linha = db.prepare("SELECT * FROM contracts WHERE id = ?").get(contractId);
        return { linha, pagamentos: pagamentosDaVenda(db, linha) };
      });
      Object.assign(linha, { status: "rascunho", activated_at: null, sale_id: null, proposal_id: o.id, previa_json: JSON.stringify(pagamentos) });
      transacao(db, () => {
        // Contrato feito à mão para este orçamento continua sendo ele.
        const colunas = Object.keys(linha);
        db.prepare(`INSERT INTO contracts (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")}) ON CONFLICT(id) DO UPDATE SET previa_json = excluded.previa_json, updated_at = excluded.updated_at`).run(...Object.values(linha));
        db.prepare("UPDATE signature_requests SET contract_id = ? WHERE id = ?").run(linha.id, r.id);
      });
    } catch (e) {
      console.error("[pulso] orçamento assinado ficou sem o contrato em rascunho:", e?.message);
    }
    dispatchWebhookEvent(db, r.clinic_id, "proposal.accepted", { proposalId: o.id, patientId: r.patient_id, finalCents: o.final_cents })?.catch?.(() => {});
  };
  const exigeChave = (req, r) => {
    const chave = String(req.headers["x-assinatura-chave"] || "");
    if (!chave || !r.access_hash || !iguais(sha(chave), r.access_hash) || r.access_expires_at <= new Date().toISOString()) {
      throw falha(401, "Confirme seus dados de novo para continuar.", "IDENTITY_REQUIRED");
    }
  };
  const provaDe = (r) => {
    const p = db.prepare("SELECT name, cpf, birth_date FROM patients WHERE id = ?").get(r.patient_id);
    const porCpf = validCpf(p?.cpf);
    return { paciente: p, tipo: porCpf ? "cpf" : "nascimento", valor: porCpf ? digitos(p.cpf) : String(p?.birth_date || "").slice(0, 10) };
  };

  publico.get("/:token", comErro((req, res) => {
    const r = peloToken(req);
    const c = db.prepare("SELECT name, logo_url, palette, phone FROM clinics WHERE id = ?").get(r.clinic_id);
    res.json({
      status: statusDe(r),
      bloqueado: r.failed_attempts >= MAX_TENTATIVAS,
      pede: provaDe(r).tipo,
      signedAt: r.signed_at,
      clinic: { name: c?.name || "", logoUrl: c?.logo_url || "", palette: c?.palette || "", phone: c?.phone || "" },
      aceite: { ...ACEITE, documento: aceiteDe({ ...r, doc_kind: "documento" }) },
      orcamento: Boolean(r.proposal_id),
    });
  }));

  publico.post("/:token/entrar", comErro((req, res) => {
    const r = peloToken(req);
    exigeAberto(r);
    exigeOrcamento(r);
    if (r.failed_attempts >= MAX_TENTATIVAS) throw falha(429, "Muitas tentativas. Peça um novo link à clínica.", "TOO_MANY_ATTEMPTS");
    const { paciente, tipo, valor } = provaDe(r);
    const dado = tipo === "cpf" ? digitos(req.body?.cpf) : String(req.body?.nascimento || "").slice(0, 10);
    if (!valor || !iguais(dado, valor)) {
      db.prepare("UPDATE signature_requests SET failed_attempts = failed_attempts + 1 WHERE id = ?").run(r.id);
      auditar(req, r, "signature.identity_failed");
      const restam = MAX_TENTATIVAS - r.failed_attempts - 1;
      if (restam <= 0) throw falha(429, "Muitas tentativas. Peça um novo link à clínica.", "TOO_MANY_ATTEMPTS");
      throw falha(403, `Os dados não conferem com o cadastro. ${restam === 1 ? "Resta 1 tentativa" : `Restam ${restam} tentativas`}.`, "IDENTITY_MISMATCH");
    }
    const chave = crypto.randomBytes(32).toString("base64url");
    const agora = new Date();
    db.prepare(`
      UPDATE signature_requests SET access_hash = ?, access_expires_at = ?, failed_attempts = 0, identity_check = ?,
        status = 'visualizado', viewed_at = COALESCE(viewed_at, ?) WHERE id = ?
    `).run(sha(chave), new Date(agora.getTime() + CHAVE_MS).toISOString(), tipo, agora.toISOString(), r.id);
    if (r.proposal_id) db.prepare("UPDATE proposals SET status = 'viewed', viewed_at = COALESCE(viewed_at, ?), updated_at = ? WHERE id = ? AND status = 'sent'").run(agora.toISOString(), agora.toISOString(), r.proposal_id);
    auditar(req, r, "signature.opened");
    const doc = r.doc_kind === "texto" ? ler(r, "doc") : null;
    // O que acende alerta na ficha é assunto da equipe: não vai para o paciente.
    const campos = r.doc_kind === "ficha" ? (jsonDe(r)?.fields || []).map(({ alerta: _a, ...f }) => f) : undefined;
    const termos = r.doc_kind === "termos" ? (jsonDe(r)?.termos || []).map(({ category, titulo, texto, ciencia }) => ({ category, titulo, texto, ciencia })) : undefined;
    res.json({ chave, paciente: paciente.name, documento: { title: r.title, kind: r.doc_kind, text: doc ? doc.toString("utf8") : "", campos, termos } });
  }));

  publico.get("/:token/documento", comErro((req, res) => {
    const r = peloToken(req);
    exigeAberto(r);
    exigeChave(req, r);
    if (respondivel(r)) throw falha(404, "Este formulário se responde na página.", "NOT_FOUND");
    mandarArquivo(res, ler(r, "doc"), r.doc_kind === "pdf" ? "application/pdf" : "text/plain; charset=utf-8");
  }));

  publico.post("/:token/assinar", comErro((req, res) => {
    const r = peloToken(req);
    exigeAberto(r);
    exigeChave(req, r);
    exigeOrcamento(r);
    const b = req.body || {};
    if (b.aceiteDocumento !== true || b.aceiteSelfie !== true) throw falha(400, "Marque os dois aceites para assinar.", "CONSENT_REQUIRED");
    const nome = limpo(b.nome, 120);
    if (nome.split(/\s+/).length < 2) throw falha(400, "Escreva o nome completo de quem assina.", "INVALID_NAME");
    const cpf = digitos(b.cpf);
    if (!validCpf(cpf)) throw falha(400, "Confira o CPF de quem assina.", "INVALID_CPF");
    const relacao = b.relacao === "responsavel" ? "responsavel" : "paciente";
    const prova = provaDe(r);
    if (relacao === "paciente" && prova.tipo === "cpf" && cpf !== prova.valor) {
      throw falha(400, "Este não é o CPF do paciente. Se você é o responsável, marque essa opção.", "CPF_MISMATCH");
    }
    const assinatura = Buffer.from(String(b.assinatura || ""), "base64");
    const selfie = Buffer.from(String(b.selfie || ""), "base64");
    if (assinatura.length < 200 || assinatura.length > MAX_IMAGEM || !ehPng(assinatura)) throw falha(400, "Desenhe a assinatura de novo.", "INVALID_SIGNATURE");
    if (selfie.length < 1000 || selfie.length > MAX_IMAGEM || !ehJpg(selfie)) throw falha(400, "Tire a selfie de novo.", "INVALID_SELFIE");
    const doc = ler(r, "doc");
    if (!doc || sha(doc) !== r.doc_sha256) throw falha(409, "O documento não pôde ser conferido. Peça um novo link à clínica.", "DOCUMENT_CHANGED");
    let ficha = null;
    let termos = null;
    let respostas = null;
    let final = doc;
    if (r.doc_kind === "ficha") {
      ficha = safeJsonParse(doc.toString("utf8"), null);
      respostas = limparRespostas(ficha.fields, b.respostas);
      if (!Object.keys(respostas).length) throw falha(400, "Responda ao menos uma pergunta.", "EMPTY_ANSWERS");
      final = Buffer.from(textoDaFicha(r.title, ficha.fields, respostas), "utf8");
    } else if (r.doc_kind === "termos") {
      ({ termos } = JSON.parse(doc.toString("utf8")));
      respostas = limparDecisoes(termos, b.respostas);
      final = Buffer.from(textoDosTermos(termos, respostas), "utf8");
    } else if (r.doc_kind === "texto") {
      const cru = doc.toString("utf8");
      const marcado = marcarEscolhas(cru, b.escolhas);
      if (marcado !== cru) final = Buffer.from(marcado, "utf8");
    }

    const f = {
      ...r,
      doc_sha256: sha(final),
      signer_name: nome,
      signer_cpf: cpf,
      signer_relation: relacao,
      signature_sha256: sha(assinatura),
      selfie_sha256: sha(selfie),
      consent_version: ACEITE.versao,
      signed_at: new Date().toISOString(),
      signer_ip: getClientIp(req),
      signer_user_agent: limpo(req.headers["user-agent"], 300),
    };
    gravar(r, "assinatura", assinatura);
    gravar(r, "selfie", selfie);
    const evidence = evidencia(f);
    if (final !== doc) gravar(r, "doc", final);
    try {
      transacao(db, () => {
        if (ficha) guardarFichaDoPaciente(db, r, ficha, respostas, { autor: relacao === "paciente" ? `${nome} (pelo celular)` : `${nome} (responsável, pelo celular)`, em: f.signed_at });
        if (termos) guardarConsentimentos(db, r, termos, respostas, { nome, cpf, responsavel: relacao === "responsavel", em: f.signed_at });
        db.prepare(`
      UPDATE signature_requests SET status = 'assinado', access_hash = '', doc_sha256 = ?, signer_name = ?, signer_cpf = ?, signer_relation = ?, signature_sha256 = ?,
        selfie_sha256 = ?, consent_version = ?, signed_at = ?, signer_ip = ?, signer_user_agent = ?, evidence_sha256 = ?
      WHERE id = ?
    `).run(f.doc_sha256, nome, cpf, relacao, f.signature_sha256, f.selfie_sha256, f.consent_version, f.signed_at, f.signer_ip, f.signer_user_agent, evidence, r.id);
      });
    } catch (e) {
      // Não gravou no banco: o documento volta a ser o questionário, para o link continuar valendo.
      if (final !== doc) gravar(r, "doc", doc);
      throw e;
    }
    auditar(req, r, "signature.signed", { evidencia: evidence });
    if (r.proposal_id) aceitarOrcamento(req, r);
    res.status(201).json({ ok: true, signedAt: f.signed_at, codigo: evidence.slice(0, 16).toUpperCase() });
  }));

  publico.post("/:token/recusar", comErro((req, res) => {
    const r = peloToken(req);
    exigeAberto(r);
    exigeChave(req, r);
    db.prepare("UPDATE signature_requests SET status = 'recusado', access_hash = '', declined_at = ?, decline_reason = ? WHERE id = ?").run(new Date().toISOString(), limpo(req.body?.motivo, 300), r.id);
    if (r.proposal_id) db.prepare("UPDATE proposals SET status = 'declined', updated_at = ? WHERE id = ? AND sale_id IS NULL").run(new Date().toISOString(), r.proposal_id);
    auditar(req, r, "signature.declined");
    res.json({ ok: true });
  }));

  return {
    admin,
    publico,
    /** Documento sem assinatura apagado de vez na lixeira. */
    apagarDocumento: (r) => apagarArquivos(r),
    /** Paciente apagado de vez: os arquivos vão junto (as linhas saem pelo CASCADE). */
    apagarDoPaciente(clinicId, patientId) {
      for (const r of db.prepare("SELECT id, clinic_id FROM signature_requests WHERE clinic_id = ? AND patient_id = ?").all(clinicId, patientId)) apagarArquivos(r);
    },
  };
}
