import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApagarRegistro } from "../components/ApagarRegistro";
import {
  AlertTriangle,
  Ban,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileCheck2,
  Lock,
  MessageCircle,
  Eye,
  Play,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Volume2,
  X,
} from "lucide-react";
import {
  ApiError,
  api,
  formatCurrency,
  formatDateBr,
  type AdminContextResponse,
  type AppointmentItem,
  type AppointmentKind,
  type AppointmentStatus,
  type AppointmentsListResponse,
  type ContractPayer,
  type GrupoDoHorario,
  type PatientBriefItem,
  type ProfessionalItem,
  type ServiceItem,
} from "../lib/api";
import { diaCurto, horaDe, horariosLivres, minutos } from "../lib/agenda";
import { imprimirAgenda } from "../lib/agenda-impressa";
import { AvisoParecido } from "../components/AvisoParecido";
import { Janela } from "../components/Janela";
import { Repeticao, type DataEscolhida } from "../components/agenda/Repeticao";
import { useArrastar, type Destino } from "../components/agenda/useArrastar";
import { navigate } from "../lib/router";
import { FaixaDeDias } from "../components/agenda/FaixaDeDias";
import { ListaDoDia } from "../components/agenda/ListaDoDia";
import "../styles/agenda-lista.css";

interface AdminAgendaProps {
  ctx: AdminContextResponse;
  onRefreshGlobal: () => void;
  /** No Consultorio, a agenda abre filtrada no proprio profissional. */
  initialProfessionalId?: string | null;
  /** Vem da barra do celular: /admin/agenda/novo e /admin/agenda/bloquear já abrem o formulário. */
  abrir?: string | null;
  /** Consultório e enfermagem: agenda de quem atende, sem dinheiro, TV e botões da recepção. */
  consultorio?: boolean;
}

type ViewMode = "list" | "day" | "week" | "month";
type QuickFilter = "all" | "pending_pix" | "risk" | "waiting";
type DrawerMode = "create" | "block" | "detail" | null;

const START_HOUR = 7;
const END_HOUR = 20;
const HOUR_HEIGHT = 112; // px por hora na grade do dia
const HOURS = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAY_LONG = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];
const MONTH_SHORT = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

function getSaoPauloTodayStr(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value || "2026";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    const d = parts.find((p) => p.type === "day")?.value || "01";
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getSaoPauloNowMinutes(): number {
  try {
    const parts = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value || 9);
    const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return h * 60 + m;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

function parseDateParts(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0));
}

function formatDateStrUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(dateStr: string, delta: number): string {
  const dt = parseDateParts(dateStr);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatDateStrUtc(dt);
}

function getWeekDays(anchorDateStr: string): string[] {
  const dt = parseDateParts(anchorDateStr);
  const domingo = addDays(anchorDateStr, -dt.getUTCDay());
  return Array.from({ length: 7 }, (_, i) => addDays(domingo, i));
}

const MONTH_LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Grade do mês: 6 semanas de domingo a sábado, começando na semana do dia 1. */
function getMonthGrid(anchorDateStr: string): string[] {
  const first = `${anchorDateStr.slice(0, 7)}-01`;
  const dt = parseDateParts(first);
  const start = addDays(first, -dt.getUTCDay());
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

function addMonths(dateStr: string, delta: number): string {
  const [y, m] = dateStr.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return formatDateStrUtc(d);
}

function formatDayHeadline(dateStr: string, todayStr: string): string {
  const dt = parseDateParts(dateStr);
  const dow = WEEKDAY_LONG[dt.getUTCDay()] || "";
  const day = dt.getUTCDate();
  const month = MONTH_SHORT[dt.getUTCMonth()] || "";
  const prefix =
    dateStr === todayStr
      ? "Hoje · "
      : dateStr === addDays(todayStr, 1)
        ? "Amanhã · "
        : dateStr === addDays(todayStr, -1)
          ? "Ontem · "
          : "";
  return `${prefix}${dow}, ${day} de ${month}`;
}

function formatDayChip(dateStr: string): { dow: string; day: string; month: string } {
  const dt = parseDateParts(dateStr);
  return {
    dow: WEEKDAY_SHORT[dt.getUTCDay()] || "",
    day: String(dt.getUTCDate()).padStart(2, "0"),
    month: MONTH_SHORT[dt.getUTCMonth()] || "",
  };
}

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = String(timeStr || "08:00")
    .slice(0, 5)
    .split(":")
    .map(Number);
  return (Number.isFinite(h) ? h : 8) * 60 + (Number.isFinite(m) ? m : 0);
}

function minutesSinceIso(isoStr: string | null): string {
  if (!isoStr) return "";
  const diff = Math.max(0, Math.round((Date.now() - new Date(isoStr).getTime()) / 60000));
  if (diff < 1) return "agora";
  if (diff < 60) return `há ${diff} min`;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return m > 0 ? `há ${h}h${String(m).padStart(2, "0")}` : `há ${h}h`;
}

function isNoShowRisk(appt: AppointmentItem): boolean {
  if (appt.kind === "block") return false;
  if (!["scheduled", "confirmed"].includes(appt.status)) return false;
  if (appt.depositCents > 0 && appt.depositStatus === "pending") return true;
  if (appt.status === "scheduled" && !appt.confirmedAt) return true;
  return false;
}

const STATUS_META: Record<
  AppointmentStatus,
  { label: string; tone: "neutral" | "ok" | "alerta" | "erro" | "info" }
> = {
  scheduled: { label: "Agendado", tone: "alerta" },
  confirmed: { label: "Confirmado", tone: "ok" },
  waiting: { label: "Na recepção", tone: "info" },
  in_progress: { label: "Em consulta", tone: "ok" },
  completed: { label: "Concluído", tone: "ok" },
  no_show: { label: "Faltou", tone: "erro" },
  cancelled: { label: "Cancelado", tone: "neutral" },
  blocked: { label: "Bloqueio", tone: "neutral" },
};

const KIND_LABELS: Record<AppointmentKind, string> = {
  consultation: "Consulta",
  return: "Retorno",
  fit_in: "Encaixe",
  block: "Bloqueio",
};

const VISAO_KEY = "pulso_agenda_visao";
/** Última visão usada neste aparelho; na primeira vez, a que a clínica escolheu, ou Lista no celular e Dia no computador. */
function visaoInicial(daClinica?: string): ViewMode {
  try {
    const v = window.localStorage.getItem(VISAO_KEY);
    if (v === "list" || v === "day" || v === "week" || v === "month") return v;
  } catch {
    /* sem localStorage */
  }
  if (daClinica === "list" || daClinica === "day" || daClinica === "week" || daClinica === "month") return daClinica;
  return window.matchMedia("(max-width: 960px)").matches ? "list" : "day";
}

const BLOCK_PRESETS = [
  { label: "Almoço", durationMin: 60 },
  { label: "Reunião clínica", durationMin: 60 },
  { label: "Procedimento externo", durationMin: 120 },
  { label: "Ausência / Folga", durationMin: 240 },
];

export const AdminAgenda: React.FC<AdminAgendaProps> = ({ ctx, onRefreshGlobal, initialProfessionalId, abrir, consultorio = false }) => {
  const todayStr = useMemo(() => getSaoPauloTodayStr(), []);
  const [viewMode, setViewMode] = useState<ViewMode>(() => visaoInicial(ctx.clinic?.preferencias?.agendaVisao));
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [selectedProfId, setSelectedProfId] = useState<string>(initialProfessionalId || "all");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  /** No celular os filtros ficam recolhidos, para a agenda aparecer logo. */
  const foneObrigatorio = ctx.clinic?.preferencias?.telefoneObrigatorio !== false;
  const [verFiltros, setVerFiltros] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [nowMinutes, setNowMinutes] = useState<number>(() => getSaoPauloNowMinutes());

  const [agendaData, setAgendaData] = useState<AppointmentsListResponse | null>(null);
  const [todayQueue, setTodayQueue] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [toast, setToast] = useState<{ kind: "ok" | "erro"; text: string; desfazer?: () => void } | null>(null);
  const [impressao, setImpressao] = useState<{ telefone: boolean; observacoes: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Gaveta (Novo Encaixe / Bloqueio / Detalhes)
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);
  const [activeAppointment, setActiveAppointment] = useState<AppointmentItem | null>(null);
  // Convênios ativos: o atendimento pode ser "pago por" um deles (Contratos).
  const [payers, setPayers] = useState<ContractPayer[]>([]);
  useEffect(() => {
    api.gestao
      .payers()
      .then((r) => setPayers(r.payers))
      .catch(() => setPayers([]));
  }, [ctx?.clinic?.id]);
  const [patientsCache, setPatientsCache] = useState<PatientBriefItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Formulario de criacao (encaixe / agendamento / bloqueio)
  const [patientMode, setPatientMode] = useState<"existing" | "new">("existing");
  const [patientSearch, setPatientSearch] = useState("");
  const [formPatientId, setFormPatientId] = useState("");
  const [formPatientName, setFormPatientName] = useState("");
  const [formPatientPhone, setFormPatientPhone] = useState("");
  const [formPatientEmail, setFormPatientEmail] = useState("");
  const [formKind, setFormKind] = useState<AppointmentKind>("fit_in");
  const [formProfId, setFormProfId] = useState<string>("");
  const [formServiceId, setFormServiceId] = useState<string>("");
  const [formRoomId, setFormRoomId] = useState("");
  const [formEquipId, setFormEquipId] = useState("");
  /** Serviços seguidos ao primeiro, na mesma visita. */
  const [formExtras, setFormExtras] = useState<{ key: number; serviceId: string; professionalId: string; durationMin: number; preco: string }[]>([]);
  /** Datas da repetição; null = só uma vez. */
  const [formDatas, setFormDatas] = useState<DataEscolhida[] | null>(null);
  const [formVez, setFormVez] = useState(0);
  const [grupo, setGrupo] = useState<GrupoDoHorario | null>(null);
  const [formDate, setFormDate] = useState<string>(todayStr);
  const [formTime, setFormTime] = useState<string>("09:00");
  const [formDuration, setFormDuration] = useState<number>(45);
  const [formPriceReais, setFormPriceReais] = useState<string>("250");
  const [formDepositReais, setFormDepositReais] = useState<string>("80");
  const [formDepositPaid, setFormDepositPaid] = useState<boolean>(false);
  const [formConfirmed, setFormConfirmed] = useState<boolean>(false);
  const [formAllowOverlap, setFormAllowOverlap] = useState<boolean>(false);
  const [formTitle, setFormTitle] = useState<string>("");
  const [formComplaint, setFormComplaint] = useState<string>("");
  const [formNotes, setFormNotes] = useState<string>("");
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  /** Ninguém escolheu a hora ainda: usa o primeiro horário livre do dia. */
  const horaAuto = useRef(false);
  const [sugeridos, setSugeridos] = useState<string[]>([]);
  const [conflictOffer, setConflictOffer] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    appointment: AppointmentItem;
    pix?: { txid: string; payload: string; qrDataUrl: string | null } | null;
    criados?: number;
    datas?: number;
  } | null>(null);

  // Reagendamento inline na gaveta de detalhes
  const [editingSlot, setEditingSlot] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editDuration, setEditDuration] = useState(45);
  const [editProfId, setEditProfId] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const showToast = useCallback((kind: "ok" | "erro", text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.desfazer ? 12000 : 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Atualiza linha de hora atual a cada 60s
  useEffect(() => {
    const id = window.setInterval(() => setNowMinutes(getSaoPauloNowMinutes()), 60000);
    return () => window.clearInterval(id);
  }, []);

  const mudarVisao = (v: ViewMode) => {
    setViewMode(v);
    try {
      window.localStorage.setItem(VISAO_KEY, v);
    } catch {
      /* sem localStorage */
    }
  };

  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);
  const monthGrid = useMemo(() => getMonthGrid(selectedDate), [selectedDate]);

  const loadAgenda = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg("");
      try {
        const rangeQuery =
          viewMode === "day" || viewMode === "list"
            ? { date: selectedDate }
            : viewMode === "month"
              ? { from: monthGrid[0], to: monthGrid[monthGrid.length - 1] }
              : { from: weekDays[0], to: weekDays[weekDays.length - 1] };

        const [mainRes, todayRes] = await Promise.all([
          api.admin.listAppointments(rangeQuery),
          (viewMode === "day" || viewMode === "list") && selectedDate === todayStr
            ? Promise.resolve(null)
            : api.admin.listAppointments({ date: todayStr }),
        ]);

        setAgendaData(mainRes);
        const todayItems = todayRes ? todayRes.appointments : mainRes.appointments;
        setTodayQueue(todayItems.filter((a) => a.date === todayStr && a.kind !== "block"));

        setActiveAppointment((prev) => {
          if (!prev) return null;
          const allItems = [...mainRes.appointments, ...(todayRes?.appointments || [])];
          return allItems.find((a) => a.id === prev.id) || prev;
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar a agenda.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [viewMode, selectedDate, weekDays, monthGrid, todayStr],
  );

  useEffect(() => {
    void loadAgenda(false);
  }, [loadAgenda, ctx.clinic.id]);

  // Auto-refresh silencioso a cada 45s para manter Sala de Espera viva
  useEffect(() => {
    const id = window.setInterval(() => {
      void loadAgenda(true);
    }, 45000);
    return () => window.clearInterval(id);
  }, [loadAgenda]);

  const loadPatientsForPicker = useCallback(async () => {
    try {
      const res = (await api.admin.listPatients({ limit: 80 })) as {
        patients?: PatientBriefItem[];
      };
      setPatientsCache(Array.isArray(res.patients) ? res.patients : []);
    } catch {
      // ignora silenciosamente; usuario ainda pode digitar novo paciente
    }
  }, []);

  const professionals: ProfessionalItem[] = useMemo(
    () => agendaData?.professionals || ctx.professionals || [],
    [agendaData, ctx.professionals],
  );

  const recursos = agendaData?.recursos || [];
  const temSala = recursos.some((r) => r.active && r.kind === "sala");
  const temEquip = recursos.some((r) => r.active && r.kind === "equipamento");
  const nomeRecurso = (id?: string | null) => recursos.find((r) => r.id === id)?.name || "";
  /** Cor do serviço na borda do cartão; sem cor, o cartão fica como sempre. */
  const corDe = (a: AppointmentItem): React.CSSProperties => {
    const cor = a.serviceId && services.find((s) => s.id === a.serviceId)?.color;
    return cor ? { boxShadow: `inset 5px 0 0 ${cor}`, paddingLeft: 13 } : {};
  };
  const services: ServiceItem[] = useMemo(
    () => agendaData?.services || ctx.services || [],
    [agendaData, ctx.services],
  );

  const visibleProfessionals = useMemo(() => {
    if (selectedProfId === "all") return professionals;
    return professionals.filter((p) => p.id === selectedProfId);
  }, [professionals, selectedProfId]);

  const rawAppointments = useMemo(() => agendaData?.appointments || [], [agendaData]);

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawAppointments.filter((a) => {
      if (selectedProfId !== "all" && a.professionalId !== selectedProfId) return false;
      if (quickFilter === "pending_pix") {
        if (
          a.kind === "block" ||
          a.status === "cancelled" ||
          a.depositCents <= 0 ||
          a.depositStatus !== "pending"
        ) {
          return false;
        }
      } else if (quickFilter === "risk") {
        if (!isNoShowRisk(a)) return false;
      } else if (quickFilter === "waiting") {
        if (!["waiting", "in_progress"].includes(a.status)) return false;
      }
      if (q) {
        const hay = [
          a.patient?.name,
          a.patient?.phone,
          a.title,
          a.service?.name,
          a.professional?.name,
          a.notes,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawAppointments, selectedProfId, quickFilter, searchQuery]);

  const metrics = useMemo(() => {
    const active = rawAppointments.filter(
      (a) => a.kind !== "block" && a.status !== "cancelled",
    );
    const pixPaidCents = active
      .filter((a) => a.depositStatus === "paid")
      .reduce((acc, a) => acc + (a.depositCents || 0), 0);
    const pixPendingItems = active.filter(
      (a) => a.depositCents > 0 && a.depositStatus === "pending",
    );
    const pixPendingCents = pixPendingItems.reduce((acc, a) => acc + (a.depositCents || 0), 0);
    const riskItems = active.filter(isNoShowRisk);
    const protectedCount = active.filter(
      (a) =>
        a.depositStatus === "paid" ||
        ["waiting", "in_progress", "completed"].includes(a.status),
    ).length;
    const shieldPct = active.length > 0 ? Math.round((protectedCount / active.length) * 100) : 100;
    return {
      totalActive: active.length,
      pixPaidCents,
      pixPendingCount: pixPendingItems.length,
      pixPendingCents,
      riskCount: riskItems.length,
      shieldPct,
      blocksCount: rawAppointments.filter((a) => a.kind === "block").length,
    };
  }, [rawAppointments]);

  const waitingRoom = useMemo(() => {
    const activeToday = todayQueue
      .filter((a) => !["cancelled", "completed", "no_show", "blocked"].includes(a.status))
      // Quem atende vê só a própria sala de espera (a da agenda escolhida).
      .filter((a) => !consultorio || selectedProfId === "all" || a.professional?.id === selectedProfId || a.professionalId === selectedProfId)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    const waiting = activeToday.filter((a) => a.status === "waiting");
    const inProgress = activeToday.filter((a) => a.status === "in_progress");
    const upcoming = activeToday.filter(
      (a) => a.status === "confirmed" || a.status === "scheduled",
    );

    const ordered = [...waiting, ...inProgress, ...upcoming.slice(0, 4)];
    return {
      ordered,
      waitingCount: waiting.length,
      inProgressCount: inProgress.length,
      upcomingCount: upcoming.length,
    };
  }, [todayQueue, consultorio, selectedProfId]);

  /* ================= ACOES 1-CLIQUE NA API ================= */

  const runTransition = async (
    appt: AppointmentItem,
    action:
      | "checkin"
      | "in_progress"
      | "completed"
      | "no_show"
      | "confirmed"
      | "cancelled"
      | "confirm_pix",
  ) => {
    setBusyId(appt.id);
    try {
      let msg = "";
      if (action === "checkin") {
        await api.admin.checkinAppointment(appt.id);
        msg = `${appt.patient?.name || "Paciente"} marcado na sala de espera.`;
      } else if (action === "confirm_pix") {
        await api.admin.confirmDeposit(appt.id);
        msg = `Sinal Pix de ${formatCurrency(appt.depositCents)} confirmado.`;
      } else {
        await api.admin.setAppointmentStatus(appt.id, action);
        const label = STATUS_META[action]?.label || action;
        msg = `Status atualizado para ${label}.`;
      }
      showToast("ok", msg);
      await loadAgenda(true);
      onRefreshGlobal();
    } catch (err) {
      showToast("erro", err instanceof Error ? err.message : "Não foi possível atualizar o horário.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBlockOrAppt = async (appt: AppointmentItem) => {
    setBusyId(appt.id);
    try {
      await api.admin.deleteAppointment(appt.id);
      showToast(
        "ok",
        appt.kind === "block" ? "Bloqueio removido da agenda." : "Agendamento removido.",
      );
      setDrawerMode(null);
      setActiveAppointment(null);
      await loadAgenda(true);
      onRefreshGlobal();
    } catch (err) {
      showToast("erro", err instanceof Error ? err.message : "Falha ao remover item.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      showToast("erro", "Não foi possível copiar para a área de transferência.");
    }
  };

  /* ================= ABERTURA DAS GAVETAS ================= */

  const openCreateDrawer = (
    mode: "create" | "block",
    prefill?: { professionalId?: string; date?: string; time?: string },
  ) => {
    const defaultProf =
      prefill?.professionalId ||
      (selectedProfId !== "all" ? selectedProfId : professionals[0]?.id || "");
    const defaultSvc = services[0];

    setDrawerMode(mode);
    setActiveAppointment(null);
    setCreatedResult(null);
    setFormExtras([]);
    setFormDatas(null);
    setFormVez((v) => v + 1);
    setFormError("");
    setConflictOffer(false);

    setFormKind(mode === "block" ? "block" : "consultation");
    setFormProfId(defaultProf);
    setFormDate(prefill?.date || selectedDate);
    setFormTime(prefill?.time || "09:00");
    horaAuto.current = !prefill?.time;
    setFormAllowOverlap(false);
    setFormConfirmed(false);
    setFormNotes("");
    setFormComplaint("");
    setPatientSearch("");
    setFormPatientId("");
    setFormPatientName("");
    setFormPatientPhone("");
    setFormPatientEmail("");

    if (mode === "block") {
      setFormTitle("Almoço");
      setFormDuration(60);
      setFormServiceId("");
      setFormRoomId("");
      setFormEquipId("");
      setFormPriceReais("0");
      setFormDepositReais("0");
      setFormDepositPaid(false);
    } else {
      setFormTitle(defaultSvc?.name || "Encaixe de consulta");
      setFormServiceId(defaultSvc?.id || "");
      setFormRoomId(defaultSvc?.roomId || "");
      setFormEquipId(defaultSvc?.equipmentId || "");
      setFormDuration(defaultSvc?.durationMin || 45);
      setFormPriceReais(defaultSvc ? String(defaultSvc.priceCents / 100) : "250");
      setFormDepositReais(defaultSvc ? String(defaultSvc.depositCents / 100) : "80");
      setFormDepositPaid(false);
      setPatientMode("existing");
      void loadPatientsForPicker();
    }
  };

  useEffect(() => {
    if (!abrir) return;
    if (!consultorio && (abrir === "novo" || abrir === "bloquear")) openCreateDrawer(abrir === "novo" ? "create" : "block");
    // Vem da lista de quem precisa voltar: já abre com o paciente escolhido.
    if (!consultorio && abrir.startsWith("paciente-")) {
      openCreateDrawer("create");
      api.admin.getPatient(abrir.slice(9)).then((r) => {
        const p = (r as unknown as { patient: { id: string; name: string; phone?: string; email?: string } }).patient;
        setFormPatientId(p.id);
        setFormPatientName(p.name);
        setFormPatientPhone(p.phone || "");
        setFormPatientEmail(p.email || "");
      }, (e) => setFormError(e instanceof Error ? e.message : "Não foi possível abrir o paciente."));
    }
    navigate("/admin/agenda", { replace: true });
    // Só reage ao endereço; o formulário usa o estado da hora.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrir]);

  const reaisParaCentavos = (v: string) => Math.max(0, Math.round(Number(v.replace(",", ".")) * 100) || 0);
  const duracaoVisita = formDuration + formExtras.reduce((s, x) => s + x.durationMin, 0);
  // Mesma pessoa em todos os serviços: a sugestão já procura espaço para a visita inteira.
  const duracaoSugestao = formExtras.every((x) => x.professionalId === formProfId) ? duracaoVisita : formDuration;

  /** Serviços da visita, na ordem, como o servidor espera. */
  const servicosDoForm = () => [
    {
      professionalId: formProfId,
      durationMin: Number(formDuration) || (drawerMode === "block" ? 60 : 45),
      ...(drawerMode === "block" ? {} : { serviceId: formServiceId || undefined, title: formTitle.trim() || undefined, priceCents: reaisParaCentavos(formPriceReais), roomId: formRoomId || null, equipmentId: formEquipId || null }),
    },
    ...formExtras.map((x) => ({ professionalId: x.professionalId, serviceId: x.serviceId, durationMin: x.durationMin, priceCents: reaisParaCentavos(x.preco) })),
  ];

  const adicionarServico = () => {
    const s = services.find((x) => x.id !== formServiceId && !formExtras.some((y) => y.serviceId === x.id)) || services[0];
    if (s) setFormExtras((xs) => [...xs, { key: Date.now(), serviceId: s.id, professionalId: xs.at(-1)?.professionalId || formProfId, durationMin: s.durationMin, preco: String(s.priceCents / 100) }]);
  };
  const mudarExtra = (key: number, m: Partial<(typeof formExtras)[number]>) => setFormExtras((xs) => xs.map((x) => (x.key === key ? { ...x, ...m } : x)));

  // Sugestão de horários livres para o dia, o profissional e a duração escolhidos.
  useEffect(() => {
    setSugeridos([]);
    if (drawerMode !== "create" || !formProfId || !formDate) return;
    let vivo = true;
    api.admin
      .horariosLivres({ date: formDate, professionalId: formProfId, durationMin: duracaoSugestao, roomId: formRoomId || undefined, equipmentId: formEquipId || undefined })
      .then((r) => {
        if (!vivo) return;
        setSugeridos(r.horarios);
        if (horaAuto.current && r.horarios.length) setFormTime(r.horarios[0]);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [drawerMode, formDate, formProfId, duracaoSugestao, formRoomId, formEquipId]);

  const openDetailDrawer = (appt: AppointmentItem) => {
    setActiveAppointment(appt);
    setDrawerMode("detail");
    setEditingSlot(false);
    setEditDate(appt.date);
    setEditTime(appt.time);
    setEditDuration(appt.durationMin);
    setEditProfId(appt.professionalId);
    setEditNotes(appt.notes || "");
    setFormError("");
    setGrupo(null);
    if (appt.visitId || appt.seriesId) api.admin.grupoDoHorario(appt.id).then(setGrupo, () => undefined);
  };

  const cancelarGrupo = async (appt: AppointmentItem, alcance: "visita" | "proximos") => {
    const n = grupo?.serie?.proximas || 0;
    if (!window.confirm(alcance === "visita" ? "Cancelar todos os serviços desta visita?" : `Cancelar este e os próximos da repetição (${n === 1 ? "1 data" : `${n} datas`})?`)) return;
    setBusyId(appt.id);
    try {
      const r = await api.admin.cancelarGrupo(appt.id, alcance);
      showToast("ok", r.cancelados === 1 ? "1 horário cancelado." : `${r.cancelados} horários cancelados.`);
      setDrawerMode(null);
      setActiveAppointment(null);
      await loadAgenda(true);
      onRefreshGlobal();
    } catch (err) {
      showToast("erro", err instanceof Error ? err.message : "Não foi possível cancelar.");
    } finally {
      setBusyId(null);
    }
  };

  /** Arrastou e soltou: grava na hora, com volta. */
  const remarcar = async (appt: AppointmentItem, d: Destino) => {
    const gravar = (x: Destino, allowOverlap: boolean) => api.admin.updateAppointment(appt.id, { ...x, allowOverlap });
    try {
      await gravar(d, false).catch((err) => {
        if (err instanceof ApiError && err.status === 409) return window.confirm(`${err.message} Marcar mesmo assim?`) ? gravar(d, true) : null;
        throw err;
      }).then((r) => {
        if (!r) return;
        const prof = d.professionalId !== appt.professionalId ? `, com ${professionals.find((p) => p.id === d.professionalId)?.name || ""}` : "";
        setToast({
          kind: "ok",
          text: `${appt.patient?.name || appt.title}: ${diaCurto(d.date)} às ${d.time}${prof}.${appt.patient ? " O paciente não é avisado sozinho." : ""}`,
          desfazer: () => void gravar({ date: appt.date, time: appt.time, professionalId: appt.professionalId }, true).then(() => loadAgenda(true)).catch((err) => showToast("erro", err instanceof Error ? err.message : "Não foi possível desfazer.")),
        });
        void loadAgenda(true);
        onRefreshGlobal();
      });
    } catch (err) {
      showToast("erro", err instanceof Error ? err.message : "Não foi possível remarcar.");
    }
  };
  const { arrasto, propsDe } = useArrastar({
    alturaHora: HOUR_HEIGHT,
    limite: END_HOUR + 1,
    podeMover: (a) => !consultorio && ["scheduled", "confirmed", "blocked"].includes(a.status),
    onSoltar: (a, d) => void remarcar(a, d),
  });
  const arrastado = arrasto && rawAppointments.find((a) => a.id === arrasto.id);

  const handleSelectServiceInForm = (serviceId: string) => {
    setFormServiceId(serviceId);
    const svc = services.find((s) => s.id === serviceId);
    if (svc) {
      setFormDuration(svc.durationMin);
      setFormPriceReais(String(svc.priceCents / 100));
      setFormDepositReais(String(svc.depositCents / 100));
      setFormTitle(svc.name);
      setFormRoomId(svc.roomId || "");
      setFormEquipId(svc.equipmentId || "");
    }
  };

  const handleSubmitCreate = async (e: React.FormEvent, forceOverlap = false) => {
    e.preventDefault();
    setFormError("");
    setConflictOffer(false);

    if (!formProfId) {
      setFormError("Selecione o profissional.");
      return;
    }

    const isBlock = drawerMode === "block";
    if (!isBlock) {
      if (patientMode === "existing" && !formPatientId) {
        setFormError("Selecione um paciente ou mude para Novo paciente.");
        return;
      }
      if (
        patientMode === "new" &&
        (formPatientName.trim().length < 2 || (formPatientPhone.replace(/\D/g, "").length < 10 && (foneObrigatorio || Boolean(formPatientPhone.trim()))))
      ) {
        setFormError(foneObrigatorio ? "Informe nome completo e WhatsApp com DDD do paciente." : "Informe o nome completo e confira o telefone, ou deixe o telefone vazio.");
        return;
      }
    }

    if (formDatas && !formDatas.length) {
      setFormError("Nenhuma data da repetição está marcada. Espere a conferência ou escolha as datas.");
      return;
    }

    setFormSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        kind: isBlock ? "block" : formKind,
        professionalId: formProfId,
        date: formDate,
        time: formTime,
        durationMin: Number(formDuration) || (isBlock ? 60 : 45),
        allowOverlap: forceOverlap || formAllowOverlap,
        title: formTitle.trim() || (isBlock ? "Bloqueio de agenda" : undefined),
        notes: formNotes.trim(),
      };

      if (!isBlock) {
        if (formServiceId) payload.serviceId = formServiceId;
        payload.roomId = formRoomId || null;
        payload.equipmentId = formEquipId || null;
        if (patientMode === "existing") {
          payload.patientId = formPatientId;
        } else {
          payload.patientName = formPatientName.trim();
          payload.patientPhone = formPatientPhone.trim();
          if (formPatientEmail.trim()) payload.patientEmail = formPatientEmail.trim();
        }
        payload.priceCents = Math.max(
          0,
          Math.round(Number(formPriceReais.replace(",", ".")) * 100) || 0,
        );
        payload.depositCents = Math.max(
          0,
          Math.round(Number(formDepositReais.replace(",", ".")) * 100) || 0,
        );
        payload.depositPaid = formDepositPaid;
        if (formConfirmed) payload.status = "confirmed";
        payload.chiefComplaint = formComplaint.trim();
        payload.channel = "admin";
      }

      let res: Awaited<ReturnType<typeof api.admin.createAppointment>> & { criados?: number; datas?: number };
      if (formDatas || formExtras.length) {
        const { professionalId: _p, date: _d, time: _t, durationMin: _m, serviceId: _s, roomId: _r, equipmentId: _e, priceCents: _v, ...comum } = payload;
        res = await api.admin.criarSerie({ ...comum, servicos: servicosDoForm(), ocorrencias: formDatas || [{ date: formDate, time: formTime }] });
      } else {
        res = await api.admin.createAppointment(payload);
      }
      await loadAgenda(true);
      onRefreshGlobal();

      if (isBlock) {
        showToast("ok", res.criados && res.criados > 1 ? `${res.criados} bloqueios gravados na grade.` : "Bloqueio gravado na grade.");
        setDrawerMode(null);
      } else if (res.pix?.payload || res.appointment.confirmUrl) {
        setCreatedResult({ appointment: res.appointment, pix: res.pix, criados: res.criados, datas: res.datas });
        showToast("ok", "Agendamento criado com sucesso.");
      } else {
        showToast("ok", "Agendamento criado com sucesso.");
        setDrawerMode(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictOffer(true);
        setFormError(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : "Erro ao salvar horário.");
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAppointment) return;
    setEditSaving(true);
    setFormError("");
    try {
      const res = await api.admin.updateAppointment(activeAppointment.id, {
        professionalId: editProfId,
        startsAt: `${editDate}T${editTime}:00-03:00`,
        durationMin: Number(editDuration) || activeAppointment.durationMin,
        notes: editNotes,
      });
      setActiveAppointment(res.appointment);
      setEditingSlot(false);
      showToast("ok", "Horário reagendado com sucesso.");
      await loadAgenda(true);
      onRefreshGlobal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Não foi possível reagendar.");
    } finally {
      setEditSaving(false);
    }
  };

  const filteredPatientsPicker = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patientsCache.slice(0, 12);
    return patientsCache
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          (p.email || "").toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [patientsCache, patientSearch]);

  const nowLineTopPx = useMemo(() => {
    const min = START_HOUR * 60;
    const max = (END_HOUR + 1) * 60;
    if (nowMinutes < min || nowMinutes > max) return null;
    return ((nowMinutes - min) / 60) * HOUR_HEIGHT;
  }, [nowMinutes]);

  /**
   * Consultas que se cruzam no horário ficam lado a lado (faixas), nunca uma por cima da outra.
   * Usa a altura que o cartão ocupa na tela (mínimo 52px), não só a duração.
   */
  const lanesByAppt = useMemo(() => {
    const out = new Map<string, { lane: number; lanes: number }>();
    const minVisual = (52 / HOUR_HEIGHT) * 60;
    const byCol = new Map<string, AppointmentItem[]>();
    for (const a of filteredAppointments) {
      const k = `${a.professionalId}|${a.date}`;
      if (!byCol.has(k)) byCol.set(k, []);
      byCol.get(k)!.push(a);
    }
    for (const list of byCol.values()) {
      const items = list
        .map((a) => {
          const st = parseTimeToMinutes(a.time);
          return { a, st, en: st + Math.max(minVisual, Math.max(20, a.durationMin)) };
        })
        .sort((x, y) => x.st - y.st || y.en - x.en);
      let cluster: typeof items = [];
      let clusterEnd = -1;
      const laneEnds: number[] = [];
      const flush = () => {
        const lanes = Math.max(1, ...cluster.map((c) => (out.get(c.a.id)?.lane ?? 0) + 1));
        for (const c of cluster) out.set(c.a.id, { lane: out.get(c.a.id)!.lane, lanes });
        cluster = [];
        laneEnds.length = 0;
      };
      for (const it of items) {
        if (cluster.length && it.st >= clusterEnd) flush();
        let lane = laneEnds.findIndex((e) => e <= it.st);
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(it.en);
        } else laneEnds[lane] = it.en;
        out.set(it.a.id, { lane, lanes: 1 });
        cluster.push(it);
        clusterEnd = Math.max(clusterEnd, it.en);
      }
      if (cluster.length) flush();
    }
    return out;
  }, [filteredAppointments]);

  const maxLanesFor = (profId: string) => {
    let m = 1;
    for (const a of filteredAppointments) if (a.professionalId === profId && a.date === selectedDate) m = Math.max(m, lanesByAppt.get(a.id)?.lanes || 1);
    return m;
  };

  const computeCardStyle = (appt: AppointmentItem): React.CSSProperties => {
    const startMin = parseTimeToMinutes(appt.time);
    const clampedStart = Math.max(START_HOUR * 60, startMin);
    const topPx = ((clampedStart - START_HOUR * 60) / 60) * HOUR_HEIGHT;
    const heightPx = Math.max(48, (Math.max(20, appt.durationMin) / 60) * HOUR_HEIGHT - 4);
    const ln = lanesByAppt.get(appt.id);
    if (ln && ln.lanes > 1) {
      return {
        top: `${topPx + 2}px`,
        height: `${heightPx}px`,
        left: `calc(${(ln.lane / ln.lanes) * 100}% + 4px)`,
        right: "auto",
        width: `calc(${100 / ln.lanes}% - 8px)`,
      };
    }
    return {
      top: `${topPx + 2}px`,
      height: `${heightPx}px`,
    };
  };

  const handleStepDate = (direction: -1 | 1) => {
    setSelectedDate((prev) => (viewMode === "month" ? addMonths(prev, direction) : addDays(prev, viewMode === "week" ? direction * 7 : direction)));
  };

  const noMes = filteredAppointments.filter((a) => a.date.slice(0, 7) === selectedDate.slice(0, 7) && a.kind !== "block" && a.status !== "cancelled").length;
  const titulosDia: Record<string, string> = { [todayStr]: "Hoje", [addDays(todayStr, 1)]: "Amanhã", [addDays(todayStr, -1)]: "Ontem" };
  const tituloVisao =
    viewMode === "day" || viewMode === "list"
      ? formatDayHeadline(selectedDate, todayStr)
      : viewMode === "month"
        ? `${MONTH_LONG[Number(selectedDate.slice(5, 7)) - 1].replace(/^./, (c) => c.toUpperCase())} de ${selectedDate.slice(0, 4)}`
        : `Semana · ${formatDateBr(weekDays[0]).slice(0, 5)} a ${formatDateBr(weekDays[weekDays.length - 1]).slice(0, 5)}`;
  const imprimir = () => {
    if (!impressao) return;
    const porDia = viewMode === "week" || viewMode === "month";
    const visiveis = filteredAppointments.filter((a) =>
      viewMode === "week" ? weekDays.includes(a.date) : viewMode === "month" ? a.date.slice(0, 7) === selectedDate.slice(0, 7) : a.date === selectedDate,
    );
    const abriu = imprimirAgenda(visiveis, {
      clinica: ctx.clinic.name,
      titulo: porDia ? tituloVisao : `Agenda · ${diaCurto(selectedDate)}`,
      porDia,
      ...impressao,
      situacao: (a) => (STATUS_META[a.status] || STATUS_META.scheduled).label,
      sala: (a) => nomeRecurso(a.roomId) || a.professional?.roomName || "",
    });
    if (abriu) setImpressao(null);
    else showToast("erro", "O navegador bloqueou a janela de impressão. Libere os pop-ups do sistema e tente de novo.");
  };
  const listaDoDia = (
    <ListaDoDia
      titulo={titulosDia[selectedDate] || `${WEEKDAY_SHORT[parseDateParts(selectedDate).getUTCDay()]}, ${formatDateBr(selectedDate).slice(0, 5)}`}
      eHoje={selectedDate === todayStr}
      agora={nowMinutes}
      itens={filteredAppointments.filter((a) => a.date === selectedDate)}
      livres={horariosLivres(selectedDate, visibleProfessionals.map((p) => p.id), agendaData?.expediente, rawAppointments, todayStr, nowMinutes)}
      profissionais={visibleProfessionals}
      status={STATUS_META}
      consultorio={consultorio}
      filtrando={quickFilter !== "all" || Boolean(searchQuery.trim())}
      estilo={corDe}
      onAbrir={openDetailDrawer}
      onAgendar={(l) => openCreateDrawer("create", { ...l, date: selectedDate })}
      onGrade={() => mudarVisao("day")}
    />
  );

  return (
    <div className={`ag-page${consultorio ? " is-consultorio" : ""}`}>
      {/* Cabecalho enxuto + acoes de comando */}
      <header className="ag-header">
        <div className="ag-header-left">
          <span className="eyebrow">{consultorio ? (initialProfessionalId ? "Consultório · Minha agenda" : "Agenda do dia") : "Operação diária · Agenda Blindada"}</span>
          <h1 className="page-title">
            {tituloVisao}
          </h1>
          {consultorio ? (
            <p className="ag-subline">
              <span className="mono">{metrics.totalActive}</span> atendimento(s) ·{" "}
              <span className="mono">{waitingRoom.waitingCount}</span> na recepção ·{" "}
              <span className="mono">{waitingRoom.inProgressCount}</span> em consulta
            </p>
          ) : (
          <p className="ag-subline">
            <span className="mono">{metrics.totalActive}</span> atendimento(s) ·{" "}
            <strong className="ag-ok-txt mono">{metrics.shieldPct}% blindados</strong> (
            <span className="mono">{formatCurrency(metrics.pixPaidCents)}</span> em sinal Pix)
            {metrics.riskCount > 0 && (
              <>
                {" "}
                ·{" "}
                <span className="ag-risk-txt">
                  <strong className="mono">{metrics.riskCount}</strong> em risco de falta (
                  <span className="mono">{formatCurrency(metrics.pixPendingCents)}</span> pendente)
                </span>
              </>
            )}
          </p>
          )}
        </div>

        <div className="ag-header-actions" data-ajuda="agendar">
          {!consultorio && (
          <button
            type="button"
            className="btn-secondary ag-btn-h44"
            onClick={() => openCreateDrawer("block")}
          >
            <Lock size={16} strokeWidth={1.9} />
            <span>Bloquear horário</span>
          </button>
          )}
          {!consultorio && (
          <button
            type="button"
            className="btn-primary ag-btn-h44"
            onClick={() => openCreateDrawer("create")}
          >
            <Plus size={16} strokeWidth={2.1} />
            <span>Agendar</span>
          </button>
          )}
          {consultorio && (
            <button type="button" className="btn-primary ag-btn-h44" onClick={() => navigate("/admin/atendimentos")}>
              <Play size={16} strokeWidth={2.1} />
              <span>Ir para os meus atendimentos</span>
            </button>
          )}
        </div>
      </header>

      {toast && (
        <div className={`ag-toast is-${toast.kind}`} role="status">
          {toast.kind === "ok" ? (
            <CheckCircle2 size={16} strokeWidth={2} />
          ) : (
            <AlertTriangle size={16} strokeWidth={2} />
          )}
          <span>{toast.text}</span>
          {toast.desfazer && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { toast.desfazer?.(); setToast(null); }}>Desfazer</button>
          )}
          <button
            type="button"
            className="ag-toast-close"
            onClick={() => setToast(null)}
            aria-label="Fechar aviso"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {arrastado && arrasto && (
        <div className="ag-chip-arrasto" style={{ left: Math.min(arrasto.x + 14, window.innerWidth - 240), top: arrasto.y + 14 }} aria-hidden="true">
          <strong>{arrastado.patient?.name || arrastado.title}</strong>
          <span>{arrasto.destino ? `${diaCurto(arrasto.destino.date)} · ${arrasto.destino.time}` : "Solte num dia ou horário"}</span>
        </div>
      )}

      {impressao && (
        <Janela titulo="Imprimir agenda" sub={tituloVisao} onClose={() => setImpressao(null)}>
          <div className="at-modal-body">
            <p className="field-hint">Sai o que está na tela, com os filtros escolhidos. Cancelados ficam de fora.</p>
            <label className="ag-check-row"><input type="checkbox" checked={impressao.telefone} onChange={(e) => setImpressao({ ...impressao, telefone: e.target.checked })} /><span>Mostrar o telefone</span></label>
            <label className="ag-check-row"><input type="checkbox" checked={impressao.observacoes} onChange={(e) => setImpressao({ ...impressao, observacoes: e.target.checked })} /><span>Mostrar as observações</span></label>
            <footer className="at-modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setImpressao(null)}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={imprimir}><Printer size={16} /> Imprimir</button>
            </footer>
          </div>
        </Janela>
      )}

      {errorMsg && (
        <div className="auth-error" role="alert">
          {errorMsg}
        </div>
      )}

      {/* ================= FAIXA DE SALA DE ESPERA AO VIVO ================= */}
      <section className="panel ag-waiting-panel" aria-label="Sala de espera ao vivo">
        <div className="ag-waiting-head">
          <div className="ag-waiting-title-group">
            <span className="ag-live-dot" aria-hidden="true" />
            <div>
              <h2 className="ag-waiting-title">{consultorio ? "Na clínica agora" : "Sala de Espera ao vivo"}</h2>
              <p className="ag-waiting-meta">
                <span className="mono">{waitingRoom.waitingCount}</span> aguardando ·{" "}
                <span className="mono">{waitingRoom.inProgressCount}</span> em consulta ·{" "}
                <span className="mono">{waitingRoom.upcomingCount}</span> próximos hoje
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn-ghost ag-refresh-btn"
            onClick={() => void loadAgenda(true)}
            disabled={refreshing}
          >
            <RefreshCw size={15} strokeWidth={1.9} className={refreshing ? "ag-spin" : ""} />
            <span>{refreshing ? "Atualizando" : "Atualizar"}</span>
          </button>
        </div>

        {waitingRoom.ordered.length === 0 ? (
          <div className="ag-waiting-empty">
            <Clock size={18} strokeWidth={1.8} />
            <span>
              {consultorio
                ? "Nenhum paciente aguardando agora."
                : "Nenhum paciente aguardando agora. Clique em qualquer horário livre abaixo para encaixar."}
            </span>
          </div>
        ) : (
          <div className="ag-waiting-strip">
            {waitingRoom.ordered.map((appt) => {
              const st = STATUS_META[appt.status] || STATUS_META.scheduled;
              const isBusy = busyId === appt.id;
              const pixPending = !consultorio && appt.depositCents > 0 && appt.depositStatus === "pending";
              const pixPaid = !consultorio && appt.depositCents > 0 && appt.depositStatus === "paid";

              return (
                <article key={appt.id} className={`ag-wait-item is-${appt.status}`}>
                  <div className="ag-wait-top">
                    <button
                      type="button"
                      className="ag-wait-patient-btn"
                      onClick={() => openDetailDrawer(appt)}
                    >
                      <span className="ag-wait-time mono">{appt.time}</span>
                      <span className="ag-wait-name">{appt.patient?.name || appt.title}</span>
                    </button>
                    <span className={`ag-pill is-${st.tone}`}>{st.label}</span>
                  </div>

                  <div className="ag-wait-sub">
                    <span>{appt.service?.name || appt.title}</span>
                    <span className="ag-sep">·</span>
                    <span>{appt.professional?.roomName || appt.professional?.name}</span>
                    {appt.checkedInAt && appt.status === "waiting" && (
                      <>
                        <span className="ag-sep">·</span>
                        <span className="mono">{minutesSinceIso(appt.checkedInAt)}</span>
                      </>
                    )}
                  </div>

                  <div className="ag-wait-flags">
                    {pixPaid && (
                      <span className="ag-flag is-ok">
                        <ShieldCheck size={13} strokeWidth={2} />
                        Pix pago
                      </span>
                    )}
                    {pixPending && (
                      <span className="ag-flag is-alerta">
                        <ShieldAlert size={13} strokeWidth={2} />
                        Pix {formatCurrency(appt.depositCents)}
                      </span>
                    )}
                    {appt.patient?.allergies && !/^(nenhuma|nao|não|sem alergia)/i.test(appt.patient.allergies.trim()) && (
                      <span className="ag-flag is-erro" title={appt.patient.allergies}>
                        <AlertTriangle size={13} strokeWidth={2} />
                        Alergia
                      </span>
                    )}
                  </div>

                  {consultorio ? (
                    <div className="ag-wait-actions">
                      <button type="button" className="ag-step-btn" onClick={() => openDetailDrawer(appt)}>
                        <Eye size={14} strokeWidth={2} />
                        <span>Ver detalhes</span>
                      </button>
                    </div>
                  ) : (
                  <div className="ag-wait-actions">
                    {(appt.status === "scheduled" || appt.status === "confirmed") && (
                      <>
                        <button
                          type="button"
                          className="ag-step-btn is-primary-step"
                          disabled={isBusy}
                          onClick={() => void runTransition(appt, "checkin")}
                        >
                          <UserCheck size={14} strokeWidth={2} />
                          <span>Chegou</span>
                        </button>
                        <button
                          type="button"
                          className="ag-step-btn is-danger-step"
                          disabled={isBusy}
                          onClick={() => void runTransition(appt, "no_show")}
                          title="Marcar falta"
                        >
                          <UserX size={14} strokeWidth={2} />
                          <span>Faltou</span>
                        </button>
                      </>
                    )}

                    {appt.status === "waiting" && (
                      <>
                        <button
                          type="button"
                          className="ag-step-btn is-primary-step"
                          disabled={isBusy}
                          onClick={() => void runTransition(appt, "in_progress")}
                        >
                          <Play size={14} strokeWidth={2} />
                          <span>Em consulta</span>
                        </button>
                      </>
                    )}

                    {appt.status === "in_progress" && (
                      <button
                        type="button"
                        className="ag-step-btn is-ok-step"
                        disabled={isBusy}
                        onClick={() => void runTransition(appt, "completed")}
                      >
                        <CheckCircle2 size={14} strokeWidth={2} />
                        <span>Concluído</span>
                      </button>
                    )}

                    {pixPending && (
                      <button
                        type="button"
                        className="ag-step-btn is-ok-step"
                        disabled={isBusy}
                        onClick={() => void runTransition(appt, "confirm_pix")}
                        title="Confirmar sinal Pix recebido"
                      >
                        <Check size={14} strokeWidth={2.2} />
                        <span>Baixar Pix</span>
                      </button>
                    )}
                  </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <FaixaDeDias dia={selectedDate} hoje={todayStr} professionalId={selectedProfId === "all" ? undefined : selectedProfId} versao={agendaData} onDia={setSelectedDate} />

      {/* ================= BARRA DE CONTROLE DA GRADE ================= */}
      <section className={`ag-toolbar${verFiltros ? " is-aberta" : ""}`} aria-label="Controles da agenda">
        <div className="ag-toolbar-group">
          <div className="ag-nav-cluster">
            <button
              type="button"
              className="ag-icon-btn"
              onClick={() => handleStepDate(-1)}
              aria-label={viewMode === "week" ? "Semana anterior" : viewMode === "month" ? "Mês anterior" : "Dia anterior"}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="ag-today-btn"
              onClick={() => setSelectedDate(todayStr)}
            >
              Hoje
            </button>
            <button
              type="button"
              className="ag-icon-btn"
              onClick={() => handleStepDate(1)}
              aria-label={viewMode === "week" ? "Próxima semana" : viewMode === "month" ? "Próximo mês" : "Próximo dia"}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <input
            type="date"
            className="ag-date-input mono"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDate(e.target.value);
            }}
            aria-label="Escolher data da agenda"
          />

          <div className="ag-segmented" role="tablist" aria-label="Modo de visualização" data-ajuda="visoes">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              className={`ag-seg-btn ${viewMode === "list" ? "is-active" : ""}`}
              onClick={() => mudarVisao("list")}
            >
              Lista
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "day"}
              className={`ag-seg-btn ${viewMode === "day" ? "is-active" : ""}`}
              onClick={() => mudarVisao("day")}
            >
              Dia
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "week"}
              className={`ag-seg-btn ${viewMode === "week" ? "is-active" : ""}`}
              onClick={() => mudarVisao("week")}
            >
              Semana
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "month"}
              className={`ag-seg-btn ${viewMode === "month" ? "is-active" : ""}`}
              onClick={() => mudarVisao("month")}
            >
              Mês
            </button>
          </div>
        </div>

        <button type="button" className="btn btn-ghost btn-sm ag-filtros-btn" aria-expanded={verFiltros} onClick={() => setVerFiltros(!verFiltros)}>
          <Search size={15} /> {verFiltros ? "Esconder filtros" : "Buscar, filtrar, imprimir ou mudar a data"}
          {!verFiltros && (quickFilter !== "all" || searchQuery.trim() || (selectedProfId !== "all" && selectedProfId !== initialProfessionalId)) ? " (filtro ligado)" : ""}
        </button>

        <div className="ag-toolbar-group ag-toolbar-filters">
          <div className="ag-search-wrap">
            <Search size={15} className="ag-search-icon" />
            <input
              type="search"
              className="ag-search-input"
              placeholder="Buscar paciente ou procedimento..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="ag-select"
            value={selectedProfId}
            onChange={(e) => setSelectedProfId(e.target.value)}
            aria-label="Filtrar por profissional"
          >
            <option value="all">Todos os profissionais ({professionals.length})</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="ag-filter-chips">
            {[
              { id: "all", label: "Todos" },
              { id: "risk", label: `Risco (${metrics.riskCount})` },
              { id: "pending_pix", label: `Pix pendente (${metrics.pixPendingCount})` },
              { id: "waiting", label: "Na clínica" },
            ]
              .filter((chip) => !consultorio || chip.id === "all" || chip.id === "waiting")
              .map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`ag-chip ${quickFilter === chip.id ? "is-active" : ""}`}
                onClick={() => setQuickFilter(chip.id as QuickFilter)}
              >
                {chip.label}
              </button>
            ))}
          <button type="button" className="btn btn-secondary btn-sm ag-imprimir" onClick={() => setImpressao({ telefone: false, observacoes: false })}>
            <Printer size={15} /> Imprimir
          </button>
          </div>
        </div>
      </section>

      {/* ================= ESTRUTURA DOMINANTE: GRADE HORARIA DIA / SEMANA ================= */}
      {loading && !agendaData ? (
        <div className="panel ag-loading-state">
          <CalendarClock size={22} strokeWidth={1.8} />
          <p className="panel-title">Carregando grade de horários...</p>
          <p className="panel-sub">Sincronizando profissionais, sinais Pix e sala de espera.</p>
        </div>
      ) : viewMode === "list" ? (
        listaDoDia
      ) : viewMode === "day" ? (
        <section className="panel ag-grid-shell" aria-label="Grade horária do dia por profissional">
          {visibleProfessionals.length === 0 ? (
            <div className="ag-empty-grid">
              <Calendar size={22} strokeWidth={1.8} />
              <p>Nenhum profissional ativo cadastrado nesta clínica.</p>
            </div>
          ) : (
            <>
              {/* Grade Desktop/Tablet */}
              <div className="ag-day-scroll">
                <div
                  className="ag-day-grid"
                  style={{
                    gridTemplateColumns: `68px ${visibleProfessionals.map((p) => `minmax(${Math.max(260, maxLanesFor(p.id) * 190)}px, 1fr)`).join(" ")}`,
                  }}
                >
                  <div className="ag-corner-cell mono">Hora</div>
                  {visibleProfessionals.map((prof) => {
                    const profAppts = filteredAppointments.filter(
                      (a) =>
                        a.professionalId === prof.id &&
                        a.kind !== "block" &&
                        a.status !== "cancelled",
                    );
                    const paidCount = profAppts.filter((a) => a.depositStatus === "paid").length;
                    return (
                      <div key={prof.id} className="ag-prof-head">
                        <div className="ag-prof-head-top">
                          <strong className="ag-prof-name">{prof.name}</strong>
                          <span className="ag-prof-count mono">{profAppts.length}</span>
                        </div>
                        <div className="ag-prof-meta">
                          <span>{prof.roomName || prof.role || prof.specialty || "Consultório"}</span>
                          {profAppts.length > 0 && (
                            <span className="ag-prof-shield mono">
                              {paidCount}/{profAppts.length} Pix
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  <div
                    className="ag-time-rail"
                    style={{ height: `${HOURS.length * HOUR_HEIGHT}px` }}
                  >
                    {HOURS.map((h) => (
                      <div key={h} className="ag-time-tick" style={{ height: `${HOUR_HEIGHT}px` }}>
                        <span className="mono">{String(h).padStart(2, "0")}:00</span>
                      </div>
                    ))}
                  </div>

                  {visibleProfessionals.map((prof) => {
                    const colAppts = filteredAppointments.filter(
                      (a) => a.professionalId === prof.id && a.date === selectedDate,
                    );

                    return (
                      <div
                        key={prof.id}
                        className="ag-prof-col"
                        style={{ height: `${HOURS.length * HOUR_HEIGHT}px` }}
                        data-solta-dia={selectedDate}
                        data-solta-prof={prof.id}
                        data-solta-hora={START_HOUR}
                      >
                        {arrastado && arrasto?.destino?.professionalId === prof.id && (
                          <div className="ag-alvo" style={{ top: `${((minutos(arrasto.destino.time) - START_HOUR * 60) / 60) * HOUR_HEIGHT + 2}px`, height: `${Math.max(26, (arrastado.durationMin / 60) * HOUR_HEIGHT - 4)}px` }} />
                        )}
                        {HOURS.map((h) => {
                          const slotTime = `${String(h).padStart(2, "0")}:00`;
                          return (
                            <button
                              key={h}
                              type="button"
                              className="ag-hour-slot"
                              style={{ height: `${HOUR_HEIGHT}px` }}
                              disabled={consultorio}
                              onClick={() =>
                                openCreateDrawer("create", {
                                  professionalId: prof.id,
                                  date: selectedDate,
                                  time: slotTime,
                                })
                              }
                              aria-label={`Novo encaixe com ${prof.name} às ${slotTime}`}
                            >
                              <span className="ag-slot-hint">
                                <Plus size={13} />
                                {slotTime}
                              </span>
                            </button>
                          );
                        })}

                        {selectedDate === todayStr && nowLineTopPx !== null && (
                          <div
                            className="ag-now-line"
                            style={{ top: `${nowLineTopPx}px` }}
                            aria-hidden="true"
                          />
                        )}

                        {colAppts.map((appt) => {
                          const isBlock = appt.kind === "block" || appt.status === "blocked";
                          const risk = isNoShowRisk(appt);
                          const st = STATUS_META[appt.status] || STATUS_META.scheduled;
                          const pixPaid = appt.depositCents > 0 && appt.depositStatus === "paid";
                          const pixPending =
                            appt.depositCents > 0 && appt.depositStatus === "pending";

                          // Horário curto: hora e nome na mesma linha, para o nome do paciente nunca sumir.
                          const compact = parseFloat(String(computeCardStyle(appt).height)) < 66;
                          const nome = isBlock ? appt.title : appt.patient?.name || appt.title;
                          const servico = isBlock ? appt.notes || "Horário indisponível" : appt.service?.name || KIND_LABELS[appt.kind];

                          return (
                            <button
                              key={appt.id}
                              type="button"
                              className={`ag-event-card is-${appt.status} ${isBlock ? "is-block" : ""} ${risk ? "has-risk" : ""} ${compact ? "is-compact" : ""}${arrasto?.id === appt.id ? " is-arrastado" : ""}`}
                              style={{ ...computeCardStyle(appt), ...corDe(appt) }}
                              {...propsDe(appt, () => openDetailDrawer(appt))}
                              title={`${appt.time} · ${appt.durationMin} min · ${nome}${servico ? ` · ${servico}` : ""}`}
                            >
                              <div className="ag-event-top">
                                <span className="ag-event-time mono">
                                  {compact ? appt.time : `${appt.time} · ${appt.durationMin}m`}
                                </span>
                                {compact && <strong className="ag-event-title">{nome}</strong>}
                                <span className="ag-event-badges">
                                  {isBlock ? (
                                    <span className="ag-mini-badge is-neutral">
                                      <Lock size={11} /> Bloqueio
                                    </span>
                                  ) : (
                                    <>
                                      {!consultorio && pixPaid && (
                                        <span className="ag-mini-badge is-ok" title="Sinal Pix pago">
                                          <ShieldCheck size={11} /> Pix
                                        </span>
                                      )}
                                      {!consultorio && pixPending && (
                                        <span
                                          className="ag-mini-badge is-alerta"
                                          title="Sinal Pix pendente"
                                        >
                                          <ShieldAlert size={11} /> Pix pend.
                                        </span>
                                      )}
                                      {!consultorio && risk && !pixPending && (
                                        <span
                                          className="ag-mini-badge is-erro"
                                          title="Sem confirmação"
                                        >
                                          Risco
                                        </span>
                                      )}
                                    </>
                                  )}
                                </span>
                              </div>

                              {!compact && <strong className="ag-event-title">{nome}</strong>}

                              <div className="ag-event-meta">
                                <span>{servico}</span>
                                {!isBlock && (
                                  <span className={`ag-status-dot is-${st.tone}`}>{st.label}</span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>

            </>
          )}
        </section>
      ) : viewMode === "month" ? (
        /* ================= VISAO MES (CALENDARIO) ================= */
        <>
        <section className="panel ag-month" aria-label="Calendário do mês">
          <p className="ag-month-total">{noMes} {noMes === 1 ? "agendamento" : "agendamentos"} no mês</p>
          <div className="ag-month-dows" aria-hidden="true">
            {WEEKDAY_SHORT.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="ag-month-grid">
            {monthGrid.map((dayStr) => {
              const inMonth = dayStr.slice(0, 7) === selectedDate.slice(0, 7);
              const isToday = dayStr === todayStr;
              const dayAppts = filteredAppointments
                .filter((a) => a.date === dayStr && a.kind !== "block" && a.status !== "cancelled")
                .sort((a, b) => a.time.localeCompare(b.time));
              const busyPct = Math.min(100, Math.round((dayAppts.length / Math.max(1, visibleProfessionals.length * 10)) * 100));
              return (
                <button
                  key={dayStr}
                  type="button"
                  className={`ag-month-cell${inMonth ? "" : " is-out"}${isToday ? " is-today" : ""}${dayStr === selectedDate ? " is-sel" : ""}`}
                  onClick={() => setSelectedDate(dayStr)}
                  aria-label={`${formatDayHeadline(dayStr, todayStr)}: ${dayAppts.length} consulta(s)`}
                >
                  <span className="ag-month-top">
                    <strong className="mono">{Number(dayStr.slice(8))}</strong>
                    {dayAppts.length > 0 && <span className="ag-month-count">{dayAppts.length}</span>}
                  </span>
                  <span className="ag-month-list">
                    {dayAppts.slice(0, 3).map((a) => (
                      <span key={a.id} className={`ag-month-item is-${a.status}`}>
                        <b className="mono">{a.time}</b> {(a.patient?.name || a.title || "").split(" ")[0]}
                      </span>
                    ))}
                    {dayAppts.length > 3 && <span className="ag-month-more">+{dayAppts.length - 3} mais</span>}
                  </span>
                  {dayAppts.length > 0 && (
                    <span className="ag-month-bar" aria-hidden="true">
                      <i style={{ width: `${Math.max(8, busyPct)}%` }} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
        {listaDoDia}
        </>
      ) : (
        /* ================= VISAO SEMANA (DOM A SAB) ================= */
        <section className="panel ag-week-shell" aria-label="Grade semanal de agendamentos">
          <div className="ag-week-grid">
            {weekDays.map((dayStr) => {
              const chip = formatDayChip(dayStr);
              const dayAppts = filteredAppointments.filter((a) => a.date === dayStr);
              const activeDay = dayAppts.filter(
                (a) => a.kind !== "block" && a.status !== "cancelled",
              );
              const dayRisk = activeDay.filter(isNoShowRisk).length;
              const isToday = dayStr === todayStr;

              return (
                <div key={dayStr} className={`ag-week-col ${isToday ? "is-today" : ""}${arrasto?.destino?.date === dayStr ? " is-alvo" : ""}`} data-solta-dia={dayStr}>
                  <div className="ag-week-col-head">
                    <button
                      type="button"
                      className="ag-week-day-btn"
                      onClick={() => {
                        setSelectedDate(dayStr);
                        setViewMode("day");
                      }}
                    >
                      <span className="ag-week-dow">{chip.dow}</span>
                      <strong className="ag-week-num mono">{chip.day}</strong>
                      <span className="ag-week-month">{chip.month}</span>
                    </button>
                    <div className="ag-week-head-right">
                      <span className="ag-week-count mono" title={`${activeDay.length} atendimento(s)`}>{activeDay.length}</span>
                      {!consultorio && dayRisk > 0 && (
                        <span className="ag-mini-badge is-alerta" title="Horários em risco">
                          {dayRisk} risco
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="ag-week-items">
                    {dayAppts.length === 0 ? (
                      <p className="ag-week-free">{consultorio ? "Sem consultas" : "Dia livre"}</p>
                    ) : (
                      dayAppts.map((appt) => {
                        const isBlock = appt.kind === "block" || appt.status === "blocked";
                        const risk = isNoShowRisk(appt);
                        const pixPaid = !consultorio && appt.depositCents > 0 && appt.depositStatus === "paid";
                        const pixPending =
                          !consultorio && appt.depositCents > 0 && appt.depositStatus === "pending";
                        const st = STATUS_META[appt.status] || STATUS_META.scheduled;
                        return (
                          <button
                            key={appt.id}
                            type="button"
                            className={`ag-week-card is-${appt.status} ${isBlock ? "is-block" : ""} ${risk && !consultorio ? "has-risk" : ""}${arrasto?.id === appt.id ? " is-arrastado" : ""}`}
                            style={corDe(appt)}
                            {...propsDe(appt, () => openDetailDrawer(appt))}
                          >
                            <div className="ag-week-card-top">
                              <span className="mono ag-week-time">{appt.time}</span>
                              <span className="ag-week-icons">
                                {pixPaid && <ShieldCheck size={13} className="ag-ok-txt" aria-label="Sinal Pix pago" />}
                                {pixPending && <ShieldAlert size={13} className="ag-risk-txt" aria-label="Sinal Pix pendente" />}
                                {isBlock && <Lock size={12} />}
                              </span>
                            </div>
                            <strong className="ag-week-patient">
                              {isBlock ? appt.title : appt.patient?.name || appt.title}
                            </strong>
                            {!isBlock && <span className={`ag-week-status is-${st.tone}`}>{st.label}</span>}
                            {selectedProfId === "all" && <span className="ag-week-prof">{appt.professional?.name}</span>}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {!consultorio && (
                    <button
                      type="button"
                      className="ag-week-add-foot"
                      onClick={() => openCreateDrawer("create", { date: dayStr, time: dayAppts.length ? "10:00" : "09:00" })}
                    >
                      <Plus size={14} />
                      <span>Novo</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ================= GAVETA LATERAL (CRIAR / BLOQUEAR / DETALHES) ================= */}
      {drawerMode && (
        <div
          className="ag-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={
            drawerMode === "create"
              ? "Novo encaixe ou agendamento"
              : drawerMode === "block"
                ? "Bloqueio de horário"
                : "Detalhes do horário"
          }
        >
          <button
            type="button"
            className="ag-drawer-scrim"
            aria-label="Fechar gaveta"
            onClick={() => setDrawerMode(null)}
          />
          <aside className="ag-drawer">
            <div className="ag-drawer-head">
              <div>
                <span className="eyebrow">
                  {drawerMode === "detail"
                    ? activeAppointment?.kind === "block"
                      ? "Bloqueio de agenda"
                      : `${KIND_LABELS[activeAppointment?.kind || "consultation"]} · ${activeAppointment?.date ? formatDateBr(activeAppointment.date) : ""}`
                    : drawerMode === "block"
                      ? "Travar agenda"
                      : "Agendamento manual"}
                </span>
                <h2 className="ag-drawer-title">
                  {drawerMode === "detail"
                    ? activeAppointment?.kind === "block"
                      ? activeAppointment.title
                      : activeAppointment?.patient?.name || activeAppointment?.title
                    : drawerMode === "block"
                      ? "Bloquear horário"
                      : "Novo agendamento"}
                </h2>
              </div>
              <button
                type="button"
                className="ag-icon-btn"
                onClick={() => setDrawerMode(null)}
                aria-label="Fechar gaveta"
              >
                <X size={18} />
              </button>
            </div>

            {(drawerMode === "create" || drawerMode === "block") && (
              <div className="ag-drawer-body">
                {!createdResult ? (
                  <>
                    <div className="ag-drawer-switch">
                      <button
                        type="button"
                        className={`ag-seg-btn ${drawerMode === "create" ? "is-active" : ""}`}
                        onClick={() =>
                          openCreateDrawer("create", {
                            professionalId: formProfId,
                            date: formDate,
                            time: formTime,
                          })
                        }
                      >
                        <UserPlus size={15} />
                        <span>Encaixe / Consulta</span>
                      </button>
                      <button
                        type="button"
                        className={`ag-seg-btn ${drawerMode === "block" ? "is-active" : ""}`}
                        onClick={() =>
                          openCreateDrawer("block", {
                            professionalId: formProfId,
                            date: formDate,
                            time: formTime,
                          })
                        }
                      >
                        <Lock size={15} />
                        <span>Bloqueio</span>
                      </button>
                    </div>

                    {formError && (
                      <div className="ag-form-alert" role="alert">
                        <AlertTriangle size={16} />
                        <div>
                          <p>{formError}</p>
                          {conflictOffer && (
                            <button
                              type="button"
                              className="ag-force-btn"
                              disabled={formSubmitting}
                              onClick={(ev) => void handleSubmitCreate(ev, true)}
                            >
                              <Sparkles size={14} />
                              <span>Forçar encaixe neste horário mesmo assim</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <form className="ag-form" onSubmit={(e) => void handleSubmitCreate(e, false)}>
                      {drawerMode === "create" && (
                        <>
                          <div className="ag-field">
                            <div className="ag-field-row-head">
                              <label className="field-label">Paciente</label>
                              <div className="ag-inline-toggle">
                                <button
                                  type="button"
                                  className={patientMode === "existing" ? "is-active" : ""}
                                  onClick={() => setPatientMode("existing")}
                                >
                                  Já cadastrado
                                </button>
                                <button
                                  type="button"
                                  className={patientMode === "new" ? "is-active" : ""}
                                  onClick={() => setPatientMode("new")}
                                >
                                  Novo paciente
                                </button>
                              </div>
                            </div>

                            {patientMode === "existing" ? (
                              <div className="ag-patient-picker">
                                <input
                                  type="search"
                                  className="input"
                                  placeholder="Filtrar paciente por nome ou telefone..."
                                  value={patientSearch}
                                  onChange={(e) => setPatientSearch(e.target.value)}
                                />
                                <div className="ag-patient-list">
                                  {filteredPatientsPicker.map((p) => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      className={`ag-patient-opt ${formPatientId === p.id ? "is-selected" : ""}`}
                                      onClick={() => setFormPatientId(p.id)}
                                    >
                                      <span>
                                        <strong>{p.name}</strong>
                                        <small className="mono">{p.phone}</small>
                                      </span>
                                      {formPatientId === p.id && <Check size={15} />}
                                    </button>
                                  ))}
                                  {filteredPatientsPicker.length === 0 && (
                                    <p className="ag-picker-empty">
                                      Nenhum paciente encontrado. Use "Novo paciente" acima.
                                    </p>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="ag-new-patient-grid">
                                <input
                                  type="text"
                                  className="input"
                                  placeholder="Nome completo do paciente"
                                  value={formPatientName}
                                  onChange={(e) => setFormPatientName(e.target.value)}
                                  required
                                />
                                <input
                                  type="tel"
                                  className="input mono"
                                  placeholder="WhatsApp com DDD (ex: 11999990000)"
                                  value={formPatientPhone}
                                  onChange={(e) => setFormPatientPhone(e.target.value)}
                                  required={foneObrigatorio}
                                />
                                <input
                                  type="email"
                                  className="input"
                                  placeholder="E-mail (opcional)"
                                  value={formPatientEmail}
                                  onChange={(e) => setFormPatientEmail(e.target.value)}
                                />
                                <AvisoParecido nome={formPatientName} telefone={formPatientPhone} textoUsar="Usar este" onUsar={(p) => { setPatientMode("existing"); setFormPatientId(p.id); setFormPatientName(p.name); setFormPatientPhone(p.phone); setPatientSearch(p.name); }} />
                              </div>
                            )}
                          </div>

                          <div className="ag-form-2col">
                            <div className="ag-field">
                              <label className="field-label" htmlFor="ag-kind">
                                Tipo
                              </label>
                              <select
                                id="ag-kind"
                                className="input"
                                value={formKind}
                                onChange={(e) => setFormKind(e.target.value as AppointmentKind)}
                              >
                                <option value="consultation">Consulta</option>
                                <option value="fit_in">Encaixe</option>
                                <option value="return">Retorno</option>
                              </select>
                            </div>

                            <div className="ag-field">
                              <label className="field-label" htmlFor="ag-prof">
                                Profissional
                              </label>
                              <select
                                id="ag-prof"
                                className="input"
                                value={formProfId}
                                onChange={(e) => setFormProfId(e.target.value)}
                                required
                              >
                                {professionals.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="ag-field">
                            <label className="field-label" htmlFor="ag-service">
                              Procedimento / Serviço
                            </label>
                            <select
                              id="ag-service"
                              className="input"
                              value={formServiceId}
                              onChange={(e) => handleSelectServiceInForm(e.target.value)}
                            >
                              <option value="">Personalizado</option>
                              {services.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} · {s.durationMin} min · {formatCurrency(s.priceCents)}
                                </option>
                              ))}
                            </select>
                          </div>
                          {(temSala || temEquip) && (
                            <div className="ag-form-2col">
                              {([["sala", "Sala", temSala, formRoomId, setFormRoomId], ["equipamento", "Equipamento", temEquip, formEquipId, setFormEquipId]] as const).map(([kind, rotulo, tem, valor, mudar]) => tem && (
                                <div className="ag-field" key={kind}>
                                  <label className="field-label" htmlFor={`ag-${kind}`}>{rotulo}</label>
                                  <select id={`ag-${kind}`} className="input" value={valor} onChange={(e) => mudar(e.target.value)}>
                                    <option value="">Não usar</option>
                                    {recursos.filter((r) => r.kind === kind && r.active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                                  </select>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}

                      {drawerMode === "create" && services.length > 0 && (
                        <div className="ag-field">
                          {formExtras.map((x, i) => (
                            <fieldset key={x.key} className="agx">
                              <legend>{i + 2}º serviço · começa às {horaDe((minutos(formTime || "00:00") + formDuration + formExtras.slice(0, i).reduce((s, y) => s + y.durationMin, 0)) % 1440)}</legend>
                              <button type="button" className="ag-icon-btn" aria-label={`Tirar o ${i + 2}º serviço`} onClick={() => setFormExtras((xs) => xs.filter((y) => y.key !== x.key))}><X size={16} /></button>
                              <select
                                className="input"
                                aria-label={`${i + 2}º serviço`}
                                value={x.serviceId}
                                onChange={(e) => {
                                  const s = services.find((y) => y.id === e.target.value);
                                  if (s) mudarExtra(x.key, { serviceId: s.id, durationMin: s.durationMin, preco: String(s.priceCents / 100) });
                                }}
                              >
                                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                              </select>
                              <select className="input" aria-label={`Profissional do ${i + 2}º serviço`} value={x.professionalId} onChange={(e) => mudarExtra(x.key, { professionalId: e.target.value })}>
                                {professionals.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                              </select>
                              <label className="agx-num"><span>Minutos</span><input className="input mono" type="number" min="10" max="480" step="5" value={x.durationMin} onChange={(e) => mudarExtra(x.key, { durationMin: Math.min(480, Number(e.target.value) || 0) })} /></label>
                              <label className="agx-num"><span>Valor (R$)</span><input className="input mono" type="number" min="0" step="0.01" value={x.preco} onChange={(e) => mudarExtra(x.key, { preco: e.target.value })} /></label>
                            </fieldset>
                          ))}
                          {formExtras.length < 5 && (
                            <button type="button" className="btn btn-secondary btn-sm agx-mais" onClick={adicionarServico}><Plus size={14} /> Outro serviço em seguida</button>
                          )}
                          {formExtras.length > 0 && (
                            <p className="field-hint">
                              Visita das {formTime} às {horaDe((minutos(formTime || "00:00") + duracaoVisita) % 1440)}, total de {formatCurrency(reaisParaCentavos(formPriceReais) + formExtras.reduce((s, x) => s + reaisParaCentavos(x.preco), 0))}. O sinal fica no primeiro serviço.
                            </p>
                          )}
                        </div>
                      )}

                      {drawerMode === "block" && (
                        <>
                          <div className="ag-field">
                            <label className="field-label" htmlFor="ag-block-prof">
                              Profissional
                            </label>
                            <select
                              id="ag-block-prof"
                              className="input"
                              value={formProfId}
                              onChange={(e) => setFormProfId(e.target.value)}
                              required
                            >
                              {professionals.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="ag-field">
                            <label className="field-label" htmlFor="ag-block-title">
                              Motivo do bloqueio
                            </label>
                            <div className="ag-preset-chips">
                              {BLOCK_PRESETS.map((pr) => (
                                <button
                                  key={pr.label}
                                  type="button"
                                  className={`ag-chip ${formTitle === pr.label ? "is-active" : ""}`}
                                  onClick={() => {
                                    setFormTitle(pr.label);
                                    setFormDuration(pr.durationMin);
                                  }}
                                >
                                  {pr.label}
                                </button>
                              ))}
                            </div>
                            <input
                              id="ag-block-title"
                              type="text"
                              className="input"
                              placeholder="Ex: Almoço, Congresso, Manutenção"
                              value={formTitle}
                              onChange={(e) => setFormTitle(e.target.value)}
                              required
                            />
                          </div>
                        </>
                      )}

                      <div className="ag-form-3col">
                        <div className="ag-field">
                          <label className="field-label" htmlFor="ag-date">
                            Data
                          </label>
                          <input
                            id="ag-date"
                            type="date"
                            className="input mono"
                            value={formDate}
                            onChange={(e) => setFormDate(e.target.value)}
                            required
                          />
                        </div>
                        <div className="ag-field">
                          <label className="field-label" htmlFor="ag-time">
                            Horário
                          </label>
                          <input
                            id="ag-time"
                            type="time"
                            className="input mono"
                            value={formTime}
                            onChange={(e) => { horaAuto.current = false; setFormTime(e.target.value); }}
                            required
                          />
                        </div>
                        <div className="ag-field">
                          <label className="field-label" htmlFor="ag-dur">
                            Duração (min)
                          </label>
                          <select
                            id="ag-dur"
                            className="input mono"
                            value={formDuration}
                            onChange={(e) => setFormDuration(Number(e.target.value))}
                          >
                            {[...new Set([15, 30, 45, 60, 90, 120, 180, 240, 480, formDuration])].sort((a, b) => a - b).map((m) => (
                              <option key={m} value={m}>
                                {m} min
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {drawerMode === "create" && sugeridos.length > 0 && (
                        <div className="ag-field">
                          <span className="field-label">Horários livres neste dia</span>
                          <div className="ag-sugeridos" role="group" aria-label="Horários livres neste dia">
                            {sugeridos.map((h) => (
                              <button key={h} type="button" className={`ag-chip${formTime === h ? " is-active" : ""}`} aria-pressed={formTime === h} onClick={() => { horaAuto.current = false; setFormTime(h); }}>
                                {h}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <Repeticao
                        key={formVez}
                        inicio={{ date: formDate, time: formTime }}
                        chave={JSON.stringify(servicosDoForm().map((s) => ({ ...s, title: "", priceCents: 0 })))}
                        forcar={formAllowOverlap}
                        conferir={(datas) => api.admin.conferirSerie({ kind: drawerMode === "block" ? "block" : formKind, servicos: servicosDoForm(), ocorrencias: datas }).then((r) => r.datas)}
                        onMudar={setFormDatas}
                      />

                      {drawerMode === "create" && (
                        <>
                          <div className="ag-form-2col">
                            <div className="ag-field">
                              <label className="field-label" htmlFor="ag-price">
                                Valor (R$)
                              </label>
                              <input
                                id="ag-price"
                                type="number"
                                min="0"
                                step="0.01"
                                className="input mono"
                                value={formPriceReais}
                                onChange={(e) => setFormPriceReais(e.target.value)}
                              />
                            </div>
                            <div className="ag-field">
                              <label className="field-label" htmlFor="ag-deposit">
                                Sinal Pix (R$)
                              </label>
                              <input
                                id="ag-deposit"
                                type="number"
                                min="0"
                                step="0.01"
                                className="input mono"
                                value={formDepositReais}
                                onChange={(e) => setFormDepositReais(e.target.value)}
                              />
                            </div>
                          </div>

                          <label className="ag-check-row">
                            <input
                              type="checkbox"
                              checked={formDepositPaid}
                              onChange={(e) => setFormDepositPaid(e.target.checked)}
                            />
                            <span>Sinal Pix já recebido (marca horário como Confirmado)</span>
                          </label>

                          <label className="ag-check-row">
                            <input type="checkbox" checked={formConfirmed || formDepositPaid} disabled={formDepositPaid} onChange={(e) => setFormConfirmed(e.target.checked)} />
                            <span>Paciente já confirmou presença</span>
                          </label>

                          <label className="ag-check-row">
                            <input
                              type="checkbox"
                              checked={formAllowOverlap}
                              onChange={(e) => setFormAllowOverlap(e.target.checked)}
                            />
                            <span>Permitir encaixe sobreposto se o horário já tiver consulta</span>
                          </label>

                          <div className="ag-field">
                            <label className="field-label" htmlFor="ag-complaint">
                              Queixa principal (opcional)
                            </label>
                            <input
                              id="ag-complaint"
                              type="text"
                              className="input"
                              placeholder="Ex: Linhas da testa, manchas, retorno..."
                              value={formComplaint}
                              onChange={(e) => setFormComplaint(e.target.value)}
                            />
                          </div>
                        </>
                      )}

                      <div className="ag-field">
                        <label className="field-label" htmlFor="ag-notes">
                          Observações internas
                        </label>
                        <textarea
                          id="ag-notes"
                          rows={2}
                          className="input ag-textarea"
                          placeholder="Notas rápidas para a recepção ou profissional..."
                          value={formNotes}
                          onChange={(e) => setFormNotes(e.target.value)}
                        />
                      </div>

                      <div className="ag-drawer-foot">
                        <button
                          type="button"
                          className="btn-secondary ag-btn-h44"
                          onClick={() => setDrawerMode(null)}
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="btn-primary ag-btn-h44"
                          disabled={formSubmitting}
                        >
                          {formSubmitting
                            ? "Salvando..."
                            : drawerMode === "block"
                              ? "Salvar bloqueio"
                              : "Salvar agendamento"}
                        </button>
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="ag-created-card">
                    <div className="ag-created-badge">
                      <CheckCircle2 size={20} />
                      <div>
                        <strong>Agendamento gravado na agenda</strong>
                        <p>
                          {createdResult.appointment.patient?.name} ·{" "}
                          {formatDateBr(createdResult.appointment.date)} às{" "}
                          <span className="mono">{createdResult.appointment.time}</span>
                        </p>
                        {(createdResult.criados || 1) > 1 && (
                          <p>
                            {createdResult.criados} horários marcados{(createdResult.datas || 1) > 1 ? `, em ${createdResult.datas} datas` : " na mesma visita"}.
                          </p>
                        )}
                      </div>
                    </div>

                    {createdResult.pix?.qrDataUrl && (
                      <div className="ag-pix-box">
                        <img
                          src={createdResult.pix.qrDataUrl}
                          alt="QR Code Pix do sinal"
                          width={120}
                          height={120}
                          className="ag-pix-qr"
                        />
                        <div className="ag-pix-info">
                          <span className="eyebrow">Sinal Pix gerado</span>
                          <strong className="mono">
                            {formatCurrency(createdResult.appointment.depositCents)}
                          </strong>
                          <button
                            type="button"
                            className="btn-secondary ag-btn-h44"
                            onClick={() =>
                              void handleCopy("new_pix", createdResult.pix?.payload || "")
                            }
                          >
                            {copiedKey === "new_pix" ? <Check size={15} /> : <Copy size={15} />}
                            <span>
                              {copiedKey === "new_pix" ? "Pix copiado" : "Copiar Pix Copia e Cola"}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="ag-created-links">
                      {createdResult.appointment.whatsappConfirmUrl && (
                        <a
                          href={createdResult.appointment.whatsappConfirmUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-primary ag-btn-h44"
                        >
                          <MessageCircle size={16} />
                          <span>Enviar confirmação no WhatsApp</span>
                        </a>
                      )}
                      {createdResult.appointment.confirmUrl && (
                        <button
                          type="button"
                          className="btn-secondary ag-btn-h44"
                          onClick={() =>
                            void handleCopy("new_cnf", createdResult.appointment.confirmUrl || "")
                          }
                        >
                          {copiedKey === "new_cnf" ? <Check size={15} /> : <Copy size={15} />}
                          <span>
                            {copiedKey === "new_cnf"
                              ? "Link copiado"
                              : "Copiar link 1-clique (/confirmar)"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ghost ag-btn-h44"
                        onClick={() => setDrawerMode(null)}
                      >
                        Voltar para a grade
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {drawerMode === "detail" && activeAppointment && (
              <div className="ag-drawer-body">
                {(() => {
                  const appt = activeAppointment;
                  const isBlock = appt.kind === "block" || appt.status === "blocked";
                  const st = STATUS_META[appt.status] || STATUS_META.scheduled;
                  const isBusy = busyId === appt.id;
                  const pixPending = appt.depositCents > 0 && appt.depositStatus === "pending";
                  const pixPaid = appt.depositCents > 0 && appt.depositStatus === "paid";

                  return (
                    <>
                      <div className="ag-detail-summary">
                        <span className={`ag-pill is-${st.tone}`}>{st.label}</span>
                        <span className="mono ag-detail-when">
                          {formatDateBr(appt.date)} · {appt.time} ({appt.durationMin} min)
                        </span>
                      </div>

                      {appt.patient?.allergies && (
                        <div className="ag-allergy-banner" role="alert">
                          <AlertTriangle size={16} />
                          <div>
                            <strong>Alerta de alergia</strong>
                            <p>{appt.patient.allergies}</p>
                          </div>
                        </div>
                      )}

                      {grupo && (grupo.visita.length > 1 || grupo.serie) && (
                        <div className="agg">
                          {grupo.serie && <p><strong>Repetição {grupo.serie.posicao} de {grupo.serie.total}</strong></p>}
                          {grupo.visita.length > 1 && (
                            <>
                              <p><strong>Visita com {grupo.visita.length} serviços</strong></p>
                              <ul>
                                {grupo.visita.map((v) => (
                                  <li key={v.id} className={v.id === appt.id ? "is-este" : ""}>
                                    <span className="mono">{v.time}</span> {v.title} · {v.professionalName}{v.status === "cancelled" ? " (cancelado)" : ""}
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                          {!consultorio && ["scheduled", "confirmed", "blocked"].includes(appt.status) && (
                            <div className="agg-acoes">
                              {grupo.visita.length > 1 && <button type="button" className="btn btn-secondary btn-sm" disabled={isBusy} onClick={() => void cancelarGrupo(appt, "visita")}>Cancelar a visita toda</button>}
                              {grupo.serie && grupo.serie.proximas > 1 && <button type="button" className="btn btn-secondary btn-sm" disabled={isBusy} onClick={() => void cancelarGrupo(appt, "proximos")}>Cancelar este e os próximos</button>}
                            </div>
                          )}
                        </div>
                      )}

                      <dl className="ag-detail-dl">
                        <div>
                          <dt>Profissional</dt>
                          <dd>
                            {appt.professional?.name}
                            {appt.professional?.roomName ? ` · ${appt.professional.roomName}` : ""}
                          </dd>
                        </div>
                        {!isBlock && (
                          <>
                            <div>
                              <dt>Procedimento</dt>
                              <dd>{appt.service?.name || appt.title}</dd>
                            </div>
                            {([["sala", "Sala", temSala, appt.roomId, "roomId"], ["equipamento", "Equipamento", temEquip, appt.equipmentId, "equipmentId"]] as const).map(([kind, rotulo, tem, valor, campo]) => (tem || valor) && (
                              <div key={kind}>
                                <dt>{rotulo}</dt>
                                <dd>
                                  {consultorio ? nomeRecurso(valor) || "Não usa" : (
                                    <select
                                      className="select ag-payer"
                                      value={valor || ""}
                                      disabled={isBusy}
                                      aria-label={rotulo}
                                      onChange={async (e) => {
                                        const novo = e.target.value || null;
                                        const gravar = (allowOverlap: boolean) => api.admin.updateAppointment(appt.id, { [campo]: novo, allowOverlap });
                                        setBusyId(appt.id);
                                        try {
                                          const r = await gravar(false).catch((err) => {
                                            if (err instanceof ApiError && err.status === 409 && window.confirm(`${err.message} Usar mesmo assim?`)) return gravar(true);
                                            throw err;
                                          });
                                          setActiveAppointment(r.appointment);
                                          showToast("ok", `${rotulo}: ${nomeRecurso(novo) || "não usa"}.`);
                                          void loadAgenda(true);
                                        } catch (err) {
                                          showToast("erro", err instanceof ApiError ? err.message : "Não foi possível mudar.");
                                        } finally {
                                          setBusyId(null);
                                        }
                                      }}
                                    >
                                      <option value="">Não usa</option>
                                      {recursos.filter((r) => r.kind === kind && (r.active || r.id === valor)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                                    </select>
                                  )}
                                </dd>
                              </div>
                            ))}
                            <div>
                              <dt>WhatsApp</dt>
                              <dd className="mono">{appt.patient?.phone || "—"}</dd>
                            </div>
                            {!consultorio && (
                            <div>
                              <dt>Valor & Sinal Pix</dt>
                              <dd className="mono">
                                {formatCurrency(appt.priceCents)}
                                {appt.depositCents > 0
                                  ? ` · Sinal ${formatCurrency(appt.depositCents)} (${pixPaid ? "Pago" : "Pendente"})`
                                  : " · Sem sinal"}
                              </dd>
                            </div>
                            )}
                            {!consultorio && (payers.length > 0 || appt.contractId) && (
                              <div>
                                <dt>Pago por</dt>
                                <dd>
                                  <select
                                    className="select ag-payer"
                                    value={appt.contractId || ""}
                                    disabled={isBusy}
                                    aria-label="Quem paga este atendimento"
                                    onChange={async (e) => {
                                      const contractId = e.target.value || null;
                                      setBusyId(appt.id);
                                      try {
                                        const r = await api.gestao.setPayer(appt.id, contractId);
                                        setActiveAppointment({ ...appt, contractId: r.contractId });
                                        setToast({ kind: "ok", text: `Pago por: ${r.payerName}.` });
                                        void loadAgenda(true);
                                      } catch (err) {
                                        setToast({ kind: "erro", text: err instanceof ApiError ? err.message : "Não foi possível mudar quem paga." });
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                  >
                                    <option value="">Particular</option>
                                    {payers.map((pg) => (
                                      <option key={pg.id} value={pg.id}>
                                        {pg.name}
                                        {appt.serviceId && pg.serviceIds.length && !pg.serviceIds.includes(appt.serviceId) ? " (serviço fora da tabela)" : ""}
                                      </option>
                                    ))}
                                    {appt.contractId && !payers.some((pg) => pg.id === appt.contractId) && (
                                      <option value={appt.contractId}>Convênio encerrado</option>
                                    )}
                                  </select>
                                </dd>
                              </div>
                            )}
                            <div>
                              <dt>Pré-triagem digital</dt>
                              <dd>
                                {appt.triageCompletedAt ? (
                                  <span className="ag-ok-txt">
                                    <FileCheck2 size={14} style={{ verticalAlign: "-2px" }} />{" "}
                                    Preenchida pelo paciente
                                  </span>
                                ) : (
                                  "Ainda não preenchida"
                                )}
                              </dd>
                            </div>
                          </>
                        )}
                        {appt.chiefComplaint && (
                          <div>
                            <dt>Queixa principal</dt>
                            <dd>{appt.chiefComplaint}</dd>
                          </div>
                        )}
                        {appt.notes && (
                          <div>
                            <dt>Observações</dt>
                            <dd>{appt.notes}</dd>
                          </div>
                        )}
                      </dl>

                      {!isBlock && consultorio && (
                        <div className="ag-detail-section">
                          <button type="button" className="btn-primary ag-btn-h44" onClick={() => navigate("/admin/atendimentos")}>
                            <Play size={15} />
                            <span>Abrir nos meus atendimentos</span>
                          </button>
                        </div>
                      )}

                      {!isBlock && !consultorio && (
                        <div className="ag-detail-section">
                          <span className="eyebrow">Fluxo de atendimento (1 clique)</span>
                          <div className="ag-action-grid">
                            {appt.status !== "waiting" &&
                              appt.status !== "in_progress" &&
                              appt.status !== "completed" && (
                                <button
                                  type="button"
                                  className="btn-primary ag-btn-h44"
                                  disabled={isBusy}
                                  onClick={() => void runTransition(appt, "checkin")}
                                >
                                  <UserCheck size={16} />
                                  <span>Chegou na recepção</span>
                                </button>
                              )}

                            {(appt.status === "waiting" || appt.status === "confirmed") && (
                              <button
                                type="button"
                                className="btn-secondary ag-btn-h44"
                                disabled={isBusy}
                                onClick={() => void runTransition(appt, "in_progress")}
                              >
                                <Play size={16} />
                                <span>Iniciar consulta</span>
                              </button>
                            )}

                            {appt.status !== "completed" && appt.status !== "cancelled" && (
                              <button
                                type="button"
                                className="btn-secondary ag-btn-h44 ag-btn-ok-outline"
                                disabled={isBusy}
                                onClick={() => void runTransition(appt, "completed")}
                              >
                                <CheckCircle2 size={16} />
                                <span>Concluir atendimento</span>
                              </button>
                            )}

                            {pixPending && (
                              <button
                                type="button"
                                className="btn-secondary ag-btn-h44 ag-btn-ok-outline"
                                disabled={isBusy}
                                onClick={() => void runTransition(appt, "confirm_pix")}
                              >
                                <QrCode size={16} />
                                <span>Dar baixa no Sinal Pix</span>
                              </button>
                            )}

                            {appt.status !== "no_show" &&
                              appt.status !== "completed" &&
                              appt.status !== "cancelled" && (
                                <button
                                  type="button"
                                  className="btn-secondary ag-btn-h44 ag-btn-danger-outline"
                                  disabled={isBusy}
                                  onClick={() => void runTransition(appt, "no_show")}
                                >
                                  <UserX size={16} />
                                  <span>Marcar Falta (No-Show)</span>
                                </button>
                              )}

                            {appt.status !== "cancelled" && appt.status !== "completed" && (
                              <button
                                type="button"
                                className="btn-ghost ag-btn-h44"
                                disabled={isBusy}
                                onClick={() => void runTransition(appt, "cancelled")}
                              >
                                <Ban size={15} />
                                <span>Cancelar horário</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {!isBlock && !consultorio && (
                        <div className="ag-detail-section">
                          <span className="eyebrow">Comunicação & Portal do Paciente</span>
                          <div className="ag-link-row">
                            {appt.whatsappConfirmUrl && (
                              <a
                                href={appt.whatsappConfirmUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-secondary ag-btn-h44"
                              >
                                <MessageCircle size={15} />
                                <span>WhatsApp</span>
                              </a>
                            )}
                            {appt.pixPayload && (
                              <button
                                type="button"
                                className="btn-secondary ag-btn-h44"
                                onClick={() => void handleCopy("det_pix", appt.pixPayload)}
                              >
                                {copiedKey === "det_pix" ? <Check size={15} /> : <Copy size={15} />}
                                <span>{copiedKey === "det_pix" ? "Pix copiado" : "Copiar Pix"}</span>
                              </button>
                            )}
                            {appt.confirmUrl && (
                              <a
                                href={appt.confirmPath || appt.confirmUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-ghost ag-btn-h44"
                              >
                                <ExternalLink size={15} />
                                <span>Portal confirmar</span>
                              </a>
                            )}
                            {appt.triageUrl && (
                              <a
                                href={appt.triagePath || appt.triageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-ghost ag-btn-h44"
                              >
                                <ExternalLink size={15} />
                                <span>Pré-triagem</span>
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="ag-detail-section">
                        <div className="ag-field-row-head">
                          <span className="eyebrow">Ajustar horário / reagendar</span>
                          <button
                            type="button"
                            className="ag-text-btn"
                            onClick={() => setEditingSlot((v) => !v)}
                          >
                            {editingSlot ? "Fechar edição" : "Alterar data ou hora"}
                          </button>
                        </div>

                        {editingSlot && (
                          <form className="ag-form" onSubmit={(e) => void handleSaveReschedule(e)}>
                            {formError && (
                              <div className="ag-form-alert" role="alert">
                                <AlertTriangle size={15} />
                                <span>{formError}</span>
                              </div>
                            )}
                            <div className="ag-field">
                              <label className="field-label" htmlFor="ag-edit-prof">
                                Profissional
                              </label>
                              <select
                                id="ag-edit-prof"
                                className="input"
                                value={editProfId}
                                onChange={(e) => setEditProfId(e.target.value)}
                              >
                                {professionals.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="ag-form-3col">
                              <div className="ag-field">
                                <label className="field-label" htmlFor="ag-edit-date">
                                  Data
                                </label>
                                <input
                                  id="ag-edit-date"
                                  type="date"
                                  className="input mono"
                                  value={editDate}
                                  onChange={(e) => setEditDate(e.target.value)}
                                  required
                                />
                              </div>
                              <div className="ag-field">
                                <label className="field-label" htmlFor="ag-edit-time">
                                  Hora
                                </label>
                                <input
                                  id="ag-edit-time"
                                  type="time"
                                  className="input mono"
                                  value={editTime}
                                  onChange={(e) => setEditTime(e.target.value)}
                                  required
                                />
                              </div>
                              <div className="ag-field">
                                <label className="field-label" htmlFor="ag-edit-dur">
                                  Duração
                                </label>
                                <input
                                  id="ag-edit-dur"
                                  type="number"
                                  min={10}
                                  max={480}
                                  className="input mono"
                                  value={editDuration}
                                  onChange={(e) => setEditDuration(Number(e.target.value))}
                                />
                              </div>
                            </div>
                            <div className="ag-field">
                              <label className="field-label" htmlFor="ag-edit-notes">
                                Observações
                              </label>
                              <textarea
                                id="ag-edit-notes"
                                rows={2}
                                className="input ag-textarea"
                                value={editNotes}
                                onChange={(e) => setEditNotes(e.target.value)}
                              />
                            </div>
                            <button
                              type="submit"
                              className="btn-primary ag-btn-h44"
                              disabled={editSaving}
                            >
                              {editSaving ? "Salvando..." : "Salvar alteração"}
                            </button>
                          </form>
                        )}
                      </div>

                      {!isBlock && (
                        <div className="ag-drawer-foot">
                          <ApagarRegistro tipo="atendimento" id={appt.id} nome="atendimento" texto className="btn-secondary ag-btn-h44 ag-btn-danger-outline" onApagado={() => {
                            showToast("ok", "Atendimento apagado. Está na lixeira se precisar de volta.");
                            setDrawerMode(null);
                            setActiveAppointment(null);
                            void loadAgenda(true);
                            onRefreshGlobal();
                          }} />
                        </div>
                      )}
                      {isBlock && (
                        <div className="ag-drawer-foot">
                          <button
                            type="button"
                            className="btn-secondary ag-btn-h44 ag-btn-danger-outline"
                            disabled={isBusy}
                            onClick={() => void handleDeleteBlockOrAppt(appt)}
                          >
                            <Trash2 size={16} />
                            <span>Remover bloqueio</span>
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
