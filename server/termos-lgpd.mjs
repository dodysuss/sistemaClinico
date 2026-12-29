/**
 * Termos de privacidade (LGPD) que o paciente lê, responde e assina pelo link do celular.
 *
 * Cada finalidade tem a sua resposta: concordar com uma não é concordar com todas, e dá para recusar.
 * O texto que o paciente viu fica guardado no documento assinado. Mudou um texto? Mude a VERSAO.
 */
import { ensureColumn, makeId } from "./db.mjs";
import { falha, limpo } from "./rotas-util.mjs";

export const VERSAO = "2026-12-29";

const TERMOS = {
  privacy_notice: {
    titulo: "Ciência do aviso de privacidade",
    base: "tutela_saude",
    /** Aviso não é pedido de permissão: o paciente só confirma que leu. */
    ciencia: true,
    texto: (c) => `A ${c} usa os seus dados de cadastro, de saúde, de agenda e de pagamento para marcar e fazer o seu atendimento, manter o seu prontuário, cobrar, emitir recibo e cumprir a lei.

Só a equipe autorizada vê os dados de saúde. A clínica não vende os seus dados. O prontuário fica guardado pelo prazo que a lei exige.

Você pode pedir à clínica uma cópia dos seus dados, a correção do que estiver errado e informações sobre com quem eles foram compartilhados.`,
  },
  procedure: {
    titulo: "Consentimento informado por procedimento",
    base: "consent",
    detalhe: "Qual procedimento",
    texto: (c, d) => `Procedimento: ${d}

A equipe da ${c} me explicou como o procedimento é feito, os resultados esperados, os riscos, os cuidados antes e depois e as alternativas. Pude tirar as minhas dúvidas.

Sei que o resultado varia de pessoa para pessoa e que posso desistir antes do procedimento.

Se você ainda não recebeu essas explicações ou tem dúvidas, não assine agora: fale com a clínica.`,
  },
  communication_whatsapp: {
    titulo: "Comunicação via WhatsApp",
    base: "consent",
    texto: (c) => `Autorizo a ${c} a me enviar mensagens pelo WhatsApp com lembretes de consulta, orientações e acompanhamento.

Posso mudar de ideia quando quiser: basta responder SAIR ou avisar a clínica. Recusar não atrapalha o meu atendimento.`,
  },
  communication_email: {
    titulo: "Comunicação via e-mail",
    base: "consent",
    texto: (c) => `Autorizo a ${c} a me enviar orientações, recibos e comunicados por e-mail.

Posso mudar de ideia quando quiser, avisando a clínica. Recusar não atrapalha o meu atendimento.`,
  },
  ai_processing: {
    titulo: "Apoio de inteligência artificial no atendimento",
    base: "consent",
    texto: (c) => `Autorizo a ${c} a usar inteligência artificial como apoio no meu atendimento. Para isso, textos de conversas ou de anotações do atendimento podem ser enviados à empresa que fornece a inteligência artificial.

Ela só ajuda a equipe: as decisões sobre a minha saúde são sempre de um profissional.

Posso mudar de ideia quando quiser, avisando a clínica. Recusar não impede o meu atendimento.`,
  },
  data_sharing: {
    titulo: "Compartilhamento com terceiros ou convênio",
    base: "consent",
    detalhe: "Com quem e quais dados",
    texto: (c, d) => `Autorizo a ${c} a compartilhar os meus dados desta forma: ${d}

Nada além disso está autorizado por este termo. Posso mudar de ideia quando quiser, avisando a clínica; o que já foi enviado antes não volta atrás.`,
  },
};

export function ensureTermosSchema(db) {
  ensureColumn(db, "patient_consents", "signature_id", "TEXT NOT NULL DEFAULT ''");
}

/** Para a tela de envio: a equipe lê o texto antes de mandar. */
export const listarTermos = (clinica) =>
  Object.entries(TERMOS).map(([category, t]) => ({ category, titulo: t.titulo, detalhe: t.detalhe || "", texto: t.texto(clinica, "(o que você escrever aqui)") }));

export function montarTermos(clinica, pedidos) {
  const lista = Array.isArray(pedidos) ? pedidos : [];
  if (!lista.length) throw falha(400, "Escolha pelo menos um termo.", "EMPTY_TERMS");
  const vistos = new Set();
  return lista.map((p) => {
    const category = String(p?.category || "");
    const t = Object.hasOwn(TERMOS, category) ? TERMOS[category] : null;
    if (!t || vistos.has(category)) throw falha(400, "Confira os termos escolhidos.", "INVALID_CONSENT_CATEGORY");
    vistos.add(category);
    const detalhe = t.detalhe ? limpo(p.detalhe, 300) : "";
    if (t.detalhe && detalhe.length < 3) throw falha(400, `${t.titulo}: preencha “${t.detalhe}”.`, "SCOPE_DETAIL_REQUIRED");
    return { category, titulo: t.titulo, texto: t.texto(clinica, detalhe), ciencia: Boolean(t.ciencia), base: t.base, detalhe, versao: VERSAO };
  });
}

/** Uma resposta para cada termo. Nada vem marcado nem é presumido. */
export function limparDecisoes(termos, respostas) {
  const r = respostas && typeof respostas === "object" ? respostas : {};
  return Object.fromEntries(
    termos.map((t) => {
      const v = Object.hasOwn(r, t.category) ? r[t.category] : "";
      if (v !== "sim" && (v !== "nao" || t.ciencia)) throw falha(400, `Falta responder: “${t.titulo}”.`, "REQUIRED_FIELD");
      return [t.category, v];
    }),
  );
}

export const textoDosTermos = (termos, decisoes) =>
  termos
    .map((t) => {
      const resposta = decisoes ? `\n\nResposta: ${decisoes[t.category] === "sim" ? (t.ciencia ? "Li e estou ciente" : "Concordo") : "Não concordo"}` : "";
      return `${t.titulo.toUpperCase()}\n(versão ${t.versao})\n\n${t.texto}${resposta}`;
    })
    .join("\n\n----------\n\n");

/** Não quer mensagens: as automáticas param. Chamado também quando a equipe registra a recusa à mão. */
export function pararMensagens(db, patientId, em) {
  db.prepare("UPDATE patients SET auto_msgs_off_at = ?, auto_msgs_on_at = NULL WHERE id = ?").run(em, patientId);
}

/** Roda dentro da transação da assinatura. */
export function guardarConsentimentos(db, r, termos, decisoes, { nome, cpf, responsavel, em }) {
  const ins = db.prepare(`
    INSERT INTO patient_consents (id, clinic_id, patient_id, category, status, term_version, legal_basis, scope_detail,
      guardian_name, guardian_document, evidence_channel, recorded_by, recorded_at, revocation_reason, signature_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'whatsapp', ?, ?, '', ?)
  `);
  for (const t of termos) {
    const sim = decisoes[t.category] === "sim";
    ins.run(
      makeId("cns"), r.clinic_id, r.patient_id, t.category, sim ? "granted" : "declined", t.versao, t.base, t.detalhe,
      responsavel ? nome : "", responsavel ? cpf : "", `${nome} (${responsavel ? "responsável, " : ""}pelo celular)`, em, r.id,
    );
    if (t.category === "communication_whatsapp") {
      if (sim) db.prepare("UPDATE patients SET auto_msgs_off_at = NULL, auto_msgs_on_at = ? WHERE id = ?").run(em, r.patient_id);
      else pararMensagens(db, r.patient_id, em);
    }
  }
}
