/** Agenda em papel: uma tabela por profissional (dia) ou por dia (semana e mês). */
import { escapeHtml as e, openHtmlPrintWindow } from "./a4-print";
import { montarFolha } from "./aparencia";
import { formatDateBr, type AppointmentItem } from "./api";
import { diaCurto, duracao } from "./agenda";

export interface OpcoesImpressao {
  clinica: string;
  titulo: string;
  porDia: boolean;
  telefone: boolean;
  observacoes: boolean;
  situacao: (a: AppointmentItem) => string;
  sala: (a: AppointmentItem) => string;
}

export function imprimirAgenda(itens: AppointmentItem[], o: OpcoesImpressao): boolean {
  const grupos = new Map<string, { nome: string; itens: AppointmentItem[] }>();
  const lista = [...itens].filter((a) => a.status !== "cancelled").sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const a of lista) {
    const k = o.porDia ? a.date : a.professionalId;
    if (!grupos.has(k)) grupos.set(k, { nome: o.porDia ? `${diaCurto(a.date)}` : a.professional?.name || "", itens: [] });
    grupos.get(k)!.itens.push(a);
  }
  const colunas = ["Horário", "Paciente", ...(o.telefone ? ["Telefone"] : []), "Serviço", ...(o.porDia ? ["Profissional"] : []), "Sala", "Situação", ...(o.observacoes ? ["Observações"] : [])];
  const linha = (a: AppointmentItem) => {
    const bloqueio = a.kind === "block" || a.status === "blocked";
    const cel = [
      `<b>${e(a.time)}</b> <small>${e(duracao(a.durationMin))}</small>`,
      bloqueio ? `<i>${e(a.title)}</i>` : e(a.patient?.name || a.title),
      ...(o.telefone ? [e(bloqueio ? "" : a.patient?.phone || "")] : []),
      bloqueio ? "" : e(a.service?.name || a.title),
      ...(o.porDia ? [e(a.professional?.name || "")] : []),
      e(o.sala(a)),
      e(o.situacao(a)),
      ...(o.observacoes ? [e(a.notes || "")] : []),
    ];
    return `<tr>${cel.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  };
  const corpo = [...grupos.values()].map((g) => `<section><h2>${e(g.nome)} <small>${g.itens.length === 1 ? "1 horário" : `${g.itens.length} horários`}</small></h2>
    <table><thead><tr>${colunas.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${g.itens.map(linha).join("")}</tbody></table></section>`).join("");
  const hoje = new Date();
  const emitido = `${formatDateBr(`${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`)} às ${String(hoje.getHours()).padStart(2, "0")}:${String(hoje.getMinutes()).padStart(2, "0")}`;
  return openHtmlPrintWindow(montarFolha({
    titulo: o.titulo,
    clinica: { name: o.clinica },
    deitada: Boolean(o.observacoes || (o.telefone && o.porDia)),
    densa: true,
    css: "td:first-child { white-space: nowrap; }",
    corpo: corpo || "<p>Nenhum horário marcado.</p>",
    rodape: `Impresso em ${emitido}. Contém dados de pacientes: guarde ou destrua depois de usar.`,
  }));
}
