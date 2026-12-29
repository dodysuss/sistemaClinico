import React, { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { api, type AssinaturaEnvio, type TermoModelo } from "../lib/api";

/** Escolhe os termos de privacidade que vão num link só para o paciente ler, responder e assinar. */
export const EnviarTermos: React.FC<{ patientId: string; inicial: string[]; onEnviado: (r: AssinaturaEnvio) => void; onCancelar: () => void }> = ({ patientId, inicial, onEnviado, onCancelar }) => {
  const [termos, setTermos] = useState<TermoModelo[] | null>(null);
  const [marcados, setMarcados] = useState<string[]>(inicial);
  const [detalhes, setDetalhes] = useState<Record<string, string>>({});
  const [dias, setDias] = useState("7");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let vivo = true;
    api.assinaturas.termos()
      .then((r) => vivo && setTermos(r.termos))
      .catch((e) => { if (vivo) { setErr(e instanceof Error ? e.message : "Não foi possível carregar os termos."); setTermos([]); } });
    return () => { vivo = false; };
  }, []);

  const enviar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const escolhidos = (termos || []).filter((t) => marcados.includes(t.category));
      onEnviado(await api.assinaturas.criar({ patientId, days: Number(dias), termos: escolhidos.map((t) => ({ category: t.category, detalhe: detalhes[t.category] })) }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Não deu certo. Tente de novo.");
      setBusy(false);
    }
  };

  return (
    <form className="asp-form" onSubmit={(e) => void enviar(e)} aria-label="Enviar termos pelo WhatsApp">
      <p className="field-hint">O paciente recebe um link, responde a cada termo, assina com o dedo e tira uma selfie. A resposta entra aqui sozinha.</p>
      {termos === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : (
        <ul className="lgpd-termos">
          {termos.map((t) => {
            const on = marcados.includes(t.category);
            return (
              <li key={t.category}>
                <label>
                  <input type="checkbox" checked={on} onChange={() => setMarcados((m) => (on ? m.filter((c) => c !== t.category) : [...m, t.category]))} /> {t.titulo}
                </label>
                <details>
                  <summary>Ler o texto</summary>
                  <p>{t.texto}</p>
                </details>
                {on && t.detalhe && (
                  <div>
                    <label className="field-label" htmlFor={`lgpd-${t.category}`}>{t.detalhe}</label>
                    <input
                      id={`lgpd-${t.category}`}
                      className="input"
                      required
                      minLength={3}
                      maxLength={300}
                      placeholder={t.category === "procedure" ? "Ex.: Limpeza de pele" : "Ex.: Fotos do tratamento para a médica que me acompanha"}
                      value={detalhes[t.category] || ""}
                      onChange={(e) => setDetalhes((d) => ({ ...d, [t.category]: e.target.value }))}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <label className="field-label" htmlFor="lgpd-dias">O link vale por</label>
        <select id="lgpd-dias" className="select" value={dias} onChange={(e) => setDias(e.target.value)}>
          {[1, 3, 7, 15, 30].map((d) => <option key={d} value={d}>{d === 1 ? "1 dia" : `${d} dias`}</option>)}
        </select>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <div className="asp-linha">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !termos?.length || !marcados.length}>
          {busy ? <Loader2 size={15} className="wa-spin" /> : <Send size={15} />} {marcados.length > 1 ? `Enviar ${marcados.length} termos` : "Enviar termo"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
};
