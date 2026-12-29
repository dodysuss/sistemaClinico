import React, { useEffect, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { api, formatCurrency, type OpcaoOrigem, type OrigemLinha, type RespostaOrigem } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import { Janela } from "./Janela";

/** Na ficha: o que o paciente respondeu. Salva na hora, separado do resto do cadastro. */
export const ComoConheceu: React.FC<{ patientId: string | null }> = ({ patientId }) => {
  const [opcoes, setOpcoes] = useState<OpcaoOrigem[]>([]);
  const [r, setR] = useState<RespostaOrigem>({ optionId: null, rotulo: "", por: "" });
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!patientId) return;
    let vivo = true;
    setMsg("");
    api.origens.paciente(patientId).then((x) => { if (vivo) { setOpcoes(x.opcoes); setR(x.resposta); } }, (e) => vivo && setMsg(erroTexto(e, "Não foi possível carregar.")));
    return () => { vivo = false; };
  }, [patientId]);
  const salvar = async (n: RespostaOrigem) => {
    const antes = r;
    setR(n);
    try {
      setR((await api.origens.responder(patientId as string, { optionId: n.optionId, por: n.por })).resposta);
      setMsg("Salvo.");
    } catch (e) {
      setR(antes);
      setMsg(erroTexto(e, "Não foi possível salvar."));
    }
  };
  return (
    <>
      <div>
        <label className="field-label" htmlFor="p360-conheceu">Como conheceu a clínica</label>
        <select id="p360-conheceu" className="select" value={r.optionId || ""} onChange={(e) => void salvar({ ...r, optionId: e.target.value || null })}>
          <option value="">Não informado</option>
          {r.optionId && !opcoes.some((o) => o.id === r.optionId) && <option value={r.optionId}>{r.rotulo}</option>}
          {opcoes.map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
        </select>
        {msg && <span className="field-hint" role="status">{msg}</span>}
      </div>
      {r.optionId && /indica|influenc/i.test(r.rotulo) && (
        <div>
          <label className="field-label" htmlFor="p360-indicou">Quem indicou</label>
          <input key={r.optionId} id="p360-indicou" className="input" maxLength={120} defaultValue={r.por} onBlur={(e) => e.target.value.trim() !== r.por && void salvar({ ...r, por: e.target.value })} />
        </div>
      )}
    </>
  );
};

/** Lista de opções da clínica (gestão). */
export const ListaOrigens: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const VAZIA = { id: "", name: "", campanha: "" };
  const [opcoes, setOpcoes] = useState<OpcaoOrigem[] | null>(null);
  const [f, setF] = useState(VAZIA);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api.origens.listar().then((r) => setOpcoes(r.opcoes), (e) => { setOpcoes([]); setErr(erroTexto(e, "Não foi possível carregar.")); });
  }, []);
  const agir = async (fn: () => Promise<{ opcoes: OpcaoOrigem[] }>) => {
    setBusy(true);
    setErr("");
    try {
      setOpcoes((await fn()).opcoes);
      setF(VAZIA);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível salvar."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Janela titulo="Como conheceu a clínica" sub="As opções que aparecem na ficha do paciente. O resultado fica em Relatórios." onClose={onClose}>
      <div className="at-modal-body">
        <form className="og-novo" onSubmit={(e) => { e.preventDefault(); void agir(() => api.origens.salvar({ id: f.id || undefined, name: f.name, campanha: f.campanha })); }}>
          <label className="field-label" htmlFor="og-nome">{f.id ? "Mudar a opção" : "Nova opção"}</label>
          <input id="og-nome" className="input" maxLength={60} required placeholder="Ex.: Feira de noivas" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <label className="field-label" htmlFor="og-camp">Campanha (opcional)</label>
          <input id="og-camp" className="input" maxLength={60} placeholder="Ex.: Verão 2027" value={f.campanha} onChange={(e) => setF({ ...f, campanha: e.target.value })} />
          {f.id && <span className="field-hint">O novo nome vale também para quem já tem esta opção.</span>}
          <div>
            {f.id && <button type="button" className="btn btn-ghost" onClick={() => setF(VAZIA)}>Cancelar</button>}
            <button type="submit" className="btn btn-primary" disabled={busy}>{f.id ? "Salvar" : <><Plus size={15} /> Colocar na lista</>}</button>
          </div>
        </form>
        {err && <div className="auth-error" role="alert">{err}</div>}
        {!opcoes ? <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : (
          <ul className="og-lista">
            {opcoes.map((o) => (
              <li key={o.id}>
                <span><strong>{o.name}</strong><small>{[o.campanha, `${o.pacientes} ${o.pacientes === 1 ? "paciente" : "pacientes"}`].filter(Boolean).join(" · ")}</small></span>
                <button type="button" className="pulso-icon-btn" onClick={() => setF({ id: o.id, name: o.name, campanha: o.campanha })} aria-label={`Mudar ${o.rotulo}`}><Pencil size={15} /></button>
                <button type="button" className="pulso-icon-btn" disabled={busy} onClick={() => window.confirm(`Tirar "${o.rotulo}" da lista? Quem já tem esta opção continua com ela.`) && void agir(() => api.origens.tirar(o.id))} aria-label={`Tirar ${o.rotulo}`}><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Janela>
  );
};

/** Relatórios: de onde vieram os pacientes cadastrados no mês. */
export const OrigensDoMes: React.FC<{ month: string }> = ({ month }) => {
  const [linhas, setLinhas] = useState<OrigemLinha[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let vivo = true;
    const [a, m] = month.split("-").map(Number);
    setErr("");
    api.origens.relatorio({ de: `${month}-01`, ate: new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) }).then((r) => vivo && setLinhas(r.linhas), (e) => vivo && setErr(erroTexto(e, "Não foi possível carregar.")));
    return () => { vivo = false; };
  }, [month]);
  return (
    <section className="rel-section">
      <h2 className="rel-h2">Como os pacientes novos conheceram a clínica</h2>
      {err ? <p className="rel-dica" role="alert">{err}</p> : (
        <div className="data-table-wrap">
          <table className="data-table rel-table">
            <thead><tr><th>Origem</th><th>Pacientes</th><th>Atendidos</th><th>Já pagaram</th></tr></thead>
            <tbody>
              {(linhas || []).map((l) => (
                <tr key={l.nome}>
                  <td>{l.nome}</td>
                  <td className="mono">{l.pacientes}</td>
                  <td className="mono">{l.atendidos}</td>
                  <td className="mono"><strong>{formatCurrency(l.pagoCents)}</strong></td>
                </tr>
              ))}
              {linhas?.length === 0 && <tr><td colSpan={4} className="rel-empty">Nenhum paciente novo no mês.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <p className="rel-dica">Conta quem foi cadastrado neste mês e tudo o que essas pessoas já pagaram até hoje. A resposta é marcada na ficha do paciente.</p>
    </section>
  );
};
