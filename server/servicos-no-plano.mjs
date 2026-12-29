/**
 * Os serviços da clínica como opção no planejamento 3D. Cada um pode ser de um tipo injetável (tem quantidade e vai para
 * Injetáveis) ou não (marca só o lugar). O tipo vem do cadastro do serviço ou, sem escolha, do nome dele.
 */
import { falha } from "./rotas-util.mjs";

/** Tipo do mapa de injetáveis → produto do planejamento que dá unidade e quantidade inicial. */
const BASE = { toxina: "toxina", preenchedor: "hialuronico", bioestimulador: "polilactico", skinbooster: "mesoterapia", lipolitico: "desoxicolico", fios: "hilos", outro: "prp" };
const CORES = ["#2f6bff", "#0891b2", "#0f8a55", "#84a312", "#e0a100", "#e2622b", "#d6336c", "#7c3aed", "#8a5a44", "#4c566b"];
export const PLANO_TIPOS = new Set(["", "nenhum", ...Object.keys(BASE)]);

const PELO_NOME = [
  [/avaliacao|consulta|retorno|retoque|manutencao/, ""],
  [/toxina|botox|botulin|dysport|xeomin/, "toxina"],
  [/bioestimul|sculptra|radiesse|polila[ct]|hidroxiapatita/, "bioestimulador"],
  [/skin ?booster|mesoterapia|polinucleot|pdrn/, "skinbooster"],
  [/desoxicol|lipolitic|enzimas? (para|de) (papada|gordura)/, "lipolitico"],
  [/\bfios? (de )?(pdo|sustentacao|tracao|lisos?|espiculad)/, "fios"],
  [/preench|hialuronic|rinomodelacao/, "preenchedor"],
];
const simples = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function tipoDoServico(s) {
  if (s.plan_tipo) return s.plan_tipo === "nenhum" ? "" : s.plan_tipo;
  return PELO_NOME.find(([re]) => re.test(simples(s.name)))?.[1] || "";
}

const corDe = (s) => s.color || CORES[[...s.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % CORES.length];
const resumo = (s) => ({ nome: s.name, cor: corDe(s), base: BASE[tipoDoServico(s)] || null });

/**
 * Nome e unidade ficam como eram quando o serviço foi usado: mudar o cadastro depois não reescreve um planejamento antigo.
 * Sem quantidade não há o que preservar, então nesse caso vale o cadastro de agora.
 */
const valer = (guardado, s) => (guardado?.base || !s ? guardado : resumo(s));

/** Todos os serviços ativos da clínica e os que este planejamento já usa. */
export function servicosDoPlano(db, clinicId, plano) {
  const guardados = plano?.servicos || {};
  const linhas = db.prepare("SELECT id, name, color, plan_tipo, active FROM services WHERE clinic_id = ? ORDER BY sort_order, name").all(clinicId);
  const ids = new Set(linhas.map((s) => s.id));
  return [
    ...linhas.filter((s) => s.active || guardados[s.id]).map((s) => ({ id: s.id, ativo: Boolean(s.active), ...valer(guardados[s.id], s) })),
    ...Object.entries(guardados).filter(([id]) => !ids.has(id)).map(([id, g]) => ({ id, ativo: false, ...g })),
  ];
}

/** O que guardar junto do planejamento sobre os serviços marcados nele. */
export function guardarServicos(db, clinicId, usados, antes) {
  const out = {};
  for (const id of usados) {
    const s = db.prepare("SELECT id, name, color, plan_tipo FROM services WHERE id = ? AND clinic_id = ?").get(id, clinicId);
    const v = valer(Object.hasOwn(antes || {}, id) ? antes[id] : null, s);
    if (!v) throw falha(400, "Um dos procedimentos marcados não está nos serviços desta clínica.", "INVALID_SERVICE");
    out[id] = v;
  }
  return out;
}
