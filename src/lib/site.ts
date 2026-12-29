import blocos from "../../server/dados/site-blocos.json";
import { formatDateBr, type PublicClinicPayload } from "./api";

export type Botao = { texto: string; acao: "agendar" | "whatsapp" | "pagina" | "secao" | "link"; destino: string };
export type ItemDoBloco = { titulo: string; texto: string };
export type FotoDoBloco = { url: string; caption?: string };
export type Dados = Record<string, unknown>;

export interface CampoDoBloco {
  k: string;
  l: string;
  t: "curto" | "longo" | "imagem" | "botao" | "liga" | "opcao" | "linhas" | "escolha" | "itens" | "fotos";
  p?: unknown;
  max?: number;
  dica?: string;
  /** De onde vem o conteúdo enquanto a clínica não põe um próprio aqui. */
  herda?: string;
  um?: string;
  de?: "servicos" | "equipe";
  campos?: CampoDoBloco[];
  opcoes?: [string, string][];
}
export interface TipoDeBloco { nome: string; ancora?: string; livre?: boolean; dica?: string; campos: CampoDoBloco[] }
export interface BlocoDoSite { id: string; tipo: string; oculto: boolean; dados: Dados }
export interface PaginaDoSite { id: string; titulo: string; endereco: string; descricao: string; noMenu: boolean; publicada: boolean; blocos: BlocoDoSite[] }
export interface Site { geral: Dados; paginas: PaginaDoSite[] }

export const TIPOS = blocos.blocos as unknown as Record<string, TipoDeBloco>;
export const GERAL = blocos.geral as unknown as TipoDeBloco;

export const enderecoDe = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");

/** Fotos da mesma sessão (estetoscópio e caderno) contam como uma só na galeria. */
const photoFamily = (url: string) => (/\/clinica\/p54072\d\d\.webp$/.test(url) ? "estetoscopio-caderno" : url);

const MOSAIC_FALLBACK: FotoDoBloco[] = [
  { url: "/clinica/p5407251.webp", caption: "Ambiente clínico preparado para consultas sem pressa" },
  { url: "/clinica/06.webp", caption: "Sala de avaliação clínica e diagnóstico" },
  { url: "/clinica/p13060576.webp", caption: "Atendimento individual com hora marcada" },
  { url: "/clinica/p19963293.webp", caption: "Revisão de exames e plano preventivo escrito" },
  { url: "/clinica/p39192339.webp", caption: "Estrutura moderna focada em pontualidade" },
];

export function diaDoHorario(slot: PublicClinicPayload["nextAvailableSlot"]): string {
  if (!slot?.date || !slot.time) return "";
  const [a, m, d] = slot.date.split("-").map(Number);
  if (!a || !m || !d) return slot.time;
  const dow = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][new Date(Date.UTC(a, m - 1, d, 12)).getUTCDay()];
  return `${dow}, ${formatDateBr(slot.date)} às ${slot.time}`;
}

export const cidadeUf = (d: PublicClinicPayload) => [d.clinic.city, d.clinic.state].filter(Boolean).join(", ");

function fotosDaGaleria(d: PublicClinicPayload): FotoDoBloco[] {
  const junto: FotoDoBloco[] = [];
  for (const item of [...(Array.isArray(d.clinic.gallery) ? d.clinic.gallery : []), ...MOSAIC_FALLBACK] as FotoDoBloco[]) {
    if (junto.length >= 5) break;
    if (item?.url && !junto.some((m) => photoFamily(m.url) === photoFamily(item.url))) junto.push(item);
  }
  return junto;
}

function perguntas(d: PublicClinicPayload): ItemDoBloco[] {
  const c = d.clinic;
  if (Array.isArray(c.faqs) && c.faqs.length > 0) return c.faqs.map((i) => ({ titulo: i.q || i.question || "", texto: i.a || i.answer || "" })).filter((f) => f.titulo && f.texto);
  return [
    { titulo: "Por que há um sinal via Pix para reservar o horário?", texto: c.depositPolicy || "O sinal reserva sua vaga com exclusividade, evita atrasos causados por faltas e é 100% abatido do valor da consulta no dia." },
    { titulo: "Posso reagendar se tiver algum imprevisto?", texto: "Sim. Pelo link enviado no momento do agendamento você remarca em 1 clique com até 12 horas de antecedência mantendo o sinal." },
    { titulo: "Vocês emitem nota fiscal para reembolso de convênio?", texto: "Sim. Emitimos nota fiscal e relatório clínico completo logo após o atendimento para solicitação de reembolso." },
  ];
}

/** O que o campo mostra enquanto a clínica não mudou nada. */
export function padraoDe(tipo: string, campo: CampoDoBloco, d: PublicClinicPayload): unknown {
  const c = d.clinic;
  const capa = c.heroImage || c.heroPhotoUrl || "/clinica/medico-1.webp";
  const foto = c.aboutPhotoUrl || (capa.includes("medico-1") ? "/clinica/medico-2.webp" : "/clinica/medico-1.webp");
  const proprio: Record<string, () => unknown> = {
    "capa.titulo": () => c.heroHeadline,
    "capa.apoio": () => c.heroSubheadline || c.tagline,
    "capa.imagem": () => capa,
    "faixa.linhas": () => [...new Set([...d.services.slice(0, 5).map((s) => s.name), cidadeUf(d) || "Atendimento com hora marcada", c.depositRequired ? "Sinal Pix 100% abatido" : "Confirmação em 1 clique", "Pré-triagem digital em 2 min", "Nota fiscal para reembolso"])].join("\n"),
    "servicos.nota": () => c.depositPolicy,
    "sobre.imagem": () => foto,
    "galeria.fotos": () => fotosDaGaleria(d),
    "duvidas.itens": () => perguntas(d),
    "foto_texto.imagem": () => foto,
    "foto.imagem": () => "/clinica/p13060576.webp",
    "geral.rodape": () => [c.specialty, cidadeUf(d)].filter(Boolean).join(" · "),
  };
  const v = proprio[`${tipo}.${campo.k}`]?.() || campo.p;
  if (typeof v === "string") {
    return v.replace(/\{\{(\w+)\}\}/g, (_, k: string) => ({ cidade: c.city || "sua cidade", especialidade: c.specialty, clinica: c.name })[k] || "");
  }
  if (v !== undefined) return v;
  return campo.t === "itens" || campo.t === "fotos" || campo.t === "escolha" ? [] : "";
}

/** O valor de um campo: o da clínica ou, se ela não mudou, o padrão. */
export function valorDe<T>(tipo: string, dados: Dados, k: string, d: PublicClinicPayload): T {
  const campo = (tipo === "geral" ? GERAL : TIPOS[tipo]).campos.find((x) => x.k === k);
  if (!campo) return "" as T;
  const v = dados[k];
  // A capa nunca fica sem título nem sem foto.
  if (v === undefined || v === null || (v === "" && (campo.t === "imagem" || (tipo === "capa" && k === "titulo")))) return padraoDe(tipo, campo, d) as T;
  return v as T;
}

/** Cada parte tem um endereço na página (#areas). Se a mesma parte se repete, a segunda usa o próprio código. */
export function ancorasDe(p: PaginaDoSite): Map<string, string> {
  const usadas = new Set<string>();
  return new Map(p.blocos.map((b) => {
    const a = TIPOS[b.tipo]?.ancora;
    const id = a && !usadas.has(a) ? a : b.id;
    usadas.add(id);
    return [b.id, id];
  }));
}

export const casaDe = (d: PublicClinicPayload) => `/c/${encodeURIComponent(d.clinic.slug)}`;

/** Links do menu: as partes da página inicial com nome no menu e as outras páginas. */
export function menuDoSite(site: Site, d: PublicClinicPayload, atual: PaginaDoSite): { rotulo: string; href: string; pagina: boolean }[] {
  const inicio = site.paginas[0];
  const ancoras = ancorasDe(inicio);
  const base = atual.id === inicio.id ? "" : casaDe(d);
  const partes = inicio.blocos
    .filter((b) => !b.oculto && TIPOS[b.tipo]?.campos.some((c) => c.k === "menu") && (b.tipo !== "depoimentos" || (d.clinic.testimonials || []).some((t) => t?.text)))
    .map((b) => ({ rotulo: valorDe<string>(b.tipo, b.dados, "menu", d), href: `${base}#${ancoras.get(b.id)}`, pagina: false }));
  const paginas = site.paginas.slice(1).filter((p) => p.publicada && p.noMenu).map((p) => ({ rotulo: p.titulo, href: `${casaDe(d)}/${p.endereco}`, pagina: true }));
  return [...partes.filter((x) => x.rotulo), ...paginas];
}

/** Para onde o botão leva: "agendar", um endereço, ou nada (o botão some). */
export function destinoDe(b: Botao, site: Site, atual: PaginaDoSite, d: PublicClinicPayload): string {
  if (!b?.texto) return "";
  if (b.acao === "agendar" || b.acao === "whatsapp") return b.acao;
  if (b.acao === "link") return /^https?:\/\//i.test(b.destino) ? b.destino : "";
  if (b.acao === "pagina") {
    const p = site.paginas.find((x) => x.id === b.destino && x.publicada);
    return p ? (p.endereco ? `${casaDe(d)}/${p.endereco}` : casaDe(d)) : "";
  }
  for (const p of [atual, site.paginas[0]]) {
    const alvo = p.blocos.find((x) => x.tipo === b.destino && !x.oculto);
    if (alvo) return `${p.id === atual.id ? "" : casaDe(d)}#${ancorasDe(p).get(alvo.id)}`;
  }
  return "";
}

/** Recados entre o editor e a prévia (mesma origem). */
export type RecadoDoEditor = { de: "editor-site"; site: Site; pagina: string; selecionado: string; rolar?: boolean };
export type RecadoDaPrevia = { de: "previa-site"; pronta?: true; bloco?: string };
