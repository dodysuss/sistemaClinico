import { Paginacao, usePaginacao } from "../components/Paginacao";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, Megaphone, Merge, Tags, MessageCircle, Search, Upload, UserRound } from "lucide-react";
import {
  api,
  ApiError,
  formatCurrency,
  formatDateBr,
  type AdminContextResponse,
  type PatientListItem,
} from "../lib/api";
import { navigate } from "../lib/router";
import { Cadastros, Etiqueta, useLista } from "../components/Cadastros";
import { ClinicStat, type ClinicTone } from "../components/ClinicStat";
import type { ClinicIconName } from "../lib/clinic-icons";
import { ImportarClientes, UnirCadastros } from "../components/ClientesFerramentas";
import { ListaOrigens } from "../components/ComoConheceu";
import { accessesOf } from "../lib/spaces";
import { PatientDrawer360 } from "../components/PatientDrawer360";
import { formatPhoneBr } from "./AdminConversas";
import "../styles/whatsapp.css";

type Segment = "todos" | "leads" | "recorrentes" | "em_risco" | "novos" | "whatsapp";
type Extra = "" | "aniversario" | "plano" | "aberto" | "sem_assinatura";
type SortKey = "recentes" | "nome" | "ultima_visita" | "valor" | "ultima_mensagem";

const DAY = 86_400_000;
const RISK_DAYS = 120;

const SOURCE_LABEL: Record<string, string> = {
  site: "Site",
  google: "Google",
  instagram: "Instagram",
  indicacao: "Indicação",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  balcao: "Balcão",
  importacao: "Planilha importada",
  manual: "Cadastro da equipe",
};

const sourceLabel = (s: string) => SOURCE_LABEL[String(s || "").toLowerCase()] || (s ? s[0].toUpperCase() + s.slice(1) : "—");

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor((Date.now() - t) / DAY) : null;
}

function segmentsOf(p: PatientListItem): Set<Segment> {
  const out = new Set<Segment>(["todos"]);
  if (p.appointmentsCount === 0 && p.totalPaidCents === 0) out.add("leads");
  if (p.appointmentsCount >= 2) out.add("recorrentes");
  const since = daysSince(p.lastVisitAt);
  if (!p.nextAppointmentAt && since !== null && since >= RISK_DAYS) out.add("em_risco");
  const age = daysSince(p.createdAt);
  if (age !== null && age <= 30) out.add("novos");
  if (p.waContactId) out.add("whatsapp");
  return out;
}

function relative(iso: string | null): string {
  const d = daysSince(iso);
  if (d === null) return "—";
  if (d <= 0) return "hoje";
  if (d === 1) return "ontem";
  if (d < 30) return `há ${d} dias`;
  if (d < 365) return `há ${Math.round(d / 30)} meses`;
  return `há ${Math.round(d / 365)} ano(s)`;
}

function csvCell(v: unknown): string {
  let s = String(v ?? "");
  // Evita formula injection quando abrir no Excel/Sheets.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const mesDeHoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(5, 7);
const EXTRAS: Record<Exclude<Extra, "">, { label: string; vale: (p: PatientListItem) => boolean }> = {
  aniversario: { label: "Aniversário neste mês", vale: (p) => String(p.birthDate || "").slice(5, 7) === mesDeHoje() },
  plano: { label: "Com plano ativo", vale: (p) => Boolean(p.hasActivePlan) },
  aberto: { label: "Com valor em aberto", vale: (p) => (p.openCents || 0) > 0 },
  sem_assinatura: { label: "Sem documento assinado", vale: (p) => !p.hasSigned },
};

const SEGMENTS: { id: Segment; label: string; hint: string; icon: ClinicIconName; tone: ClinicTone }[] = [
  { id: "todos", label: "Todos", hint: "Base completa", icon: "usersThree", tone: "azul" },
  { id: "leads", label: "Leads", hint: "Ainda sem consulta", icon: "userPlus", tone: "lilas" },
  { id: "recorrentes", label: "Recorrentes", hint: "2+ consultas", icon: "repeat", tone: "menta" },
  { id: "em_risco", label: "Em risco", hint: `Sem vir há ${RISK_DAYS}+ dias`, icon: "hourglass", tone: "ambar" },
  { id: "novos", label: "Novos", hint: "Entraram em 30 dias", icon: "sparkle", tone: "agua" },
  { id: "whatsapp", label: "No WhatsApp", hint: "Já conversaram", icon: "chat", tone: "menta" },
];

export const AdminPacientes: React.FC<{ context: AdminContextResponse; onRefreshContext?: () => void; initialOpenId?: string | null }> = ({
  context,
  onRefreshContext,
  initialOpenId = null,
}) => {
  const [patients, setPatients] = useState<PatientListItem[] | null>(null);
  const [stageLabels, setStageLabels] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [segment, setSegment] = useState<Segment>("todos");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState<SortKey>("recentes");
  const [extra, setExtra] = useState<Extra>("");
  const [tag, setTag] = useState("");
  const [janela, setJanela] = useState<"importar" | "unir" | "origens" | "etiquetas" | null>(null);
  const [aviso, setAviso] = useState("");
  const acessos = accessesOf(context?.clinics, context?.clinic?.id);
  const isGestao = acessos.includes("gestao");
  const veDinheiro = isGestao || acessos.includes("recepcao");
  const [openId, setOpenId] = useState<string | null>(initialOpenId);
  const [startingId, setStartingId] = useState<string | null>(null);
  // Atendente nao abre a ficha clinica (o servidor tambem barra).

  const load = useCallback(async () => {
    try {
      const res = (await api.admin.listPatients()) as unknown as {
        patients: PatientListItem[];
        stages: { key: string; label: string }[];
      };
      setPatients(res.patients || []);
      setStageLabels(Object.fromEntries((res.stages || []).map((s) => [s.key, s.label])));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível carregar os pacientes.");
    }
  }, []);

  useEffect(() => {
    setPatients(null);
    void load();
  }, [load, context?.clinic?.id]);

  const withSegments = useMemo(
    () => (patients || []).map((p) => ({ p, seg: segmentsOf(p) })),
    [patients],
  );

  const counts = useMemo(() => {
    const c: Record<Segment, number> = { todos: 0, leads: 0, recorrentes: 0, em_risco: 0, novos: 0, whatsapp: 0 };
    for (const { seg } of withSegments) for (const s of seg) c[s] += 1;
    return c;
  }, [withSegments]);

  const sources = useMemo(
    () => Array.from(new Set((patients || []).map((p) => String(p.source || "").toLowerCase()).filter(Boolean))).sort(),
    [patients],
  );

  const listaEtiquetas = useLista("etiqueta", patients?.length);
  const etiquetas = useMemo(
    () => Array.from(new Set((patients || []).flatMap((p) => p.tags || []))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [patients],
  );

  const visible = useMemo(() => {
    const q = search
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "");
    const qDigits = q.replace(/\D/g, "");
    const list = withSegments
      .filter(({ p, seg }) => {
        if (!seg.has(segment)) return false;
        if (source && String(p.source || "").toLowerCase() !== source) return false;
        if (extra && !EXTRAS[extra].vale(p)) return false;
        if (tag && !(p.tags || []).includes(tag)) return false;
        if (!q) return true;
        const hay = [p.name, p.email, p.neighborhood, p.city, ...(p.tags || [])]
          .join(" ")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[̀-ͯ]/g, "");
        return hay.includes(q) || (qDigits.length >= 3 && [p.phone, p.cpf].some((v) => String(v || "").replace(/\D/g, "").includes(qDigits)));
      })
      .map(({ p }) => p);
    const by = (get: (p: PatientListItem) => string | number) => (a: PatientListItem, b: PatientListItem) => {
      const x = get(a);
      const y = get(b);
      return x < y ? 1 : x > y ? -1 : 0;
    };
    if (sort === "nome") list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    else if (sort === "ultima_visita") list.sort(by((p) => p.lastVisitAt || ""));
    else if (sort === "valor") list.sort(by((p) => p.totalPaidCents));
    else if (sort === "ultima_mensagem") list.sort(by((p) => p.waLastMessageAt || ""));
    else list.sort(by((p) => p.createdAt || ""));
    return list;
  }, [withSegments, segment, source, search, sort, extra, tag]);
  const pag = usePaginacao(visible, `${segment}|${source}|${search}|${sort}|${extra}|${tag}`);

  function exportCsv() {
    const header = ["Nome", "Telefone", "E-mail", "Estágio", "Origem", "Consultas", "Última visita", "Próxima consulta", "Total pago (R$)", "Tags"];
    const rows = visible.map((p) => [
      p.name,
      p.phone,
      p.email,
      stageLabels[p.stage] || p.stage,
      sourceLabel(p.source),
      p.appointmentsCount,
      p.lastVisitAt ? formatDateBr(p.lastVisitAt) : "",
      p.nextAppointmentAt ? formatDateBr(p.nextAppointmentAt) : "",
      (p.totalPaidCents / 100).toFixed(2).replace(".", ","),
      (p.tags || []).join(", "),
    ]);
    const csv = "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pacientes-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function conversar(p: PatientListItem) {
    if (p.waContactId) {
      navigate(`/admin/conversas?c=${encodeURIComponent(p.waContactId)}`);
      return;
    }
    if (!p.phone) {
      setError(`${p.name} não tem telefone cadastrado.`);
      return;
    }
    setStartingId(p.id);
    try {
      const res = await api.whatsapp.startConversation({ patientId: p.id });
      navigate(`/admin/conversas?c=${encodeURIComponent(res.conversation.id)}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível abrir a conversa.");
    } finally {
      setStartingId(null);
    }
  }

  return (
    <div className="wa-page pc-page">
      <div className="page-head">
        <div className="page-head-copy">
          <span className="page-eyebrow">Operação</span>
          <h1 className="page-title">Pacientes</h1>
          <p className="page-sub">Toda a base da clínica: quem é lead, quem volta, quem sumiu e quem já está no WhatsApp.</p>
        </div>
        <div className="page-actions">
          {isGestao && (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setJanela("origens")}><Megaphone size={16} /> Como conheceu</button>
              <button type="button" className="btn btn-secondary" onClick={() => setJanela("etiquetas")}><Tags size={16} /> Etiquetas</button>
              <button type="button" className="btn btn-secondary" onClick={() => setJanela("unir")}><Merge size={16} /> Unir repetidos</button>
              <button type="button" className="btn btn-secondary" onClick={() => setJanela("importar")}><Upload size={16} /> Importar</button>
            </>
          )}
          <button type="button" className="btn btn-secondary" onClick={exportCsv} disabled={!visible.length}>
            <Download size={16} /> Exportar
          </button>
        </div>
      </div>

      {error && (
        <div className="wa-notice wa-notice-err" role="alert">
          {error}
        </div>
      )}

      {aviso && <div className="wa-notice wa-notice-ok" role="status">{aviso}</div>}

      <div className="pc-segments" role="tablist" aria-label="Segmentos">
        {SEGMENTS.map((s) => (
          <ClinicStat
            key={s.id}
            icon={s.icon}
            tone={s.tone}
            label={s.label}
            value={patients ? counts[s.id] : "—"}
            sub={s.hint}
            active={segment === s.id}
            onClick={() => setSegment(s.id)}
            className="pc-seg"
          />
        ))}
      </div>

      <div className="pc-toolbar">
        <label className="pc-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Buscar paciente</span>
          <input
            className="input"
            type="search"
            placeholder="Nome, telefone, CPF, bairro, etiqueta…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select className="input pc-select" value={extra} onChange={(e) => setExtra(e.target.value as Extra)} aria-label="Filtro">
          <option value="">Todos os filtros</option>
          {(Object.keys(EXTRAS) as Array<keyof typeof EXTRAS>).filter((k) => k !== "aberto" || veDinheiro).map((k) => (
            <option key={k} value={k}>{EXTRAS[k].label}</option>
          ))}
        </select>
        {etiquetas.length > 0 && (
          <select className="input pc-select" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Etiqueta">
            <option value="">Todas as etiquetas</option>
            {etiquetas.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
        <select className="input pc-select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Origem">
          <option value="">Todas as origens</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {sourceLabel(s)}
            </option>
          ))}
        </select>
        <select className="input pc-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar">
          <option value="recentes">Entrou na base</option>
          <option value="ultima_visita">Última visita</option>
          <option value="ultima_mensagem">Última mensagem</option>
          <option value="valor">Mais pagou</option>
          <option value="nome">Nome (A–Z)</option>
        </select>
      </div>

      <div className="data-table-wrap">
        {!patients ? (
          <p className="wa-wait pc-pad">
            <Loader2 size={16} className="wa-spin" /> Carregando…
          </p>
        ) : visible.length === 0 ? (
          <div className="empty-state pc-pad">
            <UserRound size={22} />
            <p>{patients.length ? "Ninguém neste filtro." : "Nenhum paciente cadastrado ainda."}</p>
          </div>
        ) : (
          <table className="data-table pc-table">
            <thead>
              <tr>
                <th>Paciente</th>
                <th>Estágio</th>
                <th className="pc-hide-sm">Origem</th>
                <th className="pc-hide-sm">Última visita</th>
                <th className="pc-hide-sm">Próxima</th>
                <th className="is-right pc-hide-sm">Pago</th>
                <th className="pc-hide-sm">WhatsApp</th>
                <th className="is-right">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pag.itens.map((p) => {
                const risk = !p.nextAppointmentAt && (daysSince(p.lastVisitAt) ?? 0) >= RISK_DAYS;
                return (
                  <tr key={p.id}>
                    <td>
                      <button type="button" className="pc-name" onClick={() => setOpenId(p.id)}>
                        <span className="data-table-title">{p.name}</span>
                        <span className="data-table-sub">{p.phone ? formatPhoneBr(p.phone) : p.email || "sem contato"}</span>
                        {(p.tags || []).length > 0 && <span className="pc-etis">{(p.tags || []).slice(0, 3).map((t) => <Etiqueta key={t} nome={t} itens={listaEtiquetas} />)}</span>}
                      </button>
                    </td>
                    <td>
                      <span className="badge badge-neutral">{stageLabels[p.stage] || p.stage}</span>
                    </td>
                    <td className="pc-hide-sm">{sourceLabel(p.source)}</td>
                    <td className="pc-hide-sm">
                      {p.lastVisitAt ? (
                        <span className={risk ? "pc-risk" : ""} title={formatDateBr(p.lastVisitAt)}>
                          {relative(p.lastVisitAt)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="pc-hide-sm">{p.nextAppointmentAt ? formatDateBr(p.nextAppointmentAt) : "—"}</td>
                    <td className="is-right pc-hide-sm pc-num">{p.totalPaidCents ? formatCurrency(p.totalPaidCents) : "—"}</td>
                    <td className="pc-hide-sm">{p.waLastMessageAt ? relative(p.waLastMessageAt) : "—"}</td>
                    <td className="is-right">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void conversar(p)}
                        disabled={startingId === p.id || !p.phone}
                        title={p.phone ? "Abrir conversa no WhatsApp da clínica" : "Sem telefone"}
                      >
                        {startingId === p.id ? <Loader2 size={15} className="wa-spin" /> : <MessageCircle size={15} />}
                        <span className="pc-hide-sm">Conversar</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {patients && visible.length > 0 && (
        <Paginacao
          pagina={pag.pagina}
          paginas={pag.paginas}
          total={pag.total}
          porPagina={pag.porPagina}
          onPagina={pag.setPagina}
          onPorPagina={pag.setPorPagina}
          rotulo={visible.length === patients.length ? "pacientes" : "pacientes neste filtro"}
        />
      )}

      {janela === "etiquetas" && <Cadastros tipos={["etiqueta"]} onClose={() => { setJanela(null); void load(); }} />}
      {janela === "origens" && <ListaOrigens onClose={() => setJanela(null)} />}
      {janela === "importar" && <ImportarClientes onClose={() => setJanela(null)} onPronto={(m) => { setJanela(null); setAviso(m); void load(); }} />}
      {janela === "unir" && <UnirCadastros pacientes={patients || []} onClose={() => setJanela(null)} onUnido={() => void load()} />}

      <PatientDrawer360
        patientId={openId}
        context={context}
        onClose={() => {
          setOpenId(null);
          if (initialOpenId) navigate("/admin/pacientes", { replace: true });
        }}
        onChanged={() => {
          void load();
          onRefreshContext?.();
        }}
      />
    </div>
  );
};
