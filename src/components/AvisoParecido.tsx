import React, { useEffect, useState } from "react";
import { api, type CadastroParecido } from "../lib/api";
import "../styles/config-tela.css";

/** Enquanto a pessoa digita um cadastro novo, mostra quem já existe com nome ou telefone parecido. Só avisa. */
export const AvisoParecido: React.FC<{ nome: string; telefone: string; textoUsar: string; onUsar: (p: CadastroParecido) => void }> = ({ nome, telefone, textoUsar, onUsar }) => {
  const [lista, setLista] = useState<CadastroParecido[]>([]);
  useEffect(() => {
    let vivo = true;
    const t = window.setTimeout(() => {
      if (nome.trim().split(/\s+/).length < 2 && telefone.replace(/\D/g, "").length < 10) return setLista([]);
      api.configuracoes.parecidos({ nome, telefone }).then((r) => vivo && setLista(r.parecidos)).catch(() => undefined);
    }, 400);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [nome, telefone]);
  if (!lista.length) return null;
  return (
    <div className="cf-parecido" role="status">
      <strong>Já existe cadastro parecido</strong>
      <ul>{lista.map((p) => <li key={p.id}><span>{p.name}<small>{p.motivo}{p.phone ? ` · ${p.phone}` : ""}</small></span><button type="button" className="btn btn-secondary btn-sm" onClick={() => onUsar(p)}>{textoUsar}</button></li>)}</ul>
    </div>
  );
};
