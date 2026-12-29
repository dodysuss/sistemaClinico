import React, { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import type { Clausula } from "../lib/api";
import { erroTexto } from "../lib/estetica";

const QUADROS = [["servicos", "Quadro dos serviços"], ["pagamentos", "Quadro dos pagamentos"]] as const;
const DADOS = [["contrato", "Nome do contrato"], ["paciente", "Paciente"], ["clinica", "Clínica"], ["total", "Valor total"], ["vigencia", "Vigência"], ["pagamento", "Como paga"], ["sessoes", "Total de sessões"]] as const;

type Item = Clausula & { id: number };

/** O texto do contrato, uma cláusula por vez: mudar, acrescentar, tirar e trocar a ordem. A numeração sai sozinha. */
export const EditorClausulas: React.FC<{
  inicial: Clausula[];
  /** Texto padrão dos próximos contratos: mostra também os campos que mudam de contrato para contrato. */
  padrao?: boolean;
  aviso: string;
  /** O texto para o qual dá para voltar. */
  restaurar: () => Promise<Clausula[]>;
  onSalvar: (l: Clausula[]) => Promise<void>;
  onFechar: () => void;
}> = ({ inicial, padrao = false, aviso, restaurar, onSalvar, onFechar }) => {
  const proximo = useRef(inicial.length);
  const [itens, setItens] = useState<Item[]>(() => inicial.map((x, id) => ({ ...x, id })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const areas = useRef(new Map<number, HTMLTextAreaElement>());
  const mudar = (id: number, p: Partial<Clausula>) => setItens((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const trocar = (n: number, m: number) =>
    setItens((l) => {
      const r = [...l];
      [r[n], r[m]] = [r[m], r[n]];
      return r;
    });
  const nova = (depois: number) => setItens((l) => [...l.slice(0, depois), { id: proximo.current++, titulo: "", texto: "" }, ...l.slice(depois)]);
  const inserir = (x: Item, campo: string) => {
    const el = areas.current.get(x.id);
    const [de, ate] = el ? [el.selectionStart, el.selectionEnd] : [x.texto.length, x.texto.length];
    mudar(x.id, { texto: `${x.texto.slice(0, de)}{{${campo}}}${x.texto.slice(ate)}` });
    el?.focus();
  };
  const fazer = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="cla">
      <p className="field-hint">{aviso}</p>
      <ol className="cla-lista">
        {itens.map((x, n) => (
          <li key={x.id} className="cla-item">
            <div className="cla-topo">
              <strong>Cláusula {n + 1}ª</strong>
              <span>
                <button type="button" className="pulso-icon-btn" aria-label={`Subir a cláusula ${n + 1}`} disabled={n === 0} onClick={() => trocar(n, n - 1)}><ArrowUp size={16} /></button>
                <button type="button" className="pulso-icon-btn" aria-label={`Descer a cláusula ${n + 1}`} disabled={n === itens.length - 1} onClick={() => trocar(n, n + 1)}><ArrowDown size={16} /></button>
                <button type="button" className="pulso-icon-btn" aria-label={`Tirar a cláusula ${n + 1}`} disabled={itens.length === 1} onClick={() => { if ((!x.titulo && !x.texto) || window.confirm(`Tirar a cláusula ${n + 1}ª${x.titulo ? `, ${x.titulo}` : ""}?`)) setItens((l) => l.filter((y) => y.id !== x.id)); }}><Trash2 size={16} /></button>
              </span>
            </div>
            <input className="input" aria-label={`Título da cláusula ${n + 1}`} placeholder="Título. Ex.: Do Uso de Imagem" maxLength={160} value={x.titulo} onChange={(e) => mudar(x.id, { titulo: e.target.value })} />
            <textarea ref={(el) => { if (el) areas.current.set(x.id, el); else areas.current.delete(x.id); }} className="textarea" aria-label={`Texto da cláusula ${n + 1}`} placeholder="Texto da cláusula" rows={Math.min(14, Math.max(4, Math.ceil(x.texto.length / 85) + x.texto.split("\n").length))} maxLength={8000} value={x.texto} onChange={(e) => mudar(x.id, { texto: e.target.value })} />
            <div className="cla-campos">
              <span>Pôr no texto:</span>
              {[...QUADROS, ...(padrao ? DADOS : [])].map(([k, l]) => <button key={k} type="button" className="ex-chip" onClick={() => inserir(x, k)}>{l}</button>)}
            </div>
            <button type="button" className="btn btn-ghost btn-sm cla-mais" onClick={() => nova(n + 1)}><Plus size={14} /> Nova cláusula aqui</button>
          </li>
        ))}
      </ol>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <footer className="at-modal-foot">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { if (window.confirm("Trocar todas as cláusulas pelo texto padrão? O que foi escrito aqui se perde.")) void fazer(async () => setItens((await restaurar()).map((x) => ({ ...x, id: proximo.current++ })))); }}><RotateCcw size={15} /> Texto padrão</button>
        <span className="ct-spacer" />
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onFechar}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void fazer(() => onSalvar(itens.map(({ titulo, texto }) => ({ titulo, texto }))))}>{busy ? <Loader2 size={15} className="wa-spin" /> : <Save size={15} />} Salvar texto</button>
      </footer>
    </div>
  );
};
