import React, { useEffect, useId, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { api, type ItemLista, type TipoLista } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import { Janela } from "./Janela";
import "../styles/whatsapp.css";
import "../styles/contas.css";
import "../styles/cadastros.css";

export const CORES_ETIQUETA = ["azul", "menta", "ambar", "lilas", "agua", "grafite", "rosa"];
const NOME_COR: Record<string, string> = { azul: "Azul", menta: "Verde", ambar: "Amarelo", lilas: "Roxo", agua: "Azul-claro", grafite: "Cinza", rosa: "Rosa" };
const TEXTO: Record<TipoLista, { aba: string; novo: string; ex: string; usos: [string, string]; dica?: string }> = {
  categoria: { aba: "Categorias", novo: "Nova categoria", ex: "Ex.: Facial", usos: ["uso", "usos"], dica: "Valem para serviços e produtos." },
  marca: { aba: "Marcas", novo: "Nova marca", ex: "Ex.: Marca do creme", usos: ["produto", "produtos"] },
  etiqueta: { aba: "Etiquetas", novo: "Nova etiqueta", ex: "Ex.: Noiva", usos: ["paciente", "pacientes"], dica: "A recepção também vê. Não use para alergia, gestação ou outra informação de saúde: isso vai na anamnese." },
};
const chave = (v: string) => v.trim().toLowerCase();

/** Lista de opções em uso, para escolher no cadastro. Falhou, fica vazia: dá para escrever à mão. */
export function useLista(tipo: TipoLista, versao = 0) {
  const [itens, setItens] = useState<ItemLista[]>([]);
  useEffect(() => {
    let vivo = true;
    api.cadastros.listar(tipo).then((r) => vivo && setItens(r.itens), () => undefined);
    return () => { vivo = false; };
  }, [tipo, versao]);
  return itens;
}

/** Escolhe da lista ou escreve um nome novo, que entra na lista ao salvar. */
export const EscolherDaLista: React.FC<{ id: string; tipo: TipoLista; valor: string; onChange: (v: string) => void; max?: number }> = ({ id, tipo, valor, onChange, max = 60 }) => {
  const itens = useLista(tipo);
  return (
    <>
      <input id={id} className="input" list={`${id}-l`} maxLength={max} value={valor} onChange={(e) => onChange(e.target.value)} />
      <datalist id={`${id}-l`}>{itens.filter((i) => i.active).map((i) => <option key={i.id} value={i.name}>{i.mae}</option>)}</datalist>
    </>
  );
};

export const Etiqueta: React.FC<{ nome: string; itens: ItemLista[] }> = ({ nome, itens }) => <span className={`eti t-${itens.find((i) => chave(i.name) === chave(nome))?.cor || "grafite"}`}>{nome}</span>;

/** Etiquetas da ficha: toque para pôr ou tirar. O valor é o texto separado por vírgula que a ficha já guarda. */
export const EscolherEtiquetas: React.FC<{ id: string; valor: string; onChange: (v: string) => void }> = ({ id, valor, onChange }) => {
  const itens = useLista("etiqueta");
  const [nova, setNova] = useState("");
  const postas = valor.split(",").map((t) => t.trim()).filter(Boolean);
  const tem = (n: string) => postas.some((p) => chave(p) === chave(n));
  const mudar = (n: string) => onChange((tem(n) ? postas.filter((p) => chave(p) !== chave(n)) : [...postas, n]).join(", "));
  const nomes = [...itens.filter((i) => i.active || tem(i.name)).map((i) => i.name), ...postas.filter((p) => !itens.some((i) => chave(i.name) === chave(p)))];
  const por = () => {
    const n = nova.replace(/,/g, " ").trim();
    if (n && !tem(n)) onChange([...postas, n].join(", "));
    setNova("");
  };
  return (
    <div className="eti-campo">
      {nomes.length > 0 && (
        <div className="eti-lista" role="group" aria-label="Etiquetas do paciente">
          {nomes.map((n) => <button key={n} type="button" aria-pressed={tem(n)} className={`eti t-${itens.find((i) => chave(i.name) === chave(n))?.cor || "azul"}${tem(n) ? " is-on" : ""}`} onClick={() => mudar(n)}>{n}</button>)}
        </div>
      )}
      <div className="eti-nova">
        <input id={id} className="input" maxLength={40} placeholder="Escreva uma nova" value={nova} onChange={(e) => setNova(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); por(); } }} onBlur={por} />
      </div>
    </div>
  );
};

const Lista: React.FC<{ tipo: TipoLista; onMudou?: () => void }> = ({ tipo, onMudou }) => {
  const t = TEXTO[tipo];
  const id = useId();
  const VAZIA = { id: "", name: "", parentId: "", cor: "azul" };
  const [itens, setItens] = useState<ItemLista[] | null>(null);
  const [f, setF] = useState(VAZIA);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api.cadastros.listar(tipo).then((r) => setItens(r.itens), (e) => { setItens([]); setErr(erroTexto(e, "Não foi possível carregar.")); });
  }, [tipo]);
  const agir = async (fn: () => Promise<{ itens: ItemLista[] }>, limpar = true) => {
    setBusy(true);
    setErr("");
    try {
      setItens((await fn()).itens);
      if (limpar) setF(VAZIA);
      onMudou?.();
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível salvar."));
    } finally {
      setBusy(false);
    }
  };
  const temFilhas = (x: string) => Boolean(itens?.some((i) => i.parentId === x));
  const corpo = { name: f.name, ...(tipo === "categoria" ? { parentId: f.parentId || "" } : {}), ...(tipo === "etiqueta" ? { cor: f.cor } : {}) };
  return (
    <>
      <form className="og-novo" onSubmit={(e) => { e.preventDefault(); void agir(() => (f.id ? api.cadastros.salvar(tipo, f.id, corpo) : api.cadastros.criar(tipo, corpo))); }}>
        <label className="field-label" htmlFor={`${id}-n`}>{f.id ? "Mudar o nome" : t.novo}</label>
        <input id={`${id}-n`} className="input" required minLength={2} maxLength={tipo === "etiqueta" ? 40 : 60} placeholder={t.ex} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        {tipo === "categoria" && !(f.id && temFilhas(f.id)) && (
          <>
            <label className="field-label" htmlFor={`${id}-m`}>Dentro de</label>
            <select id={`${id}-m`} className="select" value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}>
              <option value="">Nenhuma: é uma categoria principal</option>
              {itens?.filter((i) => !i.parentId && i.id !== f.id).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </>
        )}
        {tipo === "etiqueta" && (
          <div className="eti-cores" role="radiogroup" aria-label="Cor da etiqueta">
            {CORES_ETIQUETA.map((c) => <button key={c} type="button" role="radio" aria-checked={f.cor === c} aria-label={NOME_COR[c]} title={NOME_COR[c]} className={`t-${c}${f.cor === c ? " is-on" : ""}`} onClick={() => setF({ ...f, cor: c })} />)}
          </div>
        )}
        {f.id && <span className="field-hint">O novo nome vale para tudo o que já usa este.</span>}
        <div>
          {f.id && <button type="button" className="btn btn-ghost" onClick={() => setF(VAZIA)}>Cancelar</button>}
          <button type="submit" className="btn btn-primary" disabled={busy}>{f.id ? "Salvar" : <><Plus size={15} /> Colocar na lista</>}</button>
        </div>
      </form>
      {t.dica && <p className="field-hint">{t.dica}</p>}
      {err && <div className="auth-error" role="alert">{err}</div>}
      {!itens ? <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : itens.length === 0 ? <p className="asp-vazio">A lista está vazia.</p> : (
        <ul className="la-cats">
          {itens.map((i) => (
            <li key={i.id} className={`${i.parentId ? "is-sub" : ""}${i.active ? "" : " is-off"}`}>
              <span>{tipo === "etiqueta" ? <span className={`eti t-${i.cor || "azul"}`}>{i.name}</span> : <strong>{i.name}</strong>}<small>{[i.usos ? `${i.usos} ${t.usos[i.usos === 1 ? 0 : 1]}` : "", i.active ? "" : "fora de uso"].filter(Boolean).join(" · ")}</small></span>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void agir(() => api.cadastros.salvar(tipo, i.id, { active: !i.active }), false)}>{i.active ? "Tirar de uso" : "Usar de novo"}</button>
              <button type="button" className="pulso-icon-btn" onClick={() => setF({ id: i.id, name: i.name, parentId: i.parentId || "", cor: i.cor || "azul" })} aria-label={`Mudar ${i.name}`}><Pencil size={15} /></button>
              {i.usos === 0 && !temFilhas(i.id) && <button type="button" className="pulso-icon-btn" disabled={busy} onClick={() => window.confirm(`Apagar "${i.name}" da lista?`) && void agir(() => api.cadastros.apagar(tipo, i.id))} aria-label={`Apagar ${i.name}`}><Trash2 size={15} /></button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

/** Janela das listas da clínica (gestão). */
export const Cadastros: React.FC<{ tipos: TipoLista[]; onClose: () => void; onMudou?: () => void }> = ({ tipos, onClose, onMudou }) => {
  const [tipo, setTipo] = useState(tipos[0]);
  return (
    <Janela titulo={tipos.map((t, i) => (i ? TEXTO[t].aba.toLowerCase() : TEXTO[t].aba)).join(" e ")} sub="Quem está fora de uso não aparece mais para escolher, mas continua onde já foi usado." onClose={onClose}>
      <div className="at-modal-body">
        {tipos.length > 1 && <div className="cad-abas" role="tablist">{tipos.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tipo} className={t === tipo ? "is-on" : ""} onClick={() => setTipo(t)}>{TEXTO[t].aba}</button>)}</div>}
        <Lista key={tipo} tipo={tipo} onMudou={onMudou} />
      </div>
    </Janela>
  );
};
