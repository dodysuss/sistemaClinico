import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Lock, RotateCcw, Trash2 } from "lucide-react";
import { api, formatCurrency, type ItemDaLixeira, type RegistroApagavel } from "../lib/api";
import { ApagarRegistro, quando } from "../components/ApagarRegistro";
import { dataHora, erroTexto } from "../lib/estetica";


type Pagina<T> = { total: number; porPagina: number; itens: T[] };

const Paginas: React.FC<{ d: Pagina<unknown>; pagina: number; onPagina: (n: number) => void }> = ({ d, pagina, onPagina }) => {
  const ultima = Math.max(1, Math.ceil(d.total / d.porPagina));
  if (ultima === 1) return null;
  return (
    <div className="es-linha-topo">
      <button type="button" className="btn btn-ghost btn-sm" disabled={pagina <= 1} onClick={() => onPagina(pagina - 1)}>Mais novos</button>
      <span className="field-hint">Página {pagina} de {ultima}</span>
      <button type="button" className="btn btn-ghost btn-sm" disabled={pagina >= ultima} onClick={() => onPagina(pagina + 1)}>Mais antigos</button>
    </div>
  );
};

/** Apagar qualquer registro feito ou confirmado, e trazer de volta o que foi apagado. */
export const AdminLixeira: React.FC = () => {
  const [aba, setAba] = useState<"registros" | "lixeira">("registros");
  const [tipos, setTipos] = useState<Array<{ id: string; nome: string }>>([]);
  const [tipo, setTipo] = useState("atendimento");
  const [q, setQ] = useState("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [registros, setRegistros] = useState<Pagina<RegistroApagavel> | null>(null);
  const [lixo, setLixo] = useState<Pagina<ItemDaLixeira> | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [vez, setVez] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => { setBusca(q.trim()); setPagina(1); }, 300);
    return () => window.clearTimeout(t);
  }, [q]);
  useEffect(() => {
    let vivo = true;
    const falhou = (e: unknown) => vivo && setErr(erroTexto(e, "Não foi possível carregar."));
    if (aba === "registros") {
      setRegistros(null);
      api.lixeira.registros({ tipo, q: busca, pagina: String(pagina) }).then((r) => vivo && setRegistros(r), falhou);
    }
    api.lixeira.listar({ q: aba === "lixeira" ? busca : "", pagina: String(aba === "lixeira" ? pagina : 1) }).then((r) => {
      if (!vivo) return;
      setTipos(r.tipos);
      setLixo(r);
    }, falhou);
    return () => { vivo = false; };
  }, [aba, tipo, busca, pagina, vez]);

  const trocar = (a: typeof aba) => { setAba(a); setQ(""); setBusca(""); setPagina(1); setMsg(""); setErr(""); };
  const recarregar = useCallback(() => setVez((n) => n + 1), []);
  const fazer = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(id);
    setErr("");
    setMsg("");
    try {
      await fn();
      setMsg(ok);
      recarregar();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const lista = aba === "registros" ? registros : lixo;

  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Apagar e restaurar</h1>
          <p className="page-sub">Tire das telas qualquer registro, mesmo confirmado, pago ou finalizado. Ele vai para a lixeira e pode voltar.</p>
        </div>
      </div>
      <div className="seg-tabs" role="tablist" aria-label="Apagar e restaurar">
        <button type="button" role="tab" aria-selected={aba === "registros"} className={`seg-tab${aba === "registros" ? " is-active" : ""}`} onClick={() => trocar("registros")}>Apagar registro</button>
        <button type="button" role="tab" aria-selected={aba === "lixeira"} className={`seg-tab${aba === "lixeira" ? " is-active" : ""}`} onClick={() => trocar("lixeira")}>Lixeira</button>
      </div>
      <section className="panel sv-panel">
        <div className="es-campos">
          {aba === "registros" && (
            <div className="es-campo">
              <label className="field-label" htmlFor="lx-tipo">Tipo de registro</label>
              <select id="lx-tipo" className="select" value={tipo} onChange={(e) => { setTipo(e.target.value); setPagina(1); setMsg(""); }}>
                {tipos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
              </select>
            </div>
          )}
          <div className="es-campo">
            <label className="field-label" htmlFor="lx-q">Buscar</label>
            <input id="lx-q" className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Paciente ou nome do registro" />
          </div>
        </div>
        {msg && <p className="p360-feedback-ok" role="status">{msg}</p>}
        {err && <p className="anx-err" role="alert">{err}</p>}
        {!lista ? (!err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>) : lista.total === 0 ? (
          <p className="asp-vazio">{busca ? "Nada encontrado com essa busca." : aba === "lixeira" ? "A lixeira está vazia." : "Nenhum registro deste tipo."}</p>
        ) : (
          <>
            <ul className="es-linhas">
              {aba === "registros" ? registros!.itens.map((r) => (
                <li key={r.id}>
                  <span className="es-card-nome">
                    <strong>{r.titulo}</strong>
                    <span>{[r.detalhe, quando(r.data), r.valorCents ? formatCurrency(r.valorCents) : "", r.situacao].filter(Boolean).join(" · ")}</span>
                  </span>
                  <ApagarRegistro tipo={tipo} id={r.id} nome={r.titulo} texto onApagado={() => { setMsg("Apagado. Está na lixeira se precisar de volta."); recarregar(); }} />
                </li>
              )) : lixo!.itens.map((x) => (
                <li key={x.id}>
                  <span className="es-card-nome">
                    <strong>{x.titulo}</strong>
                    <span>{[x.tipo, x.detalhe, x.valorCents ? formatCurrency(x.valorCents) : ""].filter(Boolean).join(" · ")}</span>
                    <span>Apagado por {x.por} em {dataHora(x.em)}{x.motivo && `: ${x.motivo}`}</span>
                    {x.protegido && <span><Lock size={12} aria-hidden="true" /> Prontuário ou documento assinado: guardado por 20 anos, como manda a lei.</span>}
                  </span>
                  <span className="asp-linha">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} aria-label={`Restaurar ${x.titulo}`} onClick={() => void fazer(x.id, () => api.lixeira.restaurar(x.id), "Restaurado. O registro voltou para o lugar dele.")}><RotateCcw size={14} /> Restaurar</button>
                    {!x.protegido && <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} aria-label={`Apagar de vez ${x.titulo}`} onClick={() => window.confirm(`Apagar "${x.titulo}" de vez? Não dá para restaurar depois.`) && void fazer(x.id, () => api.lixeira.apagarDeVez(x.id), "Apagado de vez.")}><Trash2 size={14} /> Apagar de vez</button>}
                  </span>
                </li>
              ))}
            </ul>
            <Paginas d={lista} pagina={pagina} onPagina={setPagina} />
          </>
        )}
      </section>
    </div>
  );
};
