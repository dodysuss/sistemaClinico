import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FileUp, Loader2, Merge, Upload } from "lucide-react";
import { api, formatDateBr, type ClienteResumo, type ImportacaoResultado, type PatientListItem } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import { CAMPOS_CLIENTE, adivinharColunas, lerPlanilha, type CampoCliente } from "../lib/planilha";
import { formatPhoneBr } from "../pages/AdminConversas";
import { Janela } from "./Janela";
import "../styles/estoque.css";
import "../styles/clientes.css";

const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** O Excel guarda data como número de dias: mostra como data. */
const exemplo = (campo: string, v: string) =>
  (campo === "nascimento" || campo === "desde") && /^\d{3,5}(\.\d+)?$/.test(v) ? new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : v;

export const ImportarClientes: React.FC<{ onClose: () => void; onPronto: (aviso: string) => void }> = ({ onClose, onPronto }) => {
  const [linhas, setLinhas] = useState<string[][] | null>(null);
  const [colunas, setColunas] = useState<Array<CampoCliente | "">>([]);
  const [ddd, setDdd] = useState("");
  const [previa, setPrevia] = useState<ImportacaoResultado | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const enviar = async (simular: boolean) => {
    if (!linhas) return;
    if (!colunas.includes("nome")) return setErr("Diga qual coluna tem o nome do paciente.");
    setBusy(true);
    setErr("");
    try {
      const r = await api.clientes.importar({
        linhas: linhas.slice(1).map((l) => Object.fromEntries(colunas.flatMap((c, i) => (c && l[i] ? [[c, l[i]]] : [])))),
        ddd,
        simular,
      });
      if (simular) setPrevia(r);
      else onPronto(`${plural(r.novos, "paciente importado", "pacientes importados")}.`);
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível ler as linhas. Tente de novo."));
    } finally {
      setBusy(false);
    }
  };
  const escolher = async (f: File | undefined) => {
    if (!f) return;
    setErr("");
    setBusy(true);
    try {
      const l = await lerPlanilha(f);
      if (l.length < 2) throw new Error("A planilha precisa ter uma linha de títulos e pelo menos um paciente.");
      setLinhas(l);
      const largura = Math.max(...l.slice(0, 50).map((x) => x.length));
      setColunas(adivinharColunas(Array.from({ length: largura }, (_, i) => l[0][i] || "")));
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Não consegui ler este arquivo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Janela titulo="Importar pacientes" sub={previa ? "Confira antes de gravar. Nada foi gravado ainda." : linhas ? "Veja se cada coluna foi para o lugar certo." : "Traga a sua lista de outro sistema ou do Excel."} larga onClose={onClose}>
      <div className="at-modal-body">
        {!linhas && (
          <>
            <label className="cl-soltar">
              <FileUp size={26} />
              <strong>{busy ? "Lendo…" : "Escolher a planilha"}</strong>
              <span>Arquivo .xlsx ou .csv, com os títulos na primeira linha</span>
              <input type="file" accept=".xlsx,.csv,.txt" className="sr-only" onChange={(e) => void escolher(e.target.files?.[0])} />
            </label>
            <p className="field-hint">Quem já tem cadastro com o mesmo telefone ou CPF é pulado, e nada do que está no sistema é alterado.</p>
          </>
        )}
        {linhas && !previa && (
          <>
            <ul className="cl-colunas">
              {colunas.map((c, i) => (
                <li key={i}>
                  <div>
                    <strong>{linhas[0][i] || `Coluna ${i + 1}`}</strong>
                    <small>{exemplo(c, linhas.slice(1).find((l) => l[i])?.[i] || "vazia")}</small>
                  </div>
                  <select className="input" value={c} aria-label={`Campo da coluna ${linhas[0][i] || i + 1}`} onChange={(e) => setColunas(colunas.map((x, n) => (n === i ? (e.target.value as CampoCliente | "") : x === e.target.value ? "" : x)))}>
                    <option value="">Não importar</option>
                    {CAMPOS_CLIENTE.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </li>
              ))}
            </ul>
            <div className="es-campo cl-ddd">
              <label className="field-label" htmlFor="cl-ddd">DDD para telefones sem DDD (opcional)</label>
              <input id="cl-ddd" className="input" inputMode="numeric" maxLength={2} placeholder="11" value={ddd} onChange={(e) => setDdd(e.target.value.replace(/\D/g, ""))} />
            </div>
          </>
        )}
        {previa && (
          <>
            <div className="cl-resumo">
              <div className="is-ok"><b>{previa.novos.toLocaleString("pt-BR")}</b> {previa.novos === 1 ? "novo" : "novos"}</div>
              <div><b>{previa.repetidos.toLocaleString("pt-BR")}</b> já cadastrados</div>
              <div className={previa.erros ? "is-erro" : ""}><b>{previa.erros.toLocaleString("pt-BR")}</b> sem nome</div>
            </div>
            {previa.avisos > 0 && <p className="field-hint">{plural(previa.avisos, "paciente tem", "pacientes têm")} um dado que não reconheci. Ele vai para as observações da ficha.</p>}
            <ul className="cl-itens">
              {previa.itens.map((x) => (
                <li key={x.linha}>
                  <span className={`badge ${x.status === "novo" ? "badge-ok" : x.status === "erro" ? "badge-err" : "badge-neutral"}`}>{x.status === "novo" ? "Novo" : x.status === "erro" ? "Pulado" : "Já existe"}</span>
                  <div>
                    <strong>{x.nome || `Linha ${x.linha}`}</strong>
                    <small>{x.motivo || (x.phone ? formatPhoneBr(x.phone) : "Sem telefone")}</small>
                  </div>
                </li>
              ))}
            </ul>
            <p className="field-hint">Se a mensagem automática de aniversário estiver ligada, ela também vale para quem for importado.</p>
          </>
        )}
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          {linhas ? (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setErr(""); if (previa) setPrevia(null); else setLinhas(null); }}><ArrowLeft size={16} /> Voltar</button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          )}
          {linhas && (
            <button type="button" className="btn btn-primary" disabled={busy || (previa ? !previa.novos : false)} onClick={() => void enviar(!previa)}>
              {busy ? <Loader2 size={16} className="wa-spin" /> : <Upload size={16} />} {previa ? `Importar ${plural(previa.novos, "paciente", "pacientes")}` : "Conferir"}
            </button>
          )}
        </footer>
      </div>
    </Janela>
  );
};

const MOTIVO = { cpf: "Mesmo CPF", telefone: "Mesmo telefone", nome: "Mesmo nome" };
type Par = { a: ClienteResumo; b: ClienteResumo };

const Ficha: React.FC<{ p: ClienteResumo; fica: boolean; onFica: () => void }> = ({ p, fica, onFica }) => (
  <label className={`cl-ficha${fica ? " is-on" : ""}`}>
    <span className="cl-fica"><input type="radio" name="fica" checked={fica} onChange={onFica} /> {fica ? "Fica este" : "Usar este"}</span>
    <strong>{p.name}</strong>
    <small>{p.phone ? formatPhoneBr(p.phone) : "Sem telefone"}</small>
    <small>{p.email || "Sem e-mail"}</small>
    <small>{p.cpf ? `CPF ${p.cpf}` : "Sem CPF"}</small>
    <small>{p.birthDate ? `Nasceu em ${p.birthDate.split("-").reverse().join("/")}` : "Sem nascimento"}</small>
    <small>{[plural(p.atendimentos, "atendimento", "atendimentos"), plural(p.prontuario, "evolução", "evoluções"), plural(p.planos, "plano", "planos")].join(" · ")}</small>
    <small>Cadastro de {formatDateBr(p.createdAt)}</small>
  </label>
);

export const UnirCadastros: React.FC<{ pacientes: PatientListItem[]; onClose: () => void; onUnido: () => void }> = ({ pacientes, onClose, onUnido }) => {
  const [lista, setLista] = useState<Array<Par & { motivo: keyof typeof MOTIVO }> | null>(null);
  const [total, setTotal] = useState(0);
  const [par, setPar] = useState<Par | null>(null);
  const [fica, setFica] = useState("");
  const [busca, setBusca] = useState("");
  const [primeiro, setPrimeiro] = useState<PatientListItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const carregar = () =>
    api.clientes.repetidos().then(
      (r) => { setLista(r.pares); setTotal(r.total); },
      (x) => { setLista([]); setErr(erroTexto(x, "Não foi possível procurar os repetidos.")); },
    );
  useEffect(() => void carregar(), []);

  const abrir = (x: Par) => {
    setErr("");
    setOk("");
    setPar(x);
    // Sugere manter o cadastro com mais história.
    const peso = (p: ClienteResumo) => p.prontuario * 3 + p.planos * 2 + p.atendimentos;
    setFica(peso(x.b) > peso(x.a) ? x.b.id : x.a.id);
  };
  const achados = useMemo(() => {
    const s = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = s(busca.trim());
    const n = q.replace(/\D/g, "");
    if (q.length < 2) return [];
    return pacientes.filter((p) => p.id !== primeiro?.id && (s(p.name).includes(q) || (n.length >= 4 && p.phone.includes(n)))).slice(0, 6);
  }, [busca, pacientes, primeiro]);
  const escolher = async (p: PatientListItem) => {
    setBusca("");
    if (!primeiro) return setPrimeiro(p);
    try {
      abrir(await api.clientes.comparar(primeiro.id, p.id));
      setPrimeiro(null);
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível abrir os cadastros."));
    }
  };
  const unir = async () => {
    if (!par) return;
    setBusy(true);
    setErr("");
    try {
      await api.clientes.unir(fica, fica === par.a.id ? par.b.id : par.a.id);
      setPar(null);
      setOk("Cadastros unidos.");
      onUnido();
      await carregar();
    } catch (x) {
      setErr(erroTexto(x, "Não foi possível unir."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Janela titulo="Unir cadastros repetidos" sub={par ? "Escolha qual cadastro fica." : "Quando a mesma pessoa foi cadastrada duas vezes."} larga onClose={onClose}>
      <div className="at-modal-body">
        {ok && <p className="et-aviso" role="status">{ok}</p>}
        {par ? (
          <>
            <div className="cl-par">
              {[par.a, par.b].map((p) => <Ficha key={p.id} p={p} fica={fica === p.id} onFica={() => setFica(p.id)} />)}
            </div>
            <p className="cl-alerta">Atendimentos, prontuário, fotos, planos, pagamentos e conversas dos dois passam para um cadastro só. O que estiver vazio é completado com o outro. <strong>Não dá para desfazer:</strong> confirme que é a mesma pessoa.</p>
          </>
        ) : (
          <>
            {!lista ? (
              <p className="wa-wait"><Loader2 size={16} className="wa-spin" /> Procurando…</p>
            ) : lista.length ? (
              <ul className="cl-itens">
                {lista.map((x) => (
                  <li key={x.a.id + x.b.id}>
                    <div>
                      <strong>{x.a.name}{x.a.name !== x.b.name && ` e ${x.b.name}`}</strong>
                      <small>{MOTIVO[x.motivo]} · {[x.a, x.b].map((p) => (p.phone ? formatPhoneBr(p.phone) : "sem telefone")).join(" e ")}</small>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => abrir(x)}>Comparar</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-hint">Não achei cadastros que pareçam repetidos.</p>
            )}
            {total > 50 && <p className="field-hint">Mostrando 50 de {total}. Os outros aparecem conforme você resolve estes.</p>}
            <div className="es-campo">
              <label className="field-label" htmlFor="cl-busca">{primeiro ? `Unir ${primeiro.name} com quem?` : "Ou escolha você os dois cadastros"}</label>
              <input id="cl-busca" className="input" type="search" placeholder="Nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
              {primeiro && <button type="button" className="btn btn-ghost btn-sm cl-trocar" onClick={() => setPrimeiro(null)}>Trocar o primeiro</button>}
              {achados.map((p) => (
                <button key={p.id} type="button" className="cl-achado" onClick={() => void escolher(p)}><strong>{p.name}</strong> <small>{p.phone ? formatPhoneBr(p.phone) : "sem telefone"}</small></button>
              ))}
            </div>
          </>
        )}
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={par ? () => { setPar(null); setErr(""); } : onClose}>{par ? <><ArrowLeft size={16} /> Voltar</> : "Fechar"}</button>
          {par && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void unir()}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Merge size={16} />} Unir cadastros</button>}
        </footer>
      </div>
    </Janela>
  );
};
