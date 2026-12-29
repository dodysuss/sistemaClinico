import React, { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Trash2 } from "lucide-react";
import { api, formatCurrency, type PreviaDeApagar } from "../lib/api";
import { dataHora, diaBr, erroTexto } from "../lib/estetica";

import { Janela } from "./Janela";

/** Só a gestão apaga: fora dela, o botão nem aparece. */
export const PodeApagar = createContext(false);

export const quando = (d: string) => (d.length > 10 ? dataHora(d) : diaBr(d));

/** Confirmação: mostra o que vai junto antes de apagar. Nada sai sem o botão desta janela. */
export const JanelaApagar: React.FC<{ tipo: string; id: string; onClose: () => void; onApagado: () => void }> = ({ tipo, id, onClose, onApagado }) => {
  const [p, setP] = useState<PreviaDeApagar | null>(null);
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let vivo = true;
    api.lixeira.previa(tipo, id).then((r) => vivo && setP(r), (e) => vivo && setErr(erroTexto(e, "Não foi possível abrir o registro.")));
    return () => { vivo = false; };
  }, [tipo, id]);
  const apagar = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setErr("");
    try {
      await api.lixeira.apagar(tipo, id, motivo);
      onApagado();
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível apagar."));
      setBusy(false);
    }
  };
  const r = p?.registro;
  // Fora da tela de onde saiu: a janela não pode ficar presa dentro de um formulário ou de um botão.
  return createPortal(
    <div style={{ position: "relative", zIndex: 5000 }} onClick={(e) => e.stopPropagation()}>
      <Janela titulo={p ? `Apagar: ${p.tipo.toLowerCase()}` : "Apagar registro"} onClose={onClose}>
        <form className="at-modal-body" onSubmit={apagar}>
          {!p && !err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>}
          {p && r && (
            <>
              <div className="es-card es-card-corpo">
                <span className="es-card-nome">
                  <strong>{r.titulo}</strong>
                  <span>{[r.detalhe, quando(r.data), r.valorCents ? formatCurrency(r.valorCents) : "", r.situacao].filter(Boolean).join(" · ")}</span>
                </span>
              </div>
              {p.impedimento ? <p className="anx-err" role="alert">{p.impedimento}</p> : (
                <>
                  {p.junto.length > 0 && (
                    <div>
                      <strong>Vai junto</strong>
                      <ul className="es-linhas">
                        {p.junto.map((j) => <li key={j.texto}><span>{j.texto}</span>{j.valorCents > 0 && <span className="mono">{formatCurrency(j.valorCents)}{j.pagoCents > 0 && ` (${formatCurrency(j.pagoCents)} já pagos)`}</span>}</li>)}
                      </ul>
                    </div>
                  )}
                  {p.avisos.map((a) => <p key={a} className="field-hint">{a}</p>)}
                  <div>
                    <label className="field-label" htmlFor="ap-motivo">Motivo{p.protegido ? "" : " (opcional)"}</label>
                    <input id="ap-motivo" className="input" maxLength={300} required={p.protegido} minLength={p.protegido ? 3 : undefined} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: lançado no paciente errado" />
                  </div>
                  <p className="field-hint">{p.protegido ? "Sai das telas e vai para a lixeira. Por ser prontuário ou documento assinado, fica guardado lá por 20 anos, como manda a lei." : "Sai das telas e das contas e vai para a lixeira. Dá para restaurar."}</p>
                </>
              )}
            </>
          )}
          {err && <p className="anx-err" role="alert">{err}</p>}
          <footer className="at-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{p?.impedimento ? "Fechar" : "Voltar"}</button>
            {p && !p.impedimento && <button type="submit" className="btn btn-danger" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Trash2 size={16} />} Apagar</button>}
          </footer>
        </form>
      </Janela>
    </div>,
    document.body,
  );
};

/** Botão de apagar para pôr ao lado de qualquer registro. */
export const ApagarRegistro: React.FC<{ tipo: string; id: string; nome: string; onApagado: () => void; texto?: boolean; className?: string }> = ({ tipo, id, nome, onApagado, texto = false, className = "btn btn-ghost btn-sm" }) => {
  const pode = useContext(PodeApagar);
  const [aberto, setAberto] = useState(false);
  if (!pode) return null;
  return (
    <>
      <button type="button" className={className} aria-label={`Apagar ${nome}`} title="Apagar" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAberto(true); }}><Trash2 size={14} />{texto && " Apagar"}</button>
      {aberto && <JanelaApagar tipo={tipo} id={id} onClose={() => setAberto(false)} onApagado={() => { setAberto(false); onApagado(); }} />}
    </>
  );
};
