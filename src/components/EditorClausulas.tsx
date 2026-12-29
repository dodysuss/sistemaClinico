import React, { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import type { Clausula } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import "../styles/contratos.css";

const QUADROS = [["servicos", "Quadro dos serviços"], ["pagamentos", "Quadro dos pagamentos"], ["riscos", "Riscos dos procedimentos"]] as const;
const DADOS = [["contrato", "Nome do contrato"], ["paciente", "Paciente"], ["clinica", "Clínica"], ["total", "Valor total"], ["vigencia", "Vigência"], ["pagamento", "Como paga"], ["sessoes", "Total de sessões"]] as const;
const CONVENIO = [["servicos", "Tabela de preços"], ["contrato", "Nome do contrato"], ["clinica", "Clínica"], ["vigencia", "Vigência"], ["teto", "Teto do mês"], ["dia", "Dia do pagamento"]] as const;
/** Campos que dá para pôr no texto: só os quadros (contrato pronto) ou também os dados que mudam. */
const CAMPOS = { quadros: QUADROS, paciente: [...QUADROS, ...DADOS], convenio: CONVENIO };

export type ItemClausula = Clausula & { id: number };
let seq = 0;
export const comoItens = (l: Clausula[]): ItemClausula[] => l.map(({ titulo, texto }) => ({ titulo, texto, id: ++seq }));
export const semId = (l: ItemClausula[]): Clausula[] => l.map(({ titulo, texto }) => ({ titulo, texto }));

/** A lista de cláusulas: mudar, acrescentar, tirar e trocar a ordem. A numeração sai sozinha. */
export const ListaClausulas: React.FC<{
  itens: ItemClausula[];
  onMudar: (fn: (l: ItemClausula[]) => ItemClausula[]) => void;
  campos: keyof typeof CAMPOS | ReadonlyArray<readonly [string, string]>;
  /** Só o título de cada uma; toca para abrir. Usado dentro do formulário do contrato. */
  recolhida?: boolean;
}> = ({ itens, onMudar: setItens, campos, recolhida = false }) => {
  const opcoes: ReadonlyArray<readonly [string, string]> = typeof campos === "string" ? CAMPOS[campos] : campos;
  const [abertas, setAbertas] = useState<Set<number>>(new Set());
  const areas = useRef(new Map<number, HTMLTextAreaElement>());
  const mudar = (id: number, p: Partial<Clausula>) => setItens((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const trocar = (n: number, m: number) =>
    setItens((l) => {
      const r = [...l];
      [r[n], r[m]] = [r[m], r[n]];
      return r;
    });
  const alternar = (id: number) => setAbertas((s) => { const r = new Set(s); if (!r.delete(id)) r.add(id); return r; });
  const nova = (depois: number) => {
    const [x] = comoItens([{ titulo: "", texto: "" }]);
    setItens((l) => [...l.slice(0, depois), x, ...l.slice(depois)]);
    setAbertas((s) => new Set(s).add(x.id));
  };
  const inserir = (x: ItemClausula, campo: string) => {
    const el = areas.current.get(x.id);
    const [de, ate] = el ? [el.selectionStart, el.selectionEnd] : [x.texto.length, x.texto.length];
    mudar(x.id, { texto: `${x.texto.slice(0, de)}{{${campo}}}${x.texto.slice(ate)}` });
    el?.focus();
  };
  return (
    <>
      <ol className="cla-lista">
        {itens.map((x, n) => {
          const aberta = !recolhida || abertas.has(x.id);
          return (
          <li key={x.id} className="cla-item">
            <div className="cla-topo">
              {recolhida ? (
                <button type="button" className="cla-abre" aria-expanded={aberta} onClick={() => alternar(x.id)}><ChevronDown size={16} /><span><strong>{n + 1}ª</strong> {x.titulo || "Sem título"}</span></button>
              ) : (
                <strong>Cláusula {n + 1}ª</strong>
              )}
              <span>
                <button type="button" className="pulso-icon-btn" aria-label={`Subir a cláusula ${n + 1}`} disabled={n === 0} onClick={() => trocar(n, n - 1)}><ArrowUp size={16} /></button>
                <button type="button" className="pulso-icon-btn" aria-label={`Descer a cláusula ${n + 1}`} disabled={n === itens.length - 1} onClick={() => trocar(n, n + 1)}><ArrowDown size={16} /></button>
                <button type="button" className="pulso-icon-btn" aria-label={`Tirar a cláusula ${n + 1}`} disabled={itens.length === 1} onClick={() => { if ((!x.titulo && !x.texto) || window.confirm(`Tirar a cláusula ${n + 1}ª${x.titulo ? `, ${x.titulo}` : ""}?`)) setItens((l) => l.filter((y) => y.id !== x.id)); }}><Trash2 size={16} /></button>
              </span>
            </div>
            {aberta && (<>
            <input className="input" aria-label={`Título da cláusula ${n + 1}`} placeholder="Título. Ex.: Do Uso de Imagem" maxLength={160} value={x.titulo} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} onChange={(e) => mudar(x.id, { titulo: e.target.value })} />
            <textarea ref={(el) => { if (el) areas.current.set(x.id, el); else areas.current.delete(x.id); }} className="textarea" aria-label={`Texto da cláusula ${n + 1}`} placeholder="Texto da cláusula" rows={Math.min(14, Math.max(4, Math.ceil(x.texto.length / 85) + x.texto.split("\n").length))} maxLength={12000} value={x.texto} onChange={(e) => mudar(x.id, { texto: e.target.value })} />
            <div className="cla-campos">
              <span>Pôr no texto:</span>
              {opcoes.length > 12 ? (
                <select className="select" aria-label={`Pôr um dado no texto da cláusula ${n + 1}`} value="" onChange={(e) => inserir(x, e.target.value)}>
                  <option value="" disabled>Escolha um dado…</option>
                  {opcoes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              ) : opcoes.map(([k, l]) => <button key={k} type="button" className="ex-chip" onClick={() => inserir(x, k)}>{l}</button>)}
            </div>
            <button type="button" className="btn btn-ghost btn-sm cla-mais" onClick={() => nova(n + 1)}><Plus size={14} /> Nova cláusula aqui</button>
            </>)}
          </li>
          );
        })}
      </ol>
      {recolhida && <button type="button" className="btn btn-ghost btn-sm cla-mais" onClick={() => nova(itens.length)}><Plus size={14} /> Nova cláusula</button>}
    </>
  );
};

/** O texto do contrato inteiro, com Salvar e Cancelar. */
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
  const [itens, setItens] = useState<ItemClausula[]>(() => comoItens(inicial));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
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
      <ListaClausulas itens={itens} onMudar={setItens} campos={padrao ? "paciente" : "quadros"} />
      {err && <p className="anx-err" role="alert">{err}</p>}
      <footer className="at-modal-foot">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { if (window.confirm("Trocar todas as cláusulas pelo texto padrão? O que foi escrito aqui se perde.")) void fazer(async () => setItens(comoItens(await restaurar()))); }}><RotateCcw size={15} /> Texto padrão</button>
        <span className="ct-spacer" />
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onFechar}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void fazer(() => onSalvar(semId(itens)))}>{busy ? <Loader2 size={15} className="wa-spin" /> : <Save size={15} />} Salvar texto</button>
      </footer>
    </div>
  );
};
