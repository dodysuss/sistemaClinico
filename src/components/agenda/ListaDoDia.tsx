import React from "react";
import { Lock, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatCurrency, type AppointmentItem, type ProfessionalItem } from "../../lib/api";
import { duracao, horaDe, minutos, type HorarioLivre } from "../../lib/agenda";

type Linha = { em: number; ordem: number; el: React.ReactNode };

/** Linha do tempo do dia: consultas, a hora de agora e os horários livres com o botão Agendar. */
export const ListaDoDia: React.FC<{
  titulo: string;
  eHoje: boolean;
  agora: number;
  itens: AppointmentItem[];
  livres: HorarioLivre[];
  profissionais: ProfessionalItem[];
  status: Record<string, { label: string; tone: string }>;
  consultorio: boolean;
  filtrando: boolean;
  estilo: (a: AppointmentItem) => React.CSSProperties;
  onAbrir: (a: AppointmentItem) => void;
  onAgendar: (l: { professionalId: string; time: string }) => void;
  onGrade?: () => void;
}> = ({ titulo, eHoje, agora, itens, livres, profissionais, status, consultorio, filtrando, estilo, onAbrir, onAgendar, onGrade }) => {
  const varios = profissionais.length > 1;
  const nome = (id: string) => profissionais.find((p) => p.id === id)?.name || "";
  const marcados = itens.filter((a) => a.kind !== "block" && a.status !== "cancelled").length;

  const linhas: Linha[] = itens.map((a) => {
    const bloqueio = a.kind === "block" || a.status === "blocked";
    const st = status[a.status] || status.scheduled;
    return {
      em: minutos(a.time),
      ordem: 1,
      el: (
        <button key={a.id} type="button" className={`agl-card is-${a.status}${bloqueio ? " is-block" : ""}`} style={bloqueio ? undefined : estilo(a)} onClick={() => onAbrir(a)}>
          <span className="agl-hora">
            <strong>{a.time}</strong>
            <small>{duracao(a.durationMin)}</small>
          </span>
          <span className="agl-corpo">
            <strong>{bloqueio ? a.title : a.patient?.name || a.title}</strong>
            <span>{[bloqueio ? a.notes || "Horário bloqueado" : a.service?.name || a.title, a.professional?.name].filter(Boolean).join(" · ")}</span>
            {!consultorio && !bloqueio && a.depositCents > 0 && a.depositStatus !== "none" && (
              <span className={`ag-flag ${a.depositStatus === "paid" ? "is-ok" : "is-alerta"}`}>
                {a.depositStatus === "paid" ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
                {a.depositStatus === "paid" ? "Sinal pago" : `Sinal pendente: ${formatCurrency(a.depositCents)}`}
              </span>
            )}
          </span>
          {bloqueio ? <Lock size={15} aria-label="Bloqueio" /> : <span className={`ag-pill is-${st.tone}`}>{st.label}</span>}
        </button>
      ),
    };
  });
  // Com filtro ligado a lista não mostra todas as consultas: um "livre" ali enganaria.
  if (!filtrando)
    for (const l of livres)
      linhas.push({
        em: l.inicio,
        ordem: 2,
        el: (
          <div key={`${l.professionalId}-${l.inicio}`} className="agl-livre">
            <span className="agl-hora">
              <strong>{horaDe(l.inicio)}</strong>
            </span>
            <span className="agl-corpo">
              <strong>Horário livre até {horaDe(l.fim)}</strong>
              <span>{[duracao(l.fim - l.inicio), varios ? nome(l.professionalId) : ""].filter(Boolean).join(" · ")}</span>
            </span>
            {!consultorio && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAgendar({ professionalId: l.professionalId, time: horaDe(l.inicio) })} aria-label={`Agendar às ${horaDe(l.inicio)}${varios ? ` com ${nome(l.professionalId)}` : ""}`}>
                <Plus size={14} /> Agendar
              </button>
            )}
          </div>
        ),
      });
  if (eHoje)
    linhas.push({
      em: agora,
      ordem: 0,
      el: (
        <div key="agora" className="agl-agora" role="note">
          <span>Agora · {horaDe(agora)}</span>
        </div>
      ),
    });
  linhas.sort((a, b) => a.em - b.em || a.ordem - b.ordem);

  return (
    <section className="panel agl" aria-label="Lista do dia" data-ajuda="lista">
      <header className="agl-topo">
        <h2>
          {titulo} · {marcados} {marcados === 1 ? "agendamento" : "agendamentos"}
        </h2>
        {onGrade && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onGrade}>
            Ver na grade
          </button>
        )}
      </header>
      {linhas.map((l) => l.el)}
      {itens.length === 0 && (filtrando || livres.length === 0) && <p className="agl-vazio">{filtrando ? "Nada encontrado neste dia com o filtro atual." : "Sem agendamentos e sem expediente livre neste dia."}</p>}
    </section>
  );
};
