import React, { useCallback, useEffect, useState } from "react";
import { ApagarRegistro } from "../ApagarRegistro";
import { AlertTriangle, ClipboardList, Loader2, Plus, Printer, Save, Smartphone } from "lucide-react";
import { api, type Anamnese, type FichaKind, type Modelo } from "../../lib/api";
import { AREA_LABEL, FICHA_LABEL, dataHora, erroTexto, respostaTexto } from "../../lib/estetica";
import { imprimirFicha } from "../../lib/ficha-a4";
import { CamposForm } from "./CamposForm";

const TIPOS = Object.keys(FICHA_LABEL) as FichaKind[];

/** Fichas do paciente: anamnese, avaliação e evolução, com os campos que a clínica montou. */
export const FichasPanel: React.FC<{ patientId: string; patientName: string; appointmentId?: string; onSaved?: () => void; onEnviar?: () => void }> = ({ patientId, patientName, appointmentId, onSaved, onEnviar }) => {
  const [lista, setLista] = useState<Anamnese[] | null>(null);
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [valores, setValores] = useState<Record<string, unknown>>({});
  const [filtro, setFiltro] = useState<FichaKind | "">("");
  const [copiada, setCopiada] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const [a, m] = await Promise.all([api.anamneses.listar(patientId), api.modelos.listar()]);
      setLista(a.anamneses);
      setModelos(m.modelos.filter((x) => TIPOS.includes(x.kind as FichaKind)));
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar as fichas."));
      setLista((l) => l || []);
    }
  }, [patientId]);
  useEffect(() => {
    setLista(null);
    setModelo(null);
    setFiltro("");
    void load();
  }, [load]);

  const comecar = (m: Modelo) => {
    // Anamnese repetida começa pelas últimas respostas. Avaliação e evolução são do dia: começam em branco.
    const ultima = m.kind !== "anamnese" ? undefined : (lista || []).find((a) => a.templateId === m.id);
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
      setErr(erroTexto(e2, "Não foi possível salvar a ficha."));
    } finally {
      setBusy(false);
    }
  };

  const tiposNaLista = TIPOS.filter((k) => lista?.some((a) => a.kind === k));
  const visiveis = (lista || []).filter((a) => !filtro || a.kind === filtro);
  /** Medida da ficha anterior do mesmo modelo, para ver o que mudou. */
  const antes = (a: Anamnese, f: Anamnese["fields"][number]) => {
    if (a.kind === "anamnese" || f.type !== "numero" || !a.answers[f.id] || !lista) return null;
    const anterior = lista.slice(lista.indexOf(a) + 1).find((x) => x.templateId === a.templateId && x.answers[f.id]);
    return anterior ? <span className="es-fraco"> · antes {respostaTexto(f, anterior.answers[f.id])}</span> : null;
  };

  return (
    <section className="p360-section" aria-label="Fichas">
      <div className="asp-topo">
        <div>
          <h3>Fichas</h3>
          <p>Escolha uma ficha e preencha. Depois de salva ela não muda e fica com data e autor.</p>
        </div>
        {!modelo && onEnviar && <button type="button" className="btn btn-secondary btn-sm" onClick={onEnviar}><Smartphone size={15} /> Paciente responde</button>}
      </div>

      {!modelo && (
        <div className="fi-novas">
          {TIPOS.map((k) => {
            const doTipo = modelos.filter((m) => m.kind === k);
            return doTipo.length > 0 && (
              <div key={k} role="group" aria-label={`Nova ficha de ${FICHA_LABEL[k].toLowerCase()}`}>
                <span>{FICHA_LABEL[k]}</span>
                <div className="es-opcoes">{doTipo.map((m) => <button key={m.id} type="button" className="btn btn-secondary btn-sm" onClick={() => comecar(m)}><Plus size={14} /> {m.name}</button>)}</div>
              </div>
            );
          })}
          {lista && modelos.length === 0 && <p className="asp-vazio">Nenhum modelo de ficha ativo. A gestão cria em Modelos e fichas.</p>}
        </div>
      )}

      {modelo && (
        <form className="es-caixa" onSubmit={salvar}>
          <div className="es-linha-topo">
            <strong>{modelo.name}</strong>
            <span className="badge badge-info">{FICHA_LABEL[modelo.kind as FichaKind]}{modelo.area ? ` · ${AREA_LABEL[modelo.area]}` : ""}</span>
          </div>
          {copiada && <p className="field-hint">Começou com as respostas de {copiada}. Confira e atualize o que mudou.</p>}
          <CamposForm campos={modelo.fields} valores={valores} onChange={setValores} prefixo="ana" />
          {err && <p className="anx-err" role="alert">{err}</p>}
          <div className="asp-linha">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {busy ? <Loader2 size={15} className="wa-spin" /> : <Save size={15} />} Salvar ficha
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModelo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {!modelo && err && <p className="anx-err" role="alert">{err}</p>}

      {lista === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : lista.length === 0 ? (
        !modelo && <p className="asp-vazio">Nenhuma ficha preenchida ainda.</p>
      ) : (
        <div className="es-lista">
          {tiposNaLista.length > 1 && (
            <div className="es-opcoes" role="group" aria-label="Mostrar">
              {(["", ...tiposNaLista] as const).map((k) => <button key={k} type="button" className={`ex-chip${filtro === k ? " is-on" : ""}`} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{k ? FICHA_LABEL[k] : "Todas"}</button>)}
            </div>
          )}
          {visiveis.map((a, i) => (
            <details key={a.id} className="es-card" open={i === 0 && !modelo}>
              <summary>
                <ClipboardList size={16} aria-hidden="true" />
                <span className="es-card-nome">
                  <strong>{a.name}</strong>
                  <span>{FICHA_LABEL[a.kind]} · {dataHora(a.createdAt)} · {a.createdBy}</span>
                </span>
                {a.peloPaciente && <span className="badge badge-info"><Smartphone size={12} /> Pelo celular</span>}
                {a.alerts.length > 0 && (
                  <span className="badge badge-err"><AlertTriangle size={12} /> {a.alerts.length} {a.alerts.length === 1 ? "alerta" : "alertas"}</span>
                )}
                <ApagarRegistro tipo="ficha" id={a.id} nome={a.name} onApagado={() => { void load(); onSaved?.(); }} />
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
                      <dd>{respostaTexto(f, a.answers[f.id]) || <span className="es-fraco">não respondido</span>}{antes(a, f)}</dd>
                    </div>
                  ),
                )}
              </dl>
              <div className="asp-linha">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => !imprimirFicha(a, patientName) && setErr("O navegador bloqueou a janela. Libere os pop-ups do sistema.")}><Printer size={14} /> Ver em PDF</button>
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
};
