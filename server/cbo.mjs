import { CBOS_LIBERADOS } from "./cbo-liberados.mjs";

/**
 * Profissões liberadas no cadastro. O prontuário é o mesmo para todas: anamnese,
 * evolução, fotos e mapa de injetáveis.
 */
export const CBO_GRUPOS = [
  { id: "medico", label: "Médicos", conselho: "CRM" },
  { id: "dentista", label: "Dentistas", conselho: "CRO" },
  { id: "fisio", label: "Fisioterapeutas", conselho: "CREFITO" },
  { id: "farmaceutico", label: "Farmacêuticos", conselho: "CRF" },
  { id: "biomedico", label: "Biomédicos", conselho: "CRBM" },
  { id: "enfermeiro", label: "Enfermeiros", conselho: "COREN" },
  // A profissão é regulamentada (Lei 13.643/2018), mas não tem conselho.
  { id: "esteticista", label: "Esteticistas", conselho: "" },
];

const LIBERADOS = new Map(CBOS_LIBERADOS.map(([codigo, descricao, grupo]) => [codigo, { codigo, descricao, grupo }]));

/** CBO: 6 caracteres; alguns códigos têm letra (ex.: 2232B1). */
export function normalizeCbo(value) {
  const code = String(value || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  return /^\d{4}[0-9A-Z]{2}$/.test(code) ? code : "";
}

/** CBO bem formado: cadastros antigos fora da lista continuam valendo enquanto não trocam de profissão. */
export function isOfficialCbo(value) {
  return Boolean(normalizeCbo(value));
}

/** Só os CBOs liberados no cadastro. */
export function isAllowedCbo(value) {
  return LIBERADOS.has(normalizeCbo(value));
}

export function cboInfo(value) {
  const item = LIBERADOS.get(normalizeCbo(value));
  if (!item) return null;
  const grupo = CBO_GRUPOS.find((g) => g.id === item.grupo);
  return { ...item, formatado: formatCbo(item.codigo), grupoLabel: grupo?.label || "", conselho: grupo?.conselho || "" };
}

export function listarCbosLiberados() {
  return CBO_GRUPOS.map((g) => ({
    ...g,
    cbos: CBOS_LIBERADOS.filter(([, , grupo]) => grupo === g.id).map(([codigo, descricao]) => ({ codigo, formatado: formatCbo(codigo), descricao })),
  }));
}

export const CBO_FORA_DA_LISTA =
  "Esta profissão ainda não está no cadastro do sistema. Escolha o CBO na lista.";

export function formatCbo(value) {
  const code = normalizeCbo(value);
  return code ? `${code.slice(0, 4)}-${code.slice(4)}` : "";
}
