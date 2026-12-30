import "../styles/receita-padrao.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ApagarRegistro } from "./ApagarRegistro";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  ClipboardList,
  Copy,
  Download,
  FileText,
  FileSignature,
  FlaskConical,
  LayoutDashboard,
  MessageCircle,
  Paperclip,
  Plus,
  Send,
  ShoppingBag,
  Layers,
  Printer,
  Save,
  ShieldAlert,
  Stethoscope,
  ScanFace,
  Syringe,
  Trash2,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  formatCurrency,
  formatDateBr,
  type AdminContextResponse,
} from "../lib/api";
import { EscolherEtiquetas } from "./Cadastros";
import { HistoricoComercial } from "./HistoricoComercial";
import { navigate } from "../lib/router";
import { ComoConheceu } from "./ComoConheceu";
import { ExamesPanel } from "./ExamesPanel";
import { AnexosPanel } from "./AnexosPanel";
import { FolhaDeRosto } from "./FolhaDeRosto";
import { AssinaturasPanel } from "./AssinaturasPanel";
import { ContratosPaciente } from "./ContratosPaciente";
import { deCentavos, paraCentavos } from "../lib/estetica";
import { ConsentimentosPanel } from "./ConsentimentosPanel";
import { DocumentoClinico, type DocPrescriptionItem } from "./DocumentoClinico";
import { ClinicalProvenancePanel } from "./ClinicalProvenancePanel";
import type { ContractPayer, Plano, StructuredAllergy, StructuredMedication } from "../lib/api";
import { checkPrescriptionCds, type PrescriptionType, type RxDraftItem } from "../lib/cds-farmaco";
import { FichasPanel } from "./ficha/FichasPanel";
import { FotosPanel } from "./ficha/FotosPanel";
import { InjetaveisPanel } from "./ficha/InjetaveisPanel";
import { Planejamento3dPanel } from "./ficha/Planejamento3dPanel";
import { PlanosPanel } from "./ficha/PlanosPanel";
import { PagamentoJanela, type PagamentoDaFicha } from "./PagamentoJanela";
import { EnviarOrcamento } from "./EnviarOrcamento";
import { imprimirOrcamento, type OrcamentoDoc } from "../lib/orcamento-a4";
import { nomeDaForma } from "../lib/pagamento";
import { accessesOf, canSeeClinical } from "../lib/spaces";

interface PatientDetailPayload {
  clinic?: {
    name?: string;
    logoUrl?: string;
    specialty?: string;
    address?: string;
    city?: string;
    state?: string;
    phone?: string;
    email?: string;
  };
  patient: {
    id: string;
    name: string;
    phone: string;
    email?: string;
    cpf?: string;
    birthDate?: string;
    sex?: string;
    /** Convênio padrão: as consultas já nascem com esse "Pago por". */
    contractId?: string | null;
    motherName?: string;
    socialName?: string;
    raceColor?: string;
    nationality?: string;
    address?: {
      cep?: string;
      street?: string;
      number?: string;
      complement?: string;
      neighborhood?: string;
      city?: string;
      state?: string;
    };
    addressLine?: string;
    emergencyContact?: {
      name?: string;
      relationship?: string;
      phone?: string;
      isLegalGuardian?: boolean;
    };
    stage: string;
    estimatedValueCents: number;
    source?: string;
    allergies?: string;
    medications?: string;
    bloodType?: string;
    chiefComplaint?: string;
    triage?: Record<string, unknown>;
    tags?: string[];
    notes?: string;
    whatsappUrl?: string;
    autoMessages?: boolean;
    /** Pode agendar sozinho pelo link da clínica. */
    onlineBooking?: boolean;
  };
  redacted?: boolean;
  structuredAllergies?: StructuredAllergy[];
  structuredMedications?: StructuredMedication[];
  appointments?: Array<{
    id: string;
    startsAt: string;
    status: string;
    kind?: string;
    service?: { name?: string } | null;
    professional?: { name?: string } | null;
    priceCents?: number;
    depositStatus?: string;
  }>;
  notes?: Array<{
    id: string;
    createdAt: string;
    professionalName?: string;
    professionalRole?: string;
    professionalRegistry?: string;
    type?: string;
    subjective?: string;
    objective?: string;
    assessment?: string;
    plan?: string;
    prescription?: DocPrescriptionItem[];
    bodyMarks?: Array<{ label: string; note?: string }>;
    status?: "draft" | "finalized";
    finalizedAt?: string | null;
    finalizedByUserId?: string | null;
    parentNoteId?: string | null;
    amendmentReason?: string;
    encounterAt?: string | null;
    encounterModality?: "presencial" | "telemedicina" | null;
    content?: string;
    noteType?: string;
  }>;
  proposals?: Array<Omit<OrcamentoDoc["proposal"], "items"> & {
    id: string;
    token: string;
    title: string;
    status: string;
    saleId?: string | null;
    enviadoEm?: string | null;
    assinadoEm?: string | null;
    contratoPendente?: string | null;
    totalCents: number;
    createdAt: string;
    publicUrl?: string;
    professionalName?: string;
    items?: OrcamentoDoc["proposal"]["items"];
  }>;
  transactions?: Array<{
    id: string;
    description: string;
    type: string;
    status: string;
    amountCents: number;
    method?: string;
    dueDate?: string;
    paidAt?: string | null;
  }>;
}

const STAGES = [
  { key: "contato", label: "Contato" },
  { key: "lead_site", label: "Lead do Site" },
  { key: "agendado", label: "Agendado" },
  { key: "confirmado", label: "Confirmado (Pix)" },
  { key: "avaliado", label: "Avaliado" },
  { key: "em_tratamento", label: "Em Tratamento" },
  { key: "retorno_vip", label: "Retorno VIP" },
];

const ORIGENS = [
  ["site", "Site"], ["google", "Google"], ["instagram", "Instagram"], ["facebook", "Facebook"], ["whatsapp", "WhatsApp"],
  ["indicacao", "Indicação"], ["balcao", "Passou na clínica"], ["manual", "Cadastro da equipe"], ["importacao", "Planilha importada"],
];

type DrawerTab =
  | "folha"
  | "resumo"
  | "atendimentos"
  | "anamnese"
  | "prontuario"
  | "fotos"
  | "injetaveis"
  | "planejamento"
  | "planos"
  | "propostas"
  | "financeiro"
  | "assinaturas"
  | "exames"
  | "anexos";

const STATUS_ATENDIMENTO: Record<string, { l: string; c: string }> = {
  scheduled: { l: "Agendado", c: "badge-neutral" },
  confirmed: { l: "Confirmado", c: "badge-info" },
  waiting: { l: "Na clínica", c: "badge-warn" },
  in_progress: { l: "Em atendimento", c: "badge-warn" },
  completed: { l: "Atendido", c: "badge-ok" },
  no_show: { l: "Faltou", c: "badge-err" },
  cancelled: { l: "Cancelado", c: "badge-neutral" },
};
const STATUS_ORCAMENTO: Record<string, string> = { draft: "Rascunho", sent: "Enviado", viewed: "Visto", accepted: "Aceito", paid: "Pago", declined: "Recusado", rejected: "Recusado", expired: "Vencido" };

type DesfechoTipo = "liberar" | "retorno" | "encaminhar";

/** Item do orçamento. `origem`: servico:<id>, plano:<id> (planos e pacotes) ou outro, escrito à mão. */
type PropItem = { origem: string; title: string; qty: number; unitReais: string };
const PROP_VAZIO: PropItem = { origem: "", title: "", qty: 1, unitReais: "" };

const CONDICOES = [
  { id: "parcelas", antes: "Até", depois: "vezes sem juros", numero: "Número de parcelas", min: 2, max: 24 },
  { id: "avista", antes: "Desconto de", depois: "% à vista no Pix", numero: "Desconto à vista em porcentagem", min: 1, max: 90 },
  { id: "retorno", antes: "Retorno incluso por", depois: "dias", numero: "Dias de retorno incluso", min: 1, max: 730 },
] as const;
const CONDICOES_VAZIAS: Record<(typeof CONDICOES)[number]["id"], { on: boolean; n: number }> = { parcelas: { on: false, n: 6 }, avista: { on: false, n: 10 }, retorno: { on: false, n: 90 } };

export const PatientDrawer360: React.FC<{
  patientId: string | null;
  context: AdminContextResponse | null;
  onClose: () => void;
  onChanged: () => void;
  /** Aberta pelos atendimentos do dia: o profissional esta atendendo esta consulta e finaliza por aqui. */
  atendimento?: { appointmentId: string; onFinished?: () => void } | null;
  /** Tela cheia (pagina do atendimento), em vez da gaveta por cima da lista. */
  asPage?: boolean;
  /** Aba em que a ficha abre. */
  initialTab?: DrawerTab;
}> = ({ patientId, context, onClose, onChanged, atendimento = null, asPage = false, initialTab }) => {
  const accesses = accessesOf(context?.clinics, context?.clinic?.id);
  const isGestao = accesses.includes("gestao");
  const canMoney = isGestao || accesses.includes("recepcao");
  const canPlans = canMoney || accesses.includes("profissional");
  const canProntuario = isGestao || accesses.includes("profissional");
  const myProfessionalId = context?.clinics?.find((c) => c.id === context?.clinic?.id)?.professionalId || "";
  const [data, setData] = useState<PatientDetailPayload | null>(null);
  const [payers, setPayers] = useState<ContractPayer[]>([]);
  useEffect(() => {
    if (!patientId) return;
    let live = true;
    api.gestao.payers().then((r) => live && setPayers(r.payers)).catch(() => undefined);
    return () => { live = false; };
  }, [patientId]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<DrawerTab>("resumo");
  const [mapaInicial, setMapaInicial] = useState<{ id: string; fora: number } | null>(null);
  const [desfecho, setDesfecho] = useState<{ open: boolean; tipo: DesfechoTipo; retornoDias: string; encaminhamento: string; recado: string; busy: boolean }>({
    open: false,
    tipo: "liberar",
    retornoDias: "30",
    encaminhamento: "",
    recado: "",
    busy: false,
  });
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  // Resumo editable form
  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    cpf: "",
    birthDate: "",
    sex: "",
    contractId: "",
    source: "",
    tags: "",
    motherName: "",
    socialName: "",
    raceColor: "",
    nationality: "010",
    addrCep: "",
    addrStreet: "",
    addrNumber: "",
    addrComplement: "",
    addrNeighborhood: "",
    addrCity: "",
    addrState: "",
    emergName: "",
    emergRelationship: "",
    emergPhone: "",
    emergIsLegalGuardian: false,
    bloodType: "",
    allergies: "",
    medications: "",
    chiefComplaint: "",
    estimatedValueReais: "",
    notes: "",
  });

  /** Veio do "Paciente responde" das fichas: abre o envio já no formulário. */
  const [enviarFicha, setEnviarFicha] = useState(false);
  // Evolução do prontuário
  const [soap, setSoap] = useState({
    type: "evolucao",
    professionalId: "",
    subjective: "",
    objective: "",
    assessment: "",
    plan: "",
  });
  const [encounterAt, setEncounterAt] = useState("");
  const [encounterModality, setEncounterModality] = useState("");
  const [telemedicineAcknowledged, setTelemedicineAcknowledged] = useState(false);
  // Assistente de IA do atendimento: lê o rascunho e põe texto num campo do SOAP.
  const soapRef = useRef(soap);
  soapRef.current = soap;
  useEffect(() => {
    const pedir = (e: Event) => {
      const d = (e as CustomEvent<{ soap?: Record<string, string> }>).detail;
      if (d) d.soap = { subjective: soapRef.current.subjective, objective: soapRef.current.objective, assessment: soapRef.current.assessment, plan: soapRef.current.plan };
    };
    const inserir = (e: Event) => {
      const { campo, texto } = (e as CustomEvent<{ campo: "subjective" | "objective" | "assessment" | "plan"; texto: string }>).detail || {};
      if (!campo || !texto) return;
      setSoap((prev) => ({ ...prev, [campo]: prev[campo] ? `${prev[campo].trimEnd()}\n${texto}` : texto }));
    };
    window.addEventListener("pulso:soap-pedir", pedir);
    window.addEventListener("pulso:soap-inserir", inserir);
    return () => {
      window.removeEventListener("pulso:soap-pedir", pedir);
      window.removeEventListener("pulso:soap-inserir", inserir);
    };
  }, []);
  const [amendFor, setAmendFor] = useState<string | null>(null);
  const [amendReason, setAmendReason] = useState("");
  const [amendContent, setAmendContent] = useState("");
  const emptyRxItem = (): RxDraftItem => ({
    drug: "",
    dcbCode: "",
    activeIngredient: "",
    concentration: "",
    pharmaceuticalForm: "",
    route: "Oral",
    dosage: "",
    frequency: "",
    duration: "",
    quantity: "",
    continuousUse: false,
    prescriptionType: "simples",
    anvisaList: "",
    notificationNumber: "",
    instructions: "",
  });
  const [rxItems, setRxItems] = useState<RxDraftItem[]>([emptyRxItem()]);
  const [dcbSuggestions, setDcbSuggestions] = useState<Record<number, Array<{
    dcbCode: string;
    dcbName: string;
    synonyms: string[];
    defaultConcentration: string;
    defaultForm: string;
    defaultRoute: string;
    prescriptionType: PrescriptionType;
    anvisaList: string;
  }>>>({});
  const [cdsOverrideReason, setCdsOverrideReason] = useState("");

  // Nova Proposta
  const [propTitle, setPropTitle] = useState("");
  const [propNotes, setPropNotes] = useState("");
  const [propItems, setPropItems] = useState<PropItem[]>([PROP_VAZIO]);
  const [assinou, setAssinou] = useState(0);
  const [planosAVenda, setPlanosAVenda] = useState<Plano[]>([]);
  useEffect(() => {
    if (tab === "propostas" || tab === "prontuario") api.planos.listar().then((r) => setPlanosAVenda(r.planos), () => undefined);
  }, [tab]);
  /** Receitas prontas dos serviços, planos e pacotes. A do procedimento deste atendimento vem primeiro. */
  const doAtendimento = data?.appointments?.find((a) => a.id === atendimento?.appointmentId)?.service?.name;
  const receitasPadrao = [
    ...(context?.services || []).map((s) => ({ id: s.id, nome: s.name, itens: s.receita || [] })),
    ...planosAVenda.map((p) => ({ id: p.id, nome: p.name, itens: p.receita || [] })),
  ].filter((r) => r.itens.length).sort((a, b) => Number(b.nome === doAtendimento) - Number(a.nome === doAtendimento));
  /** Condições que aparecem para o paciente: só as marcadas. */
  const [condicoes, setCondicoes] = useState(CONDICOES_VAZIAS);
  const [pagamento, setPagamento] = useState<PagamentoDaFicha | null>(null);
  const [enviarOrc, setEnviarOrc] = useState<string | null>(null);

  // Acesso emergencial (break-glass) quando a clínica usa escopo restrito por profissional
  const [scopeRestricted, setScopeRestricted] = useState<string | null>(null);
  const [breakGlassReason, setBreakGlassReason] = useState("");
  const [breakGlassHours, setBreakGlassHours] = useState(4);
  const [breakGlassBusy, setBreakGlassBusy] = useState(false);

  // Impressão A4
  const [printDoc, setPrintDoc] = useState<{
    kind: "receita" | "atestado" | "guia" | "relatorio";
    note: NonNullable<PatientDetailPayload["notes"]>[number];
  } | null>(null);

  const loadPatient = useCallback(async () => {
    if (!patientId) return;
    setLoading(true);
    try {
      const raw = (await api.admin.getPatient(patientId)) as unknown as PatientDetailPayload & {
        clinicalNotes?: PatientDetailPayload["notes"];
      };
      // O servidor devolve as evolucoes em "clinicalNotes".
      const res: PatientDetailPayload = { ...raw, notes: raw.notes || raw.clinicalNotes || [] };
      setScopeRestricted(null);
      setData(res);
      const p = res.patient;
      setForm({
        name: p.name || "",
        phone: p.phone || "",
        email: p.email || "",
        cpf: p.cpf || "",
        birthDate: p.birthDate || "",
        sex: p.sex || "",
        contractId: p.contractId || "",
        source: p.source || "",
        tags: (p.tags || []).join(", "),
        motherName: p.motherName || "",
        socialName: p.socialName || "",
        raceColor: p.raceColor || "",
        nationality: p.nationality || "010",
        addrCep: p.address?.cep || "",
        addrStreet: p.address?.street || "",
        addrNumber: p.address?.number || "",
        addrComplement: p.address?.complement || "",
        addrNeighborhood: p.address?.neighborhood || "",
        addrCity: p.address?.city || "",
        addrState: p.address?.state || "",
        emergName: p.emergencyContact?.name || "",
        emergRelationship: p.emergencyContact?.relationship || "",
        emergPhone: p.emergencyContact?.phone || "",
        emergIsLegalGuardian: Boolean(p.emergencyContact?.isLegalGuardian),
        bloodType: p.bloodType || "",
        allergies: p.allergies || "",
        medications: p.medications || "",
        chiefComplaint: p.chiefComplaint || "",
        estimatedValueReais: p.estimatedValueCents ? (p.estimatedValueCents / 100).toFixed(2) : "",
        notes: p.notes || "",
      });
      const activeProfId = soap.professionalId || myProfessionalId || context?.professionals?.[0]?.id || "";
      if (!soap.professionalId && activeProfId) {
        setSoap((prev) => ({ ...prev, professionalId: activeProfId }));
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 403 &&
        (err.code === "PROFESSIONAL_SCOPE_RESTRICTED" || /break-glass|carteira/i.test(err.message))
      ) {
        setData(null);
        setScopeRestricted(err.message);
        setFeedback(null);
      } else {
        setScopeRestricted(null);
        setFeedback({
          kind: "err",
          msg: err instanceof Error ? err.message : "Erro ao carregar ficha do paciente.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, [patientId, context]);

  const handleBreakGlass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId || breakGlassBusy) return;
    const reason = breakGlassReason.trim();
    if (reason.length < 10) {
      setFeedback({ kind: "err", msg: "Informe justificativa clínica com pelo menos 10 caracteres." });
      return;
    }
    setBreakGlassBusy(true);
    setFeedback(null);
    try {
      const res = await api.admin.breakGlass(patientId, reason, breakGlassHours);
      setBreakGlassReason("");
      setScopeRestricted(null);
      setFeedback({
        kind: "ok",
        msg: `Acesso emergencial (break-glass) registrado e auditado por ${res.breakGlass.durationHours}h.`,
      });
      await loadPatient();
    } catch (err) {
      setFeedback({
        kind: "err",
        msg: err instanceof Error ? err.message : "Não foi possível liberar o acesso emergencial.",
      });
    } finally {
      setBreakGlassBusy(false);
    }
  };

  useEffect(() => {
    if (patientId) {
      setTab(initialTab ?? (canSeeClinical(accesses) ? (atendimento ? "prontuario" : "folha") : "resumo"));
      setDesfecho((d) => ({ ...d, open: false, tipo: "liberar", recado: "", encaminhamento: "" }));
      setFeedback(null);
      setEncounterAt("");
      setEncounterModality("");
      setTelemedicineAcknowledged(false);
    }
    // Só quando troca de paciente: recarregar os dados não pode tirar a pessoa da aba em que está.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);
  useEffect(() => {
    if (patientId) void loadPatient();
  }, [patientId, loadPatient]);

  if (!patientId) return null;

  const patient = data?.patient;
  const hasRealAllergy =
    Boolean(patient?.allergies) &&
    !/^(nenhuma|nao|não|sem alergia|nada|n\/a)/i.test((patient?.allergies || "").trim());

  // LGPD: o paciente pode pedir os dados dele e pedir para sair do cadastro.
  const baixarDados = async () => {
    if (!patient) return;
    try {
      const dados = await api.admin.exportPatient(patient.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `dados-${patient.name.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      setFeedback({ kind: "ok", msg: "Arquivo baixado. Entregue ao paciente por um canal seguro." });
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não deu para gerar o arquivo." });
    }
  };

  const removerPaciente = async () => {
    if (!patient) return;
    const ok = window.confirm(
      `Remover ${patient.name} do cadastro?\n\nSe já foi atendido, a ficha é arquivada: some das listas e do CRM, e o prontuário fica guardado por 20 anos (lei). Se nunca foi atendido, os dados são apagados.`,
    );
    if (!ok) return;
    try {
      const r = await api.admin.deletePatient(patient.id);
      window.alert(r.message);
      onChanged();
      onClose();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não deu para remover." });
    }
  };

  const handleStageChange = async (newStage: string) => {
    if (!patient) return;
    try {
      await api.admin.movePatientStage(patient.id, newStage);
      setFeedback({ kind: "ok", msg: "Etapa atualizada no funil." });
      await loadPatient();
      onChanged();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Erro ao mudar etapa." });
    }
  };

  const handleSaveResumo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    try {
      const valCents = Math.round(
        (parseFloat(form.estimatedValueReais.replace(",", ".")) || 0) * 100,
      );
      const cadastro: Record<string, unknown> = {
        name: form.name,
        phone: form.phone,
        email: form.email,
        cpf: form.cpf,
        birthDate: form.birthDate,
        sex: form.sex,
        source: form.source,
        tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
        ...(payers.length || form.contractId ? { contractId: form.contractId || null } : {}),
        motherName: form.motherName,
        socialName: form.socialName,
        raceColor: form.raceColor,
        nationality: form.nationality,
        address: {
          cep: form.addrCep,
          street: form.addrStreet,
          number: form.addrNumber,
          complement: form.addrComplement,
          neighborhood: form.addrNeighborhood,
          city: form.addrCity,
          state: form.addrState,
        },
        emergencyContact: {
          name: form.emergName,
          relationship: form.emergRelationship,
          phone: form.emergPhone,
          isLegalGuardian: form.emergIsLegalGuardian,
        },
      };
      if (canMoney) cadastro.estimatedValueCents = valCents;
      if (clinical) {
        Object.assign(cadastro, {
          bloodType: form.bloodType,
          allergies: form.allergies,
          medications: form.medications,
          chiefComplaint: form.chiefComplaint,
          notes: form.notes,
        });
      }
      await api.admin.updatePatient(patient.id, cadastro);
      setFeedback({ kind: "ok", msg: clinical ? "Ficha salva." : "Cadastro salvo." });
      await loadPatient();
      onChanged();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Erro ao salvar." });
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    if (!soap.subjective.trim() && !soap.objective.trim() && !soap.assessment.trim() && !soap.plan.trim()) {
      setFeedback({ kind: "err", msg: "Preencha ao menos um campo da evolução." });
      return;
    }
    try {
      const cdsFlagged = checkPrescriptionCds(rxItems, patient.allergies, patient.medications);
      const cleanRx = rxItems
        .filter((r) => r.drug.trim() || (r.activeIngredient || "").trim())
        .map((r) => {
          const med = (r.drug || r.activeIngredient || "").trim();
          return {
            medication: med,
            dcbCode: r.dcbCode || "",
            activeIngredient: (r.activeIngredient || "").trim(),
            concentration: (r.concentration || "").trim(),
            pharmaceuticalForm: (r.pharmaceuticalForm || "").trim(),
            route: (r.route || "").trim(),
            dosage: (r.dosage || "").trim(),
            frequency: (r.frequency || "").trim(),
            duration: (r.duration || "").trim(),
            quantity: (r.quantity || "").trim(),
            continuousUse: Boolean(r.continuousUse),
            prescriptionType: r.prescriptionType || "simples",
            anvisaList: (r.anvisaList || "").trim(),
            notificationNumber: (r.notificationNumber || "").trim(),
            instructions: (r.instructions || "").trim(),
            overrideReason: cdsFlagged.some((a) => a.drug === med) ? cdsOverrideReason.trim() : "",
          };
        });
      await api.admin.addClinicalNote(patient.id, {
        type: soap.type,
        appointmentId: atendimento?.appointmentId,
        encounterAt: encounterAt ? new Date(encounterAt).toISOString() : undefined,
        encounterModality: encounterModality || undefined,
        telemedicineAcknowledged,
        professionalId: soap.professionalId || context?.professionals?.[0]?.id,
        subjective: soap.subjective,
        objective: soap.objective,
        assessment: soap.assessment,
        plan: soap.plan,
        prescription: cleanRx,
      });
      setSoap((s) => ({ ...s, subjective: "", objective: "", assessment: "", plan: "" }));
      setEncounterAt("");
      setEncounterModality("");
      setTelemedicineAcknowledged(false);
      setRxItems([emptyRxItem()]);
      setDcbSuggestions({});
      setCdsOverrideReason("");
      setFeedback({ kind: "ok", msg: "Evolução registrada no prontuário." });
      await loadPatient();
      onChanged();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Erro ao registrar nota." });
    }
  };

  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    // Linha em branco não conta; linha pela metade avisa, em vez de sumir do total.
    const validItems = propItems
      .filter((it) => it.title.trim() || it.unitReais.trim())
      .map((it) => ({ name: it.title.trim(), qty: Math.max(1, Math.round(Number(it.qty)) || 1), unitCents: paraCentavos(it.unitReais), ...(it.origem.startsWith("servico:") ? { serviceId: it.origem.slice(8) } : it.origem.startsWith("plano:") ? { planId: it.origem.slice(6) } : {}) }));
    const semNome = validItems.some((it) => !it.name);
    const semValor = validItems.find((it) => !(it.unitCents > 0));
    const falta =
      propTitle.trim().length < 3 ? "Escreva o título do orçamento, com pelo menos 3 letras."
        : !validItems.length ? "Informe ao menos um item, com o valor."
          : semNome ? "Há um item com valor e sem nome."
            : semValor ? `Informe o valor de “${semValor.name}”.`
              : CONDICOES.some((c) => condicoes[c.id].on && !(condicoes[c.id].n >= c.min && condicoes[c.id].n <= c.max)) ? "Confira os números das condições marcadas." : "";
    if (falta) {
      setFeedback({ kind: "err", msg: falta });
      return;
    }
    try {
      const criado = (await api.admin.createProposal(patient.id, {
        title: propTitle.trim(),
        notes: propNotes.trim(),
        items: validItems,
        installmentsLabel: [condicoes.parcelas.on && `Até ${condicoes.parcelas.n}x sem juros`, condicoes.avista.on && `${condicoes.avista.n}% de desconto à vista no Pix`].filter(Boolean).join(" ou "),
        guaranteeText: condicoes.retorno.on ? `Acompanhamento de retorno incluso por ${condicoes.retorno.n} dias.` : "",
      })) as { proposal?: { id?: string } };
      setCondicoes(CONDICOES_VAZIAS);
      setPropTitle("");
      setPropNotes("");
      setPropItems([PROP_VAZIO]);
      setFeedback({ kind: "ok", msg: "Orçamento criado. Agora combine o pagamento e mande para o paciente assinar." });
      await loadPatient();
      if (canMoney && criado.proposal?.id) setEnviarOrc(criado.proposal.id);
      onChanged();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Erro ao criar orçamento." });
    }
  };

  const finalizar = async () => {
    if (!atendimento) return;
    if (desfecho.tipo === "encaminhar" && !desfecho.encaminhamento.trim()) {
      setFeedback({ kind: "err", msg: "Diga para onde o paciente vai ser encaminhado." });
      return;
    }
    setDesfecho((d) => ({ ...d, busy: true }));
    try {
      await api.dia.finalizar(atendimento.appointmentId, {
        tipo: desfecho.tipo,
        retornoDias: desfecho.tipo === "retorno" ? Number(desfecho.retornoDias) || 30 : undefined,
        encaminhamento: desfecho.encaminhamento,
        recado: desfecho.recado,
      });
      atendimento.onFinished?.();
      onChanged();
      onClose();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não deu para finalizar." });
      setDesfecho((d) => ({ ...d, busy: false }));
    }
  };

  const clinical = canSeeClinical(accesses) && !data?.redacted;

  const n = (v?: unknown[]) => (v?.length ? ` (${v.length})` : "");
  const abas = (
    [
      clinical && { id: "folha", label: "Resumo", Icon: LayoutDashboard },
      { id: "resumo", label: "Cadastro", Icon: UserRound },
      { id: "atendimentos", label: `Atendimentos${n(data?.appointments)}`, Icon: Calendar },
      clinical && { id: "anamnese", label: "Fichas", Icon: ClipboardList },
      clinical && { id: "prontuario", label: `Prontuário${n(data?.notes)}`, Icon: Stethoscope },
      clinical && { id: "fotos", label: "Antes e depois", Icon: Camera },
      clinical && { id: "planejamento", label: "Planejamento 3D", Icon: ScanFace },
      clinical && { id: "injetaveis", label: "Injetáveis", Icon: Syringe },
      { id: "planos", label: "Planos e pacotes", Icon: Layers },
      canPlans && { id: "propostas", label: `Orçamentos${n(data?.proposals)}`, Icon: FileText },
      canMoney && { id: "financeiro", label: "Financeiro", Icon: Wallet },
      { id: "assinaturas", label: "Contratos e termos", Icon: FileSignature },
      { id: "exames", label: "Exames", Icon: FlaskConical },
      clinical && { id: "anexos", label: "Anexos", Icon: Paperclip },
    ] as Array<false | { id: DrawerTab; label: string; Icon: typeof Calendar }>
  ).filter((x): x is { id: DrawerTab; label: string; Icon: typeof Calendar } => Boolean(x));

  const totalPaidCents = (data?.transactions || [])
    .filter((t) => t.type === "income" && t.status === "paid")
    .reduce((acc, t) => acc + t.amountCents, 0);

  return (
    <>
      <div
        className={asPage ? "p360-page" : "drawer-backdrop"}
        onMouseDown={(e) => {
          if (!asPage && e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className={`drawer drawer-360${asPage ? " is-page" : ""}`}
          role={asPage ? "region" : "dialog"}
          aria-modal={asPage ? undefined : true}
          aria-label={asPage ? "Atendimento" : "Ficha 360 do paciente"}
        >
          <div className="drawer-head">
            <div className="p360-head-stack">
              <div className="p360-head-top">
                <div className="p360-title-wrap">
                  <h2 className="p360-name">
                    {patient?.name || (scopeRestricted ? "Acesso restrito — carteira profissional" : "Carregando ficha...")}
                  </h2>
                  <div className="p360-contact-line">
                    <span className="mono">{patient?.phone || "—"}</span>
                    {patient?.email && <span>· {patient.email}</span>}
                    {patient?.cpf && <span className="mono">· CPF {patient.cpf}</span>}
                  </div>
                </div>
                {asPage ? (
                  <button type="button" className="btn btn-secondary btn-sm p360-back" onClick={onClose}>
                    <ArrowLeft size={15} /> Voltar para os atendimentos
                  </button>
                ) : (
                  <button type="button" className="pulso-icon-btn" onClick={onClose} aria-label="Fechar ficha">
                    <X size={18} />
                  </button>
                )}
              </div>

              {patient && (
                <div className="p360-stage-row">
                  <div className="p360-stage-picker">
                    <label htmlFor="p360-stage" className="field-label" style={{ margin: 0 }}>
                      Etapa:
                    </label>
                    <select
                      id="p360-stage"
                      className="p360-stage-select"
                      value={patient.stage}
                      onChange={(e) => handleStageChange(e.target.value)}
                    >
                      {STAGES.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isGestao && (
                    <>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={baixarDados} title="Cópia de tudo o que a clínica guarda deste paciente (LGPD)">
                        <Download size={14} />
                        Baixar dados
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={removerPaciente} title="O paciente pediu para sair do cadastro">
                        <Trash2 size={14} />
                        Remover
                      </button>
                    </>
                  )}

                  {patient.whatsappUrl && (
                    <a
                      href={patient.whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <MessageCircle size={14} />
                      WhatsApp
                    </a>
                  )}
                </div>
              )}

              {clinical && hasRealAllergy && (
                <div className="p360-allergy-banner" role="alert">
                  <AlertTriangle size={16} />
                  <span>
                    <strong>Alergia registrada:</strong> {patient?.allergies}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="p360-tabs" role="tablist" aria-label="Partes da ficha">
            {abas.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`p360-tab${tab === id ? " is-active" : ""}`}
                onClick={() => { setEnviarFicha(false); setFeedback(null); setTab(id); }}
              >
                {Icon && <Icon size={14} />} {label}
              </button>
            ))}
          </div>

          <div className="drawer-body">
            {feedback && (
              <div className={feedback.kind === "ok" ? "p360-feedback-ok" : "p360-feedback-err"}>
                {feedback.msg}
              </div>
            )}

            {loading && !data ? (
              <div style={{ padding: 24, color: "var(--tinta-2)" }}>Carregando histórico 360°...</div>
            ) : scopeRestricted && !data ? (
              <form
                onSubmit={handleBreakGlass}
                style={{
                  margin: 16,
                  padding: 20,
                  borderRadius: 12,
                  border: "1px solid rgba(217, 119, 6, 0.35)",
                  background: "rgba(217, 119, 6, 0.06)",
                  display: "grid",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <ShieldAlert size={20} style={{ color: "#b45309", flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                      Prontuário fora da sua carteira profissional
                    </h3>
                    <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--tinta-2)" }}>
                      {scopeRestricted}
                    </p>
                  </div>
                </div>
                <div className="field" style={{ margin: 0 }}>
                  <label className="field-label" htmlFor="p360-bg-reason">
                    Justificativa clínica para acesso emergencial (break-glass)
                  </label>
                  <textarea
                    id="p360-bg-reason"
                    className="textarea"
                    rows={3}
                    required
                    minLength={10}
                    placeholder="Ex.: Intercorrência aguda em plantão / substituição de colega ausente / avaliação conjunta solicitada."
                    value={breakGlassReason}
                    onChange={(e) => setBreakGlassReason(e.target.value)}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <span>Duração da liberação:</span>
                    <select
                      className="select"
                      value={breakGlassHours}
                      onChange={(e) => setBreakGlassHours(Number(e.target.value))}
                      style={{ width: "auto" }}
                    >
                      <option value={2}>2 horas</option>
                      <option value={4}>4 horas (padrão)</option>
                      <option value={8}>8 horas</option>
                    </select>
                  </label>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={breakGlassBusy || breakGlassReason.trim().length < 10}
                  >
                    {breakGlassBusy ? "Registrando…" : "Registrar justificativa e abrir prontuário"}
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: "var(--tinta-2)" }}>
                  Este acesso é gravado na trilha de auditoria (usuário, data/hora, validade e justificativa) conforme política LGPD da clínica.
                </p>
              </form>
            ) : (
              <>
                {canMoney && (
                <div className="p360-kpi-strip">
                  <div className="p360-kpi-cell">
                    <span className="p360-kpi-label">Valor em Jogo</span>
                    <span className="p360-kpi-val mono">
                      {formatCurrency(patient?.estimatedValueCents || 0)}
                    </span>
                  </div>
                  <div className="p360-kpi-cell">
                    <span className="p360-kpi-label">Já Pago</span>
                    <span className="p360-kpi-val mono">{formatCurrency(totalPaidCents)}</span>
                  </div>
                  <div className="p360-kpi-cell">
                    <span className="p360-kpi-label">Atendimentos</span>
                    <span className="p360-kpi-val mono">{data?.appointments?.length || 0}</span>
                  </div>
                </div>
                )}

                {tab === "folha" && clinical && patient && (
                  <FolhaDeRosto
                    patientId={patient.id}
                    allergies={patient.allergies}
                    medications={patient.medications}
                    bloodType={patient.bloodType}
                    notes={data?.notes || []}
                    onOpenTab={(t) => setTab(t)}
                  />
                )}

                {tab === "atendimentos" && (
                  <div className="p360-section">
                    <h3 className="p360-section-title">Atendimentos</h3>
                    {(data?.appointments || []).length === 0 && <p className="asp-vazio">Nenhum atendimento ainda.</p>}
                    <div className="p360-list">
                      {(data?.appointments || []).map((a) => {
                        const st = STATUS_ATENDIMENTO[a.status] || { l: a.status, c: "badge-neutral" };
                        return (
                          <div key={a.id} className="p360-list-row">
                            <div className="p360-row-top">
                              <div>
                                <strong>{a.service?.name || "Atendimento"}</strong>
                                <div className="es-fraco">
                                  {new Date(a.startsAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                                  {a.professional?.name ? ` · ${a.professional.name}` : ""}
                                  {canMoney && a.priceCents ? ` · ${formatCurrency(a.priceCents)}` : ""}
                                </div>
                              </div>
                              <span className={`badge ${st.c}`}>{st.l}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {tab === "anamnese" && patient && clinical && <FichasPanel patientId={patient.id} patientName={patient.name} appointmentId={atendimento?.appointmentId} onEnviar={() => { setEnviarFicha(true); setTab("assinaturas"); }} />}
                {tab === "fotos" && patient && clinical && <FotosPanel patientId={patient.id} appointmentId={atendimento?.appointmentId} />}
                {tab === "planejamento" && patient && clinical && <Planejamento3dPanel patientId={patient.id} patientName={patient.name} appointmentId={atendimento?.appointmentId} onInjetaveis={(m) => { setMapaInicial(m); setTab("injetaveis"); }} />}
                {tab === "injetaveis" && patient && clinical && <InjetaveisPanel patientId={patient.id} phone={patient.phone} appointmentId={atendimento?.appointmentId} inicial={mapaInicial} onInicial={() => setMapaInicial(null)} />}
                {tab === "planos" && patient && (
                  <PlanosPanel
                    patientId={patient.id}
                    appointmentId={atendimento?.appointmentId}
                    canMoney={canMoney}
                    isGestao={isGestao}
                    onChanged={() => {
                      void loadPatient();
                      onChanged();
                    }}
                  />
                )}

                {tab === "exames" && patient && (
                  <ExamesPanel patientId={patient.id} accesses={accesses} appointmentId={atendimento?.appointmentId} />
                )}

                {tab === "anexos" && patient && clinical && (
                  <AnexosPanel patientId={patient.id} phone={patient.phone} appointmentId={atendimento?.appointmentId} canDeleteAll={isGestao} />
                )}

                {tab === "resumo" && (
                  <form className="p360-section" onSubmit={handleSaveResumo}>
                    <div className="p360-section-head">
                      <h3 className="p360-section-title">{clinical ? "Cadastro e dados clínicos" : "Cadastro do paciente"}</h3>
                      <button type="submit" className="btn btn-primary btn-sm">
                        <Save size={14} /> Salvar ficha
                      </button>
                    </div>
                    <div className="p360-form-grid">
                      <div>
                        <label className="field-label">Nome completo</label>
                        <input
                          className="input"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                          required
                        />
                      </div>
                      <div>
                        <label className="field-label">Telefone / WhatsApp</label>
                        <input
                          className="input mono"
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">E-mail</label>
                        <input
                          className="input"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">CPF</label>
                        <input
                          className="input mono"
                          value={form.cpf}
                          onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Nascimento</label>
                        <input
                          type="date"
                          className="input"
                          value={form.birthDate}
                          onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Sexo biológico </label>
                        <select
                          className="select"
                          value={form.sex}
                          onChange={(e) => setForm({ ...form, sex: e.target.value })}
                        >
                          <option value="">Não informado</option>
                          <option value="F">Feminino</option>
                          <option value="M">Masculino</option>
                          <option value="I">Indeterminado / Outro</option>
                        </select>
                      </div>
                      {(payers.length > 0 || form.contractId) && (
                        <div>
                          <label className="field-label">Convênio</label>
                          <select className="select" value={form.contractId} onChange={(e) => setForm({ ...form, contractId: e.target.value })}>
                            <option value="">Particular</option>
                            {payers.map((pg) => (
                              <option key={pg.id} value={pg.id}>{pg.name}</option>
                            ))}
                            {form.contractId && !payers.some((pg) => pg.id === form.contractId) && <option value={form.contractId}>Contrato encerrado</option>}
                          </select>
                          <span className="field-hint">As próximas consultas já saem com este "Pago por".</span>
                        </div>
                      )}
                      <div>
                        <label className="field-label" htmlFor="p360-origem">Canal de chegada</label>
                        <select id="p360-origem" className="select" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                          {!ORIGENS.some(([k]) => k === form.source) && <option value={form.source}>{form.source || "Não informado"}</option>}
                          {ORIGENS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      </div>
                      <ComoConheceu patientId={patientId} />
                      <div>
                        <label className="field-label" htmlFor="p360-etiquetas">Etiquetas</label>
                        <EscolherEtiquetas id="p360-etiquetas" valor={form.tags} onChange={(tags) => setForm((f) => ({ ...f, tags }))} />
                        <span className="field-hint">Toque para pôr ou tirar e salve o cadastro. A recepção vê: não use para informação de saúde.</span>
                      </div>
                      <div>
                        <label className="field-label">Nome da mãe</label>
                        <input
                          className="input"
                          placeholder="Ajuda a diferenciar homônimos"
                          value={form.motherName}
                          onChange={(e) => setForm({ ...form, motherName: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Nome social (opcional)</label>
                        <input
                          className="input"
                          value={form.socialName}
                          onChange={(e) => setForm({ ...form, socialName: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Raça / Cor</label>
                        <select
                          className="select"
                          value={form.raceColor}
                          onChange={(e) => setForm({ ...form, raceColor: e.target.value })}
                        >
                          <option value="">Não informado</option>
                          <option value="01">01 · Branca</option>
                          <option value="02">02 · Preta</option>
                          <option value="03">03 · Parda</option>
                          <option value="04">04 · Amarela</option>
                          <option value="05">05 · Indígena</option>
                          <option value="99">99 · Sem informação</option>
                        </select>
                      </div>
                      <div>
                        <label className="field-label">Nacionalidade</label>
                        <select
                          className="select"
                          value={form.nationality}
                          onChange={(e) => setForm({ ...form, nationality: e.target.value })}
                        >
                          <option value="010">Brasileira (010)</option>
                          <option value="020">Naturalizada (020)</option>
                          <option value="030">Estrangeira (030)</option>
                        </select>
                      </div>

                      <div className="p360-span-2" style={{ marginTop: 8, paddingTop: 10, borderTop: "1px solid var(--border, #e5e7eb)" }}>
                        <strong style={{ fontSize: 12, color: "var(--muted, #64748b)", textTransform: "uppercase", letterSpacing: 0.4 }}>
                          Endereço do paciente (usado na receita controlada)
                        </strong>
                      </div>
                      <div>
                        <label className="field-label">CEP</label>
                        <input
                          className="input mono"
                          placeholder="00000000"
                          maxLength={8}
                          value={form.addrCep}
                          onChange={(e) => setForm({ ...form, addrCep: e.target.value.replace(/\D/g, "") })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Logradouro</label>
                        <input
                          className="input"
                          placeholder="Rua, Avenida..."
                          value={form.addrStreet}
                          onChange={(e) => setForm({ ...form, addrStreet: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Número</label>
                        <input
                          className="input"
                          placeholder="S/N ou número"
                          value={form.addrNumber}
                          onChange={(e) => setForm({ ...form, addrNumber: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Complemento</label>
                        <input
                          className="input"
                          placeholder="Apto, bloco..."
                          value={form.addrComplement}
                          onChange={(e) => setForm({ ...form, addrComplement: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Bairro</label>
                        <input
                          className="input"
                          value={form.addrNeighborhood}
                          onChange={(e) => setForm({ ...form, addrNeighborhood: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Município</label>
                        <input
                          className="input"
                          value={form.addrCity}
                          onChange={(e) => setForm({ ...form, addrCity: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">UF</label>
                        <select
                          className="select"
                          value={form.addrState}
                          onChange={(e) => setForm({ ...form, addrState: e.target.value })}
                        >
                          <option value="">UF</option>
                          {["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"].map((uf) => (
                            <option key={uf} value={uf}>{uf}</option>
                          ))}
                        </select>
                      </div>
                      <div className="p360-span-2" style={{ marginTop: 8, paddingTop: 10, borderTop: "1px solid var(--border, #e5e7eb)" }}>
                        <strong style={{ fontSize: 12, color: "var(--muted, #64748b)", textTransform: "uppercase", letterSpacing: 0.4 }}>
                          Contato de emergência / Responsável legal
                        </strong>
                      </div>
                      <div>
                        <label className="field-label">Nome do contato / responsável</label>
                        <input
                          className="input"
                          value={form.emergName}
                          onChange={(e) => setForm({ ...form, emergName: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Vínculo / parentesco</label>
                        <input
                          className="input"
                          placeholder="Ex: Mãe, Cônjuge, Curador"
                          value={form.emergRelationship}
                          onChange={(e) => setForm({ ...form, emergRelationship: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-label">Telefone de emergência</label>
                        <input
                          className="input mono"
                          value={form.emergPhone}
                          onChange={(e) => setForm({ ...form, emergPhone: e.target.value })}
                        />
                      </div>
                      <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 6 }}>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={form.emergIsLegalGuardian}
                            onChange={(e) => setForm({ ...form, emergIsLegalGuardian: e.target.checked })}
                          />
                          Responsável legal (menor / curatelado)
                        </label>
                      </div>
                      {canMoney && (
                      <div>
                        <label className="field-label">Valor estimado (R$)</label>
                        <input
                          className="input mono"
                          value={form.estimatedValueReais}
                          onChange={(e) => setForm({ ...form, estimatedValueReais: e.target.value })}
                        />
                      </div>
                      )}
                      {clinical && (
                      <>
                      <div className="p360-span-2">
                        <label className="field-label">Alergias (destaque vermelho no topo)</label>
                        <input
                          className="input"
                          value={form.allergies}
                          onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                          placeholder="Ex: Dipirona, Penicilina ou Nenhuma conhecida"
                        />
                      </div>
                      <div className="p360-span-2">
                        <label className="field-label">Medicamentos em uso</label>
                        <input
                          className="input"
                          value={form.medications}
                          onChange={(e) => setForm({ ...form, medications: e.target.value })}
                        />
                      </div>
                      <div className="p360-span-2">
                        <label className="field-label">Queixa principal</label>
                        <textarea
                          className="textarea"
                          rows={2}
                          value={form.chiefComplaint}
                          onChange={(e) => setForm({ ...form, chiefComplaint: e.target.value })}
                        />
                      </div>
                      </>
                      )}
                    </div>

                    {!clinical && (
                      <p className="ex-privacy">
                        Alergias, queixa, triagem e prontuário ficam com a equipe clínica. A recepção cuida do cadastro.
                      </p>
                    )}

                    {clinical && patient?.triage && Object.keys(patient.triage).length > 0 && (
                      <div className="p360-triage-box">
                        <div className="p360-section-title" style={{ marginBottom: 8 }}>
                          Pré-Triagem Digital Preenchida
                        </div>
                        <div className="p360-triage-grid">
                          {Object.entries(patient.triage).map(([k, v]) => (
                            <div key={k}>
                              <span className="p360-triage-key">{k}: </span>
                              <span>{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </form>
                )}

                {tab === "assinaturas" && patient?.id && canMoney && <ContratosPaciente patientId={patient.id} onEnviado={() => setAssinou((n) => n + 1)} />}
                {tab === "assinaturas" && patient?.id && <AssinaturasPanel key={assinou} patientId={patient.id} clinical={clinical} aberto={enviarFicha} />}

                {tab === "resumo" && patient && canMoney && (
                  <label className="es-caixa es-check">
                    <input
                      type="checkbox"
                      checked={patient.autoMessages !== false}
                      onChange={async (e) => {
                        try {
                          await api.automacoes.paciente(patient.id, e.target.checked);
                          setFeedback({ kind: "ok", msg: e.target.checked ? "O paciente volta a receber as mensagens automáticas." : "O paciente não recebe mais mensagens automáticas." });
                          await loadPatient();
                        } catch (err) {
                          setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não deu certo." });
                        }
                      }}
                    />
                    Recebe mensagens automáticas no WhatsApp
                  </label>
                )}
                {tab === "resumo" && patient && canMoney && (
                  <label className="es-caixa es-check">
                    <input
                      type="checkbox"
                      checked={patient.onlineBooking !== false}
                      onChange={async (e) => {
                        try {
                          await api.clientes.link(patient.id, e.target.checked);
                          setFeedback({ kind: "ok", msg: e.target.checked ? "O paciente pode agendar pelo link." : "O paciente não agenda mais pelo link. A equipe continua podendo agendar." });
                          await loadPatient();
                        } catch (err) {
                          setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não deu certo." });
                        }
                      }}
                    />
                    Pode agendar sozinho pelo link da clínica
                  </label>
                )}

                {tab === "resumo" && patient?.id && isGestao && (
                  <ConsentimentosPanel patientId={patient.id} />
                )}

                {tab === "prontuario" && clinical && (
                  <div className="p360-section">
                    {patient && (
                      <ClinicalProvenancePanel
                        patientId={patient.id}
                        allergies={data?.structuredAllergies || []}
                        medications={data?.structuredMedications || []}
                        legacyAllergies={patient.allergies}
                        legacyMedications={patient.medications}
                        canEdit={canProntuario}
                        onChanged={() => {
                          void loadPatient();
                        }}
                      />
                    )}
                    <form onSubmit={handleAddNote} className="p360-section">
                      <div className="p360-section-head">
                        <h3 className="p360-section-title">Nova evolução</h3>
                        <div className="asp-linha">
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab("anamnese")}><ClipboardList size={14} /> Usar uma ficha</button>
                          <button type="submit" className="btn btn-primary btn-sm">
                            <Plus size={14} /> Registrar evolução
                          </button>
                        </div>
                      </div>

                      <div className="p360-form-grid">
                        <label className="field">
                          <span className="field-label">Data e hora do atendimento</span>
                          <input
                            className="input"
                            type="datetime-local"
                            value={encounterAt}
                            required={Boolean(encounterModality)}
                            onChange={(e) => {
                              setEncounterAt(e.target.value);
                              setTelemedicineAcknowledged(false);
                            }}
                          />
                        </label>
                        <label className="field">
                          <span className="field-label">Modalidade do atendimento</span>
                          <select
                            className="input"
                            value={encounterModality}
                            required={Boolean(encounterAt)}
                            onChange={(e) => {
                              setEncounterModality(e.target.value);
                              setTelemedicineAcknowledged(false);
                            }}
                          >
                            <option value="">Selecionar modalidade</option>
                            <option value="presencial">Presencial</option>
                            <option value="telemedicina">Telemedicina</option>
                          </select>
                        </label>
                      </div>
                      {encounterModality === "telemedicina" && (
                        <label className="field-label">
                          <input
                            type="checkbox"
                            required
                            checked={telemedicineAcknowledged}
                            onChange={(e) => setTelemedicineAcknowledged(e.target.checked)}
                          />{" "}
                          Registrei a ciência do paciente ou responsável sobre o teleatendimento.
                        </label>
                      )}

                      <div className="p360-form-grid">
                        <div>
                          <label className="field-label">Objetivo e queixa</label>
                          <textarea
                            className="textarea"
                            rows={2}
                            value={soap.subjective}
                            onChange={(e) => setSoap({ ...soap, subjective: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="field-label">Procedimento realizado</label>
                          <textarea
                            className="textarea"
                            rows={2}
                            value={soap.objective}
                            onChange={(e) => setSoap({ ...soap, objective: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="field-label">Avaliação e resultado</label>
                          <textarea
                            className="textarea"
                            rows={2}
                            value={soap.assessment}
                            onChange={(e) => setSoap({ ...soap, assessment: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="field-label">Orientações e próximos passos</label>
                          <textarea
                            className="textarea"
                            rows={2}
                            value={soap.plan}
                            onChange={(e) => setSoap({ ...soap, plan: e.target.value })}
                          />
                        </div>
                      </div>

                      {(() => {
                                          const cdsAlerts = checkPrescriptionCds(rxItems, patient?.allergies, patient?.medications);
                        const hasHard = cdsAlerts.some((a) => a.severity === "hard");
                        if (cdsAlerts.length === 0) return null;
                        return (
                          <div className="es-avisos" style={{ marginTop: 10 }}>
                            {cdsAlerts.map((a) => (
                              <div key={a.id} className={`es-aviso ${a.severity === "hard" ? "is-err" : "is-warn"}`}>
                                <div>
                                  <strong>{a.title}</strong>
                                  <div className="es-fraco">{a.detail}</div>
                                </div>
                              </div>
                            ))}
                            <div className="es-fraco" style={{ padding: "2px 4px" }}>
                              <strong>Governança clínica:</strong> alertas de apoio à decisão (regras iniciais demonstrativas — exigem revisão e validação pelo responsável técnico/clínico; não bloqueiam a prescrição).
                            </div>
                            {hasHard && (
                              <input
                                className="input"
                                placeholder="Observação / justificativa clínica opcional (registrada na auditoria se preenchida)..."
                                value={cdsOverrideReason}
                                onChange={(e) => setCdsOverrideReason(e.target.value)}
                              />
                            )}
                          </div>
                        );
                      })()}

                      <div className="p360-rx-editor">
                        <div className="p360-section-head">
                          <span className="field-label" style={{ margin: 0 }}>
                            Prescrição estruturada (DCB/ANVISA · Receita Simples ou Controlada)
                          </span>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setRxItems([...rxItems, emptyRxItem()])}
                          >
                            <Plus size={13} /> Item
                          </button>
                        </div>
                        {receitasPadrao.length > 0 && (
                          <div className="rp-usar">
                            <select
                              className="select"
                              aria-label="Usar receita padrão"
                              value=""
                              onChange={(e) => {
                                const r = receitasPadrao.find((x) => x.id === e.target.value);
                                if (!r) return;
                                const novos = r.itens.map((i): RxDraftItem => ({ ...emptyRxItem(), ...i, drug: i.medication, prescriptionType: (i.prescriptionType || "simples") as PrescriptionType }));
                                setRxItems([...rxItems.filter((x) => x.drug.trim() || (x.activeIngredient || "").trim()), ...novos]);
                              }}
                            >
                              <option value="">Usar receita padrão…</option>
                              {receitasPadrao.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
                            </select>
                            <span className="field-hint">Confira os itens antes de salvar.</span>
                          </div>
                        )}
                        {rxItems.map((rx, idx) => {
                          const suggestions = dcbSuggestions[idx] || [];
                          const isNotif = rx.prescriptionType === "notificacao_a" || rx.prescriptionType === "notificacao_b";
                          return (
                            <div
                              key={idx}
                              style={{
                                display: "grid",
                                gap: 6,
                                padding: 10,
                                borderRadius: 10,
                                border: "1px solid var(--borda)",
                                background: "var(--superficie)",
                                marginBottom: 8,
                              }}
                            >
                              <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr auto", gap: 6, alignItems: "center" }}>
                                <div style={{ position: "relative" }}>
                                  <input
                                    className="input"
                                    placeholder="Princípio ativo (DCB) ou nome comercial (ex.: Amoxicilina, Rivotril)..."
                                    value={rx.drug}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const next = [...rxItems];
                                      next[idx] = { ...rx, drug: val };
                                      setRxItems(next);
                                      if (val.trim().length >= 2) {
                                        api.admin
                                          .searchDcb(val.trim(), 8)
                                          .then((res) => setDcbSuggestions((prev) => ({ ...prev, [idx]: res.items || [] })))
                                          .catch(() => {});
                                      } else {
                                        setDcbSuggestions((prev) => ({ ...prev, [idx]: [] }));
                                      }
                                    }}
                                  />
                                  {suggestions.length > 0 && (
                                    <div
                                      style={{
                                        position: "absolute",
                                        zIndex: 30,
                                        left: 0,
                                        right: 0,
                                        top: "100%",
                                        marginTop: 2,
                                        background: "var(--superficie)",
                                        border: "1px solid var(--borda)",
                                        borderRadius: 8,
                                        boxShadow: "0 8px 24px rgba(0,0,0,0.14)",
                                        maxHeight: 200,
                                        overflowY: "auto",
                                      }}
                                    >
                                      {suggestions.map((s) => (
                                        <button
                                          key={s.dcbCode}
                                          type="button"
                                          style={{
                                            width: "100%",
                                            textAlign: "left",
                                            padding: "7px 10px",
                                            border: 0,
                                            borderBottom: "1px solid var(--borda)",
                                            background: "transparent",
                                            cursor: "pointer",
                                            fontSize: 12.5,
                                          }}
                                          onClick={() => {
                                            const next = [...rxItems];
                                            next[idx] = {
                                              ...rx,
                                              drug: s.dcbName,
                                              activeIngredient: s.dcbName,
                                              dcbCode: s.dcbCode,
                                              concentration: rx.concentration || s.defaultConcentration,
                                              pharmaceuticalForm: rx.pharmaceuticalForm || s.defaultForm,
                                              route: rx.route || s.defaultRoute,
                                              prescriptionType: s.prescriptionType,
                                              anvisaList: s.anvisaList,
                                            };
                                            setRxItems(next);
                                            setDcbSuggestions((prev) => ({ ...prev, [idx]: [] }));
                                          }}
                                        >
                                          <div style={{ fontWeight: 700 }}>
                                            {s.dcbName}{" "}
                                            <span style={{ fontWeight: 500, opacity: 0.7 }}>· DCB {s.dcbCode}</span>
                                          </div>
                                          <div style={{ fontSize: 11, color: "var(--tinta-2)" }}>
                                            {s.defaultConcentration} · {s.defaultForm} · {s.anvisaList}
                                          </div>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <select
                                  className="input"
                                  aria-label="Tipo de receita"
                                  value={rx.prescriptionType || "simples"}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, prescriptionType: e.target.value as PrescriptionType };
                                    setRxItems(next);
                                  }}
                                >
                                  <option value="simples">Receita Simples</option>
                                  <option value="antimicrobiano">Antimicrobiano (RDC 471)</option>
                                  <option value="controle_especial_c1">Controle Especial C1 (2 vias)</option>
                                  <option value="notificacao_b">Notificação B (Azul)</option>
                                  <option value="notificacao_a">Notificação A (Amarela)</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  title="Remover item da prescrição"
                                  aria-label="Remover item da prescrição"
                                  onClick={() => {
                                    if (rxItems.length <= 1) {
                                      setRxItems([emptyRxItem()]);
                                    } else {
                                      setRxItems(rxItems.filter((_, i) => i !== idx));
                                    }
                                    setDcbSuggestions((prev) => ({ ...prev, [idx]: [] }));
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              <div className="rx-campos">
                                <input
                                  className="input"
                                  placeholder="Concentração (500 mg)"
                                  value={rx.concentration || ""}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, concentration: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                                <input
                                  className="input"
                                  placeholder="Forma (Comprimido)"
                                  value={rx.pharmaceuticalForm || ""}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, pharmaceuticalForm: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                                <input
                                  className="input"
                                  placeholder="Via (Oral)"
                                  value={rx.route || ""}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, route: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                                <input
                                  className="input"
                                  placeholder="Qtd. (1 caixa / 30 cp)"
                                  value={rx.quantity || ""}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, quantity: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                              </div>
                              <div className="rx-campos">
                                <input
                                  className="input"
                                  placeholder="Posologia (ex.: 1 cp)"
                                  value={rx.dosage}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, dosage: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                                <input
                                  className="input"
                                  placeholder="Frequência (8/8h)"
                                  value={rx.frequency || ""}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, frequency: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                                <input
                                  className="input"
                                  placeholder="Duração (7 dias)"
                                  value={rx.duration || ""}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, duration: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                                <input
                                  className="input"
                                  placeholder="Orientação adicional"
                                  value={rx.instructions}
                                  onChange={(e) => {
                                    const next = [...rxItems];
                                    next[idx] = { ...rx, instructions: e.target.value };
                                    setRxItems(next);
                                  }}
                                />
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: 12 }}>
                                {rx.dcbCode && <span className="badge badge-neutral">DCB {rx.dcbCode}</span>}
                                {rx.anvisaList && <span className="badge badge-warn">{rx.anvisaList}</span>}
                                <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(rx.continuousUse)}
                                    onChange={(e) => {
                                      const next = [...rxItems];
                                      next[idx] = { ...rx, continuousUse: e.target.checked };
                                      setRxItems(next);
                                    }}
                                  />
                                  Uso contínuo
                                </label>
                                {isNotif && (
                                  <input
                                    className="input"
                                    style={{ maxWidth: 220, height: 28, fontSize: 12 }}
                                    placeholder="Nº Notificação VISA (obrigatório A/B)"
                                    value={rx.notificationNumber || ""}
                                    onChange={(e) => {
                                      const next = [...rxItems];
                                      next[idx] = { ...rx, notificationNumber: e.target.value };
                                      setRxItems(next);
                                    }}
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </form>

                    <div className="p360-list" style={{ marginTop: 16 }}>
                      {(data?.notes || []).length === 0 ? (
                        <div style={{ color: "var(--tinta-2)", padding: 12 }}>
                          Nenhuma evolução clínica registrada ainda.
                        </div>
                      ) : (
                        (data?.notes || []).map((n) => (
                          <div key={n.id} className="p360-list-row">
                            <div className="p360-row-top">
                              <strong>
                                {n.encounterAt ? "Registro em " : ""}{formatDateBr(n.createdAt)} · {n.professionalName || "Profissional"}
                                {n.parentNoteId ? (
                                  <span className="badge badge-warn" style={{ marginLeft: 8 }}>Adendo / Retificação</span>
                                ) : n.status !== "draft" ? (
                                  <span className="badge badge-ok" style={{ marginLeft: 8 }}>Finalizada</span>
                                ) : (
                                  <span className="badge badge-neutral" style={{ marginLeft: 8 }}>Rascunho</span>
                                )}
                              </strong>
                              <div className="p360-inline-actions">
                                {n.status !== "draft" && <ApagarRegistro tipo="nota" id={n.id} nome="nota" onApagado={() => void loadPatient()} />}
                                {!n.parentNoteId && n.status !== "draft" && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => {
                                      setAmendFor(amendFor === n.id ? null : n.id);
                                      setAmendReason("");
                                      setAmendContent("");
                                    }}
                                  >
                                    + Adendo
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setPrintDoc({ kind: "relatorio", note: n })}
                                >
                                  <Printer size={13} /> Relatório
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setPrintDoc({ kind: "receita", note: n })}
                                >
                                  Receita
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setPrintDoc({ kind: "atestado", note: n })}
                                >
                                  Atestado
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setPrintDoc({ kind: "guia", note: n })}
                                >
                                  Guia
                                </button>
                              </div>
                            </div>
                            {n.encounterAt && (
                              <div>
                                Atendimento {n.encounterModality === "telemedicina" ? "por telemedicina" : "presencial"} ·{" "}
                                {new Date(n.encounterAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                              </div>
                            )}
                            {(n.bodyMarks || []).length > 0 && (
                              <div className="p360-mark-chips">
                                {(n.bodyMarks || []).map((m, i) => (
                                  <span key={i} className="p360-mark-chip">
                                    {[m.label, m.note].filter(Boolean).join(": ")}
                                  </span>
                                ))}
                              </div>
                            )}
                            {n.parentNoteId && (
                              <div className="p360-soap-block">
                                {n.amendmentReason && (
                                  <div className="p360-soap-line">
                                    <strong>Motivo:</strong> {n.amendmentReason}
                                  </div>
                                )}
                                {n.content && (
                                  <div className="p360-soap-line">
                                    <strong>Adendo:</strong> {n.content}
                                  </div>
                                )}
                              </div>
                            )}
                            {amendFor === n.id && (
                              <div className="es-caixa" style={{ marginTop: 8 }}>
                                <div className="es-linha-topo">
                                  <span>Novo adendo / retificação (registro imutável CFM 1.821)</span>
                                </div>
                                <input
                                  className="input"
                                  placeholder="Motivo do adendo (ex: Corrigir o lote informado)"
                                  value={amendReason}
                                  onChange={(e) => setAmendReason(e.target.value)}
                                />
                                <textarea
                                  className="textarea"
                                  rows={2}
                                  placeholder="Texto do adendo ou retificação..."
                                  value={amendContent}
                                  onChange={(e) => setAmendContent(e.target.value)}
                                />
                                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAmendFor(null)}>
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={async () => {
                                      if (!patient) return;
                                      try {
                                        await api.admin.addNoteAmendment(patient.id, n.id, {
                                          reason: amendReason,
                                          content: amendContent,
                                        });
                                        setAmendFor(null);
                                        setAmendReason("");
                                        setAmendContent("");
                                        setFeedback({
                                          kind: "ok",
                                          msg: "Adendo registrado e vinculado à evolução original.",
                                        });
                                        await loadPatient();
                                        onChanged();
                                      } catch (err) {
                                        setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Erro ao registrar adendo." });
                                      }
                                    }}
                                  >
                                    Salvar adendo
                                  </button>
                                </div>
                              </div>
                            )}
                            <div className="p360-soap-block">
                              {n.subjective && (
                                <div className="p360-soap-line">
                                  <strong>Objetivo:</strong> {n.subjective}
                                </div>
                              )}
                              {n.objective && (
                                <div className="p360-soap-line">
                                  <strong>Procedimento:</strong> {n.objective}
                                </div>
                              )}
                              {n.assessment && (
                                <div className="p360-soap-line">
                                  <strong>Avaliação:</strong> {n.assessment}
                                </div>
                              )}
                              {n.plan && (
                                <div className="p360-soap-line">
                                  <strong>Orientações:</strong> {n.plan}
                                </div>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {tab === "propostas" && canPlans && (
                  <div className="p360-section">
                    <form onSubmit={handleCreateProposal} className="p360-section">
                      <div className="p360-section-head">
                        <h3 className="p360-section-title">Novo orçamento</h3>
                        <button type="submit" className="btn btn-primary btn-sm">
                          <Plus size={14} /> Gerar orçamento
                        </button>
                      </div>
                      <div className="p360-form-grid">
                        <div className="p360-span-2">
                          <label className="field-label">Título do orçamento</label>
                          <input
                            className="input"
                            placeholder="Ex.: Harmonização facial completa"
                            value={propTitle}
                            onChange={(e) => setPropTitle(e.target.value)}
                          />
                        </div>
                      </div>
                      {propItems.map((it, idx) => (
                        <div key={idx} className="p360-prop-item-row">
                          <div className="p360-prop-escolha">
                            <select
                              className="select"
                              aria-label={`Procedimento ${idx + 1}`}
                              value={it.origem}
                              onChange={(e) => {
                                const origem = e.target.value;
                                const s = context?.services.find((x) => `servico:${x.id}` === origem);
                                const p = planosAVenda.find((x) => `plano:${x.id}` === origem);
                                const nome = s?.name || p?.name || "";
                                const preco = s?.priceCents ?? p?.priceCents ?? 0;
                                setPropItems(propItems.map((x, i) => (i === idx ? { ...x, origem, title: nome, unitReais: nome && preco ? deCentavos(preco) : "" } : x)));
                                if (nome && !propTitle.trim()) setPropTitle(nome);
                              }}
                            >
                              <option value="">Escolha o procedimento…</option>
                              {Boolean(context?.services.length) && <optgroup label="Serviços">{context?.services.map((s) => <option key={s.id} value={`servico:${s.id}`}>{s.name}</option>)}</optgroup>}
                              {(["plano", "pacote"] as const).map((k) => {
                                const l = planosAVenda.filter((p) => p.kind === k);
                                return l.length > 0 && <optgroup key={k} label={k === "plano" ? "Planos" : "Pacotes"}>{l.map((p) => <option key={p.id} value={`plano:${p.id}`}>{p.name}</option>)}</optgroup>;
                              })}
                              <option value="outro">Outro (escrever)</option>
                            </select>
                            {it.origem === "outro" && (
                              <input
                                className="input"
                                aria-label={`Nome do item ${idx + 1}`}
                                placeholder="Nome do procedimento"
                                maxLength={160}
                                value={it.title}
                                onChange={(e) => setPropItems(propItems.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                              />
                            )}
                            {it.origem.startsWith("plano:") && <span className="field-hint">{planosAVenda.find((p) => `plano:${p.id}` === it.origem)?.items.map((i) => `${i.sessions}× ${i.name}`).join(" + ")}</span>}
                          </div>
                          <input
                            type="number"
                            min={1}
                            className="input mono"
                            value={it.qty}
                            onChange={(e) => {
                              const next = [...propItems];
                              next[idx] = { ...it, qty: Number(e.target.value) || 1 };
                              setPropItems(next);
                            }}
                          />
                          <input
                            className="input mono"
                            placeholder="Valor R$"
                            value={it.unitReais}
                            onChange={(e) => {
                              const next = [...propItems];
                              next[idx] = { ...it, unitReais: e.target.value };
                              setPropItems(next);
                            }}
                          />
                          {propItems.length > 1 && (
                            <button
                              type="button"
                              className="pulso-icon-btn"
                              onClick={() => setPropItems(propItems.filter((_, i) => i !== idx))}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ alignSelf: "flex-start" }}
                        onClick={() =>
                          setPropItems([...propItems, PROP_VAZIO])
                        }
                      >
                        <Plus size={13} /> Adicionar item
                      </button>
                      <fieldset className="orc-cond">
                        <legend className="field-label">Condições que o paciente vê no orçamento</legend>
                        {CONDICOES.map((c) => (
                          <div key={c.id}>
                            <input id={`orc-${c.id}`} type="checkbox" checked={condicoes[c.id].on} onChange={(e) => setCondicoes({ ...condicoes, [c.id]: { ...condicoes[c.id], on: e.target.checked } })} />
                            <label htmlFor={`orc-${c.id}`}>{c.antes}</label>
                            <input type="number" className="input mono" aria-label={c.numero} min={c.min} max={c.max} step={1} disabled={!condicoes[c.id].on} value={condicoes[c.id].n || ""} onChange={(e) => setCondicoes({ ...condicoes, [c.id]: { on: true, n: Math.trunc(Number(e.target.value)) } })} />
                            <label htmlFor={`orc-${c.id}`}>{c.depois}</label>
                          </div>
                        ))}
                        <span className="field-hint">Nada marcado, nada aparece. O desconto é só um aviso: não muda o total.</span>
                      </fieldset>
                    </form>

                    <div className="p360-list" style={{ marginTop: 16 }}>
                      {(data?.proposals || []).length === 0 ? (
                        <div style={{ color: "var(--tinta-2)", padding: 12 }}>
                          Nenhum orçamento enviado para este paciente.
                        </div>
                      ) : (
                        (data?.proposals || []).map((pr) => (
                          <div key={pr.id} className="p360-list-row">
                            <div className="p360-row-top">
                              <div>
                                <strong>{pr.title}</strong>
                                <div style={{ fontSize: 12, color: "var(--tinta-2)" }}>
                                  {formatDateBr(pr.createdAt)} ·{" "}
                                  <span className="mono">{formatCurrency(pr.totalCents)}</span>
                                </div>
                              </div>
                              <div className="p360-inline-actions">
                                <ApagarRegistro tipo="orcamento" id={pr.id} nome={pr.title} onApagado={() => void loadPatient()} />
                                <span className={`badge ${pr.saleId ? "badge-ok" : "badge-neutral"}`}>{pr.saleId ? (pr.assinadoEm ? "Assinado: virou venda e contrato" : "Virou venda") : pr.contratoPendente ? "Assinado, falta aprovar" : pr.assinadoEm ? "Assinado, falta virar venda" : pr.status === "sent" && !pr.enviadoEm ? "Ainda não enviado" : STATUS_ORCAMENTO[pr.status] || pr.status}</span>
                                {pr.contratoPendente && <span className="field-hint">Aprove em Hoje ou em Contratos.</span>}
                                {canMoney && !pr.saleId && !pr.contratoPendente && (
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setEnviarOrc(pr.id)}><Send size={13} /> {pr.enviadoEm ? "Enviar de novo" : "Enviar para assinar"}</button>
                                )}
                                {canMoney && !pr.saleId && !pr.contratoPendente && pr.assinadoEm && pr.status !== "declined" && (
                                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(`/admin/caixa/orcamento-${pr.id}`)}><ShoppingBag size={13} /> Transformar em venda</button>
                                )}
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => !imprimirOrcamento({ proposal: { ...pr, items: pr.items || [], sentAt: pr.sentAt || pr.createdAt }, clinic: { ...data?.clinic, name: data?.clinic?.name || "" }, patient: { name: patient?.name || "" }, professional: pr.professionalName ? { name: pr.professionalName } : null }) && setFeedback({ kind: "err", msg: "O navegador bloqueou a janela. Libere os pop-ups do sistema." })}><Printer size={13} /> PDF</button>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {tab === "propostas" && canMoney && patient && (() => {
                  const pr = data?.proposals?.find((x) => x.id === enviarOrc);
                  return pr && <EnviarOrcamento key={pr.id} patientId={patient.id} orcamento={{ ...pr, items: pr.items || [] }} servicos={context?.services} onClose={() => setEnviarOrc(null)} onEnviado={() => { void loadPatient(); onChanged(); }} />;
                })()}

                {tab === "financeiro" && canMoney && (
                  <div className="p360-section">
                    {patient?.id && <HistoricoComercial patientId={patient.id} />}
                    <h3 className="p360-section-title">
                      Pagamentos e cobranças ({data?.transactions?.length || 0})
                    </h3>
                    <div className="p360-list">
                      {(data?.transactions || []).map((tx) => (
                        <button key={tx.id} type="button" className="p360-list-row pg-linha" onClick={() => setPagamento(tx)}>
                          <div className="p360-row-top">
                            <div>
                              <strong>{tx.description}</strong>
                              <div style={{ fontSize: 12, color: "var(--tinta-2)" }}>
                                {nomeDaForma(tx.method)} · {tx.dueDate ? formatDateBr(tx.dueDate) : "—"}
                              </div>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              <div className="mono" style={{ fontWeight: 700 }}>
                                {formatCurrency(tx.amountCents)}
                              </div>
                              <span
                                className={`badge ${tx.status === "paid" ? "badge-ok" : tx.status === "cancelled" ? "badge-neutral" : "badge-warn"}`}
                              >
                                {tx.status === "paid" ? "Pago" : tx.status === "cancelled" ? "Cancelado" : "Pendente"}
                              </span>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                    {pagamento && <PagamentoJanela pagamento={pagamento} phone={patient?.phone} onClose={() => setPagamento(null)} />}
                  </div>
                )}
              </>
            )}
          </div>

          {atendimento && clinical && (
            <div className={`p360-atend${desfecho.open ? " is-open" : ""}`}>
              {!desfecho.open ? (
                <div className="p360-atend-bar">
                  <span className="p360-atend-live" aria-hidden="true" />
                  <span className="p360-atend-text">
                    <strong>Em atendimento</strong>
                    <span>Registre a evolução e finalize quando terminar.</span>
                  </span>
                  {(data?.notes || []).length > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setPrintDoc({ kind: "relatorio", note: (data?.notes || [])[0] })}
                      title="Relatório da última evolução, para imprimir ou salvar em PDF"
                    >
                      <Printer size={16} /> Relatório
                    </button>
                  )}
                  <button type="button" className="btn btn-primary" onClick={() => setDesfecho((d) => ({ ...d, open: true }))}>
                    <Check size={16} /> Finalizar atendimento
                  </button>
                </div>
              ) : (
                <div className="p360-desfecho">
                  <div className="p360-desfecho-head">
                    <strong>Desfecho</strong>
                    <span>O que a recepção faz depois</span>
                  </div>
                  <div className="p360-desfecho-opts" role="radiogroup" aria-label="Desfecho do atendimento">
                    {(
                      [
                        ["liberar", "Liberar", "Atendimento concluído"],
                        ["retorno", "Retorno", "A recepção agenda"],
                        ["encaminhar", "Encaminhar", "Outro serviço"],
                      ] as Array<[DesfechoTipo, string, string]>
                    ).map(([k, label, hint]) => (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={desfecho.tipo === k}
                        className={`p360-desfecho-opt${desfecho.tipo === k ? " is-on" : ""}`}
                        onClick={() => setDesfecho((d) => ({ ...d, tipo: k }))}
                      >
                        <strong>{label}</strong>
                        <span>{hint}</span>
                      </button>
                    ))}
                  </div>
                  {desfecho.tipo === "retorno" && (
                    <div className="p360-desfecho-row">
                      <label className="field-label" htmlFor="ret-dias">
                        Retorno em
                      </label>
                      <div className="p360-ret-chips">
                        {["7", "15", "30", "60", "90", "180"].map((d) => (
                          <button
                            key={d}
                            type="button"
                            className={`ex-chip${desfecho.retornoDias === d ? " is-on" : ""}`}
                            onClick={() => setDesfecho((x) => ({ ...x, retornoDias: d }))}
                          >
                            {d} dias
                          </button>
                        ))}
                        <input
                          id="ret-dias"
                          className="input mono p360-ret-input"
                          inputMode="numeric"
                          value={desfecho.retornoDias}
                          onChange={(e) => setDesfecho((x) => ({ ...x, retornoDias: e.target.value.replace(/\D/g, "").slice(0, 3) }))}
                          aria-label="Dias até o retorno"
                        />
                      </div>
                    </div>
                  )}
                  {desfecho.tipo === "encaminhar" && (
                    <div className="p360-desfecho-row">
                      <label className="field-label" htmlFor="encaminha">
                        Encaminhar para
                      </label>
                      <input
                        id="encaminha"
                        className="input"
                        value={desfecho.encaminhamento}
                        onChange={(e) => setDesfecho((x) => ({ ...x, encaminhamento: e.target.value }))}
                        placeholder="Ex.: Dermatologista, cirurgião plástico"
                      />
                    </div>
                  )}
                  <div className="p360-desfecho-row">
                    <label className="field-label" htmlFor="recado-rec">
                      Recado para a recepção (sem dado clínico)
                    </label>
                    <input
                      id="recado-rec"
                      className="input"
                      value={desfecho.recado}
                      onChange={(e) => setDesfecho((x) => ({ ...x, recado: e.target.value }))}
                      placeholder="Ex.: marcar o retoque"
                    />
                  </div>
                  <div className="p360-desfecho-foot">
                    <button type="button" className="btn btn-ghost" onClick={() => setDesfecho((d) => ({ ...d, open: false }))}>
                      Voltar
                    </button>
                    <button type="button" className="btn btn-primary" disabled={desfecho.busy} onClick={() => void finalizar()}>
                      <Check size={16} /> {desfecho.busy ? "Finalizando…" : "Finalizar e avisar a recepção"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {printDoc && patient && (
        <DocumentoClinico
          kind={printDoc.kind}
          note={printDoc.note}
          clinic={data?.clinic}
          patient={{ id: patient.id, name: patient.name, cpf: patient.cpf, birthDate: patient.birthDate, phone: patient.phone, address: patient.addressLine || "" }}
          onClose={() => setPrintDoc(null)}
        />
      )}
    </>
  );
};

