import type { AreaEstetica, CampoModelo, FichaKind, PontoInjetavel, PontoTipo, PontoUnidade } from "./api";

export const AREA_LABEL: Record<AreaEstetica, string> = { clinica: "Clínica", facial: "Facial", capilar: "Capilar", corporal: "Corporal" };

export const PONTO_TIPOS: Array<{ id: PontoTipo; label: string; cor: string; unidade: PontoUnidade }> = [
  { id: "toxina", label: "Toxina botulínica", cor: "#2f6bff", unidade: "U" },
  { id: "preenchedor", label: "Preenchedor", cor: "#d6336c", unidade: "mL" },
  { id: "bioestimulador", label: "Bioestimulador", cor: "#0f8a55", unidade: "mL" },
  { id: "skinbooster", label: "Skinbooster", cor: "#0891b2", unidade: "mL" },
  { id: "lipolitico", label: "Lipolítico", cor: "#b45309", unidade: "mL" },
  { id: "fios", label: "Fios", cor: "#7c3aed", unidade: "un" },
  { id: "outro", label: "Outro", cor: "#4c566b", unidade: "mL" },
];
export const pontoTipo = (id: PontoTipo) => PONTO_TIPOS.find((t) => t.id === id) || PONTO_TIPOS[PONTO_TIPOS.length - 1];

export const PLANOS_APLICACAO = ["Intramuscular", "Intradérmico", "Subcutâneo", "Supraperiosteal", "Derme profunda", "Mesoterapia"];

export const numeroBr = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const doseTexto = (p: Pick<PontoInjetavel, "dose" | "unidade">) => (p.dose ? `${numeroBr(p.dose)} ${p.unidade}` : "sem dose");

/**
 * Regiões da estética em cima das peças do corpo 3D.
 * `peca` acha os músculos/ossos da região (nome original do modelo): serve para levar a câmera
 * até lá e para dar o nome da região ao ponto que o profissional clicou.
 */
export interface RegiaoEstetica {
  id: string;
  label: string;
  area: "facial" | "corporal";
  peca: RegExp;
  costas?: boolean;
}
export const REGIOES: RegiaoEstetica[] = [
  { id: "glabela", label: "Glabela", area: "facial", peca: /procerus|corrugator/ },
  { id: "testa", label: "Testa", area: "facial", peca: /frontalis|frontal bone|occipitofrontalis/ },
  { id: "olhos", label: "Olhos e pés de galinha", area: "facial", peca: /orbicularis oculi|orbital part|palpebral part/ },
  { id: "tempora", label: "Têmpora", area: "facial", peca: /temporalis|temporoparietal/ },
  { id: "nariz", label: "Nariz", area: "facial", peca: /nasalis|nasal cartilage|alar cartilage|nasal bone/ },
  { id: "malar", label: "Maçã do rosto", area: "facial", peca: /zygomatic/ },
  { id: "sulco", label: "Sulco nasolabial", area: "facial", peca: /levator labii|levator anguli/ },
  { id: "labios", label: "Lábios", area: "facial", peca: /orbicularis oris/ },
  { id: "bochecha", label: "Bochecha", area: "facial", peca: /buccinator|risorius/ },
  { id: "marionete", label: "Canto da boca", area: "facial", peca: /depressor anguli|depressor labii/ },
  { id: "mento", label: "Queixo", area: "facial", peca: /mentalis/ },
  { id: "masseter", label: "Masseter", area: "facial", peca: /masseter/ },
  { id: "mandibula", label: "Mandíbula e papada", area: "facial", peca: /mandible|digastric|mylohyoid/ },
  { id: "pescoco", label: "Pescoço", area: "facial", peca: /platysma|sternocleidomastoid|sternohyoid|omohyoid/ },
  { id: "colo", label: "Colo", area: "corporal", peca: /pectoralis|sternum|manubrium/ },
  { id: "ombro", label: "Ombros e trapézio", area: "corporal", peca: /deltoid|trapezius/ },
  { id: "braco", label: "Braços", area: "corporal", peca: /triceps brachii|biceps brachii|brachialis/ },
  { id: "abdome", label: "Abdome", area: "corporal", peca: /rectus abdominis|linea alba/ },
  { id: "flancos", label: "Flancos", area: "corporal", peca: /external oblique|serratus anterior/ },
  { id: "costas", label: "Costas", area: "corporal", peca: /latissimus|thoracolumbar|infraspinatus|teres major/, costas: true },
  { id: "gluteo", label: "Glúteos", area: "corporal", peca: /gluteus/, costas: true },
  { id: "coxa_ant", label: "Coxa, parte da frente", area: "corporal", peca: /rectus femoris|vastus|sartorius/ },
  { id: "coxa_int", label: "Coxa, parte de dentro", area: "corporal", peca: /adductor|gracilis|pectineus/ },
  { id: "coxa_post", label: "Coxa, parte de trás", area: "corporal", peca: /biceps femoris|semitendinosus|semimembranosus/, costas: true },
  { id: "joelho", label: "Joelhos", area: "corporal", peca: /patella/ },
  { id: "panturrilha", label: "Panturrilhas", area: "corporal", peca: /gastrocnemius|soleus/, costas: true },
  { id: "mao", label: "Mãos", area: "corporal", peca: /interossei of hand|metacarpal|pollicis/ },
];
export const regiaoDaPeca = (nome: string) => REGIOES.find((r) => r.peca.test(nome.toLowerCase())) || null;

/* ---------- Respostas de formulário (anamnese e campos dos documentos) ---------- */
export const FICHA_LABEL: Record<FichaKind, string> = { anamnese: "Anamnese", avaliacao: "Avaliação", evolucao: "Evolução" };

export function respostaTexto(f: CampoModelo, v: unknown): string {
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return "";
  if (f.type === "sim_nao") return v === "sim" ? "Sim" : "Não";
  if (f.type === "data") return String(v).split("-").reverse().join("/");
  if (f.type === "numero") return String(v).replace(".", ",");
  return Array.isArray(v) ? v.join(", ") : String(v);
}

export const dataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
export const diaBr = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
/** Hoje em São Paulo (AAAA-MM-DD) e um dia tantos dias depois ou antes. */
export const hojeSp = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
export const maisDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const erroTexto = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

/** "1.234,56" ou "1234.56" → centavos (0 se não for número). */
export function paraCentavos(v: string): number {
  const t = v.trim().replace(/[R$\s]/g, "");
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}
export const deCentavos = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
