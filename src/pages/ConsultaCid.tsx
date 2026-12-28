import React, { useEffect, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import { api, type Cid10, type Cid10Detalhe } from "../lib/api";
import { navigate } from "../lib/router";
import "../styles/consulta-cid.css";

const cidFmt = (c: string) => (c.length === 4 ? `${c.slice(0, 3)}.${c.slice(3)}` : c);

const ListaCid: React.FC<{ cids: Cid10[] }> = ({ cids }) => (
  <ul className="cs-list">
    {cids.map((c) => (
      <li key={c.codigo}>
        <button type="button" onClick={() => navigate(`/admin/consulta/${encodeURIComponent(c.codigo)}`)}>
          <span className="cs-code mono">{cidFmt(c.codigo)}</span>
          <span className="cs-desc">{c.descricao}</span>
          {c.restrSexo && <span className="cs-tag">{c.sexoLabel.toLowerCase()}</span>}
        </button>
      </li>
    ))}
  </ul>
);

/** Consulta de CID-10 para quem atende: busca por código ou nome. */
export const ConsultaCid: React.FC<{ code?: string }> = ({ code }) => {
  const [q, setQ] = useState("");
  const [cids, setCids] = useState<Cid10[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setCids(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      api.cid10
        .buscar(term, 30)
        .then((r) => {
          if (!alive) return;
          setCids(r.cids);
          setErr("");
        })
        .catch((e) => alive && setErr(e instanceof Error ? e.message : "Busca indisponível."))
        .finally(() => alive && setLoading(false));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="cs-page">
      <header className="cs-head">
        <div>
          <span className="eyebrow">Consultório</span>
          <h1 className="page-title">Consulta CID-10</h1>
          <p className="cs-sub">Ache o diagnóstico pelo código ou pelo nome.</p>
        </div>
      </header>

      {code ? (
        <div className="cs-detail-wrap">
          <button type="button" className="btn btn-ghost btn-sm cs-back" onClick={() => navigate("/admin/consulta")}>
            <ArrowLeft size={14} /> Voltar à busca
          </button>
          <CidView code={code} />
        </div>
      ) : (
        <>
          <div className="cs-search">
            <Search size={18} aria-hidden="true" />
            <input className="cs-input" autoFocus placeholder="Ex.: hipertensão, I10, dor lombar" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar CID" />
          </div>
          {err && <p className="cs-err">{err}</p>}
          {loading && !cids && <p className="cs-none">Buscando…</p>}
          {cids && (cids.length ? <div className="cs-card"><ListaCid cids={cids} /></div> : <p className="cs-none">Nada encontrado com esse termo.</p>)}
        </>
      )}
    </div>
  );
};

const CidView: React.FC<{ code: string }> = ({ code }) => {
  const [d, setD] = useState<Cid10Detalhe | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    setD(null);
    setErr("");
    api.cid10
      .detalhe(code)
      .then((r) => alive && setD(r))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : "CID não encontrado."));
    return () => {
      alive = false;
    };
  }, [code]);
  if (err) return <p className="cs-err">{err}</p>;
  if (!d) return <p className="cs-none">Carregando…</p>;
  return (
    <div className="cs-detail">
      <div className="cs-card cs-hero">
        <span className="cs-code-lg mono">CID {cidFmt(d.codigo)}</span>
        <h2>{d.descricao}</h2>
        <p className="cs-facts">
          <span>{d.sexoLabel}</span>
        </p>
      </div>
      {d.relacionados.length > 0 && (
        <div className="cs-card">
          <h3 className="cs-h3">
            Mesma categoria <small>{d.relacionados.length}</small>
          </h3>
          <ListaCid cids={d.relacionados} />
        </div>
      )}
    </div>
  );
};
