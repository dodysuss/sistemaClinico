import React, { useState } from "react";
import { Loader2, Pencil, Plus, Search, ShoppingBag } from "lucide-react";
import { api, formatCurrency, type Endereco, type EstoqueEstado, type EstoqueFornecedor, type FornecedorInput } from "../lib/api";
import { diaBr } from "../lib/estetica";
import { CamposEndereco, ENDERECO_VAZIO } from "./CamposEndereco";
import { Campo, Formulario } from "./Formulario";

const docBr = (d = "") => (d.length === 14 ? d.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/^(.{3})(.{3})(.{3})(.{2})$/, "$1.$2.$3-$4") : d);

export const FormFornecedor: React.FC<{ f: EstoqueFornecedor | null; inicial?: Partial<FornecedorInput>; onClose: () => void; onSalvo: (e: EstoqueEstado & { id: string }, aviso: string) => void }> = ({ f, inicial, onClose, onSalvo }) => {
  const x: Omit<Partial<FornecedorInput>, "endereco"> & { endereco?: Partial<Endereco> } = f || inicial || {};
  const [v, setV] = useState<FornecedorInput>({ name: x.name || "", doc: docBr(x.doc), razao: x.razao || "", ie: x.ie || "", im: x.im || "", contato: x.contato || "", phone: x.phone || "", email: x.email || "", site: x.site || "", note: x.note || "", active: x.active ?? true, endereco: { ...ENDERECO_VAZIO, ...x.endereco } });
  const campo = (k: "name" | "doc" | "razao" | "ie" | "im" | "contato" | "phone" | "email" | "site", label: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Campo id={`fo-${k}`} label={label}><input id={`fo-${k}`} className="input" maxLength={max} required={k === "name"} value={v[k]} onChange={(e) => setV((a) => ({ ...a, [k]: e.target.value }))} {...extra} /></Campo>
  );
  return (
    <Formulario titulo={f ? "Editar fornecedor" : "Novo fornecedor"} sub="Só o nome é obrigatório." larga botao="Salvar" onClose={onClose} enviar={async () => onSalvo(f ? await api.estoque.salvarFornecedor(f.id, v) : await api.estoque.criarFornecedor(v), "Fornecedor salvo.")}>
      {campo("name", "Nome", 120)}
      {campo("doc", "CNPJ ou CPF", 18)}
      {campo("razao", "Razão social", 160)}
      {campo("ie", "Inscrição estadual", 20)}
      {campo("im", "Inscrição municipal", 20)}
      {campo("contato", "Com quem falar", 120)}
      {campo("phone", "Telefone", 20, { type: "tel" })}
      {campo("email", "E-mail", 160, { type: "email" })}
      {campo("site", "Site", 160)}
      <CamposEndereco prefixo="fo-end" valor={v.endereco} onChange={(endereco) => setV((a) => ({ ...a, endereco }))} />
      <Campo id="fo-note" label="Observação" largo><textarea id="fo-note" className="input" rows={2} maxLength={400} value={v.note} onChange={(e) => setV((a) => ({ ...a, note: e.target.value }))} /></Campo>
      {f && <label className="et-check"><input type="checkbox" checked={v.active} onChange={(e) => setV((a) => ({ ...a, active: e.target.checked }))} /> Fornecedor em uso</label>}
    </Formulario>
  );
};

/** Aba Fornecedores do Estoque. */
export const Fornecedores: React.FC<{ e: EstoqueEstado | null; onMudou: (e: EstoqueEstado, aviso: string) => void; onVerCompras: (id: string) => void }> = ({ e, onMudou, onVerCompras }) => {
  const [ed, setEd] = useState<EstoqueFornecedor | "novo" | null>(null);
  const [busca, setBusca] = useState("");
  const t = busca.trim().toLowerCase();
  const lista = (e?.fornecedores || []).filter((f) => !t || [f.name, f.razao, f.contato, f.doc, docBr(f.doc)].join(" ").toLowerCase().includes(t));
  return (
    <section className="panel sv-panel">
      <div className="et-filtros">
        <div className="et-busca"><Search size={16} aria-hidden="true" /><input className="input" value={busca} onChange={(x) => setBusca(x.target.value)} placeholder="Nome, contato ou CNPJ" aria-label="Buscar fornecedor" /></div>
        <button type="button" className="btn btn-primary" onClick={() => setEd("novo")}><Plus size={16} /> Fornecedor</button>
      </div>
      {!e ? <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p> : lista.length === 0 ? <p className="asp-vazio">{e.fornecedores.length ? "Nenhum fornecedor com esta busca." : "Nenhum fornecedor ainda."}</p> : (
        <ul className="es-linhas">
          {lista.map((f) => (
            <li key={f.id}>
              <span>
                <strong>{f.name}</strong>{!f.active && <> <span className="badge badge-neutral">Fora de uso</span></>}
                <br /><span className="es-fraco">{[docBr(f.doc), f.contato, f.phone, f.email].filter(Boolean).join(" · ") || "Sem contato"}</span>
                {Boolean(f.compras) && <><br /><span className="es-fraco">{f.compras === 1 ? "1 compra" : `${f.compras} compras`}, {formatCurrency(f.compradoCents || 0)} no total. Última em {diaBr(f.ultimaCompra)}.</span></>}
              </span>
              <span className="asp-linha">
                {Boolean(f.compras) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onVerCompras(f.id)}><ShoppingBag size={14} /> Ver compras</button>}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEd(f)} aria-label={`Editar ${f.name}`}><Pencil size={14} /> Editar</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {ed && <FormFornecedor f={ed === "novo" ? null : ed} onClose={() => setEd(null)} onSalvo={(novo, aviso) => { onMudou(novo, aviso); setEd(null); }} />}
    </section>
  );
};
