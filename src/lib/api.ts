import type { AparenciaDocs } from "./aparencia";
import type { Site } from "./site";
import type { Periodo, Semana } from "./expediente";
import { readVerComo } from "./ver-como";
/* ==========================================================================
   Pulso — Cliente HTTP Tipado (Publico, Auth, Admin, Growth)
   ========================================================================== */

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  retryAfterSec?: number;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    details?: unknown,
    retryAfterSec?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSec = retryAfterSec;
  }
}

const CLINIC_STORAGE_KEY = "pulso_active_clinic_id";
let activeClinicIdMemory: string | null = null;

export function getStoredClinicId(): string | null {
  if (activeClinicIdMemory) return activeClinicIdMemory;
  if (typeof window === "undefined") return null;
  try {
    activeClinicIdMemory = window.localStorage.getItem(CLINIC_STORAGE_KEY);
    return activeClinicIdMemory;
  } catch {
    return null;
  }
}

export function setStoredClinicId(clinicId: string | null): void {
  activeClinicIdMemory = clinicId;
  if (typeof window === "undefined") return;
  try {
    if (clinicId) {
      window.localStorage.setItem(CLINIC_STORAGE_KEY, clinicId);
    } else {
      window.localStorage.removeItem(CLINIC_STORAGE_KEY);
    }
  } catch {
    // storage indisponivel em modo restrito
  }
}

/* ================= FORMATADORES PADRAO PT-BR ================= */

export function formatCurrency(cents: number | null | undefined): string {
  const value = Number(cents || 0) / 100;
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatCurrencyReais(reais: number | null | undefined): string {
  const value = Number(reais || 0);
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatNumberBr(value: number | null | undefined, digits = 0): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatCompetencia(comp: string | null | undefined): string {
  const s = String(comp || "").trim();
  if (s.length !== 6) return s || "—";
  return `${s.slice(4, 6)}/${s.slice(0, 4)}`;
}

export function formatDateBr(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "—";
  const d = isoOrDate.slice(0, 10).split("-");
  if (d.length !== 3) return isoOrDate;
  return `${d[2]}/${d[1]}/${d[0]}`;
}

export function formatTimeBr(isoStr: string | null | undefined): string {
  if (!isoStr) return "—";
  const m = isoStr.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : isoStr.slice(0, 5);
}

/* ================= TIPOS DE DOMINIO ================= */

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  defaultClinicId: string | null;
  avatarUrl?: string;
  totpEnabled?: boolean;
  totpVerifiedAt?: string | null;
  /** Administra o sistema inteiro: cadastra e suspende empresas. */
  donoSistema?: boolean;
}

export interface Empresa {
  id: string;
  slug: string;
  nome: string;
  cidade: string;
  uf: string;
  criadaEm: string;
  minha: boolean;
  equipe: number;
  suspensaEm: string | null;
  responsavel: { nome: string; email: string } | null;
  convite: { expiraEm: string | null; vencido: boolean } | null;
  situacao: "ativa" | "aguardando" | "suspensa";
}
export interface ConviteEmpresa {
  link: string;
  expiraEm: string;
  soNaRede: boolean;
}
export interface ConviteInfo {
  empresa: string;
  nome: string;
  email: string;
  temConta: boolean;
  expiraEm: string;
}

/** Telas que o papel "atendente" (multiatendimento) pode abrir. O servidor tambem barra o resto. */
export const ATENDENTE_SECTIONS = ["conversas", "pacientes", "agenda"] as const;

export function clinicRoleOf(clinics: { id: string; role?: string }[] | undefined, clinicId: string | undefined): string {
  return clinics?.find((c) => c.id === clinicId)?.role || "";
}

export interface ClinicBrief {
  role?: string;
  clinicalIdleTimeoutMin?: number;
  require2faClinical?: boolean;
  preferencias?: PreferenciasClinica;
  aparenciaDocs?: AparenciaDocs;
  /** Acessos da pessoa nesta clinica (recepcao, enfermagem, profissional, gestao). */
  accesses?: string[];
  professionalId?: string | null;
  id: string;
  slug: string;
  name: string;
  logoUrl?: string;
  specialty: string;
  tagline?: string;
  palette: string;
  primaryColor?: string;
  city?: string;
  state?: string;
  isDemo?: boolean;
  suspensa?: boolean;
  whatsapp?: string;
  phone?: string;
  email?: string;
  address?: string;
  avgTicketCents?: number;
  depositRequired?: boolean;
  payAtClinic?: boolean;
  depositPolicy?: string;
  pixConfigured?: boolean;
  pixKey?: string;
  pixKeyType?: string;
  keyType?: string;
  pixHolderName?: string;
  pixCity?: string;
}

export interface AuthMeResponse {
  authenticated: boolean;
  locked?: boolean;
  lockedAt?: string | null;
  user: AuthUser | null;
  clinics?: ClinicBrief[];
  activeClinicId?: string | null;
  needsSetup: boolean;
  setupTokenRequired?: boolean;
  /** Só existem contas da demonstração: dá para criar a sua ou entrar com a de exemplo. */
  contaExemplo?: boolean;
  demoAvailable: boolean;
}

export interface ProfessionalItem {
  id: string;
  clinicId: string;
  name: string;
  role?: string;
  title?: string;
  registry?: string;
  specialty?: string;
  bio?: string;
  avatarUrl?: string;
  photoUrl?: string;
  roomName?: string;
  slotIntervalMin?: number;
  schedule?: Record<string, unknown>;
  color?: string;
  commissionPct?: number;
  active?: boolean;
}

/** O que o site recebe do preço: a parcela, ou o valor à vista quando a clínica escolhe. */
export interface PrecoPublico {
  priceCents: number;
  parcelas?: number;
  parcelaCents?: number;
}
/** Preço no site: "6x de R$ 100,00 por mês", ou o valor à vista. Sem valor, ou escondido, aparece "Consulte". */
export const precoPublico = (p?: PrecoPublico | null) =>
  p?.parcelas && p.parcelaCents ? `${p.parcelas}x de ${formatCurrency(p.parcelaCents)} por mês` : p?.priceCents ? formatCurrency(p.priceCents) : "Consulte";
/** O total, que acompanha a parcela no rodapé do preço. */
export const totalPublico = (p?: PrecoPublico | null) => (p?.parcelas && p.priceCents ? `Total: ${formatCurrency(p.priceCents)}, à vista ou em até ${p.parcelas}x sem juros.` : "");

export interface ServiceItem {
  id: string;
  clinicId: string;
  name: string;
  slug?: string;
  category?: string;
  description?: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  returnCycleDays?: number;
  featured?: boolean;
  photoUrl?: string;
  active?: boolean;
  sortOrder?: number;
  color?: string;
  roomId?: string | null;
  equipmentId?: string | null;
  hidePrice?: boolean;
  planTipo?: string;
  /** Dias que o procedimento vale no contrato; 0 = não definido. */
  validDays?: number;
  /** Parcelas no site (cadastro): 0 ou 1 = só o preço à vista. */
  siteParcelas?: number;
  /** Formas de pagamento aceitas no procedimento. */
  formas?: string[];
  receita?: ReceitaItem[];
  parcelas?: number;
  parcelaCents?: number;
}

/** Item da receita padrão de um procedimento, plano ou pacote. */
export interface ReceitaItem {
  medication: string;
  dosage: string;
  instructions: string;
  concentration?: string;
  route?: string;
  frequency?: string;
  duration?: string;
  quantity?: string;
  prescriptionType?: string;
}

/** Sala ou equipamento. `exclusive` = um atendimento por vez. */
export interface Recurso {
  id: string;
  kind: "sala" | "equipamento";
  name: string;
  exclusive: boolean;
  active: boolean;
}

export type DiaStatus = "scheduled" | "confirmed" | "waiting" | "in_progress" | "completed" | "no_show" | "cancelled";
export interface DiaItem {
  id: string;
  time: string;
  startsAt: string;
  status: DiaStatus;
  channel: string;
  arrivedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  patient: { id: string; name: string; phone: string } | null;
  professional: { id: string; name: string; room: string };
  service: string;
  chiefComplaint: string;
  allergies: string;
  triageDone: boolean;
  priceCents: number | null;
  depositCents: number | null;
  depositStatus: string | null;
  /** Quanto já entrou por este atendimento (sinal + recepção). Só para quem cuida do caixa. */
  paidCents: number | null;
  desfecho: { tipo: string; retornoDias: number | null } | null;
  /** Sessão de plano: já usada neste atendimento, ou disponível para usar. */
  planoUsado: { usoId: string; planId: string; planName: string; itemName: string } | null;
  planoDisponivel: { planId: string; planName: string; itemId: string; itemName: string; restantes: number } | null;
}

export interface CaixaHoje {
  date: string;
  totalCents: number;
  porForma: Record<string, number>;
  itens: { id: string; amountCents: number; method: string; sinal: boolean; hora: string; paciente: string }[];
}

export interface DiaResponse {
  date: string;
  items: DiaItem[];
  me: { accesses: string[]; professionalId: string | null };
}

export interface TarefaRecepcao {
  id: string;
  kind: "agendar_retorno" | "cobrar" | "encaminhamento" | "exame_entregar" | "exame_retorno";
  title: string;
  detail: string;
  dueDate: string | null;
  patient: { id: string; name: string; phone: string } | null;
  appointmentId: string | null;
  examId: string | null;
  amountCents: number;
  createdAt: string;
  doneAt: string | null;
  doneBy: string;
}

export interface Exame {
  id: string;
  patient: { id: string; name: string };
  name: string;
  status: "pedido" | "chegou" | "avaliado" | "entregue";
  requestedBy: string;
  requestedAt: string;
  arrivedAt: string | null;
  evaluatedAt: string | null;
  deliveredAt: string | null;
  hasFile: boolean;
  fileName: string;
  resultNote: string;
  resultValue?: string;
  unit?: string;
  refRange?: string;
  isCritical?: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string | null;
  ackNote?: string;
  recado: string;
  acao: "" | "entregar" | "agendar_retorno";
}

export interface Anexo {
  id: string;
  patientId: string;
  appointmentId: string | null;
  title: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
  /** Último envio pelo WhatsApp. */
  sentAt: string | null;
  mine: boolean;
}

/** Envio de um arquivo pelo WhatsApp da clínica. */
export interface ArquivoEnviado {
  enviado: boolean;
  erro: string;
  whatsappUrl: string;
}

export interface MemberAccess {
  id: string;
  name: string;
  email: string;
  role: string;
  accesses: string[];
  professionalId: string | null;
  totpEnabled?: boolean;
}

export interface AdminContextResponse {
  user: AuthUser;
  clinic: ClinicBrief;
  clinics: ClinicBrief[];
  professionals: ProfessionalItem[];
  services: ServiceItem[];
  stages: string[];
}

export interface PublicGalleryItem {
  url: string;
  caption?: string;
}

export interface PublicTestimonialItem {
  author?: string;
  name?: string;
  role?: string;
  text: string;
  rating?: number;
  highlight?: boolean;
}

export interface PublicFaqItem {
  q?: string;
  a?: string;
  question?: string;
  answer?: string;
}

export interface PublicSlotProfessional {
  id: string;
  name: string;
  role?: string;
  roomName?: string;
}

export interface PublicSlot {
  date?: string;
  startsAt: string;
  endsAt: string;
  time: string;
  professionalId?: string;
  professionalName?: string;
  professionalIds?: string[];
  professionals?: PublicSlotProfessional[];
  available: boolean;
}

export interface PublicSlotDay {
  date: string;
  dayOfWeek: number;
  availableCount: number;
  slots: PublicSlot[];
}

export interface PublicClinicPayload {
  clinic: Record<string, unknown> & {
    id: string;
    slug: string;
    name: string;
    specialty: string;
    tagline?: string;
    heroHeadline?: string;
    heroSubheadline?: string;
    aboutText?: string;
    palette: string;
    primaryColor?: string;
    phone?: string;
    whatsapp?: string;
    email?: string;
    address?: string;
    city?: string;
    state?: string;
    mapsUrl?: string;
    googleRating?: number;
    googleReviewsCount?: number;
    depositPolicy?: string;
    depositRequired?: boolean;
    payAtClinic?: boolean;
    avgTicketCents?: number;
    openingHours?: Record<string, unknown>;
    openingHoursLabel?: string;
    heroImage?: string;
    logoUrl?: string;
    empresa?: { razaoSocial: string; cnpj: string; responsavel: string; registro: string };
    heroPhotoUrl?: string;
    aboutPhotoUrl?: string;
    gallery?: PublicGalleryItem[];
    pixConfigured?: boolean;
    pixKey?: string;
    pixHolderName?: string;
    isDemo?: boolean;
    online?: { ativo: boolean; aviso: string; sinalHoras: number };
    hours?: Array<{ dayOfWeek: number; label?: string; open: string; close: string; closed?: boolean }>;
    testimonials?: PublicTestimonialItem[];
    faqs?: PublicFaqItem[];
  };
  site: Site;
  professionals: ProfessionalItem[];
  services: ServiceItem[];
  nextAvailableSlot?: PublicSlot | null;
  links?: Record<string, string>;
}

export interface PublicSlotsResponse {
  clinicSlug: string;
  date: string;
  daysRequested?: number;
  serviceId?: string;
  durationMin: number;
  availableCount?: number;
  firstAvailable?: PublicSlot | null;
  days?: PublicSlotDay[];
  slots: PublicSlot[];
}

export interface PublicBookInput {
  serviceId: string;
  professionalId?: string;
  startsAt: string;
  patientName: string;
  patientPhone: string;
  patientEmail?: string;
  cpf?: string;
  birthDate?: string;
  chiefComplaint?: string;
  utmSource?: string;
  utmCampaign?: string;
  pagarNaClinica?: boolean;
  mode?: "presencial" | "online";
}

export interface PublicBookAppointment {
  id: string;
  status: string;
  title: string;
  startsAt: string;
  endsAt: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  depositStatus: string;
  confirmToken: string;
  triageToken: string;
  sinalAte?: string | null;
}

export interface PublicBookPix {
  payload: string;
  qrDataUrl: string;
  txid: string;
  amountCents: number;
  merchantName: string;
  merchantCity: string;
}

export interface PublicBookResponse {
  ok: boolean;
  appointment: PublicBookAppointment;
  patient: {
    id: string;
    name: string;
    phone: string;
    email?: string;
  };
  professional: ProfessionalItem;
  service: ServiceItem;
  pix: PublicBookPix | null;
  transactionId?: string | null;
  links: {
    confirmUrl: string;
    triageUrl: string;
    icsUrl: string;
    whatsappUrl?: string;
  };
}


export interface PublicPortalPix {
  payload: string;
  txid: string;
  amountCents: number;
  qrDataUrl: string;
}

export interface PublicConfirmResponse {
  appointment: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    durationMin: number;
    status: string;
    priceCents: number;
    parcelas?: number;
    parcelaCents?: number;
    depositCents: number;
    depositStatus: string;
    depositPaidAt: string | null;
    confirmedAt: string | null;
    triageCompletedAt: string | null;
    confirmToken: string;
    triageToken: string | null;
    sinalAte?: string | null;
    visita?: { title: string; startsAt: string; durationMin: number; professionalName: string }[];
  };
  clinic: {
    id: string;
    slug: string;
    name: string;
    specialty: string;
    phone: string;
    whatsapp: string;
    address: string;
    city: string;
    state: string;
    mapsUrl?: string;
    palette?: string;
    primaryColor?: string;
    depositPolicy?: string;
    podeCancelar?: boolean;
  };
  patient: {
    name: string;
    phone: string;
  };
  professional: {
    id: string;
    name: string;
    role: string;
    registry?: string;
    avatarUrl?: string;
    roomName?: string;
  };
  pix: PublicPortalPix | null;
  links: {
    triageUrl: string | null;
    icsUrl: string;
    whatsappUrl: string;
  };
}

export interface PublicConfirmActionInput {
  action: "confirm" | "reschedule" | "cancel" | "declare_pix";
  startsAt?: string;
  professionalId?: string;
  reason?: string;
}

export interface PublicConfirmActionResponse {
  ok: boolean;
  action: "confirm" | "reschedule" | "cancel" | "declare_pix";
  status?: string;
  confirmedAt?: string;
  depositStatus?: string;
  startsAt?: string;
  endsAt?: string;
  message?: string;
}

export interface PublicTriageSavedData {
  chiefComplaint?: string;
  allergies?: string;
  medications?: string;
  bloodType?: string;
  symptomsDuration?: string;
  conditions?: string[];
  surgeries?: string;
  painLevel?: number | null;
  pregnant?: boolean;
  smoker?: boolean;
  consentLgpd?: boolean;
  submittedAt?: string;
}

export interface PublicTriageResponse {
  appointment: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    status: string;
    triageCompletedAt: string | null;
    chiefComplaint: string;
    confirmToken: string | null;
  };
  clinic: {
    id: string;
    slug: string;
    name: string;
    specialty: string;
    palette?: string;
    primaryColor?: string;
  };
  professional: {
    name: string;
    role: string;
    avatarUrl?: string;
  };
  patient: {
    name: string;
    cpf: string;
    birthDate: string;
    allergies: string;
    medications: string;
    bloodType: string;
    chiefComplaint: string;
    triage: PublicTriageSavedData;
  };
}

export interface PublicTriageSubmitInput {
  chiefComplaint: string;
  allergies?: string;
  medications?: string;
  bloodType?: string;
  cpf?: string;
  birthDate?: string;
  symptomsDuration?: string;
  conditions?: string[];
  surgeries?: string;
  painLevel?: number | null;
  pregnant?: boolean;
  smoker?: boolean;
  consentLgpd?: boolean;
}

export interface PublicTriageSubmitResponse {
  ok: boolean;
  triageCompletedAt: string;
  message: string;
}

export interface PublicProposalItem {
  name: string;
  description?: string;
  qty?: number;
  unit_cents?: number;
  unitCents?: number;
  total_cents?: number;
  totalCents?: number;
  bonus?: boolean;
}

export interface PublicProposalResponse {
  proposal: {
    id: string;
    token: string;
    title: string;
    summary: string;
    items: PublicProposalItem[];
    totalCents: number;
    discountCents: number;
    finalCents: number;
    depositCents: number;
    installmentsLabel: string;
    guaranteeText: string;
    status: string;
    validUntil: string | null;
    sentAt: string | null;
    viewedAt: string | null;
    acceptedAt: string | null;
    /** Pagamento do link de assinatura, quando já foi enviado. */
    combinado?: PagamentoCombinado | null;
  };
  clinic: {
    id: string;
    slug: string;
    name: string;
    specialty: string;
    phone: string;
    whatsapp: string;
    address: string;
    city: string;
    state: string;
    palette?: string;
    primaryColor?: string;
  };
  patient: {
    name: string;
  };
  professional: {
    name: string;
    role: string;
    registry?: string;
    avatarUrl?: string;
  } | null;
  pix: PublicPortalPix | null;
  links: {
    whatsappUrl: string;
    assinarPath?: string;
  };
}

export interface PublicProposalActionInput {
  action: "accept" | "question";
  question?: string;
  notes?: string;
}

export interface PublicProposalActionResponse {
  ok: boolean;
  action: "accept" | "question";
  status?: string;
  acceptedAt?: string;
  pix?: PublicPortalPix | null;
  whatsappUrl?: string;
  message?: string;
}

export interface OverviewAppointmentItem {
  id: string;
  clinicId: string;
  patientId: string | null;
  professionalId: string;
  serviceId: string | null;
  kind: string;
  title: string;
  startsAt: string;
  endsAt: string;
  date: string;
  time: string;
  durationMin: number;
  status: string;
  priceCents: number;
  depositCents: number;
  depositStatus: string;
  depositPaidAt: string | null;
  triageCompletedAt: string | null;
  confirmedAt: string | null;
  checkedInAt: string | null;
  patient: {
    id: string;
    name: string;
    phone: string;
    email: string;
    stage: string;
    allergies: string;
  } | null;
  professional: {
    id: string;
    name: string;
    role: string;
    roomName: string;
    avatarUrl: string;
  };
  service: {
    id: string;
    name: string;
    category: string;
    durationMin: number;
    priceCents: number;
    depositCents: number;
  } | null;
  whatsappConfirmUrl?: string;
}

export interface OverviewSeriesPoint {
  date: string;
  label: string;
  total: number;
  completed: number;
  confirmed: number;
  scheduled: number;
  noShow: number;
  revenuePaidCents: number;
  bookedValueCents: number;
  confirmedCents: number;
  depositsPaidCents: number;
  noShowAvoidedCents: number;
  noShowLostCents: number;
}

export interface OverviewImmediateAction {
  id: string;
  kind: "pending_deposit" | "unconfirmed_24h" | "waiting_room" | "stalled_proposal" | "overdue_return" | string;
  priority: "high" | "medium" | "low" | string;
  title: string;
  subtitle: string;
  valueCents: number;
  depositCents: number;
  patientId: string | null;
  patientName: string;
  patientPhone: string;
  appointmentId: string | null;
  proposalId: string | null;
  actionLabel: string;
  whatsappUrl: string;
  linkPath: string;
}

export interface OverviewResponse {
  clinic: ClinicBrief;
  generatedAt: string;
  kpis: {
    guaranteedCashCents: number;
    received30dCents: number;
    futureConfirmedCents: number;
    futureConfirmedCount: number;
    depositsPaid30dCents: number;
    pendingDepositsCents: number;
    moneyAtRiskCents: number;
    moneyAtRiskBreakdown: {
      unconfirmedAppointments: { count: number; cents: number };
      stalledProposals: { count: number; cents: number };
      overdueReturns: { count: number; cents: number };
    };
    noShowAvoidedCents: number;
    protectedAppointmentsCount: number;
    protectedValueCents: number;
    depositProtectionRatePct: number;
    actualNoShowCount: number;
    actualNoShowLossCents: number;
    noShowRatePct: number;
    recoveredTotalCents: number;
  };
  today: {
    date: string;
    total: number;
    confirmed: number;
    waiting: number;
    completed: number;
    scheduled: number;
    noShow: number;
    expectedRevenueCents: number;
    guaranteedCents: number;
    appointments: OverviewAppointmentItem[];
  };
  series14d: OverviewSeriesPoint[];
  funnel: Array<{
    key: string;
    label: string;
    count: number;
    estimatedValueCents: number;
  }>;
  immediateActions: OverviewImmediateAction[];
}

/* ================= CORE FETCH ================= */

type QueryParams = Record<string, string | number | boolean | null | undefined>;

function buildQuery(params?: QueryParams): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}


// ---------------------------------------------------------------- Relatório do mês e contratos

export interface MonthReportSummary {
  scheduled: number;
  completed: number;
  noShow: number;
  cancelled: number;
  open: number;
  producedCents: number;
  receivedCents: number;
  receivablePendingCents: number;
  overdueCents: number;
  expensesCents: number;
  expensesPendingCents: number;
  payoutCents: number;
  /** Taxas de cartão descontadas dos recebimentos do mês. */
  feesCents: number;
  newPatients: number;
  patientsSeen: number;
  noShowRate: number;
  avgTicketCents: number;
  resultCents: number;
}

export interface MonthReport {
  month: string;
  label: string;
  summary: MonthReportSummary;
  previous: { month: string; label: string; summary: MonthReportSummary };
  byProfessional: {
    professionalId: string;
    name: string;
    role: string;
    commissionPct: number;
    /** Algum recebimento usou a comissão própria do serviço. */
    commissionVaries?: boolean;
    scheduled: number;
    completed: number;
    noShow: number;
    cancelled: number;
    noShowRate: number;
    producedCents: number;
    receivedCents: number;
    payoutCents: number;
  }[];
  byService: { serviceId: string | null; name: string; completed: number; producedCents: number; costCents: number; commissionCents: number }[];
  byExpense: { category: string; name: string; cents: number }[];
  byPayer: { contractId: string | null; name: string; completed: number; producedCents: number }[];
  daily: { date: string; completed: number; noShow: number }[];
}

export type ContractKind = "paciente" | "convenio";
export type ContractStatus = "rascunho" | "ativo" | "encerrado" | "cancelado";
export interface ContractItem {
  serviceId: string | null;
  name: string;
  qty: number;
  unitCents: number;
  /** Valor do item na venda, já com o desconto. */
  totalCents?: number;
  /** Prazo do procedimento, do cadastro do serviço. */
  validDays?: number;
}

export interface Contract {
  id: string;
  number: string;
  kind: ContractKind;
  /** No contrato de paciente: "Contrato – nome – data", montado pelo sistema. */
  title: string;
  /** O que foi contratado, em poucas palavras. */
  descricao: string;
  status: ContractStatus;
  patientId: string | null;
  patientName: string;
  proposalId: string | null;
  /** De onde o contrato nasceu; vazio = feito à mão. */
  origem: "" | "venda" | "plano";
  clientType: "" | "convenio" | "empresa";
  clientName: string;
  clientDoc: string;
  clientContact: string;
  clientEmail: string;
  clientPhone: string;
  items: ContractItem[];
  totalCents: number;
  installments: number;
  firstDueDate: string | null;
  method: string;
  monthlyCapCents: number;
  billingDay: number;
  startsOn: string;
  endsOn: string | null;
  terms: string;
  notes: string;
  activatedAt: string | null;
  /** Quando o paciente assinou pelo celular. */
  assinadoEm?: string | null;
  /** Documento assinado, para abrir com a rubrica nas páginas. */
  assinaturaId?: string | null;
  /** Orçamento assinado: a venda só entra quando a gestão aprovar. */
  esperaVenda?: boolean;
  createdAt: string;
  paidCents: number;
  sessions: { total: number; used: number; done: number } | null;
  expired: boolean;
  monthCompleted?: number;
  monthTotalCents?: number;
}

export interface VendaSemContrato {
  saleId?: string;
  patientPlanId?: string;
  nome: string;
  dia: string;
  totalCents: number;
}

export interface ContractProduction {
  month: string;
  label: string;
  appointments: {
    appointmentId: string;
    date: string;
    status: string;
    patientName: string;
    professionalName: string;
    serviceName: string;
    valueCents: number;
    inTable: boolean;
  }[];
  completed: number;
  totalCents: number;
  billableCents: number;
  overCapCents: number;
  charge: { id: string; amountCents: number; status: string } | null;
}

export interface Clausula {
  titulo: string;
  /** Parágrafos separados por linha em branco; {{servicos}} e {{pagamentos}} viram quadros. */
  texto: string;
}
export interface ContratoPadrao {
  clausulas: Clausula[];
  proprio: boolean;
  sistema: Clausula[];
  /** Texto dos contratos de convênio e empresa. */
  convenio: Clausula[];
}

export interface PagamentoCombinado {
  method: string;
  parcelas: number;
  entradaCents: number;
  /** Vazio: conta do dia da assinatura. */
  primeira: string;
}
export interface ContractDetail extends Contract {
  clausulas: Clausula[];
  /** Termos de consentimento dos procedimentos contratados, dos Modelos da clínica. */
  termos: Clausula[];
  /** Serviços para os quais a clínica não tem termo. */
  semTermo: string[];
  patient: { id: string; name: string; cpf: string; phone: string; email: string; birthDate?: string; address?: string } | null;
  /** Pagamento combinado no orçamento que o paciente assinou. */
  combinado?: PagamentoCombinado | null;
  /** Texto que vai junto do orçamento, antes da assinatura: as datas contam a partir dela. */
  previa?: boolean;
  schedule: { id: string; description: string; amountCents: number; dueDate: string; status: string; paidAt: string | null; method: string; parcelas: number }[];
  production: ContractProduction | null;
}

export interface ContractClinic {
  name: string;
  address: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  cnpj?: string;
  razaoSocial?: string;
  assinatura?: string;
  responsavel?: string;
  responsavelRegistro?: string;
}

export interface ContractPayer {
  id: string;
  number: string;
  name: string;
  title: string;
  clientType: string;
  serviceIds: string[];
}

async function request<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    query?: QueryParams;
    includeClinic?: boolean;
    signal?: AbortSignal;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const { method = "GET", body, query, includeClinic = true, signal } = options;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...options.headers,
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (includeClinic && path.startsWith("/api/admin")) {
    const clinicId = getStoredClinicId();
    if (clinicId) {
      headers["X-Clinic-Id"] = clinicId;
    }
    const ver = readVerComo();
    if (ver && ver.clinicId === clinicId) {
      headers["X-Pulso-Ver-Como"] = ver.access;
      if (ver.professionalId) headers["X-Pulso-Ver-Como-Prof"] = ver.professionalId;
    }
  }

  const res = await fetch(`${path}${buildQuery(query)}`, {
    method,
    headers,
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const message =
      (json && typeof json.error === "string" && json.error) ||
      `Falha na requisicao (HTTP ${res.status}).`;
    const code = (json && typeof json.code === "string" && json.code) || `HTTP_${res.status}`;
    const retryAfterSec =
      json && typeof json.retryAfterSec === "number" ? json.retryAfterSec : undefined;
    throw new ApiError(message, res.status, code, json?.details, retryAfterSec);
  }

  return (json as T) ?? ({} as T);
}

async function baixarArquivo(path: string, headers: Record<string, string>): Promise<Blob> {
  const res = await fetch(path, { headers, credentials: "same-origin" });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(j?.error || "Não foi possível abrir o documento.", res.status, j?.code || `HTTP_${res.status}`);
  }
  return res.blob();
}


export interface Planejamento3d {
  id: string;
  title: string;
  marcas: number;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** Mapa de injetáveis mais recente que saiu dele. */
  mapa?: { id: string; status: "planejado" | "aplicado"; appliedAt: string | null } | null;
}

/* ================= WHATSAPP (CONVERSAS + CONEXOES) ================= */

export type WaProviderId = "baileys" | "meta" | "evolution" | "zapi" | "uazapi" | "waha";

export interface WaStatus {
  provider: WaProviderId;
  label: string;
  official: boolean;
  banRisk: boolean;
  status: "disconnected" | "connecting" | "qr" | "connected";
  qrDataUrl: string | null;
  connectedUser: { id: string; name: string } | null;
  lastError: string | null;
  hasSavedSession: boolean;
}

export interface WaProviderField {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  value: string;
  configured: boolean;
}

export interface WaProviderInfo {
  id: WaProviderId;
  label: string;
  official: boolean;
  banRisk: boolean;
  fields: WaProviderField[];
}

export interface WaConfig {
  activeProvider: WaProviderId;
  providers: Record<WaProviderId, WaProviderInfo>;
  webhook?: { url: string; metaUrl: string };
}

export interface WaAgent {
  id: string;
  name: string;
  instructions: string;
  /** null = triagem (conversas sem setor). */
  departmentId: string | null;
  active: boolean;
  /** Modelo deste agente ("" = o do atendimento no WhatsApp). */
  model?: string;
}

export interface WaConversation {
  /** Agente de IA que está com a conversa (entra na distribuição como um atendente). */
  assignedAgentId?: string | null;
  assignedAgentName?: string | null;
  id: string;
  phone: string;
  name: string;
  patientId: string | null;
  patientName: string | null;
  unreadCount: number;
  aiPausedUntil: string | null;
  needsHuman: boolean;
  aiError: string | null;
  status: "open" | "resolved";
  resolvedAt: string | null;
  assignedUserId: string | null;
  assignedName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  departmentColor: string | null;
  /** De quem e a vez: "clinic" = paciente esperando resposta. */
  turn: "clinic" | "patient" | null;
  waitingSince: string | null;
  lastMessageAt: string | null;
  lastPreview: string;
  createdAt: string;
}

export interface FinancePeriodo {
  receitaCents: number;
  despesaCents: number;
  taxasCents: number;
  resultadoCents: number;
  recebimentos: number;
  pacientes: number;
  ticketCents: number;
}
export interface FinancePainel {
  hoje: string;
  mes: string;
  meses: { mes: string; receitaCents: number; despesaCents: number }[];
  mesAteHoje: FinancePeriodo;
  mesmoPeriodoAnterior: FinancePeriodo;
  variacao: { receita: number | null; despesa: number | null; resultado: number | null; pacientes: number | null; ticket: number | null };
  previstoMes: { recebidoCents: number; previstoCents: number };
  aReceber: { cents: number; n: number; atrasadoCents: number; nAtrasado: number };
  aPagar: { cents: number; n: number };
  metodos: { method: string; cents: number }[];
  recentes: { id: string; description: string; amountCents: number; method: string; paidAt: string; patientName: string }[];
}

export interface WaMessage {
  /** Nome do agente de IA que escreveu (quando foi um agente). */
  agentName?: string | null;
  id: string;
  direction: "in" | "out" | "note" | "event";
  author: string;
  body: string;
  status: "received" | "sent" | "failed";
  error: string | null;
  createdAt: string;
  media: { kind: "audio" | "image" | "document"; url: string; mimetype: string; caption: string; fileName: string } | null;
  pix: { amountCents: number; txid: string; payload: string; description: string } | null;
  fromPhone: boolean;
  ai: boolean;
  rule: string | null;
  eventKind: string | null;
}

export interface WaTeamMember {
  accesses?: string[];
  id: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "atendente" | string;
  available: boolean;
  openCount: number;
}

export interface WaDepartment {
  id: string;
  name: string;
  color: string;
  memberIds: string[];
}

export interface WaTeamSettings {
  autoAssign: "off" | "balanced";
  signature: boolean;
  reopenKeepsAttendant: boolean;
  closingMessage: string;
}

export interface WaTeam {
  me: { id: string; role: string | null; available: boolean; departmentIds?: string[] };
  canManage: boolean;
  /** Gestão: vê todas as conversas. Os outros veem só as dos seus setores, as suas e as sem setor. */
  seesAll?: boolean;
  /** Setores cujas conversas esta pessoa vê (os dela e os abertos, sem ninguém fixo). */
  visibleDepartmentIds?: string[];
  members: WaTeamMember[];
  departments: WaDepartment[];
  agents?: WaAgent[];
  settings: WaTeamSettings;
}

export type AiProviderId = "anthropic" | "openai" | "gemini" | "grok" | "deepseek" | "openrouter" | "ollama";

export interface AiProviderConfig {
  provider: AiProviderId | "";
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  configured: boolean;
  providers: { id: AiProviderId; label: string; defaultModel: string; needsKey: boolean }[];
}

export interface AiKeywordRule {
  id: string;
  words: string;
  reply: string;
  enabled: boolean;
}

export interface AiSettings {
  autoReply: boolean;
  debounceSec: number;
  humanPauseHours: number;
  maxRepliesPerDay: number;
  instructions: string;
  welcome: { enabled: boolean; text: string };
  away: { enabled: boolean; start: string; end: string; days: number[]; text: string };
  keywords: AiKeywordRule[];
  modelos: { whatsapp: string; medico: string };
  permissoes: {
    whatsapp: { precos: boolean; linkAgendamento: boolean; proximaConsulta: boolean; encaminharSetor: boolean };
    medico: { ativo: boolean; profissional: boolean; enfermagem: boolean; dadosDaConsulta: boolean };
  };
  custos: { dolar: number; tetoMensalReais: number; precos: Record<string, { in: number; out: number }> };
}

export interface ModeloIa {
  modelo: string;
  in: number;
  out: number;
  fonte: "oficial" | "estimativa" | "clinica" | "sem-preco" | "local";
  sugerido: boolean;
}

export interface GastosIa {
  dolar: number;
  tetoCents: number;
  mesCents: number;
  mesAnteriorCents: number;
  chamadas: number;
  tokens: { entrada: number; saida: number };
  porUso: Array<{ id: string; nome: string; chamadas: number; cents: number }>;
  porModelo: Array<{ modelo: string; provedor: string; chamadas: number; cents: number }>;
  meses: Array<{ mes: string; cents: number }>;
}

export interface PatientListItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  stage: string;
  source: string;
  tags: string[];
  lastVisitAt: string | null;
  createdAt: string;
  appointmentsCount: number;
  nextAppointmentAt: string | null;
  openProposalsCents: number;
  totalPaidCents: number;
  waContactId: string | null;
  waLastMessageAt: string | null;
  whatsappUrl: string;
  cpf?: string | null;
  birthDate?: string;
  neighborhood?: string;
  city?: string;
  hasActivePlan?: boolean;
  hasSigned?: boolean;
  /** Só para quem cuida do dinheiro; para os outros vem zero. */
  openCents?: number;
}

export interface ClienteResumo {
  id: string;
  name: string;
  phone: string;
  email: string;
  cpf: string;
  birthDate: string;
  createdAt: string;
  atendimentos: number;
  prontuario: number;
  planos: number;
}

export interface ImportacaoResultado {
  simulado: boolean;
  novos: number;
  repetidos: number;
  erros: number;
  /** Novos com algum dado que foi para as observações. */
  avisos: number;
  itens: Array<{ linha: number; status: "novo" | "repetido" | "erro"; nome: string; phone?: string; motivo: string }>;
}

/* ================= CLIENTE PULSO API ================= */

export type AppointmentStatus =
  | "scheduled"
  | "confirmed"
  | "waiting"
  | "in_progress"
  | "completed"
  | "no_show"
  | "cancelled"
  | "blocked";

export type AppointmentKind = "consultation" | "return" | "fit_in" | "block";

export interface AppointmentItem {
  id: string;
  clinicId: string;
  patientId: string | null;
  professionalId: string;
  serviceId: string | null;
  roomId?: string | null;
  equipmentId?: string | null;
  visitId?: string | null;
  seriesId?: string | null;
  /** Convênio que paga o atendimento; null = particular. */
  contractId?: string | null;
  kind: AppointmentKind;
  title: string;
  startsAt: string;
  endsAt: string;
  date: string;
  time: string;
  durationMin: number;
  status: AppointmentStatus;
  priceCents: number;
  depositCents: number;
  depositStatus: "none" | "pending" | "paid" | "refunded" | string;
  depositPaidAt: string | null;
  pixTxid: string;
  pixPayload: string;
  confirmToken: string | null;
  triageToken: string | null;
  confirmPath: string | null;
  triagePath: string | null;
  confirmUrl: string | null;
  triageUrl: string | null;
  icsPath: string | null;
  triageCompletedAt: string | null;
  confirmedAt: string | null;
  checkedInAt: string | null;
  chiefComplaint: string;
  channel: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  patient: {
    id: string;
    name: string;
    phone: string;
    email: string;
    stage: string;
    allergies: string;
  } | null;
  professional: {
    id: string;
    name: string;
    role: string;
    roomName: string;
    avatarUrl: string;
  };
  service: {
    id: string;
    name: string;
    category: string;
    durationMin: number;
    priceCents: number;
    depositCents: number;
  } | null;
  whatsappConfirmUrl: string;
}

/** Expediente por dia e por profissional, em minutos desde a meia-noite. */
export type Expediente = Record<string, Record<string, { inicio: number; fim: number; pausas: Array<[number, number]> }>>;
export interface DiaDaAgenda {
  n: number;
  semConfirmar: number;
}

export type CaixaTipo = "entrada" | "despesa" | "sangria" | "reforco";
export interface CaixaItem {
  id: string;
  /** Só o que foi lançado aqui no caixa pode ser desfeito aqui. */
  moveId: string | null;
  /** Pagamento de uma venda: abre os detalhes dela. */
  vendaId?: string | null;
  /** Parte de uma venda em aberto, recebida depois: desfazer volta só esta parte. */
  recebimento?: boolean;
  parcelas?: number;
  kind: CaixaTipo;
  amountCents: number;
  method: string;
  texto: string;
  detalhe: string;
  por: string;
  em: string;
  hora: string;
  dia: string;
}
/** Preços em centavos; `tem` é quanto dá para vender agora. */
export interface CampoDaVenda {
  id?: string;
  name: string;
  type: "texto" | "lista" | "numero" | "data";
  options: string[];
  required: boolean;
  active: boolean;
}
export interface AjustesDaVenda {
  limiteDesconto: number;
  campos: CampoDaVenda[];
}
export interface AtendimentoAReceber {
  id: string;
  name: string;
  dia: string;
  hora: string;
  professionalId: string | null;
  profissional: string;
  preco: number;
  jaPago: number;
}
export interface CaixaCatalogo {
  servicos: Array<{ id: string; name: string; categoria: string; minutos: number; preco: number }>;
  profissionais: Array<{ id: string; name: string }>;
  campos: CampoDaVenda[];
  gestao: boolean;
  limiteDesconto: number;
  /** Só para a gestão: taxa de cada forma por número de parcelas. */
  taxas: Record<string, Record<string, number>>;
  produtos: Array<{ id: string; name: string; codigo: string; preco: number; tem: number }>;
  kits: Array<{ id: string; name: string; preco: number; tem: number; itens: Array<{ produtoId: string; qty: number; nome: string }> }>;
}
export type VendaKind = "produto" | "kit" | "servico" | "atendimento";
export interface PagamentoInput {
  method: string;
  amountCents: number;
  parcelas?: number;
  /** Dia em que o dinheiro entrou, se não foi hoje. */
  pagoEm?: string;
}
export interface VendaResumo {
  id: string;
  em: string;
  dia: string;
  hora: string;
  paciente: string;
  texto: string;
  totalCents: number;
  faltaCents: number;
  recebidoCents: number;
  vence: string | null;
  por: string;
  desfeita: boolean;
}
export interface VendaDetalhe extends VendaResumo {
  brutoCents: number;
  descontoCents: number;
  campos: Array<{ id: string; name: string; type: CampoDaVenda["type"]; value: string }>;
  itens: Array<{ kind: VendaKind; name: string; qty: number; preco: number; lista: number; netCents: number; profissional: string }>;
  pagamentos: Array<{ em: string; method: string; parcelas: number; amountCents: number }>;
  podeDesfazer: boolean;
}
export interface OpcaoOrigem {
  id: string;
  name: string;
  campanha: string;
  rotulo: string;
  pacientes: number;
}
export interface RespostaOrigem {
  optionId: string | null;
  rotulo: string;
  por: string;
}
export interface OrigemLinha {
  nome: string;
  pacientes: number;
  atendidos: number;
  pagoCents: number;
}
export interface VendaInput {
  itens: Array<{ kind: VendaKind; id: string; qty: number; precoCents?: number; descontoCents?: number; professionalId?: string }>;
  campos?: Record<string, string>;
  /** Aceita receber menos que o total: o resto fica a receber do paciente até `vence`. */
  emAberto?: boolean;
  vence?: string;
  discountCents: number;
  /** O que apareceu na tela: se o preço mudou, o servidor recusa. */
  totalCents: number;
  patientId?: string;
  pagamentos: PagamentoInput[];
}
export interface CaixaResumo {
  entradasCents: number;
  /** Só para a gestão. */
  taxasCents?: number;
  nVendas: number;
  ticketCents: number;
  porForma: Record<string, number>;
  sangriaCents: number;
  reforcoCents: number;
  despesaCents: number;
  gavetaCents: number;
  itens: CaixaItem[];
}
export interface CaixaAnterior extends CaixaResumo {
  id: string;
  openingCents: number;
  openedAt: string;
  openedBy: string;
  closedAt: string;
  closedBy: string;
  countedCents: number;
  expectedCents: number;
  note: string;
}
export interface CaixaEstado {
  gestao: boolean;
  emAberto: { n: number; cents: number; vencidas: number };
  caixa: null | (CaixaResumo & {
    id: string;
    openingCents: number;
    openedAt: string;
    openedBy: string;
    deOutroDia: boolean;
  });
  ultimoContadoCents: number | null;
  historico: Array<{ id: string; openedAt: string; openedBy: string; closedAt: string; closedBy: string; incomeCents: number; expectedCents: number; countedCents: number; note: string }>;
  fechamento?: { expectedCents: number; countedCents: number; diferencaCents: number; incomeCents: number };
}
export interface ContaFinanceira {
  id: string;
  name: string;
  kind: "banco" | "digital" | "maquininha" | "dinheiro";
  active: boolean;
  desde: string;
  saldoCents: number;
  aCairCents: number;
}
export interface FormaDaConta {
  method: string;
  accountId: string | null;
  feePct: number;
  days: number;
  /** Só no crédito: taxa por número de parcelas e se o dinheiro cai uma parte por mês. */
  taxas?: Record<string, number>;
  mensal?: boolean;
}
/* ---------- Contas a pagar e a receber ---------- */
export type TipoLancamento = "income" | "expense";
/** Relatório pronto: a coluna diz o tipo do valor e a tela, a planilha e a impressão formatam a partir dele. */
export type TipoValor = "texto" | "numero" | "reais" | "data" | "pct" | "varia";
export type ValorRel = string | number | null;
export interface TabelaRel {
  id: string;
  titulo: string;
  colunas: Array<{ n: string; t: TipoValor }>;
  linhas: Array<{ c: ValorRel[]; paciente?: string; acoes?: string[]; orcamento?: string; nivel?: number; forte?: boolean }>;
  total?: ValorRel[];
  vazio: string;
  nota?: string;
}
export interface Relatorio {
  cartoes: Array<{ id: string; rotulo: string; valor: number; tipo: TipoValor; sub: string }>;
  grafico?: { titulo: string; tipo: TipoValor; deitado?: boolean; itens: Array<{ rotulo: string; valor: number }> };
  tabelas: TabelaRel[];
  nota?: string;
}
export type NumerosPainel = Record<"agendados" | "atendidos" | "faltas" | "cancelados" | "novos" | "vendas" | "vendido" | "ticket" | "recebido" | "taxas" | "despesas" | "resultado", number>;
export interface ItemPainel { chave: string; nome: string; n: number; valor: number }
export interface PainelGestao {
  periodo: { de: string; ate: string };
  periodoAntes: { de: string; ate: string };
  periodoAno: { de: string; ate: string };
  atual: NumerosPainel;
  antes: NumerosPainel;
  ano: NumerosPainel;
  aberto: { receber: number; pagar: number; receberVencido: number; pagarVencido: number };
  dias: Array<{ dia: string; agendados: number; vendido: number; recebido: number; despesas: number }>;
  servicos: ItemPainel[];
  itens: ItemPainel[];
  profissionais: ItemPainel[];
  despesas: ItemPainel[];
  formas: ItemPainel[];
  meses: Array<{ mes: string; rotulo: string; receitas: number; despesas: number }>;
}
export interface HistoricoComercial {
  compras: number;
  totalCents: number;
  recebidoCents: number;
  abertoCents: number;
  ticketCents: number;
  primeira: string | null;
  ultima: string | null;
  itens: Array<{ name: string; qty: number; cents: number }>;
  vendas: Array<{ id: string; dia: string; onde: string; texto: string; totalCents: number; abertoCents: number; situacao: string }>;
}
/** Listas da clínica: categorias de serviço e produto, marcas e etiquetas de paciente. */
export type TipoLista = "categoria" | "marca" | "etiqueta";
export interface ItemLista { id: string; name: string; parentId: string | null; mae: string; cor: string; active: boolean; usos: number }
export interface OrcamentoParaVender {
  id: string;
  title: string;
  patientId: string;
  paciente: string;
  brutoCents: number;
  descontoCents: number;
  totalCents: number;
  jaPagoCents: number;
  itens: Array<{ name: string; qty: number; preco: number }>;
}

export interface CategoriaFinanceira {
  id: string;
  type: TipoLancamento;
  name: string;
  parentId: string | null;
  /** O sistema lança nela sozinho: muda o nome, não sai de uso. */
  fixa: boolean;
  active: boolean;
  uso: number;
}
export interface Lancamento {
  id: string;
  type: TipoLancamento;
  description: string;
  categoria: string;
  categoriaNome: string;
  amountCents: number;
  jurosCents: number;
  abateCents: number;
  taxaCents: number;
  method: string;
  status: "pending" | "paid" | "cancelled";
  situacao: "aberta" | "vencida" | "paga" | "cancelada";
  vence: string;
  pagoEm: string | null;
  pacienteId: string | null;
  paciente: string;
  fornecedorId: string | null;
  fornecedor: string;
  conta: string;
  note: string;
  serie: { tipo: "repetir" | "parcelar"; freq: string; n: number; total: number } | null;
  resto: boolean;
  origem: "manual" | "caixa" | "repasse" | "estoque" | "plano" | "contrato" | "orcamento" | "atendimento";
}
export interface SomaLancamentos { n: number; cents: number }
interface LadoLancamentos { total: SomaLancamentos; abertas: SomaLancamentos; pagas: SomaLancamentos }
interface ResumoLado { vencidas: SomaLancamentos; hoje: SomaLancamentos; semana: SomaLancamentos; abertas: SomaLancamentos }
export interface LancamentosResposta {
  lancamentos: Lancamento[];
  cortado: boolean;
  totais: { receita: LadoLancamentos; despesa: LadoLancamentos };
  resumo: { pagar: ResumoLado; receber: ResumoLado };
  fornecedores: Array<{ id: string; name: string; active: boolean }>;
}
export interface FiltroLancamentos {
  type?: string;
  por?: string;
  de?: string;
  ate?: string;
  situacao?: string;
  categoria?: string;
  fornecedor?: string;
  q?: string;
}

export interface ContasEstado {
  contas: ContaFinanceira[];
  formas: FormaDaConta[];
  semConta: { n: number; cents: number };
}
export interface LinhaExtrato {
  id: string;
  tipo: "lancamento" | "movimento";
  dia: string;
  texto: string;
  detalhe: string;
  method: string | null;
  brutoCents: number;
  taxaCents: number;
  valorCents: number;
  saldoCents: number;
  receita: boolean;
  parcelas?: number;
  /** Qual parte do parcelado caiu neste dia. */
  parte?: number | null;
}
export interface ExtratoConta {
  inicioCents: number;
  fimCents: number;
  linhas: LinhaExtrato[];
}
interface ContaDoRepasse {
  bruto: number;
  taxa: number;
  custo: number;
  repasse: number;
}
export interface RepasseItem extends ContaDoRepasse {
  id: string;
  dia: string;
  texto: string;
  pct: number;
  /** A comissão veio do serviço, não do profissional. */
  varia?: boolean;
}
export interface RepasseProfissional extends ContaDoRepasse {
  id: string;
  name: string;
  role: string;
  pct: number;
  active: boolean;
  itens: RepasseItem[];
  antes: { n: number; cents: number; desde: string | null };
}
export interface RepassePago extends ContaDoRepasse {
  id: string;
  name: string;
  de: string;
  ate: string;
  n: number;
  method: string | null;
  conta: string;
  lancado: boolean;
  por: string;
  em: string;
}
export type RepasseDetalhe = RepassePago & { itens: RepasseItem[] };
export interface RepassesEstado {
  config: { descontaTaxa: boolean; custo: "nao" | "cadastro" | "estoque"; produtoPct: number };
  profissionais: RepasseProfissional[];
  pagos: RepassePago[];
}

export interface FinancePeriodo {
  de: string;
  ate: string;
  receitaCents: number;
  despesaCents: number;
  resultadoCents: number;
  servicos: Array<{ id: string; name: string; cents: number; n: number }>;
  produtos: Array<{ id: string; name: string; cents: number; n: number }>;
}

export interface AppointmentsListResponse {
  expediente?: Expediente;
  recursos?: Recurso[];
  range: { from: string; to: string };
  counts: {
    total: number;
    scheduled: number;
    confirmed: number;
    waiting: number;
    completed: number;
    noShow: number;
    blocked: number;
    pendingDeposit: number;
  };
  appointments: AppointmentItem[];
  professionals: ProfessionalItem[];
  services: ServiceItem[];
}

/** Outros serviços da mesma visita e a posição na repetição. */
export interface GrupoDoHorario {
  visita: { id: string; time: string; durationMin: number; status: string; title: string; professionalName: string }[];
  serie: { posicao: number; total: number; proximas: number } | null;
}

/** Conferência de uma data da repetição. */
export interface DataConferida {
  date: string;
  time: string;
  livre: boolean;
  motivo: string;
  aviso: string;
  sugestao: string | null;
}

export interface AppointmentMutationResponse {
  appointment: AppointmentItem;
  pix?: {
    txid: string;
    payload: string;
    qrDataUrl: string | null;
  } | null;
}

export interface PatientBriefItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  stage: string;
  allergies?: string;
}

export interface MeuPerfil {
  user: { name: string; email: string; avatarUrl: string };
  accesses: string[];
  clinicName?: string;
  memberSince?: string;
  stats?: { hoje: number; mes: number; pacientes: number } | null;
  professional: {
    id: string;
    name: string;
    specialty: string;
    registry: string;
    roomName: string;
    bio: string;
    slotIntervalMin: number;
    avatarUrl?: string;
  } | null;
}

export interface FotoArquivo {
  name: string;
  mime: string;
  dataBase64: string;
}

export interface FotosDaClinica {
  logoUrl: string;
  heroImage: string;
  gallery: Array<{ url: string; alt?: string }>;
  professionals: Array<{ id: string; name: string; role: string; avatarUrl: string }>;
}

export const api = {
  /* ---------- AUTH ---------- */
  empresas: {
    listar: () => request<{ empresas: Empresa[] }>("/api/admin/empresas"),
    criar: (body: { nome: string; cidade: string; uf: string; minha: boolean; responsavel: string; email: string }) =>
      request<{ id: string; convite: ConviteEmpresa | null; empresas: Empresa[] }>("/api/admin/empresas", { method: "POST", body }),
    convidar: (id: string, body: { responsavel: string; email: string }) =>
      request<{ convite: ConviteEmpresa; empresas: Empresa[] }>(`/api/admin/empresas/${encodeURIComponent(id)}/convite`, { method: "POST", body }),
    suspender: (id: string, suspensa: boolean) =>
      request<{ empresas: Empresa[] }>(`/api/admin/empresas/${encodeURIComponent(id)}/suspensao`, { method: "PUT", body: { suspensa } }),
    apagar: (id: string) => request<{ empresas: Empresa[] }>(`/api/admin/empresas/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  convite: {
    ver: (token: string) => request<ConviteInfo>(`/api/auth/convite/${encodeURIComponent(token)}`, { includeClinic: false }),
    aceitar: (token: string, body: { nome: string; senha: string }) =>
      request<{ ok: boolean; entrou: boolean; clinicId: string }>(`/api/auth/convite/${encodeURIComponent(token)}`, { method: "POST", body, includeClinic: false }),
  },
  auth: {
    me: () => request<AuthMeResponse>("/api/auth/me", { includeClinic: false }),
    setup: (data: { name: string; email: string; password: string; setupToken?: string }) =>
      request<AuthMeResponse>("/api/auth/setup", {
        method: "POST",
        body: data,
        includeClinic: false,
      }),
    login: (data: { email: string; password: string; totpCode?: string }) =>
      request<AuthMeResponse>("/api/auth/login", {
        method: "POST",
        body: data,
        includeClinic: false,
      }),
    twoFactor: {
      status: () =>
        request<{ enabled: boolean; verifiedAt: string | null; recoveryCodesRemaining: number }>("/api/auth/2fa/status", {
          includeClinic: false,
        }),
      setup: () =>
        request<{ secret: string; otpauthUrl: string; issuer: string; accountName: string }>("/api/auth/2fa/setup", {
          method: "POST",
          body: {},
          includeClinic: false,
        }),
      enable: (code: string) =>
        request<{ enabled: boolean; verifiedAt: string; recoveryCodes: string[]; recoveryCodesRemaining: number }>("/api/auth/2fa/enable", {
          method: "POST",
          body: { code },
          includeClinic: false,
        }),
      disable: (data: { currentPassword: string; code: string }) =>
        request<{ enabled: boolean }>("/api/auth/2fa/disable", {
          method: "POST",
          body: data,
          includeClinic: false,
        }),
    },
    session: {
      lock: (reason = "manual") =>
        request<{ locked: boolean; lockedAt: string }>("/api/auth/session/lock", {
          method: "POST",
          body: { reason },
          includeClinic: false,
        }),
      unlock: (data: { password: string; totpCode?: string }) =>
        request<{ locked: boolean; unlockedAt: string }>("/api/auth/session/unlock", {
          method: "POST",
          body: data,
          includeClinic: false,
        }),
    },
    /** as: entrar como alguém da equipe demo (recepcao, enfermagem, medico). Sem as: a dona. */
    demoLogin: (as?: "recepcao" | "enfermagem" | "medico" | "clinico" | "cardiologia" | "dentista" | "fisioterapia") =>
      request<AuthMeResponse>("/api/auth/demo-login", {
        method: "POST",
        body: as ? { as } : {},
        includeClinic: false,
      }),
    logout: () =>
      request<{ ok: boolean; authenticated: boolean }>("/api/auth/logout", {
        method: "POST",
        includeClinic: false,
      }),
    logoutAll: () =>
      request<{ ok: boolean; authenticated: boolean }>("/api/auth/logout-all", {
        method: "POST",
        includeClinic: false,
      }),
    aparelhos: () => request<{ sessions: AparelhoConectado[] }>("/api/auth/sessions", { includeClinic: false }),
    encerrarAparelho: (id: string) => request<{ ok: boolean }>(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE", includeClinic: false }),
    changePassword: (data: { currentPassword: string; newPassword: string }) =>
      request<{ ok: boolean }>("/api/auth/password", {
        method: "POST",
        body: data,
        includeClinic: false,
      }),
  },

  whatsapp: {
    status: () => request<WaStatus>("/api/admin/whatsapp/status"),
    simular: (body: { text?: string; reset?: boolean }) =>
      request<{ conversation: WaConversation; passos: { tipo: "entrou" | "setor" | "ia" | "equipe"; texto: string }[] }>("/api/admin/whatsapp/simulador", {
        method: "POST",
        body,
      }),
    getConfig: () => request<WaConfig>("/api/admin/whatsapp/config"),
    saveConfig: (provider: WaProviderId, fields: Record<string, string>) =>
      request<WaConfig>("/api/admin/whatsapp/config", { method: "PUT", body: { provider, fields } }),
    setProvider: (provider: WaProviderId) =>
      request<WaStatus>("/api/admin/whatsapp/provider", { method: "POST", body: { provider } }),
    connect: () => request<WaStatus>("/api/admin/whatsapp/connect", { method: "POST", body: {} }),
    disconnect: (wipe = false) =>
      request<WaStatus>("/api/admin/whatsapp/disconnect", { method: "POST", body: { wipe } }),
    rotateWebhookToken: () =>
      request<{ ok: boolean }>("/api/admin/whatsapp/webhook-token/rotate", { method: "POST", body: {} }),
    listConversations: (q?: string) =>
      request<{ conversations: WaConversation[]; unreadTotal: number }>("/api/admin/whatsapp/conversations", {
        query: q ? { q } : undefined,
      }),
    startConversation: (body: { phone?: string; name?: string; patientId?: string }) =>
      request<{ conversation: WaConversation }>("/api/admin/whatsapp/conversations", { method: "POST", body }),
    listMessages: (id: string) =>
      request<{ messages: WaMessage[]; conversation: WaConversation; viewers: { id: string; name: string }[] }>(
        `/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/messages`,
      ),
    sendMessage: (id: string, text: string) =>
      request<{ message: WaMessage }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/messages`, {
        method: "POST",
        body: { text },
      }),
    sendPix: (id: string, amountCents: number, description: string) =>
      request<{ message: WaMessage }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/pix`, {
        method: "POST",
        body: { amountCents, description },
      }),
    getTeam: () => request<WaTeam>("/api/admin/whatsapp/team"),
    setAvailable: (available: boolean) => request<WaTeam>("/api/admin/whatsapp/team/me", { method: "PUT", body: { available } }),
    saveTeamSettings: (body: Partial<WaTeamSettings>) =>
      request<WaTeamSettings>("/api/admin/whatsapp/team/settings", { method: "PUT", body }),
    addTeamMember: (body: { name: string; email: string; password: string; role: "atendente" | "admin" }) =>
      request<WaTeam>("/api/admin/whatsapp/team/members", { method: "POST", body }),
    removeTeamMember: (userId: string) =>
      request<WaTeam>(`/api/admin/whatsapp/team/members/${encodeURIComponent(userId)}`, { method: "DELETE" }),
    createDepartment: (body: { name: string; color?: string; memberIds: string[] }) =>
      request<WaTeam>("/api/admin/whatsapp/departments", { method: "POST", body }),
    updateDepartment: (id: string, body: { name: string; color?: string; memberIds: string[] }) =>
      request<WaTeam>(`/api/admin/whatsapp/departments/${encodeURIComponent(id)}`, { method: "PUT", body }),
    deleteDepartment: (id: string) =>
      request<WaTeam>(`/api/admin/whatsapp/departments/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Radar de Recuperação: manda pela conversa do Pulso e anota o contato. 502 = ficou na conversa sem sair. */
    recoverySend: (body: {
      patientId: string;
      queueType: string;
      text: string;
      appointmentId?: string | null;
      proposalId?: string | null;
      potentialCents?: number;
      scriptTitle?: string;
    }) =>
      request<{ conversationId: string; message: WaMessage; action: Record<string, unknown> | null }>("/api/admin/whatsapp/recovery-send", {
        method: "POST",
        body,
      }),
    createAgent: (body: Partial<Omit<WaAgent, "id">>) => request<WaTeam>("/api/admin/whatsapp/agents", { method: "POST", body }),
    updateAgent: (id: string, body: Partial<Omit<WaAgent, "id">>) =>
      request<WaTeam>(`/api/admin/whatsapp/agents/${encodeURIComponent(id)}`, { method: "PUT", body }),
    deleteAgent: (id: string) => request<WaTeam>(`/api/admin/whatsapp/agents/${encodeURIComponent(id)}`, { method: "DELETE" }),
    assign: (id: string, body: { userId?: string | null; departmentId?: string | null; agentId?: string; note?: string }) =>
      request<{ conversation: WaConversation; visible?: boolean }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/assign`, {
        method: "POST",
        body,
      }),
    resolve: (id: string, sendClosing: boolean) =>
      request<{ conversation: WaConversation }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/resolve`, {
        method: "POST",
        body: { sendClosing },
      }),
    reopen: (id: string) =>
      request<{ conversation: WaConversation }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/reopen`, {
        method: "POST",
        body: {},
      }),
    addNote: (id: string, text: string) =>
      request<{ message: WaMessage }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/notes`, {
        method: "POST",
        body: { text },
      }),
    getAi: () =>
      request<{ provider: AiProviderConfig; settings: AiSettings; repliesToday: number; agents: WaAgent[]; gastos: GastosIa; modeloPadrao: string; catalogo: ModeloIa[] }>("/api/admin/whatsapp/ai"),
    gastosIa: () => request<GastosIa>("/api/admin/whatsapp/ai/gastos"),
    saveAiProvider: (body: { provider: AiProviderId; apiKey?: string; model?: string; baseUrl?: string }) =>
      request<AiProviderConfig>("/api/admin/whatsapp/ai/provider", { method: "PUT", body }),
    saveAiSettings: (body: Partial<AiSettings>) =>
      request<AiSettings>("/api/admin/whatsapp/ai/settings", { method: "PUT", body }),
    testAi: () => request<{ ok: boolean; sample?: string; error?: string }>("/api/admin/whatsapp/ai/test", { method: "POST", body: {} }),
    aiDraft: (id: string) =>
      request<{ text: string; handoff: boolean }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/ai-draft`, {
        method: "POST",
        body: {},
      }),
    setAiPaused: (id: string, paused: boolean) =>
      request<{ conversation: WaConversation }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/ai`, {
        method: "POST",
        body: { paused },
      }),
    linkPatient: (id: string, patientId: string | null) =>
      request<{ ok: boolean }>(`/api/admin/whatsapp/conversations/${encodeURIComponent(id)}/link-patient`, {
        method: "POST",
        body: { patientId },
      }),
  },

  /* ---------- PUBLICO (LANDING, AGENDAMENTO, PORTAL, TV) ---------- */
  pub: {
    /** Última versão do aplicativo Android publicada no GitHub. */
    aplicativo: () => request<{ versao: number | null; link: string }>("/api/public/aplicativo"),
    listClinics: () =>
      request<{ clinics: ClinicBrief[] }>("/api/public/clinics", { includeClinic: false }),
    getClinic: (slug?: string | null) =>
      request<PublicClinicPayload>(
        slug ? `/api/public/clinic/${encodeURIComponent(slug)}` : "/api/public/clinic",
        { includeClinic: false },
      ),
    getSlots: (slug: string, query: { date?: string; days?: number; serviceId?: string; professionalId?: string; durationMin?: number; token?: string }) =>
      request<PublicSlotsResponse>(`/api/public/clinic/${encodeURIComponent(slug)}/slots`, {
        query,
        includeClinic: false,
      }),
    book: (slug: string, body: PublicBookInput) =>
      request<PublicBookResponse>(`/api/public/clinic/${encodeURIComponent(slug)}/book`, {
        method: "POST",
        body,
        includeClinic: false,
      }),
    getConfirm: (token: string) =>
      request<PublicConfirmResponse>(`/api/public/confirm/${encodeURIComponent(token)}`, {
        includeClinic: false,
      }),
    postConfirm: (token: string, body: PublicConfirmActionInput) =>
      request<PublicConfirmActionResponse>(`/api/public/confirm/${encodeURIComponent(token)}`, {
        method: "POST",
        body,
        includeClinic: false,
      }),
    getTriage: (token: string) =>
      request<PublicTriageResponse>(`/api/public/triage/${encodeURIComponent(token)}`, {
        includeClinic: false,
      }),
    postTriage: (token: string, body: PublicTriageSubmitInput) =>
      request<PublicTriageSubmitResponse>(`/api/public/triage/${encodeURIComponent(token)}`, {
        method: "POST",
        body,
        includeClinic: false,
      }),
    getProposal: (token: string) =>
      request<PublicProposalResponse>(`/api/public/proposal/${encodeURIComponent(token)}`, {
        includeClinic: false,
      }),
    postProposal: (token: string, body: PublicProposalActionInput) =>
      request<PublicProposalActionResponse>(`/api/public/proposal/${encodeURIComponent(token)}`, {
        method: "POST",
        body,
        includeClinic: false,
      }),
    icsUrl: (token: string) => `/api/public/appointment/${encodeURIComponent(token)}/ics`,
  },

  /* ---------- ADMIN CORE (CONTEXTO, RAIO-X, AGENDA, CRM, PRONTUARIO) ---------- */
  dia: {
    list: (query?: { date?: string; mine?: "1" }) => request<DiaResponse>("/api/admin/dia", { query }),
    add: (body: { patientId?: string; name?: string; phone?: string; professionalId: string; serviceId?: string; queixa?: string }) =>
      request<{ item: DiaItem }>("/api/admin/dia", { method: "POST", body }),
    naoAguardou: (id: string) => request<{ item: DiaItem }>(`/api/admin/dia/${encodeURIComponent(id)}/nao-aguardou`, { method: "POST", body: {} }),
    iaMedico: () => request<{ podeUsar: boolean; configurada: boolean; dadosDaConsulta: boolean; modelo: string }>("/api/admin/dia/ia-medico"),
    perguntarIa: (id: string, body: { messages: Array<{ role: "user" | "assistant"; content: string }>; incluirConsulta: boolean; soap?: Record<string, string> }) =>
      request<{ text: string; enviouDados: boolean }>(`/api/admin/dia/${encodeURIComponent(id)}/ia`, { method: "POST", body }),
    iniciar: (id: string) => request<{ item: DiaItem }>(`/api/admin/dia/${encodeURIComponent(id)}/iniciar`, { method: "POST", body: {} }),
    finalizar: (id: string, body: { tipo: "liberar" | "retorno" | "encaminhar"; retornoDias?: number; encaminhamento?: string; recado?: string; cobrar?: boolean }) =>
      request<{ item: DiaItem }>(`/api/admin/dia/${encodeURIComponent(id)}/finalizar`, { method: "POST", body }),
    pagamento: (id: string, body: { method: string; amountCents?: number; transactionId?: string }) =>
      request<{ ok: boolean }>(`/api/admin/dia/${encodeURIComponent(id)}/pagamento`, { method: "POST", body }),
    /** Pix da consulta gerado pela recepção: QR + copia e cola, fica pendente até confirmar. */
    pix: (id: string, amountCents: number) =>
      request<{ transactionId: string; pix: { payload: string; qrDataUrl: string; amountCents: number } }>(`/api/admin/dia/${encodeURIComponent(id)}/pix`, { method: "POST", body: { amountCents } }),
    caixaHoje: () => request<CaixaHoje>("/api/admin/caixa/hoje"),
    tarefas: () => request<{ tasks: TarefaRecepcao[] }>("/api/admin/tarefas"),
    concluirTarefa: (id: string) => request<{ ok: boolean }>(`/api/admin/tarefas/${encodeURIComponent(id)}/concluir`, { method: "POST", body: {} }),
    exames: (query?: { patientId?: string; status?: string; open?: "1" }) => request<{ exams: Exame[] }>("/api/admin/exames", { query }),
    pedirExames: (body: { patientId: string; names: string[]; appointmentId?: string }) =>
      request<{ exams: Exame[] }>("/api/admin/exames", { method: "POST", body }),
    exameChegou: (id: string, file?: { name: string; mime: string; dataBase64: string }) =>
      request<{ exam: Exame }>(`/api/admin/exames/${encodeURIComponent(id)}/chegou`, { method: "POST", body: file ? { file } : {} }),
    exameArquivoUrl: (id: string) => `/api/admin/exames/${encodeURIComponent(id)}/arquivo`,
    anexos: (patientId: string) => request<{ anexos: Anexo[] }>(`/api/admin/anexos?patientId=${encodeURIComponent(patientId)}`),
    anexar: (body: { patientId: string; appointmentId?: string | null; title?: string; file: { name: string; mime: string; dataBase64: string } }) =>
      request<{ anexo: Anexo }>("/api/admin/anexos", { method: "POST", body }),
    anexoUrl: (id: string) => `/api/admin/anexos/${encodeURIComponent(id)}/arquivo`,
    enviarAnexo: (id: string) => request<ArquivoEnviado>(`/api/admin/anexos/${encodeURIComponent(id)}/whatsapp`, { method: "POST", body: {} }),
    apagarAnexo: (id: string) => request<{ ok: boolean }>(`/api/admin/anexos/${encodeURIComponent(id)}`, { method: "DELETE" }),
    avaliarExame: (id: string, body: { resultNote: string; recado: string; acao: "entregar" | "agendar_retorno"; resultValue?: string; unit?: string; refRange?: string; isCritical?: boolean }) =>
      request<{ exam: Exame }>(`/api/admin/exames/${encodeURIComponent(id)}/avaliar`, { method: "POST", body }),
    acknowledgeExame: (id: string, note = "") =>
      request<{ exam: Exame }>(`/api/admin/exames/${encodeURIComponent(id)}/acknowledge`, { method: "POST", body: { note } }),
    exameEntregue: (id: string) => request<{ exam: Exame }>(`/api/admin/exames/${encodeURIComponent(id)}/entregue`, { method: "POST", body: {} }),
    acessos: () =>
      request<{
        professionalScope?: "clinic" | "own";
        clinicalIdleTimeoutMin?: number;
        require2faClinical?: boolean;
        members: MemberAccess[];
        professionals: (ProfissionalDados & { linkedUserId?: string | null })[];
      }>("/api/admin/acessos"),
    cbos: () => request<{ grupos: CboGrupo[] }>("/api/admin/cbos"),
    salvarDadosProfissional: (id: string, body: Partial<DadosProfissionalInput>) =>
      request<{ professional: ProfissionalDados }>(`/api/admin/profissionais/${encodeURIComponent(id)}/dados`, { method: "PUT", body }),
    salvarAcessos: (userId: string, body: { accesses: string[]; professionalId?: string | null } & Partial<DadosProfissionalInput>) =>
      request<{ ok: boolean; professionalCreated?: boolean }>(`/api/admin/acessos/${encodeURIComponent(userId)}`, { method: "PUT", body }),
    /** professionalId "new" ou vazio com a equipe Consultório: o cadastro da agenda nasce junto. */
    criarFuncionario: (body: {
      name: string;
      email: string;
      password: string;
      accesses: string[];
      professionalId?: string | null;
      professionalRole?: string;
      registry?: string;
      cboCode?: string;
    } & Partial<DadosProfissionalInput>) => request<{ ok: boolean; id: string; professionalCreated?: boolean }>("/api/admin/acessos", { method: "POST", body }),
    trocarSenha: (userId: string, password: string) =>
      request<{ ok: boolean }>(`/api/admin/acessos/${encodeURIComponent(userId)}/senha`, { method: "PUT", body: { password } }),
    apagarFuncionario: (userId: string) =>
      request<{ ok: boolean; deactivated: boolean }>(`/api/admin/acessos/${encodeURIComponent(userId)}`, { method: "DELETE" }),
  },

  admin: {
    getContext: (clinicId?: string) =>
      request<AdminContextResponse>("/api/admin/context", {
        query: clinicId ? { clinicId } : undefined,
      }),
    getOverview: (days?: number) =>
      request<OverviewResponse>("/api/admin/overview", {
        query: days ? { days } : undefined,
      }),

    /* Agenda */
    listAppointments: (query?: {
      date?: string;
      from?: string;
      to?: string;
      professionalId?: string;
      status?: string;
      kind?: string;
      search?: string;
    }) => request<AppointmentsListResponse>("/api/admin/appointments", { query }),
    agendaDias: (query: { from: string; to: string; professionalId?: string }) => request<{ dias: Record<string, DiaDaAgenda> }>("/api/admin/appointments/dias", { query }),
    horariosLivres: (query: { date: string; professionalId: string; durationMin: number; roomId?: string; equipmentId?: string }) => request<{ horarios: string[] }>("/api/admin/appointments/livres", { query }),
    getAppointment: (id: string) =>
      request<{ appointment: AppointmentItem }>(
        `/api/admin/appointments/${encodeURIComponent(id)}`,
      ),
    createAppointment: (body: Record<string, unknown>) =>
      request<AppointmentMutationResponse>("/api/admin/appointments", { method: "POST", body }),
    criarSerie: (body: Record<string, unknown>) =>
      request<AppointmentMutationResponse & { criados: number; datas: number }>("/api/admin/appointments/serie", { method: "POST", body }),
    conferirSerie: (body: Record<string, unknown>) =>
      request<{ datas: DataConferida[] }>("/api/admin/appointments/serie", { method: "POST", body: { ...body, simular: true } }),
    grupoDoHorario: (id: string) => request<GrupoDoHorario>(`/api/admin/appointments/${encodeURIComponent(id)}/grupo`),
    cancelarGrupo: (id: string, alcance: "visita" | "proximos") =>
      request<{ cancelados: number }>(`/api/admin/appointments/${encodeURIComponent(id)}/cancelar`, { method: "POST", body: { alcance } }),
    updateAppointment: (id: string, body: Record<string, unknown>) =>
      request<AppointmentMutationResponse>(
        `/api/admin/appointments/${encodeURIComponent(id)}`,
        { method: "PATCH", body },
      ),
    deleteAppointment: (id: string) =>
      request<{ ok: boolean }>(`/api/admin/appointments/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    setAppointmentStatus: (id: string, status: string, reason?: string) =>
      request<AppointmentMutationResponse>(
        `/api/admin/appointments/${encodeURIComponent(id)}/status`,
        { method: "POST", body: { status, reason } },
      ),
    checkinAppointment: (id: string) =>
      request<AppointmentMutationResponse>(
        `/api/admin/appointments/${encodeURIComponent(id)}/checkin`,
        { method: "POST" },
      ),
    confirmDeposit: (id: string, body?: { paymentMethod?: string; notes?: string; amountCents?: number }) =>
      request<AppointmentMutationResponse>(
        `/api/admin/appointments/${encodeURIComponent(id)}/confirm-deposit`,
        { method: "POST", body: body || {} },
      ),

    /* CRM Pacientes & Prontuario */
    listPatients: (query?: { q?: string; stage?: string; limit?: number }) =>
      request<Record<string, unknown>>("/api/admin/patients", { query }),
    createPatient: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/patients", { method: "POST", body }),
    getPatient: (id: string) =>
      request<Record<string, unknown>>(`/api/admin/patients/${encodeURIComponent(id)}`),
    updatePatient: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/patients/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body,
      }),
    /** Remove a pedido do paciente: arquiva se tem prontuário (guardado 20 anos), apaga se nunca foi atendido. */
    deletePatient: (id: string) =>
      request<{ ok: boolean; archived: boolean; message: string }>(`/api/admin/patients/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    /** Tudo o que a clínica guarda do paciente (LGPD art. 18), para entregar a ele. */
    exportPatient: (id: string) =>
      request<Record<string, unknown>>(`/api/admin/patients/${encodeURIComponent(id)}/export`),
    movePatientStage: (id: string, stage: string, reason?: string) =>
      request<Record<string, unknown>>(`/api/admin/patients/${encodeURIComponent(id)}/stage`, {
        method: "POST",
        body: { stage, reason },
      }),
    addAllergy: (
      patientId: string,
      body: {
        substance: string;
        reaction?: string;
        severity?: "leve" | "moderada" | "grave";
        source?: string;
      },
    ) =>
      request<{ allergy: StructuredAllergy; allergiesSummary: string }>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/allergies`,
        { method: "POST", body },
      ),
    updateAllergy: (
      patientId: string,
      allergyId: string,
      body: {
        status?: "ativo" | "inativo" | "descartado";
        severity?: "leve" | "moderada" | "grave";
        reaction?: string;
        verify?: boolean;
      },
    ) =>
      request<{ ok: boolean; allergiesSummary: string }>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/allergies/${encodeURIComponent(allergyId)}`,
        { method: "PATCH", body },
      ),
    addMedication: (
      patientId: string,
      body: {
        name: string;
        dosage?: string;
        frequency?: string;
        route?: string;
        source?: string;
      },
    ) =>
      request<{ medication: StructuredMedication; medicationsSummary: string }>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/medications`,
        { method: "POST", body },
      ),
    updateMedication: (
      patientId: string,
      medId: string,
      body: {
        status?: "ativo" | "suspenso" | "concluido";
        dosage?: string;
        frequency?: string;
        route?: string;
        verify?: boolean;
      },
    ) =>
      request<{ ok: boolean; medicationsSummary: string }>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/medications/${encodeURIComponent(medId)}`,
        { method: "PATCH", body },
      ),
    meuPerfil: () => request<MeuPerfil>("/api/admin/me/perfil"),
    minhaFoto: (file: FotoArquivo) => request<{ avatarUrl: string }>("/api/admin/midia/minha-foto", { method: "POST", body: { file } }),
    fotos: () => request<FotosDaClinica>("/api/admin/midia"),
    enviarFoto: (body: { alvo: "logo" | "capa" | "galeria" | "profissional" | "site"; professionalId?: string; legenda?: string; file: FotoArquivo }) =>
      request<FotosDaClinica & { url: string }>("/api/admin/midia", { method: "POST", body }),
    tirarFoto: (body: { alvo: "logo" | "galeria"; url?: string }) => request<FotosDaClinica>("/api/admin/midia", { method: "DELETE", body }),
    salvarMeuPerfil: (body: { name?: string; professional?: Partial<Omit<NonNullable<MeuPerfil["professional"]>, "id">> }) =>
      request<MeuPerfil>("/api/admin/me/perfil", { method: "PUT", body }),
    searchDcb: (q: string, limit = 12) =>
      request<{
        items: Array<{
          dcbCode: string;
          dcbName: string;
          synonyms: string[];
          defaultConcentration: string;
          defaultForm: string;
          defaultRoute: string;
          prescriptionType: "simples" | "antimicrobiano" | "controle_especial_c1" | "notificacao_b" | "notificacao_a";
          anvisaList: string;
        }>;
        notice: string;
      }>(`/api/admin/dcb/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(String(limit))}`),
    addClinicalNote: (patientId: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/patients/${encodeURIComponent(patientId)}/notes`, {
        method: "POST",
        body,
      }),
    updateClinicalNote: (patientId: string, noteId: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`,
        { method: "PATCH", body },
      ),
    deleteClinicalNote: (patientId: string, noteId: string) =>
      request<{ ok: boolean }>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`,
        { method: "DELETE" },
      ),
    sealDocument: (
      patientId: string,
      noteId: string,
      kind: "receita" | "atestado" | "guia" | "relatorio",
      signWithCertificate = true,
    ) =>
      request<{
        document: {
          id: string;
          verifyCode: string;
          sha256: string;
          signerName: string;
          signerRegistry: string;
          icpStatus: string;
          cryptoSigned?: boolean;
          cryptoVerified?: boolean;
          signatureScope?: string;
          pdfSignature?: string;
          signatureAlg?: string;
          signedAt?: string | null;
          certificate?: {
            subject: string;
            issuer: string;
            serialNumber: string;
            fingerprint256: string;
            isIcpBrasil: boolean;
          } | null;
          notice?: string;
          verifyPath: string;
          issuedAt: string;
        };
      }>(`/api/admin/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}/documents`, {
        method: "POST",
        body: { kind, signWithCertificate },
      }),
    listNoteDocuments: (patientId: string, noteId: string) =>
      request<{
        documents: Array<{
          id: string;
          kind: string;
          verifyCode: string;
          sha256: string;
          signerName: string;
          signerRegistry: string;
          icpStatus: string;
          cryptoSigned: boolean;
          cryptoVerified: boolean;
          signatureScope: string;
          pdfSignature: string;
          signatureAlg: string;
          signedAt: string | null;
          certificate: {
            subject: string;
            issuer: string;
            serialNumber: string;
            fingerprint256: string;
            isIcpBrasil: boolean;
          } | null;
          notice: string;
          verifyPath: string;
          issuedAt: string;
        }>;
      }>(`/api/admin/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}/documents`),
    certificates: {
      mine: () =>
        request<{
          active: {
            id: string;
            label: string;
            provider: string;
            subject: string;
            commonName: string;
            issuer: string;
            issuerCn: string;
            serialNumber: string;
            fingerprint256: string;
            validFrom: string;
            validTo: string;
            expired: boolean;
            isIcpBrasil: boolean;
            signatureAlg: string;
            active: boolean;
            createdAt: string;
            revokedAt: string | null;
          } | null;
          certificates: Array<{
            id: string;
            label: string;
            provider: string;
            subject: string;
            commonName: string;
            issuer: string;
            issuerCn: string;
            serialNumber: string;
            fingerprint256: string;
            validFrom: string;
            validTo: string;
            expired: boolean;
            isIcpBrasil: boolean;
            signatureAlg: string;
            active: boolean;
            createdAt: string;
            revokedAt: string | null;
          }>;
          providers: Array<{ id: string; name: string; mode: string; available: boolean; description: string }>;
        }>("/api/admin/certificates/mine"),
      install: (data: { certPem: string; keyPem: string; passphrase?: string; label?: string }) =>
        request<{
          certificate: {
            id: string;
            label: string;
            commonName: string;
            issuerCn: string;
            serialNumber: string;
            fingerprint256: string;
            validTo: string;
            isIcpBrasil: boolean;
            signatureAlg: string;
            active: boolean;
          };
        }>("/api/admin/certificates/mine", {
          method: "POST",
          body: data,
        }),
      revoke: (certId: string) =>
        request<{ ok: boolean; id: string; revokedAt: string }>(
          `/api/admin/certificates/mine/${encodeURIComponent(certId)}`,
          { method: "DELETE" },
        ),
    },
    breakGlass: (patientId: string, reason: string, durationHours = 4) =>
      request<{
        breakGlass: { id: string; patientId: string; reason: string; createdAt: string; expiresAt: string; durationHours: number };
      }>(`/api/admin/patients/${encodeURIComponent(patientId)}/break-glass`, {
        method: "POST",
        body: { reason, durationHours },
      }),
    setClinicVisibility: (professionalScope: "clinic" | "own") =>
      request<{ professionalScope: "clinic" | "own" }>("/api/admin/clinic/visibility", {
        method: "PATCH",
        body: { professionalScope },
      }),
    setClinicSecurityPolicy: (body: { clinicalIdleTimeoutMin?: number; require2faClinical?: boolean }) =>
      request<{ clinicalIdleTimeoutMin: number; require2faClinical: boolean }>("/api/admin/clinic/security-policy", {
        method: "PATCH",
        body,
      }),
    auditLogs: (query?: { limit?: number; offset?: number; action?: string; onlyBreakGlass?: string; patientId?: string; userId?: string }) =>
      request<{
        items: Array<{
          id: string;
          seq: number | null;
          prevHash: string;
          entryHash: string;
          userId: string | null;
          userName: string | null;
          userEmail: string | null;
          action: string;
          method: string;
          path: string;
          status: number;
          ip: string;
          meta: Record<string, unknown>;
          createdAt: string;
        }>;
        total: number;
        limit: number;
        offset: number;
        activeBreakGlass: Array<{
          id: string;
          userId: string;
          userName: string | null;
          userEmail: string | null;
          professionalId: string | null;
          patientId: string;
          patientName: string | null;
          reason: string;
          createdAt: string;
          expiresAt: string;
        }>;
        chainHead: { seq: number; entryHash: string };
      }>("/api/admin/audit-logs", { query }),
    verifyAuditChain: () =>
      request<{
        valid: boolean;
        totalEntries: number;
        clinicEntries: number;
        headSeq: number;
        headHash: string;
        genesisHash: string;
        immutableTriggersActive: boolean;
        brokenAt: { seq: number | null; id: string; expectedSeq: number; reason: string } | null;
        verifiedAt: string;
      }>("/api/admin/audit-logs/verify"),
    listPatientConsents: (patientId: string) =>
      request<{
        items: Array<{
          id: string;
          patientId: string;
          category: string;
          status: "granted" | "revoked" | "declined";
          termVersion: string;
          legalBasis: string;
          scopeDetail: string;
          guardianName: string;
          guardianDocument: string;
          evidenceChannel: string;
          recordedBy: string;
          recordedAt: string;
          revocationReason: string;
          signatureId: string;
        }>;
        latestByCategory: Record<string, {
          id: string;
          patientId: string;
          category: string;
          status: "granted" | "revoked" | "declined";
          termVersion: string;
          legalBasis: string;
          scopeDetail: string;
          guardianName: string;
          guardianDocument: string;
          evidenceChannel: string;
          recordedBy: string;
          recordedAt: string;
          revocationReason: string;
          signatureId: string;
        }>;
      }>(`/api/admin/patients/${encodeURIComponent(patientId)}/consents`),
    recordPatientConsent: (
      patientId: string,
      body: {
        category: string;
        status: "granted" | "revoked" | "declined";
        legalBasis?: string;
        termVersion?: string;
        scopeDetail?: string;
        guardianName?: string;
        guardianDocument?: string;
        evidenceChannel?: string;
        revocationReason?: string;
      },
    ) =>
      request<{
        consent: {
          id: string;
          patientId: string;
          category: string;
          status: "granted" | "revoked" | "declined";
          termVersion: string;
          legalBasis: string;
          scopeDetail: string;
          guardianName: string;
          guardianDocument: string;
          evidenceChannel: string;
          recordedBy: string;
          recordedAt: string;
          revocationReason: string;
        };
      }>(`/api/admin/patients/${encodeURIComponent(patientId)}/consents`, {
        method: "POST",
        body,
      }),
    addNoteAmendment: (
      patientId: string,
      noteId: string,
      body: { reason: string; content: string },
    ) =>
      request<Record<string, unknown>>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}/amendments`,
        { method: "POST", body },
      ),
    listProposals: (query?: { status?: string; patientId?: string }) =>
      request<Record<string, unknown>>("/api/admin/proposals", { query }),
    createProposal: (patientId: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(
        `/api/admin/patients/${encodeURIComponent(patientId)}/proposals`,
        { method: "POST", body },
      ),
    updateProposal: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/proposals/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body,
      }),
  },

  /* ---------- GROWTH (RADAR, FINANCEIRO, ESTUDIO, AGENCIA, API KEYS, WEBHOOKS) ---------- */
  gestao: {
    monthReport: (month?: string) => request<MonthReport>("/api/admin/reports/month", { query: { month } }),
    listContracts: (kind?: ContractKind) => request<{ contracts: Contract[] }>("/api/admin/contracts", { query: { kind } }),
    contratosDoPaciente: (patientId: string) => request<{ contracts: Contract[]; semContrato: VendaSemContrato[] }>("/api/admin/contracts", { query: { patientId } }),
    contratosPendentes: () => request<{ contracts: Contract[] }>("/api/admin/contracts/pendentes"),
    contratoPadrao: () => request<ContratoPadrao>("/api/admin/contracts/padrao"),
    salvarContratoPadrao: (clausulas: Clausula[] | null) => request<ContratoPadrao>("/api/admin/contracts/padrao", { method: "PUT", body: { clausulas } }),
    contratoDaVenda: (body: { saleId?: string; patientPlanId?: string }) => request<{ contract: ContractDetail }>("/api/admin/contracts/da-venda", { method: "POST", body }),
    getContract: (id: string, month?: string) =>
      request<{ contract: ContractDetail; clinic: ContractClinic | null }>(`/api/admin/contracts/${encodeURIComponent(id)}`, { query: { month } }),
    createContract: (body: Record<string, unknown>) => request<{ contract: ContractDetail }>("/api/admin/contracts", { method: "POST", body }),
    updateContract: (id: string, body: Record<string, unknown>) =>
      request<{ contract: ContractDetail }>(`/api/admin/contracts/${encodeURIComponent(id)}`, { method: "PUT", body }),
    setContractStatus: (id: string, status: ContractStatus) =>
      request<{ contract: ContractDetail; installmentsCreated: number; installmentsCancelled: number }>(
        `/api/admin/contracts/${encodeURIComponent(id)}/status`,
        { method: "POST", body: { status } },
      ),
    parcelaPix: (contractId: string, txId: string) =>
      request<{ payload: string; qrDataUrl: string; amountCents: number; whatsappUrl: string; message: string }>(
        `/api/admin/contracts/${encodeURIComponent(contractId)}/parcelas/${encodeURIComponent(txId)}/pix`,
        { method: "POST" },
      ),
    parcelaRecebida: (contractId: string, txId: string, method: string) =>
      request<{ contract: ContractDetail }>(`/api/admin/contracts/${encodeURIComponent(contractId)}/parcelas/${encodeURIComponent(txId)}/recebido`, {
        method: "POST",
        body: { method },
      }),
    deleteContract: (id: string) => request<{ ok: boolean }>(`/api/admin/contracts/${encodeURIComponent(id)}`, { method: "DELETE" }),
    billContract: (id: string, month: string) =>
      request<{ contract: ContractDetail; amountCents: number; dueDate: string }>(`/api/admin/contracts/${encodeURIComponent(id)}/bill`, {
        method: "POST",
        body: { month },
      }),
    payers: () => request<{ payers: ContractPayer[] }>("/api/admin/contracts/payers"),
    setPayer: (appointmentId: string, contractId: string | null, susAutorizacao?: string) =>
      request<{ appointmentId: string; contractId: string | null; payerName: string; susAutorizacao: string }>(
        `/api/admin/appointments/${encodeURIComponent(appointmentId)}/payer`,
        { method: "PUT", body: susAutorizacao === undefined ? { contractId } : { contractId, susAutorizacao } },
      ),
  },
  growth: {
    getRecovery: () => request<Record<string, unknown>>("/api/admin/recovery"),
    logRecoveryAction: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/recovery/actions", { method: "POST", body }),
    updateRecoveryAction: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/recovery/actions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body,
      }),

    financePeriodo: (query: { de: string; ate: string }) => request<FinancePeriodo>("/api/admin/finance/periodo", { query }),
    financePainel: () => request<FinancePainel>("/api/admin/finance/painel"),
    getFinanceSummary: (query?: { from?: string; to?: string }) =>
      request<Record<string, unknown>>("/api/admin/finance/summary", { query }),
    listTransactions: (query?: { kind?: string; status?: string; from?: string; to?: string; limit?: number }) =>
      request<Record<string, unknown>>("/api/admin/finance/transactions", { query }),
    createTransaction: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/finance/transactions", { method: "POST", body }),
    createPixCharge: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/finance/pix-charge", { method: "POST", body }),
    payTransaction: (id: string, body?: Record<string, unknown>) =>
      request<Record<string, unknown>>(
        `/api/admin/finance/transactions/${encodeURIComponent(id)}/pay`,
        { method: "POST", body: body || {} },
      ),
    updateTransaction: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/finance/transactions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body,
      }),
    deleteTransaction: (id: string) =>
      request<{ ok: boolean }>(`/api/admin/finance/transactions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),

    primeiroAcesso: () => request<PrimeiroAcesso>("/api/admin/primeiro-acesso"),
    primeiroAcessoEuAtendo: (body: { funcao: string; registro: string; cboCode: string }) =>
      request<{ ok: boolean; professionalId: string }>("/api/admin/primeiro-acesso/eu-atendo", { method: "POST", body }),
    primeiroAcessoConcluir: () => request<{ ok: boolean }>("/api/admin/primeiro-acesso/concluir", { method: "POST", body: {} }),
    site: () => request<{ site: Site; versao: string }>("/api/admin/site"),
    salvarSite: (body: { site: Site; versao: string }) => request<{ site: Site; versao: string }>("/api/admin/site", { method: "PUT", body }),
    getStudio: () => request<Record<string, unknown>>("/api/admin/studio"),
    updateStudioClinic: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/studio/clinic", { method: "PUT", body }),
    updateStudioHours: (hours: unknown[]) =>
      request<Record<string, unknown>>("/api/admin/studio/hours", { method: "PUT", body: { hours } }),
    updateStudioTestimonials: (testimonials: unknown[]) =>
      request<Record<string, unknown>>("/api/admin/studio/testimonials", {
        method: "PUT",
        body: { testimonials },
      }),
    updateStudioFaqs: (faqs: unknown[]) =>
      request<Record<string, unknown>>("/api/admin/studio/faqs", { method: "PUT", body: { faqs } }),
    listServices: () => request<Record<string, unknown>>("/api/admin/studio/services"),
    /** Serviços ativos para o prontuário (consultório e recepção leem). */
    clinicServices: () =>
      request<{ services: { id: string; name: string; category: string; durationMin: number }[] }>(
        "/api/admin/clinic-services",
      ),
    createService: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/studio/services", { method: "POST", body }),
    servicosEmMassa: (body: { ids: string[]; acao: "preco" | "parcelas" | "categoria" | "link" | "ativo"; valor: string | number | boolean }) =>
      request<{ alterados: number }>("/api/admin/studio/services/massa", { method: "POST", body }),
    updateService: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/studio/services/${encodeURIComponent(id)}`, {
        method: "PUT",
        body,
      }),
    deleteService: (id: string) =>
      request<Record<string, unknown>>(`/api/admin/studio/services/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    createProfessional: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/studio/professionals", { method: "POST", body }),
    updateProfessional: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/studio/professionals/${encodeURIComponent(id)}`, {
        method: "PUT",
        body,
      }),
    deleteProfessional: (id: string) =>
      request<Record<string, unknown>>(`/api/admin/studio/professionals/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),

    listAgencyClinics: () => request<Record<string, unknown>>("/api/admin/agency/clinics"),
    createAgencyClinic: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/agency/clinics", { method: "POST", body }),
    deleteAgencyClinic: (id: string) =>
      request<{ ok: boolean }>(`/api/admin/agency/clinics/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),

    listApiKeys: () => request<Record<string, unknown>>("/api/admin/api-keys"),
    createApiKey: (body: { name: string; scopes?: string[] }) =>
      request<Record<string, unknown>>("/api/admin/api-keys", { method: "POST", body }),
    updateApiKey: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/api-keys/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body,
      }),
    deleteApiKey: (id: string) =>
      request<{ ok: boolean }>(`/api/admin/api-keys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),

    listWebhooks: () => request<Record<string, unknown>>("/api/admin/webhooks"),
    createWebhook: (body: Record<string, unknown>) =>
      request<Record<string, unknown>>("/api/admin/webhooks", { method: "POST", body }),
    updateWebhook: (id: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/admin/webhooks/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body,
      }),
    deleteWebhook: (id: string) =>
      request<{ ok: boolean }>(`/api/admin/webhooks/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    testWebhook: (id: string) =>
      request<Record<string, unknown>>(`/api/admin/webhooks/${encodeURIComponent(id)}/test`, {
        method: "POST",
      }),
    listWebhookLogs: (id?: string) =>
      request<Record<string, unknown>>(
        id ? `/api/admin/webhooks/${encodeURIComponent(id)}/logs` : "/api/admin/webhooks/logs",
      ),
  },

  /* ---------- DOCUMENTOS PARA ASSINAR ---------- */
  assinaturas: {
    termos: () => request<{ termos: TermoModelo[] }>("/api/admin/assinaturas/termos"),
    listar: (patientId: string) => request<{ assinaturas: Assinatura[] }>("/api/admin/assinaturas", { query: { patientId } }),
    criar: (body: { patientId: string; title?: string; days: number; templateId?: string; termos?: Array<{ category: string; detalhe?: string }>; text?: string; assinadoPelaClinica?: boolean; contractId?: string; proposalId?: string; pagamento?: PagamentoCombinado; file?: { name: string; dataBase64: string } }) =>
      request<AssinaturaEnvio>("/api/admin/assinaturas", { method: "POST", body }),
    /** O contrato que vai nascer se o paciente assinar este orçamento. Nada fica gravado. */
    previaDoOrcamento: (id: string, body: PagamentoCombinado) =>
      request<{ contract: ContractDetail; clinic: ContractClinic }>(`/api/admin/assinaturas/orcamento/${encodeURIComponent(id)}/previa`, { method: "POST", body }),
    reenviar: (id: string) => request<AssinaturaEnvio>(`/api/admin/assinaturas/${encodeURIComponent(id)}/reenviar`, { method: "POST", body: {} }),
    cancelar: (id: string) => request<{ ok: boolean }>(`/api/admin/assinaturas/${encodeURIComponent(id)}/cancelar`, { method: "POST", body: {} }),
    comprovante: (id: string) => request<AssinaturaComprovante>(`/api/admin/assinaturas/${encodeURIComponent(id)}/comprovante`),
    documento: (id: string) => {
      const clinicId = getStoredClinicId();
      return baixarArquivo(`/api/admin/assinaturas/${encodeURIComponent(id)}/documento`, clinicId ? { "X-Clinic-Id": clinicId } : {});
    },
  },

  /** Recibo de pagamento do paciente. */
  recibos: {
    pdf: (id: string) => {
      const clinicId = getStoredClinicId();
      return baixarArquivo(`/api/admin/recibos/${encodeURIComponent(id)}/pdf`, clinicId ? { "X-Clinic-Id": clinicId } : {});
    },
    enviar: (id: string) => request<ArquivoEnviado>(`/api/admin/recibos/${encodeURIComponent(id)}/whatsapp`, { method: "POST", body: {} }),
  },

  /** Página pública do paciente (link do WhatsApp). */
  assinar: {
    info: (token: string) => request<AssinarInfo>(`/api/public/assinar/${encodeURIComponent(token)}`),
    entrar: (token: string, body: { cpf?: string; nascimento?: string }) =>
      request<{ chave: string; paciente: string; documento: { title: string; kind: "pdf" | "texto" | "ficha" | "termos"; text: string; campos?: CampoModelo[]; termos?: TermoDoLink[] } }>(`/api/public/assinar/${encodeURIComponent(token)}/entrar`, { method: "POST", body }),
    documento: (token: string, chave: string) => baixarArquivo(`/api/public/assinar/${encodeURIComponent(token)}/documento`, { "X-Assinatura-Chave": chave }),
    assinar: (
      token: string,
      chave: string,
      body: { nome: string; cpf: string; relacao: "paciente" | "responsavel"; assinatura: string; selfie: string; aceiteDocumento: boolean; aceiteSelfie: boolean; respostas?: Record<string, unknown>; escolhas?: number[] },
    ) =>
      request<{ ok: boolean; signedAt: string; codigo: string }>(`/api/public/assinar/${encodeURIComponent(token)}/assinar`, {
        method: "POST",
        body,
        headers: { "X-Assinatura-Chave": chave },
      }),
    recusar: (token: string, chave: string, motivo: string) =>
      request<{ ok: boolean }>(`/api/public/assinar/${encodeURIComponent(token)}/recusar`, { method: "POST", body: { motivo }, headers: { "X-Assinatura-Chave": chave } }),
  },

  /* ---------- MODELOS: CONTRATOS, TCLE E ANAMNESES ---------- */
  /** Apagar qualquer registro e trazer de volta. Só a gestão. */
  lixeira: {
    registros: (query: { tipo: string; q: string; pagina: string }) => request<{ total: number; porPagina: number; itens: RegistroApagavel[] }>("/api/admin/lixeira/registros", { query }),
    previa: (tipo: string, id: string) => request<PreviaDeApagar>("/api/admin/lixeira/previa", { query: { tipo, id } }),
    apagar: (tipo: string, id: string, motivo: string) => request<{ id: string; protegido: boolean }>("/api/admin/lixeira", { method: "POST", body: { tipo, id, motivo } }),
    listar: (query: { q: string; pagina: string }) => request<{ total: number; porPagina: number; tipos: Array<{ id: string; nome: string }>; itens: ItemDaLixeira[] }>("/api/admin/lixeira", { query }),
    restaurar: (id: string) => request<{ ok: boolean }>(`/api/admin/lixeira/${encodeURIComponent(id)}/restaurar`, { method: "POST" }),
    apagarDeVez: (id: string) => request<{ ok: boolean }>(`/api/admin/lixeira/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  modelos: {
    listar: (query?: { kind?: ModeloKind; todos?: "1" }) => request<{ modelos: Modelo[] }>("/api/admin/modelos", { query }),
    criar: (body: ModeloInput) => request<{ modelo: Modelo }>("/api/admin/modelos", { method: "POST", body }),
    salvar: (id: string, body: Partial<ModeloInput>) => request<{ modelo: Modelo }>(`/api/admin/modelos/${encodeURIComponent(id)}`, { method: "PUT", body }),
    apagar: (id: string) => request<{ ok: boolean }>(`/api/admin/modelos/${encodeURIComponent(id)}`, { method: "DELETE" }),
    preparar: (id: string, body: { patientId: string; professionalId?: string; venda?: string; valores: Record<string, unknown> }) =>
      request<{ title: string; text: string }>(`/api/admin/modelos/${encodeURIComponent(id)}/preparar`, { method: "POST", body }),
    vendas: (patientId: string) => request<{ vendas: VendaDoContrato[] }>("/api/admin/modelos/vendas", { query: { patientId } }),
  },
  anamneses: {
    listar: (patientId: string) => request<{ anamneses: Anamnese[] }>("/api/admin/anamneses", { query: { patientId } }),
    criar: (body: { patientId: string; templateId: string; appointmentId?: string; answers: Record<string, unknown> }) =>
      request<{ anamnese: Anamnese }>("/api/admin/anamneses", { method: "POST", body }),
  },

  /* ---------- FOTOS DE ANTES E DEPOIS ---------- */
  fotos: {
    listar: (patientId: string) => request<{ fotos: FotoPaciente[] }>("/api/admin/fotos", { query: { patientId } }),
    enviar: (body: { patientId: string; appointmentId?: string; momento: FotoPaciente["momento"]; area: FotoPaciente["area"]; angulo: string; legenda: string; takenOn?: string; dataBase64: string }) =>
      request<{ foto: FotoPaciente }>("/api/admin/fotos", { method: "POST", body }),
    arquivo: (id: string) => {
      const clinicId = getStoredClinicId();
      return baixarArquivo(`/api/admin/fotos/${encodeURIComponent(id)}/arquivo`, clinicId ? { "X-Clinic-Id": clinicId } : {});
    },
    remover: (id: string, motivo: string) => request<{ ok: boolean }>(`/api/admin/fotos/${encodeURIComponent(id)}/remover`, { method: "POST", body: { motivo } }),
  },

  /* ---------- PLANEJAMENTO FACIAL 3D ---------- */
  planejamento3d: {
    listar: (patientId: string) => request<{ planejamentos: Planejamento3d[]; rostoEm: string | null }>("/api/admin/planejamento3d", { query: { patientId } }),
    criar: (patientId: string, title: string) => request<{ planejamento: Planejamento3d }>("/api/admin/planejamento3d", { method: "POST", body: { patientId, title } }),
    abrir: (id: string) => request<{ planejamento: Planejamento3d; plano: unknown; profissional: string; servicos: unknown[] }>(`/api/admin/planejamento3d/${encodeURIComponent(id)}`),
    salvar: (id: string, body: { version: number; title?: string; plano?: unknown }) => request<{ planejamento: Planejamento3d }>(`/api/admin/planejamento3d/${encodeURIComponent(id)}`, { method: "PUT", body }),
    apagar: (id: string) => request<{ ok: boolean }>(`/api/admin/planejamento3d/${encodeURIComponent(id)}`, { method: "DELETE" }),
    levarParaInjetaveis: (id: string, body: { appointmentId?: string; outro?: boolean }) => request<{ mapaId: string; pontos: number; fora: number }>(`/api/admin/planejamento3d/${encodeURIComponent(id)}/injetaveis`, { method: "POST", body }),
    lerRosto: (patientId: string) => {
      const clinicId = getStoredClinicId();
      return baixarArquivo(`/api/admin/planejamento3d/rosto/${encodeURIComponent(patientId)}`, clinicId ? { "X-Clinic-Id": clinicId } : {});
    },
    salvarRosto: async (patientId: string, bytes: Uint8Array) => {
      const clinicId = getStoredClinicId();
      const r = await fetch(`/api/admin/planejamento3d/rosto/${encodeURIComponent(patientId)}`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream", ...(clinicId ? { "X-Clinic-Id": clinicId } : {}) }, body: bytes as BodyInit });
      if (!r.ok) throw new ApiError(((await r.json().catch(() => null)) as { error?: string } | null)?.error || "Não foi possível guardar o rosto.", r.status, `HTTP_${r.status}`);
    },
    apagarRosto: (patientId: string) => request<{ ok: boolean }>(`/api/admin/planejamento3d/rosto/${encodeURIComponent(patientId)}`, { method: "DELETE" }),
  },

  /* ---------- MAPA DE INJETÁVEIS ---------- */
  injetaveis: {
    listar: (patientId: string) => request<{ mapas: MapaInjetaveis[] }>("/api/admin/injetaveis", { query: { patientId } }),
    criar: (body: MapaInput & { patientId: string; appointmentId?: string }) => request<{ mapa: MapaInjetaveis }>("/api/admin/injetaveis", { method: "POST", body }),
    salvar: (id: string, body: MapaInput & { appointmentId?: string }) => request<{ mapa: MapaInjetaveis }>(`/api/admin/injetaveis/${encodeURIComponent(id)}`, { method: "PUT", body }),
    aplicar: (id: string, confirmarEstoque = false) => request<{ mapa: MapaInjetaveis }>(`/api/admin/injetaveis/${encodeURIComponent(id)}/aplicar`, { method: "POST", body: { confirmarEstoque } }),
    pdf: async (id: string, body: MapaPdfInput) => {
      const clinicId = getStoredClinicId();
      const r = await fetch(`/api/admin/injetaveis/${encodeURIComponent(id)}/pdf`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...(clinicId ? { "X-Clinic-Id": clinicId } : {}) }, body: JSON.stringify(body) });
      if (!r.ok) throw new ApiError(((await r.json().catch(() => null)) as { error?: string } | null)?.error || "Não foi possível gerar o PDF.", r.status, `HTTP_${r.status}`);
      return r.blob();
    },
    enviar: (id: string, body: MapaPdfInput) => request<ArquivoEnviado>(`/api/admin/injetaveis/${encodeURIComponent(id)}/whatsapp`, { method: "POST", body }),
    apagar: (id: string) => request<{ ok: boolean }>(`/api/admin/injetaveis/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },

  /* ---------- PLANOS E PACOTES ---------- */
  planos: {
    listar: (todos = false) => request<{ planos: Plano[] }>("/api/admin/planos", { query: todos ? { todos: "1" } : undefined }),
    criar: (body: PlanoInput) => request<{ plano: Plano }>("/api/admin/planos", { method: "POST", body }),
    salvar: (id: string, body: Partial<PlanoInput>) => request<{ plano: Plano }>(`/api/admin/planos/${encodeURIComponent(id)}`, { method: "PUT", body }),
    vendas: (patientId?: string) => request<{ vendas: PlanoVendido[] }>("/api/admin/planos/vendas", { query: patientId ? { patientId } : undefined }),
    vender: (body: { patientId: string; planId: string; professionalId?: string; discountCents?: number; voucherCode?: string; installments: number; method: string; firstDue?: string; firstPaid?: boolean }) =>
      request<{ venda: PlanoVendido }>("/api/admin/planos/vendas", { method: "POST", body }),
    usar: (vendaId: string, body: { itemId: string; appointmentId?: string; note?: string }) =>
      request<{ venda: PlanoVendido }>(`/api/admin/planos/vendas/${encodeURIComponent(vendaId)}/usar`, { method: "POST", body }),
    desfazer: (vendaId: string, sessaoId: string) =>
      request<{ venda: PlanoVendido }>(`/api/admin/planos/vendas/${encodeURIComponent(vendaId)}/sessoes/${encodeURIComponent(sessaoId)}/desfazer`, { method: "POST", body: {} }),
    validade: (vendaId: string, expiresOn: string) =>
      request<{ venda: PlanoVendido }>(`/api/admin/planos/vendas/${encodeURIComponent(vendaId)}/validade`, { method: "PUT", body: { expiresOn } }),
    cancelar: (vendaId: string, motivo: string) =>
      request<{ venda: PlanoVendido }>(`/api/admin/planos/vendas/${encodeURIComponent(vendaId)}/cancelar`, { method: "POST", body: { motivo } }),
    pix: (vendaId: string, txId: string) =>
      request<{ payload: string; qrDataUrl: string; amountCents: number }>(`/api/admin/planos/vendas/${encodeURIComponent(vendaId)}/parcelas/${encodeURIComponent(txId)}/pix`, { method: "POST", body: {} }),
    recebido: (vendaId: string, txId: string, method: string) =>
      request<{ venda: PlanoVendido }>(`/api/admin/planos/vendas/${encodeURIComponent(vendaId)}/parcelas/${encodeURIComponent(txId)}/recebido`, { method: "POST", body: { method } }),
  },

  /* ---------- ESTOQUE ---------- */
  estoque: {
    ver: () => request<EstoqueEstado>("/api/admin/estoque"),
    movimentos: (query: { produtoId?: string; loteId?: string }) => request<{ movimentos: EstoqueMovimento[] }>("/api/admin/estoque/movimentos", { query }),
    criarProduto: (body: EstoqueProdutoInput) => request<EstoqueEstado & { id: string }>("/api/admin/estoque/produtos", { method: "POST", body }),
    salvarProduto: (id: string, body: EstoqueProdutoInput) => request<EstoqueEstado & { id: string }>(`/api/admin/estoque/produtos/${encodeURIComponent(id)}`, { method: "PUT", body }),
    salvarKit: (id: string, body: Omit<EstoqueKit, "id" | "itens"> & { itens: Array<{ produtoId: string; qty: number }> }) => request<EstoqueEstado>(`/api/admin/estoque/kits${id ? `/${encodeURIComponent(id)}` : ""}`, { method: id ? "PUT" : "POST", body }),
    criarFornecedor: (body: FornecedorInput) => request<EstoqueEstado & { id: string }>("/api/admin/estoque/fornecedores", { method: "POST", body }),
    salvarFornecedor: (id: string, body: FornecedorInput) => request<EstoqueEstado & { id: string }>(`/api/admin/estoque/fornecedores/${encodeURIComponent(id)}`, { method: "PUT", body }),
    compras: (query: { de: string; ate: string; fornecedor: string }) => request<{ compras: Compra[]; totalCents: number; abertoCents: number }>("/api/admin/estoque/compras", { query }),
    compra: (id: string) => request<{ compra: CompraDetalhe }>(`/api/admin/estoque/compras/${encodeURIComponent(id)}`),
    comprar: (body: CompraInput) => request<EstoqueEstado & { compra: CompraDetalhe; precos: PrecoRever[] }>("/api/admin/estoque/compras", { method: "POST", body }),
    conferirNota: (body: { doc: string; paraDoc: string; chave: string; nota: string; serie: string; itens: Array<{ codigo: string; ean: string }> }) => request<{ fornecedorId: string | null; itens: Array<{ produtoId: string; fator: number } | null>; repetida: number | null; outraEmpresa: boolean }>("/api/admin/estoque/compras/conferir", { method: "POST", body }),
    cancelarCompra: (id: string, cancelarPagas: boolean) => request<EstoqueEstado & { compra: CompraDetalhe }>(`/api/admin/estoque/compras/${encodeURIComponent(id)}/cancelar`, { method: "POST", body: { cancelarPagas } }),
    precos: (body: { acrescimo: number; precos: Array<{ produtoId: string; precoCents: number }> }) => request<EstoqueEstado>("/api/admin/estoque/precos", { method: "PUT", body }),
    entrada: (body: { produtoId: string; embalagens: string; lote: string; validade: string; fornecedorId?: string; totalCents?: number; pagamento?: { pago: boolean; method: string; vence: string } }) => request<EstoqueEstado>("/api/admin/estoque/entradas", { method: "POST", body }),
    saida: (body: { loteId: string; kind: "uso" | "perda"; qty: string; note: string }) => request<EstoqueEstado>("/api/admin/estoque/saidas", { method: "POST", body }),
    contar: (body: { loteId: string; contado: string; note: string }) => request<EstoqueEstado>("/api/admin/estoque/contagens", { method: "POST", body }),
    desfazer: (id: string) => request<EstoqueEstado>(`/api/admin/estoque/movimentos/${encodeURIComponent(id)}/desfazer`, { method: "POST", body: {} }),
  },

  /* ---------- CONTAS E REPASSE ---------- */
  contas: {
    estado: () => request<ContasEstado>("/api/admin/finance/contas"),
    criar: (body: { name: string; kind: string; saldoCents: number }) => request<ContasEstado>("/api/admin/finance/contas", { method: "POST", body }),
    salvar: (id: string, body: { name: string; kind: string; active: boolean }) => request<ContasEstado>(`/api/admin/finance/contas/${encodeURIComponent(id)}`, { method: "PUT", body }),
    formas: (formas: FormaDaConta[]) => request<ContasEstado>("/api/admin/finance/formas", { method: "PUT", body: { formas } }),
    transferir: (body: { deId: string; paraId: string; amountCents: number; note: string }) => request<ContasEstado>("/api/admin/finance/contas/transferir", { method: "POST", body }),
    acertar: (id: string, body: { saldoCents: number; note: string }) => request<ContasEstado & { diferencaCents: number }>(`/api/admin/finance/contas/${encodeURIComponent(id)}/acertar`, { method: "POST", body }),
    desfazer: (id: string) => request<ContasEstado>(`/api/admin/finance/contas/movimentos/${encodeURIComponent(id)}/desfazer`, { method: "POST", body: {} }),
    extrato: (id: string, query: { de: string; ate: string }) => request<ExtratoConta>(`/api/admin/finance/contas/${encodeURIComponent(id)}/extrato`, { query }),
    corrigir: (id: string, body: { accountId: string | null; feeCents?: number; dia?: string }) => request<ContasEstado>(`/api/admin/finance/contas/lancamentos/${encodeURIComponent(id)}`, { method: "PUT", body }),
  },
  lancamentos: {
    listar: (query: FiltroLancamentos) => request<LancamentosResposta>("/api/admin/finance/lancamentos", { query: { ...query } }),
    criar: (body: Record<string, unknown>) => request<{ lancamento: Lancamento; criadas: number }>("/api/admin/finance/lancamentos", { method: "POST", body }),
    salvar: (id: string, body: Record<string, unknown>) => request<{ lancamento: Lancamento; mudadas: number }>(`/api/admin/finance/lancamentos/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    pagar: (id: string, body: Record<string, unknown>) => request<{ lancamento: Lancamento; resto: Lancamento | null }>(`/api/admin/finance/lancamentos/${encodeURIComponent(id)}/pagar`, { method: "POST", body }),
    desfazer: (id: string) => request<{ lancamento: Lancamento }>(`/api/admin/finance/lancamentos/${encodeURIComponent(id)}/desfazer`, { method: "POST", body: {} }),
    apagar: (id: string, proximas: boolean) => request<{ ok: boolean; apagadas: number }>(`/api/admin/finance/lancamentos/${encodeURIComponent(id)}`, { method: "DELETE", query: proximas ? { abrangencia: "proximas" } : {} }),
    categorias: () => request<{ categorias: CategoriaFinanceira[] }>("/api/admin/finance/categorias"),
    criarCategoria: (body: { type: TipoLancamento; name: string; parentId?: string }) => request<{ categorias: CategoriaFinanceira[]; id: string }>("/api/admin/finance/categorias", { method: "POST", body }),
    salvarCategoria: (id: string, body: { name?: string; active?: boolean }) => request<{ categorias: CategoriaFinanceira[] }>(`/api/admin/finance/categorias/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    apagarCategoria: (id: string) => request<{ categorias: CategoriaFinanceira[] }>(`/api/admin/finance/categorias/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  repasses: {
    estado: (query: { de: string; ate: string }) => request<RepassesEstado>("/api/admin/finance/repasses", { query }),
    config: (body: RepassesEstado["config"]) => request<RepassesEstado["config"]>("/api/admin/finance/repasses/config", { method: "PUT", body }),
    pagar: (body: { professionalId: string; de: string; ate: string; totalCents: number; method: string; accountId?: string; lancar: boolean }) => request<RepassesEstado>("/api/admin/finance/repasses", { method: "POST", body }),
    um: (id: string) => request<RepasseDetalhe>(`/api/admin/finance/repasses/${encodeURIComponent(id)}`),
    desfazer: (id: string) => request<{ ok: boolean }>(`/api/admin/finance/repasses/${encodeURIComponent(id)}/desfazer`, { method: "POST", body: {} }),
  },

  /* ---------- CONFIGURAÇÕES ---------- */
  configuracoes: {
    tudo: () => request<ConfiguracoesClinica>("/api/admin/configuracoes"),
    empresa: (body: ConfiguracoesClinica["empresa"]) => request<ConfiguracoesClinica>("/api/admin/configuracoes/empresa", { method: "PUT", body }),
    online: (body: Partial<ConfiguracoesClinica["online"]>) => request<ConfiguracoesClinica>("/api/admin/configuracoes/online", { method: "PUT", body }),
    assinatura: (png: string) => request<ConfiguracoesClinica>("/api/admin/configuracoes/assinatura", { method: "PUT", body: { png } }),
    documentos: (body: AparenciaDocs) => request<ConfiguracoesClinica>("/api/admin/configuracoes/documentos", { method: "PUT", body }),
    preferencias: (body: PreferenciasClinica) => request<ConfiguracoesClinica>("/api/admin/configuracoes/preferencias", { method: "PUT", body }),
    expediente: (body: { professionalId?: string; semana: Record<number, Periodo[]> | null; rotulo?: string }) => request<ConfiguracoesClinica>("/api/admin/configuracoes/expediente", { method: "PUT", body }),
    novaExcecao: (body: ExcecaoInput) => request<ConfiguracoesClinica & { marcados: MarcadosFora }>("/api/admin/configuracoes/excecoes", { method: "POST", body }),
    apagarExcecao: (id: string) => request<ConfiguracoesClinica>(`/api/admin/configuracoes/excecoes/${encodeURIComponent(id)}`, { method: "DELETE" }),
    parecidos: (query: { nome: string; telefone: string }) => request<{ parecidos: CadastroParecido[] }>("/api/admin/configuracoes/parecidos", { query }),
  },

  /* ---------- CAIXA ---------- */
  caixa: {
    estado: () => request<CaixaEstado>("/api/admin/caixa"),
    abrir: (body: { openingCents: number }) => request<CaixaEstado>("/api/admin/caixa/abrir", { method: "POST", body }),
    lancar: (body: { kind: CaixaTipo; amountCents: number; method?: string; description?: string }) => request<CaixaEstado>("/api/admin/caixa/movimentos", { method: "POST", body }),
    desfazer: (id: string) => request<CaixaEstado>(`/api/admin/caixa/movimentos/${encodeURIComponent(id)}/desfazer`, { method: "POST", body: {} }),
    catalogo: () => request<CaixaCatalogo>("/api/admin/caixa/catalogo"),
    vender: (body: VendaInput) => request<CaixaEstado & { venda: { id: string; faltaCents: number } }>("/api/admin/caixa/vendas", { method: "POST", body }),
    orcamento: (id: string) => request<OrcamentoParaVender>(`/api/admin/caixa/orcamentos/${encodeURIComponent(id)}`),
    venderOrcamento: (id: string, body: { pagamentos: PagamentoInput[]; emAberto: boolean; vence?: string; campos: Record<string, string> }) => request<CaixaEstado & { venda: { id: string; faltaCents: number } }>(`/api/admin/caixa/orcamentos/${encodeURIComponent(id)}/vender`, { method: "POST", body }),
    atendimentos: (patientId: string) => request<{ atendimentos: AtendimentoAReceber[] }>("/api/admin/caixa/atendimentos", { query: { patientId } }),
    vendas: (query: { de: string; ate: string } | { abertas: string }) => request<{ vendas: VendaResumo[] }>("/api/admin/caixa/vendas", { query }),
    venda: (id: string) => request<{ venda: VendaDetalhe }>(`/api/admin/caixa/vendas/${encodeURIComponent(id)}`),
    receber: (id: string, body: { pagamentos: PagamentoInput[]; vence?: string }) => request<CaixaEstado & { venda: { faltaCents: number } }>(`/api/admin/caixa/vendas/${encodeURIComponent(id)}/receber`, { method: "POST", body }),
    desfazerVenda: (id: string) => request<CaixaEstado>(`/api/admin/caixa/vendas/${encodeURIComponent(id)}/desfazer`, { method: "POST", body: {} }),
    ajustes: () => request<AjustesDaVenda>("/api/admin/caixa/ajustes"),
    salvarAjustes: (body: AjustesDaVenda) => request<AjustesDaVenda>("/api/admin/caixa/ajustes", { method: "PUT", body }),
    anterior: (id: string) => request<{ caixa: CaixaAnterior }>(`/api/admin/caixa/anteriores/${encodeURIComponent(id)}`),
    reabrir: () => request<CaixaEstado>("/api/admin/caixa/reabrir", { method: "POST", body: {} }),
    fechar: (body: { countedCents: number; note?: string }) => request<CaixaEstado>("/api/admin/caixa/fechar", { method: "POST", body }),
  },

  /* ---------- COMO CONHECEU ---------- */
  relatorios: {
    ver: (nome: string, query: Record<string, string>) => request<Relatorio>(`/api/admin/relatorios/${nome}`, { query }),
    opcoes: () => request<{ profissionais: Array<{ id: string; name: string }>; servicos: Array<{ id: string; name: string }> }>("/api/admin/relatorios/opcoes"),
    painel: (query: { de: string; ate: string }) => request<PainelGestao>("/api/admin/relatorios/painel", { query }),
    paciente: (id: string) => request<HistoricoComercial>(`/api/admin/relatorios/paciente/${encodeURIComponent(id)}`),
  },
  cadastros: {
    listar: (tipo: TipoLista) => request<{ itens: ItemLista[] }>(`/api/admin/cadastros/${tipo}`),
    criar: (tipo: TipoLista, body: { name: string; parentId?: string; cor?: string }) => request<{ itens: ItemLista[] }>(`/api/admin/cadastros/${tipo}`, { method: "POST", body }),
    salvar: (tipo: TipoLista, id: string, body: { name?: string; parentId?: string | null; cor?: string; active?: boolean }) => request<{ itens: ItemLista[] }>(`/api/admin/cadastros/${tipo}/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    apagar: (tipo: TipoLista, id: string) => request<{ itens: ItemLista[] }>(`/api/admin/cadastros/${tipo}/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  origens: {
    listar: () => request<{ opcoes: OpcaoOrigem[] }>("/api/admin/origens"),
    salvar: (body: { id?: string; name: string; campanha: string }) => request<{ opcoes: OpcaoOrigem[] }>(`/api/admin/origens${body.id ? `/${encodeURIComponent(body.id)}` : ""}`, { method: body.id ? "PUT" : "POST", body }),
    tirar: (id: string) => request<{ opcoes: OpcaoOrigem[] }>(`/api/admin/origens/${encodeURIComponent(id)}`, { method: "DELETE" }),
    paciente: (id: string) => request<{ opcoes: OpcaoOrigem[]; resposta: RespostaOrigem }>(`/api/admin/origens/paciente/${encodeURIComponent(id)}`),
    responder: (id: string, body: { optionId: string | null; por: string }) => request<{ resposta: RespostaOrigem }>(`/api/admin/origens/paciente/${encodeURIComponent(id)}`, { method: "PUT", body }),
    relatorio: (query: { de: string; ate: string }) => request<{ linhas: OrigemLinha[] }>("/api/admin/origens/relatorio", { query }),
  },

  /* ---------- VOUCHERS ---------- */
  vouchers: {
    listar: () => request<{ vouchers: Voucher[] }>("/api/admin/vouchers"),
    ver: (id: string) => request<{ voucher: Voucher & { uses: VoucherUso[] } }>(`/api/admin/vouchers/${encodeURIComponent(id)}`),
    criar: (body: VoucherInput) => request<{ vouchers: Voucher[] }>("/api/admin/vouchers", { method: "POST", body }),
    ativo: (id: string, active: boolean) => request<{ voucher: Voucher }>(`/api/admin/vouchers/${encodeURIComponent(id)}/ativo`, { method: "POST", body: { active } }),
    conferir: (body: { code: string; patientId: string; appointmentId?: string; baseCents?: number }) =>
      request<{ title: string; kind: VoucherKind; discountCents: number; finalCents: number }>("/api/admin/vouchers/conferir", { method: "POST", body }),
    usar: (body: { code: string; patientId: string; appointmentId: string }) =>
      request<{ usoId: string; title: string; discountCents: number; priceCents: number }>("/api/admin/vouchers/usar", { method: "POST", body }),
    desfazer: (usoId: string) => request<{ ok: boolean }>(`/api/admin/vouchers/usos/${encodeURIComponent(usoId)}/desfazer`, { method: "POST", body: {} }),
  },

  /* ---------- MENSAGENS AUTOMÁTICAS ---------- */
  recursos: {
    listar: () => request<{ recursos: Recurso[] }>("/api/admin/recursos"),
    salvar: (body: { id?: string; kind?: Recurso["kind"]; name?: string; exclusive?: boolean; active?: boolean }) =>
      request<{ id: string; recursos: Recurso[] }>(`/api/admin/recursos${body.id ? `/${encodeURIComponent(body.id)}` : ""}`, { method: body.id ? "PUT" : "POST", body }),
  },
  /** Ferramentas da base de pacientes. */
  clientes: {
    repetidos: () => request<{ total: number; pares: Array<{ motivo: "cpf" | "telefone" | "nome"; a: ClienteResumo; b: ClienteResumo }> }>("/api/admin/clientes/repetidos"),
    comparar: (a: string, b: string) => request<{ a: ClienteResumo; b: ClienteResumo }>(`/api/admin/clientes/comparar?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
    unir: (manterId: string, outroId: string) => request<{ ok: boolean; id: string }>("/api/admin/clientes/unir", { method: "POST", body: { manterId, outroId } }),
    importar: (body: { linhas: Array<Record<string, string>>; ddd: string; simular: boolean }) => request<ImportacaoResultado>("/api/admin/clientes/importar", { method: "POST", body }),
    link: (id: string, pode: boolean) => request<{ pode: boolean }>(`/api/admin/clientes/${encodeURIComponent(id)}/link`, { method: "PUT", body: { pode } }),
  },
  automacoes: {
    ver: () => request<AutomacoesResposta>("/api/admin/automacoes"),
    config: (body: { horaInicio: number; horaFim: number }) => request<AutomacoesResposta>("/api/admin/automacoes/config", { method: "PUT", body }),
    salvar: (kind: string, body: { enabled?: boolean; prazo?: number; texto?: string }) => request<AutomacoesResposta>(`/api/admin/automacoes/${encodeURIComponent(kind)}`, { method: "PUT", body }),
    paciente: (patientId: string, recebe: boolean) => request<{ ok: boolean }>(`/api/admin/automacoes/paciente/${encodeURIComponent(patientId)}`, { method: "PUT", body: { recebe } }),
  },
};

/** Fichas se preenchem na ficha do paciente; contrato e termo viram documento para assinar. */
export type FichaKind = "anamnese" | "avaliacao" | "evolucao";
export type ModeloKind = "contrato" | "tcle" | FichaKind;
export type VendaDoContrato = { id: string; tipo: "venda" | "plano"; nome: string; data: string; totalCents: number };
export type AreaEstetica = "clinica" | "facial" | "capilar" | "corporal";
export type CampoTipo = "titulo" | "texto" | "paragrafo" | "numero" | "data" | "sim_nao" | "escolha" | "multipla";
export interface CampoModelo {
  id: string;
  label: string;
  type: CampoTipo;
  options?: string[];
  required?: boolean;
  /** Resposta que acende um alerta na ficha. */
  alerta?: boolean;
  /** Pergunta do profissional: não vai no link que o paciente responde. */
  equipe?: boolean;
}
export interface Modelo {
  id: string;
  kind: ModeloKind;
  area: AreaEstetica | "";
  name: string;
  body: string;
  fields: CampoModelo[];
  active: boolean;
  updatedAt: string;
  /** Quantas fichas já foram preenchidas com ele (só na tela de modelos). */
  usos?: number;
}
export interface ModeloInput {
  kind: ModeloKind;
  area?: AreaEstetica | "";
  name: string;
  body?: string;
  fields: CampoModelo[];
  active?: boolean;
}
export interface Anamnese {
  id: string;
  kind: FichaKind;
  /** Respondida pelo paciente, pelo link do celular. */
  peloPaciente: boolean;
  appointmentId: string | null;
  templateId: string;
  name: string;
  area: AreaEstetica;
  fields: CampoModelo[];
  answers: Record<string, unknown>;
  alerts: string[];
  createdBy: string;
  createdAt: string;
}
export interface FotoPaciente {
  id: string;
  appointmentId: string | null;
  momento: "antes" | "durante" | "depois";
  area: "facial" | "capilar" | "corporal";
  angulo: string;
  legenda: string;
  takenOn: string;
  createdBy: string;
  createdAt: string;
  canRemove: boolean;
}
export type PontoTipo = "toxina" | "preenchedor" | "bioestimulador" | "skinbooster" | "lipolitico" | "fios" | "outro";
export type PontoUnidade = "U" | "mL" | "mg" | "un";
export interface PontoInjetavel {
  x: number;
  y: number;
  z: number;
  region: string;
  label: string;
  tipo: PontoTipo;
  produto: string;
  dose: number | null;
  unidade: PontoUnidade;
  plano: string;
  lote: string;
  validade: string;
  nota: string;
  /** Lote do estoque: aplicar o mapa dá baixa nele. */
  loteId?: string;
  /** O que o planejamento 3D previa (sem marca). */
  previsto?: string;
}
export interface EstoqueLote {
  id: string;
  lote: string;
  validade: string;
  situacao: "ok" | "vencendo" | "vencido";
  saldo: number;
  fornecedor: string;
  valorCents?: number;
}
export interface MaterialDoServico {
  produtoId: string;
  qty: number;
  /** Centavos por unidade de uso, com fração. Ausente = nunca informado. */
  custoCents?: number;
}
export interface EstoqueProduto {
  id: string;
  name: string;
  brand: string;
  categoria: string;
  tipo: PontoTipo | "";
  unit: PontoUnidade;
  packName: string;
  packSize: number;
  minimo: number;
  active: boolean;
  /** Centavos por item no balcão; 0 = não é vendido. */
  precoVenda: number;
  codigo: string;
  saldo: number;
  baixo: boolean;
  lotes: EstoqueLote[];
  valorCents?: number;
  /** Centavos por unidade de uso na última compra com valor; 0 = sem compra. Só a gestão recebe. */
  custoUn?: number;
}
export type EstoqueProdutoInput = Pick<EstoqueProduto, "name" | "brand" | "categoria" | "tipo" | "unit" | "packName" | "active" | "precoVenda" | "codigo"> & { packSize: string; minimo: string };
export interface EstoqueFornecedor {
  id: string;
  name: string;
  active: boolean;
  doc?: string;
  phone?: string;
  email?: string;
  note?: string;
  razao?: string;
  ie?: string;
  im?: string;
  contato?: string;
  site?: string;
  endereco?: Partial<Endereco>;
  compras?: number;
  compradoCents?: number;
  ultimaCompra?: string | null;
}
export interface Endereco {
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
}
export type FornecedorInput = { name: string; active: boolean; endereco: Endereco } & Record<"doc" | "phone" | "email" | "note" | "razao" | "ie" | "im" | "contato" | "site", string>;
export interface Compra {
  id: string;
  n: number;
  fornecedorId: string | null;
  fornecedor: string;
  nota: string;
  serie: string;
  chave: string;
  emitidaEm: string;
  chegouEm: string;
  itensCents: number;
  descontoCents: number;
  freteCents: number;
  impostoCents: number;
  outrosCents: number;
  totalCents: number;
  note: string;
  por: string;
  em: string;
  canceladaEm: string | null;
  canceladaPor: string;
  itens: number;
  abertoCents: number;
  noFinanceiro: boolean;
}
export interface CompraDetalhe extends Compra {
  linhas: Array<{ produtoId: string; name: string; embalagens: number; packName: string; valorCents: number; custoCents: number; lote: string; validade: string }>;
  parcelas: Array<{ id: string; valorCents: number; vence: string; pagaEm: string | null; method: string }>;
}
export interface CompraInput {
  fornecedorId: string;
  nota: string;
  serie: string;
  chave: string;
  emitidaEm: string;
  chegouEm: string;
  note: string;
  descontoCents: number;
  freteCents: number;
  impostoCents: number;
  outrosCents: number;
  itens: Array<{ produtoId: string; embalagens: number | string; valorCents: number; lote: string; validade: string; codigo?: string; fator?: number }>;
  pagamento?: { method: string; pago?: boolean; pagoEm?: string; parcelas?: Array<{ vence: string; valorCents: number }> };
}
export interface PrecoRever {
  produtoId: string;
  name: string;
  custoAntes: number;
  custo: number;
  preco: number;
}
export interface EstoqueKit {
  id: string;
  name: string;
  /** Centavos. */
  preco: number;
  active: boolean;
  itens: Array<{ produtoId: string; qty: number; nome: string; emUso: boolean }>;
}
export interface EstoqueEstado {
  produtos: EstoqueProduto[];
  kits: EstoqueKit[];
  fornecedores: EstoqueFornecedor[];
  valorCents?: number;
  /** Acréscimo sobre o custo usado para sugerir o preço de venda, em %. */
  acrescimo?: number;
}
export interface EstoqueMovimento {
  id: string;
  kind: "entrada" | "uso" | "perda" | "contagem" | "aplicacao" | "venda" | "servico";
  qty: number;
  unit: string;
  produto: string;
  lote: string;
  note: string;
  por: string;
  em: string;
  desfeito: boolean;
  paciente?: string;
  podeDesfazer?: boolean;
  custoCents?: number;
}
export interface MapaInput {
  area: "facial" | "corporal";
  /** "rosto" = a cabeça do planejamento 3D; vazio = o modelo de corpo inteiro. */
  modelo: "rosto" | "";
  title: string;
  notes: string;
  pontos: PontoInjetavel[];
}
export interface MapaPdfInput {
  imagens: Array<{ titulo: string; jpeg: string }>;
  observacoes: boolean;
}
export interface MapaInjetaveis extends MapaInput {
  id: string;
  appointmentId: string | null;
  totais: Array<{ produto: string; tipo: PontoTipo; unidade: PontoUnidade; total: number; pontos: number }>;
  status: "planejado" | "aplicado";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  appliedAt: string | null;
  appliedBy: string;
  appliedRegistry: string;
}
export interface PlanoItem {
  id: string;
  serviceId: string | null;
  name: string;
  sessions: number;
}
/** Plano e pacote funcionam igual; só o cadastro é separado. */
export type TipoPlano = "plano" | "pacote";
export interface Plano {
  id: string;
  kind: TipoPlano;
  name: string;
  description: string;
  items: PlanoItem[];
  priceCents: number;
  validityDays: number;
  maxInstallments: number;
  active: boolean;
  sold: number;
  receita?: ReceitaItem[];
}
export interface PlanoInput {
  kind?: TipoPlano;
  name: string;
  description: string;
  items: Array<{ id?: string; serviceId: string | null; name: string; sessions: number }>;
  priceCents: number;
  validityDays: number;
  maxInstallments: number;
  receita?: ReceitaItem[];
  active?: boolean;
}
export interface PlanoVendido {
  id: string;
  patientId: string;
  patientName: string;
  planId: string | null;
  kind: TipoPlano;
  /** Pago em uma venda do Caixa (veio de um orçamento): as parcelas ficam lá. */
  naVenda: boolean;
  name: string;
  items: Array<PlanoItem & { usadas: number; restantes: number }>;
  status: "ativo" | "concluido" | "vencido" | "cancelado";
  startsOn: string;
  expiresOn: string | null;
  soldBy: string;
  createdAt: string;
  cancelReason: string;
  priceCents: number;
  discountCents: number;
  finalCents: number;
  paidCents: number;
  installments: Array<{ id: string; description: string; amountCents: number; method: string; status: string; dueDate: string | null; paidAt: string | null }>;
  sessions: Array<{ id: string; itemId: string; appointmentId: string | null; usedOn: string; usedBy: string; note: string; valid: boolean }>;
}
export type VoucherKind = "desconto_pct" | "desconto_valor" | "procedimento" | "presente";
export interface Voucher {
  id: string;
  code: string;
  kind: VoucherKind;
  title: string;
  percent: number;
  amountCents: number;
  balanceCents: number;
  serviceId: string | null;
  serviceName: string;
  maxUses: number;
  perPatient: number;
  used: number;
  validFrom: string;
  validUntil: string;
  giftFrom: string;
  giftTo: string;
  status: "ativo" | "esgotado" | "vencido" | "agendado" | "desativado";
}
export interface VoucherUso {
  id: string;
  patientName: string;
  amountCents: number;
  onPlan: boolean;
  usedBy: string;
  at: string;
  valid: boolean;
}
export interface VoucherInput {
  kind: VoucherKind;
  title: string;
  percent?: number;
  amountCents?: number;
  serviceId?: string;
  validFrom?: string;
  validUntil: string;
  quantity: number;
  perPatient: number;
  code?: string;
  giftFrom?: string;
  giftTo?: string;
  saleMethod?: string;
}
export interface Automacao {
  kind: string;
  nome: string;
  quando: string;
  unidade: "h" | "d" | "da" | null;
  min: number;
  max: number;
  enabled: boolean;
  enabledAt: string | null;
  prazo: number;
  texto: string;
  textoPadrao: string;
  enviadas30d: number;
  falhas30d: number;
}
export interface AutomacoesResposta {
  whatsapp: { conectado: boolean; provedor: string; oficial: boolean };
  config: { horaInicio: number; horaFim: number };
  automacoes: Automacao[];
  ultimas: Array<{ id: string; kind: string; status: "enviada" | "falhou" | "ignorada" | "enviando"; error: string; at: string; patientName: string }>;
}

export interface Assinatura {
  id: string;
  patientId: string;
  title: string;
  kind: "pdf" | "texto" | "ficha" | "termos";
  status: "pendente" | "visualizado" | "assinado" | "recusado" | "expirado" | "cancelado";
  blocked: boolean;
  createdBy: string;
  createdAt: string;
  sentAt: string | null;
  viewedAt: string | null;
  expiresAt: string;
  signedAt: string | null;
  signerName: string;
  declinedAt: string | null;
  declineReason: string;
  canOpen?: boolean;
}
export interface AssinaturaEnvio {
  assinatura: Assinatura;
  enviado: boolean;
  erro: string;
  link: string;
  whatsappUrl: string;
  soLocal: boolean;
  semHttps: boolean;
}
export interface AssinaturaComprovante extends Assinatura {
  patientName: string;
  clinicName: string;
  signerCpf: string;
  signerRelation: "paciente" | "responsavel";
  /** Quem assinou aceitou a assinatura como rubrica em todas as páginas. */
  rubrica?: boolean;
  identityCheck: "cpf" | "nascimento";
  ip: string;
  userAgent: string;
  consent: string[];
  docSha256: string;
  evidenceSha256: string;
  integro: boolean;
  text: string;
  /** Assinatura da clínica no dia do envio, nos contratos. */
  daClinica: { png: string; nome: string } | null;
  signatureImage: string;
  selfieImage: string;
}
export interface AssinarInfo {
  status: Assinatura["status"];
  bloqueado: boolean;
  pede: "cpf" | "nascimento";
  signedAt: string | null;
  clinic: { name: string; logoUrl: string; palette: string; phone: string };
  aceite: { versao: string; documento: string; ficha: string; termos: string; selfie: string };
  /** O documento é um orçamento: assinar cria a venda e o contrato. */
  orcamento?: boolean;
}

/** Texto do termo como a equipe lê antes de enviar; `detalhe` é o que ela precisa preencher. */
export interface TermoModelo {
  category: string;
  titulo: string;
  detalhe: string;
  texto: string;
}

/** Termo de privacidade no link: `ciencia` só pede para confirmar que leu. */
export interface TermoDoLink {
  category: string;
  titulo: string;
  texto: string;
  ciencia: boolean;
}

export interface CboGrupo {
  id: "medico" | "dentista" | "fisio" | "farmaceutico" | "biomedico" | "enfermeiro" | "esteticista";
  label: string;
  /** Vazio = profissão sem conselho (esteticista). */
  conselho: string;
  cbos: Array<{ codigo: string; formatado: string; descricao: string }>;
}

/** O que o cadastro do profissional guarda para agenda e prontuário. */
export interface DadosProfissionalInput {
  cboCode: string;
  professionalRole: string;
  council: string;
  councilUf: string;
  councilNumber: string;
  cpf: string;
}

export interface ProfissionalDados {
  id: string;
  name: string;
  role: string;
  cboCode: string;
  cboDescricao: string;
  cboGrupo: string;
  cboLiberado: boolean;
  registry: string;
  council: string;
  councilUf: string;
  councilNumber: string;
  cpf: string;
}

export interface StructuredAllergy {
  id: string;
  substance: string;
  reaction: string;
  severity: "leve" | "moderada" | "grave" | string;
  status: "ativo" | "inativo" | "descartado" | string;
  source: string;
  recordedBy: string;
  recordedRegistry: string;
  verifiedAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface StructuredMedication {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  route: string;
  status: "ativo" | "suspenso" | "concluido" | string;
  source: string;
  recordedBy: string;
  recordedRegistry: string;
  verifiedAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type RegistroApagavel = { id: string; titulo: string; detalhe: string; data: string; valorCents: number | null; situacao: string; patientId: string | null };
export type PreviaDeApagar = { tipo: string; registro: RegistroApagavel; junto: Array<{ texto: string; valorCents: number; pagoCents: number }>; avisos: string[]; protegido: boolean; impedimento: string };
export type ItemDaLixeira = { id: string; tipo: string; titulo: string; detalhe: string; valorCents: number | null; motivo: string; protegido: boolean; por: string; em: string };

export type PrimeiroAcesso = {
  mostrar: boolean;
  modo: "criar" | "completar" | null;
  usuario?: { nome: string };
  clinica?: { id: string; nome: string; especialidade: string; whatsapp: string; cidade: string; uf: string; endereco: string; slug: string } | null;
  feito?: { profissionais: number; servicos: number; pix: boolean; euAtendo: boolean };
};

export type PreferenciasClinica = { agendaVisao: "" | "list" | "day" | "week" | "month"; telefoneObrigatorio: boolean; avisoParecido: boolean; esconderCaixa: boolean };
export type ExcecaoTipo = "folga" | "ferias" | "feriado" | "especial";
export type ExcecaoInput = { tipo: ExcecaoTipo; titulo: string; de: string; ate: string; professionalId: string; periodos: Periodo[] };
export type MarcadosFora = { total: number; lista: Array<{ id: string; startsAt: string; paciente: string; profissional: string }> };
export type CadastroParecido = { id: string; name: string; phone: string; birthDate: string; motivo: string };
export type AparelhoConectado = { id: string; nome: string; celular: boolean; ip: string; entrouEm: string; vistoEm: string; este: boolean };
export type ConfiguracoesClinica = {
  empresa: { nome: string; razaoSocial: string; cnpj: string; ie: string; im: string; telefone: string; whatsapp: string; email: string; responsavelNome: string; responsavelCpf: string; responsavelRegistro: string; endereco: Endereco; enderecoAntigo: string };
  online: { ativo: boolean; antecedenciaMin: number; aviso: string; cancelar: boolean; sinalHoras: number; sinalObrigatorio: boolean; caminho: string };
  site: { total: number; site: number; cancelados: number; liberados: number; faltas: number; esperandoSinal: number };
  preferencias: PreferenciasClinica;
  documentos: AparenciaDocs;
  /** PNG da assinatura que sai nos contratos, ou vazio. */
  assinatura: string;
  logoUrl: string;
  expediente: { semana: Semana; profissionais: Array<{ id: string; name: string; semana: Semana | null }> };
  excecoes: Array<{ id: string; tipo: ExcecaoTipo; titulo: string; de: string; ate: string; professionalId: string | null; profissional: string; periodos: Array<[number, number]> }>;
};
