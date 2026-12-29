import React, { useEffect, useMemo, useState } from "react";
import { Droplet } from "lucide-react";
import { ClinicIcon } from "./ClinicStat";
import { api, type Anamnese, type Exame, type MapaInjetaveis, type PlanoVendido } from "../lib/api";
import { diaBr, numeroBr, pontoTipo } from "../lib/estetica";
import { EXAME_STATUS_LABEL } from "./ExamesPanel";

export interface FolhaNote {
  id: string;
  createdAt: string;
  professionalName?: string;
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  prescription?: Array<{ drug?: string; medication?: string; dosage: string; instructions: string }>;
}

export type FolhaAba = "prontuario" | "exames" | "anamnese" | "injetaveis" | "planos";

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "2-digit" });

/** Resumo que o profissional vê antes de atender: alergias, alertas, remédios, planos, injetáveis e últimos atendimentos. */
export const FolhaDeRosto: React.FC<{
  patientId: string;
  allergies?: string;
  medications?: string;
  bloodType?: string;
  notes: FolhaNote[];
  onOpenTab: (tab: FolhaAba) => void;
}> = ({ patientId, allergies, medications, bloodType, notes, onOpenTab }) => {
  const [exams, setExams] = useState<Exame[]>([]);
  const [anamneses, setAnamneses] = useState<Anamnese[]>([]);
  const [mapas, setMapas] = useState<MapaInjetaveis[]>([]);
  const [planos, setPlanos] = useState<PlanoVendido[]>([]);
  useEffect(() => {
    let live = true;
    const usar = <T,>(p: Promise<T>, f: (v: T) => void) => void p.then((v) => live && f(v)).catch(() => undefined);
    setExams([]);
    setAnamneses([]);
    setMapas([]);
    setPlanos([]);
    usar(api.dia.exames({ patientId }), (r) => setExams(r.exams));
    usar(api.anamneses.listar(patientId), (r) => setAnamneses(r.anamneses));
    usar(api.injetaveis.listar(patientId), (r) => setMapas(r.mapas));
    usar(api.planos.vendas(patientId), (r) => setPlanos(r.vendas));
    return () => {
      live = false;
    };
  }, [patientId]);

  const sorted = useMemo(() => [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [notes]);
  const remedios = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ name: string; dose: string; date: string }> = [];
    for (const n of sorted) {
      for (const r of n.prescription || []) {
        const name = (r.medication || r.drug || "").trim();
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        out.push({ name, dose: [r.dosage, r.instructions].filter(Boolean).join(" · "), date: n.createdAt });
      }
    }
    return out.slice(0, 8);
  }, [sorted]);

  // Vale a anamnese mais nova de cada tipo: alerta antigo já corrigido não fica assustando.
  const alertas = useMemo(() => {
    const vistos = new Set<string>();
    const out = new Set<string>();
    for (const a of anamneses) {
      if (vistos.has(a.templateId)) continue;
      vistos.add(a.templateId);
      a.alerts.forEach((x) => out.add(x));
    }
    return [...out];
  }, [anamneses]);

  const semAlergia = /^(nenhum|nega|nkda|sem alerg|n[aã]o)/i.test((allergies || "").trim());
  const realAllergy = allergies && !semAlergia ? allergies : "";
  const examesAbertos = exams.filter((e) => e.status !== "entregue");
  const ativos = planos.filter((p) => p.status === "ativo");

  return (
    <div className="fr-grid">
      <section className={`fr-card fr-alerta${realAllergy || alertas.length ? " is-hot" : ""}`}>
        <header>
          <ClinicIcon name="warningCircle" tone={realAllergy || alertas.length ? "rosa" : "grafite"} size={34} /> Alergias e alertas
          <button type="button" className="fr-link" onClick={() => onOpenTab("anamnese")}>fichas</button>
        </header>
        <p className="fr-big">{realAllergy || allergies || "Alergias não informadas"}</p>
        {alertas.length > 0 ? (
          <ul className="es-alertas">{alertas.map((t) => <li key={t}>{t}</li>)}</ul>
        ) : (
          <p className="fr-sub">{anamneses.some((a) => a.kind === "anamnese") ? "Nenhum alerta nas fichas." : "Anamnese ainda não preenchida."}</p>
        )}
        {bloodType && <p className="fr-sub"><Droplet size={13} /> Tipo sanguíneo {bloodType}</p>}
      </section>

      <section className="fr-card">
        <header>
          <ClinicIcon name="handshake" tone="menta" size={34} /> Planos ativos
          <button type="button" className="fr-link" onClick={() => onOpenTab("planos")}>ver todos</button>
        </header>
        {ativos.length === 0 ? (
          <p className="fr-empty">Nenhum plano ativo.</p>
        ) : (
          <ul className="fr-list">
            {ativos.flatMap((p) =>
              p.items.map((i) => (
                <li key={`${p.id}${i.id}`}>
                  <span className="fr-text"><strong>{i.name}</strong><em> {p.name}</em></span>
                  <span className="fr-meta">{i.restantes} de {i.sessions}</span>
                </li>
              )),
            )}
          </ul>
        )}
      </section>

      <section className="fr-card">
        <header>
          <ClinicIcon name="syringe" tone="azul" size={34} /> Injetáveis
          <button type="button" className="fr-link" onClick={() => onOpenTab("injetaveis")}>ver mapas</button>
        </header>
        {mapas.length === 0 ? (
          <p className="fr-empty">Nenhum mapa.</p>
        ) : (
          <ul className="fr-list">
            {mapas.slice(0, 4).map((m) => (
              <li key={m.id}>
                <span className="fr-text">
                  <strong>{m.title || (m.area === "facial" ? "Mapa facial" : "Mapa corporal")}</strong>
                  <em> {m.totais.map((t) => `${numeroBr(t.total)} ${t.unidade} ${t.produto || pontoTipo(t.tipo).label}`).join(", ") || `${m.pontos.length} pontos`}</em>
                </span>
                <span className="fr-meta">{m.appliedAt ? dataCurta(m.appliedAt) : "planejado"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="fr-card">
        <header><ClinicIcon name="pill" tone="lilas" size={34} /> Medicamentos</header>
        {medications && <p className="fr-sub fr-uso">Em uso: {medications}</p>}
        {remedios.length === 0 ? (
          !medications && <p className="fr-empty">Nenhuma receita registrada.</p>
        ) : (
          <ul className="fr-list">
            {remedios.map((r) => (
              <li key={r.name}>
                <span className="fr-text"><strong>{r.name}</strong>{r.dose && <em> {r.dose}</em>}</span>
                <span className="fr-meta">{dataCurta(r.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {examesAbertos.length > 0 && (
        <section className="fr-card">
          <header>
            <ClinicIcon name="flask" tone="agua" size={34} /> Exames
            <button type="button" className="fr-link" onClick={() => onOpenTab("exames")}>ver todos</button>
          </header>
          <ul className="fr-list">
            {examesAbertos.slice(0, 6).map((e) => (
              <li key={e.id}>
                <span className={`ex-dot s-${e.status}`} aria-hidden="true" />
                <span className="fr-text">{e.name}</span>
                <span className={`ex-status s-${e.status}`}>{EXAME_STATUS_LABEL[e.status].split(" · ")[0]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="fr-card fr-wide">
        <header>
          <ClinicIcon name="stethoscope" tone="azul" size={34} /> Últimos atendimentos
          <button type="button" className="fr-link" onClick={() => onOpenTab("prontuario")}>abrir prontuário</button>
        </header>
        {sorted.length === 0 ? (
          <p className="fr-empty">Primeiro atendimento deste paciente.</p>
        ) : (
          <ol className="fr-timeline">
            {sorted.slice(0, 4).map((n) => (
              <li key={n.id}>
                <span className="fr-when">{diaBr(n.createdAt)}</span>
                <div>
                  <div className="fr-who">{n.professionalName || "Profissional"}</div>
                  <p>{n.objective || n.assessment || n.subjective || n.plan || "Evolução sem texto."}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
};
