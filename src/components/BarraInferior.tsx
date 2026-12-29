import React, { useEffect, useState } from "react";
import { Banknote, CalendarDays, CalendarPlus, ClipboardList, Contact, Lock, MessageCircle, Plus, UserCog, Wallet } from "lucide-react";
import type { Access } from "../lib/spaces";
import { adminPathFor, navigate, type AdminSection } from "../lib/router";
import { Janela } from "./Janela";
import "../styles/celular.css";

type Item = { id: AdminSection; label: string; Icon: typeof Plus };
const AGENDA: Item = { id: "agenda", label: "Agenda", Icon: CalendarDays };
const PACIENTES: Item = { id: "pacientes", label: "Pacientes", Icon: Contact };
const CAIXA: Item = { id: "caixa", label: "Caixa", Icon: Banknote };
const ATENDER: Item = { id: "atendimentos", label: "Atendimentos", Icon: ClipboardList };
const PERFIL: Item = { id: "perfil", label: "Perfil", Icon: UserCog };

/** Quem atende não marca horário nem mexe em dinheiro: não tem Caixa nem o botão +. */
const ITENS: Record<Access, Item[]> = {
  gestao: [AGENDA, PACIENTES, CAIXA, { id: "financeiro", label: "Financeiro", Icon: Wallet }],
  recepcao: [AGENDA, PACIENTES, CAIXA, { id: "conversas", label: "Conversas", Icon: MessageCircle }],
  profissional: [AGENDA, ATENDER, PACIENTES, PERFIL],
  enfermagem: [AGENDA, ATENDER, PACIENTES, PERFIL],
};
const ACOES = [
  { href: "/admin/agenda/novo", label: "Novo agendamento", dica: "Paciente, serviço e horário", Icon: CalendarPlus },
  { href: "/admin/caixa/lancar", label: "Lançar no caixa", dica: "Entrada, despesa, sangria ou reforço", Icon: Banknote },
  { href: "/admin/agenda/bloquear", label: "Bloquear horário", dica: "Almoço, folga ou compromisso", Icon: Lock },
];

export const BarraInferior: React.FC<{ space: Access; section: AdminSection }> = ({ space, section }) => {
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
            <Plus size={26} strokeWidth={2.4} />
          </button>
        )}
        {itens.slice(2).map(link)}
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
