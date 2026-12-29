import React, { useEffect, useState } from "react";
import { Banknote, CalendarDays, CalendarPlus, ClipboardList, Contact, House, LayoutGrid, Lock, Plus } from "lucide-react";
import type { Access } from "../lib/spaces";
import { adminPathFor, navigate, type AdminSection } from "../lib/router";
import { Janela } from "./Janela";
import "../styles/celular.css";

type Item = { id: AdminSection; label: string; Icon: typeof Plus };
const AGENDA: Item = { id: "agenda", label: "Agenda", Icon: CalendarDays };
const PACIENTES: Item = { id: "pacientes", label: "Pacientes", Icon: Contact };
const ATENDER: Item = { id: "atendimentos", label: "Atendimentos", Icon: ClipboardList };

/** Quem atende não marca horário nem mexe em dinheiro: não tem o botão +. */
const ITENS: Record<Access, Item[]> = {
  gestao: [{ id: "dashboard", label: "Hoje", Icon: House }, AGENDA, PACIENTES],
  recepcao: [{ ...ATENDER, label: "Hoje", Icon: House }, AGENDA, PACIENTES],
  profissional: [ATENDER, AGENDA, PACIENTES],
  enfermagem: [ATENDER, AGENDA, PACIENTES],
};
const ACOES = [
  { href: "/admin/agenda/novo", label: "Novo agendamento", dica: "Paciente, serviço e horário", Icon: CalendarPlus },
  { href: "/admin/caixa/lancar", label: "Lançar no caixa", dica: "Entrada, despesa, sangria ou reforço", Icon: Banknote },
  { href: "/admin/agenda/bloquear", label: "Bloquear horário", dica: "Almoço, folga ou compromisso", Icon: Lock },
];

export const BarraInferior: React.FC<{ space: Access; section: AdminSection; onMais: () => void }> = ({ space, section, onMais }) => {
  const [aberto, setAberto] = useState(false);
  useEffect(() => setAberto(false), [section]);
  const itens = ITENS[space];
  const comMais = space === "gestao" || space === "recepcao";
  const link = ({ id, label, Icon }: Item) => (
    <a
      key={id}
      href={adminPathFor(id)}
      className={id === section ? "is-on" : ""}
      aria-current={id === section ? "page" : undefined}
      onClick={(e) => {
        e.preventDefault();
        navigate(adminPathFor(id));
      }}
    >
      <Icon size={21} strokeWidth={id === section ? 2.2 : 1.8} aria-hidden="true" />
      <span>{label}</span>
    </a>
  );
  return (
    <>
      <nav className={`bi${comMais ? " tem-mais" : ""}`} aria-label="Atalhos" data-ajuda="barra">
        {itens.slice(0, 2).map(link)}
        {comMais && (
          <button type="button" className="bi-mais" onClick={() => setAberto(true)} aria-label="Agendar ou lançar">
            <span className="bi-mais-bola"><Plus size={22} strokeWidth={2.4} aria-hidden="true" /></span>
            <span>Novo</span>
          </button>
        )}
        {itens.slice(2).map(link)}
        <button type="button" className={`bi-outras${itens.some((i) => i.id === section) ? "" : " is-on"}`} onClick={onMais}>
          <LayoutGrid size={21} strokeWidth={1.8} aria-hidden="true" />
          <span>Mais</span>
        </button>
      </nav>
      {aberto && (
        <Janela titulo="O que você quer fazer?" onClose={() => setAberto(false)}>
          <div className="at-modal-body bi-acoes">
            {ACOES.map(({ href, label, dica, Icon }) => (
              <button
                key={href}
                type="button"
                onClick={() => {
                  setAberto(false);
                  navigate(href);
                }}
              >
                <Icon size={20} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small>{dica}</small>
                </span>
              </button>
            ))}
          </div>
        </Janela>
      )}
    </>
  );
};
