import React, { useEffect, useState } from "react";
import { api, formatCurrency, type HistoricoComercial as Dados } from "../lib/api";
import { diaBr, erroTexto } from "../lib/estetica";
import "../styles/cadastros.css";

/** Na ficha: o que o paciente já comprou, quanto costuma gastar e o que falta pagar. */
export const HistoricoComercial: React.FC<{ patientId: string }> = ({ patientId }) => {
  const [d, setD] = useState<Dados | null>(null);
  const [err, setErr] = useState("");
  const [todas, setTodas] = useState(false);
  useEffect(() => {
    let vivo = true;
    setD(null);
    setErr("");
    api.relatorios.paciente(patientId).then((r) => vivo && setD(r), (e) => vivo && setErr(erroTexto(e, "Não foi possível carregar as compras.")));
    return () => { vivo = false; };
  }, [patientId]);
  if (err) return <div className="auth-error" role="alert">{err}</div>;
  if (!d) return <p className="asp-vazio">Carregando as compras…</p>;
  if (!d.compras) return <p className="asp-vazio">Ainda não comprou nada.</p>;
  const nums: Array<[string, string]> = [["Compras", String(d.compras)], ["Total", formatCurrency(d.totalCents)], ["Ticket médio", formatCurrency(d.ticketCents)], ["Falta pagar", formatCurrency(d.abertoCents)], ["Primeira", diaBr(d.primeira)], ["Última", diaBr(d.ultima)]];
  return (
    <div className="hc">
      <h3 className="p360-section-title">Compras do paciente</h3>
      <dl className="hc-nums">{nums.map(([r, v]) => <div key={r}><dt>{r}</dt><dd className="mono">{v}</dd></div>)}</dl>
      <p>Mais compra: {d.itens.map((i) => (i.qty > 1 ? `${i.name} (${i.qty}x)` : i.name)).join(", ")}.</p>
      <div className="p360-list">
        {(todas ? d.vendas : d.vendas.slice(0, 5)).map((v) => (
          <div key={v.id} className="p360-list-row">
            <div className="p360-row-top">
              <div><strong>{v.texto}</strong><div style={{ fontSize: 12, color: "var(--tinta-2)" }}>{diaBr(v.dia)} · {v.onde}</div></div>
              <div style={{ textAlign: "right" }}>
                <div className="mono" style={{ fontWeight: 700 }}>{formatCurrency(v.totalCents)}</div>
                <span className={`badge ${v.abertoCents ? "badge-warn" : "badge-ok"}`}>{v.abertoCents ? `Falta ${formatCurrency(v.abertoCents)}` : v.situacao}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      {d.vendas.length > 5 && <button type="button" className="btn btn-ghost btn-sm" style={{ justifySelf: "start" }} onClick={() => setTodas((x) => !x)}>{todas ? "Mostrar menos" : `Ver as ${d.vendas.length}`}</button>}
    </div>
  );
};
