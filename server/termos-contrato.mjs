/**
 * Termos de consentimento que entram no fim do contrato, um para cada procedimento contratado. O texto é o dos Termos de
 * consentimento da clínica (Modelos e fichas): o paciente lê tudo e assina uma vez só.
 */
import { safeJsonParse } from "./db.mjs";
import { dadosDoTexto, garantirModelosIniciais, preencherTexto } from "./modelos.mjs";
import { familiasDe, semAcento } from "./procedimentos.mjs";

const VAZIAS = new Set(["tcle", "termo", "termos", "consentimento", "livre", "esclarecido", "para", "com", "sem", "procedimento", "aplicacao", "sessao", "sessoes"]);
const palavras = (t) => semAcento(t).split(/[^a-z0-9]+/).filter((p) => p.length > 2 && !VAZIAS.has(p));

/** Qual termo serve para o serviço: o da mesma família com o nome mais parecido ou, fora das famílias, o de mesmo nome. */
function termosDoServico(nome, modelos) {
  const doNome = palavras(nome);
  const parecido = (m) => palavras(m.name).filter((p) => doNome.includes(p)).length;
  const melhor = (l) => l.reduce((a, b) => (a && parecido(a) >= parecido(b) ? a : b), null);
  const daFamilia = familiasDe(nome).map((f) => melhor(modelos.filter((m) => f.busca.test(semAcento(m.name)))));
  if (daFamilia.length) return daFamilia;
  return [melhor(modelos.filter((m) => { const p = palavras(m.name); return p.length > 0 && p.every((x) => doNome.includes(x)); }))];
}

const LINHA_DE_CAMPO = /^[^\n.]{0,100}:\s*\{\{\s*campo\.[a-z0-9_]+\s*\}\}\s*$/gim;

/** O modelo sem o que é só dele: título, perguntas soltas e o fecho com data e nome, que o contrato já tem. */
function corpoDoTermo(m, dados) {
  let t = m.body.replace(/\r\n?/g, "\n").replace(/^\s*TERMO DE CONSENTIMENTO[^\n]*\n+(?:[^\n.:]{1,90}\n\s*\n)?/i, "").replace(LINHA_DE_CAMPO, "");
  const fecho = t.lastIndexOf("{{clinica.cidade}}");
  if (fecho > 0 && t.length - fecho < 220 && /\{\{data\.hoje\}\}/i.test(t.slice(fecho))) t = t.slice(0, fecho);
  if (!dados["paciente.cpf"]) t = t.replace(/,? CPF \{\{\s*paciente\.cpf\s*\}\}/gi, "");
  if (!dados["paciente.nascimento"]) t = t.replace(/, nascido\(a\) em \{\{\s*paciente\.nascimento\s*\}\}/gi, "");
  if (!dados["profissional.registro"]) t = t.replace(/ \(\{\{\s*profissional\.registro\s*\}\}\)/gi, "");
  return preencherTexto(t, { ...dados, "profissional.nome": dados["profissional.nome"] || "profissional da clínica" }).replace(/\n{3,}/g, "\n\n").trim();
}

/** Quem atende, quando a venda, o plano ou o orçamento do contrato diz. */
function profissionalDe(db, c) {
  const id = (c.sale_id && db.prepare("SELECT professional_id AS id FROM sale_items WHERE sale_id = ? AND professional_id IS NOT NULL AND professional_id != '' ORDER BY rowid LIMIT 1").get(c.sale_id)?.id)
    || (c.patient_plan_id && db.prepare("SELECT professional_id AS id FROM patient_plans WHERE id = ?").get(c.patient_plan_id)?.id)
    || (c.proposal_id && db.prepare("SELECT professional_id AS id FROM proposals WHERE id = ?").get(c.proposal_id)?.id);
  return id ? db.prepare("SELECT name, registry FROM professionals WHERE id = ? AND clinic_id = ?").get(id, c.clinic_id) : null;
}

export function termosDoContrato(db, c) {
  const p = c.kind === "paciente" && c.patient_id ? db.prepare("SELECT * FROM patients WHERE id = ?").get(c.patient_id) : null;
  if (!p) return { termos: [], semTermo: [] };
  garantirModelosIniciais(db, c.clinic_id);
  const modelos = db.prepare("SELECT id, name, body FROM document_templates WHERE clinic_id = ? AND kind = 'tcle' AND active = 1 ORDER BY created_by = 'Pulso', name COLLATE NOCASE").all(c.clinic_id);
  const usados = new Map();
  const semTermo = [];
  for (const { name } of safeJsonParse(c.items_json, [])) {
    if (!String(name || "").trim()) continue;
    const l = termosDoServico(name, modelos);
    for (const m of l) if (m) usados.set(m.id, m);
    if (l.some((m) => !m)) semTermo.push(name);
  }
  const dados = dadosDoTexto(db.prepare("SELECT * FROM clinics WHERE id = ?").get(c.clinic_id), p, profissionalDe(db, c));
  return {
    termos: [...usados.values()].map((m) => ({ titulo: m.name.replace(/^\s*(TCLE|termo de consentimento( livre e esclarecido)?)\s*[·:–—-]?\s*(para |de |do |da )?/i, "").trim() || m.name, texto: corpoDoTermo(m, dados) })),
    semTermo,
  };
}
