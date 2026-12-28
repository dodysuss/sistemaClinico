import React from "react";
import { ClipboardList, Sparkles, Syringe, Ticket } from "lucide-react";
import "../styles/novidades.css";

const CARTOES = [
  { nome: "Anamnese", Icon: ClipboardList },
  { nome: "Injetáveis", Icon: Syringe },
  { nome: "Planos", Icon: Ticket },
];

/**
 * Capa com três cartões em leque, usada no primeiro acesso.
 * A tela de novidades em si fica em components/novidades/NovidadesTela.tsx (tela cheia, antes do painel).
 */
export const ArteCapa: React.FC = () => (
  <div className="nv-arte nv-arte-capa" aria-hidden="true">
    <div className="nv-capa-fotos">
      {CARTOES.map(({ nome, Icon }, i) => (
        <figure key={nome} className={`nv-capa-foto is-${i}`}>
          <Icon size={64} strokeWidth={1.4} />
          <figcaption>{nome}</figcaption>
        </figure>
      ))}
    </div>
    <span className="nv-tag is-a">
      <Sparkles size={13} /> Antes e depois
    </span>
    <span className="nv-tag is-b">
      <Sparkles size={13} /> Mapa 3D
    </span>
    <span className="nv-tag is-c">
      <Sparkles size={13} /> Vouchers
    </span>
    <img className="nv-mascote" src="/pulsinho.png" alt="" draggable={false} />
  </div>
);
