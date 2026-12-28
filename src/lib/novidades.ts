import type { Access } from "./spaces";

/** Muda a cada versão: quem ainda não viu esta, vê a tela uma vez. */
export const NOVIDADES_VERSAO = "2026-12-estetica";
export const NOVIDADES_TITULO = "Dezembro de 2026";

export type NovidadeArte = "abertura" | "ficha" | "injetaveis" | "planos" | "mensagens" | "final";

export interface Novidade {
  id: string;
  arte: NovidadeArte;
  /** Quem vê este passo. */
  para: Access[];
  kicker: string;
  titulo: string;
  texto: string;
  itens?: string[];
  acao?: { label: string; href: string; para?: Access[] };
}

const TODOS: Access[] = ["gestao", "profissional", "recepcao", "enfermagem"];
const CLINICOS: Access[] = ["gestao", "profissional", "enfermagem"];

export const NOVIDADES: Novidade[] = [
  {
    id: "abertura",
    arte: "abertura",
    para: TODOS,
    kicker: `Novidades · ${NOVIDADES_TITULO}`,
    titulo: "O Pulso agora é da estética",
    texto: "Anamnese, fotos, injetáveis, planos e vouchers no mesmo lugar. Leva um minuto para ver.",
  },
  {
    id: "ficha",
    arte: "ficha",
    para: CLINICOS,
    kicker: "Ficha do paciente",
    titulo: "Tudo de cada paciente em uma tela",
    texto: "Anamnese clínica, facial, capilar e corporal, evolução, fotos de antes e depois, planos, orçamentos e financeiro.",
  },
  {
    id: "injetaveis",
    arte: "injetaveis",
    para: CLINICOS,
    kicker: "Mapa de injetáveis",
    titulo: "Marque no 3D onde aplicar",
    texto: "Gire o rosto ou o corpo, clique no ponto e registre produto, dose, lote e validade. O total sai somado.",
  },
  {
    id: "planos",
    arte: "planos",
    para: ["gestao", "recepcao"],
    kicker: "Planos e vouchers",
    titulo: "Venda pacotes e controle as sessões",
    texto: "Cada atendimento desconta uma sessão do plano. Crie cupons de desconto, de procedimento e vales-presente com validade.",
    acao: { label: "Ver planos", href: "/admin/planos" },
  },
  {
    id: "mensagens",
    arte: "mensagens",
    para: ["gestao"],
    kicker: "WhatsApp",
    titulo: "Mensagens que saem sozinhas",
    texto: "Agendamento, confirmação, aniversário, pós-atendimento, retorno e cobrança. Vêm desligadas: revise o texto e ligue as que quiser.",
    acao: { label: "Configurar mensagens", href: "/admin/automacoes" },
  },
  {
    id: "final",
    arte: "final",
    para: TODOS,
    kicker: "Tudo pronto",
    titulo: "Bora usar",
    texto: "Dá para rever tudo isto quando quiser no ✨ do rodapé da barra lateral.",
  },
];

export function novidadesPara(accesses: Access[]): Novidade[] {
  const tem = (lista: Access[]) => lista.some((a) => accesses.includes(a));
  return NOVIDADES.filter((n) => tem(n.para)).map((n) => (n.acao && n.acao.para && !tem(n.acao.para) ? { ...n, acao: undefined } : n));
}

const chave = (userId: string) => `pulso:novidades-vista:${userId}`;

export function novidadesVistas(userId: string): boolean {
  try {
    return window.localStorage.getItem(chave(userId)) === NOVIDADES_VERSAO;
  } catch {
    return true;
  }
}

export function marcarNovidadesVistas(userId: string): void {
  try {
    window.localStorage.setItem(chave(userId), NOVIDADES_VERSAO);
  } catch {
    // ignora (modo privado)
  }
}
