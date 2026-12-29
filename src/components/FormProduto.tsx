import React, { useState } from "react";
import { api, formatCurrency, type EstoqueEstado, type EstoqueProduto, type PontoTipo, type PontoUnidade } from "../lib/api";
import { PONTO_TIPOS, deCentavos, numeroBr, paraCentavos } from "../lib/estetica";
import { EscolherDaLista } from "./Cadastros";
import { Campo, Formulario } from "./Formulario";

const UNIDADES: Array<{ id: PontoUnidade; label: string }> = [
  { id: "U", label: "Unidades (U)" },
  { id: "mL", label: "Mililitros (mL)" },
  { id: "mg", label: "Miligramas (mg)" },
  { id: "un", label: "Itens (un)" },
];
const soNumero = (v: string) => v.replace(/[^\d.,]/g, "").slice(0, 10);

/** Preço sugerido: custo mais o acréscimo da clínica, arredondado para cima em dez centavos. */
export const precoSugerido = (custoCents: number, acrescimo: number) => Math.ceil(Math.round(custoCents * (1 + acrescimo / 100)) / 10) * 10;

export const FormProduto: React.FC<{ p: EstoqueProduto | null; inicial?: { name: string; codigo: string }; acrescimo?: number; onClose: () => void; onSalvo: (e: EstoqueEstado & { id: string }, aviso: string) => void }> = ({ p, inicial, acrescimo, onClose, onSalvo }) => {
  const [f, setF] = useState({ name: p?.name || inicial?.name || "", brand: p?.brand || "", categoria: p?.categoria || "", tipo: (p?.tipo || "") as PontoTipo | "", unit: (p?.unit || "un") as PontoUnidade, packName: p?.packName || "", packSize: numeroBr(p?.packSize || 1).replace(/\./g, ""), minimo: p?.minimo ? numeroBr(p.minimo).replace(/\./g, "") : "", active: p?.active ?? true, venda: deCentavos(p?.precoVenda || 0), codigo: p?.codigo || inicial?.codigo || "" });
  const set = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));
  const vendavel = !f.tipo && f.unit === "un";
  const sugerido = p?.custoUn && acrescimo !== undefined ? precoSugerido(p.custoUn, acrescimo) : 0;
  const body = { ...f, precoVenda: vendavel ? paraCentavos(f.venda) : 0 };
  return (
    <Formulario titulo={p ? "Editar produto" : "Novo produto"} larga botao="Salvar" onClose={onClose} enviar={async () => onSalvo(p ? await api.estoque.salvarProduto(p.id, body) : await api.estoque.criarProduto(body), "Produto salvo.")}>
      <Campo id="et-nome" label="Nome"><input id="et-nome" className="input" required maxLength={100} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Toxina botulínica 100 U" /></Campo>
      <Campo id="et-marca" label="Marca (opcional)"><EscolherDaLista id="et-marca" tipo="marca" valor={f.brand} onChange={(brand) => set({ brand })} /></Campo>
      <Campo id="et-cat" label="Categoria (opcional)"><EscolherDaLista id="et-cat" tipo="categoria" valor={f.categoria} onChange={(categoria) => set({ categoria })} /></Campo>
      <Campo id="et-tipo" label="É injetável?" dica="Injetável aparece no mapa e pede lote e validade.">
        <select id="et-tipo" className="select" value={f.tipo} onChange={(e) => { const tipo = e.target.value as PontoTipo | ""; const u = PONTO_TIPOS.find((t) => t.id === tipo)?.unidade; set({ tipo, ...(u && !p ? { unit: u } : {}) }); }}>
          <option value="">Não, é material de uso</option>
          {PONTO_TIPOS.map((t) => <option key={t.id} value={t.id}>Sim: {t.label}</option>)}
        </select>
      </Campo>
      <Campo id="et-un" label="Unidade de uso"><select id="et-un" className="select" value={f.unit} onChange={(e) => set({ unit: e.target.value as PontoUnidade })}>{UNIDADES.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></Campo>
      <Campo id="et-emb" label="Embalagem"><input id="et-emb" className="input" maxLength={30} value={f.packName} onChange={(e) => set({ packName: e.target.value })} placeholder="Ex.: frasco, seringa, caixa" /></Campo>
      <Campo id="et-porem" label={`Quanto vem em cada (${f.unit})`}><input id="et-porem" className="input mono" inputMode="decimal" required value={f.packSize} onChange={(e) => set({ packSize: soNumero(e.target.value) })} /></Campo>
      <Campo id="et-min" label={`Avisar quando chegar a (${f.unit})`} dica="Vazio = sem aviso."><input id="et-min" className="input mono" inputMode="decimal" value={f.minimo} onChange={(e) => set({ minimo: soNumero(e.target.value) })} /></Campo>
      {vendavel && <Campo id="et-venda" label="Preço de venda por item (R$)" dica="Vazio = não é vendido no Caixa."><input id="et-venda" className="input mono" inputMode="decimal" placeholder="0,00" value={f.venda} onChange={(e) => set({ venda: e.target.value })} />
        {sugerido > 0 && <span className="field-hint">Custa {formatCurrency(Math.round(p!.custoUn!))}. Com {acrescimo}% de acréscimo: {formatCurrency(sugerido)}. <button type="button" className="et-usar" onClick={() => set({ venda: deCentavos(sugerido) })}>Usar este preço</button></span>}
      </Campo>}
      {vendavel && <Campo id="et-cod" label="Código de barras (opcional)" dica="Use o leitor ou digite."><input id="et-cod" className="input mono" maxLength={40} value={f.codigo} onChange={(e) => set({ codigo: e.target.value })} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} /></Campo>}
      {p && <label className="et-check"><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> Produto em uso</label>}
    </Formulario>
  );
};
