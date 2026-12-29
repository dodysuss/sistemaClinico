import React, { useCallback, useEffect, useState } from "react";
import { Laptop, LogOut, Smartphone } from "lucide-react";
import { api, type AparelhoConectado } from "../../lib/api";
import { dataHora, erroTexto } from "../../lib/estetica";
import "../../styles/config-tela.css";

/** Onde a pessoa está com o Pulso aberto. Dá para encerrar um por um. */
export const Aparelhos: React.FC = () => {
  const [lista, setLista] = useState<AparelhoConectado[] | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const carregar = useCallback(async () => {
    try {
      setLista((await api.auth.aparelhos()).sessions);
    } catch (e) {
      setErr(erroTexto(e, "Não deu para carregar os aparelhos."));
    }
  }, []);
  useEffect(() => void carregar(), [carregar]);
  const encerrar = async (a: AparelhoConectado) => {
    if (!window.confirm(`Encerrar o acesso em ${a.nome}? Quem estiver usando volta para a tela de entrada.`)) return;
    setBusy(a.id);
    setErr("");
    try {
      await api.auth.encerrarAparelho(a.id);
    } catch (e) {
      setErr(erroTexto(e, "Não deu para encerrar."));
    }
    await carregar();
    setBusy("");
  };
  return (
    <div className="cf-aparelhos">
      {err && <p className="anx-err" role="alert">{err}</p>}
      {!lista && !err && <p className="cf-vazio">Carregando…</p>}
      <ul className="cf-lista">
        {lista?.map((a) => (
          <li key={a.id}>
            <span className="cf-lista-ico" aria-hidden="true">{a.celular ? <Smartphone size={17} /> : <Laptop size={17} />}</span>
            <div>
              <strong>{a.nome}</strong>
              <span>{a.este ? "É este que você está usando" : `Usado por último em ${dataHora(a.vistoEm)}`} · entrou em {dataHora(a.entrouEm)}{a.ip ? ` · ${a.ip}` : ""}</span>
            </div>
            {a.este ? <span className="cfg-pill ok">Este aparelho</span> : <button type="button" className="btn btn-secondary btn-sm" disabled={busy === a.id} onClick={() => void encerrar(a)}><LogOut size={14} /> Encerrar</button>}
          </li>
        ))}
      </ul>
      {lista?.length === 1 && <p className="cf-dica">Sua conta só está aberta aqui.</p>}
    </div>
  );
};
