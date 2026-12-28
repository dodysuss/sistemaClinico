import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ClipboardList, Loader2, Plus, Save } from "lucide-react";
import { api, type Anamnese, type Modelo } from "../../lib/api";
import { AREA_LABEL, dataHora, erroTexto, respostaTexto } from "../../lib/estetica";
import { CamposForm } from "./CamposForm";

/** Anamneses do paciente: clínica, facial, capilar e corporal, com os campos que a clínica montou. */
export const AnamnesePanel: React.FC<{ patientId: string; appointmentId?: string; onSaved?: () => void }> = ({ patientId, appointmentId, onSaved }) => {
  const [lista, setLista] = useState<Anamnese[] | null>(null);
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [valores, setValores] = useState<Record<string, unknown>>({});
  const [copiada, setCopiada] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const [a, m] = await Promise.all([api.anamneses.listar(patientId), api.modelos.listar({ kind: "anamnese" })]);
      setLista(a.anamneses);
      setModelos(m.modelos);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar as anamneses."));
      setLista((l) => l || []);
    }
  }, [patientId]);
  useEffect(() => {
    setLista(null);
    setModelo(null);
    void load();
  }, [load]);

  const comecar = (m: Modelo) => {
    // Já respondeu este modelo antes: começa pelas últimas respostas, para só atualizar o que mudou.
    const ultima = (lista || []).find((a) => a.templateId === m.id);
    const ids = new Set(m.fields.map((f) => f.id));
    setModelo(m);
    setValores(ultima ? Object.fromEntries(Object.entries(ultima.answers).filter(([k]) => ids.has(k))) : {});
    setCopiada(ultima ? dataHora(ultima.createdAt).slice(0, 10) : "");
    setErr("");
  };

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelo || busy) return;
    setBusy(true);
    setErr("");
    try {
      await api.anamneses.criar({ patientId, templateId: modelo.id, appointmentId, answers: valores });
      setModelo(null);
      await load();
      onSaved?.();
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível salvar a anamnese."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="p360-section" aria-label="Anamneses">
      <div className="asp-topo">
        <div>
          <h3>Anamnese</h3>
          <p>Escolha o tipo e preencha. Cada resposta salva fica guardada com data e autor.</p>
        </div>
      </div>

      {!modelo && (
        <div className="es-opcoes" role="group" aria-label="Nova anamnese">
          {modelos.map((m) => (
            <button key={m.id} type="button" className="btn btn-secondary btn-sm" onClick={() => comecar(m)}>
              <Plus size={14} /> {m.name}
            </button>
          ))}
          {lista && modelos.length === 0 && <p className="asp-vazio">Nenhum modelo de anamnese ativo. A gestão cria em Modelos e anamneses.</p>}
        </div>
      )}

      {modelo && (
        <form className="es-caixa" onSubmit={salvar}>
          <div className="es-linha-topo">
            <strong>{modelo.name}</strong>
            <span className="badge badge-info">{modelo.area ? AREA_LABEL[modelo.area] : ""}</span>
          </div>
          {copiada && <p className="field-hint">Começou com as respostas de {copiada}. Confira e atualize o que mudou.</p>}
          <CamposForm campos={modelo.fields} valores={valores} onChange={setValores} prefixo="ana" />
          {err && <p className="anx-err" role="alert">{err}</p>}
          <div className="asp-linha">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {busy ? <Loader2 size={15} className="wa-spin" /> : <Save size={15} />} Salvar anamnese
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModelo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {!modelo && err && <p className="anx-err" role="alert">{err}</p>}

      {lista === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : lista.length === 0 ? (
        !modelo && <p className="asp-vazio">Nenhuma anamnese preenchida ainda.</p>
      ) : (
        <div className="es-lista">
          {lista.map((a, i) => (
            <details key={a.id} className="es-card" open={i === 0 && !modelo}>
              <summary>
                <ClipboardList size={16} aria-hidden="true" />
                <span className="es-card-nome">
                  <strong>{a.name}</strong>
                  <span>{dataHora(a.createdAt)} · {a.createdBy}</span>
                </span>
                {a.alerts.length > 0 && (
                  <span className="badge badge-err"><AlertTriangle size={12} /> {a.alerts.length} {a.alerts.length === 1 ? "alerta" : "alertas"}</span>
                )}
              </summary>
              {a.alerts.length > 0 && (
                <ul className="es-alertas">
                  {a.alerts.map((t) => <li key={t}>{t}</li>)}
                </ul>
              )}
              <dl className="es-respostas">
                {a.fields.map((f) =>
                  f.type === "titulo" ? (
                    <h4 key={f.id} className="es-campo-titulo">{f.label}</h4>
                  ) : (
                    <div key={f.id}>
                      <dt>{f.label}</dt>
                      <dd>{respostaTexto(f, a.answers[f.id]) || <span className="es-fraco">não respondido</span>}</dd>
                    </div>
                  ),
                )}
              </dl>
            </details>
          ))}
        </div>
      )}
    </section>
  );
};
