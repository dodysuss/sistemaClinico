import React from "react";
import { combinar, contraste, coresLegiveis, coresProprias, gravarCores, PALETAS, paletaDe, type CoresProprias } from "../lib/paleta";

const PARTES: Array<[keyof CoresProprias, string, string]> = [
  ["cor", "Principal", "Botões e destaques"],
  ["escura", "Escura", "Rodapé e faixas"],
  ["suave", "Fundo claro", "Fundo das partes do site"],
];

/** Cores do site: uma paleta pronta ou as cores da própria clínica. */
export const CoresDoSite: React.FC<{ valor: string; onChange: (v: string) => void }> = ({ valor, onChange }) => {
  const minhas = coresProprias(valor);
  const pronta = minhas ? null : PALETAS.find((p) => p.id === paletaDe(valor))!;
  const mudar = (k: keyof CoresProprias, v: string) => minhas && onChange(gravarCores({ ...minhas, [k]: v }));
  const usadas = minhas && coresLegiveis(minhas);
  const ajustada = Boolean(minhas && usadas && gravarCores(minhas) !== gravarCores(usadas));
  const opcao = (ligada: boolean, cor: string, texto: string, acao: () => void) => (
    <button key={texto} type="button" className="btn btn-secondary btn-sm" aria-pressed={ligada} style={{ justifyContent: "flex-start", borderColor: ligada ? cor : "var(--linha-forte)", borderWidth: ligada ? 2 : 1 }} onClick={acao}>
      <span style={{ width: 12, height: 12, flex: "none", borderRadius: 99, background: cor }} aria-hidden="true" /> {texto}
    </button>
  );
  return (
    <>
      <div>
        <span className="field-label">Paletas prontas</span>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {PALETAS.map((p) => opcao(pronta?.id === p.id, p.cor, p.label, () => onChange(p.chave)))}
          {opcao(Boolean(minhas), minhas?.cor || pronta?.cor || "#93575c", "Minhas cores", () => !minhas && onChange(gravarCores(combinar(pronta?.cor || "#93575c"))))}
        </div>
      </div>
      {minhas && (
        <div style={{ display: "grid", gap: 10 }}>
          {PARTES.map(([k, nome, onde]) => (
            <label key={k} style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
              <input type="color" value={minhas[k]} onChange={(e) => mudar(k, e.target.value)} style={{ width: 52, height: 44, flex: "none", padding: 2, border: "1px solid var(--linha-forte)", borderRadius: 10, background: "var(--superficie)", cursor: "pointer" }} />
              <span><strong>{nome}</strong><br /><span className="field-hint">{onde}</span></span>
            </label>
          ))}
          <div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(gravarCores(combinar(minhas.cor)))}>Combinar com a cor principal</button>
          </div>
          {ajustada && usadas && <p className="field-hint">No site, {PARTES.filter(([k]) => usadas[k] !== minhas[k]).map(([, n]) => `“${n}”`).join(" e ")} {contraste(usadas.suave, "#000000") > contraste(minhas.suave, "#000000") && usadas.cor === minhas.cor && usadas.escura === minhas.escura ? "fica um pouco mais clara" : "tem um pequeno ajuste de tom"} para o texto continuar fácil de ler.</p>}
        </div>
      )}
      <p className="field-hint">Vale para o site e para as páginas que o paciente abre: agendamento, orçamento, confirmação e assinatura. A prévia mostra como fica antes de salvar.</p>
    </>
  );
};
